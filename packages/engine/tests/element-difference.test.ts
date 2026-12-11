import { unitId } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { align } from '../src/align/align.ts'
import type { Doc } from '../src/doc.ts'
import { type Instrument, type InstrumentUnit, ownersOf, ROLE } from '../src/instrument.ts'
import { docOf } from './helpers/doc.ts'
import { locate } from './helpers/locate.ts'

// A difference that lies wholly inside one element is that element's rendering, no difference of its unit
// (docs/PDF-READER.md §18.14): a reference our tree sets "Section D.1" where arXiv's sets "Appendix D.1" (LaTeX 2025-11-01's
// first aid for cleveref types an appendix's label by its counter). The unit's text agrees glyph for glyph; the element
// travels as the original's ink, and what a reader sees for it is what A set, whole.

const T = ROLE.text
const E = ROLE.element
type Own = [unit: number, role: number, piece: number]

/** an instrument over B whose segments (docOf's lines, one `n` each) give their glyphs one owner each */
function ownedBy(B: Doc, units: InstrumentUnit[], segs: Own[]): Instrument {
  return {
    ink: B,
    units,
    glyphs: B.pages.map((pg) => {
      const O = ownersOf(pg.glyphs.length)
      pg.glyphs.forEach((g, j) => {
        const [u, role, piece] = segs[g.n] ?? [-1, 0, -1]
        O.unit[j] = u
        O.role[j] = role
        O.piece[j] = piece
      })
      return O
    }),
    boxes: B.pages.map((pg) => ownersOf(pg.kinds.length)),
    tex: {},
    made: { compiler: 'pdflatex', tree: '2025', front: 'test' },
  }
}
/** one line of text segments set one after the other from x 72, as docOf sets a line */
const lineOf = (...parts: string[]) => {
  let x = 72
  return parts.map((text) => {
    const at = x
    x += 6 * text.length
    return { text, x: at, y: 700 }
  })
}
const text = (s: string) => ({ t: 'text' as const, s })
const ref = (id: string, src = '\\cref{sec:a}') => ({ t: 'el' as const, id, kind: 'ref', src })
const paraOf = (content: InstrumentUnit['content'], classes: InstrumentUnit['classes']): InstrumentUnit => ({
  id: unitId('para', content),
  kind: 'para',
  content,
  classes,
})
/** A's glyph indices of `s` in its one line `line` */
const indicesOf = (line: string, s: string) => {
  const i = line.indexOf(s)
  return Array.from({ length: s.length }, (_, k) => i + k)
}
const sorted = (l: Iterable<number>) => [...l].sort((x, y) => x - y)

