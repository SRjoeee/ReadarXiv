// A fill behind a group's text and a frame round it (docs/PDF-READER.md §18.128): `\colorbox`, `\fcolorbox`, `\fbox`,
// `\framebox` are a box of the group's text with its padding, a fill painted before the text or a frame of four rules round it.
// No glyph holds the fill or the frame, and the unit's text claimed neither, so a translated page erased the group's words and
// left the box standing where TeX set it, over other translated words. Read off A's ink where the box is the group's beyond doubt
// (its glyphs on one line; a seen fill painted right before them, or four thin rules closing a rectangle round them; holding
// every glyph of the group and none other; the unit has text outside the group; not a table's cell), stated on the group
// (SpanAt.box) and claimed with the unit's text, erased with it and drawn again round its translation. Words of our own.
import { type Piece, unitId } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { align } from '../src/align/align.ts'
import type { Doc } from '../src/doc.ts'
import { type Instrument, type InstrumentUnit, ownersOf, ROLE } from '../src/instrument.ts'
import type { PaintedFrame } from '../src/locate/frames.ts'
import { docOf } from './helpers/doc.ts'
import { locate } from './helpers/locate.ts'

const text = (s: string): Piece => ({ t: 'text', s })
const YELLOW = 0xffff00
const LINE = 'In a red word here'
// (the line's glyphs from x 72, 6 a glyph, baseline 700, size 10: "red" is glyphs 5..7, x 102..120, ink 698..707)
type Box = [at: number, kind: number, x0: number, y0: number, x1: number, y1: number]
/** a box's closed outline, as frames.ts reads a fill's (PaintedFrame.segs) */
const segs = (x0: number, y0: number, x1: number, y1: number) => [
  x0,
  y0,
  x1,
  y0,
  x1,
  y0,
  x1,
  y1,
  x1,
  y1,
  x0,
  y1,
  x0,
  y1,
  x0,
  y0,
]
/** the line located with `boxes` on both pages, `content` its unit's source; `fills`, the colour of each box painted as a fill
 *  (by index); `held`, those of them that are closed paths holding text (frames.ts, seen; default: every fill) */
const located = (
  content: Piece[],
  boxes: Box[],
  fills: Map<number, number>,
  o: { cell?: boolean; held?: number[] } = {},
) => {
  const page = (): Doc => docOf([{ lines: [LINE], boxes }])
  const B = page()
  const A = page()
  const unit: InstrumentUnit = {
    id: unitId(o.cell ? 'cell' : 'para', content),
    kind: o.cell ? 'cell' : 'para',
    content,
    spans: [['0', { cmd: 'colorbox' }]],
    ...(o.cell ? { cell: { row: 0, col: 0 } } : {}),
  } as InstrumentUnit
  const ins: Instrument = {
    ink: B,
    units: [unit],
    glyphs: B.pages.map((pg) => {
      const O = ownersOf(pg.glyphs.length)
      pg.glyphs.forEach((_, j) => {
        O.unit[j] = 0
        O.role[j] = ROLE.text
      })
      return O
    }),
    boxes: B.pages.map((pg) => ownersOf(pg.kinds.length)),
    turned: [],
    tex: {},
    made: { compiler: 'pdflatex', tree: '2025', front: 'test' },
  }
  const pg = A.pages[0]!
  const frames: PaintedFrame[] = (o.held ?? [...fills.keys()]).map((b) => {
    const [x0, y0, x1, y1] = pg.boxes.slice(4 * b, 4 * b + 4) as [number, number, number, number]
    return { b, box: [x0, y0, x1, y1], segs: segs(x0, y0, x1, y1), stroke: false, hw: 0.25, seen: true }
  })
  const L = locate(ins, A, align(B, A), { frames: [frames], fills: [fills] })
  return L.members[0]!
}
const boxed = (word: string): Piece[] => {
  const [a, b] = LINE.split(word) as [string, string]
  return [
    text(a),
    { t: 'span', id: '0', style: 'colour', open: '\\colorbox{yellow}{', close: '}', content: [text(word)] },
    text(b),
  ]
}

