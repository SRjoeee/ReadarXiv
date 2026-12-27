// B.tokens: an element the source ties to what stands before it (`Figure~\ref{x}`) is held to what precedes it in the
// translation, whatever its kind and though the translation states no tie; where the source writes a plain space a line breaks
// there as at any space (docs/PDF-READER.md §18.16). The part tells it: a piece's id is its place in its unit, so the tie is the
// piece one place before the element's, or before the groups' that open there. Laid through layPage over hand-made parts, a
// metric of whole ems: a CJK character 1 em, a space, a full stop or a comma 0.25 em, any other character 0.5 em.
import type { El, OutPiece, Part, Placed, Row, SpanAt } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { layPage } from '../../src/lay/entry.ts'
import { rulesFor } from '../../src/rules-for.ts'
import type { Metrics, Rows } from '../../src/types.ts'

const CJK = /[\u2e80-\u9fff\u3000-\u303f\uff00-\uffef]/u
const em = (size: number, t: string) =>
  [...t].reduce((s, ch) => s + size * (CJK.test(ch) ? 1 : /[\s.,]/u.test(ch) ? 0.25 : 0.5), 0)
const metrics: Metrics = {
  ready: () => true,
  advance: (_f, size, t) => em(size, t),
  ink: (_f, size, t) => [0.7 * size, 0.2 * size, em(size, t)],
}
const id = 'd'.repeat(64)
/** an element drawn as its ink, 8 pt wide on the first line's baseline */
const el = (kind: El['kind'], more: Partial<El> = {}): El => ({
  kind,
  ink: [[1, 150, 698, 158, 707, 700]],
  text: '12',
  ...more,
})
const TIE: El = { kind: 'space', ink: [], tie: 1 }
type Facts = { els: [string, El][]; spans?: [string, SpanAt][] }
/** a paragraph of eight lines on a measure of 102 pt from x 72, at 10 pt on a 12 pt pitch */
const para = (facts: Facts): Placed => ({
  ord: 0,
  kind: 'para',
  text: id,
  lead: 12,
  style: { role: 'serif', size: 10, design: 'NimbusRomNo9L-Regu' },
  align: 'j',
  lines: [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [1, 0, 72, 174, 700 - 12 * k, 707 - 12 * k, 698 - 12 * k, 72, 174, 0, 10]),
  room: { below: 40, next: 44 },
  ...facts,
})
/** the laid lines, each its items' text, the element (its ink, or its text 12) `#` */
const linesOf = (facts: Facts, content: OutPiece[], tag: string) => {
  const part: Part = {
    format: 1,
    page: 1,
    paper: { faces: { fonts: [['NimbusRomNo9L-Regu', 100]] } },
    flows: [[para(facts)]],
  }
  const row = { id, ok: true, by: 'test', content } as unknown as Row
  const rows: Rows = { get: (k) => (k === id ? row : undefined), done: true }
  const laid = layPage(part, rows, rulesFor(tag), metrics).members[0]!
  expect(laid.state).toBe('laid')
  if (laid.state !== 'laid') return []
  return laid.lines.map((l) =>
    l[3]
      .map((it) => ('src' in it ? '#' : it.s))
      .join('')
      .replace('12', '#')
      .trim(),
  )
}
/** the lines that begin with the element, the text before it of every length, so that some of them set it at a line's end */
const starts = (facts: Facts, before: string, of: OutPiece, tag: string, after = '所示的结果很好，然后继续。') =>
  Array.from({ length: 24 }, (_, n) =>
    linesOf(
      facts,
      [{ t: 'text', s: `${(tag === 'zh' ? '中' : 'aa ').repeat(n)}${before}` }, of, { t: 'text', s: after }],
      tag,
    ),
  )
    .flat()
    .filter((l) => l.startsWith('#')).length

