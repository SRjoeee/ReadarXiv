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
import type { BoxPaint } from '../src/locate/work.ts'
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
 *  (by index), or how it is painted (BoxPaint: a stroke's); `held`, the fills that are closed paths holding text (frames.ts,
 *  seen; default: every fill); `spans`, the unit's groups (default: one `\colorbox`, '0'); `els`, the glyphs an element owns
 *  (glyph index, its piece's id), the rest the unit's text */
const located = (
  content: Piece[],
  boxes: Box[],
  fills: Map<number, number | BoxPaint>,
  o: {
    cell?: boolean
    held?: number[]
    spans?: [string, Record<string, unknown>][]
    line?: string
    outline?: Map<number, number[]>
    els?: [glyph: number, piece: number][]
    elBoxes?: [box: number, piece: number][]
  } = {},
) => {
  const paints = new Map([...fills].map(([b, f]): [number, BoxPaint] => [b, typeof f === 'number' ? { colour: f } : f]))
  const page = (): Doc => docOf([{ lines: [o.line ?? LINE], boxes }])
  const B = page()
  const A = page()
  const unit: InstrumentUnit = {
    id: unitId(o.cell ? 'cell' : 'para', content),
    kind: o.cell ? 'cell' : 'para',
    content,
    spans: o.spans ?? [['0', { cmd: 'colorbox' }]],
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
      for (const [j, piece] of o.els ?? []) {
        O.role[j] = ROLE.element
        O.piece[j] = piece
      }
      return O
    }),
    boxes: B.pages.map((pg) => {
      const O = ownersOf(pg.kinds.length)
      for (const [b, piece] of o.elBoxes ?? []) {
        O.unit[b] = 0
        O.role[b] = ROLE.element
        O.piece[b] = piece
      }
      return O
    }),
    turned: [],
    tex: {},
    made: { compiler: 'pdflatex', tree: '2025', front: 'test' },
  }
  const pg = A.pages[0]!
  const held = o.held ?? [...paints].filter(([, p]) => !p.stroked).map(([b]) => b)
  const frames: PaintedFrame[] = held.map((b) => {
    const [x0, y0, x1, y1] = pg.boxes.slice(4 * b, 4 * b + 4) as [number, number, number, number]
    return {
      b,
      box: [x0, y0, x1, y1],
      segs: o.outline?.get(b) ?? segs(x0, y0, x1, y1),
      stroke: false,
      hw: 0.25,
      seen: true,
    }
  })
  const L = locate(ins, A, align(B, A), { frames: [frames], paints: [paints] })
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
    expect(mem.spanBoxes).toEqual([['0', { left: 3, right: 3, up: 10, down: 5, pad: [3, 3], fill: YELLOW }]])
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
    expect(mem.spanBoxes).toEqual([
      ['0', { left: 3.4, right: 3.4, up: 10.4, down: 5.4, pad: [3.4, 3.4], rule: [0.4, 0] }],
    ])
    for (const b of [0, 1, 2, 3]) expect(mem.textBoxes).toContainEqual([1, b])
    // (three of them: no closed rectangle, none)
    const three = located(boxed('red'), frame.slice(0, 3), black, { held: [] })
    expect(three.spanBoxes).toBeUndefined()
    expect(three.textBoxes).not.toContainEqual([1, 0])
    // (rules whose fill the reading does not know: none)
    expect(located(boxed('red'), frame, new Map(), { held: [] }).spanBoxes).toBeUndefined()
  })
  it('a frame of four stroked rules (pdfTeX’s \\fbox): read at their true edges, stated and claimed', () => {
    // (pdfTeX strokes a thin rule: each a line of width 0.4 along the rule's middle, butt-capped; the ink's box of it reaches
    // half the width past either end, its true extent does not)
    const frame: Box[] = [
      [5, 0, 98.4, 710.0, 123.6, 710.4],
      [5, 0, 98.6, 694.4, 99.0, 710.6],
      [8, 0, 98.4, 694.6, 123.6, 695.0],
      [8, 0, 123.0, 694.4, 123.4, 710.6],
    ]
    const edges: [number, number, number, number][] = [
      [98.6, 710.0, 123.4, 710.4],
      [98.6, 694.6, 99.0, 710.4],
      [98.6, 694.6, 123.4, 695.0],
      [123.0, 694.6, 123.4, 710.4],
    ]
    const stroked = (colour: number) =>
      new Map(edges.map((edge, b): [number, BoxPaint] => [b, { colour, stroked: true, edge }]))
    const mem = located(boxed('red'), frame, stroked(0), { held: [] })
    expect(mem.spanBoxes).toEqual([
      ['0', { left: 3.4, right: 3.4, up: 10.4, down: 5.4, pad: [3.4, 3.4], rule: [0.4, 0] }],
    ])
    for (const b of [0, 1, 2, 3]) expect(mem.textBoxes).toContainEqual([1, b])
    // (\fcolorbox{red}{yellow}: the background's fill, then the four stroked in the frame's colour round it)
    const both = located(
      boxed('red'),
      [[5, 0, 99, 695, 123, 710], ...frame.map((x): Box => [...x])],
      new Map<number, number | BoxPaint>([
        [0, YELLOW],
        ...[...stroked(0xff0000)].map(([b, p]): [number, BoxPaint] => [b + 1, p]),
      ]),
    )
    expect(both.spanBoxes).toEqual([
      ['0', { left: 3.4, right: 3.4, up: 10.4, down: 5.4, pad: [3.4, 3.4], fill: YELLOW, rule: [0.4, 0xff0000] }],
    ])
    for (const b of [0, 1, 2, 3, 4]) expect(both.textBoxes).toContainEqual([1, b])
  })
  it('a fill whose frame is not read (its rules dashed, or of no colour read): none, the fill not claimed', () => {
    // (the fill drawn round the translation would leave its frame standing round nothing)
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
    // (dashed: a colour, no true extent of one line)
    const dashed = new Map<number, number | BoxPaint>([[0, YELLOW]])
    for (const b of [1, 2, 3, 4]) dashed.set(b, { colour: 0xff0000, stroked: true })
    const dash = located(boxed('red'), boxes, dashed)
    expect(dash.spanBoxes).toBeUndefined()
    expect(dash.textBoxes).not.toContainEqual([1, 0])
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
    expect(onGround.spanBoxes).toEqual([['0', { left: 3, right: 3, up: 10, down: 5, pad: [3, 3], fill: YELLOW }]])
    expect(onGround.textBoxes).not.toContainEqual([1, 0])
    // (a box painted with the group but away from its fill: the fill stated)
    const apart: Box[] = [
      [5, 0, 99, 695, 123, 710],
      [8, 0, 160, 650, 170, 651],
    ]
    expect(located(boxed('red'), apart, new Map([[0, YELLOW]])).spanBoxes).toEqual([
      ['0', { left: 3, right: 3, up: 10, down: 5, pad: [3, 3], fill: YELLOW }],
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
      ['0', { left: 3.4, right: 3.4, up: 10.4, down: 5.4, pad: [3.4, 3.4], fill: YELLOW, rule: [0.4, 0xff0000] }],
    ])
    expect(mem.textBoxes).toContainEqual([1, 0])
    expect(mem.textBoxes).toContainEqual([1, 1])
  })
  /** two highlights abutting in one word, as `\hlA{one}\hlB{two}` sets them: "re" over one fill, "d" over the next */
  const abutting = () => {
    const content: Piece[] = [
      text('In a '),
      { t: 'span', id: '0', style: 'colour', open: '\\colorbox{yellow}{', close: '}', content: [text('re')] },
      { t: 'span', id: '1', style: 'colour', open: '\\colorbox{cyan}{', close: '}', content: [text('d')] },
      text(' word here'),
    ]
    const spans: [string, Record<string, unknown>][] = [
      ['0', { cmd: 'colorbox' }],
      ['1', { cmd: 'colorbox' }],
    ]
    const boxes: Box[] = [
      [5, 0, 99, 695, 114, 710],
      [7, 0, 114, 695, 123, 710],
    ]
    return { content, spans, boxes }
  }
  it('two groups’ fills side by side, each the other’s neighbour: both stated, both claimed', () => {
    const { content, spans, boxes } = abutting()
    const mem = located(
      content,
      boxes,
      new Map([
        [0, YELLOW],
        [1, 0x00ffff],
      ]),
      { spans },
    )
    expect(mem.spanBoxes).toEqual([
      ['0', { left: 3, right: 0, up: 10, down: 5, pad: [3, 3], fill: YELLOW }],
      ['1', { left: 0, right: 3, up: 10, down: 5, pad: [3, 3], fill: 0x00ffff }],
    ])
    expect(mem.textBoxes).toContainEqual([1, 0])
    expect(mem.textBoxes).toContainEqual([1, 1])
  })
  it('a group’s fill beside another group’s fill the reading does not take: stated still, the other no part of its box', () => {
    const { content, spans, boxes } = abutting()
    // (the second not read (here its colour unknown; in 2608.03272v1's `\hlA{one}\hlB{two}.` its group's text holds a mark its
    // fill does not): it stays the page's, and the first, touching it, is stated still: the second's fill holds a glyph outside
    // the first group, no part of its box)
    const one = located(content, boxes, new Map([[0, YELLOW]]), { spans, held: [0, 1] })
    expect(one.spanBoxes).toEqual([['0', { left: 3, right: 0, up: 10, down: 5, pad: [3, 3], fill: YELLOW }]])
    expect(one.textBoxes).toContainEqual([1, 0])
    expect(one.textBoxes).not.toContainEqual([1, 1])
  })
})

