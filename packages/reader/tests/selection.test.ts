// The selection on a laid page (docs/PDF-READER.md §11.11, "The width of a translated span" and "The selection's paint"): a
// translated span as wide as its run is drawn, so that each of its characters stands on its glyph; the characters of a
// member's laid text each span holds; and the bands of a range of that text, one a line (selection.ts rangeBands). Pure, on
// geometry alone (happy-dom: no layout).
import type { Placed } from '@readarxiv/format'
import { afterEach, describe, expect, it } from 'vitest'
import type { Faces } from '../src/compose/faces.ts'
import type { Item, Laid, Page } from '../src/compose/page.ts'
import { BAND_OVER, BAND_UNDER, createSelection, rangeBands, unionOf } from '../src/compose/selection.ts'
import {
  edgeAt,
  laidOver,
  laidText,
  type Piece,
  type TextContent,
  type TextItem,
  textLayerOf,
} from '../src/compose/text.ts'
import { TextLayerBuilder } from './helpers/text-layer.ts'

const faces = {
  familyOf: () => 'serif',
  classOf: (id: string) => `f-${id}`,
  fontOf: (id: string) => `${id === 'bold' ? 700 : 400} 100px serif`,
} as unknown as Faces
/** a measure of our own: a CJK character (and a full-width mark) one em, any other character half an em */
const measure = (s: string, _f: string, size: number) =>
  [...s].reduce((w, c) => w + ((c.codePointAt(0) ?? 0) >= 0x2e80 ? 1 : 0.5) * size, 0)
const edge = (it: Item, u: number) => edgeAt(it, u, measure, faces)
const OC = { type: 'beginMarkedContentProps', tag: 'OC' }
const EMC = { type: 'endMarkedContent' }
const item = (str: string, x: number, y: number, w: number, s = 10) => ({
  str,
  dir: 'ltr',
  transform: [s, 0, 0, s, x, y],
  width: w,
  height: s,
  fontName: 'f',
  hasEOL: false,
})
const contentOf = (items: unknown[]): TextContent =>
  ({ items, styles: { f: {} }, lang: null }) as unknown as TextContent
const placed = (ord: number, lines: [number, number, number][]): Placed =>
  ({
    ord,
    kind: 'para',
    text: `u${ord}`,
    lead: 12,
    style: { role: 'serif', size: 10 },
    align: 'j',
    lines: lines.map(([y, x0, x1]) => [1, 0, x0, x1, y, y + 8, y - 2, x0, x1, 0]),
    els: [],
    room: { below: 0 },
  }) as unknown as Placed
const pageOf = (lines: Laid['lines']): Page => ({
  page: 1,
  wait: { rows: [], faces: [] },
  links: [],
  members: [{ ord: 1, page: 1, state: 'laid', off: 3, lines, lit: { left: [], right: [], own: [] } }],
})
type Out = { str: string; transform: number[]; width: number }
const textsOf = (c: TextContent) => (c.items as Out[]).filter((x) => typeof x.str === 'string')
/** where the text layer lays a translated span's characters: its text laid out in its face at its size, scaled across by the
 *  scale laidText gives it (`scales`, its index among the text items) */
const layerPlace = (r: ReturnType<typeof laidText>, t: Out) => (i: number) => {
  const k = r.scales[textsOf(r.content).indexOf(t)] as number
  return t.transform[4]! + measure(t.str.slice(0, i), '', t.transform[3]!) * k
}

// (a justified CJK line of six characters at 10, its third a comma compressed to half an em and the line's slack spread, each character at its
// own place; its span's text is the run's, its end the last character's place and its advance)
const CJK: Item = { s: '中文，测试。', x: 50, face: 'cjk', size: 10, dx: [0, 11, 22, 28, 39, 50] }

