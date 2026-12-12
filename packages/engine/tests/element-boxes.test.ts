// A box the ownership hands an element is its ink only where joining it brings no other ink into the element's picture
// (locate/geometry.ts lineGeometry, docs/PDF-READER.md §19.9): TeX sets boxes side by side, so a rule that is an element's own
// (an underline, a fraction's bar, a frame round its own text) lies inside the element's own box, where no other glyph stands,
// and one whose joining takes in another glyph's centre was set round more than the element (a frame, a float's or a table's
// rule). Such a box is no ink of the element's at all: not in its segments, not in its group, claimed by no one. The test is
// against the element's glyphs alone on the line the box would join, each box alone. An element of no glyph, a display and a
// group TeX set on rows of its own keep their boxes as before. Pages of our own, A the same as B (align(B, B)).
import { type Piece, unitId } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { align } from '../src/align/align.ts'
import type { Doc } from '../src/doc.ts'
import { type Instrument, type InstrumentUnit, ownersOf, ROLE } from '../src/instrument.ts'
import { docOf, type PageSpec } from './helpers/doc.ts'
import { locate } from './helpers/locate.ts'

const T = ROLE.text
const E = ROLE.element
const text = (s: string) => ({ t: 'text' as const, s })
const el = (id: string, src: string, kind = 'math') => ({ t: 'el' as const, id, kind, src })
/** an instrument whose B lines each give their glyphs one owner, `lines[line]` its [unit, role, piece], and each box one */
const ownedBy = (
  B: Doc,
  units: InstrumentUnit[],
  lines: [number, number, number][],
  boxes: [number, number, number][],
): Instrument => ({
  ink: B,
  units,
  glyphs: B.pages.map((pg) => {
    const O = ownersOf(pg.glyphs.length)
    pg.glyphs.forEach((g, j) => {
      const [u, role, piece] = lines[g.n] ?? [-1, 0, -1]
      O.unit[j] = u
      O.role[j] = role
      O.piece[j] = piece
    })
    return O
  }),
  boxes: B.pages.map((pg) => {
    const O = ownersOf(pg.kinds.length)
    pg.kinds.forEach((_, x) => {
      const [u, role, piece] = boxes[x] ?? [-1, 0, -1]
      O.unit[x] = u
      O.role[x] = role
      O.piece[x] = piece
    })
    return O
  }),
  tex: {},
  made: { compiler: 'pdflatex', tree: '2025', front: 'test' },
})
const paraOf = (content: Piece[]): InstrumentUnit => ({
  id: unitId('para', content),
  kind: 'para',
  content,
  classes: [['1', { cls: 'other' }]],
})
/** the element `1` of unit 0 as located: its ink's segments, its boxes ([page, index]), and each box's group on page 1;
 *  `more` the units after it, `unseen` the lines whose glyphs are painted where no one sees them (doc.ts DocGlyph.unseen) */
function located(
  page: PageSpec,
  content: Piece[],
  lines: [number, number, number][],
  more: InstrumentUnit[] = [],
  unseen: number[] = [],
) {
  const B = docOf([page])
  for (const g of B.pages[0]!.glyphs) if (unseen.includes(g.n)) g.unseen = true
  const boxes = (page.boxes ?? []).map((): [number, number, number] => [0, E, 1])
  const L = locate(ownedBy(B, [paraOf(content), ...more], lines, boxes), B, align(B, B))
  const mem = L.members.find((x) => x.unit === 0)!
  return {
    ink: new Map(mem.elements).get('1')!.ink,
    boxes: mem.elBoxes.get('1') ?? [],
    groups: L.groups[0]!.boxes,
  }
}
/** a caption's line: its text "Overall Procedure of " (unit 0's), then the element's glyphs `el` at x 204 */
const captionLine = (el: string) => [
  { text: 'Overall Procedure of ', x: 72, y: 700 },
  { text: el, x: 204, y: 700 },
]
const rule = (x0: number, x1: number, y: number): [number, number, number, number, number, number] => [
  99,
  0,
  x0,
  y,
  x1,
  y + 0.4,
]