describe('a fill behind a group’s text and a frame round it', () => {
  it('a fill painted right before the group’s glyphs, holding them and no other: stated and claimed with the text', () => {
    // (\colorbox{yellow}{red}: \fboxsep 3 on every side of its text's box, its depth 2 and height 7)
    const mem = located(boxed('red'), [[5, 0, 99, 695, 123, 710]], new Map([[0, YELLOW]]))
    expect(mem.located).toBe(true)
    expect(mem.spanBoxes).toEqual([['0', { left: 3, right: 3, up: 10, down: 5, fill: YELLOW }]])
    expect(mem.textBoxes).toContainEqual([1, 0])
  })
  it('a fill that holds a glyph outside the group, or is painted after its glyphs: none, and not claimed', () => {
    // (the fill reaching over "a " before it)
    const wide = located(boxed('red'), [[5, 0, 87, 695, 123, 710]], new Map([[0, YELLOW]]))
    expect(wide.spanBoxes).toBeUndefined()
    expect(wide.textBoxes).not.toContainEqual([1, 0])
    // (painted after the group's first glyph: over it, no box of its text)
    const after = located(boxed('red'), [[6, 0, 99, 695, 123, 710]], new Map([[0, YELLOW]]))
    expect(after.spanBoxes).toBeUndefined()
    expect(after.textBoxes).not.toContainEqual([1, 0])
  })
  it('a fill round the unit’s whole text, or a cell’s: none (its frame, frames.ts; a cell’s colour)', () => {
    const whole: Piece[] = [
      { t: 'span', id: '0', style: 'colour', open: '\\colorbox{yellow}{', close: '}', content: [text(LINE)] },
    ]
    const all = located(whole, [[0, 0, 69, 695, 183, 710]], new Map([[0, YELLOW]]))
    expect(all.spanBoxes).toBeUndefined()
    const cell = located(boxed('red'), [[5, 0, 99, 695, 123, 710]], new Map([[0, YELLOW]]), { cell: true })
    expect(cell.spanBoxes).toBeUndefined()
  })
  it('a frame of four rules round the group’s glyphs (\\fbox): stated with its rule, its fill none', () => {
    // (\fbox{red}: its left and top rules painted before the text, its bottom and right after it; 0.4 thick, its outer edge
    // \fboxsep + \fboxrule from the text)
    const t = 0.4
    const frame: Box[] = [
      [5, 0, 98.6, 694.6, 98.6 + t, 710.4],
      [5, 0, 98.6, 710.4 - t, 123.4, 710.4],
      [8, 0, 98.6, 694.6, 123.4, 694.6 + t],
      [8, 0, 123.4 - t, 694.6, 123.4, 710.4],
    ]
    // (black rules; none of them a closed path holding text)
    const black = new Map([0, 1, 2, 3].map((b) => [b, 0]))
    const mem = located(boxed('red'), frame, black, { held: [] })
    expect(mem.spanBoxes).toEqual([['0', { left: 3.4, right: 3.4, up: 10.4, down: 5.4, rule: [0.4, 0] }]])
    for (const b of [0, 1, 2, 3]) expect(mem.textBoxes).toContainEqual([1, b])
    // (three of them: no closed rectangle, none)
    const three = located(boxed('red'), frame.slice(0, 3), black, { held: [] })
    expect(three.spanBoxes).toBeUndefined()
    expect(three.textBoxes).not.toContainEqual([1, 0])
    // (rules whose fill the reading does not know: none)
    expect(located(boxed('red'), frame, new Map(), { held: [] }).spanBoxes).toBeUndefined()
  })
  it('a fill whose frame is not read (its rules stroked, their colour unknown): none, the fill not claimed', () => {
    // (\fcolorbox as a PDF may paint it: the background's fill, then four stroked rules round it, whose colour the reading does
    // not know; the fill drawn round the translation would leave its frame standing round nothing)
    const t = 0.4
    const boxes: Box[] = [
      [5, 0, 99, 695, 123, 710],
      [5, 0, 98.6, 694.6, 98.6 + t, 710.4],
      [5, 0, 98.6, 710.4 - t, 123.4, 710.4],
      [8, 0, 98.6, 694.6, 123.4, 694.6 + t],
      [8, 0, 123.4 - t, 694.6, 123.4, 710.4],
    ]
    const mem = located(boxed('red'), boxes, new Map([[0, YELLOW]]))
    expect(mem.spanBoxes).toBeUndefined()
    expect(mem.textBoxes).not.toContainEqual([1, 0])
    // (a ground painted before it, a fill holding the box with room to spare (a band across the whole line, the unit's own
    // background): it stays as the page's, the group's fill stated inside it)
    const ground: Box[] = [
      [5, 0, 70, 693, 400, 712],
      [5, 0, 99, 695, 123, 710],
    ]
    const onGround = located(
      boxed('red'),
      ground,
      new Map([
        [0, 0xeeeeee],
        [1, YELLOW],
      ]),
    )
    expect(onGround.spanBoxes).toEqual([['0', { left: 3, right: 3, up: 10, down: 5, fill: YELLOW }]])
    expect(onGround.textBoxes).not.toContainEqual([1, 0])
    // (a box painted with the group but away from its fill: the fill stated)
    const apart: Box[] = [
      [5, 0, 99, 695, 123, 710],
      [8, 0, 160, 650, 170, 651],
    ]
    expect(located(boxed('red'), apart, new Map([[0, YELLOW]])).spanBoxes).toEqual([
      ['0', { left: 3, right: 3, up: 10, down: 5, fill: YELLOW }],
    ])
  })
  it('\fcolorbox: a fill of the frame’s colour and the background’s fill inside it, a rule’s width apart: one box', () => {
    const t = 0.4
    const boxes: Box[] = [
      [5, 0, 98.6, 694.6, 123.4, 710.4],
      [5, 0, 98.6 + t, 694.6 + t, 123.4 - t, 710.4 - t],
    ]
    const mem = located(
      boxed('red'),
      boxes,
      new Map([
        [0, 0xff0000],
        [1, YELLOW],
      ]),
    )
    expect(mem.spanBoxes).toEqual([
      ['0', { left: 3.4, right: 3.4, up: 10.4, down: 5.4, fill: YELLOW, rule: [0.4, 0xff0000] }],
    ])
    expect(mem.textBoxes).toContainEqual([1, 0])
    expect(mem.textBoxes).toContainEqual([1, 1])
  })
})