describe('a translated span as wide as its run is drawn (§11.11)', () => {
  it("is the run's characters' own places to its last one's end, not its text's natural advance", () => {
    const m = placed(1, [[700, 50, 130]])
    // (a line of slack alone, 2 a gap: one span, its last character's end at 50 + 60 + 10; its natural advance six ems, 60)
    const slack: Item = { ...CJK, dx: [0, 12, 24, 36, 48, 60] }
    const r = laidText(
      contentOf([OC, item('original', 50, 700, 60), EMC]),
      pageOf([[700, 50, 130, [slack]]]),
      new Map([[1, m]]),
      faces,
      measure,
    )
    const t = textsOf(r.content).find((x) => x.str === CJK.s) as Out
    expect(t.width).toBe(70)
    // (each character where it is drawn but for the share of the slack PDF.js's one scale spreads after it: within the slack of
    // one gap; before, the span ended 10 short and its last character stood 10 left of its glyph)
    for (let i = 0; i < 6; i++)
      expect(Math.abs(layerPlace(r, t)(i) - 50 - (slack.dx?.[i] as number))).toBeLessThanOrEqual(2)
  })
  it("a run with a compressed mark inside is one span as wide as it is drawn; PDF.js's one scale places what follows the mark", () => {
    const m = placed(1, [[700, 50, 120]])
    const r = laidText(
      contentOf([OC, item('original', 50, 700, 60), EMC]),
      pageOf([[700, 50, 120, [CJK]]]),
      new Map([[1, m]]),
      faces,
      measure,
    )
    const t = textsOf(r.content)
    // (one span from its first character's place to its last one's end, 60; the comma drawn 6 for its 10: the one scale sets the characters at their natural
    // advances, the ones before the comma short of their slack, the ones after it right of their glyphs by what of the
    // comma's compression the slack after it leaves, 2 at most: the run is not cut there, docs/PDF-READER.md §11.11)
    expect(t.map((x) => [x.str, x.transform[4], x.width])).toEqual([[CJK.s, 50, 60]])
    const off = [...CJK.s].map((_, i) => layerPlace(r, t[0] as Out)(i) - 50 - (CJK.dx?.[i] as number))
    expect(off.map((v) => Math.round(v * 100) / 100)).toEqual([0, -1, -2, 2, 1, 0])
  })
  it('a run of one character: its matrix its size both ways, its span scaled by the reader as any other', () => {
    const one: Item = { s: '（', x: 80, face: 'cjk', size: 10, dx: [0] }
    const m = placed(1, [[700, 50, 120]])
    const r = laidText(
      contentOf([OC, item('original', 50, 700, 60), EMC]),
      pageOf([[700, 50, 120, [one]]]),
      new Map([[1, m]]),
      faces,
      measure,
    )
    const t = textsOf(r.content).find((x) => x.str === '（') as Out
    expect(t.transform).toEqual([10, 0, 0, 10, 80, 700])
    expect(t.width).toBe(10)
    expect(r.scales[textsOf(r.content).indexOf(t)]).toBe(1)
  })
  it("a space a copy adds after a translated run widens its span by the space's advance: its characters stay on their glyphs", () => {
    const m = placed(1, [
      [700, 50, 300],
      [688, 50, 300],
    ])
    const r = laidText(
      contentOf([OC, item('original one', 50, 700, 100), item('original two', 50, 688, 100), EMC]),
      pageOf([
        [700, 50, 300, [{ s: 'erste', x: 50, face: 'sans', size: 10 }]],
        [688, 50, 300, [{ s: 'zweite', x: 50, face: 'sans', size: 10 }]],
      ]),
      new Map([[1, m]]),
      faces,
      measure,
    )
    const t = textsOf(r.content).find((x) => x.str === 'erste ') as Out
    expect(t.width).toBe(30)
    for (let i = 0; i < 5; i++) expect(layerPlace(r, t)(i)).toBeCloseTo(50 + 5 * i, 9)
  })
  it("a translated span is scaled by the reader's own measure, the one its width is measured by: its width over its text's advance in its face at its size; the page's own spans are PDF.js's", () => {
    // (a run laid at its natural advances: 1; the justified CJK run drawn 70 for its natural 60: 70/60; the page's own: none.
    // PDF.js's own scale is its canvas's, in a text rendering of its own: on a system that lays a web font out on whole-pixel
    // advances there, the span stood off its glyphs by the difference, docs/PDF-READER.md §11.11)
    const m = placed(1, [
      [700, 50, 300],
      [688, 50, 300],
    ])
    const r = laidText(
      contentOf([
        item('Head', 50, 720, 40),
        OC,
        item('original one', 50, 700, 100),
        item('original two', 50, 688, 100),
        EMC,
      ]),
      pageOf([
        [700, 50, 300, [{ ...CJK, dx: [0, 12, 24, 36, 48, 60] }]],
        [688, 50, 300, [{ s: 'zweite', x: 50, face: 'sans', size: 10 }]],
      ]),
      new Map([[1, m]]),
      faces,
      measure,
    )
    const strs = textsOf(r.content).map((x) => x.str)
    expect(strs).toEqual(['Head', CJK.s, 'zweite'])
    expect(r.scales.map((k) => (k === null ? null : Math.round(k * 1e4) / 1e4))).toEqual([null, 1.1667, 1])
  })
  it("a run of a bold face is measured in it and its span drawn in its face's class: its width, its edges and its span's face the drawing's", () => {
    // (a measure of our own that knows a weight: a bold character 0.6 em, any other half an em)
    const weighed = (s: string, font: string, size: number) => [...s].length * size * (/^700 /.test(font) ? 0.6 : 0.5)
    const m = placed(1, [[700, 50, 300]])
    const head: Item = { s: 'Kopf', x: 50, face: 'bold', size: 10 }
    const r = laidText(
      contentOf([OC, item('original', 50, 700, 60), EMC]),
      pageOf([[700, 50, 300, [head]]]),
      new Map([[1, m]]),
      faces,
      weighed,
    )
    const t = textsOf(r.content).find((x) => x.str === 'Kopf') as Out
    const k = textsOf(r.content).indexOf(t)
    expect(t.width).toBe(24)
    expect(r.scales[k]).toBe(1)
    expect(r.classes[k]).toBe('f-bold')
    expect(edgeAt(head, 2, weighed, faces)).toBe(62)
  })
  it("names, for each span, the characters of its member's laid text it holds; none for the page's own", () => {
    const m = placed(1, [[700, 50, 300]])
    const crop: Item = { s: 'x', x: 120, src: [1, 200, 698, 210, 708, 700], k: 1, piece: 'e1' }
    const r = laidText(
      contentOf([item('Head', 50, 720, 30), OC, item('original', 50, 700, 60), EMC]),
      pageOf([
        [
          700,
          50,
          300,
          [{ s: 'vor ', x: 50, face: 'sans', size: 10 }, crop, { s: ' nach', x: 135, face: 'sans', size: 10 }],
        ],
      ]),
      new Map([[1, m]]),
      faces,
      measure,
    )
    const strs = textsOf(r.content).map((x) => x.str)
    expect(strs).toEqual(['Head', 'vor ', 'x', ' nach'])
    // (the page's own heading none; the runs and the crop's own copy text their places in "vor x nach")
    expect(r.owners).toEqual([null, [[0, 4, 1, 0, 4]], [[0, 1, 1, 4, 1]], [[0, 5, 1, 5, 5]]])
  })
})

