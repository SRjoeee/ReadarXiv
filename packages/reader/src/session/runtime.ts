// The session's runtime: the state held, inputs applied one at a time in arrival order (an input given while one
// is applied waits its turn), an input whose ticket is not live dropped before `step` and counted (routing: the region code holds
// no guard), and after every step the resources diffed: a ticket new is acquired by its slot's handler, once the releases of
// that slot under way have settled, a ticket gone released (its signal aborted, its release run), dependents first. An acquisition that resolves after its ticket went is let go at once
// by the handler's own signal. The live tickets equal `resources(state)`'s keys after every step (checked). Nothing is acquired
// until its maker holds the runtime and starts it (`start`): a handler reads the session's state of the runtime its maker
// holds, and the first state's handlers, run inside the maker's call, read it before it was made (a session started offline,
// whose first state wants the paper's HTML version, crashed at its start; reader.ts held a copy of the runtime for one handler).
// An input given before the start is held, not applied, and applied at the start in arrival order: applied at once, its step
// diffed the resources and acquired the original, the timers and the link before the start (`paper.title` alone did); held
// rather than refused, because such an input is the maker's own telling (a title it knows), which a refusal would lose or make
// every maker order its calls round the start.
import { type Effect, type Input, resources, type Spec, type State, step, type Ticket, ticketOf } from './machine.ts'

type Emit = (x: Input) => void
/** a slot's handler: the resource acquired for `spec` under ticket `t`; results told by `emit`; `signal` aborted at its release.
 *  Its return, where it gives one, runs at the release (after the abort) */
type Handler<S extends Spec = Spec> = (
  spec: S,
  t: Ticket,
  emit: Emit,
  signal: AbortSignal,
) => (() => void | Promise<void>) | undefined
export type Handlers = { [K in Spec['slot']]: Handler<Extract<Spec, { slot: K }>> }

/** the order resources are let go in: what depends on another first (the composed document before the original's source) */
const ORDER: Spec['slot'][] = ['rows', 'composed', 'code', 'open', 'link', 'html', 'original', 'timer']

export interface Runtime {
  readonly state: State
  /** the first state's resources acquired, once its maker holds the runtime (a handler may read it): nothing before, an input
   *  given before it held and applied here first. A start again acquires nothing more (the resources live are those the state
   *  names) */
  start(): void
  input(x: Input): void
  subscribe(f: (s: State) => void): () => void
  /** the live tickets and their slots */
  readonly live: ReadonlyMap<Ticket, Spec['slot']>
  readonly counts: { inputs: number; dropped: number; acquired: number; released: number }
  /** every resource released; resolves when their releases have run */
  dispose(): Promise<void>
}

export function createRuntime(o: {
  state: State
  handlers: Handlers
  effect(e: Effect): void
  /** a throw of step itself: a bug; the state is kept as it was */
  crash(e: unknown): void
  check?: boolean
  /** the time an input is applied at (the machine's clock: every timer is minted from it); Date.now by default */
  now?: () => number
}): Runtime {
  let state = o.state
  const live = new Map<Ticket, { slot: Spec['slot']; ac: AbortController; release?: () => void | Promise<void> }>()
  const counts = { inputs: 0, dropped: 0, acquired: 0, released: 0 }
  const listeners = new Set<(s: State) => void>()
  const queue: Input[] = []
  let applying = false,
    started = false
  const pending: Promise<unknown>[] = []
  /** each slot's releases under way: a ticket of the slot is acquired once they have settled, never sleeping on them. A PDF.js
   *  role's worker went only after its document's `destroy()` had resolved, and a replacement opened before then took the
   *  outgoing document's worker, which the release then destroyed under it; the reader's documents now leave their worker to
   *  that destroy and release at once (kit.ts retire: a destroy PDF.js never ends held the next document back for good) */
  const settling = new Map<Spec['slot'], Promise<void>>()
  const emitFor =
    (t: Ticket): Emit =>
    (x) => {
      // (an input of a let-go resource: dropped at its routing like any stale one)
      if (!live.has(t) && ticketOf(x) === t) {
        counts.dropped++
        return
      }
      rt.input(x)
    }
  function diff() {
    const want = resources(state)
    const gone = [...live.keys()].filter((t) => !want.has(t))
    gone.sort(
      (a, b) =>
        ORDER.indexOf((live.get(a) as { slot: Spec['slot'] }).slot) -
        ORDER.indexOf((live.get(b) as { slot: Spec['slot'] }).slot),
    )
    for (const t of gone) {
      const r = live.get(t) as { slot: Spec['slot']; ac: AbortController; release?: () => void | Promise<void> }
      live.delete(t)
      r.ac.abort(new Error('released'))
      counts.released++
      try {
        const p = r.release?.()
        if (p) {
          const done = p.then(
            () => {},
            () => {},
          )
          pending.push(done)
          const before = settling.get(r.slot)
          const all = before ? Promise.all([before, done]).then(() => {}) : done
          settling.set(r.slot, all)
          void all.then(() => {
            if (settling.get(r.slot) === all) settling.delete(r.slot)
          })
        }
      } catch {
        /* a release's own throw */
      }
    }
    for (const [t, spec] of want) {
      if (live.has(t)) continue
      const ac = new AbortController()
      const r: { slot: Spec['slot']; ac: AbortController; release?: () => void | Promise<void> } = {
        slot: spec.slot,
        ac,
      }
      live.set(t, r)
      counts.acquired++
      const acquire = () => {
        try {
          r.release = (o.handlers[spec.slot] as Handler)(spec, t, emitFor(t), ac.signal) ?? undefined
        } catch (e) {
          o.crash(e)
        }
      }
      // (live at once, I1; its handler once the slot's outgoing releases have settled, unless it was let go meanwhile: then
      // nothing was acquired and nothing is released)
      const outgoing = settling.get(spec.slot)
      if (outgoing)
        void outgoing.then(() => {
          if (!ac.signal.aborted) acquire()
        })
      else acquire()
    }
    if (o.check) {
      const keys = [...want.keys()].sort().join(),
        have = [...live.keys()].sort().join()
      if (keys !== have) o.crash(new Error(`live tickets ${have} are not the resources ${keys}`))
    }
  }
  function drain() {
    if (applying) return
    applying = true
    try {
      while (queue.length) {
        const x = queue.shift() as Input
        const t = ticketOf(x)
        if (t !== null && !live.has(t)) {
          counts.dropped++
          continue
        }
        counts.inputs++
        let out: ReturnType<typeof step>
        try {
          out = step(state, x, (o.now ?? Date.now)())
        } catch (e) {
          o.crash(e)
          continue
        }
        const changed = out.state !== state
        state = out.state
        diff()
        for (const e of out.effects) {
          try {
            o.effect(e)
          } catch {
            /* an effect's own throw */
          }
        }
        if (changed) for (const f of [...listeners]) f(state)
      }
    } finally {
      applying = false
    }
  }
  const rt: Runtime = {
    get state() {
      return state
    },
    get live() {
      return new Map([...live].map(([t, r]) => [t, r.slot]))
    },
    counts,
    start() {
      started = true
      // (the inputs held before it first, each step diffed: then the state's resources, those of the first state where none was)
      drain()
      diff()
    },
    input(x) {
      queue.push(x)
      if (started) drain()
    },
    subscribe(f) {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    async dispose() {
      rt.input({ i: 'close' })
      await Promise.all(pending)
      listeners.clear()
    },
  }
  return rt
}
