// How far the work on a paper has come, in percent: what the steps done take, and the part had of the one under way, of what all of
// them take. A step takes its median, in seconds, of the 153 first prepares recorded on staging, one a paper (the rows' of the 90 of
// them that had a run after the layout; docs/PDF-READER.md §6.6). No clock is read here, and nothing is stored: a page read again, or
// opened over work under way, stands at the start of the step it finds
/**
 * The steps, in order: the prepare's, by our server's name for each (its record's `prepare.stage`; null before the first), then the
 * translation's: until the first of its rows, all of them, and what follows the last. `takes`: the median. `place`, a prepare's alone:
 * where it stands on the prepare's stretch of the line of a host that draws no wait (status.ts lineOf), which is where the stage starts
 * in the time a prepare takes, the mean of the two staging timelines measured 2026-11-11 (a new paper's, 2610.20266v1: 87.9 s; a
 * paper prepared again after a deploy, 2610.21924v1: 95.6 s)
 */
const STEPS: readonly (readonly [name: string | null, takes: number, place?: number])[] = [
  [null, 2.7, 0],
  ['fetching', 4.9, 0.02],
  ['compiling', 10, 0.12],
  ['units', 3.1, 0.52],
  ['laying-out', 6, 0.68],
  ['bundle', 1.5, 0.97],
  ['first row', 3.7],
  ['rows', 1.8],
  ['last row', 0.6],
]
const FIRST = 6,
  ROWS = 7
/** the step of a prepare's stage: the one before the first, for a stage this reader does not know */
const stepOf = (stage: string | null) =>
  Math.max(
    0,
    STEPS.findIndex(([s]) => s === stage),
  )
/** a prepare's stage as the share of the prepare's stretch that line stands at. No time-based creeping: it moves as the stage does */
export const prepareShare = (stage: string | null): number => STEPS[stepOf(stage)]?.[2] ?? 0
/** a number counts up to another: what is left of the way falls to a third in this many seconds, so that it is there in some 0.4 */
const EASE = 0.1
export const counted = (from: number, to: number, dt: number): number => from + (to - from) * (1 - Math.exp(-dt / EASE))
/** a step past its median goes on by this much a second, to LATE at most */
const SLOW = 1 / 3,
  LATE = 90
const sum = (from: number, to: number) => STEPS.slice(from, to).reduce((n, [, takes]) => n + takes, 0)

/** what the work is at: the prepare's stage, or the translation's rows */
export type Work = { prepare: string | null } | { got: number; total: number }
/** one language's number, `shown`, 0 to 99 (under 0: none yet), with the step it saw last, for how long, whether the paper was
 *  prepared meanwhile, and the rows there were as that ended (made from its first units: the first to come after them is awaited) */
export interface Meter {
  readonly shown: number
  readonly step: number
  readonly past: number
  readonly made: boolean
  readonly from: number
}
export const START: Meter = { shown: -1, step: -1, past: 0, made: false, from: 0 }
/** the number `dt` seconds of waiting later, the work at `w`. Within a step it goes slower and slower, never to the step's end, and by
 *  their count over the rows. It only grows, over whatever the work goes back to (a paper prepared again), and never says the end */
export function moved(m: Meter, w: Work, dt: number, still = false): Meter {
  const rows = 'got' in w ? w : null
  const from = rows && m.step >= 0 && m.step < FIRST ? rows.got : m.from
  const step = 'prepare' in w ? stepOf(w.prepare) : FIRST + (w.got > from ? (w.got < w.total ? 1 : 2) : 0)
  const past = step === m.step ? m.past + dt : 0
  const made = m.made || step < FIRST
  const start = made ? 0 : FIRST
  const takes = STEPS[step]?.[1] ?? 0
  const had = rows && step === ROWS ? rows.got / rows.total : 1 - Math.exp(-past / takes)
  const want = (100 * (sum(start, step) + takes * had)) / sum(start, STEPS.length)
  const eased = m.shown < 0 || still ? want : counted(m.shown, want, dt)
  const late = past > takes ? Math.min(LATE, m.shown + dt * SLOW) : 0
  return { shown: Math.min(99, Math.max(m.shown, eased, late)), step, past, made, from }
}
