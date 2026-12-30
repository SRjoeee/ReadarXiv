// A unit is laid only where the ink it takes on arXiv's page says the words its source writes (docs/PDF-READER.md §18.127). TeX
// states where a unit's ink stands, and is right as long as our marked compile set the paper's words. Where it did not (a class
// that prints a marked title short, a cell's points on another line, a command's numbers read as text), the points stand round
// other words, and the unit's translation would cover those. No error and no other page count need tell it; the words do.
// A page here is lines of [owner, text] runs, the owner a unit's index, null for ink of no unit. Words of our own.
import { type Piece, unitId } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { align } from '../src/align/align.ts'
import type { Doc, DocTurned } from '../src/doc.ts'
import { type Instrument, type InstrumentUnit, ownersOf, type PieceClass, ROLE } from '../src/instrument.ts'
import { docOf } from './helpers/doc.ts'
import { locate } from './helpers/locate.ts'

type Run = readonly [owner: number | null, text: string]
type Page = readonly (readonly Run[])[]

const text = (s: string): Piece => ({ t: 'text', s })
const el = (id: string, src: string) => ({ t: 'el', id, src }) as Piece
const unit = (kind: string, content: Piece[], classes: [string, PieceClass][] = []): InstrumentUnit => ({
  id: unitId(kind, content),
  kind,
  content,
  classes,
})
const words = (page: Page) => page.map((line) => line.map(([, s]) => s).join(''))

/** `units` located on arXiv's pages from our compile's `B`: arXiv's lines `A` (our compile's where none are given), the letters
 *  its file names otherwise than TeX (`named`), and the glyphs both set turned on the first page */
function located(
  units: InstrumentUnit[],
  B: readonly Page[],
  {
    A = B.map(words),
    named = {},
    turned = [],
  }: { A?: string[][]; named?: Record<string, string>; turned?: DocTurned[] } = {},
) {
  const withTurned = (d: Doc): Doc => {
    d.pages[0]!.turned = turned.map((t) => ({ ...t }))
    return d
  }
  const ours = withTurned(docOf(B.map((page) => ({ lines: words(page) }))))
  const theirs = withTurned(docOf(A.map((lines) => ({ lines }))))
  for (const pg of theirs.pages) for (const g of pg.glyphs) g.u = named[g.u] ?? g.u
  const ins: Instrument = {
    ink: ours,
    units,
    glyphs: B.map((page) => {
      const owners = page.flatMap((line) => line.flatMap(([owner, s]) => [...s].map(() => owner)))
      const O = ownersOf(owners.length)
      owners.forEach((owner, j) => {
        if (owner === null) return
        O.unit[j] = owner
        O.role[j] = ROLE.text
      })
      return O
    }),
    boxes: ours.pages.map((pg) => ownersOf(pg.kinds.length)),
    turned: ours.pages.map((pg) => ownersOf(pg.turned?.length ?? 0)),
    tex: {},
    made: { compiler: 'pdflatex', tree: '2025', front: 'test' },
  }
  const L = locate(ins, theirs, align(ours, theirs))
  /** the words of arXiv's page a unit's translation would take the place of, null where the unit stays the original's */
  const covered = (u: number) => {
    const mem = L.members.find((m) => m.unit === u)!
    const said = mem.text.map((a) => theirs.pages.flatMap((pg) => pg.glyphs)[a]!.u).join('')
    return mem.located ? said : null
  }
  return { ...L, covered, cause: (u: number) => L.members.find((m) => m.unit === u)!.cause }
}
const NOT_ITS_WORDS = "not its source's words"