describe('a fill behind a group’s text and a frame round it: the review of round fb2', () => {
  /** a closed outline through `pts` (x, y each), as frames.ts reads a fill's */
  const outline = (pts: [number, number][]) =>
    pts.flatMap(([x, y], k) => {
      const [nx, ny] = pts[(k + 1) % pts.length]!
      return [x, y, nx, ny]
    })
  it('a fill whose path is no rectangle (a rounded badge, an ellipse, two edges alone) behind the group: none, and not claimed', () => {
    // (the same bounds as `\colorbox`'s rectangle, 99..123 by 695..710: its corners rounded by 2, its corners' arcs as the
    // walk flattens them)
    const r = 2
    const arc = (cx: number, cy: number, a0: number): [number, number][] =>
      [0, 1, 2, 3].map((k) => {
        const a = ((a0 + k * 30) * Math.PI) / 180
        return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
      })
    const rounded = outline([
      ...arc(123 - r, 695 + r, 270),
      ...arc(123 - r, 710 - r, 0),
      ...arc(99 + r, 710 - r, 90),
      ...arc(99 + r, 695 + r, 180),
    ])
    const badge = located(boxed('red'), [[5, 0, 99, 695, 123, 710]], new Map([[0, YELLOW]]), {
      outline: new Map([[0, rounded]]),
    })
    expect(badge.spanBoxes).toBeUndefined()
    expect(badge.textBoxes).not.toContainEqual([1, 0])
    const ellipse = outline(
      Array.from({ length: 24 }, (_, k): [number, number] => [
        111 + 12 * Math.cos((k * Math.PI) / 12),
        702.5 + 7.5 * Math.sin((k * Math.PI) / 12),
      ]),
    )
    const oval = located(boxed('red'), [[5, 0, 99, 695, 123, 710]], new Map([[0, YELLOW]]), {
      outline: new Map([[0, ellipse]]),
    })
    expect(oval.spanBoxes).toBeUndefined()
    expect(oval.textBoxes).not.toContainEqual([1, 0])
    // (a path traced along two of its box's edges and back, its bounds the box's: every segment on an edge, two edges never
    // drawn, no area painted)
    const corner = located(boxed('red'), [[5, 0, 99, 695, 123, 710]], new Map([[0, YELLOW]]), {
      outline: new Map([
        [
          0,
          outline([
            [99, 695],
            [123, 695],
            [123, 710],
            [123, 695],
          ]),
        ],
      ]),
    })
    expect(corner.spanBoxes).toBeUndefined()
    expect(corner.textBoxes).not.toContainEqual([1, 0])
  })
  it('a group inside another whose text holds more glyphs (`(red)` round `red`): the inner one’s box stated', () => {
    // ("In a (red) word here": "(" glyph 5 at x 102..108, "red" glyphs 6..8 at 108..126, ")" glyph 9 at 126..132; the yellow
    // fill round "red" alone, the parentheses outside it)
    const content: Piece[] = [
      text('In a '),
      {
        t: 'span',
        id: '0',
        style: 'colour',
        open: '\\emph{',
        close: '}',
        content: [
          text('('),
          { t: 'span', id: '1', style: 'colour', open: '\\colorbox{yellow}{', close: '}', content: [text('red')] },
          text(')'),
        ],
      },
      text(' word here'),
    ]
    const spans: [string, Record<string, unknown>][] = [
      ['0', { cmd: 'emph' }],
      ['1', { cmd: 'colorbox' }],
    ]
    // (the inner group alone, no group round it: its box stated)
    const alone: Piece[] = [text('In a ('), (content[1] as { content: Piece[] }).content[1]!, text(') word here')]
    const one = located(alone, [[6, 0, 105.5, 695, 128.5, 710]], new Map([[0, YELLOW]]), {
      line: 'In a (red) word here',
      spans: [spans[1]!],
    })
    expect(one.spanBoxes).toEqual([['1', { left: 2.5, right: 2.5, up: 10, down: 5, pad: [3, 3], fill: YELLOW }]])
    // (and with the group round it, whose letters are the same: the same box, the outer group's glyphs (its parentheses) no
    // key of the inner's)
    const mem = located(content, [[6, 0, 105.5, 695, 128.5, 710]], new Map([[0, YELLOW]]), {
      line: 'In a (red) word here',
      spans,
    })
    expect(mem.spanBoxes).toEqual([['1', { left: 2.5, right: 2.5, up: 10, down: 5, pad: [3, 3], fill: YELLOW }]])
    expect(mem.textBoxes).toContainEqual([1, 0])
  })
})

