// soul's ground and lines under a group's text (docs/PDF-READER.md §18.128, §18.126). soul's `\hl` sets its argument a syllable at
// a time: before each syllable a filled rectangle of the ground's colour as wide as the syllable and soul's overlap past either
// end (\SOUL@ulunderline: leaders of a rule 2.5 ex thick, from 0.75 ex under the baseline), and one under each space between
// its words as wide as the space (\SOUL@uleveryspace). No glyph holds a space's piece, and the unit's text claims none of them
// (a ground is thicker than a rule of the text's lines), so once its call is a group of its unit, a ground left unread would
// stand where TeX set it, under other translated words. Read off A's ink: on every line of the group one unbroken run of such
// pieces from its first glyph to its last, of one colour and one offset from the baseline, painted between the group's glyphs:
// stated with the group as a fill of SpanAt.box (no frame, no side) and claimed with the unit's text. A ground no reader sees
// (white on the white page) states nothing and is claimed by nobody. A ground that is seen but not so read is erased with the
// unit's text, its decoration not drawn: never left under other words. soul's `\ul` and `\st` draw thin rules a syllable and a
// space at a time, overlapping: one run, which the reading of a group's lines states as it states ulem's. Words and measures
// of our own.
import { type Piece, unitId } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { align } from '../src/align/align.ts'
import type { Doc } from '../src/doc.ts'
import { type Instrument, type InstrumentUnit, ownersOf, ROLE } from '../src/instrument.ts'
import type { PaintedFrame } from '../src/locate/frames.ts'
import { type GroupRule, groupRulesOf, type RuleBox, type RuleGlyph } from '../src/locate/group-rules.ts'
import type { BoxPaint } from '../src/locate/work.ts'
import { docOf } from './helpers/doc.ts'
import { locate } from './helpers/locate.ts'

const text = (s: string): Piece => ({ t: 'text', s })
const YELLOW = 0xffff00
const WHITE = 0xffffff
// (docOf's lines: from x 72, 6 a glyph, a space a glyph of its own; baselines 700 and 688, size 10, ink 2 under to 7 over)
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
/** soul's overlap past a syllable's ends (\setuloverlap's default, .25 pt) */
const OVER = 0.25
/** the ground's band on a line of baseline y: 0.75 ex under it to 1.75 ex over it (ex 4.3) */
const band = (y: number): [number, number] => [y - 3.2, y + 7.5]
/** soul's pieces of a ground on a line of baseline y: each syllable [at, x0, x1] (painted before glyph `at`) widened by the
 *  overlap, each space [at, x0, x1] as it stands */
const ground = (y: number, syllables: [number, number, number][], spaces: [number, number, number][] = []): Box[] => {
  const [y0, y1] = band(y)
  return [
    ...syllables.map(([at, x0, x1]): Box => [at, 0, x0 - OVER, y0, x1 + OVER, y1]),
    ...spaces.map(([at, x0, x1]): Box => [at, 0, x0, y0, x1, y1]),
  ]
}

/** the unit located with `boxes` on both pages: `lines` its text, `content` its source, `group` its soul group's command;
 *  `fills`, each box's fill colour (by index); `held`, the fills that hold a glyph (frames.ts: closed paths, default every fill
 *  some glyph's middle stands in) and `seen` whether a reader sees them */