describe('locate: a difference wholly inside one element is the element’s rendering', () => {
  const lineA = 'see Appendix D.1 for it'
  const A = docOf([{ lines: [lineA] }])
  const located = (cls = 'num') => {
    const B = docOf([{ lines: lineOf('see ', 'Section D.1', ' for it') }])
    const unit = paraOf([text('see '), ref('1'), text(' for it')], [['1', { cls }]])
    return locate(
      ownedBy(
        B,
        [unit],
        [
          [0, T, -1],
          [0, E, 1],
          [0, T, -1],
        ],
      ),
      A,
      align(B, A),
    )
  }

  it('locates a unit whose reference our compile sets otherwise than A, the element’s ink A’s whole', () => {
    const L = located()
    const mem = L.members[0]!
    expect(mem).toMatchObject({ located: true })
    // (every glyph A set for the reference is the element's, none of the text's taken with it)
    expect(sorted(mem.els.get('1') ?? [])).toEqual(indicesOf(lineA, 'Appendix D.1'))
    expect(sorted(mem.text)).toEqual([...indicesOf(lineA, 'see '), ...indicesOf(lineA, ' for it')])
    // (what the reader is given for it is read off A: its text, the page's)
    const el = new Map(mem.elements).get('1')!
    expect(el.text).toBe('Appendix D.1')
  })

  it('locates a unit where A sets more inside one element than B, the more the element’s', () => {
    const B = docOf([{ lines: lineOf('see ', '[12]', ' for it') }])
    const lA = 'see [12a] for it'
    const A2 = docOf([{ lines: [lA] }])
    const unit = paraOf([text('see '), ref('1', '\\cite{x}'), text(' for it')], [['1', { cls: 'cite' }]])
    const L = locate(
      ownedBy(
        B,
        [unit],
        [
          [0, T, -1],
          [0, E, 1],
          [0, T, -1],
        ],
      ),
      A2,
      align(B, A2),
    )
    expect(L.members[0]).toMatchObject({ located: true })
    expect(sorted(L.members[0]!.els.get('1') ?? [])).toEqual(indicesOf(lA, '[12a]'))
  })

  it('leaves a unit the original’s where the element’s difference stands at its start: nothing of A bounds it there', () => {
    const B = docOf([{ lines: lineOf('Section D.1', ' for it') }])
    const A2 = docOf([{ lines: ['Appendix D.1 for it'] }])
    const unit = paraOf([ref('1'), text(' for it')], [['1', { cls: 'num' }]])
    const L = locate(
      ownedBy(
        B,
        [unit],
        [
          [0, E, 1],
          [0, T, -1],
        ],
      ),
      A2,
      align(B, A2),
    )
    expect(L.members[0]).toMatchObject({ located: false, cause: expect.stringMatching(/^content difference: /) })
  })

  it('leaves a unit the original’s where the element’s difference stands at its end', () => {
    const B = docOf([{ lines: lineOf('see ', 'Section') }])
    const A2 = docOf([{ lines: ['see Appendix'] }])
    const unit = paraOf([text('see '), ref('1')], [['1', { cls: 'num' }]])
    const L = locate(
      ownedBy(
        B,
        [unit],
        [
          [0, T, -1],
          [0, E, 1],
        ],
      ),
      A2,
      align(B, A2),
    )
    expect(L.members[0]).toMatchObject({ located: false, cause: expect.stringMatching(/^content difference: /) })
  })

  it('leaves a unit the original’s where a glyph of its text differs, beside an element that differs too', () => {
    const B = docOf([{ lines: lineOf('see ', 'Section D.1', ' for it') }])
    const A2 = docOf([{ lines: ['see Appendix D.1 fur it'] }])
    const unit = paraOf([text('see '), ref('1'), text(' for it')], [['1', { cls: 'num' }]])
    const L = locate(
      ownedBy(
        B,
        [unit],
        [
          [0, T, -1],
          [0, E, 1],
          [0, T, -1],
        ],
      ),
      A2,
      align(B, A2),
    )
    expect(L.members[0]).toMatchObject({ located: false, cause: expect.stringMatching(/^content difference: /) })
  })

  it('leaves a unit the original’s where a gap holds a glyph of another unit', () => {
    // (B sets a glyph of unit 1 inside unit 0's reference, which A does not: the gap "c X t" against A's "nd" is no one
    // element's)
    const B = docOf([{ lines: lineOf('see ', 'Sec', 'X', 'tix D.1', ' for it') }])
    const unit = paraOf([text('see '), ref('1'), text(' for it')], [['1', { cls: 'num' }]])
    const other = paraOf([text('X')], [])
    const L = locate(
      ownedBy(
        B,
        [unit, other],
        [
          [0, T, -1],
          [0, E, 1],
          [1, T, -1],
          [0, E, 1],
          [0, T, -1],
        ],
      ),
      A,
      align(B, A),
    )
    expect(L.members.find((x) => x.unit === 0)).toMatchObject({
      located: false,
      cause: expect.stringMatching(/^content difference: /),
    })
  })

  it('leaves a unit the original’s where a gap spans two elements', () => {
    const B = docOf([{ lines: lineOf('see ', 'Sec', 'tion D.1', ' for it') }])
    const unit = paraOf(
      [text('see '), ref('1'), ref('2'), text(' for it')],
      [
        ['1', { cls: 'num' }],
        ['2', { cls: 'num' }],
      ],
    )
    const L = locate(
      ownedBy(
        B,
        [unit],
        [
          [0, T, -1],
          [0, E, 1],
          [0, E, 2],
          [0, T, -1],
        ],
      ),
      A,
      align(B, A),
    )
    expect(L.members[0]).toMatchObject({ located: false, cause: expect.stringMatching(/^content difference: /) })
  })

  it('leaves a unit the original’s where the element is of a class not drawn from its ink', () => {
    // (a symbol is drawn from its source's character, a space and a zero as nothing: A's ink of it is never shown, and the
    // reader would see our compile's reading of it)
    for (const cls of ['symbol', 'space', 'zero'])
      expect(located(cls).members[0]).toMatchObject({
        located: false,
        cause: expect.stringMatching(/^content difference: /),
      })
  })
})