describe('a fill behind a group’s text whose edge TeX’s font ligates: round fb3', () => {
  // (`\colorbox{yellow}{``red''}`: the source types two grave accents and two apostrophes, TeX's roman font sets the opening
  // and the closing double quote, one glyph each. "“" is glyph 5 at x 102..108, "red" 6..8, "”" 9 at x 126..132; the fill
  // painted before the opening quote, 3 round the text's box)
  const quoted = (body: string): Piece[] => [
    text('In a '),
    { t: 'span', id: '0', style: 'colour', open: '\\colorbox{yellow}{', close: '}', content: [text(body)] },
    text(' word here'),
  ]
  const LINE_Q = 'In a “red” word here'
  it('a fill whose body opens with the typed quote pair: stated and claimed, as one whose body opens with a letter', () => {
    const mem = located(quoted("``red''"), [[5, 0, 99, 695, 135, 710]], new Map([[0, YELLOW]]), { line: LINE_Q })
    expect(mem.spanBoxes).toEqual([['0', { left: 3, right: 3, up: 10, down: 5, pad: [3, 3], fill: YELLOW }]])
    expect(mem.textBoxes).toContainEqual([1, 0])
  })
  it('the same marks set as typed (a face that ligates none): its glyphs the typed characters, stated as before', () => {
    // (two grave accents, glyphs 5 and 6 at x 102..114, "red" 7..9, two apostrophes 10, 11 at x 132..144)
    const mem = located(quoted("``red''"), [[5, 0, 99, 695, 147, 710]], new Map([[0, YELLOW]]), {
      line: "In a ``red'' word here",
    })
    expect(mem.spanBoxes).toEqual([['0', { left: 3, right: 3, up: 10, down: 5, pad: [3, 3], fill: YELLOW }]])
  })
})

