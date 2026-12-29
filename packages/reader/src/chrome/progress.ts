// How far the work on a paper has come, in percent: what the steps done take, and the part had of the one under way, of what all of
// them take. A step takes its median, in seconds, of the 153 first prepares recorded on staging, one a paper (the rows' of the 90 of
// them that had a run after the layout; docs/PDF-READER.md §6.6). No clock is read here, and nothing is stored: a page read again, or
// opened over work under way, stands at the start of the step it finds
/**
 * The prepare's steps: our server's record's `prepare.stage` (its PREPARE_STAGES in order; null before the first), what each takes,
 * and its fixed place on the prepare's stretch of the line of a host that draws no wait (status.ts lineOf): where the stage starts in
 * the time a prepare takes, the mean of the two staging timelines measured 2026-11-11 (a new paper's, 2610.20266v1: 87.9 s; a paper
 * prepared again after a deploy, 2610.21924v1: 95.6 s)
 */
const STEPS: readonly (readonly [stage: string | null, takes: number, place: number])[] = [
  [null, 2.7, 0],
  ['fetching', 4.9, 0.02],
  ['compiling', 10, 0.12],
  ['units', 3.1, 0.52],
  ['laying-out', 6, 0.68],
  ['bundle', 1.5, 0.97],
]
/** the step of a stage: the one before the first, for a stage this reader does not know */
const stepOf = (stage: string | null) =>
  Math.max(
    0,
    STEPS.findIndex(([s]) => s === stage),
  )
/** a prepare's stage as the share of the prepare's stretch that line stands at. No time-based creeping: it moves as the stage does */
export const prepareShare = (stage: string | null): number => STEPS[stepOf(stage)]?.[2] ?? 0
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

/** what the work is at: the prepare's stage, or the translation's rows */
export type Work = { prepare: string | null } | { got: number; total: number }
/** one language's number, `shown`, 0 to 99 (under 0: none yet), and what it stands on: the step it saw last and how long it has been
 *  at it, whether the paper was prepared meanwhile, and of the rows, those there were as the step began and whether more have come */
export interface Meter {
  readonly shown: number
  readonly step: number
  readonly past: number
  readonly making: boolean
  readonly from: number
  readonly came: boolean
}
export const START: Meter = { shown: -1, step: -2, past: 0, making: false, from: 0, came: false }
/** the number `dt` seconds of waiting later, the work at `w`. It only grows, over whatever the work goes back to (a paper prepared
 *  again), and never says the end */
export function moved(m: Meter, w: Work, dt: number): Meter {
  const rows = 'prepare' in w ? null : w
  const step = 'prepare' in w ? stepOf(w.prepare) : -1
  const got = rows?.got ?? 0
  let { past, making, from, came } = m
  past += dt
  if (step !== m.step) [past, making, from, came] = [0, making || step >= 0, got, false]
  const whole = !!rows && got > 0 && got >= rows.total
  // (the first of the rows, then the last of them: each begins a part of its own)
  if (rows && (came ? whole && from < got : got > from)) [past, from, came] = [0, whole ? got : from, true]
  const s = STEPS[step]
  const before = making ? sum(s ? STEPS.slice(0, step) : STEPS) : 0
  const had = s
    ? part(past, s[1])
    : (came ? FIRST : part(past, FIRST)) +
      (rows?.total ? (ROWS * got) / rows.total : 0) +
      (came && whole ? part(past, TAIL) : 0)
  const want = (100 * (before + had)) / ((making ? sum(STEPS) : 0) + FIRST + ROWS + TAIL)
  const eased = m.shown < 0 ? want : m.shown + (want - m.shown) * (1 - Math.exp(-dt / EASE))
  const late = past > (s ? s[1] : came ? ROWS : FIRST) ? Math.min(LATE, m.shown + dt * SLOW) : 0
  return { shown: Math.min(99, Math.max(m.shown, eased, late)), step, past, making, from, came }
}
