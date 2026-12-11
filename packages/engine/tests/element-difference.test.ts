import { unitId } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { align } from '../src/align/align.ts'
import type { Doc } from '../src/doc.ts'
import { type Instrument, type InstrumentUnit, ownersOf, ROLE, type TexFrame } from '../src/instrument.ts'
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
function ownedBy(B: Doc, units: InstrumentUnit[], segs: Own[], frames?: TexFrame[]): Instrument {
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
    tex: frames ? { frames } : {},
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

  it('carries a word A sets beside the element, at the element’s edge, in the element’s ink: shown as A set it, untranslated, owned once', () => {
    // (our compile "see Section D.1 for it", arXiv's page "see also Appendix D.1 for it": the gap before the reference's first
    // partner is bounded by the text's space and the element's "e", and B holds only the element's "S" there. Nothing tells
    // "also" from the reference's own glyphs: it travels in the element's ink, at its place, as arXiv's page set it; the
    // translation reads the source, which has no "also")
    const lA = 'see also Appendix D.1 for it'
    const A2 = docOf([{ lines: [lA] }])
    const B = docOf([{ lines: lineOf('see ', 'Section D.1', ' for it') }])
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
    const mem = L.members[0]!
    expect(mem).toMatchObject({ located: true })
    const el = sorted(mem.els.get('1') ?? [])
    expect(el).toEqual(indicesOf(lA, 'also Appendix D.1'))
    expect(new Map(mem.elements).get('1')!.text).toBe('also Appendix D.1')
    expect(sorted(mem.text)).toEqual([...indicesOf(lA, 'see '), ...indicesOf(lA, ' for it')])
    // (every glyph of A's line owned exactly once: none left under the translation, none twice)
    expect(sorted([...mem.text, ...el])).toEqual(Array.from(lA, (_, i) => i))
    // (what a translator is sent is the source's unit: "also" is no part of it)
    expect(JSON.stringify(unit.content)).not.toContain('also')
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

  // (A's glyphs of a gap are the element's ink only where A sets them inline between the gap's two partners: on their one page,
  // on their one row strictly between them, or on two rows after the first on its row and before the second on its row, inside
  // the one column of TeX's frame that holds both. A glyph A's stream holds between them that the page sets elsewhere (a line
  // number, a footnote, a float, a running head) would be drawn at the element's place and erased from its own)
  describe('a gap’s glyphs set elsewhere than inline between its partners', () => {
    const one = (
      A2: Doc,
      frames?: TexFrame[],
      B = docOf([{ lines: lineOf('see ', 'Section D.1', ' for it') }]),
      segs: Own[] = [
        [0, T, -1],
        [0, E, 1],
        [0, T, -1],
      ],
    ) => {
      const unit = paraOf([text('see '), ref('1'), text(' for it')], [['1', { cls: 'num' }]])
      return locate(ownedBy(B, [unit], segs, frames), A2, align(B, A2)).members[0]!
    }
    const glyphsOf = (A2: Doc) => A2.pages.flatMap((p) => p.glyphs.map((g) => g.u))
    const refused = (A2: Doc, foreign: string, frames?: TexFrame[], B?: Doc, segs?: Own[]) => {
      const mem = one(A2, frames, B, segs)
      expect(mem).toMatchObject({ located: false, cause: expect.stringMatching(/^content difference: /) })
      const all = glyphsOf(A2)
      expect((mem.els.get('1') ?? []).map((a) => all[a]).join('')).not.toContain(foreign)
    }
    const frame: TexFrame[] = [{ block: [72, 400], columns: [[72, 400]] }]
    const twoColumns: TexFrame[] = [
      {
        block: [72, 478],
        columns: [
          [72, 250],
          [300, 478],
        ],
      },
    ]

    it('refuses a line number in the margin at the start of the second partner’s row', () => {
      refused(
        docOf([{ lines: ['see ', { text: '7', x: 40, y: 688 }, { text: 'Appendix D.1 for it', y: 688 }] }]),
        '7',
        frame,
      )
    })
    it('refuses a footnote’s text where the unit crosses to the next page', () => {
      refused(
        docOf([{ lines: ['see ', { text: '1 A note.', y: 80, size: 8 }] }, { lines: ['Appendix D.1 for it'] }]),
        'note',
        frame,
      )
    })
    it('refuses a float’s caption the page sets between the partners’ rows', () => {
      refused(
        docOf([
          { lines: ['see ', { text: 'Figure 2: A plot.', x: 100, y: 400 }, { text: 'Appendix D.1 for it', y: 688 }] },
        ]),
        'plot',
        frame,
      )
    })
    it('refuses a page’s foot and the next page’s running head', () => {
      refused(
        docOf([
          { lines: ['see ', { text: '3', x: 300, y: 60 }] },
          { lines: [{ text: 'RUNNING HEAD', x: 200, y: 760 }, 'Appendix D.1 for it'] },
        ]),
        'HEAD',
        frame,
      )
    })
    it('refuses a glyph in the right margin on the partners’ own row, after the second partner', () => {
      refused(
        docOf([{ lines: ['see ', { text: '*', x: 500, y: 700 }, { text: 'Appendix D.1 for it', x: 96, y: 700 }] }]),
        '*',
        frame,
      )
    })
    // (two rows: our compile sets the reference on the next row, arXiv's page too)
    const B2 = docOf([{ lines: ['see ', { text: 'Section D.1', y: 688 }, { text: ' for it', x: 138, y: 688 }] }])
    const segs2: Own[] = [
      [0, T, -1],
      [0, E, 1],
      [0, T, -1],
    ]
    it('refuses a free glyph of the other column on the first partner’s row', () => {
      refused(
        docOf([{ lines: ['see ', { text: 'Q', x: 310, y: 700 }, { text: 'Appendix D.1 for it', y: 688 }] }]),
        'Q',
        twoColumns,
        B2,
        segs2,
      )
    })
    it('refuses a line number in the gutter on the second partner’s row', () => {
      refused(
        docOf([{ lines: ['see ', { text: '7', x: 270, y: 688 }, { text: 'Appendix D.1 for it', y: 688 }] }]),
        '7',
        twoColumns,
        B2,
        segs2,
      )
    })
    it('refuses a gap over two rows on a page whose frame is not known', () => {
      refused(docOf([{ lines: ['see ', { text: 'Appendix D.1 for it', y: 688 }] }]), 'App', undefined, B2, segs2)
    })
    it('locates a reference A breaks at a line end inside its differing name, its ink whole', () => {
      const lA = ['see Appen', 'dix D.1 for it']
      const A2 = docOf([{ lines: lA }])
      const mem = one(A2, twoColumns)
      expect(mem).toMatchObject({ located: true })
      const all = glyphsOf(A2)
      expect(
        sorted(mem.els.get('1') ?? [])
          .map((a) => all[a])
          .join(''),
      ).toBe('Appendix D.1')
      expect(
        sorted(mem.text)
          .map((a) => all[a])
          .join(''),
      ).toBe('see  for it')
    })
  })
})