// the unit's pieces: 0 a text, 1 the source's tie (or a text's end), 2 the element
const THE: OutPiece = { t: 'el', id: '2' }
const KINDS = [
  ['a citation', el('cite')],
  ['a reference’s number', el('num')],
  ['a formula', el('math')],
  ['a macro drawn as its text', el('umacro', { ink: [] })],
] as const

describe('an element the source ties to what stands before it is held there', () => {
  for (const [name, e] of KINDS)
    it(`${name}: first on no line where the source ties it, first on some where it writes a plain space`, () => {
      const tied: Facts = {
        els: [
          ['1', TIE],
          ['2', e],
        ],
      }
      const plain: Facts = { els: [['2', e]] }
      expect(starts(tied, '图 ', THE, 'zh')).toBe(0)
      expect(starts(tied, 'Bild ', THE, 'de', ' zeigt es gut.')).toBe(0)
      expect(starts(plain, '图 ', THE, 'zh')).toBeGreaterThan(0)
      expect(starts(plain, 'Bild ', THE, 'de', ' zeigt es gut.')).toBeGreaterThan(0)
    })
  it('where the translation writes no space there', () => {
    const e = el('num')
    const tied: Facts = {
      els: [
        ['1', TIE],
        ['2', e],
      ],
    }
    expect(starts(tied, '图', THE, 'zh')).toBe(0)
    expect(starts({ els: [['2', e]] }, '图', THE, 'zh')).toBeGreaterThan(0)
  })
  it('where a group opens between the two in the source', () => {
    const of: OutPiece = { t: 'span', id: '2', content: [{ t: 'el', id: '3' }] }
    const group: [string, SpanAt][] = [['2', { cmd: 'textbf' }]]
    const e: [string, El] = ['3', el('num')]
    expect(starts({ els: [['1', TIE], e], spans: group }, '图 ', of, 'zh')).toBe(0)
    expect(starts({ els: [e], spans: group }, '图 ', of, 'zh')).toBeGreaterThan(0)
  })
  it('not where a text stands between the two in the source', () => {
    const facts: Facts = {
      els: [
        ['0', TIE],
        ['2', el('num')],
      ],
    }
    expect(starts(facts, '图 ', THE, 'zh')).toBeGreaterThan(0)
  })
  it('draws the space: it stays one, only no line ends at it', () => {
    const facts: Facts = {
      els: [
        ['1', TIE],
        ['2', el('num')],
      ],
    }
    const content: OutPiece[] = [{ t: 'text', s: 'Ein Bild ' }, THE, { t: 'text', s: ' ist es.' }]
    expect(linesOf(facts, content, 'de')[0]).toBe('Ein Bild # ist es.')
  })
  // (a row stored before 2026-12-27 states its ties as elements, some of them moved by the translator: held where it stood too, a
  // narrow member was held at two places and laid at no size)
  it('a tie an old row states is a space like any other, wherever the row sets it', () => {
    const facts: Facts = {
      els: [
        ['1', TIE],
        ['2', el('cite')],
      ],
    }
    const tie: OutPiece = { t: 'el', id: '1' }
    for (let n = 0; n < 24; n++)
      for (const at of [0, 1]) {
        const row = (space: OutPiece[]): OutPiece[] => [
          { t: 'text', s: `${'aa '.repeat(n)}Bild` },
          ...(at === 0 ? space : [{ t: 'text', s: ' ' } as OutPiece]),
          THE,
          ...(at === 1 ? space : []),
          { t: 'text', s: 'zeigt es gut und so weiter.' },
        ]
        expect(linesOf(facts, row([tie]), 'de')).toEqual(linesOf(facts, row([{ t: 'text', s: ' ' }]), 'de'))
      }
  })
  it('first in the translation, it begins the first line as any element does', () => {
    const facts: Facts = {
      els: [
        ['1', TIE],
        ['2', el('cite')],
      ],
    }
    const content: OutPiece[] = [THE, { t: 'text', s: '表明了这一点。' }]
    expect(linesOf(facts, content, 'zh')).toEqual(linesOf({ els: [['2', el('cite')]] }, content, 'zh'))
  })
})
