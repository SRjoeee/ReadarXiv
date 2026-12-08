// The fill behind and the frame round a group's text (SpanAt.box: `\colorbox`, `\fcolorbox`, `\fbox`) are drawn round the
// group's translation: one box per laid piece of its run (TeX's box breaks nowhere; a run the typesetter breaks is boxed piece by
// piece, the lead's ruling A1), its padding scaled as its text is, its height never less than the run's ink with that padding
// (emit/display.ts displayBoxes, Laid.boxes). The box is the unit's ink, erased with its text: drawn nowhere, the original's
// fill stood where TeX set it, over other translated words. A member with no such group states none. Laid through layPage over
// hand-made parts. Words of our own.
import type { Part, Placed, Row } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { layPage } from '../../src/lay/entry.ts'
import { rulesFor } from '../../src/rules-for.ts'
import type { Laid, Metrics, Rows } from '../../src/types.ts'

const CJK = /[⺀-鿿　-〿＀-￯]/u
const em = (size: number, t: string) =>
  [...t].reduce((s, ch) => s + size * (CJK.test(ch) ? 1 : /[ .,]/u.test(ch) ? 0.25 : 0.5), 0)
const metrics: Metrics = {
  ready: () => true,
  advance: (_f, size, t) => em(size, t),
  ink: (_f, size, t) => [0.7 * size, 0.2 * size, em(size, t)],
}
const id = 'd'.repeat(64)
type Content = Extract<Row, { ok: true }>['content']
type SpanAt = NonNullable<Placed['spans']>[number][1]
/** a member on two lines from x 60 to 260 at 10 pt, its group `3` stated as given */
const unit = (venue: SpanAt): Placed => ({
  ord: 0,
  kind: 'para',
  text: id,
  lead: 12,
  style: { role: 'serif', size: 10, design: 'NimbusRomNo9L-Regu' },
  align: 'l',
  lines: [
    [1, 0, 60, 260, 700, 707, 698, 60, 260, 0, 10],
    [1, 0, 60, 260, 688, 695, 686, 60, 260, 0, 10],
  ],
  room: { below: 23, next: 34 },
  els: [],
  spans: [['3', venue]],
})
const part = (m: Placed): Part => ({
  format: 1,
  page: 1,
  paper: { faces: { fonts: [['NimbusRomNo9L-Regu', 100]] }, bases: 1 },
  flows: [[m]],
})
const lay = (m: Placed, c: Content, to: string): Laid => {
  const r: Row = { id, ok: true, by: 'test', content: c }
  const rows: Rows = { get: (k) => (k === id ? r : undefined), done: true }
  const laid = layPage(part(m), rows, rulesFor(to), metrics).members[0]!
  expect(laid.state).toBe('laid')
  return laid
}
const LATIN: Content = [
  { t: 'text', s: 'In ' },
  { t: 'span', id: '3', content: [{ t: 'text', s: 'the long road that climbs over the hills to the lakes' }] },
  { t: 'text', s: ', then plain words.' },
]
const HAN: Content = [
  { t: 'text', s: '载于' },
  { t: 'span', id: '3', content: [{ t: 'text', s: '翻过连绵的群山通往遥远北方湖泊的那条漫长而古老的道路' }] },
  { t: 'text', s: '，然后是平常的话。' },
]
/** each drawn text run of the laid member with its line's baseline, its place and its characters' offsets where it states them */
const runsOf = (laid: Laid) =>
  laid.lines.flatMap(([y, , , items]) =>
    items.flatMap((it) => ('src' in it ? [] : [{ y, s: it.s, x: it.x, dx: (it as { dx?: number[] }).dx }])),
  )
/** where a character is drawn on a baseline: its run's place, and its offset in it where the run states one */
const charX = (laid: Laid, y: number, ch: string): number | undefined => {
  for (const r of runsOf(laid)) {
    if (r.y !== y) continue
    const i = [...r.s].indexOf(ch)
    if (i === 0) return r.x
    if (i > 0 && r.dx) return r.x + r.dx[i]!
  }
  return undefined
}
const r3 = (v: number) => Math.round(v * 1000) / 1000

describe('a group’s box drawn round its translation', () => {
  // (\colorbox{yellow}{…} at 10 pt: \fboxsep 3 on every side, its text's height 7 and depth 2 on A)
  const BOX = { left: 3, right: 3, up: 10, down: 5, fill: 0xffff00 }
  for (const [to, content, first] of [
    ['de', LATIN, 'the'],
    ['zh', HAN, '翻'],
  ] as const)
    it(`${to}: one box per laid piece of the group’s run, its padding at the drawn size, never under the run’s ink`, () => {
      const laid = lay(unit({ cmd: 'colorbox', box: BOX }), [...content], to)
      const boxes = laid.boxes ?? []
      const baselines = [...new Set(runsOf(laid).map((r) => r.y))]
      // (the group is longer than a line: broken, a box round each piece)
      expect(baselines.length).toBeGreaterThanOrEqual(2)
      expect(boxes.length).toBe(baselines.length)
      const size = laid.fit!.size
      const pad = (3 / 10) * size
      boxes.forEach((b, k) => {
        const base = baselines[k]!
        expect(b.fill).toBe(0xffff00)
        expect(b.rule).toBeUndefined()
        // (as TeX measured it, or the run's ink and the padding where that reaches further: an ideograph's 0.88 em)
        expect(b.y1 - base).toBeGreaterThanOrEqual(r3((10 / 10) * size) - 0.001)
        expect(base - b.y0).toBeGreaterThanOrEqual(r3((5 / 10) * size) - 0.001)
        if (to === 'zh') expect(r3(b.y1 - base)).toBe(r3(Math.max(size, 0.88 * size + pad)))
      })
      // (it begins its padding before the group's first character)
      const start = charX(laid, baselines[0]!, first)
      if (start !== undefined) expect(r3(boxes[0]!.x0)).toBe(r3(start - pad))
    })
  it('a frame: its rule at the drawn size, in its colour; no fill', () => {
    const laid = lay(
      unit({ cmd: 'fbox', box: { left: 3.4, right: 3.4, up: 10.4, down: 5.4, rule: [0.4, 0] } }),
      [...LATIN],
      'de',
    )
    const size = laid.fit!.size
    expect(laid.boxes?.length).toBeGreaterThan(0)
    for (const b of laid.boxes!) {
      expect(b.fill).toBeUndefined()
      expect(b.rule![1]).toBe(0)
      expect(r3(b.rule![0])).toBe(r3((0.4 / 10) * size))
    }
  })
  it('a group that fits its line: one box, holding the whole run', () => {
    const short: Content = [
      { t: 'text', s: 'In ' },
      { t: 'span', id: '3', content: [{ t: 'text', s: 'red' }] },
      { t: 'text', s: ', then plain words.' },
    ]
    const laid = lay(unit({ cmd: 'colorbox', box: BOX }), short, 'de')
    expect(laid.boxes?.length).toBe(1)
  })
  it('a member with no boxed group states none', () => {
    const laid = lay(unit({ cmd: 'colorbox' }), [...LATIN], 'de')
    expect('boxes' in laid).toBe(false)
  })
})