const located = (
  lines: string[],
  content: Piece[],
  boxes: Box[],
  fills: Map<number, number>,
  o: { held?: number[]; seen?: boolean; unseen?: number[]; cmd?: string; spans?: [string, { cmd: string }][] } = {},
) => {
  const paints = new Map([...fills].map(([b, c]): [number, BoxPaint] => [b, { colour: c }]))
  const page = (): Doc => docOf([{ lines, boxes }])
  const B = page()
  const A = page()
  const unit: InstrumentUnit = {
    id: unitId('para', content),
    kind: 'para',
    content,
    spans: o.spans ?? [['0', { cmd: o.cmd ?? 'hl' }]],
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
  const held = o.held ?? [...paints.keys()]
  const frames: PaintedFrame[] = held.map((b) => {
    const [x0, y0, x1, y1] = pg.boxes.slice(4 * b, 4 * b + 4) as [number, number, number, number]
    return {
      b,
      box: [x0, y0, x1, y1],
      segs: segs(x0, y0, x1, y1),
      stroke: false,
      hw: 0,
      seen: (o.seen ?? true) && !o.unseen?.includes(b),
      ...(o.seen === false || o.unseen?.includes(b) ? { why: 'as under' as const } : {}),
    }
  })
  const L = locate(ins, A, align(B, A), { frames: [frames], paints: [paints] })
  return L.members[0]!
}
const hl = (before: string, words: string, after: string, open = '\\hl{'): Piece[] => [
  text(before),
  { t: 'span', id: '0', style: 'other', open, close: '}', content: [text(words)] },
  text(after),
]
const claimed = (mem: { readonly textBoxes: readonly [number, number][] }, n: number) =>
  Array.from({ length: n }, (_, b) => mem.textBoxes.some(([p, x]) => p === 1 && x === b))

// (line "We read alpha words here": "alpha" glyphs 8..12, x 120..150, its syllables "al" and "pha"; the space glyph 13, x 150..156;
// "words" glyphs 14..18, x 156..186)
const ONE = 'We read alpha words here'
const ONE_GROUND = ground(
  700,
  [
    [8, 120, 132],
    [10, 132, 150],
    [14, 156, 186],
  ],
  [[13, 150, 156]],
)
// (held: the three syllables' pieces, each holding glyphs; the space's piece holds none)
const ONE_HELD = [0, 1, 2]

describe('soul’s ground under a group’s text', () => {
  it('one run of a syllable’s and a space’s pieces from the group’s first glyph to its last: stated as a fill, claimed', () => {
    const fills = new Map(ONE_GROUND.map((_, b) => [b, YELLOW]))
    const mem = located([ONE], hl('We read ', 'alpha words', ' here'), ONE_GROUND, fills, { held: ONE_HELD })
    expect(mem.located).toBe(true)
    expect(mem.spanBoxes).toEqual([['0', { left: 0, right: 0, up: 7.5, down: 3.2, pad: [0.5, 1.2], fill: YELLOW }]])
    expect(claimed(mem, 4)).toEqual([true, true, true, true])
  })
  it('a group on two lines, its ground on each: stated once, every piece claimed', () => {
    // (line 1 "We read alpha", "alpha" glyphs 8..12; line 2 "words and more", "words" glyphs 13..17 at x 72..102, baseline 688)
    const boxes = [
      ...ground(700, [
        [8, 120, 132],
        [10, 132, 150],
      ]),
      ...ground(688, [[13, 72, 102]]),
    ]
    const fills = new Map(boxes.map((_, b) => [b, YELLOW]))
    const mem = located(['We read alpha', 'words and more'], hl('We read ', 'alpha words', ' and more'), boxes, fills)
    expect(mem.spanBoxes).toEqual([['0', { left: 0, right: 0, up: 7.5, down: 3.2, pad: [0.5, 1.2], fill: YELLOW }]])
    expect(claimed(mem, 3)).toEqual([true, true, true])
  })
  it('the paragraph’s whole text a group (a call that is the paragraph): stated as for a stretch', () => {
    const line = 'alpha words'
    const boxes = ground(
      700,
      [
        [0, 72, 84],
        [2, 84, 102],
        [6, 108, 138],
      ],
      [[5, 102, 108]],
    )
    const fills = new Map(boxes.map((_, b) => [b, YELLOW]))
    const content: Piece[] = [{ t: 'span', id: '0', style: 'other', open: '\\hl{', close: '}', content: [text(line)] }]
    const mem = located([line], content, boxes, fills, { held: [0, 1, 2] })
    expect(mem.spanBoxes).toEqual([['0', { left: 0, right: 0, up: 7.5, down: 3.2, pad: [0.5, 1.2], fill: YELLOW }]])
    expect(claimed(mem, 4)).toEqual([true, true, true, true])
  })
  it('a ground no reader sees (white on the white page): no statement, claimed by nobody', () => {
    const fills = new Map(ONE_GROUND.map((_, b) => [b, WHITE]))
    const mem = located([ONE], hl('We read ', 'alpha words', ' here'), ONE_GROUND, fills, {
      held: ONE_HELD,
      seen: false,
    })
    expect(mem.spanBoxes).toBeUndefined()
    expect(claimed(mem, 4)).toEqual([false, false, false, false])
  })
  it('a ground seen but broken (a gap in its run): no statement, every piece erased with the text', () => {
    const broken = ONE_GROUND.map((b, k): Box => (k === 3 ? [b[0], b[1], b[2] + 1.5, b[3], b[4], b[5]] : b))
    const fills = new Map(broken.map((_, b) => [b, YELLOW]))
    const mem = located([ONE], hl('We read ', 'alpha words', ' here'), broken, fills, { held: ONE_HELD })
    expect(mem.spanBoxes).toBeUndefined()
    expect(claimed(mem, 4)).toEqual([true, true, true, true])
  })
  it('a group that is part of a word (a letter against it): no statement, its ground erased with the text', () => {
    // ("We read alphas here": the group "alpha", glyphs 8..12, the "s" against it)
    const boxes = ground(700, [
      [8, 120, 132],
      [10, 132, 150],
    ])
    const fills = new Map(boxes.map((_, b) => [b, YELLOW]))
    const mem = located(['We read alphas here'], hl('We read ', 'alpha', 's here'), boxes, fills)
    expect(mem.spanBoxes).toBeUndefined()
    expect(claimed(mem, 2)).toEqual([true, true])
  })
  it('a fill that holds a glyph outside the group (the next word’s highlight): no piece of its ground, left as it is', () => {
    const boxes: Box[] = [...ONE_GROUND, [20, 0, 186, 696.8, 216, 707.5]]
    const fills = new Map(boxes.map((_, b) => [b, YELLOW]))
    const mem = located([ONE], hl('We read ', 'alpha words', ' here'), boxes, fills, { held: [...ONE_HELD, 4] })
    expect(mem.spanBoxes).toEqual([['0', { left: 0, right: 0, up: 7.5, down: 3.2, pad: [0.5, 1.2], fill: YELLOW }]])
    expect(claimed(mem, 5)).toEqual([true, true, true, true, false])
  })
  it('a group of another command’s (not soul’s): no ground read', () => {
    const fills = new Map(ONE_GROUND.map((_, b) => [b, YELLOW]))
    const mem = located([ONE], hl('We read ', 'alpha words', ' here', '\\textbf{'), ONE_GROUND, fills, {
      held: ONE_HELD,
      cmd: 'textbf',
    })
    expect(mem.spanBoxes).toBeUndefined()
    expect(claimed(mem, 4)).toEqual([false, false, false, false])
  })
})

describe('a panel round soul’s ground: \\colorbox{…}{\\hl{…}}, \\fcolorbox{…}{…}{\\hl{…}}', () => {
  // soul paints one rectangle a syllable and one a space, side by side, never one over another (\SOUL@ulunderline,
  // \SOUL@uleveryspace): a fill that holds another fill of the same line inside it is no piece of soul's. The box round the call
  // reads the ground of the soul group inside it as its content, as it reads an element's paint: the box stated and claimed
  // as before soul's calls were groups, and the ground inside it the soul group's. (The panel: \fboxsep, 3 pt, round "alpha
  // words", painted before the group's first glyph, before soul's first piece, holding the group's glyphs and no other)
  const CYAN = 0x00ffff,
    BLACK = 0x000000
  const PANEL: Box = [8, 0, 117, 695, 189, 710]
  const GROUND = { left: 0, right: 0, up: 7.5, down: 3.2, pad: [0.5, 1.2], fill: YELLOW }
  /** the line with the call inside a box group of `cmd` (span 0), the call span 1 */
  const boxed = (cmd: string): Piece[] => [
    text('We read '),
    {
      t: 'span',
      id: '0',
      style: 'other',
      open: `\\${cmd}{…}{`,
      close: '}',
      content: [{ t: 'span', id: '1', style: 'other', open: '\\hl{', close: '}', content: [text('alpha words')] }],
    },
    text(' here'),
  ]
  it('\\colorbox: the panel the box’s, stated and claimed; the ground inside it the soul group’s, stated and claimed', () => {
    const boxes: Box[] = [PANEL, ...ONE_GROUND]
    const fills = new Map(boxes.map((_, b): [number, number] => [b, b === 0 ? CYAN : YELLOW]))
    const mem = located([ONE], boxed('colorbox'), boxes, fills, {
      held: [0, 1, 2, 3],
      spans: [
        ['0', { cmd: 'colorbox' }],
        ['1', { cmd: 'hl' }],
      ],
    })
    expect(mem.spanBoxes).toEqual([
      ['0', { left: 3, right: 3, up: 10, down: 5, pad: [3, 3], fill: CYAN }],
      ['1', GROUND],
    ])
    expect(claimed(mem, 5)).toEqual([true, true, true, true, true])
  })
  it('\\colorbox of the ground’s colour, the ground on it seen by no reader: the box stated, the ground claimed with it', () => {
    const boxes: Box[] = [PANEL, ...ONE_GROUND]
    const fills = new Map(boxes.map((_, b): [number, number] => [b, YELLOW]))
    const mem = located([ONE], boxed('colorbox'), boxes, fills, {
      held: [0, 1, 2, 3],
      unseen: [1, 2, 3],
      spans: [
        ['0', { cmd: 'colorbox' }],
        ['1', { cmd: 'hl' }],
      ],
    })
    expect(mem.spanBoxes).toEqual([['0', { left: 3, right: 3, up: 10, down: 5, pad: [3, 3], fill: YELLOW }]])
    expect(claimed(mem, 5)).toEqual([true, true, true, true, true])
  })
  it('\\fcolorbox: its two fills the box’s, the ground inside them the soul group’s', () => {
    const boxes: Box[] = [[8, 0, 116.6, 694.6, 189.4, 710.4], PANEL, ...ONE_GROUND]
    const fills = new Map(boxes.map((_, b): [number, number] => [b, b === 0 ? BLACK : b === 1 ? CYAN : YELLOW]))
    const mem = located([ONE], boxed('fcolorbox'), boxes, fills, {
      held: [0, 1, 2, 3, 4],
      spans: [
        ['0', { cmd: 'fcolorbox' }],
        ['1', { cmd: 'hl' }],
      ],
    })
    expect(mem.spanBoxes).toEqual([
      ['0', { left: 3.4, right: 3.4, up: 10.4, down: 5.4, pad: [3.4, 3.4], fill: CYAN, rule: [0.4, BLACK] }],
      ['1', GROUND],
    ])
    expect(claimed(mem, 6)).toEqual([true, true, true, true, true, true])
  })
  it('a piece painted twice (two fills of one rectangle): each holds the other and neither is a panel, both claimed', () => {
    const twice: Box[] = [ONE_GROUND[0]!, ...ONE_GROUND]
    const fills = new Map(twice.map((_, b) => [b, YELLOW]))
    const mem = located([ONE], hl('We read ', 'alpha words', ' here'), twice, fills, { held: [0, 1, 2, 3] })
    expect(claimed(mem, 5)).toEqual([true, true, true, true, true])
  })
  it('a panel no box reading states (the call in no box group): no piece of the ground, left as it is', () => {
    const boxes: Box[] = [PANEL, ...ONE_GROUND]
    const fills = new Map(boxes.map((_, b): [number, number] => [b, b === 0 ? CYAN : YELLOW]))
    const mem = located([ONE], hl('We read ', 'alpha words', ' here'), boxes, fills, { held: [0, 1, 2, 3] })
    expect(mem.spanBoxes).toEqual([['0', GROUND]])
    expect(claimed(mem, 5)).toEqual([false, true, true, true, true])
  })
})

describe('a box round a soul call of one piece (one syllable): the ground holds the box’s text as the box’s own fill does', () => {
  // The box's reading counts the seen fills painted right before its text that hold it: soul's one piece is one of them, so
  // `\colorbox{…}{\hl{x}}` read as two fills that are no \fcolorbox's, `\fbox{\hl{x}}` as a fill that is not against its frame,
  // and the panel or the frame stayed where the original painted it, claimed by nobody. The box is read again once the ground
  // is its group's. ("words", glyphs 14..18, x 156..186, one syllable; \fboxsep 3 pt, \fboxrule 0.4 pt)
  const CYAN = 0x00ffff,
    BLACK = 0x000000
  const PANEL: Box = [14, 0, 153, 695, 189, 710]
  const PIECE = ground(700, [[14, 156, 186]])
  const SPANS: [string, { cmd: string }][] = [
    ['0', { cmd: 'colorbox' }],
    ['1', { cmd: 'hl' }],
  ]
  const boxed = (cmd: string): Piece[] => [
    text('We read alpha '),
    {
      t: 'span',
      id: '0',
      style: 'other',
      open: `\\${cmd}{…}{`,
      close: '}',
      content: [{ t: 'span', id: '1', style: 'other', open: '\\hl{', close: '}', content: [text('words')] }],
    },
    text(' here'),
  ]
  const PANEL_BOX = { left: 3, right: 3, up: 10, down: 5, pad: [3, 3], fill: CYAN }
  it('\\colorbox: the panel the box’s, the piece the soul group’s, both stated and claimed', () => {
    const boxes: Box[] = [PANEL, ...PIECE]
    const fills = new Map<number, number>([
      [0, CYAN],
      [1, YELLOW],
    ])
    const mem = located([ONE], boxed('colorbox'), boxes, fills, { held: [0, 1], spans: SPANS })
    expect(mem.spanBoxes?.find(([id]) => id === '0')).toEqual(['0', PANEL_BOX])
    expect(mem.spanBoxes?.some(([id, box]) => id === '1' && box.fill === YELLOW)).toBe(true)
    expect(claimed(mem, 2)).toEqual([true, true])
  })
  it('\\fcolorbox: its two fills the box’s, the piece the soul group’s', () => {
    const boxes: Box[] = [[14, 0, 152.6, 694.6, 189.4, 710.4], PANEL, ...PIECE]
    const fills = new Map<number, number>([
      [0, BLACK],
      [1, CYAN],
      [2, YELLOW],
    ])
    const mem = located([ONE], boxed('fcolorbox'), boxes, fills, { held: [0, 1, 2], spans: SPANS })
    expect(mem.spanBoxes?.find(([id]) => id === '0')).toEqual([
      '0',
      { left: 3.4, right: 3.4, up: 10.4, down: 5.4, pad: [3.4, 3.4], fill: CYAN, rule: [0.4, BLACK] },
    ])
    expect(claimed(mem, 3)).toEqual([true, true, true])
  })
  it('\\fbox: its four rules the box’s, the piece the soul group’s', () => {
    // (the piece before the text, the frame's rules after it, as TeX paints them here)
    const boxes: Box[] = [
      ...PIECE,
      [19, 0, 152.6, 694.6, 189.4, 695],
      [19, 0, 152.6, 710, 189.4, 710.4],
      [19, 0, 152.6, 694.6, 153, 710.4],
      [19, 0, 189, 694.6, 189.4, 710.4],
    ]
    const fills = new Map<number, number>([[0, YELLOW], ...[1, 2, 3, 4].map((b): [number, number] => [b, BLACK])])
    const mem = located([ONE], boxed('fbox'), boxes, fills, { held: [0], spans: SPANS })
    expect(mem.spanBoxes?.find(([id]) => id === '0')).toEqual([
      '0',
      { left: 3.4, right: 3.4, up: 10.4, down: 5.4, pad: [3.4, 3.4], rule: [0.4, BLACK] },
    ])
    expect(claimed(mem, 5)).toEqual([true, true, true, true, true])
  })
  it('the same box round two pieces, read at the first reading: as before', () => {
    const two = ground(700, [
      [8, 120, 132],
      [10, 132, 150],
    ])
    const boxes: Box[] = [[8, 0, 117, 695, 153, 710], ...two]
    const fills = new Map<number, number>([
      [0, CYAN],
      [1, YELLOW],
      [2, YELLOW],
    ])
    const content: Piece[] = [
      text('We read '),
      {
        t: 'span',
        id: '0',
        style: 'other',
        open: '\\colorbox{…}{',
        close: '}',
        content: [{ t: 'span', id: '1', style: 'other', open: '\\hl{', close: '}', content: [text('alpha')] }],
      },
      text(' words here'),
    ]
    const mem = located([ONE], content, boxes, fills, { held: [0, 1, 2], spans: SPANS })
    expect(mem.spanBoxes?.find(([id]) => id === '0')).toEqual(['0', PANEL_BOX])
    expect(claimed(mem, 3)).toEqual([true, true, true])
  })
})

describe('soul’s \\ul and \\st lines: the reading of a group’s lines states them as ulem’s', () => {
  // (a line set at 5 a glyph and 3.3 a space; soul's rules filled, 0.1 ex thick (0.43), a syllable's widened by the overlap)
  const CHAR = 5,
    SPACE = 3.3,
    T = 0.43
  const setLine = (s: string, y: number) => {
    const glyphs: RuleGlyph[] = []
    const words: [number, number][] = []
    let at = 72
    for (const w of s.split(' ')) {
      const x0 = at
      for (const u of w) {
        glyphs.push({ u, page: 1, x0: at, x1: at + CHAR, y, size: 10 })
        at += CHAR
      }
      words.push([x0, at])
      at += SPACE
    }
    return { glyphs, words }
  }
  /** soul's pieces under words `from`..`to`: each word a syllable widened by the overlap, each space between as it stands, the
   *  rule's middle `mid` under the baseline (negative: over it) */
  const soulRules = (words: [number, number][], from: number, to: number, y: number, mid: number): RuleBox[] => {
    const out: RuleBox[] = []
    for (let k = from; k <= to; k++) {
      const [a, b] = words[k]!
      out.push([1, a - OVER, y - mid - T / 2, b + OVER, y - mid + T / 2])
      if (k < to) out.push([1, b, y - mid - T / 2, words[k + 1]![0], y - mid + T / 2])
    }
    return out
  }
  const L1 = 'We read the long road'
  const L2 = 'over the hills and on'
  const a = setLine(L1, 700),
    b = setLine(L2, 688)
  const glyphs = [...a.glyphs, ...b.glyphs]
  // (the group "the long road", the end of line 1 (glyphs 6..16), and "over the hills" of line 2)
  const n1 = a.glyphs.length
  const g = [...Array.from({ length: 11 }, (_, k) => 6 + k), ...Array.from({ length: 12 }, (_, k) => n1 + k)]
  const read = (boxes: RuleBox[]) => new Map(groupRulesOf(new Map([['0', g]]), glyphs, boxes).map(([id, r]) => [id, r]))
  it('\\ul: one run a line, 0.7 ex under the baseline', () => {
    const boxes = [...soulRules(a.words, 2, 4, 700, 3.01), ...soulRules(b.words, 0, 2, 688, 3.01)]
    expect(read(boxes).get('0')).toEqual([[3.01, T]] satisfies GroupRule[])
  })
  it('\\st: one run a line, 0.5 ex over the baseline', () => {
    const boxes = [...soulRules(a.words, 2, 4, 700, -2.15), ...soulRules(b.words, 0, 2, 688, -2.15)]
    expect(read(boxes).get('0')).toEqual([[-2.15, T]] satisfies GroupRule[])
  })
})
