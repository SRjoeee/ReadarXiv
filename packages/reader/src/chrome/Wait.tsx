// What the reader still waits for, as two facts for a host to draw beside the display switch (parts.tsx Slots `wait`): its stage
// (status.ts waitOf) and one number for the whole of the work (progress.ts), which the line at the bar's foot is drawn from too
import { createContext, type ReactNode, useContext, useLayoutEffect, useRef, useState } from 'react'
import type { ReaderController, ReaderState } from './model.ts'
import type { Slots, Wait } from './parts.tsx'
import { meter } from './progress.ts'
import { underWay, waitOf } from './status.ts'

/** how often the number is read anew while something is waited for, ms: over 90 opens recorded it moved by 18 points in a second at
 *  most (measured), so by two between two looks */
const TICK_MS = 100

/** the wait as it is told: each wait's number its own, grown from its start to its end, and its stage never back to the first. A
 *  language or a display chosen before it is over goes on with it, and so does the network, lost and found */
export function waiting(): (state: ReaderState, now: number) => Wait | null {
  let say: ReturnType<typeof meter> | null = null,
    rest = false,
    progress = 1
  return (state, now) => {
    const stage = waitOf(state)
    if (stage === 'lost') return null
    if (!stage) {
      ;[say, rest, progress] = [null, false, 1]
      return null
    }
    rest ||= stage === 'rest'
    if (underWay(state)) {
      say ??= meter()
      progress = Math.max(1, Math.floor(say({ place: state.preparing?.progress ?? null, ...state.translated }, now)))
    }
    return { stage: rest ? 'rest' : 'first', progress }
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
      setWait((was) => (was?.stage === now?.stage && was?.progress === now?.progress ? was : now))
      if (now) timer = setTimeout(follow, TICK_MS)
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

/** the line, there with the second stage: it leaves at the length it had, and the next wait's begins at its own start */
export function WaitLine(): ReactNode {
  const wait = useContext(Now)
  const line = useRef({ wait: 0, on: false, progress: 0 }).current
  const on = wait?.stage === 'rest'
  if (on) {
    if (!line.on) line.wait++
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