describe('a unit whose ink says other words than its source stays the original’s', () => {
  // A class of the paper's prints "We agree." over every title, or in its place where the title begins with a command, as our mark is
  const title = unit('heading', [text('We never agree.')])
  const body = unit('para', [text('The main text stays here.')])

  it('a title our compile printed short: its translation does not cover the sentence that says the opposite', () => {
    const L = located([title], [[[[0, 'We agree.']]]], { A: [['We agree.', 'We never agree.']] })
    expect(L.covered(0)).toBeNull()
    expect(L.cause(0)).toBe(NOT_ITS_WORDS)
  })
  it('the same title over a paragraph: the paragraph is laid', () => {
    const L = located([title, body], [[[[0, 'We agree.']], [[1, 'The main text stays here.']]]], {
      A: [['We agree.', 'We never agree.', 'The main text stays here.']],
    })
    expect([L.covered(0), L.covered(1)]).toEqual([null, 'The main text stays here.'])
  })
  it('a title our compile never printed has no ink to take', () => {
    const L = located([title, body], [[[[1, 'The main text stays here.']]]], {
      A: [['We never agree.', 'The main text stays here.']],
    })
    expect([L.covered(0), L.covered(1)]).toEqual([null, 'The main text stays here.'])
  })
  it('a title our compile printed after the paragraph is laid where arXiv’s page has it', () => {
    const L = located([title, body], [[[[1, 'The main text stays here.']], [[0, 'We never agree.']]]], {
      A: [['We never agree.', 'The main text stays here.']],
    })
    expect([L.covered(0), L.covered(1)]).toEqual(['We never agree.', 'The main text stays here.'])
  })
  it('a title our compile printed without a word arXiv’s page has', () => {
    const L = located([title, body], [[[[0, 'We agree.']], [[1, 'The main text stays here.']]]], {
      A: [['We never agree.', 'The main text stays here.']],
    })
    expect([L.covered(0), L.covered(1)]).toEqual([null, 'The main text stays here.'])
  })

  it('a cell with half of its letters, and two of a sentence’s on the page before', () => {
    const cell = unit('cell', [text(' Forest inventory ')])
    const L = located(
      [cell],
      [
        [
          [
            [null, 'more trees th'],
            [0, 'an'],
            [null, ' before'],
          ],
        ],
        [
          [
            [0, 'Forest inv'],
            [null, 'entory'],
          ],
        ],
      ],
    )
    expect(L.covered(0)).toBeNull()
    expect(L.cause(0)).toBe(NOT_ITS_WORDS)
  })
  it('the numbers a drawing’s command takes, read as its label’s text', () => {
    // (`\put(0,65){(a)}`: TeX prints "(a)" alone, and a translation would print the coordinates over the drawing)
    const label = unit(
      'para',
      [el('0', '\\put'), text('(0,65)(a) '), el('1', '\\put'), text('(48,65)(b)')],
      [
        ['0', { cls: 'umacro', unknown: true }],
        ['1', { cls: 'umacro', unknown: true }],
      ],
    )
    expect(located([label], [[[[0, '(a) (b)']]]]).covered(0)).toBeNull()
  })
  it('a page’s number taken with the title under it, or with the line over it: erased with them, and never printed again', () => {
    const title = unit('heading', [text('On the trees')])
    expect(located([title], [[[[0, '7']], [[0, 'On the trees']]]]).covered(0)).toBeNull()
    expect(located([title], [[[[0, 'On the trees']], [[0, '7']]]]).covered(0)).toBeNull()
  })
  it('a word TeX set turned inside the paragraph, no glyph of it the unit’s: it would stand over the translated line', () => {
    const turned = [...'behind'].map(
      (u, j): DocTurned => ({
        u,
        code: u.codePointAt(0) as number,
        base: 'CMR10',
        n: 2,
        k: j,
        at: 5,
        box: -1,
        ox: 100,
        oy: 690 + 6 * j,
        ex: 100,
        ey: 690 + 6 * (j + 1),
        ux: 0,
        uy: 1,
        size: 10,
        ascent: 0.7,
        descent: -0.2,
        form: false,
      }),
    )
    const L = located([unit('para', [text('Look behind the door')])], [[[[0, 'Look  the door']]]], { turned })
    expect(L.covered(0)).toBeNull()
  })
  it('the same letters in another order', () => {
    expect(located([unit('para', [text('dog bites man')])], [[[[0, 'man bites dog']]]]).covered(0)).toBeNull()
  })
})

describe('a unit whose ink says its source’s words is laid', () => {
  const says = (source: string, page: string, arxiv: { A?: string[][]; named?: Record<string, string> } = {}) =>
    located([unit('para', [text(source)])], [[[[0, page]]]], arxiv).covered(0) !== null

  it.each([
    ['a ligature is its letters', 'the first office', 'the ﬁrst oﬃce'],
    ['an accent TeX sets as a glyph of its own', 'the élan of Žižek', 'the ´elan of ˇZiˇzek'],
    ['small capitals and a head set in capitals', 'Theorem and proof', 'THEOREM AND PROOF'],
    ['a dash, a quote and a space are no word', "it's here -- ``now''", 'it’sherenow'],
  ])('%s', (_, source, page) => {
    expect(says(source, page)).toBe(true)
  })
  it('a word arXiv’s page broke at a line’s end', () => {
    expect(says('an inventory of trees', 'an inventory of trees', { A: [['an inven-', 'tory of trees']] })).toBe(true)
  })
  it('a letter arXiv’s file names otherwise: the glyph is the one our compile set, and that one’s letter is TeX’s', () => {
    // (a tool that rewrote the PDF can leave a ligature's code another character: "ﬁ" there reads "û", and every page prints "fi")
    expect(says('a modified scheme', 'a modiﬁed scheme', { named: { ﬁ: 'û' } })).toBe(true)
  })

  it('what a command prints is its own: printed, or not, the words round it are the unit’s', () => {
    const cited = (cls: PieceClass) => unit('para', [text('as '), el('1', '\\who'), text(' has shown')], [['1', cls]])
    // (its ink read as the unit's text, as the probe showed the macro sets it; TeX set none of it)
    expect(
      located([cited({ cls: 'umacro', text: 'Noether' })], [[[[0, 'as Noether has shown']]]]).covered(0),
    ).not.toBeNull()
    expect(located([cited({ cls: 'umacro', text: 'Noether' })], [[[[0, 'as  has shown']]]]).covered(0)).not.toBeNull()
    // (and another word there is neither)
    expect(
      located([cited({ cls: 'umacro', text: 'Noether' })], [[[[0, 'as Hilbert has shown']]]]).covered(0),
    ).toBeNull()
  })
  it('a symbol TeX’s table names, as text or as a formula’s ink', () => {
    const degrees = unit(
      'para',
      [text('the '), el('1', '\\ss'), text(' of it')],
      [['1', { cls: 'symbol', sym: ['ß'] }]],
    )
    expect(located([degrees], [[[[0, 'the ß of it']]]]).covered(0)).not.toBeNull()
  })
})
