// What the reader is told of the wait, for a host that words it (parts.tsx StateWords `wait`): its stage, or why it goes no further, as
// the reader's state gives it now (events.ts waitOf), and one number for the whole of the work (progress.ts); and when each is told,
// so that the words change as seldom as they can be read. The capsule and the line at the bar's foot are drawn from the same
import { createContext, type ReactNode, useContext, useLayoutEffect, useRef, useState } from 'react'
import type { ReaderController, ReaderState } from './model.ts'
import type { Wait } from './parts.tsx'
import { type Meter, moved, START } from './progress.ts'

/** a number with further to go is told STEP of the way this often, ms: there in some 0.4 s (measured, frame by frame) */
const TICK_MS = 50
const STEP = 0.4
/** words told stand this long before others take their place, so that none only flashes; and a page scrolled to, with nothing or not
 *  all of its own, is told of once it has been so for as long, ms */
const STANDS = 600
/** soon enough to show that a press was taken, and long enough for what comes at once, ms: another language is said to load once it has
 *  not come in this long, and the pages in view are final once they have been for as long. The number is read anew as often */
const LASTS = 250
/** the whole of the work is told this long, ms: read for some 500 of it, its third digit's cell opening first (capsule-motion.ts) */
const WHOLE = 700

/** the wait as it now is, each language with a number of its own for as long as the paper is open: the time counts from one look to the
 *  next where the same one is waited for at both, the network lost between them or not */
export function measured(): (state: Pick<ReaderState, 'wait'>, now: number) => Wait | null {
  const meters = new Map<string, Meter>()
  let asked = '',
    last = 0
  return ({ wait }, now) => {
    if (!wait) asked = ''
    if (!wait || !('target' in wait)) return wait
    const { stage, target, work } = wait
    const before = meters.get(asked) ?? START
    let m = meters.get(target) ?? START
    // (a paper is prepared for every language: another one asked meanwhile goes on from where the one before it stood)
    if (work && 'prepare' in work && before.shown > m.shown) m = before
    if (work) m = moved(m, work, asked === target ? (now - last) / 1000 : 0)
    meters.set(target, m)
    ;[asked, last] = [target, now]
    return { stage, progress: Math.max(1, Math.floor(m.shown)) }
  }
}

/**
 * The wait as it is told, and in how many ms to look again though nothing of it changes (null: never). At the open, and where it goes no
 * further, at once. What follows, once the words told have stood for STANDS; what comes after a number or nothing, or is only to be
 * drawn, once it has been so for as long itself. Another language, once one has not come in LASTS, however many are asked for meanwhile:
 * one that does changes no words. A language's number only grows while its sentence stands: to the whole once the pages in view have been
 * final for LASTS, and no further where one is not again meanwhile, nor where the number ends for another reason (`whole`): then it goes as any other words do.
 *  The whole goes WHOLE after it was first told, whatever is so by then,
 * and nothing is told until what is has its own time. `still`: a number is not counted up to, but told
 */
export function waiting(
  still = () => false,
): (state: Pick<ReaderState, 'wait' | 'whole'>, now: number) => readonly [told: Wait | null, next: number | null] {
  const measure = measured()
  /** what is told, the language it is of, the last one asked for, and what is waited for: a stage, or `another` language, from the
   *  first one pressed until there is something to read, in whichever */
  let told: Wait | null | undefined,
    of = '',
    to = '',
    so: string | undefined
  /** until when what is told stands; and since when that has been waited for, or nothing has */
  let till = 0,
    from = 0
  return (state, now) => {
    const is = measure(state, now)
    const { target, work } = state.wait && 'target' in state.wait ? state.wait : { target: to, work: null }
    const what = is?.stage === 'first' && (target !== of || so === 'another') ? 'another' : is?.stage
    ;[to, so, from] = [target, what, so === what ? from : now]
    const more = is?.stage === 'rest' ? is.progress : 0,
      sum = told?.stage === 'rest' ? told.progress : 0
    // (the whole: more to come under it is a wait of its own, not its number gone back)
    if (sum === 100) {
      if (till > now) return [told ?? null, till - now]
      ;[told, from] = [null, more ? now : from]
    } else if (sum && (more || (!is && state.whole))) {
      const goal = more || (now - from < LASTS ? sum : 100)
      const progress = to !== of ? goal : Math.max(sum, still() ? goal : Math.ceil(sum + (goal - sum) * STEP))
      ;[told, of] = [{ stage: 'rest', progress }, to]
      if (progress === 100) till = now + WHOLE
      return [told, progress === 100 ? WHOLE : progress < goal ? TICK_MS : more ? LASTS : from + LASTS - now]
    }
    // (of a paper whose passages are all translated a page is only to be drawn, and most often comes in a moment)
    const drawn = told?.stage === 'first' && !!work && 'got' in work && work.total > 0 && work.got === work.total
    const lasts = what === 'another' ? LASTS : !told || sum || drawn ? STANDS : 0
    const once = told === undefined || is?.stage === told?.stage || (is && !('progress' in is))
    const due = once ? now : lasts ? from + lasts : till
    if (due > now) return [told ?? null, due - now]
    if (is?.stage !== told?.stage) till = now + STANDS
    ;[told, of] = [is, to]
    return [is, more ? LASTS : null]
  }
}

const Now = createContext<Wait | null>(null)
/** the wait followed for as long as the page in it stands, for what draws it there: the capsule (StatusCapsule) and the line
 *  (WaitLine), one number. The rest of the page is rendered no more for it */
export function WaitOf({ controller, children }: { controller: ReaderController; children: ReactNode }): ReactNode {
  const [tell] = useState(() => waiting(() => matchMedia('(prefers-reduced-motion: reduce)').matches))
  const read = () => tell(controller.getState(), performance.now())
  const [wait, setWait] = useState(() => read()[0])
  // biome-ignore lint/correctness/useExhaustiveDependencies: one wait is followed for as long as the page stands
  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const follow = () => {
      clearTimeout(timer)
      const [now, next] = read()
      setWait((was) => (JSON.stringify(was) === JSON.stringify(now) ? was : now))
      if (next !== null) timer = setTimeout(follow, next)
    }
    follow()
    const off = controller.subscribe(follow)
    return () => {
      clearTimeout(timer)
      off()
    }
  }, [controller])
  return <Now.Provider value={wait}>{children}</Now.Provider>
}

export const useWait = (): Wait | null => useContext(Now)

/** the line, there with the second stage; it leaves at the length it had */
export function WaitLine(): ReactNode {
  const wait = useWait()
  const on = wait?.stage === 'rest'
  const length = useRef(0)
  if (on) length.current = wait.progress / 100
  return (
    <div
      className="progress-line"
      aria-hidden="true"
      data-told
      data-on={on || undefined}
      style={{ '--p': length.current } as React.CSSProperties}
    />
  )
}