describe('a box is an element’s ink only where it brings no other ink into its picture', () => {
  it('leaves out a rule as wide as the column under its line: the element’s ink is its glyphs alone, the rule in no group', () => {
    const r = located(
      { lines: captionLine('Model'), boxes: [rule(72, 400, 695.45)] },
      [text('Overall Procedure of '), el('1', '\\ours')],
      [
        [0, T, -1],
        [0, E, 1],
      ],
    )
    expect(r.ink).toEqual([[1, 204, 698, 234, 707, 700]])
    expect(r.boxes).toEqual([])
    expect(r.groups).toEqual([null])
  })

  it('leaves out a frame’s box that holds its line and forty glyphs of its own unit', () => {
    const r = located(
      {
        lines: [
          { text: 'forty glyphs of the unit own text', x: 72, y: 700 },
          { text: 'and more of it here then', x: 72, y: 688 },
          { text: 'abc', x: 222, y: 688 },
        ],
        boxes: [[99, 0, 60, 680, 400, 712]],
      },
      [text('forty glyphs of the unit own text and more of it here then '), el('1', '$abc$')],
      [
        [0, T, -1],
        [0, T, -1],
        [0, E, 1],
      ],
    )
    expect(r.ink).toEqual([[1, 222, 686, 240, 695, 688]])
    expect(r.boxes).toEqual([])
    expect(r.groups).toEqual([null])
  })

  it('keeps its own underline, no wider than its glyphs', () => {
    const r = located(
      { lines: captionLine('Model'), boxes: [rule(204, 234, 697.4)] },
      [text('Overall Procedure of '), el('1', '\\uline{Model}')],
      [
        [0, T, -1],
        [0, E, 1],
      ],
    )
    expect(r.ink).toEqual([[1, 204, 697.4, 234, 707, 700]])
    expect(r.boxes).toEqual([[1, 0]])
    expect(r.groups).toEqual(['0.1.e'])
  })

  it('keeps a fraction’s bar between its numerator and its denominator', () => {
    const r = located(
      {
        lines: [
          { text: 'as ', x: 72, y: 700 },
          { text: '2L', x: 90, y: 704, size: 7 },
          { text: 'X+Y', x: 88.5, y: 696, size: 7 },
          { text: ' with', x: 110, y: 700 },
        ],
        boxes: [[5, 0, 88.5, 700.9, 101.5, 701.3]],
      },
      [text('as '), el('1', '$\\frac{2L}{X+Y}$'), text(' with')],
      [
        [0, T, -1],
        [0, E, 1],
        [0, E, 1],
        [0, T, -1],
      ],
    )
    expect(r.ink).toEqual([[1, 88.5, 694.6, 101.5, 708.9, 700]])
    expect(r.groups).toEqual(['0.1.e'])
  })

  it('keeps an underline that adds no glyph where its glyphs’ box already holds the centre of the one after it', () => {
    // (an italic glyph's outline over the full stop after it: the stop's centre inside the element's box already, not the box's doing)
    const r = located(
      {
        lines: [
          { text: 'Overall Procedure of ', x: 72, y: 700 },
          { text: 'Model', x: 204, y: 700 },
          { text: '.', x: 228, y: 700 },
        ],
        boxes: [rule(204, 234, 697.4)],
      },
      [text('Overall Procedure of '), el('1', '\\uline{Model}'), text('.')],
      [
        [0, T, -1],
        [0, E, 1],
        [0, T, -1],
      ],
    )
    expect(r.ink).toEqual([[1, 204, 697.4, 234, 707, 700]])
    expect(r.groups).toEqual(['0.1.e'])
  })

  it('an element of no glyph keeps its box, as before (a proof’s end mark)', () => {
    const r = located(
      { lines: [{ text: 'so it holds', x: 72, y: 700 }], boxes: [[99, 0, 72, 690, 400, 712]] },
      [text('so it holds'), el('1', '\\qed')],
      [[0, T, -1]],
    )
    expect(r.boxes).toEqual([[1, 0]])
    expect(r.ink.map((s) => s.slice(1, 5))).toEqual([[72, 690, 400, 712]])
  })

  it('a display keeps a box that covers another’s glyph, as before', () => {
    const r = located(
      {
        lines: [
          { text: 'so we have', x: 72, y: 700 },
          { text: 'a=b', x: 200, y: 680 },
        ],
        boxes: [[99, 0, 60, 670, 400, 712]],
      },
      [text('so we have'), el('1', '\\[a=b\\]', 'display')],
      [
        [0, T, -1],
        [0, E, 1],
      ],
    )
    expect(r.boxes).toEqual([[1, 0]])
    expect(r.ink.some((s) => s[1] === 60 && s[3] === 400)).toBe(true)
  })

  it('of two boxes, leaves out the one that fails and keeps the one that passes, in either order', () => {
    for (const boxes of [
      [rule(72, 400, 695.45), rule(204, 234, 697.4)],
      [rule(204, 234, 697.4), rule(72, 400, 695.45)],
    ]) {
      const r = located(
        { lines: captionLine('Model'), boxes },
        [text('Overall Procedure of '), el('1', '\\ours')],
        [
          [0, T, -1],
          [0, E, 1],
        ],
      )
      const own = boxes.findIndex((b) => b[2] === 204)
      expect(r.ink).toEqual([[1, 204, 697.4, 234, 707, 700]])
      expect(r.boxes).toEqual([[1, own]])
      expect(r.groups).toEqual(boxes.map((_, x) => (x === own ? '0.1.e' : null)))
    }
  })

  it('keeps a box set round its glyphs with a margin that takes in the next glyph’s centre: its centre stands among them', () => {
    // (a figure's boxed citation at a tiny scale: the full stop after it, its centre 237, inside the box's margin to 238)
    const r = located(
      {
        lines: [
          { text: 'Overall Procedure of ', x: 72, y: 700 },
          { text: 'Model', x: 204, y: 700 },
          { text: '.', x: 234, y: 700 },
        ],
        boxes: [[99, 0, 203, 696, 238, 709]],
      },
      [text('Overall Procedure of '), el('1', '\\fbox{Model}'), text('.')],
      [
        [0, T, -1],
        [0, E, 1],
        [0, T, -1],
      ],
    )
    expect(r.ink).toEqual([[1, 203, 696, 238, 709, 700]])
    expect(r.boxes).toEqual([[1, 0]])
    expect(r.groups).toEqual(['0.1.e'])
  })

  it('keeps a highlight over its line that also covers the glyphs of a piece nested between its own', () => {
    // (the nested piece's glyphs set lower than the element's, their centres under its glyphs' box: soul's \hl over a \cite)
    const r = located(
      {
        lines: [
          { text: 'Overall ', x: 72, y: 700 },
          { text: 'ab', x: 204, y: 700 },
          { text: 'XY', x: 222, y: 694 },
          { text: 'cd', x: 240, y: 700 },
        ],
        boxes: [[99, 0, 203, 693, 253, 709]],
      },
      [text('Overall '), el('1', '\\hl{ab cd}'), el('2', '\\cite{x}')],
      [
        [0, T, -1],
        [0, E, 1],
        [0, E, 2],
        [0, E, 1],
      ],
    )
    expect(r.boxes).toEqual([[1, 0]])
    expect(r.groups).toEqual(['0.1.e'])
    expect(r.ink.map((s) => s.slice(1, 5))).toEqual([[203, 693, 253, 709]])
  })

  it('a glyph no one sees brings no ink in: kept where the glyph another unit set under it is unseen, left out where shown', () => {
    // (a rule under the element's line whose rectangle, grown to hold it, takes in the centres of a later unit's "zz")
    for (const hidden of [true, false]) {
      const r = located(
        {
          lines: [
            { text: 'Overall ', x: 72, y: 700 },
            { text: 'Model', x: 204, y: 700 },
            { text: 'zz', x: 210, y: 690 },
          ],
          boxes: [rule(204, 234, 688)],
        },
        [text('Overall '), el('1', '\\uline{Model}')],
        [
          [0, T, -1],
          [0, E, 1],
          [1, T, -1],
        ],
        [paraOf([text('zz')])],
        hidden ? [2] : [],
      )
      expect(r.boxes).toEqual(hidden ? [[1, 0]] : [])
      expect(r.ink).toEqual(hidden ? [[1, 204, 688, 234, 707, 700]] : [[1, 204, 698, 234, 707, 700]])
    }
  })
})
