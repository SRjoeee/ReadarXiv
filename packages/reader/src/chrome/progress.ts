// How far the work on a paper has come, in percent: what the steps done take, and the part had of the one under way, of what all of
// them take. A step takes its median, in seconds, of the 153 first prepares recorded on staging, one a paper (the rows' of the 90 of
// them that had a run after the layout; docs/PDF-READER.md §6.6). No clock is read but the page's own, from when it saw a step begin,
// and nothing is kept: a page read again, or opened over work under way, stands at the place of the step it finds
/** the prepare's steps: the place told of each (events.ts PREPARE_PLACES), and what it takes */
const STEPS: readonly (readonly [place: number, takes: number])[] = [
  [0, 2.7],
  [0.02, 4.9],
  [0.12, 10],
  [0.52, 3.1],
  [0.68, 6],
  [0.97, 1.5],
]
/** the translation's, after them: until the first of its rows, all of them, and what follows the last */
const FIRST = 3.7,
  ROWS = 1.8,
  TAIL = 0.6
/** what the number eases to is reached over this many seconds */
const EASE = 1.6
/** a step past its median goes on by this much a second, to LATE at most */
const SLOW = 1 / 3,
  LATE = 90
const sum = (steps: typeof STEPS) => steps.reduce((n, [, takes]) => n + takes, 0)
/** the part had of a step that takes `takes`, `past` after its start: slower and slower, never its end */
const part = (past: number, takes: number) => takes * (1 - Math.exp(-past / takes))

/** what the work is at: a place of the prepare's, or its rows (`place` null) */
export interface Work {
  place: number | null
  got: number
  total: number
}
/** one wait's number, 0 to 99: told what the work is at, how far that is at `now` (seconds, of any clock). It only grows, over
 *  whatever the work goes back to (a paper prepared again, another language's rows), and never says the end */
export function meter(): (w: Work, now: number) => number {
  let making = false,
    step = -2,
    from = 0,
    came = false,
    at = 0,
    shown = -1,
    last = 0
  return (w, now) => {
    const { place } = w
    const i = place === null ? -1 : STEPS.findLastIndex(([p]) => place >= p)
    if (i !== step) {
      ;[step, at, from, came] = [i, now, w.got, false]
      making ||= i >= 0
    }
    const whole = w.got > 0 && w.got >= w.total
    // (the first of the rows, then the last of them: each begins a part of its own)
    if (i < 0 && (came ? whole && from < w.got : w.got > from)) {
      if (whole) from = w.got
      ;[at, came] = [now, true]
    }
    const past = now - at
    const s = STEPS[i]
    const before = making ? sum(s ? STEPS.slice(0, i) : STEPS) : 0
    const had = s
      ? part(past, s[1])
      : (came ? FIRST : part(past, FIRST)) +
        (w.total ? (ROWS * w.got) / w.total : 0) +
        (came && whole ? part(past, TAIL) : 0)
    const want = (100 * (before + had)) / ((making ? sum(STEPS) : 0) + FIRST + ROWS + TAIL)
    const eased = shown < 0 ? want : shown + (want - shown) * (1 - Math.exp((last - now) / EASE))
    const late = past > (s ? s[1] : came ? ROWS : FIRST) ? Math.min(LATE, shown + (now - last) * SLOW) : 0
    last = now
    shown = Math.min(99, Math.max(shown, eased, late))
    return shown
  }
}
