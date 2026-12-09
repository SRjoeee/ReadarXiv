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
const part = (m: Placed, paper: Record<string, unknown> = {}): Part => ({
  format: 1,
  page: 1,
  paper: { faces: { fonts: [['NimbusRomNo9L-Regu', 100]] }, bases: 1, ...paper } as Part['paper'],
  flows: [[m]],
})
const lay = (m: Placed, c: Content, to: string, paper: Record<string, unknown> = {}): Laid => {
  const r: Row = { id, ok: true, by: 'test', content: c }
  const rows: Rows = { get: (k) => (k === id ? r : undefined), done: true }
  const laid = layPage(part(m, paper), rows, rulesFor(to), metrics).members[0]!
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
/** each drawn text run of the laid member with its line's baseline, its place, its size and its characters' offsets where it
 *  states them */
const runsOf = (laid: Laid) =>
  laid.lines.flatMap(([y, , , items]) =>
    items.flatMap((it) =>
      'src' in it ? [] : [{ y, s: it.s, x: it.x, size: it.size, dx: (it as { dx?: number[] }).dx }],
    ),
  )
/** where a character is drawn on a baseline: its run's place, and its offset in it where the run states one, else the advance
 *  of the run's text before it */
const charX = (laid: Laid, y: number, ch: string): number | undefined => {
  for (const r of runsOf(laid)) {
    if (r.y !== y) continue
    const i = [...r.s].indexOf(ch)
    if (i === 0) return r.x
    if (i > 0) return r.x + (r.dx ? r.dx[i]! : em(r.size, [...r.s].slice(0, i).join('')))
  }
  return undefined
}
const r3 = (v: number) => Math.round(v * 1000) / 1000

describe('a group’s box drawn round its translation', () => {
  // (\colorbox{yellow}{…} at 10 pt: \fboxsep 3 on every side, its text's height 7 and depth 2 on A)
  const BOX = { left: 3, right: 3, up: 10, down: 5, pad: [3, 3] as [number, number], fill: 0xffff00 }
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
      unit({ cmd: 'fbox', box: { left: 3.4, right: 3.4, up: 10.4, down: 5.4, pad: [3.4, 3.4], rule: [0.4, 0] } }),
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

describe('a group’s box drawn round its translation: the review of round fb2', () => {
  /** each laid line's baseline and edges, in the order laid */
  const linesOf = (laid: Laid) => laid.lines.map(([y]) => y)
  it('its side room is the line’s: the frame stands between its neighbours, never in their slots', () => {
    // (`\fbox{中}` between 前 and 後 at 10 pt: \fboxsep and \fboxrule, 3.4 a side)
    const FRAME = {
      left: 3.4,
      right: 3.4,
      up: 10.4,
      down: 5.4,
      pad: [3.4, 3.4] as [number, number],
      rule: [0.4, 0] as [number, number],
    }
    const han: Content = [
      { t: 'text', s: '前' },
      { t: 'span', id: '3', content: [{ t: 'text', s: '中' }] },
      { t: 'text', s: '後，然后是平常的话。' },
    ]
    const laid = lay(unit({ cmd: 'fbox', box: FRAME }), han, 'zh')
    const size = laid.fit!.size
    const y = linesOf(laid)[0]!
    const [b] = laid.boxes ?? []
    expect(b).toBeDefined()
    expect(b!.x0).toBeGreaterThanOrEqual(charX(laid, y, '前')! + size - 0.001)
    expect(b!.x1).toBeLessThanOrEqual(charX(laid, y, '後')! + 0.001)
    // (and its room before its text and after it, as TeX measured it, at the drawn size)
    expect(r3(charX(laid, y, '中')! - b!.x0)).toBe(r3((3.4 / 10) * size))
    // (a Latin group with a comma set right after it: the comma after the frame)
    const latin: Content = [
      { t: 'text', s: 'In ' },
      { t: 'span', id: '3', content: [{ t: 'text', s: 'red' }] },
      { t: 'text', s: ', then plain words.' },
    ]
    const de = lay(unit({ cmd: 'fbox', box: FRAME }), latin, 'de')
    const dy = linesOf(de)[0]!
    expect(de.boxes![0]!.x1).toBeLessThanOrEqual(charX(de, dy, ',')! + 0.001)
  })
  it('a group broken at a line’s end: each piece’s frame inside the measure, its room at both of its ends', () => {
    const FRAME = {
      left: 3.4,
      right: 3.4,
      up: 10.4,
      down: 5.4,
      pad: [3.4, 3.4] as [number, number],
      rule: [0.4, 0] as [number, number],
    }
    for (const [to, content] of [
      ['de', LATIN],
      ['zh', HAN],
    ] as const) {
      const laid = lay(unit({ cmd: 'fbox', box: FRAME }), [...content], to)
      const boxes = laid.boxes ?? []
      expect(boxes.length).toBeGreaterThanOrEqual(2)
      // (the member's lines run from x 60 to 260)
      for (const b of boxes) {
        expect(b.x0).toBeGreaterThanOrEqual(60 - 0.001)
        expect(b.x1).toBeLessThanOrEqual(260 + 0.001)
      }
    }
  })
  it('a fixed-width frame round a short word: its room over and under the text as read, not its room at the sides', () => {
    // (`\framebox[60pt]{red}`: 20 a side across, \fboxsep and \fboxrule over and under the text's ink, 7 over and 2 under)
    const WIDE = {
      left: 20,
      right: 20,
      up: 10.4,
      down: 5.4,
      pad: [3.4, 3.4] as [number, number],
      rule: [0.4, 0] as [number, number],
    }
    const short: Content = [
      { t: 'text', s: 'In ' },
      { t: 'span', id: '3', content: [{ t: 'text', s: 'red' }] },
      { t: 'text', s: ', then plain words.' },
    ]
    const laid = lay(unit({ cmd: 'framebox', box: WIDE }), short, 'de')
    const size = laid.fit!.size
    const y = linesOf(laid)[0]!
    const [b] = laid.boxes!
    // (the run's band as the drawing reads it, sentences.ts tokenBand: a Times-like face's 0.75 em over the baseline and 0.22
    // under it; with the room TeX left over and under the text's ink, never less than TeX's box)
    expect(r3(b!.y1 - y)).toBe(r3((Math.max(10.4, 7.5 + 3.4) / 10) * size))
    expect(r3(y - b!.y0)).toBe(r3((Math.max(5.4, 2.2 + 3.4) / 10) * size))
  })
  it('a formula drawn as a crop inside the group: the box holds the crop’s drawn ink', () => {
    // (a tall formula, 12 over its baseline and 8 under on A, inside `\colorbox`)
    const m: Placed = {
      ...unit({ cmd: 'colorbox', box: { left: 3, right: 3, up: 10, down: 5, pad: [3, 3], fill: 0xffff00 } }),
      els: [['4', { kind: 'math', ink: [[1, 150, 692, 170, 712, 700]] }]] as Placed['els'],
    }
    const content: Content = [
      { t: 'text', s: 'In ' },
      {
        t: 'span',
        id: '3',
        content: [
          { t: 'text', s: 'red ' },
          { t: 'el', id: '4' },
        ],
      },
      { t: 'text', s: ', then plain words.' },
    ]
    const laid = lay(m, content, 'de')
    const scale = laid.fit!.size / 10
    const y = linesOf(laid)[0]!
    const [b] = laid.boxes!
    expect(b!.y1 - y).toBeGreaterThanOrEqual(12 * scale + 3 * scale - 0.001)
    expect(y - b!.y0).toBeGreaterThanOrEqual(8 * scale + 3 * scale - 0.001)
  })
})

describe('a group’s box drawn round its translation: the cloud review of round fb2', () => {
  const FRAME = {
    left: 3.4,
    right: 3.4,
    up: 10.4,
    down: 5.4,
    pad: [3.4, 3.4] as [number, number],
    rule: [0.4, 0] as [number, number],
  }
  it('a boxed word that fits its empty line bare and not with its sides: cut, never set whole past the line’s end', () => {
    // (39 letters of 5 at 10 pt: 195 of the line's 200, 201.8 with the frame's 3.4 a side)
    const long: Content = [
      { t: 'text', s: 'In ' },
      { t: 'span', id: '3', content: [{ t: 'text', s: 'a'.repeat(39) }] },
    ]
    const laid = lay(unit({ cmd: 'fbox', box: FRAME }), long, 'de')
    for (const b of laid.boxes ?? []) expect(r3(b.x1)).toBeLessThanOrEqual(260)
    for (const r of runsOf(laid)) expect(r3(r.x + em(r.size, r.s))).toBeLessThanOrEqual(260)
  })
})
