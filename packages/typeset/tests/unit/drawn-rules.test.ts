// The lines TeX drew under or through a group's text (SpanAt.rules: ulem.sty's `\uline`, its `\emph`, the kernel's
// `\underline`) are drawn under the group's translation: one rectangle per laid line of its run, at its offset below the
// baseline and its thickness scaled as its text is (in ems of the group's size on A, at the size it is drawn at), in the fill its
// text names, else none (emit/display.ts displayRules, Laid.rules). The line is the unit's ink, erased with its text: drawn
// nowhere, a reader saw the venue of a reference neither underlined nor, under ulem, upright. A member with no such group
// states none. Laid through layPage over hand-made parts. Words of our own.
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

describe('a group’s lines drawn under its translation', () => {
  for (const [to, content, first] of [
    ['de', LATIN, 'the'],
    ['zh', HAN, '翻'],
  ] as const)
    it(`${to}: one rectangle per laid line of the group’s run, at its offset and thickness at the drawn size`, () => {
      const laid = lay(unit({ cmd: 'uline', rules: [[2.69, 0.4]] }), [...content], to)
      const rules = laid.rules ?? []
      const baselines = [...new Set(runsOf(laid).map((r) => r.y))]
      // (the group wraps: its run on both lines, a rectangle under each)
      expect(baselines.length).toBeGreaterThanOrEqual(2)
      expect(rules.length).toBe(baselines.length)
      const size = laid.fit!.size
      rules.forEach(({ x0, y0, x1, y1, fill }, k) => {
        const base = baselines[k]!
        expect(r3((y0 + y1) / 2)).toBe(r3(base - (2.69 / 10) * size))
        expect(r3(y1 - y0)).toBe(r3((0.4 / 10) * size))
        expect(x1).toBeGreaterThan(x0)
        expect(fill).toBeUndefined()
      })
      // (it begins where the group's first character is drawn, and ends where the mark after the group begins: the words
      // after it are not under it)
      const start = charX(laid, baselines[0]!, first)
      if (start !== undefined) expect(r3(rules[0]!.x0)).toBe(r3(start))
      // (a Latin run's characters state no offsets: the word after the mark, then)
      const after =
        to === 'zh'
          ? charX(laid, baselines.at(-1)!, '，')
          : runsOf(laid).find((r) => r.y === baselines.at(-1) && r.s.startsWith('then'))?.x
      expect(after).toBeDefined()
      expect(rules.at(-1)!.x1).toBeLessThanOrEqual(after! + 0.001)
    })
  it('a stroke through (a negative offset) is drawn above the baseline; two rules, two rectangles a line', () => {
    const laid = lay(
      unit({
        cmd: 'uline',
        rules: [
          [-2.37, 0.4],
          [2.69, 0.4],
        ],
      }),
      [...LATIN],
      'de',
    )
    const base = laid.lines[0]![0]
    const onFirst = (laid.rules ?? []).filter(({ y0 }) => Math.abs(y0 - base) < 5)
    expect(onFirst.length).toBe(2)
    expect(onFirst.some(({ y0 }) => y0 > base)).toBe(true)
  })
  it('in the fill its group names', () => {
    const laid = lay(unit({ cmd: 'uline', rules: [[2.69, 0.4]], colour: 0x0000ff }), [...LATIN], 'de')
    expect(laid.rules?.length).toBeGreaterThan(0)
    expect((laid.rules ?? []).every((r) => r.fill === 0x0000ff)).toBe(true)
  })
  it('in the colour the part states of its lines, where their colour is not its text’s (a black line under red letters)', () => {
    const laid = lay(unit({ cmd: 'uline', rules: [[2.69, 0.4]], colour: 0xff0000, ruleColour: 0 }), [...LATIN], 'de')
    expect(laid.rules?.length).toBeGreaterThan(0)
    expect((laid.rules ?? []).every((r) => r.fill === 0)).toBe(true)
  })
  it('a group inside the one that states the lines, holding the same text: one line under the run, in the stated colour', () => {
    const m = unit({ cmd: 'uline', rules: [[2.69, 0.4]], ruleColour: 0 })
    m.spans = [...m.spans!, ['4', { cmd: 'textcolor', colour: 0xff0000 }]]
    const nested: Content = [
      { t: 'text', s: 'In ' },
      { t: 'span', id: '3', content: [{ t: 'span', id: '4', content: [{ t: 'text', s: 'the long road' }] }] },
      { t: 'text', s: ', then plain words.' },
    ]
    const laid = lay(m, nested, 'de')
    expect(laid.rules?.length).toBe(1)
    expect(laid.rules![0]!.fill).toBe(0)
  })
  it('a member with no group of lines states none', () => {
    const laid = lay(unit({ cmd: 'uline' }), [...LATIN], 'de')
    expect('rules' in laid).toBe(false)
  })
  it('a reply that drops the group draws no line', () => {
    const laid = lay(
      unit({ cmd: 'uline', rules: [[2.69, 0.4]] }),
      [{ t: 'text', s: 'In plain words alone, then more.' }],
      'de',
    )
    expect('rules' in laid).toBe(false)
  })
})
