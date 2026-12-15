// X.runs and X.further: a unit split by its displays is laid a run at a time wherever its runs can be told apart, and what one run
// cannot fit is that run's matter alone (docs/PDF-READER.md §18.7). A paragraph of three stretches, the first two six lines of
// room each for five lines of text, the last one line of room for a line and a half, the paragraph ending with its third
// display: the last stretch fits at no state of the walk down to the floor, so the unit's one layout was clipped and the fit's
// further step (the size on below the floor) set the WHOLE paragraph at the size the last stretch needs, every stretch small
// and the roomy ones half empty (a Japanese paragraph of the owner's report of 2026-12-16, its translation's verb after the
// display that ends the paragraph). Now each run is laid at the first state at which its own text fits its own slots, and the
// run that fits at none takes the further steps alone, never set smaller than the unit as one is. Hand-made parts and runs: a
// CJK character half its size wide, a Latin letter half its size.
import type { Part, Placed, Row } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import type { Token } from '../../src/breaker/tokens.ts'
import { layoutRuns } from '../../src/fit/runs.ts'
import type { FitBlock, FitParams } from '../../src/fit/types.ts'
import { layoutUnit2 } from '../../src/fit/walk.ts'
import { layPage } from '../../src/lay/entry.ts'
import { resolveRules, rulesFor } from '../../src/rules-for.ts'
import type { Laid, Metrics, Rows } from '../../src/types.ts'

const metrics: Metrics = {
  ready: () => true,
  advance: (_f, size, t) => (size * [...t].length) / 2,
  ink: () => [0.7, 0.2, 0],
}
const id = 'c'.repeat(64)
/** a text line of the column from x 72 to 300 at baseline `y`, size 10 */
const text = (y: number): Placed['lines'][number] => [1, 0, 72, 300, y, y + 7, y - 2, 72, 300, 0, 10]
/** a display's row (KEPT) at baseline `y` */
const shown = (y: number): Placed['lines'][number] => [1, 0, 150, 250, y, y + 8, y - 3, 72, 300, 1, 10]
const six = (y0: number) => Array.from({ length: 6 }, (_, k) => text(y0 - 12 * k))
/** six lines of text, display 1, six lines, display 3, one line, display 5 (the paragraph ends with it) */
const member: Placed = {
  ord: 0,
  kind: 'para',
  text: id,
  lead: 12,
  style: { role: 'serif', size: 10, design: 'NimbusRomNo9L-Regu' },
  align: 'j',
  lines: [...six(700), shown(626), ...six(610), shown(536), text(520), shown(506)],
  els: [
    ['1', { kind: 'display', keep: 1, ink: [[1, 150, 623, 250, 634, 626]] }],
    ['3', { kind: 'display', keep: 1, ink: [[1, 150, 533, 250, 544, 536]] }],
    ['5', { kind: 'display', keep: 1, ink: [[1, 150, 503, 250, 514, 506]] }],
  ],
  room: { below: 14, next: 20 },
}
const part = {
  format: 1,
  page: 1,
  paper: { faces: { fonts: [['NimbusRomNo9L-Regu', 100]] } },
  flows: [[member]],
} as Part
// (a Han character and the ideographic full stop, written as escapes)
const HAN = '\u6587',
  STOP = '\u3002'
/** the reply: 200 characters before display 1 and between displays 1 and 3 (five lines of 45 at the original's size), and
 *  `last` characters between displays 3 and 5 with `after` more after display 5, where the paragraph has no line */
const row = (last: number, after = 0): Row => ({
  id,
  ok: true,
  by: 'test',
  content: [
    { t: 'text', s: HAN.repeat(200) },
    { t: 'el', id: '1' },
    { t: 'text', s: HAN.repeat(200) },
    { t: 'el', id: '3' },
    { t: 'text', s: HAN.repeat(last) },
    { t: 'el', id: '5' },
    ...(after ? [{ t: 'text' as const, s: STOP.repeat(after) }] : []),
  ],
})
const laidOf = (r: Row): Laid => {
  const rows: Rows = { get: (k) => (k === id ? r : undefined), done: true }
  return layPage(part, rows, rulesFor('ja'), metrics).members[0]!
}
/** each stretch (before display 1, between 1 and 3, between 3 and 5, by its lines' baselines): the sizes its lines are drawn at,
 *  how many lines, its text */
const stretches = (m: Laid) => {
  const out = [0, 1, 2].map(() => ({ sizes: new Set<number>(), lines: 0, text: '' }))
  for (const [y, , , items] of m.lines) {
    const k = out[y > 626 ? 0 : y > 536 ? 1 : 2]!
    k.lines++
    for (const it of items)
      if ('size' in it) {
        k.sizes.add(Math.round(it.size * 1000) / 1000)
        k.text += it.s
      }
  }
  return out.map((k) => ({ ...k, sizes: [...k.sizes] }))
}