describe('the lines a translation takes the place of (laidOver)', () => {
  it('are the same to it told one by one, as they stand among the page’s, or all at once, however many there are', () => {
    const [LINES, LAID] = [120, 90]
    // (a formula in every third line, each drawn again in a line of the translation)
    const ink = (i: number): [number, number, number, number, number, number] => {
      const y = 800 - 5 * i
      return [1, 100, y - 1, 110, y + 4, y]
    }
    const runs = Array.from({ length: LINES }, (_, i) => {
      const words = { ...item(`line ${i}`, 50, 800 - 5 * i, 40, 5), of: null }
      return i % 3 ? [words] : [words, { ...item(`x${i}`, 100, 800 - 5 * i, 10, 5), of: ink(i) }]
    }) as unknown as TextItem[][]
    const lines = Array.from({ length: LAID }, (_, i) => [
      800 - 6 * i,
      50,
      150,
      [
        { s: `Zeile ${i}`, x: 50, face: 'latin', size: 5 },
        ...(3 * i < LINES ? [{ s: `x${3 * i}`, x: 100, src: ink(3 * i), k: 1, piece: String(i) }] : []),
      ],
    ]) as unknown as Laid['lines']
    const page = pageOf(lines)
    const told = (stream: Piece[]) => {
      const { text, ...r } = laidOver(
        contentOf([]),
        [
          { kind: 'kept', e: item('before', 50, 810, 30) as TextItem },
          ...stream,
          { kind: 'kept', e: item('after', 50, 90, 30) as TextItem },
        ],
        page,
        new Map(page.members.map((m) => [m.ord, m as Laid])),
        faces,
        measure,
      )
      return { ...r, owners: text.owners }
    }
    const one = told(runs.map((items) => ({ kind: 'run', ord: 1, items })))
    expect(one).toEqual(told([{ kind: 'run', ord: 1, items: runs.flat() }]))
    // (every formula once, at its line's end)
    const said = textsOf(one.content).map((t) => t.str)
    expect(said.filter((t) => /^x/.test(t)).map((t) => t.trim())).toEqual(
      Array.from({ length: LINES / 3 }, (_, i) => `x${3 * i}`),
    )
    expect([said[0], said.at(-1)]).toEqual(['before', 'after'])
  })
})