describe('a box one member’s group holds is no other’s: round fb3', () => {
  // (two units on one page, no box any member holds before groupBoxes reads it: line 1 "In a red", its "red" glyphs 5..7 at
  // x 102..120, ink 698..707; line 2 "red word" set from x 102 on the baseline 688, its "red" glyphs 8..10, ink 686..695. Each
  // "red" a frame of four black rules 0.4 thick, and the two frames one rule apart: the rule between the lines (box 3, at
  // y 696..696.4) is the bottom of the first frame and the top of the second, painted between glyph 7 and glyph 8, after the
  // first group's text and before the second's, the one box both groups' windows hold (painted between the glyph before a
  // group's first and the glyph after its last). Boxes: 0, 1 the first frame's left and top, before its text; 2 its right,
  // before its last glyph; 3 the shared rule; 4 the second frame's left, after its first glyph; 5, 6 its right and bottom,
  // after its text: no other box of either window touches the other's frame)
  const t = 0.4
  const boxes: Box[] = [
    [5, 0, 98.6, 696, 98.6 + t, 710.4],
    [5, 0, 98.6, 710.4 - t, 123.4, 710.4],
    [7, 0, 123.4 - t, 696, 123.4, 710.4],
    [8, 0, 98.6, 696, 123.4, 696 + t],
    [9, 0, 98.6, 682, 98.6 + t, 696 + t],
    [11, 0, 123.4 - t, 682, 123.4, 696 + t],
    [11, 0, 98.6, 682, 123.4, 682 + t],
  ]
  const framed = (before: string, after: string): Piece[] => [
    ...(before ? [text(before)] : []),
    { t: 'span', id: '0', style: 'colour', open: '\\fbox{', close: '}', content: [text('red')] },
    ...(after ? [text(after)] : []),
  ]
  it('the rule the first group’s frame claimed is not claimed again by the second’s, which has no frame without it', () => {
    const page = (): Doc => docOf([{ lines: ['In a red', { text: 'red word', x: 102 }], boxes }])
    const B = page()
    const A = page()
    const units = [framed('In a ', ''), framed('', ' word')].map(
      (content) =>
        ({ id: unitId('para', content), kind: 'para', content, spans: [['0', { cmd: 'fbox' }]] }) as InstrumentUnit,
    )
    const ins: Instrument = {
      ink: B,
      units,
      glyphs: B.pages.map((pg) => {
        const O = ownersOf(pg.glyphs.length)
        pg.glyphs.forEach((_, j) => {
          O.unit[j] = j < 8 ? 0 : 1
          O.role[j] = ROLE.text
        })
        return O
      }),
      boxes: B.pages.map((pg) => ownersOf(pg.kinds.length)),
      turned: [],
      tex: {},
      made: { compiler: 'pdflatex', tree: '2025', front: 'test' },
    }
    const black = new Map([0, 1, 2, 3, 4, 5, 6].map((b): [number, BoxPaint] => [b, { colour: 0 }]))
    const L = locate(ins, A, align(B, A), { frames: [[]], paints: [black] })
    const [first, second] = [L.members.find((m) => m.unit === 0)!, L.members.find((m) => m.unit === 1)!]
    expect(first.spanBoxes).toEqual([
      ['0', { left: 3.4, right: 3.4, up: 10.4, down: 4, pad: [3.4, 2], rule: [0.4, 0] }],
    ])
    for (const b of [0, 1, 2, 3]) expect(first.textBoxes).toContainEqual([1, b])
    expect(second.textBoxes).not.toContainEqual([1, 3])
    expect(second.spanBoxes).toBeUndefined()
  })
})

