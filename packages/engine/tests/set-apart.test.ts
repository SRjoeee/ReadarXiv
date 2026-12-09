// A level unit whose missing letters TeX set apart (docs/PDF-READER.md §18.127): the letters its source writes that its own
// glyphs do not hold, spelled in stream order by glyphs in its range that no unit owns, are ink TeX printed for the unit and
// the ownership gave nobody (a word TeX set turned inside a paragraph, `\rotatebox{90}{…}`: no level line holds it, and the
// ownership reads a unit with level text by its level glyphs alone). Laid, its level text was erased and its translation drawn
// while that ink stayed where TeX set it: the word drawn twice, once in the translation and once over it. The unit stays the
// original's. Words of our own.
import { type Piece, unitId } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { align } from '../src/align/align.ts'
import type { Doc, DocTurned } from '../src/doc.ts'
import { type Instrument, type InstrumentUnit, ownersOf, ROLE } from '../src/instrument.ts'
import { docOf } from './helpers/doc.ts'
import { locate } from './helpers/locate.ts'

const text = (s: string): Piece => ({ t: 'text', s })
/** a page of one level line `line`, and the word `turned` set a quarter turned after its first `at` glyphs */
const page = (line: string, turned: string, at: number): Doc => {
  const d = docOf([{ lines: [line] }])
  d.pages[0]!.turned = [...turned].map(
    (u, j): DocTurned => ({
      u,
      code: u.codePointAt(0) as number,
      base: 'CMR10',
      n: 2,
      k: j,
      at,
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
  return d
}
/** the paragraph `source` located over a page of `line` and `turned`: every level glyph its text, no turned one any unit's */
const located = (source: string, line: string, turned: string, at: number) => {
  const B = page(line, turned, at)
  const A = page(line, turned, at)
  const content = [text(source)]
  const para: InstrumentUnit = { id: unitId('para', content), kind: 'para', content }
  const n = B.pages[0]!.turned!.length
  const ins: Instrument = {
    ink: B,
    units: [para],
    glyphs: B.pages.map((pg) => {
      const O = ownersOf(pg.glyphs.length)
      pg.glyphs.forEach((_, j) => {
        O.unit[j] = 0
        O.role[j] = ROLE.text
      })
      return O
    }),
    boxes: B.pages.map((pg) => ownersOf(pg.kinds.length)),
    turned: [{ unit: new Int32Array(n).fill(-1), role: new Uint8Array(n), piece: new Int32Array(n).fill(-1) }],
    tex: {},
    made: { compiler: 'pdflatex', tree: '2025', front: 'test' },
  }
  return locate(ins, A, align(B, A)).members[0]!
}

describe('a level unit whose missing letters TeX set apart, in glyphs no unit owns', () => {
  it('a word set turned inside it: the unit stays the original’s', () => {
    const mem = located('Look behind the door', 'Look  the door', 'behind', 5)
    expect(mem.located).toBe(false)
    expect(mem.cause).toBe('text set apart')
  })
  it('a turned word in its range that spells none of its letters (a figure’s axis title): laid as before', () => {
    const mem = located('Look the door', 'Look the door', 'Loss', 5)
    expect(mem.located).toBe(true)
  })
  it('letters its glyphs miss and nothing in its range spells them (a word the class does not print): laid as before', () => {
    const mem = located('Look behind the door', 'Look  the door', '', 5)
    expect(mem.located).toBe(true)
  })
  it('a turned word that spells other letters than the missing ones: laid as before', () => {
    const mem = located('Look behind the door', 'Look  the door', 'beside', 5)
    expect(mem.located).toBe(true)
  })
})

describe('a level unit whose letters are counted: the review of round fb2', () => {
  it('a text piece of 150,000 letters: counted, no call given them all as its arguments', () => {
    // (a runtime takes a bounded number of arguments in one call: a piece's letters spread into one threw RangeError, and the
    // whole paper's locate with it)
    const long = 'a'.repeat(150_000)
    expect(() => located(`Look ${long} the door`, 'Look  the door', '', 5)).not.toThrow()
  })
})