describe('the bands of a range of a laid text (selection.ts rangeBands)', () => {
  // (two lines at 700 and 686: a CJK run with a crop inside, then a Latin run with a space at its end; a line of a crop alone)
  const lines: Laid['lines'] = [
    [
      700,
      50,
      150,
      [
        { s: '中文，', x: 50, face: 'cjk', size: 10, dx: [0, 10, 20] },
        { s: 'x+y', x: 75, src: [1, 300, 697, 330, 708, 700], k: 1, piece: 'e1' },
        { s: '测试', x: 110, face: 'cjk', size: 10, dx: [0, 10] },
      ],
    ],
    [686, 50, 150, [{ s: 'Transformer ', x: 50, face: 'latin', size: 10 }]],
    [672, 50, 150, [{ s: '', x: 50, src: [1, 300, 660, 340, 676, 672], k: 1, piece: 'e2' }]],
  ]
  const m = { lines }
  const band = (y: number, s = 10) => [y - BAND_UNDER * s, y + BAND_OVER * s]
  it("is one band a line, from its first selected character's left to its last one's end, across a crop inside it", () => {
    // (the first line's units 1 to 7, its second and third characters, the crop and the next run's first: from the second
    // character's place to that one's end, the next character's place)
    expect(rangeBands(m, 1, 7, edge)).toEqual([[60, ...band(700).slice(0, 1), 120, band(700)[1]]])
  })
  it('runs across lines: each line from its start or to its end, the white space at an end not painted', () => {
    // (from the first line's last character to the whole of "Transformer " and the crop line's one character)
    const b = rangeBands(m, 7, 21, edge)
    expect(b).toEqual([
      [120, band(700)[0], 130, band(700)[1]],
      [50, band(686)[0], 105, band(686)[1]],
      [50, 660, 90, 676],
    ])
  })
  it('a range of white space alone, or past the text, paints nothing; one inside a character keeps the character', () => {
    expect(rangeBands(m, 19, 20, edge)).toEqual([])
    expect(rangeBands(m, 40, 50, edge)).toEqual([])
    const pair: Laid['lines'] = [[700, 50, 150, [{ s: '𠀀字', x: 50, face: 'cjk', size: 10, dx: [0, 10] }]]]
    expect(rangeBands({ lines: pair }, 0, 2, edge)).toEqual([[50, ...band(700).slice(0, 1), 60, band(700)[1]]])
  })
  it("a line's band is its largest run on the baseline's, a raised mark's own size aside; a turned line has none here", () => {
    const mixed: Laid['lines'] = [
      [
        700,
        50,
        150,
        [
          { s: 'ab', x: 50, face: 'latin', size: 9 },
          { s: '1', x: 60, face: 'latin', size: 12, rise: 3 },
          { s: 'cd', x: 70, face: 'latin', size: 10 },
        ],
      ],
      [650, 50, 150, [{ s: 'up', x: 50, face: 'latin', size: 10, dir: [0, 1] }]],
    ]
    expect(rangeBands({ lines: mixed }, 0, 5, edge)).toEqual([[50, ...band(700).slice(0, 1), 80, band(700)[1]]])
    expect(rangeBands({ lines: mixed }, 5, 7, edge)).toEqual([])
  })
})