describe('a group holding an element: its edges are its elements’ extents as locate states them', () => {
  // (TeX's box is an \hbox of the group's content, its text and its elements alike. "red" set as a formula: glyphs 5..7 the
  // element's, El.ink [1, 102, 698, 120, 707] on the line's baseline 700. Before, a group of a formula alone had no glyph of its
  // own (group-style.ts groupLettersOf aligns letters of its text alone), and a group of a formula and a word a box holding the
  // formula's glyphs, no glyph of its: no box either way, and the fill stood where TeX set it under the laid line's other words)
  const formula: Piece = { t: 'el', id: '1', kind: 'math', src: '$red$' }
  const RED: [number, number][] = [
    [5, 1],
    [6, 1],
    [7, 1],
  ]
  it('a fill round a lone formula in a sentence (`\\colorbox{…}{$k{=}3$}`): stated and claimed with the text', () => {
    const content: Piece[] = [
      text('In a '),
      { t: 'span', id: '0', style: 'colour', open: '\\colorbox{yellow}{', close: '}', content: [formula] },
      text(' word here'),
    ]
    const mem = located(content, [[5, 0, 99, 695, 123, 710]], new Map([[0, YELLOW]]), { els: RED })
    expect(mem.located).toBe(true)
    expect(mem.spanBoxes).toEqual([['0', { left: 3, right: 3, up: 10, down: 5, pad: [3, 3], fill: YELLOW }]])
    expect(mem.textBoxes).toContainEqual([1, 0])
  })
  it('a fill round a formula and a word (`\\colorbox{…}{$k$=3}`): from the formula’s start to the word’s end', () => {
    // ("red word": the formula 5..7, the word 9..12, x 126..150)
    const content: Piece[] = [
      text('In a '),
      {
        t: 'span',
        id: '0',
        style: 'colour',
        open: '\\colorbox{yellow}{',
        close: '}',
        content: [formula, text(' word')],
      },
      text(' here'),
    ]
    const mem = located(content, [[5, 0, 99, 695, 153, 710]], new Map([[0, YELLOW]]), { els: RED })
    expect(mem.spanBoxes).toEqual([['0', { left: 3, right: 3, up: 10, down: 5, pad: [3, 3], fill: YELLOW }]])
    expect(mem.textBoxes).toContainEqual([1, 0])
  })
  it('a group of text alone, as before, a formula beside it no glyph of the group’s', () => {
    const content: Piece[] = [
      text('In a '),
      formula,
      text(' '),
      { t: 'span', id: '0', style: 'colour', open: '\\colorbox{yellow}{', close: '}', content: [text('word')] },
      text(' here'),
    ]
    const mem = located(content, [[9, 0, 123, 695, 153, 710]], new Map([[0, YELLOW]]), { els: RED })
    expect(mem.spanBoxes).toEqual([['0', { left: 3, right: 3, up: 10, down: 5, pad: [3, 3], fill: YELLOW }]])
    // (a fill holding the formula beside the group too: a glyph of the page outside the group, none)
    const wide = located(content, [[5, 0, 99, 695, 153, 710]], new Map([[0, YELLOW]]), { els: RED })
    expect(wide.spanBoxes).toBeUndefined()
    expect(wide.textBoxes).not.toContainEqual([1, 0])
  })
})