describe('a unit split by its displays: only the cramped run shrinks, below the floor where it must', () => {
  const floor = resolveRules('ja').params.floor as number

  it('lays the roomy stretches at the size each takes alone, the cramped one alone below the floor', () => {
    // (70 characters on one line of 228 pt: 57 at the floor's 0.8 and no tracking, 60 at its tightest; the first two stretches
    // fit at the original's size, five lines of their six)
    const m = laidOf(row(70))
    expect(m.state).toBe('laid')
    const [a, b, c] = stretches(m)
    expect(a).toMatchObject({ sizes: [10], lines: 5 })
    expect(b).toMatchObject({ sizes: [10], lines: 5 })
    expect(c!.lines).toBe(1)
    expect(c!.sizes).toHaveLength(1)
    expect(c!.sizes[0]).toBeLessThan(10 * floor)
  })

  it('sets the cramped stretch at the size the unit as one took, no smaller', () => {
    // (the unit as one, as laid before: every stretch at 6.75 pt, the further step's 0.675 below the floor, the size the last
    // stretch needs; its first two stretches three lines of their six)
    const [, , c] = stretches(laidOf(row(70)))
    expect(c!.sizes).toEqual([6.75])
  })

  it('draws the words the reply sets after the display that ends the paragraph where the unit as one draws them', () => {
    // (the paragraph ends with display 5: no line after it and no region of it (lay/read.ts: a display a unit ends with stays in
    // place), so the words after it go on on the last stretch's line, before it, in the reply's order)
    // (64 characters and 6 marks after the display: the last stretch as cramped as above)
    const [a, b, c] = stretches(laidOf(row(64, 6)))
    expect(c!.lines).toBe(1)
    expect(c!.text).toBe(HAN.repeat(64) + STOP.repeat(6))
    expect([a!.sizes, b!.sizes]).toEqual([[10], [10]])
  })

  it('lays a unit every run of which fits as before: none below the floor', () => {
    // (45 characters: one line at the original's size)
    expect(stretches(laidOf(row(45))).map((k) => k.sizes)).toEqual([[10], [10], [10]])
  })
})

// layoutRuns on hand-made runs: a word of four letters 20 pt at size 10, a space 2.5
const S = 10
const block = (top: number, n: number, after: number, width = 200): FitBlock =>
  ({
    page: 1,
    rects: Array.from({ length: n }, (_, k) => [1, 72, top - 12 * k - 2, 72 + width, top - 12 * k + 8]),
    x0: 72,
    x1: 72 + width,
    top: top + 8,
    bottom: top - 12 * (n - 1) - 2,
    h: 10,
    pitch: 12,
    pitch0: 12,
    B: Array.from({ length: n }, (_, k) => top - 12 * k),
    exact: Array.from({ length: n }, () => true),
    sizes: Array.from({ length: n }, () => S),
    free: 0,
    indent: 0,
    centred: false,
    measures: null,
    after,
    flow: after,
  }) as unknown as FitBlock
const word = { s: 'abcd', cls: 'latin', w100: 200, st: {} } as unknown as Token
const space = { space: true, w100: 25 } as unknown as Token
const words = (n: number): Token[] => Array.from({ length: n }, (_, i) => (i ? [space, word] : [word])).flat()
const region = (k: number) => ({ blockTo: k, w100: 0 }) as unknown as Token
const P: FitParams = {
  ...(resolveRules('de').params as unknown as FitParams),
  borrow: 0,
  hyphen: false,
  lineskip: null,
  measure: { w100: (s: string) => 50 * [...s].length, ink100: () => ({ a: 70, d: 20 }), inkRight100: () => null },
} as unknown as FitParams

describe('layoutRuns: a run that fits at no state takes the further steps alone', () => {
  // (run 0: three lines of 200 pt for eight words (two lines at size 10); run 1: one line of 200 pt for thirteen words, 227 pt at
  // the floor's 0.8 with the spaces at their least, 199 at 0.7)
  const tokens = [...words(8), region(0), ...words(13)]
  const blocks = [block(700, 3, 0), block(640, 1, 1)]

  it('lays none where a run is clipped and no further step is asked (the unit as one is laid instead)', () => {
    expect(layoutUnit2(tokens, blocks, S, P)!.clipped).toBe(true)
    expect(layoutRuns(tokens, blocks, S, P)).toBeNull()
  })

  it('sets the clipped run below the floor, alone, the roomy one at the original’s size', () => {
    const got = layoutRuns(tokens, blocks, S, P, null, { scale: P.floorMin as number })
    expect(got).not.toBeNull()
    const [a, b] = got!.runs
    expect(a!.layout.scale).toBe(1)
    expect(b!.layout.scale).toBeLessThan(P.floor as number)
    expect(b!.layout.knob).toBe('below-floor')
    expect(got!.layout.clipped).toBe(false)
  })

  it('lays none where the clipped run would come out smaller than the unit as one', () => {
    const own = layoutRuns(tokens, blocks, S, P, null, { scale: P.floorMin as number })!.runs[1]!.layout.scale
    expect(layoutRuns(tokens, blocks, S, P, null, { scale: own + (P.step as number) })).toBeNull()
  })

  it('lays the runs as before where each fits at a state of the walk', () => {
    const roomy = [...words(8), region(0), ...words(6)]
    expect(layoutRuns(roomy, blocks, S, P, null, { scale: P.floorMin as number })).toEqual(
      layoutRuns(roomy, blocks, S, P),
    )
  })
})