describe("the stretches a selection holds of a member's laid text (selection.ts unionOf)", () => {
  it('keeps two ranges apart, in order; merges only those that overlap or touch; an empty one paints nothing', () => {
    expect(
      unionOf([
        [10, 15],
        [0, 5],
      ]),
    ).toEqual([
      [0, 5],
      [10, 15],
    ])
    expect(
      unionOf([
        [0, 5],
        [5, 9],
      ]),
    ).toEqual([[0, 9]])
    expect(
      unionOf([
        [0, 6],
        [4, 9],
        [20, 22],
      ]),
    ).toEqual([
      [0, 9],
      [20, 22],
    ])
    expect(
      unionOf([
        [0, 10],
        [2, 4],
      ]),
    ).toEqual([[0, 10]])
    expect(
      unionOf([
        [3, 3],
        [7, 8],
      ]),
    ).toEqual([[7, 8]])
    expect(unionOf([])).toEqual([])
  })
  it("two passages of one line are two bands, the line's characters between them unpainted", () => {
    const lines: Laid['lines'] = [[700, 50, 150, [{ s: 'abcdefghij', x: 50, face: 'latin', size: 10 }]]]
    const bands = unionOf([
      [6, 9],
      [1, 3],
    ]).flatMap(([f, t]) => rangeBands({ lines }, f, t, edge))
    const [foot, head] = [700 - BAND_UNDER * 10, 700 + BAND_OVER * 10]
    expect(bands).toEqual([
      [55, foot, 65, head],
      [80, foot, 95, head],
    ])
  })
})

describe('the paint of a selection on a page with a text layer of ours (createSelection)', () => {
  afterEach(() => {
    document.getSelection()?.removeAllRanges()
    document.body.replaceChildren()
  })
  it('is there for words selected before it was made, follows them, and goes with it', async () => {
    const m = [[700, 50, 110, [CJK]]] as Laid['lines']
    const content = contentOf([OC, item('The first line of it.', 50, 700, 90), EMC])
    const said = laidText(content, pageOf(m), new Map([[1, placed(1, [[700, 50, 300]])]]), faces, measure)
    const viewport = { rotation: 0 } as never
    const layer = await textLayerOf({ viewer: { TextLayerBuilder } } as never, said.content, viewport, 'zh', said)
    const [page, over] = [document.createElement('div'), document.createElement('div')]
    over.className = 'axt-over'
    over.append(layer)
    page.append(over)
    document.body.append(page)
    const frames: (() => void)[] = []
    const on = () => () => {}
    const panes = {
      scale: 1,
      on,
      right: { pages: 1, near: () => true, on },
      pageElement: () => page,
      frameOf: () => ({ width: 600, height: 800, w: 600, h: 800, turn: 0 }),
      boxOf: (_side: string, _n: number, [x0, y0, x1, y1]: number[] = []) => ({
        left: x0,
        top: 800 - (y1 as number),
        width: (x1 as number) - (x0 as number),
        height: (y1 as number) - (y0 as number),
      }),
    }
    const text = layer.querySelector('span')?.firstChild as Text
    const select = (from: number, to: number) => document.getSelection()?.setBaseAndExtent(text, from, text, to)
    select(1, 3)
    const paint = createSelection({
      panes: panes as never,
      clock: { frame: (f: () => void) => frames.push(f), cancel: () => {} } as never,
    })
    const painted = () => {
      for (const f of frames.splice(0)) f()
      return paint.painted().pages[1]
    }
    const [head, foot] = [800 - 700 - 10 * BAND_OVER, 800 - 700 + 10 * BAND_UNDER]
    expect(painted()).toEqual([[61, head, 78, foot]])
    select(0, 1)
    document.dispatchEvent(new Event('selectionchange'))
    expect(painted()).toEqual([[50, head, 61, foot]])
    expect(page.querySelectorAll('.axt-hl-layer > .axt-sel')).toHaveLength(1)
    paint.dispose()
    expect(page.querySelector('.axt-sel')).toBeNull()
  })
})
