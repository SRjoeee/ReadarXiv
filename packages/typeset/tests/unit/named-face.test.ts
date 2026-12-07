// A group whose part states its glyphs' face as taken instead of its name's (SpanAt.face: ulem.sty's `\emph`, upright and
// underlined) is drawn in that face, never in the name's turned on top of it; a group with no such statement is drawn as
// before, its command's face by its name (breaker/tokens.ts openStyle, docs/PDF-READER.md §18.114). A reference's venue
// `\emph{…}` set upright under ulem was drawn italic. Laid through layPage over hand-made parts. Words of our own.
import type { Part, Placed, Row } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { layPage } from '../../src/lay/entry.ts'
import { rulesFor } from '../../src/rules-for.ts'
import type { Metrics, Rows } from '../../src/types.ts'

const CJK = /[⺀-鿿　-〿＀-￯]/u
const em = (size: number, t: string) =>
  [...t].reduce((s, ch) => s + size * (CJK.test(ch) ? 1 : /[ .,]/u.test(ch) ? 0.25 : 0.5), 0)
const metrics: Metrics = {
  ready: () => true,
  advance: (_f, size, t) => em(size, t),
  ink: (_f, size, t) => [0.7 * size, 0.2 * size, em(size, t)],
}
const id = 'e'.repeat(64)
type Content = Extract<Row, { ok: true }>['content']
type SpanAt = NonNullable<Placed['spans']>[number][1]
/** a member on one line from x 60 to 536 at 10 pt, upright or italic, its group `3` stated as given */
const unit = (venue: SpanAt, slant?: 1): Placed => ({
  ord: 0,
  kind: 'para',
  text: id,
  lead: 12,
  style: { role: 'serif', size: 10, design: 'NimbusRomNo9L-Regu', ...(slant ? { slant } : {}) },
  align: 'l',
  lines: [[1, 0, 60, 536, 700, 707, 698, 60, 536, 0, 10]],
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
const content = (inner: string): Content => [
  { t: 'text', s: 'In ' },
  { t: 'span', id: '3', content: [{ t: 'text', s: inner }] },
  { t: 'text', s: ', 2031.' },
]
/** each drawn run's text and whether its face is slanted */
const drawn = (m: Placed, c: Content, to = 'de') => {
  const r: Row = { id, ok: true, by: 'test', content: c }
  const rows: Rows = { get: (k) => (k === id ? r : undefined), done: true }
  const laid = layPage(part(m), rows, rulesFor(to), metrics).members[0]!
  expect(laid.state).toBe('laid')
  return laid.lines.flatMap(([, , , items]) =>
    items.flatMap((it) =>
      'src' in it ? [] : [{ s: it.s, slanted: /italic|oblique/.test(it.face) || !!(it as { skew?: number }).skew }],
    ),
  )
}
const slantOf = (runs: ReturnType<typeof drawn>, s: string) => runs.find((r) => r.s.includes(s))?.slanted

describe('a stated face is taken instead of the name’s', () => {
  it('\\emph stated upright (SpanAt.face): drawn upright, as TeX set it under ulem', () => {
    const runs = drawn(unit({ cmd: 'emph', style: { role: 'serif', size: 10 }, face: 1 }), content('Tenth Workshop'))
    expect(slantOf(runs, 'Tenth')).toBe(false)
  })
  it('\\emph with no stated face: drawn italic by its name, as before', () => {
    const runs = drawn(unit({ cmd: 'emph' }), content('Tenth Workshop'))
    expect(slantOf(runs, 'Tenth')).toBe(true)
  })
  it('\\emph at another size, its style stated with no SpanAt.face: its name’s face, as before', () => {
    const runs = drawn(unit({ cmd: 'emph', style: { role: 'serif', size: 10 } }), content('Tenth Workshop'))
    expect(slantOf(runs, 'Tenth')).toBe(true)
  })
  it('\\emph stated italic in an italic member (SpanAt.face): drawn italic, never turned upright by its toggle', () => {
    const runs = drawn(
      unit({ cmd: 'emph', style: { role: 'serif', size: 10, slant: 1 }, face: 1 }, 1),
      content('every such map'),
    )
    expect(slantOf(runs, 'every')).toBe(true)
  })
  it('in Chinese: the venue stated upright is drawn upright', () => {
    const runs = drawn(
      unit({ cmd: 'emph', style: { role: 'serif', size: 10 }, face: 1 }),
      [
        { t: 'text', s: '载于' },
        { t: 'span', id: '3', content: [{ t: 'text', s: '第十届研讨会' }] },
        { t: 'text', s: '，2031。' },
      ],
      'zh',
    )
    expect(slantOf(runs, '研讨')).toBe(false)
    expect(
      drawn(unit({ cmd: 'emph' }), [{ t: 'span', id: '3', content: [{ t: 'text', s: '第十届研讨会' }] }], 'zh').find(
        (r) => r.s.includes('研讨'),
      )?.slanted,
    ).toBe(true)
  })
})
