// X.at: a unit laid at one state of the fit, with no search (the page fill's), held by the walk's, the chain's and the
// fill's replays on the corpus.
import { type Broken, breakLines } from '../breaker/break.ts'
import { laidOut } from '../breaker/place.ts'
import { slotsAt } from '../breaker/slots.ts'
import type { Token } from '../breaker/tokens.ts'
import type { FitBlock, FitParams, FitState, Layout } from './types.ts'

/** a unit's lines at one state of the fit, B.break's, not yet placed (layoutAt's first half): what a search reads of a state
 *  it tries (`r.rest`, `r.total`, each line's page and first token), the placement left to the one it keeps (laidOut) */
export function brokenAt(
  tokens: readonly Token[],
  blocks: readonly FitBlock[],
  s: number,
  P: FitParams,
  st: FitState,
): { r: Broken; st: FitState; f: number } {
  const f = s * st.scale
  return { r: breakLines(tokens, slotsAt(blocks, st, P, s), f, st, P, st.scale, true, blocks), st, f }
}
/**
 * A unit laid at one state of the fit, with no search (the page fill's, fillPage: a unit's fitted state at another
 * leading, tracking or size): layoutUnit2's answer, clipped where the state does not set every token in the text's order
 */
export function layoutAt(
  tokens: readonly Token[],
  blocks: readonly FitBlock[],
  s: number,
  P: FitParams,
  st: FitState,
): Layout {
  return laidOut(brokenAt(tokens, blocks, s, P, st), s, P, 1, blocks)
}
