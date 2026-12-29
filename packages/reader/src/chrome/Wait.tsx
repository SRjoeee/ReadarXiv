// What the reader still waits for, for a host to draw beside the display switch (parts.tsx Slots `wait`): its stage, or why it goes no
// further, as the reader's state gives it now (events.ts waitOf), and one number for the whole of the work (progress.ts), which the
// line at the bar's foot is drawn from too
import { createContext, type ReactNode, useContext, useLayoutEffect, useRef, useState } from 'react'
import type { ReaderController, ReaderState } from './model.ts'
import type { Slots, Wait } from './parts.tsx'
import { type Meter, moved, START } from './progress.ts'

/** how often the number is read anew while something is waited for, ms: over 90 opens recorded it moved by 18 points in a second at
 *  most (measured), so by two between two looks */
const TICK_MS = 100

/** the wait as it is told, each language with a number of its own for as long as the paper is open. Only the time something is waited
 *  for counts, in the language waited for: none while the network is lost, nor while another language is read */
export function waiting(): (state: Pick<ReaderState, 'wait'>, now: number) => Wait | null {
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
    if (work) m = moved(m, work, since === null ? 0 : now - since)
    meters.set(target, m)
    ;[asked, since] = [target, now]
    return { stage, progress: Math.max(1, Math.floor(m.shown)) }
  }
}

const Now = createContext<Wait | null>(null)
/** the wait followed for as long as the bar in it stands, for what draws it there: the host's own (WaitWords) and the line
 *  (WaitLine), one number. The rest of the bar is rendered no more for it */
export function WaitOf({ controller, children }: { controller: ReaderController; children: ReactNode }): ReactNode {
  const [tell] = useState(waiting)
  const read = () => tell(controller.getState(), performance.now() / 1000)
  const [wait, setWait] = useState(read)
  // biome-ignore lint/correctness/useExhaustiveDependencies: one wait is followed for as long as the bar stands
  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const follow = () => {
      clearTimeout(timer)
      const now = read()
      setWait((was) => (JSON.stringify(was) === JSON.stringify(now) ? was : now))
      if (now && 'progress' in now) timer = setTimeout(follow, TICK_MS)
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

export const WaitWords = ({ draw }: { draw: NonNullable<Slots['wait']> }): ReactNode => draw(useContext(Now))

/** the line, there with the second stage: it leaves at the length it had, and a line of its own begins where the number does not go on
 *  from it (the next wait's, another language's) */
export function WaitLine(): ReactNode {
  const wait = useContext(Now)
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
      data-on={on || undefined}
      style={{ '--p': line.progress / 100 } as React.CSSProperties}
    />
  )
}