describe('a group holding an element: its anchors are its letters and its elements, and what its elements paint is its own', () => {
  // ("(xy word)": "(" glyph 5, the formula "xy" 6..7, the word 9..12, ")" 13, x 102..156)
  const LINE2 = 'In a (xy word) here'
  const XY: [number, number][] = [
    [6, 1],
    [7, 1],
  ]
  const formula: Piece = { t: 'el', id: '1', kind: 'math', src: '$xy$' }
  const group = (content: Piece[]): Piece[] => [
    text('In a '),
    { t: 'span', id: '0', style: 'colour', open: '\\colorbox{yellow}{', close: '}', content },
    text(' here'),
  ]
  const FILL = { left: 3, right: 3, up: 10, down: 5, pad: [3, 3], fill: YELLOW }
  it('a formula at the group’s edge, a parenthesis past it (`\\colorbox{…}{($x$ word)}`): the parenthesis is the group’s', () => {
    const mem = located(
      group([text('('), formula, text(' word)')]),
      [[5, 0, 99, 695, 159, 710]],
      new Map([[0, YELLOW]]),
      {
        els: XY,
        line: LINE2,
      },
    )
    expect(mem.spanBoxes).toEqual([['0', FILL]])
    expect(mem.textBoxes).toContainEqual([1, 0])
  })
  it('a group of a formula alone in parentheses (`\\colorbox{…}{($x$)}`): read from its formula, its parentheses its own', () => {
    const mem = located(group([text('('), formula, text(')')]), [[5, 0, 99, 695, 129, 710]], new Map([[0, YELLOW]]), {
      els: XY,
      line: 'In a (xy) here',
    })
    expect(mem.spanBoxes).toEqual([['0', FILL]])
  })
  it('a rule its formula paints (an overbar, the element’s): no veto of the box, the rule still the element’s', () => {
    // ("xy word": the formula 5..6 under its bar, x 102..114, the word 8..11, to x 144)
    const mem = located(
      group([formula, text(' word')]),
      [
        [5, 0, 99, 695, 147, 710],
        [5, 0, 102, 708, 114, 708.4],
      ],
      new Map([
        [0, YELLOW],
        [1, 0x000000],
      ]),
      {
        els: [
          [5, 1],
          [6, 1],
        ],
        elBoxes: [[1, 1]],
        held: [0],
        line: 'In a xy word here',
      },
    )
    // (the bar is the formula's ink, its top 708.4: the room over the group's ink to the fill's top 1.6)
    expect(mem.spanBoxes).toEqual([['0', { ...FILL, pad: [1.6, 3] }]])
    expect([...mem.elBoxes.values()].flat()).toContainEqual([1, 1])
  })
})
