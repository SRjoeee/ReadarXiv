// What the reader still waits for, for a host that words it (parts.tsx StateWords `wait`): its stage, or why it goes no further, as
// the reader's state gives it now (events.ts waitOf), and one number for the whole of the work (progress.ts); and when each is told,
// so that the words change as seldom as they can be read. The capsule and the line at the bar's foot are drawn from the same
import { createContext, type ReactNode, useContext, useLayoutEffect, useRef, useState } from 'react'
import type { ReaderController, ReaderState } from './model.ts'
import type { Wait } from './parts.tsx'
import { counted, type Meter, moved, START } from './progress.ts'

/** how often the number is read anew while something is waited for, ms: a jump of it is counted up to in some eight steps */
const TICK_MS = 50
/** words stand this long before others take their place, and a wait begun while reading lasts this long before it is told, s */
const STANDS = 0.6
/** the whole of the work is told this long once the final pages are in place, s: read for some 0.5 of it, its third digit's cell opening
 *  first (capsule-motion.ts) */
const WHOLE = 0.7

/** the wait as it now is, each language with a number of its own for as long as the paper is open. Only the time something is waited
 *  for counts, in the language waited for: none while the network is lost, nor while another language is read */
export function measured(still = () => false): (state: Pick<ReaderState, 'wait'>, now: number) => Wait | null {
  const meters = new Map<string, Meter>()
  let asked = '',
    since: number | null = null
  return ({ wait }, now) => {
    if (!wait || !('target' in wait)) {
      since = null
      return wait
    }
    const { stage, target, work } = wait
    const before = meters.get(asked) ?? START
    let m = meters.get(target) ?? START
    // (a paper is prepared for every language: another one asked meanwhile goes on from where the one before it stood)
    if (work && 'prepare' in work && before.shown > m.shown) m = before
    if (work) m = moved(m, work, since === null ? 0 : now - since, still())
    meters.set(target, m)
    ;[asked, since] = [target, now]
    return { stage, progress: Math.max(1, Math.floor(m.shown)) }
  }
}

/**
 * The wait as it is told. At the open, and where it goes no further, at once. Other words take the place of those told once these
 * have stood for STANDS; from nothing told, or back to nothing to read (another language asked for), once that has lasted as long,
 * so that a language that comes soon changes no words. The final pages in place, the number counts up to the whole, stands for WHOLE
 * and goes. `still`: a number is not counted up to, but told
 */
export function waiting(still = () => false): (state: Pick<ReaderState, 'wait'>, now: number) => Wait | null {
  const measure = measured(still)
  let told: Wait | null | undefined,
    ends = false
  /** since when: the words told (or the whole) stand; what is waited for does; the last look */
  let at = 0,
    from = 0,
    last = 0
  let wanted = ''
  return (state, now) => {
    const is = measure(state, now),
      dt = now - last
    last = now
    // (each language asked for begins anew, so that one pressed after another changes nothing until the reader stays with one)
    const asked = `${is?.stage} ${state.wait && 'target' in state.wait ? state.wait.target : ''}`
    if (wanted !== asked) [wanted, from] = [asked, now]
    const say = (next: Wait | null) => {
      if (told?.stage !== next?.stage) at = now
      ends = false
      told = next
      return next
    }
    const stood = now - at >= STANDS,
      lasts = now - from >= STANDS
    if (told === undefined || (is && !('progress' in is))) return say(is)
    if (told === null) return lasts ? say(is) : null
    if (told.stage === 'rest' && !(is?.stage === 'first' && lasts) && (ends || !is)) {
      ends = true
      if (told.progress === 100) return now - at >= WHOLE ? say(is) : told
      at = now
      told = { stage: 'rest', progress: still() ? 100 : Math.ceil(counted(told.progress, 100, dt)) }
      return told
    }
    if (!is || is.stage === told.stage) return say(is)
    return (told.stage === 'rest' ? lasts : stood) ? say(is) : told
  }
}

const Now = createContext<Wait | null>(null)
/** the wait followed for as long as the page in it stands, for what draws it there: the capsule (StatusCapsule) and the line
 *  (WaitLine), one number. The rest of the page is rendered no more for it */
export function WaitOf({ controller, children }: { controller: ReaderController; children: ReactNode }): ReactNode {
  const [tell] = useState(() => waiting(() => matchMedia('(prefers-reduced-motion: reduce)').matches))
  const read = () => tell(controller.getState(), performance.now() / 1000)
  const [wait, setWait] = useState(read)
  // biome-ignore lint/correctness/useExhaustiveDependencies: one wait is followed for as long as the page stands
  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const follow = () => {
      clearTimeout(timer)
      const now = read()
      setWait((was) => (JSON.stringify(was) === JSON.stringify(now) ? was : now))
      // (what is told may be behind what is so: read on while either moves)
      const is = controller.getState().wait
      if ((is && 'target' in is) || (now && 'progress' in now)) timer = setTimeout(follow, TICK_MS)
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

/** the line, there with the second stage: it leaves at the length it had, and a line of its own begins where the number does not go on
 *  from it (the next wait's, another language's) */
export function WaitLine(): ReactNode {
  const wait = useWait()
  const line = useRef({ wait: 0, on: false, progress: 0 }).current
  const on = wait?.stage === 'rest'
  if (on) {
    if (!line.on || wait.progress < line.progress) line.wait++
    line.progress = wait.progress
  }
  line.on = on
  return (
    <div
      key={line.wait}
      className="progress-line"
      aria-hidden="true"
      data-told
      data-on={on || undefined}
      style={{ '--p': line.progress / 100 } as React.CSSProperties}
    />
  )
}
