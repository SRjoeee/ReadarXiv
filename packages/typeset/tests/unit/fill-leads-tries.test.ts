// S.fill.leads: the states the fill leadings' search tries are read off B.break's lines alone (whether every token is set, and,
// for a run of a unit, whether the fit's pages are kept), which the placement moves neither of; only the lay the search keeps
// for the page's fill is placed (fillLaid), and it is the layout layoutAt gives at its state, whatever the placement moves (the
// last lines held to the original's, a unit whose last line its gap's floor stops). Hand-made tokens and blocks: a character
// half an em, a space a quarter.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { laidOut } from '../../src/breaker/place.ts'
import type { Token } from '../../src/breaker/tokens.ts'
import { layoutAt } from '../../src/fit/at.ts'
import type { FitBlock, FitParams, FitState, Layout } from '../../src/fit/types.ts'
import { layoutUnit2 } from '../../src/fit/walk.ts'
import { resolveRules } from '../../src/rules-for.ts'
import { fillLeadsOf } from '../../src/shared/fill-leads.ts'

vi.mock('../../src/breaker/place.ts', async (original) => {
  const m = await original<typeof import('../../src/breaker/place.ts')>()
  return { ...m, laidOut: vi.fn(m.laidOut) }
})

const S = 10
/** a block of `n` lines `pitch` apart from baseline `top` down, `width` wide from x 72, on page `page` */
const block = (top: number, n: number, { width = 72, pitch = 12, page = 1 } = {}): FitBlock => {
  const B = Array.from({ length: n }, (_, k) => top - pitch * k)
  return {
    page,
    rects: B.map((b) => [page, 72, b - 2, 72 + width, b + 8]),
    x0: 72,
    x1: 72 + width,
    top: B[0]! + 8,
    bottom: B.at(-1)! - 2,
    h: 10,
    pitch,
    pitch0: pitch,
    B,
    exact: B.map(() => true),
    sizes: B.map(() => S),
    free: 0,
    indent: 0,
    centred: false,
    measures: null,
    after: 0,
    flow: 0,
  } as unknown as FitBlock
}
const word = (s: string): Token => ({ s, cls: 'latin', w100: 50 * s.length, st: {}, face: {} }) as unknown as Token
const space = { space: true, w100: 25 } as unknown as Token
/** `n` words of four letters: 20 pt each, three a line of 72 pt */
const words = (n: number): Token[] =>
  Array.from({ length: n }, (_, i) => (i ? [space, word('abcd')] : [word('abcd')])).flat()
const rules = resolveRules('de').params as unknown as FitParams
const params = (over: Partial<FitParams> = {}): FitParams =>
  ({
    ...rules,
    borrow: 0,
    hyphen: false,
    lineskip: null,
    halfLead: null,
    measure: { w100: (s: string) => 50 * [...s].length, ink100: () => ({ a: 70, d: 20 }), inkRight100: () => null },
    ...over,
  }) as unknown as FitParams
/** a unit as fillLeadsOf reads it: its fit's layout made by the walk */
const unitOf = (tokens: Token[], blocks: FitBlock[], P: FitParams) => ({
  tokens,
  blocks,
  s: S,
  P,
  layout: layoutUnit2(tokens, blocks, S, P) as Layout,
})
type Unit = ReturnType<typeof unitOf> & {
  fillLead?: number | null
  fillLaid?: { state: FitState; lead: number | null; l: Layout }
}
/** fillLeadsOf on the unit, the placements it made counted */
const leadsOf = (u: Unit, fillLead = 2) => {
  vi.mocked(laidOut).mockClear()
  fillLeadsOf(u, { fillLead, fillLeadRel: null })
  return vi.mocked(laidOut).mock.calls.length
}

beforeEach(() => {
  vi.mocked(laidOut).mockClear()
})

describe('the fill leadings’ search places only the lay it keeps', () => {
  it('a unit with room under it: the loosest leading found, its lay placed once, as layoutAt lays that state', () => {
    // (eight words in three lines of a block of six: every leading up to the top sets it)
    const u: Unit = unitOf(words(8), [block(700, 6)], params())
    const placed = leadsOf(u)
    expect(u.fillLead).toBeGreaterThan(u.layout.state.lead)
    expect(placed).toBe(1)
    const st = { ...u.layout.state, box: true, lead: u.fillLead as number }
    expect(u.fillLaid!.l).toEqual(layoutAt(u.tokens, u.blocks, S, u.P, st))
  })

  it('a unit that fills its block: no looser leading sets it, and the fitted one’s lay is the one placed', () => {
    const u: Unit = unitOf(words(18), [block(700, 6)], params())
    const placed = leadsOf(u)
    expect(u.fillLead).toBe(u.layout.state.lead)
    expect(placed).toBe(1)
    expect(u.fillLaid!.l).toEqual(layoutAt(u.tokens, u.blocks, S, u.P, { ...u.layout.state, box: true }))
  })

  it('a placement that moves the last lines (X.lastLines): the kept lay as layoutAt places it, the tries read unplaced', () => {
    const u: Unit = unitOf(words(8), [block(700, 6)], params({ lastLines: true } as Partial<FitParams>))
    const placed = leadsOf(u)
    expect(placed).toBe(1)
    const st = { ...u.layout.state, box: true, lead: u.fillLead as number }
    expect(u.fillLaid!.l).toEqual(layoutAt(u.tokens, u.blocks, S, u.P, st))
  })

  it('a unit the page fill’s floor stops (its gap under it no tighter than its lines): the closer search places nothing', () => {
    // (a block of four lines, its fit at 1.4: three slots, 16.8 apart, its three lines on them; the next line of the column 12
    // under its last baseline, so the box state's floor stands at 668.8, over the third slot (666.4): no looser state sets it,
    // and the closer search finds the leading it keeps without a lay)
    const P = params({ halfLead: { head: false, foot: true, below: 12 } } as Partial<FitParams>)
    const u: Unit = unitOf(words(8), [block(700, 4)], P)
    u.layout = layoutAt(u.tokens, u.blocks, S, P, { ...u.layout.state, lead: 1.4 })
    expect(u.layout.clipped).toBe(false)
    expect(layoutAt(u.tokens, u.blocks, S, P, { ...u.layout.state, box: true }).clipped).toBe(true)
    const placed = leadsOf(u)
    expect(u.fillLead).toBeLessThan(1.4)
    expect(u.fillLaid).toBeUndefined()
    expect(placed).toBe(0)
  })
})
