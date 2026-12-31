// The glance's page read (glance/read.ts), its names: a heading that is one of babel's names and stands alone on its line is
// no unit (a translator given the one word "Abstract" answers with any sense of it) but a name of the part, which the
// typesetter sets in the target's own word, as the final page does. Pages stated as PDF.js gives their text: each item its
// string, its place and size, its face.
import type { Piece, Placed, Row } from '@readarxiv/format'
import { layPage, rulesFor } from '@readarxiv/typeset'
import type { PDFPageProxy } from 'pdfjs-dist'
import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { kindShown } from '../src/compose/classes.ts'
import type { Page } from '../src/compose/page.ts'
import { type Box, legible } from '../src/glance/glyphs.ts'
import { blocksOfPage, partOf } from '../src/glance/read.ts'
import { wordsOn } from '../src/glance/words.ts'
import { viewportAt } from './helpers/page-view.ts'
import { TextLayerBuilder } from './helpers/text-layer.ts'

/** (`slant`: how far the page leans an upright face to the right for its height; `fill`: its colour, else black; `turned`: whether
 *  the page turns it to be read from below) */
type Item = [
  s: string,
  x: number,
  base: number,
  size: number,
  face?: string,
  width?: number,
  letters?: number[],
  slant?: number,
  fill?: string,
  turned?: boolean,
]
type Glyph = {
  originalCharCode: number
  unicode: string
  fontChar: string
  width: number
  isSpace: boolean
  isInFont: boolean
}
/** a letter's ink under and over its baseline, in its size: the browser's measure, stood in for (the glyphs of a face say their
 *  letter and their width). TeX's face of large signs hangs from its baseline */
const inkOf = (c: string, face: string): [under: number, over: number] =>
  face.includes('CMEX')
    ? [0.96, 0.04]
    : c === '¯'
      ? [-0.6, 0.65]
      : c === ' '
        ? [0, 0]
        : /[()[\]{}|/]/.test(c)
          ? [0.25, 0.75]
          : [/[gjpqy,;Q]/.test(c) ? 0.22 : 0.02, /[acegm-su-z.,·=−-]/.test(c) ? 0.46 : 0.69]
beforeAll(() => {
  function measureText(this: { font: string }, said: string) {
    const [under, over] = inkOf([...said][0] as string, this.font)
    return {
      width: said.length * 50,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: Number([...said].slice(1).join('')) * 100,
      actualBoundingBoxAscent: over * 100,
      actualBoundingBoxDescent: under * 100,
    }
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText } as never)
})
/** a document that hides no layer */
const ALL = { isVisible: () => true }
/** a page drawn with these items, each as wide as it says, or as its letters at half its size a letter; its glyphs the items'
 *  letters, each an equal part of its item, or as wide as `letters` says; `bars`: the paths it strokes, or fills in a colour, each in its own where
 *  there are more */
const page = (items: Item[], n: number, bars: Box[] = [], ...colours: string[]) => {
  const wide = ([s, , , size, , width = s.length * size * 0.5]: Item) => width
  const [fnArray, argsArray]: [number[], unknown[][]] = [[], []]
  const op = (fn: number, ...args: unknown[]) => {
    fnArray.push(fn)
    argsArray.push(args)
  }
  for (const item of items) {
    const [s, x, base, size, face = 'CMR10', , letters, slant = 0, fill = '#000000', turned] = item
    op(OPS.setFillRGBColor, fill)
    op(OPS.beginText)
    op(OPS.setFont, face, size)
    op(OPS.setTextMatrix, turned ? [0, 1, -1, 0, x, base] : [1, 0, slant, 1, x, base])
    const width = (k: number) => ((letters?.[k] ?? wide(item) / s.length) / size) * 1000
    op(
      OPS.showText,
      [...s].map(
        (unicode, k): Glyph => ({
          originalCharCode: k,
          unicode,
          fontChar: `${unicode}${width(k) / 1000}`,
          width: width(k),
          isSpace: unicode === ' ',
          isInFont: true,
        }),
      ),
    )
  }
  for (const [i, box] of bars.entries()) {
    const colour = colours[i] ?? colours[0]
    if (colour) op(OPS.setFillRGBColor, colour)
    op(OPS.constructPath, colour ? OPS.fill : OPS.stroke, [null], box)
  }
  return {
    pageNumber: n,
    userUnit: 1,
    getViewport: ({ scale }: { scale: number }) => viewportAt(scale),
    commonObjs: { has: () => true, get: (name: string) => ({ name, loadedName: name }) },
    _intentStates: new Map([
      ['', { displayReadyCapability: {}, operatorList: { fnArray, argsArray, lastChunk: true } }],
    ]),
  } as unknown as PDFPageProxy
}
/** a paragraph of five lines under `top`, each `text` */
const para = (text: string, top: number): Item[] =>
  Array.from({ length: 5 }, (_, i): Item => [text, 72, top - 12 * i, 10])
const PROSE = 'We study the problem of reading a paper in a language that is not its own, and'
const TITLE: Item = ['Reading a Paper in a Language of One’s Own', 110, 700, 17, 'CMBX12']
/** the blocks of a page and its part's members: the first page's under its title (the title's aside), or a later page's */
async function read(items: Item[], n = 1, bars: Box[] = []) {
  const { blocks, lines, things } = blocksOfPage(page(n === 1 ? [TITLE, ...items] : items, n, bars), OPS, ALL)
  const members = partOf(n, blocks, lines, things).flows.map((f) => f[0] as Placed)
  return n === 1 ? { blocks: blocks.slice(1), members: members.slice(1) } : { blocks, members }
}
const isName = (b: object) => 'name' in b

describe('a heading that is a name, alone on its line', () => {
  it('is a name of the part and no unit: nothing of it is asked, and the typesetter is given its key, its place and its column’s room', async () => {
    const { blocks, members } = await read([['Abstract', 240, 600, 12, 'CMBX12'], ...para(PROSE, 580)])
    expect(blocks.map((b) => ('name' in b ? b.name : b.unit.kind))).toEqual(['abstract', 'para'])
    const [name, text] = members as [Placed, Placed]
    expect(name).toMatchObject({
      kind: 'name',
      text: { name: 'abstract' },
      plain: 'Abstract',
      style: { bold: 1, size: 12 },
    })
    // (one line, the heading's own; its column the paragraph's under it, where a longer word of another language has room)
    expect(name.lines).toHaveLength(1)
    expect([name.lines[0]?.[2], name.lines[0]?.[3]]).toEqual([240, 288])
    expect([name.lines[0]?.[7], name.lines[0]?.[8]]).toEqual([text.lines[0]?.[2], text.lines[0]?.[3]])
    expect(name.room.side).toEqual([text.lines[0]?.[2], text.lines[0]?.[3]])
    expect(typeof text.text).toBe('string')
  })

  it('is told whatever its case, a stop or a colon after it aside; in capitals where the page’s is', async () => {
    for (const [said, key, caps] of [
      ['ABSTRACT', 'abstract', true],
      ['Abstract.', 'abstract', false],
      ['References', 'ref', false],
      ['REFERENCES', 'ref', true],
      ['Bibliography', 'bib', false],
      ['Contents', 'contents', false],
      ['List of Figures', 'listfigure', false],
      ['Appendix', 'appendix', false],
    ] as const) {
      const { members } = await read([[said, 72, 600, 12, 'CMBX12'], ...para(PROSE, 580)], 2)
      expect(members[0], said).toMatchObject({ kind: 'name', text: { name: key } })
      expect(((members[0] as Placed).text as { caps?: number }).caps, said).toBe(caps ? 1 : undefined)
    }
  })

  it('is not told of a heading with its number, a name that leads its paragraph, a paragraph that begins with one, nor of the names a class sets as labels', async () => {
    for (const [said, face] of [
      ['1 Introduction', 'CMBX12'],
      ['Appendix A', 'CMBX12'],
      ['Abstract—We study the problem of reading a paper in a language', 'CMBX10'],
      ['Abstract interpretation of programs is the subject of this paper, and', 'CMR10'],
    ] as const) {
      const { blocks } = await read([[said, 72, 600, 12, face], ...para(PROSE, 580)], 2)
      expect(isName(blocks[0] as object), said).toBe(false)
      expect((blocks[0] as { unit: { kind: string } }).unit.kind, said).toBe('heading')
    }
    // (its number is its label, and no part of it: what is left is the name)
    const { blocks } = await read([['7 References', 72, 600, 12, 'CMBX12'], ...para(PROSE, 580)], 2)
    expect(blocks[0]).toMatchObject({ name: 'ref', label: { is: { kind: 'head', num: ['7', expect.anything()] } } })
    // (a figure's word, a table's, a proof's lead: the original's, as before: under 12 letters and no heading; in bold too)
    for (const said of ['Figure', 'Table', 'Proof', 'Proof.']) {
      const { blocks } = await read([[said, 72, 600, 10, 'CMBX10'], ...para(PROSE, 560)], 2)
      expect(blocks.some(isName), said).toBe(false)
    }
  })

  it('is not told of a name over two lines, nor of body text that is a name’s word', async () => {
    const { blocks } = await read(
      [
        ['List of', 72, 600, 12, 'CMBX12'],
        ['Figures', 72, 586, 12, 'CMBX12'],
        ...para(PROSE, 560),
        ['Contents', 72, 480, 10],
        ...para(PROSE, 450),
      ],
      2,
    )
    expect(blocks.some(isName)).toBe(false)
  })
})

/** the block of `item`, set alone between two paragraphs of body text (size 10) on a later page: `heading` or `para` where
 *  it is a unit, `name:<key>` where it is a name, undefined where the read leaves it the original's */
async function alone(item: Item) {
  const { blocks } = await read([...para(PROSE, 700), item, ...para(PROSE, 560)], 2)
  const b = blocks.find((x) => x.lines[0]?.base === item[2])
  return b && ('name' in b ? `name:${b.name}` : b.unit.kind)
}

// What a heading is (read.ts headingOf): one by its word, one by its number, one by its size, one by its weight. The last
// alone asks for a size too, no smaller than 95 % of the body's: a bold line set smaller is a figure's label or a table's,
// never the paper's heading. The bound is read off the third sample's 57 pages: of the 220 blocks that were headings by
// their weight alone, 171 are set under 0.95 of their page's body (the highest at 0.906) and none of them is a heading of
// the final page; 49 stand between 0.98 and 1.02 (the final page's own bold headings at 0.992); none in between, so any
// bound from 0.95 to 0.98 reads those pages alike, and 1.0 would lose four true headings. The cases below stand on both
// sides of that gap, and at the bound itself. Known: a paper's own bold heading set under the bound with no
// number and no word of the list (9 pt "Ablation" over a 10 pt body) is read as a label, a paragraph.
describe('a heading by its weight alone', () => {
  it('is one where it is set no smaller than the body: under 12 letters a unit still, and a heading by its kind', async () => {
    expect(await alone(['Setup', 72, 620, 9.92, 'CMBX10'])).toBe('heading')
    expect(await alone(['Setup', 72, 620, 10, 'CMBX10'])).toBe('heading')
    expect(await alone(['Evaluation Protocol', 72, 620, 9.92, 'CMBX10'])).toBe('heading')
  })

  it('is one at 95 % of the body’s size and a hair over it, none a hair under: the bound itself', async () => {
    expect(await alone(['Setup', 72, 620, 9.5, 'CMBX10'])).toBe('heading')
    expect(await alone(['Setup', 72, 620, 9.51, 'CMBX10'])).toBe('heading')
    expect(await alone(['Setup', 72, 620, 9.49, 'CMBX10'])).toBeUndefined()
    // (a paper's own bold heading at 9 pt over a 10 pt body, no number and no word of the list, is read as a label; with
    // its number, or a word of the list, it is a heading at that size too)
    expect(await alone(['Ablation', 72, 620, 9, 'CMBX10'])).toBe('para')
    expect(await alone(['3 Ablation', 72, 620, 9, 'CMBX10'])).toBe('heading')
    expect(await alone(['Conclusion', 72, 620, 9, 'CMBX10'])).toBe('heading')
  })

  it('asks for more than 60 % of its letters in bold, the bound itself not enough; and none of a line a tenth over the body’s size, the bound itself: a heading by its size in any weight', async () => {
    // (three letters of five in bold: 60 %, no heading, and under 12 letters no unit)
    const half: Item[] = [
      ['Set', 72, 620, 10, 'CMBX10'],
      ['up', 87, 620, 10, 'CMR10'],
    ]
    const { blocks } = await read([...para(PROSE, 700), ...half, ...para(PROSE, 560)], 2)
    expect(blocks.find((x) => x.lines[0]?.base === 620)).toBeUndefined()
    expect(await alone(['Approach', 72, 620, 11, 'CMR10'])).toBe('heading')
    expect(await alone(['Approach', 72, 620, 10.9, 'CMR10'])).toBeUndefined()
    // (a number makes a heading only before a capital letter: this one, in bold under the bound, is a label)
    expect(await alone(['3 ablation', 72, 620, 9, 'CMBX10'])).toBe('para')
  })

  it('is none where it is set smaller than the body: a figure’s bold label is a paragraph, under 12 letters too', async () => {
    expect(await alone(['Decoder', 300, 620, 6, 'CMBX10'])).toBe('para')
    // (the largest of the 171: 0.906 of the body)
    expect(await alone(['Decoder', 300, 620, 9.06, 'CMBX10'])).toBe('para')
    expect(await alone(['Sparse student groups', 300, 620, 6, 'CMBX10'])).toBe('para')
    // (the same words in the body's face and size were never a heading: the original's)
    expect(await alone(['Decoder', 300, 620, 10, 'CMR10'])).toBeUndefined()
  })

  it('leaves a heading by its size, by its word or by its number what it was, whatever its weight and however small', async () => {
    // (by its size, a tenth over the body: no weight asked)
    expect(await alone(['Approach', 72, 620, 11.2, 'CMR10'])).toBe('heading')
    for (const face of ['CMR10', 'CMBX10']) {
      expect(await alone(['Introduction', 72, 620, 6, face]), face).toBe('heading')
      expect(await alone(['Related Work', 72, 620, 6, face]), face).toBe('heading')
      expect(await alone(['2.1 Setup', 72, 620, 6, face]), face).toBe('heading')
      expect(await alone(['IV. Results', 72, 620, 6, face]), face).toBe('heading')
    }
  })

  it('leaves a name that is a heading by its word a name at any size; a name known by its weight alone follows the weight’s rule', async () => {
    for (const face of ['CMR10', 'CMBX10']) {
      expect(await alone(['Abstract', 72, 620, 6, face]), face).toBe('name:abstract')
      expect(await alone(['References', 72, 620, 6, face]), face).toBe('name:ref')
      expect(await alone(['Appendix', 72, 620, 6, face]), face).toBe('name:appendix')
    }
    // ("Contents" is no heading by its word: in bold at the body's size it is the part's name, smaller it is a figure's word)
    expect(await alone(['Contents', 72, 620, 9.92, 'CMBX10'])).toBe('name:contents')
    expect(await alone(['Contents', 300, 620, 6, 'CMBX10'])).toBe('para')
  })
})

// Which lines are one paragraph's (read.ts blocksOf). Each line is stated by its two ends and its baseline, as the page has it.
describe('a paragraph', () => {
  type Line = [s: string, x0: number, x1: number, base: number, face?: string, size?: number]
  /** the first words of every line of each block that is drawn, on a later page */
  const parts = async (...lines: Line[]) => {
    const items = lines.map(([s, x0, x1, base, face = 'CMR10', size = 10]): Item => [s, x0, base, size, face, x1 - x0])
    const { blocks } = await read(items, 2)
    return blocks.map((b) => b.lines.map((l) => l.runs.map((r) => r.s).join('')))
  }
  const [A, B, C, D] = [
    'Previous studies have looked at how',
    'natural language is used to ask a',
    'system for what it holds, and these',
    'found it of use to most of them.',
  ] as const

  it('has no line of a display, nor its number, nor a piece of one: what stands off its left edge with no word of prose; the text on either side is one paragraph where its sentence goes on past it', async () => {
    for (const [piece, x0, x1, face] of [
      ['Zt', 200, 214, 'CMEX10'],
      ['P', 200, 210, 'CMEX10'],
      ['\uf8f1\uf8f2', 200, 210, 'CMEX10'],
      ['µ = d + 1.', 160, 220, 'CMMI10'],
    ] as const)
      expect(await parts([A, 72, 300, 600], [piece, x0, x1, 587, face], [B, 72, 300, 574]), piece).toEqual([
        [A, piece.replace('µ', 'μ'), B],
      ])
    expect(
      await parts(
        [A, 72, 300, 600],
        ['x = 0', 90, 120, 588, 'CMMI10'],
        ['(A38)', 270, 300, 587],
        [B, 72, 300, 574],
        [C, 72, 300, 562],
      ),
    ).toEqual([[A, 'x = 0(A38)', B, C]])
  })

  it('has a line that is all formula, or a year, where that stands on its left edge', async () => {
    const formula: Line = ['ξ = 0.', 72, 100, 576, 'CMMI10']
    expect(await parts([A, 72, 300, 600], [B, 72, 300, 588], formula)).toEqual([[A, B, 'ξ = 0.']])
    const year: Line = ['102 (2007).', 90, 140, 588]
    expect(await parts([A, 72, 300, 600], year)).toEqual([[A, '102 (2007).']])
  })

  it('ends where the next is set in from its left edge, its last line full or not; and where the next stands on the same edge, by the room its last line has for a word', async () => {
    expect(
      await parts([A, 82, 300, 600], [B, 72, 300, 588], [C, 72, 300, 576], [A, 82, 300, 564], [B, 72, 300, 552]),
    ).toEqual([
      [A, B, C],
      [A, B],
    ])
    expect(await parts([A, 72, 300, 600], [B, 72, 300, 588], [D, 72, 240, 576], [A, 72, 300, 564])).toEqual([
      [A, B, D],
      [A],
    ])
    // (a line somewhat short of the edge, that has no room for "Previous": the text is not justified)
    expect(await parts([A, 72, 300, 600], [B, 72, 270, 588], [A, 72, 300, 576])).toEqual([[A, B, A]])
  })

  it('keeps a line whole that is drawn out to both its edges, a blank in it as wide as a column’s: by the whole line under it, and by one so joined', async () => {
    const drawn = (top: number): Item[] => [
      ['acid as said.', 72, top, 10],
      ['Then it goes on at length, a word at a time', 157, top, 10],
    ]
    const head: Item = ['A running head of the paper', 72, 760, 10]
    const whole: Item = [PROSE.slice(0, 60), 72, 576, 10]
    const { blocks } = await read([head, ...drawn(600), ...drawn(588), whole], 2)
    expect(blocks.map((b) => b.lines.length)).toEqual([1, 3])
    // (no whole line has its two edges: cut at its blank)
    const apart = await read([head, ...drawn(600), ...drawn(588), [PROSE.slice(0, 50), 72, 576, 10]], 2)
    expect(apart.blocks.length).toBeGreaterThan(2)
  })

  it('is each item of a list, and each entry of a bibliography, whose lines hang from its first', async () => {
    const item = (base: number, end: number): Line[] => [
      [`• ${A}`, 82, 300, base],
      [B, 92, end, base - 12],
    ]
    const text: Line[] = [
      [A, 82, 300, 600],
      [B, 72, 300, 588],
      [D, 72, 200, 576],
    ]
    const one = [`• ${A}`, B]
    expect(await parts(...text, ...item(564, 240), ...item(540, 300), [C, 72, 300, 516])).toEqual([
      [A, B, D],
      one,
      one,
      [C],
    ])
    // (one line that leads the list, as long as the column: the item's own second line tells)
    expect(await parts([A, 82, 300, 600], ...item(588, 240), ...item(564, 200))).toEqual([[A], one, one])
    const three: Line[] = [...item(588, 300), [C, 92, 300, 564]]
    expect(await parts([A, 82, 300, 600], ...three)).toEqual([[A], [...one, C]])
    // (a line alone and a short one under it, and one set in after: a paragraph's end)
    expect(await parts([A, 72, 300, 600], [D, 72, 200, 588], [C, 82, 250, 576])).toEqual([[A, D], [C]])
    // (the end of a paragraph as long, and the next set in: no item)
    expect(
      await parts([A, 72, 300, 600], [B, 72, 298, 588], [A, 82, 300, 576], [B, 72, 300, 564], [C, 72, 300, 552]),
    ).toEqual([
      [A, B],
      [A, B, C],
    ])
  })

  it('is told by the page’s own pitch, a manuscript’s twice the size of its letters: one paragraph and no line a paragraph, or a heading, by itself', async () => {
    const page = (pitch: number, size = 12) =>
      [
        [A, 90, 300],
        [B, 72, 300],
        [C, 72, 300],
        [B, 72, 300],
        [D, 72, 240],
        [A, 90, 300],
        [B, 72, 300],
        [D, 72, 200],
      ].map(([s, x0, x1], i): Line => [s as string, x0 as number, x1 as number, 700 - pitch * i, 'CMR10', size])
    const two = [
      [A, B, C, B, D],
      [A, B, D],
    ]
    for (const pitch of [13, 18, 24, 29]) expect(await parts(...page(pitch)), String(pitch)).toEqual(two)
    const items = page(24).map(([s, x0, x1, base, face, size]): Item => [s, x0, base, size ?? 10, face, x1 - x0])
    const { blocks, members } = await read(items, 2)
    const kind = (i: number) => (blocks[i] as { unit: { kind: string } }).unit.kind
    expect(members.map(({ align, lead }, i) => ({ kind: kind(i), align, lead }))).toEqual([
      { kind: 'para', align: 'j', lead: 24 },
      { kind: 'para', align: 'j', lead: 24 },
    ])
    // (on a page set close, what stands as far apart is two)
    expect(await parts(...page(12).slice(0, 5), [C, 72, 300, 628, 'CMR10', 12])).toEqual([two[0], [C]])
  })

  it('is one column’s: a line set beside it, a little lower, is none of it', async () => {
    expect(await parts([B, 320, 430, 600], [A, 72, 180, 588])).toEqual([[B], [A]])
  })

  it('goes on in bold where the line before is full: a half sentence is no heading', async () => {
    const bold: Line = ['requires a more useful proxy.', 72, 200, 576, 'CMBX10']
    expect(await parts([A, 72, 300, 600], [B, 72, 300, 588], bold)).toEqual([[A, B, bold[0]]])
  })

  it('goes on round a figure, beside a dropped capital and over the lines of a centred title', async () => {
    expect(
      await parts([A, 72, 200, 600], [B, 72, 200, 588], [C, 72, 200, 576], [B, 72, 300, 564], [D, 72, 200, 552]),
    ).toEqual([[A, B, C, B, D]])
    expect(await parts([A, 72, 300, 600], [B, 76, 296, 588], [C, 110, 262, 576])).toEqual([[A, B, C]])
    const items: Item[] = [
      ['I', 72, 588, 29],
      ...[A, B, C].map((s, i): Item => [s, i < 2 ? 87 : 72, 600 - 12 * i, 10, 'CMR10', i < 2 ? 213 : 228]),
    ]
    const { blocks } = await read(items, 2)
    expect(blocks.map((b) => b.lines.length)).toEqual([3])
  })
})

// What a block's unit is (read.ts blocksOfPage): its words in the page's order, each formula an element where it stands,
// with the ink the glance cuts from the page for it. The unit's id is of its kind and content, which is what the host is
// asked for and what an answer is kept by.
describe('a block’s unit', () => {
  /** the unit of the paragraph that begins with `first` (its items), on a later page */
  async function unitOf(first: Item[], rest = para(PROSE, 588).slice(0, 2)) {
    const { blocks } = await read([...para(PROSE, 700), ...first, ...rest], 2)
    const b = blocks.find((x) => x.lines[0]?.base === first[0]?.[2])
    return b && 'unit' in b ? b : undefined
  }
  const text = (s: string) => ({ t: 'text', s })
  const close = (...box: number[]) => box.map((v) => expect.closeTo(v))

  it('holds a formula as an element where it stands in the words, its source the formula’s own characters, and its box its letters’ places, a hair higher than their ink, the line’s baseline with it', async () => {
    const b = await unitOf([
      ['We take the value ', 72, 600, 10],
      ['x', 162, 600, 10, 'CMMI10'],
      [' as given, and write no more of it here.', 167, 600, 10, 'CMR10', 295],
    ])
    expect(b?.unit.kind).toBe('para')
    expect(b?.unit.content).toEqual([
      text('We take the value '),
      { t: 'el', id: '1', kind: 'math', src: 'x' },
      text(` as given, and write no more of it here. ${PROSE} ${PROSE}`),
    ])
    expect(b?.els).toEqual([['1', { kind: 'other', ink: [close(2, 162, 599.6, 167, 604.8, 600)], copy: 'x' }]])
  })

  it('gives a copy a formula’s characters alone: a large sign that TeX sets at a blank’s code is asked with it and is no text', async () => {
    const b = await unitOf([
      ['We take the value ', 72, 600, 10],
      ['\r', 162, 600, 10, 'CMMI10'],
      ['x', 167, 600, 10, 'CMMI10'],
      [' as given, and write no more of it here.', 172, 600, 10, 'CMR10', 295],
    ])
    expect(b?.unit.content[1]).toMatchObject({ t: 'el', src: '\ue000x' })
    expect(b?.els[0]?.[1].copy).toBe('x')
  })

  it('holds two formulas with a mark of punctuation between them as one element, and a script set smaller than its line as a formula of its own', async () => {
    const joined = await unitOf([
      ['We take the values ', 72, 600, 10],
      ['x', 167, 600, 10, 'CMMI10'],
      [', ', 172, 600, 10],
      ['y', 182, 600, 10, 'CMMI10'],
      [' as they are given to us here.', 187, 600, 10],
    ])
    expect(joined?.unit.content.filter((c) => c.t === 'el')).toEqual([{ t: 'el', id: '1', kind: 'math', src: 'x, y' }])
    expect(joined?.els[0]?.[1].ink).toEqual([close(2, 167, 597.6, 187, 604.8, 600)])
    // (a figure set at seven tenths of the line's size, in the text's own face: a script, cut from the page as it is)
    const script = await unitOf([
      ['The second of the two values, written ', 72, 600, 10],
      ['2', 262, 597, 7],
      [' under it, is the smaller.', 266, 600, 10],
    ])
    expect(script?.unit.content.filter((c) => c.t === 'el')).toEqual([{ t: 'el', id: '1', kind: 'math', src: '2' }])
  })

  // A formula's digits, brackets, signs and upright names are often set in the text's own face: left among the words they
  // would be translated with them. A formula takes what beside it is its own, and what it is open to, a word too: no block is
  // left the original's for one. Each case is the smallest line that shows it.
  describe('with a formula set in two faces', () => {
    const [MATH, ROMAN] = ['CMMI10', 'CMR10']
    /** the block of a line of these pieces, each set where the one before it ends: a string in the text's face, or a piece
     *  with its face, its size and how far it stands over the line, or how far it is moved back over the piece before it */
    type Piece = string | [s: string, face: string, size?: number, up?: number, back?: number]
    const lineOf = (...pieces: Piece[]) => {
      let x = 72
      return pieces.map((p): Item => {
        const [s, face, size = 10, up = 0, back = 0] = typeof p === 'string' ? ([p, ROMAN] as const) : p
        const item: Item = [s, x - back, 600 + up, size, face]
        x += s.length * size * 0.5 - back
        return item
      })
    }
    const blockOf = (...pieces: Piece[]) => unitOf(lineOf(...pieces))
    const formulas = (b: Awaited<ReturnType<typeof blockOf>>) =>
      b?.unit.content.flatMap((c) => (c.t === 'el' && 'src' in c ? [c.src] : []))

    it('holds the other part of a sign, whichever side it stands and whatever its face', async () => {
      expect(formulas(await blockOf('We take the case ', ['x =', MATH], ' 3 of what was given.'))).toEqual(['x = 3'])
      expect(formulas(await blockOf('We take the case 0 ', ['≤ y', MATH], ' and no more of it.'))).toEqual(['0 ≤ y'])
      expect(formulas(await blockOf('We take a tile of 3 ', ['×', MATH], ' 3 and no more of it.'))).toEqual(['3 × 3'])
      expect(formulas(await blockOf('We take the case ', ['x', MATH], ' = 3 of what was given.'))).toEqual(['x = 3'])
    })

    it('is one where the page breaks it at a line’s end, its ink a box a line; it goes on to what the next line begins with, but no word, and never into the next paragraph', async () => {
      /** a line under the first, its formula first or none, as wide as the paragraph */
      const next = (base: number, src: string, text: string): Item[] => [
        ...(src ? [[src, 72, base, 10, MATH] as Item] : []),
        [text, 72 + src.length * 5, base, 10, ROMAN, 390 - src.length * 5],
      ]
      const first: Item[] = [
        ['We take here, as it is given to us, the value of the first of them ', 72, 600, 10, ROMAN, 375],
        ['x =', 447, 600, 10, MATH],
      ]
      const rest = (top: number) => para(PROSE, top).slice(0, 2)
      const broken = await unitOf(
        [...first, ...next(588, 'y+z', ' and write no more of it, since it is not ours.')],
        rest(576),
      )
      expect(formulas(broken)).toEqual(['x = y+z'])
      expect(broken?.els.map(([, e]) => e.ink.map((i) => i[5]))).toEqual([[600, 588]])
      const word = await unitOf([...first, ...next(588, '', 'one half of what was given to us here, and')], rest(576))
      expect(formulas(word)).toEqual(['x ='])
      // (a paragraph that ends with a sign, the next set in from its edge and begun with a formula)
      const [y, more] = next(588, 'y+z', ' and write no more of it, since it is not ours.') as [Item, Item]
      y[1] += 15
      more[1] += 15
      const set = await unitOf(
        [...next(612, '', 'We take the first of them as it is given to us, and'), ...first, y, more],
        rest(576),
      )
      expect(formulas(set)).toEqual(['x ='])
    })

    it('holds the number after its comma, a blank between them or not, and the number after a sign a symbol font says by no character; a word after the comma is the sentence’s', async () => {
      const interval = blockOf('It is bounded to [', ['−', MATH], '1', [',', MATH], ' 1] as it is given to us.')
      expect(formulas(await interval)).toEqual(['−1, 1'])
      expect(formulas(await blockOf('We take ', ['n = 2,', MATH], ' 3 as they are given to us.'))).toEqual(['n = 2, 3'])
      expect(formulas(await blockOf('We take ', ['x,', MATH], ' a value that is given to us.'))).toEqual(['x,'])
      const less = blockOf('The elements with 0 < ', ['\uf061', MATH], ' ', ['\uf03c', MATH], ' 0.5 are given to us.')
      expect(formulas(await less)).toEqual(['0 < \uf061 \uf03c 0.5'])
    })

    it('is a formula’s own part alone where a blank stands before the next, and a sign alone is whole', async () => {
      expect(formulas(await blockOf('We take the value ', ['x', MATH], ' 3 times as it is given.'))).toEqual(['x'])
      expect(formulas(await blockOf('We take the mark ', ['+', MATH], ' as it is given to us.'))).toEqual(['+'])
    })

    it('leaves the word its last sign stands before to the sentence, and the one before its first', async () => {
      expect(formulas(await blockOf('We take the value ', ['x =', MATH], ' one half of what was given.'))).toEqual([
        'x =',
      ])
      expect(formulas(await blockOf('We take the value of it ', ['= y', MATH], ' and write no more of it.'))).toEqual([
        '= y',
      ])
      // (a sign that opens a formula, a factor's before a word, and a script's: open to nothing)
      expect(formulas(await blockOf('We take ', ['y', MATH], ['+', MATH, 7, 4], ' as it is given to us.'))).toEqual([
        'y+',
      ])
      expect(formulas(await blockOf('We take the value ', ['−x', MATH], ' and write no more of it.'))).toEqual(['−x'])
      expect(formulas(await blockOf('It is ', ['10×', MATH], ' faster than what was given.'))).toEqual(['10×'])
    })

    it('holds its bracket’s pair, and the words between; a pair about it is the text’s', async () => {
      expect(formulas(await blockOf('We take the function ', ['f', MATH], '(2) and no more of it.'))).toEqual(['f(2)'])
      expect(formulas(await blockOf('We take ', ['f', MATH], '(the one above) and write no more.'))).toEqual([
        'f(the one above)',
      ])
      expect(formulas(await blockOf('We take ', ['x ∈ {', MATH], 'one, two', ['}', MATH], ' as given to us.'))).toEqual(
        ['x ∈ {one, two}'],
      )
      // (one whose pair the block has not is the text's as it is; words in brackets are words, for the mark raised at them)
      expect(formulas(await blockOf('We take i) the value ', ['x', MATH], ' as it is given.'))).toEqual(['x'])
      expect(formulas(await blockOf('A model (the first of ours)', ['4', MATH, 7, 4], ' is what was given.'))).toEqual([
        '4',
      ])
      expect(formulas(await blockOf('A sheet of Fc(MeOH)', ['2', MATH, 7, -2], ' is what was given.'))).toEqual([
        '(MeOH)2',
      ])
      expect(formulas(await blockOf('We take the case (', ['i', MATH], ') and write no more of it here.'))).toEqual([
        'i',
      ])
      // (half a formula, its bracket shut in the block beside it, is no formula of this one: the block stays the original's; a
      // bracket with no other of its pair is none, a fraction's stroke that an old face has at the brace's code)
      const stroke = lineOf('We take the case ', ['q', MATH], ' = 13', ['{', MATH], '4 as it is given.')
      const lower = (s: string): Item[] =>
        para(PROSE, 540).map((i, k) => (k ? i : ([s + PROSE.slice(s.length), ...i.slice(1)] as Item)))
      const drawn = async (items: Item[]) =>
        (await read(items, 2)).blocks.some((b) => formulas(b as Awaited<ReturnType<typeof blockOf>>)?.length)
      expect(await drawn([...stroke, ...lower('One more of ')])).toBe(true)
      const half = lineOf('We take the value ', ['x = (', MATH], 'the first of all that is')
      expect(await drawn([...half, ...lower('given to us) ')])).toBe(false)
      // (a bracket's pair before another formula: one formula, the other within it)
      const pair = blockOf('We take (', ['R', MATH], '–', ['I', MATH], '), 5', ['±', MATH], '2 as it is given to us.')
      expect(formulas(await pair)).toEqual(['(R–I), 5±2'])
      expect(formulas(await blockOf('We take the case (as ', ['x', MATH], ') and write no more of it.'))).toEqual(['x'])
    })

    it('holds an upright name beside it, and no word: a function’s before it, a letter that touches it', async () => {
      expect(formulas(await blockOf('We take the value log ', ['x', MATH], ' as it is given.'))).toEqual(['log x'])
      expect(formulas(await blockOf('We take the value d', ['x', MATH], ' as it is given.'))).toEqual(['dx'])
      expect(formulas(await blockOf('We take the value of a ', ['x', MATH], ' as it is given.'))).toEqual(['x'])
      // (words that are also names are words: "the sign x", "the rank k")
      for (const word of ['sign', 'rank'])
        expect(formulas(await blockOf(`We take the ${word} `, ['x', MATH], ' as it is given.')), word).toEqual(['x'])
    })

    it('holds the letter its script is of, set in the text’s own face, a little off it too: A₃ₙ, a_i, S₈', async () => {
      for (const letter of ['A', 'a', 'I', 'S'])
        expect(formulas(await blockOf(`We take ${letter}`, ['8', MATH, 7, -2], ' as it is given.')), letter).toEqual([
          `${letter}8`,
        ])
      expect(formulas(await blockOf('We take S', ['8', MATH, 7, -2, -2], ' as it is given to us.'))).toEqual(['S 8'])
      // (a mark raised before a word that is one letter, a footnote's; and that word before a sign)
      expect(formulas(await blockOf('We take ', ['1', MATH, 7, 4], 'A detailed account of what it is.'))).toEqual(['1'])
      expect(formulas(await blockOf('It is a ', ['∼', MATH], '60 of what was given.'))).toEqual(['∼60'])
    })

    it('holds the word its script is under, a compound’s or a name’s; a mark raised at a word is no part of it', async () => {
      const sub = (n: string): Piece => [n, MATH, 7, -2]
      expect(formulas(await blockOf('A sheet of MoS', sub('2'), ' is what was given.'))).toEqual(['MoS2'])
      expect(formulas(await blockOf('A cell of Na', sub('2'), 'CO', sub('3'), ' is what was given.'))).toEqual([
        'Na2CO3',
      ])
      for (const mark of ['1', '15']) {
        const b = await blockOf('This is of our models', [mark, MATH, 7, 4], ' as they were given.')
        expect(formulas(b)).toEqual([mark])
      }
    })

    it('has no script for its line’s size, though the scripts be all of it that is in the text’s own face: L_BCE + λL_CR is a display, and none of it is asked', async () => {
      const wordsOf = async (...pieces: Piece[]) => {
        const { blocks } = await read([...para(PROSE, 700), ...lineOf(...pieces), ...para(PROSE, 560)], 2)
        const said = blocks.flatMap((b) => ('unit' in b ? b.unit.content : []))
        return said.flatMap((c) => (c.t === 'text' ? [c.s] : [])).filter((s) => !PROSE.startsWith(s.trim().slice(0, 9)))
      }
      const [L, sub] = [['L', MATH, 9] as Piece, (s: string): Piece => [s, ROMAN, 6, -1]]
      const loss = [L, sub('semi'), ' = ', L, sub('BCE(20k)'), ' + ', L, sub('CR(20k)'), ' + ', L, sub('CR(2M)')]
      expect(await wordsOf(...loss)).toEqual([])
      expect(await wordsOf('We take the loss ', L, sub('semi'), ' as given.')).toEqual([
        'We take the loss ',
        ' as given.',
      ])
      // (small capitals are on the baseline of their large one, a line beside a dropped capital far smaller: words both)
      expect(await wordsOf('A', ['BSTRACT OF THE WORK', ROMAN, 7])).toEqual(['ABSTRACT OF THE WORK'])
      expect(await wordsOf(['R', ROMAN, 30], ['ELATION extraction', ROMAN, 10, 13])).toEqual(['RELATION extraction'])
    })

    it('is one with the formula it begins in: none of its letters is left among the words', async () => {
      const [P, sigma] = [['P', MATH, 7, -2] as Piece, ['σ ⊗ F', MATH] as Piece]
      const open: Piece = ['(', ROMAN, 10, 0, -1.5]
      const line = blockOf(
        'Hence we have sign',
        P,
        open,
        sigma,
        P,
        ') = sign',
        P,
        open,
        ['q', MATH],
        P,
        ') = 0 as given.',
      )
      expect(formulas(await line)).toEqual(['signP (σ ⊗ FP) = signP (qP) = 0'])
    })

    it('goes on past a sign to all that is no word: digits, a letter, a bracket; the sign before a word is the sentence’s', async () => {
      expect(formulas(await blockOf('We take ', ['x', MATH], ' = 1/2/3 of what was given.'))).toEqual(['x = 1/2/3'])
      expect(formulas(await blockOf('A map ', ['f', MATH], ' : ', ['X → Y', MATH], ' is given to us.'))).toEqual([
        'f : X → Y',
      ])
      const b = await blockOf('We take ', ['x', MATH], ' = const as it is given to us here.')
      expect(b?.unit.content.slice(0, 3).map((c) => ('s' in c ? c.s.slice(0, 9) : c.t))).toEqual([
        'We take ',
        'el',
        ' = const ',
      ])
      // (a sign that is a formula's own, off the word before it; one that says no part follows)
      expect(formulas(await blockOf('A gap of +', ['x', MATH], ' is what was given to us.'))).toEqual(['+x'])
      expect(formulas(await blockOf('An angle of ', ['30◦', MATH], ' is what was given.'))).toEqual(['30◦'])
      expect(formulas(await blockOf('It goes to ', ['∆', MATH], ' [18] as it was given.'))).toEqual(['∆'])
    })

    it('holds a sign or a letter of mathematics set in the text’s own face; a keyboard’s sign alone is the text’s', async () => {
      expect(formulas(await blockOf('We take the angle θ as it is given to us.'))).toEqual(['θ'])
      expect(formulas(await blockOf('We take the value 2 ∈ N as it is given to us.'))).toEqual(['2 ∈ N'])
      expect(formulas(await blockOf('We take the value 2 ∈ the set as it is given to us.'))).toEqual(['2 ∈'])
      expect(formulas(await blockOf('We take the option --size=large as it is given to us.'))).toEqual([])
    })

    it('holds what is set back over the run before it: a hat’s letter, a fraction’s lower level; an accent and its letter are the name’s', async () => {
      expect(formulas(await blockOf('We take the value ˆ', ['g', ROMAN, 10, 0, 5], ' as it is given.'))).toEqual(['ˆg'])
      expect(
        formulas(await blockOf('We take the ratio ', ['TP', ROMAN, 7, 4], ['all', ROMAN, 7, -4, 7], ' of it.')),
      ).toEqual(['TPall'])
      // (a bar is set over the letter after it)
      const bar = blockOf('We recall that ', ['¯', MATH, 10, 0, 1], ['y', MATH, 10, 0, 5], ' is as it is given.')
      expect(formulas(await bar)).toEqual(['¯y'])
      expect(formulas(await blockOf('We take the paper of Mu˜', ['noz', ROMAN, 10, 0, 5], ' as it is.'))).toEqual([])
      expect(formulas(await blockOf('We take the paper of Poincar´', ['e', ROMAN, 10, 0, 5], ' as it is.'))).toEqual([])
    })

    it('is none for a formula on a line of its own, whatever word it has in it: under 12 letters of words', async () => {
      const own = (word: string) =>
        unitOf(
          [
            [word, 72, 600, 10],
            ['xy', 72 + 5 * word.length, 600, 10, MATH],
          ],
          // (no line at the page's head or foot, where a word alone is a running title's)
          [...para(PROSE, 700), ...para(PROSE, 500)],
        )
      expect(await own('Precision of ')).toBeUndefined()
      expect(await own('Precisions of ')).toBeDefined()
    })

    it('stays the original’s where another line stands in one of its own, a fraction’s level; not beside a line on its baseline, a figure’s axis', async () => {
      const words: Item = ['We take the ratio of the two values as it is given', 72, 300, 10]
      const beside = async (item: Item) => {
        const { blocks } = await read([item, ...para(PROSE, 700), words], 2)
        return blocks.some((b) => b.lines[0]?.base === 300)
      }
      expect(await beside(['dt', 320, 296, 10])).toBe(false)
      expect(await beside(['25 50', 320, 300, 10])).toBe(true)
      expect(await beside(['E[T]', 200, 300, 10])).toBe(false)
    })

    it('is not begun by a display’s number: the paragraph under it is read without it', async () => {
      const { blocks } = await read([...para(PROSE, 700), ['(6)', 72, 600, 10], ...para(PROSE, 588)], 2)
      expect(blocks.map((b) => b.lines[0]?.base)).toEqual([700, 588])
    })

    // The box of a formula's picture, by the ink of its glyphs: all of its own in it, none of another's, or the block stays
    // the original's
    const inkOf = async (...pieces: Piece[]) => (await blockOf(...pieces))?.els[0]?.[1].ink[0]
    /** the box of the x of a line whose neighbour line, `up` over it, says `word` right over the x (or under it) */
    const near = async (up: number, word: string, formula: Item[] = [['x', 102, 600, 10, MATH]], at = 100) => {
      const other: Item[] = [
        ['We take the', 40, 600 + up, 10],
        [word, at, 600 + up, 10],
        ['as it is given to us here', 120, 600 + up, 10],
      ]
      const own: Item[] = [['We may write', 40, 600, 10], ...formula, ['for it, and no more of it here.', 120, 600, 10]]
      const { blocks } = await read([...para(PROSE, 720), ...(up > 0 ? [...other, ...own] : [...own, ...other])], 2)
      const b = blocks.find((x) => x.lines.some((l) => l.base === 600))
      return b?.els[0]?.[1].ink[0]?.slice(2, 5)
    }

    it('cuts a script over the line whole, a mark over it with it', async () => {
      const top = async (size: number, up: number) =>
        (await inkOf('We take the value ', ['x', MATH], ['n', MATH, size, up], ' as it is given to us here.'))?.[4]
      expect(await top(7, 6)).toBeCloseTo(600 + 6 + 0.46 * 7 + 0.2)
      expect(await top(7, 1)).toBeCloseTo(600 + 0.46 * 10 + 0.2)
    })

    it('is a hair higher than its ink, and no more than half way to the ink of a line close above or below it', async () => {
      const [foot, top] = [600 - 0.2, 600 + 4.6]
      expect((await near(12, 'noun'))?.[2]).toBeCloseTo(top + 0.2)
      expect((await near(8, 'noun'))?.[2]).toBeCloseTo(top + 0.2)
      expect((await near(7.1, 'page'))?.[2]).toBeCloseTo((top + 607.1 - 2.2) / 2)
      expect((await near(-7.5, 'noun'))?.[0]).toBeCloseTo(foot - 0.2)
      expect((await near(-7.3, 'hill'))?.[0]).toBeCloseTo((foot + 592.7 + 6.9) / 2)
      expect((await near(-7.9, '[18]'))?.[0]).toBeCloseTo((foot + 592.1 + 7.5) / 2)
    })

    it('stays the original’s where the ink of another line stands in it', async () => {
      const raised: Item[] = [
        ['x', 102, 600, 10, MATH],
        ['2', 107, 604, 7],
      ]
      expect(await near(12, 'noun', raised)).toBeDefined()
      expect(await near(10.5, 'pyjg', raised)).toBeUndefined()
      // (beside it is not in it: the box ends where the formula's last letter does)
      expect(await near(10.5, 'p', raised, 110)).toBeUndefined()
      expect((await near(10.5, 'p', raised, 111))?.[1]).toBeCloseTo(110.5)
      const lowered: Item[] = [
        ['x', 102, 600, 10, MATH],
        ['y', 107, 597, 7, MATH],
      ]
      expect(await near(-12, 'hill', lowered)).toBeDefined()
      expect(await near(-10, 'hill', lowered)).toBeUndefined()
    })

    it('holds a sign that hangs from over the line to its foot', async () => {
      const ink = await inkOf('We take the sum ', ['P', 'CMEX10', 10, 7.5], ['x', MATH], ' as it is given to us here.')
      expect(ink?.[2]).toBeCloseTo(607.5 - 9.6 - 0.2)
      expect(ink?.[4]).toBeCloseTo(607.5 + 0.4 + 0.2)
    })

    it('holds an index as thin as a minus, whose ink hangs clear of its letter’s, with all that comes after it (2608.01465, page 9: U′₋(x))', async () => {
      // (the ink of ¯, from 0.6 to 0.65 of its size: here its top 0.05 of the line’s size under the letter’s foot)
      const pieces: Piece[] = [
        'Since U',
        ['1', MATH, 8, 4],
        ['¯', MATH, 8, -5.9, 4],
        ['(x)', MATH],
        ' is what was given.',
      ]
      const b = await blockOf(...pieces)
      expect(formulas(b)).toEqual(['U1¯(x)'])
    })

    it('leaves a number of a figure’s axis where it stands, a line of its own, though the figure’s caption is hardly over it (2608.00856, page 35)', async () => {
      const { blocks } = await read(
        [['0.8', 72, 595.9, 5.5], ['Couette–Poiseuille, as it is given here', 86, 600, 10], ...para(PROSE, 560)],
        2,
      )
      expect(blocks.map((b) => b.lines[0]?.runs.map((r) => r.s).join(''))).toEqual([
        'Couette–Poiseuille, as it is given here',
        PROSE,
      ])
      // (nor is it in anything asked where the figures' text stays the original's: it is of none but them, or of no block)
      const asked = blocks.filter((b) => b.of.every((kind) => kindShown(kind, { figures: false, tables: false })))
      expect(JSON.stringify(asked.map((b) => ('unit' in b ? b.unit.content : [])))).not.toContain('0.8')
    })

    it('asks no function’s name out of its formula, whose other letters are as close under it (2312.04053, page 16: cos)', async () => {
      const { blocks } = await read([['yn', 72, 605.75, 6.35], ['cos', 82, 600, 11], ...para(PROSE, 560)], 2)
      expect(blocks.map((b) => ('unit' in b ? b.unit.content : []))).not.toContainEqual([{ t: 'text', s: 'cos' }])
    })

    it('stays the original’s where a sign of it was read into another line: an arrow over its letter, what a limit goes to; not where the sign stands at a word', async () => {
      const line = ['We take the force ', ['F', MATH], ' as it is given to us here.'] as Piece[]
      const with_ = async (...signs: Item[]) => {
        const { blocks } = await read([...signs, ...para(PROSE, 720), ...lineOf(...line), ...para(PROSE, 500)], 2)
        return blocks.some((b) => b.lines.some((l) => l.base === 600))
      }
      const f = 72 + 18 * 5
      expect(await with_()).toBe(true)
      expect(await with_(['→', f, 607, 5, MATH])).toBe(false)
      expect(await with_(['→', f - 60, 607, 5, MATH])).toBe(true)
      // (the next line’s, a line’s height off, is that line’s own)
      expect(await with_(['→', f, 612, 5, MATH])).toBe(true)
      const limit = async (up: number) =>
        read([...para(PROSE, 720), ['We take here the lim', 72, 600, 10], ['n→∞', 158, 600 + up, 7, MATH]], 2)
      expect((await limit(-6)).blocks.map((b) => b.lines[0]?.base)).toEqual([720])
      expect((await limit(-20)).blocks.map((b) => b.lines[0]?.base)).toEqual([720, 600])
    })

    it('holds a level of a fraction over the line; and stays the original’s where a large sign of another line hangs into it', async () => {
      const level = await inkOf('We take the half ', ['1', MATH, 10, 6], ['x', MATH], ' as it is given to us here.')
      expect(level?.[2]).toBeCloseTo(600 - 0.2 - 0.2)
      expect(level?.[4]).toBeCloseTo(606 + 6.9 + 0.2)
      // (a sum of no line of its own, its top seven tenths of the size over the line, its foot under it)
      const { blocks } = await read(
        [
          ...para(PROSE, 720),
          ['n', 104, 620, 7, 'CMMI7'],
          ['P', 100, 607, 10, 'CMEX10'],
          ['We may write', 40, 600, 10],
          ['i', 101, 598.5, 7, 'CMMI7'],
          ['for it, and no more of it here.', 108, 600, 10],
        ],
        2,
      )
      expect(blocks.map((b) => b.lines[0]?.base)).toEqual([720])
    })

    it('holds the lines the page draws over it and under it, one over another too, and none that is as near to other words', async () => {
      const items: Item[] = [
        ...para(PROSE, 720),
        ['We may write', 40, 600, 10],
        ['x', 102, 600, 10, MATH],
        ['for it, and no more of it here.', 120, 600, 10],
      ]
      const box = async (...bars: Box[]) =>
        (await read(items, 2, bars)).blocks.find((b) => b.lines.some((l) => l.base === 600))?.els[0]?.[1].ink[0]
      const [foot, top] = [600 - 0.2 - 0.2, 600 + 4.6 + 0.2]
      expect(await box()).toEqual(close(2, 102, foot, 107, top, 600))
      expect(await box([102, 606, 107, 606.4])).toEqual(close(2, 102, foot, 107, 606.4 + 0.2, 600))
      // (the second of two bars is near the first, whichever is drawn before)
      const [one, two]: [Box, Box] = [
        [102, 606, 107, 606.4],
        [102, 608, 107, 608.4],
      ]
      expect((await box(two, one))?.[4]).toBeCloseTo(608.4 + 0.2)
      expect((await box(two))?.[4]).toBeCloseTo(top)
      expect((await box([102, 597, 107, 597.4]))?.[2]).toBeCloseTo(597 - 0.2)
      // (a rule under the words too, a path that is no level line)
      expect((await box([40, 606, 200, 606.4]))?.[4]).toBeCloseTo(top)
      expect((await box([102, 605, 107, 609]))?.[4]).toBeCloseTo(top)
      // (what the page is painted again without: its words, and the lines that are the formula's; a table's rule is the page's)
      const [bar, rule]: [Box, Box] = [
        [102, 606, 107, 606.4],
        [40, 560, 300, 560.4],
      ]
      const drawn = page(items, 2, [bar, rule])
      const { fnArray } = [...drawn._intentStates.values()][0].operatorList as { fnArray: number[] }
      const steps = (fn: number) => fnArray.flatMap((x, i) => (x === fn ? [i] : []))
      const [first] = steps(OPS.constructPath)
      expect([...blocksOfPage(drawn, OPS, ALL).gone].sort((a, b) => a - b)).toEqual([...steps(OPS.showText), first])
    })

    it('is in the way of no root of the line below, which hangs from its baseline; nor of a letter of its own line that leans on it', async () => {
      const under: Item[] = [
        ['We take the', 40, 588, 10],
        ['√', 102, 595.5, 10, 'CMEX10'],
        ['y', 110, 588, 10, MATH],
        ['as it is given to us here', 120, 588, 10],
      ]
      const own: Item[] = [
        ['We may write', 40, 600, 10],
        ['x', 102, 600, 10, MATH],
        ['for it, and no more of it here.', 120, 600, 10],
      ]
      const { blocks } = await read([...para(PROSE, 720), ...own, ...under], 2)
      expect(blocks.find((b) => b.lines.some((l) => l.base === 600))?.els).toHaveLength(2)
      expect(await blockOf('We may write f', ['x', MATH, 10, 0, 0.4], ' for it, and no more of it here.')).toBeDefined()
    })

    it('holds a letter of a symbol face that is said by no character of any language, slanted by the page or not: as far to its right as it leans', async () => {
      const angle = (slant: number) =>
        unitOf([
          ['We take the angle ', 72, 600, 10],
          ['\uf071', 162, 600, 10, 'SymbolMT', 5, [5], slant],
          ['el', 167, 598, 7],
          [' as it is given to us here.', 174, 600, 10],
        ])
      expect(formulas(await angle(0))).toEqual(['\uf071el'])
      expect(formulas(await angle(0.33))).toEqual(['\uf071el'])
      const last = (slant: number) =>
        unitOf([
          ['We take the angle ', 72, 600, 10],
          ['\uf071', 162, 600, 10, 'SymbolMT', 5, [5], slant],
          ['as it is given to us here.', 171, 600, 10],
        ])
      const right = async (slant: number) => (await last(slant))?.els[0]?.[1].ink[0]?.[3] ?? 0
      expect((await right(0.33)) - (await right(0))).toBeGreaterThan(1)
      // (in a face of the text's own too, by itself)
      expect(formulas(await blockOf('We take the angle \uf071 as it is given to us.'))).toEqual(['\uf071'])
    })

    it('is found beside a ligature, one glyph for the letters it is read as', async () => {
      const b = await unitOf([['We ﬁx θ as it is given to us here.', 72, 600, 10]], [])
      expect(b?.unit.content[0]).toEqual(text('We fix '))
      expect(b?.els[0]?.[1].ink[0]?.[1]).toBeCloseTo(72 + 6 * 5)
    })

    it('is a sign that hangs from its line too, though its code is a blank’s: TeX’s large bars and brackets', async () => {
      const [words, rest]: [Item, Item] = [
        ['We may write the sum of the', 72, 600, 10],
        ['values as they are.', 230, 600, 10],
      ]
      for (const [sign, base] of [
        ['P', 607],
        ['\r', 608],
      ] as const) {
        const b = await unitOf([words, [sign, 215, base, 10, 'CMEX10'], rest])
        const [, x0 = 0, y0 = 0, x1 = 0, y1 = 0] = b?.els[0]?.[1].ink[0] ?? []
        expect([x0 <= 215, x1 >= 220, y0 < base - 9.6, y1 > base], sign).toEqual([true, true, true, true])
      }
    })

    it('is none of a page a face of which is not there, for it may be of mathematics; nor of a page that is not drawn', async () => {
      const items: Item[] = [
        ['We take the value ', 72, 600, 10],
        ['xy', 162, 600, 10, 'Late'],
        [' as it is given to us here.', 172, 600, 10],
      ]
      const late = {
        ...page(items, 2),
        commonObjs: {
          has: (name: string) => name !== 'Late',
          get: (name: string) => {
            if (name === 'Late') throw new Error('not resolved yet')
            return { name }
          },
        },
      } as unknown as PDFPageProxy
      expect(blocksOfPage(late, OPS, ALL)).toEqual({ blocks: [], lines: [], gone: new Set(), lacks: 'face' })
      const undrawn = { ...page(items, 2), _intentStates: new Map() } as unknown as PDFPageProxy
      expect(blocksOfPage(undrawn, OPS, ALL)).toEqual({ blocks: [], lines: [], gone: new Set(), lacks: 'list' })
    })

    it('is where the page sets it, whatever widths the letters before it in their run have (224 × 224)', async () => {
      // (one run of the text's own face, its letters 1.5 to 9 wide: an estimate by the class of a letter was a digit off)
      const s = 'fill in, with images of 224 × 224 pixels'
      const letters = [...s].map((c) => (/[il,]/.test(c) ? 1.5 : /[mw]/.test(c) ? 9 : 5))
      const wide = letters.reduce((a, b) => a + b, 0)
      const b = await unitOf([[s, 72, 600, 10, ROMAN, wide, letters]])
      expect(formulas(b)).toEqual(['224 × 224'])
      const from = 72 + letters.slice(0, s.indexOf('2')).reduce((a, b) => a + b, 0)
      expect(b?.els[0]?.[1].ink[0]?.[1]).toBeCloseTo(from)
      expect(b?.els[0]?.[1].ink[0]?.[3]).toBeCloseTo(from + 9 * 5)
    })

    it('has the bar over its letter move with it; a function’s name is no word of the sentence', async () => {
      const bar = await blockOf('We take the value ', ['¯', MATH], ['y', MATH, 10, 0, 5], ' as it is given to us here.')
      expect(bar?.unit.content[1]).toMatchObject({ t: 'el', src: '¯y' })
      const named = await blockOf('We take the value sin ', ['x', MATH], ' as it is given to us here.')
      expect(named?.unit.content.flatMap((c) => (c.t === 'text' ? [c.s] : [])).join('')).not.toContain('sin')
    })

    it('takes none of the blank beside it: the typesetter sets a formula as far from the words as the final page does', async () => {
      const b = await unitOf([
        ['We take the value ', 72, 600, 10],
        ['x', 162, 600, 10, MATH],
        ['as it is given to us here.', 168, 600, 10],
      ])
      expect(b?.els[0]?.[1].ink[0]?.[3]).toBeCloseTo(167)
    })
  })

  it('begins a line at a large bracket, a sum or a root at its start, though it is set from its top', async () => {
    const b = await unitOf(
      [['We take the value of it as it is given to us here, and write', 72, 611, 10]],
      [
        // (its baseline a half of the size under the line before, eight tenths over its own line's)
        ['√', 72, 607, 10, 'CMEX10'],
        ['x', 77, 599, 10, 'CMMI10'],
        ['i', 82, 597.4, 7, 'CMMI7'],
        [' for it, and no more of it here.', 86, 599, 10],
      ],
    )
    expect(b?.lines.map((l) => [l.x0, l.base])).toEqual([
      [72, 611],
      [72, 599],
    ])
    expect(b?.unit.content.filter((c) => c.t === 'el')).toEqual([{ t: 'el', id: '1', kind: 'math', src: '√xi' }])
  })

  it('joins a word broken at a line’s end, its hyphen dropped, and sets a blank between two lines otherwise', async () => {
    const b = await unitOf(
      [['The page is read again after its trans-', 72, 600, 10]],
      [
        ['lation has come back, and its lines', 72, 588, 10, 'CMR10', 195],
        ['are set once more.', 72, 576, 10],
      ],
    )
    expect(b?.unit.content).toEqual([
      text('The page is read again after its translation has come back, and its lines are set once more.'),
    ])
  })

  it('has a blank where the page sets one, however narrow, and where two words stand a tenth of their size apart', async () => {
    const said = async (gap: number) => {
      const b = await unitOf(
        [
          ['We read it as it is', 72, 600, 10],
          ['given to us here.', 167 + gap, 600, 10],
        ],
        [],
      )
      return b?.unit.content
    }
    expect(await said(1.1)).toEqual([text('We read it as it is given to us here.')])
    expect(await said(0.9)).toEqual([text('We read it as it isgiven to us here.')])
    const words = 'We read it as it is'
    const thin = Array.from(words, (c) => (c === ' ' ? 0.3 : 5))
    const b = await unitOf([[words, 72, 600, 10, 'CMR10', 76.5, thin]], [])
    expect(b?.unit.content).toEqual([text(words)])
  })

  it('is none for a block with a word that is read from the right: a page draws its letters from the left', async () => {
    const of = async (word: string) =>
      (await read([...para(PROSE, 700), [`We read here the word ${word} as it is given`, 72, 600, 10]], 2)).blocks
        .length
    expect([await of('abc'), await of('בא')]).toEqual([2, 1])
  })

  it('is none for a block under 12 letters that is no heading, nor for one more than 45 % formula; with 12 letters, or a formula that is a lesser part of it, it is one', async () => {
    expect(await alone(['Abcdefghijk', 72, 620, 10])).toBeUndefined()
    expect(await alone(['Abcdefghijkl', 72, 620, 10])).toBe('para')
    const mostly = (formula: string) =>
      unitOf(
        [
          ['the energy is then ', 72, 600, 10],
          [formula, 167, 600, 10, 'CMMI10'],
        ],
        [],
      )
    expect(await mostly('E=mc2+p2c2+V(x,t)+W')).toBeUndefined()
    expect((await mostly('E=mc2'))?.unit.kind).toBe('para')
  })

  it('is asked and kept by all it is: its kind, its words, what of them is set apart and how, its formulas, each in its order; the same on another page is the same', async () => {
    /** the words, `x` close after the first of them: these in a face and a colour, that a formula or a letter */
    const at = (base: number, face = 'CMR10', math = true, colour = '#000000'): Item[] => [
      ['The signal', 72, base, 10, face, 50, undefined, 0, colour],
      ['x', 122, base, 10, math ? 'CMMI10' : 'CMR10', 5],
      [' denotes the power from the northern source.', 127, base, 10],
    ]
    const ids = async (n: number) => {
      const { blocks } = await read(
        [
          ...at(700),
          ...at(660, 'CMBX10'),
          ...at(620, 'CMTI10'),
          ...at(580, 'CMR10', false),
          ...at(540, 'CMR10', true, '#1a3399'),
          ['2.1 Setup of the plant', 72, 500, 10, 'CMBX10'],
          ['Setup of the plant', 72, 460, 10],
        ],
        n,
      )
      return blocks.flatMap((b) => ('unit' in b ? [b.unit] : []))
    }
    const units = await ids(2)
    const words = (all: readonly Piece[]): string =>
      all.map((p) => (p.t === 'text' ? p.s : p.t === 'span' ? words(p.content) : p.t === 'el' ? p.src : '')).join('')
    expect(units.map((u) => [u.kind, words(u.content)])).toEqual([
      ...Array.from({ length: 5 }, () => ['para', 'The signalx denotes the power from the northern source.']),
      ['heading', 'Setup of the plant'],
      ['para', 'Setup of the plant'],
    ])
    expect(new Set(units.map((u) => u.id)).size).toBe(units.length)
    // (as a host's ask names a unit)
    for (const u of units) expect(u.id).toMatch(/^[0-9a-f]{64}$/)
    expect((await ids(3)).map((u) => u.id)).toEqual(units.map((u) => u.id))
  })
})

// What a block may be of the final page's (read.ts `Block.of`), by which the reader's settings leave it the original's.
// What else the page draws (glyphs.ts `shapes`) bounds a paragraph: how far under it it may go on, and what is one with it.
describe('a paragraph among columns and pictures', () => {
  const TOP = [
    'We measured the two groups of adults with care',
    'and wrote down every measurement for each group',
  ] as const
  const left: Item[] = TOP.map((s, i): Item => [s, 20, 90 - 12 * i, 10, 'CMR10', 250])
  /** the first words of each block that is drawn */
  const said = async (items: Item[], bars?: Box[]) =>
    (await read(items, 2, bars)).blocks.map((b) => b.lines.map((l) => l.runs.map((r) => r.s).join('')))
  const right = (base: number, ...lines: string[]) =>
    lines.map((s, i): Item => [s, 310, base - 12 * i, 10, 'CMR10', Math.min(250, s.length * 5.4)])
  const [ON, AFTER] = [
    'at a fixed interval for each member of the study',
    'and kept them all in one place for every reader.',
  ]

  it('goes on from the last line of its column to the first of the one beside it, as wide', async () => {
    expect(await said([...left, ...right(222, ON, AFTER)])).toEqual([[...TOP, ON, AFTER]])
    // (over a figure's words and a page's number, which are none of the text)
    const beside: Item[] = [
      ['0.2', 330, 250, 6],
      ['47', 280, 20, 10],
    ]
    expect((await said([...left, ...beside, ...right(222, ON, AFTER)]))[0]).toEqual([...TOP, ON, AFTER])
    // (over a word of a table, set in from the text's edge, and a caption in the text's own face)
    const table: Item[] = [
      ['Input', 330, 290, 10],
      ...right(260, 'Table 1: The layers of the whole network, one by', 'one, and how wide each of them is.'),
    ]
    expect((await said([...left, ...table, ...right(222, ON, AFTER)]))[0]).toEqual([...TOP, ON, AFTER])
  })

  it('does not go on into a note in the margin, an item with a dash, a text back over it in its own column, nor past a picture across both columns', async () => {
    const apart = async (items: Item[], bars?: Box[]) =>
      expect((await said([...left, ...items], bars))[0]).toEqual([...TOP])
    await apart(right(125, 'an unrelated note in the margin'))
    await apart(right(205, '- another item of the other measurements in the end'))
    await apart([[ON, 20, 222, 10, 'CMR10', 250]])
    await apart(right(222, ON, AFTER), [[20, 130, 560, 180]])
    // (nor where a line of its column stands under it, a formula's set small to fit it too, or one of the next over that)
    await apart([...right(222, ON, AFTER), ...right(300, 'The other column begins with this whole sentence.')])
    await apart([['a=b+c+d+e+f+g+h', 25, 50, 9, 'CMMI10', 230], ...right(222, ON, AFTER)])
  })

  it('does not go on into a float’s caption at the head of the next column, whatever its face; its name and its number are of its text', async () => {
    const shown = 'and the layers of the whole network are shown in'
    const next = async (...first: Item[]) => {
      const { blocks } = await read(
        [[TOP[0], 20, 90, 10, 'CMR10', 250], [shown, 20, 78, 10, 'CMR10', 250], ...first],
        2,
      )
      const b = blocks.find((x) => x.lines.some((l) => l.base === 222))
      return { lines: b?.lines.length, label: !!(b as { label?: object } | undefined)?.label }
    }
    const named = (name: string, face = 'CMR10'): Item[] => [
      [`${name} `, 310, 222, 10, face, name.length * 5.4],
      [
        'The layers of it are as many as',
        310 + (name.length + 1) * 5.4,
        222,
        10,
        'CMR10',
        250 - (name.length + 1) * 5.4,
      ],
      ['before, and each is as wide as the one under it.', 310, 210, 10, 'CMR10', 250],
    ]
    for (const name of ['Table 1.', 'Algorithm 2.', 'Table 1:', 'Figure 4:'])
      for (const face of ['CMR10', 'CMBX10'])
        expect(await next(...named(name, face)), name).toEqual({ lines: 2, label: false })
    expect(await next(...named('layers,'))).toEqual({ lines: 4, label: false })
  })

  it('does not go on past a formula into what is read from the right, of which no word is asked', async () => {
    const page = (next: string): Item[] => [
      [TOP[0], 20, 214, 10, 'CMR10', 250],
      ['a', 118, 190, 10, 'CMMI10'],
      [next, 20, 166, 10, 'CMR10', 240],
    ]
    expect(await said(page('and this is a sentence that goes on with it'))).toHaveLength(1)
    expect(await said(page('רחא אשונ לע שדח קלח לש ותליחת'))).toEqual([[TOP[0]]])
  })

  it('does not go on past a rule under a formula’s line; past the formula’s own bar it does', async () => {
    const over: Item[] = [[TOP[0], 20, 214, 10, 'CMR10', 250]]
    const formula: Item[] = [
      ['a', 118, 190, 10, 'CMMI10'],
      ['b', 118, 176, 10, 'CMMI10'],
    ]
    const next: Item[] = [['and this is a sentence that goes on with it', 20, 150, 10, 'CMR10', 240]]
    expect(await said([...over, ...formula, ...next], [[116, 186, 126, 186.4]])).toHaveLength(1)
    expect(await said([...over, ...formula, ...next], [[20, 166, 200, 166.4]])).toHaveLength(2)
    // (a bar over a letter of the next line is that line's)
    expect(await said([...over, ...formula, ...next], [[42, 158, 48, 158.4]])).toHaveLength(1)
  })

  it('has the room under it down to what the page draws next there: a picture’s top, a line’s own width too; none where a picture stands over its last line, or beside it', async () => {
    const text = TOP.map((s, i): Item => [s, 20, 215 - 12 * i, 10, 'CMR10', 250])
    const next = async (...bars: Box[]) => {
      const { members } = await read(
        [...text, ['The last section of the page has the results of it all', 20, 106, 10, 'CMR10', 250]],
        2,
        bars,
      )
      const { next, runs } = members[0]?.room ?? {}
      return [next, runs?.[0]?.[1]].map((v) => v && Math.round(v * 10) / 10)
    }
    expect(await next()).toEqual([97, 97])
    // (a line of 1, half of it over the box)
    expect(await next([20, 151, 264, 187])).toEqual([16, 16])
    // (one that begins over its last line's foot leaves none, and is nothing that stands next under it)
    for (const top of [201, 203, 230]) expect(await next([10, 160, 280, top]), `${top}`).toEqual([97, 2.2])
    expect(await next([200, 160, 280, 230])).toEqual([97, 2.2])
    expect(await next([300, 160, 380, 230])).toEqual([97, 97])
  })
})

describe('a block on a colour', () => {
  const coloured = (text: string, x: number, base: number, fill: string): Item => [
    text,
    x,
    base,
    10,
    'CMR10',
    undefined,
    undefined,
    0,
    fill,
  ]

  it('is set in its original’s colour, the one most of its words have', async () => {
    const white = Array.from({ length: 5 }, (_, i) => coloured(PROSE, 72, 600 - 12 * i, '#ffffff'))
    expect((await read(white)).members.map((m) => m.style.fill)).toEqual([0xffffff])
    const some = para(PROSE, 600).map((x, i): Item => (i === 1 ? coloured(PROSE, 72, 588, '#0a64c8') : x))
    expect((await read(some)).members.map((m) => m.style.fill)).toEqual([undefined])
  })

  it('stays the original’s where a word read on its own ground is not on another of its block, or one is lost on its own: the words move, and the grounds stay', async () => {
    const spans = async (fill: string, bar?: Box, ground = '#101010', rest = '#000000') => {
      const items = [
        coloured('We take the value', 72, 600, rest),
        ['not', 162, 600, 10, 'CMBX10', undefined, undefined, 0, fill] as Item,
        ['as given, and write no more of it here and there', 182, 600, 10, 'CMR10', 275, undefined, 0, rest] as Item,
        ...para(PROSE, 588).map(([said, x, base]) => coloured(said, x, base, rest)),
      ]
      return blocksOfPage(page(items, 1, bar && [bar], ground), OPS, ALL).blocks[0]?.spans
    }
    const [tile, all]: Box[] = [
      [161, 596, 179, 610],
      [60, 530, 500, 612],
    ]
    const style = { role: 'serif', size: 10, bold: 1 }
    // (a word on a tile the others are not read on, whatever its colour)
    expect(await spans('#fefefe', tile)).toBeUndefined()
    expect(await spans('#c80000', tile)).toBeUndefined()
    // (no reader sees it: white on the page's own white; the others' ground in its own colour)
    expect(await spans('#ffffff')).toBeUndefined()
    expect(await spans('#000000', all, '#000000', '#ffffff')).toBeUndefined()
    // (nor sees it any more on the paper beside its tile)
    expect(await spans('#ffffff', tile, '#ebebeb')).toBeUndefined()
    // (one ground under them all, the page's own among them, pale as the word may be on it)
    expect(await spans('#f27100', all, '#e0f0ff')).toEqual([['1', { style, colour: 0xf27100 }]])
    expect(await spans('#76b900')).toEqual([['1', { style, colour: 0x76b900 }]])
    // (white on two dark grounds, black on two light ones, a highlight with a word read on it: wherever they go they are read)
    const both = Array.from({ length: 4 }, (_, i) => coloured(PROSE, 72, 600 - 12 * i, '#ffffff'))
    const halves: Box[] = [
      [60, 530, 240, 612],
      [240, 530, 500, 612],
    ]
    expect(blocksOfPage(page(both, 1, halves, '#001a66', '#66001a'), OPS, ALL).blocks.length).toBe(1)
    expect(await spans('#0055aa', tile, '#dcecff')).toEqual([['1', { style, colour: 0x0055aa }]])
    // (a pale word is as hard to read where it stood: on a pale tile, on one ground with them all, or on paper, a citation in green or a
    // number in pale green, where others of its block have a tile)
    for (const pale of ['#c0c0c0', '#ffe099', '#fefefe'])
      for (const bar of [tile, all])
        expect([pale, await spans(pale, bar, '#dcecff')]).toEqual([
          pale,
          [['1', { style, colour: Number.parseInt(pale.slice(1), 16) }]],
        ])
    for (const [pale, light] of [
      ['#00ff00', '#ffff99'],
      ['#8fce8f', '#dcecff'],
    ] as const)
      expect([pale, await spans(pale, [71, 596, 158, 610], light)]).toEqual([
        pale,
        [['1', { style, colour: Number.parseInt(pale.slice(1), 16) }]],
      ])
    // (a rule under a word is no ground of it)
    expect(await spans('#c80000', [161, 598, 179, 598.4])).toEqual([['1', { style, colour: 0xc80000 }]])
  })

  it('stays the original’s where one word stands on white laid over the ground of the others, black, or near it: white is a ground as any other', async () => {
    const items = [
      coloured('The results do', 72, 600, '#ffffff'),
      coloured('not', 147, 600, '#000000'),
      coloured('support the hypothesis.', 167, 600, '#ffffff'),
    ]
    const said = (...grounds: string[]) =>
      blocksOfPage(
        page(
          items,
          2,
          [
            [60, 590, 500, 612],
            [145, 590, 164, 612],
          ],
          ...grounds,
        ),
        OPS,
        ALL,
      ).blocks.length
    for (const dark of ['#000000', '#141414', '#333333'])
      for (const spot of ['#ffffff', '#fcfcfc']) expect([dark, spot, said(dark, spot)]).toEqual([dark, spot, 0])
  })

  it('is said to be read on white from 3 to 1, by the colour most of its words have', async () => {
    const said = async (...fills: string[]) =>
      (await read(fills.map((fill, i) => coloured(PROSE, 72, 600 - 12 * i, fill)))).members.map((m) =>
        legible(m.style.fill),
      )
    const all = (fill: string) => said(fill, fill, fill, fill, fill)
    // (21, 4.0 and 3.03 to 1; 2.96, 1.28 and 1)
    for (const fill of ['#000000', '#ff0000', '#949494']) expect([fill, await all(fill)]).toEqual([fill, [true]])
    for (const fill of ['#969696', '#ffe099', '#ffffff']) expect([fill, await all(fill)]).toEqual([fill, [false]])
    expect(await said('#000000', '#ffe099', '#000000', '#ffe099', '#000000')).toEqual([true])
    expect(await said('#ffe099', '#000000', '#ffe099', '#000000', '#ffe099')).toEqual([false])
  })

  it('stays the original’s where it is white and holds a formula, as on the final page: cut from the page, a white one shows on no ground; a white text with none is translated, and one of any other colour with one', async () => {
    /** the elements of each block: a paragraph in one colour, a letter of its first line in this face */
    const set = async (fill: string, face: string) => {
      const x: Item = ['x', 162, 600, 10, face, undefined, undefined, 0, fill]
      const rest: Item = [' as given, and write no more of it here.', 167, 600, 10, 'CMR10', 295, undefined, 0, fill]
      const under = para(PROSE, 588).map(([said, at, base]) => coloured(said, at, base, fill))
      const { blocks } = await read([coloured('We take the value ', 72, 600, fill), x, rest, ...under])
      return blocks.map((b) => b.els.length)
    }
    expect(await set('#ffffff', 'CMR10')).toEqual([0])
    expect(await set('#ffffff', 'CMMI10')).toEqual([])
    expect(await set('#ffe099', 'CMMI10')).toEqual([1])
    expect(await set('#000000', 'CMMI10')).toEqual([1])
  })
})

describe('a block’s class', () => {
  /** each unit's first letters and its classes, on a later page, or the first */
  const classes = async (items: Item[], n = 2) =>
    (await read(items, n)).blocks.map(
      (b) =>
        [
          b.lines[0]?.runs
            .map((r) => r.s)
            .join('')
            .slice(0, 8),
          b.of,
        ] as const,
    )
  const entry = (i: number, base: number): Item[] => [
    [`[${i}] A. Reader, B. Writer, and C. Printer. On pages, J. Pap. ${i},`, 72, base, 10],
    ['pp. 12–19, 2019. doi:10.1000/182.', 90, base - 12, 10],
  ]
  const wide = (s: string, base: number): Item => [`${s}, set as wide as the text is`, 72, base, 10]

  it('is a bibliography’s on a page that begins within one, with no name over it: its entries, and a piece of one among them; the text after it is prose', async () => {
    const piece: Item = ['A title of a paper set on its own', 90, 668, 10]
    const list = [...entry(1, 700), piece, ...entry(2, 648), ...entry(3, 618), ...entry(4, 588)]
    const after = [540, 470, 400].flatMap((y) => para(PROSE, y))
    const got = await classes([...list, piece, ...after, wide('A foot of it here', 60)])
    expect(got.filter(([, of]) => of.includes('reference')).map(([s]) => s)).toEqual([
      '[1] A. R',
      'A title ',
      '[2] A. R',
      '[3] A. R',
      '[4] A. R',
    ])
  })

  it('is no bibliography’s for prose that cites by name and year, nor for one entry alone', async () => {
    const cites = 'It was read (Reader et al., 2019), written (Writer and Printer, 2020a; Poet, 2021) and set'
    const prose = [700, 630, 560].flatMap((y) => para(cites, y))
    expect((await classes([...prose, ...entry(1, 460), ...para(PROSE, 400)])).flatMap(([, of]) => of)).not.toContain(
      'reference',
    )
  })

  it('is a bibliography’s for all that stands under its name, to the next heading: an entry of full names, with few marks, too; and for nothing over the name', async () => {
    const full = (base: number): Item[] => [
      ['Ada Reader, Benjamin Writer, Charlotte Printer and David Binder. A', 72, base, 10],
      ['title of a paper with no mark in it. In a book, 2024', 82, base - 12, 10],
    ]
    const cites = 'It was read by them all in 2019, 2020, 2021, 2022; 1, 2, 3, 4, 5, 6 and 7 of it: so'
    const got = await classes([
      ...para(PROSE, 740),
      ...para(cites, 670),
      ['References', 72, 600, 12, 'CMBX12'],
      ...[580, 550, 520, 490].flatMap(full),
      ['A Proofs of it all', 72, 450, 12, 'CMBX12'],
      ...para(PROSE, 430),
      ...para(PROSE, 360),
    ])
    expect(got.map(([, of]) => of.includes('reference'))).toEqual([
      ...[false, false, false],
      ...[true, true, true, true],
      ...[false, false, false],
    ])
    // (the name in a list of contents is over no entry)
    const none = await classes([['References', 72, 600, 12, 'CMBX12'], ...para(PROSE, 580), ...para(PROSE, 500)])
    expect(none.flatMap(([, of]) => of)).not.toContain('reference')
  })

  it('is no bibliography’s for what stands beside one: the page’s head with its year, what a heading parts from it, a paragraph set at another size', async () => {
    const list = [1, 2, 3, 4].flatMap((n) => entry(n, 560 - 30 * n))
    const large = para(PROSE, 595).map(([t, x, y]): Item => [t, x, y, 12])
    const of = async (items: Item[]) => (await classes(items)).map(([, k]) => k.includes('reference'))
    expect(await of([wide('Published as a paper of 2026, no. 12', 760), ...large, ...list])).toEqual([
      ...[false, false],
      ...[true, true, true, true],
    ])
    expect(await of([...para(PROSE, 700), ['B Another part of it', 72, 560, 12, 'CMBX12'], ...list])).toEqual([
      ...[false, false],
      ...[true, true, true, true],
    ])
    // (a citation whose year alone is in brackets)
    const said = 'By Reader (2007), 3.7.1, and Writer et al. (2023), 2.3, it is so; as in 1, 2, 3, 4 and 5'
    const prose = [700, 630, 560].flatMap((y) => para(said, y))
    expect((await classes(prose)).flatMap(([, of]) => of)).not.toContain('reference')
  })

  it('is the page’s head or foot for a line alone at either end, a table’s or a figure’s where it is narrow or small and no caption', async () => {
    const got = await classes([
      wide('A running head of the paper', 760),
      ...para(PROSE, 700),
      ['Accuracy of all', 72, 620, 10],
      ['Table 1: what it is', 72, 600, 10],
      ...para(PROSE, 560),
      wide('A foot of the page here', 60),
    ])
    expect(got.map(([, of]) => of)).toEqual([['inkheads'], [], ['cell', 'figure'], [], [], ['inkheads']])
    // (however short: a word, no number)
    const short = await classes([['Preprint', 280, 760, 10], ...para(PROSE, 700), ['12', 300, 60, 10]])
    expect(short).toEqual([
      ['Preprint', ['inkheads', 'cell', 'figure']],
      ['We study', []],
    ])
    // (a paragraph that begins the page, or ends it, is neither)
    expect(await classes([...para(PROSE, 700), ...para(PROSE, 600)])).toEqual([
      ['We study', []],
      ['We study', []],
    ])
    // (a heading there, its letters small capitals, is the text's)
    const heads = await classes(
      [...para(PROSE, 640), ['I. I', 72, 200, 10], ['NTRODUCTION', 92, 200, 8], ...para(PROSE, 180)],
      1,
    )
    expect(heads).toContainEqual(['INTRODUC', []])
  })

  it('is an author’s, as the reader’s defaults leave it the original’s, for the small print a first page’s column ends with, however high it begins and to the page’s foot: with a caption or a line of the body under it, it is a figure’s; and on another page nobody’s', async () => {
    const small = (s: string, x: number, base: number): Item => [s, x, base, 8, 'CMR8', s.length * 4]
    const left = (top: number): Item[] => para(PROSE, top).map(([t, x, y]) => [t, x, y, 10, 'CMR10', 210])
    const right = (top: number): Item[] => left(top).map(([t, , ...of]) => [t, 320, ...of])
    const items = [
      ...left(640),
      ...left(570),
      ...[480, 471, 462, 453].map((base) => small('All of them wrote the half of it, in the order', 72, base)),
      small('Mail to reader@press.org as a rule', 72, 140),
      small('12', 180, 50),
      ...right(640),
      small('The words read of it', 340, 200),
      ['Figure 1: the words read', 320, 170, 10] as Item,
      small('A model of the paper', 340, 150),
      ...right(130),
      small('A meeting of the readers of papers, 2026', 320, 60),
    ]
    const of = async (n: number) =>
      (await classes(items, n)).filter(([s]) => s !== 'We study').map(([s, k]) => [s, k.includes('author')])
    expect(await of(1)).toEqual([
      ['All of t', true],
      ['Mail to ', true],
      ['The word', false],
      ['Figure 1', false],
      ['A model ', false],
      ['A meetin', true],
    ])
    expect((await of(2)).filter(([, is]) => is)).toEqual([])
  })

  it('is a title’s for all that is set as large as it and as heavy under it, whatever it is cut in; the names under that stay the original’s', async () => {
    const kinds = ({ blocks }: { blocks: Awaited<ReturnType<typeof read>>['blocks'] }) =>
      blocks.map((b) => ('name' in b ? b.name : b.unit.kind))
    const place = 'The University of Paper and of the Press'
    const abstract: Item[] = [['Abstract', 240, 600, 12, 'CMBX12'], ...para(PROSE, 580)]
    const two = await read([
      ['and of Those of Others, Read by All of Them', 90, 664, 17, 'CMBX12'],
      ['Ada Reader and Ben Writer', 230, 640, 12],
      ['The University of Paper, reader@press.org', 200, 626, 10],
      ...abstract,
    ])
    expect(kinds(two)).toEqual(['heading', 'abstract', 'para'])
    // (names as large as it and lighter; their places in TeX's 8 points under a body of its 10, a line each)
    const alone = (...items: Item[]) => kinds(blocksOfPage(page(items, 1), OPS, ALL))
    const lighter = alone(
      ['Reading a Paper in a Language', 150, 700, 12, 'CMBX12'],
      ['Ada Reader and Ben Writer', 230, 670, 12],
      ...[640, 628, 616].map((y): Item => [place, 200, y, 7.97, 'CMR8']),
      ...abstract,
    )
    expect(lighter).toEqual(['heading', 'abstract', 'para'])
    // (a title of the body's own size is told by its weight, the abstract's name in its first line; a line no heavier is none)
    const same = (face: string) =>
      alone(
        ['READING A PAPER IN A LANGUAGE', 150, 700, 10, face],
        ['ADA READER AND BEN WRITER', 170, 670, 10],
        [`Abstract. ${PROSE}`, 72, 640, 10],
        ...para(PROSE, 628),
      )
    expect([same('CMBX10'), same('CMR10')]).toEqual([
      ['heading', 'para'],
      ['para', 'para', 'para'],
    ])
    // (and where no abstract and no prose stands under it, it is a heading like any other)
    const lines = [670, 640, 610].map((y): Item => ['Some of the words that are read here', 72, y, 10])
    expect(alone(['1 Methods and Materials', 72, 700, 10, 'CMBX10'], ...lines)).toEqual([
      'heading',
      'para',
      'para',
      'para',
    ])
  })

  it('is told to the typesetter where it may be no body text, whose lines alone say how far apart the page’s stand: a heading stays a heading', async () => {
    const { blocks, members } = await read(
      [
        ...para(PROSE, 700),
        ['2 Methods of the Paper', 72, 620, 12, 'CMBX12'],
        ['the first stage of the whole model', 300, 540, 7],
        ['reads its words and then the rest', 300, 532, 7],
        ...para(PROSE, 500),
        ['Figure 1: the page as it is read', 72, 420, 10],
        ['Reading a Paper in a Language', 200, 40, 10],
      ],
      2,
    )
    expect(blocks.map((b) => b.of)).toEqual([[], [], ['cell', 'figure'], [], [], ['inkheads', 'cell', 'figure']])
    expect(members.map((m) => m.kind)).toEqual(['para', 'heading', 'inkorphan', 'para', 'caption', 'inkorphan'])
    // (asked for as before: a unit's kind is its id's)
    expect(blocks.map((b) => 'unit' in b && b.unit.kind)).toEqual(['para', 'heading', 'para', 'para', 'para', 'para'])
  })

  it('is a figure’s label where it is small, asked however short: a number, a symbol, a name of code and a listing’s word are kept, and a short line of the body’s size', async () => {
    const said = async (...item: [s: string, size: number, face?: string]) => {
      const [s, size, face] = item
      const { blocks } = await read([...para(PROSE, 700), [s, 300, 620, size, face], ...para(PROSE, 560)], 2)
      return blocks.find((b) => b.lines[0]?.base === 620)?.of
    }
    for (const s of ['User', 'Success (%)', 'on']) expect(await said(s, 7), s).toEqual(['cell', 'figure'])
    for (const s of ['81.4', 'x', 'GPT-4', 'BLEU-4']) expect(await said(s, 7), s).toBeUndefined()
    expect(await said('User', 7, 'CMTT10')).toBeUndefined()
    // (a longer one is a text, in capitals too: a journal's head)
    expect(await said('IEEE TRANSACTIONS ON ROBOTICS', 7)).toEqual(['cell', 'figure'])
    // (the bound: 0.93 of the body's size)
    expect(await said('User', 9.2)).toEqual(['cell', 'figure'])
    expect(await said('User', 9.4)).toBeUndefined()
  })

  it('is no block at all for a listing, set in a typewriter face; a word of one in a sentence is the sentence’s', async () => {
    const code: Item[] = ['for each page of it do', 'read the page and draw', 'end of it all as it is'].map((s, i) => [
      s,
      72,
      600 - 12 * i,
      10,
      'CMTT10',
    ])
    expect((await classes([...para(PROSE, 700), ...code, ...para(PROSE, 540)])).length).toBe(2)
    const word: Item[] = [
      ['We call the function ', 72, 600, 10],
      ['readPage', 177, 600, 10, 'CMTT10'],
      [' as it is given to us.', 217, 600, 10],
    ]
    expect((await classes([...para(PROSE, 700), ...word, ...para(PROSE, 540)])).length).toBe(3)
  })
})

// A table is what two level rules of one width have between them where texts stand side by side: its lines end at a column's
// gap, and each is a cell, asked however short it is unless it holds no word (docs/PDF-READER.md §8.2, §18.72).
describe('a table between its rules', () => {
  const rule = (y: number, x0 = 72, x1 = 372): Box => [x0, y, x1, y + 0.4]
  /** two rows, the columns 1.1 of a size apart in the first, under a paragraph */
  const rows: Item[] = [
    ['Model', 80, 540, 10],
    ['Score', 116, 540, 10],
    ['Full', 80, 526, 10],
    ['BLEU-4', 116, 526, 10],
    ['81.4', 200, 526, 10],
  ]
  const above = para(PROSE, 700)
  const cells = async (items: Item[], ...bars: Box[]) =>
    (await read([...above, ...items], 2, bars)).blocks.slice(1).map((b) => [b.lines.map(lineText).join('/'), b.of])
  const lineText = (l: { runs: { s: string }[] }) => l.runs.map((r) => r.s).join('')

  it('is cut at its columns, and its cells are asked under twelve letters; a number and a method’s name are kept', async () => {
    expect(await cells(rows, rule(552), rule(520))).toEqual([
      ['Model', ['cell']],
      ['Score', ['cell']],
      ['Full', ['cell']],
    ])
  })

  it('gives a cell the room to the next of its row, a column’s gap before it, and the last one to the table’s end', async () => {
    const { members } = await read([...above, ...rows], 2, [rule(552), rule(520)])
    expect(members.slice(1).map((m) => m.lines.map((l) => [l[7], l[8]]))).toEqual([
      [[80, 110]],
      [[116, 372]],
      [[80, 110]],
    ])
  })

  /** where each cell may be set, by its words, and how it stands there */
  const rooms = async (items: Item[], ...bars: Box[]) => {
    const { blocks, members } = await read([...above, ...items], 2, bars)
    return Object.fromEntries(
      blocks
        .slice(1)
        .map((b, i) => [
          b.lines.map(lineText).join('/'),
          [...(members[i + 1]?.lines[0]?.slice(7, 9) ?? []), members[i + 1]?.align],
        ]),
    )
  }

  it('has a line go on with the one over it in its column, and with none a rule parts from it, nor with a group’s name', async () => {
    const [names, numbers]: [Item[], Item[]] = [
      [
        ['The size of', 80, 540, 10],
        ['the sample', 80, 526, 10],
        ['Losses', 80, 512, 10],
      ],
      [
        ['100', 200, 540, 10],
        ['800', 200, 512, 10],
      ],
    ]
    const [first, last] = [
      ['The size of/the sample', ['cell']],
      ['Losses', ['cell']],
    ]
    // (drawn a column after another)
    expect(await cells([...names, ...numbers], rule(552), rule(522), rule(506))).toEqual([first, last])
    expect(await cells([...names, ...numbers], rule(552), rule(506))).toEqual([first, last])
    // (alone in its row, over a row's own name)
    const group = [...names.slice(1), ...numbers.slice(1)]
    expect(await cells(group, rule(538), rule(506))).toEqual([['the sample', ['cell']], last])
  })

  it('gives a cell no room over a line of the table’s, nor over a text that is turned', async () => {
    const head: Item[] = [
      ['Std', 80, 540, 10],
      ['Mean', 250, 540, 10],
      ['one', 80, 526, 10],
    ]
    const wall: Box = [150, 520, 150.4, 552]
    expect((await rooms(head, rule(552), rule(520))).Std).toEqual([80, 244, 'l'])
    expect((await rooms(head, rule(552), rule(520), wall)).Std).toEqual([80, 147, 'l'])
    const turned: Item = ['Up', 150, 536, 10, 'CMR10', undefined, undefined, 0, '#000000', true]
    const beside = (await rooms([...head, turned], rule(552), rule(520))).Std as number[]
    expect(beside[1]).toBeGreaterThan(130)
    expect(beside[1]).toBeLessThan(147)
  })

  it('sets a cell as the most lines of its column stand: by their left edges, their middles or their right ones; one with no line to tell it by has its own place alone', async () => {
    const column = (at: (width: number) => number): Item[] =>
      ['Accuracy', 'Recall now', 'Mean', 'Error'].flatMap((s, i): Item[] => [
        ['Row', 80, 540 - 14 * i, 10],
        [s, at(s.length * 5), 540 - 14 * i, 10],
      ])
    const bars = [rule(552), rule(490)]
    expect(
      (
        await rooms(
          column(() => 200),
          ...bars,
        )
      ).Mean,
    ).toEqual([200, 372, 'l'])
    expect(
      (
        await rooms(
          column((w) => 240 - w / 2),
          ...bars,
        )
      ).Mean,
    ).toEqual([165.5, 314.5, 'c'])
    expect(
      (
        await rooms(
          column((w) => 260 - w),
          ...bars,
        )
      ).Mean,
    ).toEqual([170.5, 260, 'r'])
    const over: Item[] = [...column(() => 200), ['Error of both of them at once', 90, 554, 10]]
    expect((await rooms(over, rule(566), rule(490)))['Error of both of them at once']).toEqual([90, 235, 'c'])
    // (a line drawn out to both margins of its cell parts the column for no other row)
    const drawn: Item[] = [
      ['Total', 80, 540, 10],
      ['Time', 130, 540, 10],
      ['Longest line', 80, 526, 10],
      ['Whole area', 80, 512, 10],
      ...[540, 526, 512].map((y): Item => ['Row', 200, y, 10]),
    ]
    expect((await rooms(drawn, rule(552), rule(504)))['Longest line']).toEqual([80, 194, 'l'])
  })

  it('shares the blank beside it with a cell that may come nearer too; one in the middle of its column has as much on either side', async () => {
    const heads = [100, 200, 260].flatMap((x, i): Item[] =>
      [['Accuracy', 'Recall', 'Precision'][i] as string, '81.42', '7.1'].map((s, k) => [
        s,
        x - s.length * 2.5,
        540 - 14 * k,
        10,
      ]),
    )
    const at = await rooms(heads, rule(552), rule(536), rule(504))
    // (the last two are 22.5 apart: 8.25 each and a column's gap between them)
    expect([at.Accuracy, at.Recall, at.Precision]).toEqual([
      [72, 128, 'c'],
      [176.75, 223.25, 'c'],
      [229.25, 290.75, 'c'],
    ])
  })

  it('is none with one rule, with rules of two widths, nor of a figure’s words alone on their lines: those are read as before', async () => {
    const before = [['Model Score/Full', ['cell', 'figure']]]
    expect(await cells(rows, rule(552))).toEqual(before)
    expect(await cells(rows, rule(552), rule(520, 72, 300))).toEqual(before)
    const alone: Item[] = [
      ['Model', 80, 540, 10],
      ['Full', 80, 526, 10],
    ]
    expect(await cells(alone, rule(552), rule(520))).toEqual([])
  })

  it('holds a cell of two lines as one, and no heading by its words', async () => {
    const wrapped: Item[] = [
      ['Results', 80, 540, 10, 'CMBX10'],
      ['the first of', 200, 540, 10],
      ['our models', 200, 528, 10],
    ]
    const { blocks } = await read([...above, ...wrapped], 2, [rule(552), rule(520)])
    expect(blocks.slice(1).map((b) => ['unit' in b && b.unit.kind, b.lines.length])).toEqual([
      ['para', 1],
      ['para', 2],
    ])
  })

  it('leaves the original’s a line of a cell drawn out to both its edges, a word a cell; not columns as far apart, each over another row’s', async () => {
    const drawn: Item[] = [
      ['Over-optimism', 80, 540, 10],
      ['about', 165, 540, 10],
      ['usefulness', 210, 540, 10],
      ['Developers forecast', 300, 540, 10],
      ['familiarity with some reposito-', 80, 526, 10, 'CMR10', 180],
      ['Developers slowed', 300, 526, 10],
    ]
    const said = async (items: Item[]) =>
      (await read([...above, ...items], 2, [rule(552), rule(520)])).blocks
        .slice(1)
        .flatMap((b) => ('unit' in b && b.unit ? [b.lines.map(lineText).join('/')] : []))
    expect(await said(drawn)).toEqual(['Developers forecast', 'familiarity with some reposito-', 'Developers slowed'])
    const under: Item[] = [
      ['Trust', 80, 526, 10],
      ['of', 165, 526, 10],
      ['usefulness', 210, 526, 10],
    ]
    expect(await said([...drawn.filter((i) => i[2] === 540), ...under])).toContain('Over-optimism')
  })

  it('is cut where its own rows are, whatever stands under it: two columns are two where a line far below has both their edges', async () => {
    const four: Item[] = [
      ['The baseline condition', 80, 540, 10],
      ['Control treatments', 210, 540, 10, 'CMR10', 88],
      ['Independent results', 80, 526, 10, 'CMR10', 108],
      ['Different outcomes', 210, 526, 10, 'CMR10', 88],
    ]
    const said = async (x: number, ...bars: Box[]) =>
      (await cells([...four, ['The experimental results of other participants', x, 440, 10, 'CMR10', 218]], ...bars))
        .map(([s]) => s)
        .filter((s) => !/^The exp/.test(s as string))
    for (const bars of [[rule(552), rule(520)], []])
      for (const x of [80, 82]) expect((await said(x, ...bars)).sort(), `${x}`).toEqual(four.map(([s]) => s).sort())
  })

  it('has its names apart under one rule and a caption with the edges of the two: the caption is of another size, or a rule stands between', async () => {
    const names: Item[] = [
      ['The baseline condition', 80, 540, 10, 'CMR10', 97],
      ['Control treatments', 198, 540, 10, 'CMR10', 88],
    ]
    const numbers: Item[] = [
      ['12.7', 80, 521, 10],
      ['25.1', 198, 521, 10],
    ]
    for (const size of [12.1, 10]) {
      const caption: Item = ['The average results of both methods.', 80, 554, size, 'CMR10', 206]
      const said = (await cells([caption, ...names, ...numbers], rule(550, 75, 290))).map(([s]) => s)
      expect([size, said]).toEqual([size, expect.arrayContaining(['Control treatments'])])
    }
  })

  it('has the names of its columns asked, one as good as another: a number half a point off its column’s edge is that one’s still', async () => {
    const names: Item[] = [
      ['Group', 80, 540, 10, 'CMR10', 27.8],
      ['Drug', 117.8, 540, 10, 'CMR10', 21.7],
      ['Placebo', 149.5, 540, 10, 'CMR10', 36.1],
    ]
    for (const off of [0, 0.45]) {
      const numbers = [526, 512].flatMap((y): Item[] => [
        ['10', 80, y, 10],
        ['11', 129.5 - off, y, 10],
        ['44', 175.6, y, 10],
      ])
      expect((await cells([...names, ...numbers], rule(552, 75, 190), rule(506, 75, 190))).map(([s]) => s)).toEqual([
        'Group',
        'Drug',
        'Placebo',
      ])
    }
  })

  it('is not a paragraph between two rules, nor two columns of text between the rules at a page’s head and foot', async () => {
    const across: Item[] = [
      ['one', 80, 540, 10],
      ['two', 116, 540, 10],
      [PROSE.slice(0, 60), 72, 526, 10],
    ]
    expect((await cells(across, rule(552), rule(520))).some(([, of]) => (of as string[])[0] === 'cell')).toBe(false)
    const column = (x: number) =>
      para(PROSE.slice(0, 40), 660).map((i): Item => [i[0], x, ...(i.slice(2) as [number, number])])
    const { blocks } = await read([...column(72), ...column(300)], 2, [rule(680, 72, 500), rule(590, 72, 500)])
    expect(blocks.map((b) => [b.lines.length, b.of.includes('cell') && b.of.length === 1])).toEqual([
      [5, false],
      [5, false],
    ])
  })
})

describe('the words its reader copies, laid by the typesetter itself', () => {
  /** a later page of these items, each of its blocks translated and laid: the words of `said` in the place of its texts, in their order, its
   *  formulas where they stand among them */
  const translated = (items: Item[], said: string[], bars: Box[] = []) => {
    const original = page(items, 2, bars)
    const { blocks, lines, things } = blocksOfPage(original, OPS, ALL)
    const part = partOf(2, blocks, lines, things)
    const rows = new Map(
      blocks.flatMap((b) => {
        if (!('unit' in b)) return []
        const words = [...said]
        const content = b.unit.content.map((p) =>
          p.t === 'text' ? { t: 'text', s: words.shift() ?? '' } : { t: 'el', id: 'id' in p ? p.id : '' },
        )
        return [[b.unit.id, { id: b.unit.id, ok: true, by: 'mt', content } as Row] as const]
      }),
    )
    const metrics = {
      ready: () => true,
      advance: (_: string, size: number, t: string) => (size * [...t].length) / 2,
      ink: (): [number, number, number] => [0.7, 0.2, 0],
    }
    const laid = layPage(part, { get: (id: string) => rows.get(id), done: true } as never, rulesFor('de'), metrics)
    return { original, blocks, lines, part, laid: laid as unknown as Page }
  }
  /** all that is selected of it, its lines' ends as blanks */
  const copied = async (...page: Parameters<typeof translated>) => (await whole(...page)).replace(/\s+/g, ' ').trim()
  /** the same, each line ended as the layer ends it */
  const whole = async (...page: Parameters<typeof translated>) => {
    const { original, blocks, lines, laid } = translated(...page)
    const el = document.createElement('div')
    await wordsOn(
      el,
      {
        read: { original, lines },
        page: laid,
        lang: 'de',
        blocks: laid.members.flatMap((m) => {
          const b = blocks[m.ord]
          return b && m.state === 'laid' ? [{ b, own: { lines: b.lines }, m }] : []
        }),
      },
      viewportAt(1) as never,
      {
        kit: { viewer: { TextLayerBuilder } } as never,
        paints: () => {},
        root: el,
        served: { faces: { classOf: () => 'f', familyOf: () => 'serif', fontOf: () => '100px serif' } } as never,
      },
      new AbortController().signal,
    )
    return el.textContent
  }

  it('have every sign of a formula, one that hangs from its own baseline as well', async () => {
    const line: Item[] = [
      ['We take the sum ', 72, 600, 10],
      ['∑', 152, 607.5, 10, 'CMEX10'],
      ['x', 157, 600, 10, 'CMMI10'],
      [' as it is given to us here.', 162, 600, 10],
    ]
    // (no blank after a formula: the final page's copy has none there either)
    expect(await copied(line, ['Vorher ', ' danach.'])).toBe('Vorher ∑xdanach.')
  })

  it('have what is held between two lines of a paragraph between those it stands between, wherever it is centred', async () => {
    for (const x of [90, 200, 260]) {
      const lines: Item[] = [
        ['Previous studies have looked at how', 72, 600, 10, 'CMR10', 228],
        ['x = y', x, 587, 10, 'CMMI10'],
        ['natural language is used to ask a', 72, 574, 10, 'CMR10', 228],
        ['question of a table of a paper.', 72, 562, 10, 'CMR10', 200],
      ]
      expect([x, await copied(lines, ['Vorher ', ' Danach.'])]).toEqual([x, 'Vorher x = y Danach.'])
    }
  })

  it('have what stays the original’s at the head of a column a paragraph goes on in before the paragraph’s lines there', async () => {
    const left: Item[] = [
      ['We measured the two groups of adults with care', 20, 90, 10, 'CMR10', 250],
      ['and wrote down every measurement for each group', 20, 78, 10, 'CMR10', 250],
    ]
    const right: Item[] = [
      ['at a fixed interval for each member of the study', 310, 222, 10, 'CMR10', 250],
      ['and kept them all in one place for every reader.', 310, 210, 10, 'CMR10', 250],
    ]
    const said =
      'Alpha beta gamma delta epsilon zeta eta theta kappa lambda omega sigma testing testing again testing again testing again '
    for (const head of [
      ['x = y', 330, 250, 9, 'CMMI10'],
      ['x = y', 330, 250, 6, 'CMMI10'],
      ['x = y', 430, 240, 9, 'CMMI10'],
      ['0.2', 330, 250, 6],
    ] as Item[])
      expect([head, await copied([...left, head, ...right], [said])]).toEqual([
        head,
        expect.stringMatching(new RegExp(`sigma .*again ${head[0]} testing again.*again$`)),
      ])
  })

  it('have no line of the original’s that is read from the right: the page draws it from the left, and a copy in that order is backwards', async () => {
    const page: Item[] = [
      ['We measured the two groups of adults with care.', 72, 700, 10],
      ['0.2', 72, 650, 10],
      ['םולש', 120, 650, 10],
      ['0.4', 72, 600, 10],
    ]
    expect(await copied(page, ['Vorher.'])).toBe('Vorher. 0.2 0.4')
    // (the line before it ends there, wherever the next one stands: of another column at its height, or of the row below)
    const cell = (s: string, x: number, y: number): Item => [s, x, y, 10]
    const [first, he] = [cell('0.2', 72, 650), 'םולש']
    expect(await whole([first, cell(he, 72, 630), cell('0.4', 330, 650)], [])).toBe('0.2\n0.4\n')
    expect(await whole([first, cell(he, 120, 650), cell('0.4', 72, 630)], [])).toBe('0.2\n0.4\n')
  })

  it('stand in crops that hold the ink of their formula or label whole, one crop each, as the layer finds them by', () => {
    const held = (items: Item[], said: string[], bars: Box[] = []) => {
      const { part, laid } = translated(items, said, bars)
      const crops = laid.members.flatMap((m) =>
        m.lines.flatMap((l) => l[3].flatMap((it) => ('src' in it ? [it.src] : []))),
      )
      const inks = (part.flows.flat() as Placed[]).flatMap((m) => [
        ...(m.els ?? []).flatMap(([, el]) => el.ink),
        ...(m.label ? [m.label.ink] : []),
      ])
      const has = ([, a, b, c, d]: readonly number[], [, x0, y0, x1, y1]: readonly number[]) =>
        Number(a) <= Number(x0) && Number(b) <= Number(y0) && Number(c) >= Number(x1) && Number(d) >= Number(y1)
      return { crops: crops.length, inks: inks.map((i) => crops.filter((c) => has(c, i)).length) }
    }
    const MATH = 'CMMI10'
    // (a sum's sign that hangs from its own baseline; two formulas with a word between; one over a line's end; a heading's number, which goes
    // with its shorter translation to the middle)
    expect(
      held(
        [
          ['We take the sum ', 72, 600, 10],
          ['∑', 152, 607.5, 10, 'CMEX10'],
          ['x', 157, 600, 10, MATH],
          [' as it is given to us here.', 162, 600, 10],
        ],
        ['Vorher ', ' danach.'],
      ),
    ).toEqual({ crops: 1, inks: [1] })
    expect(
      held(
        [
          ['We take the value ', 72, 600, 10],
          ['x', 162, 600, 10, MATH],
          [' of ', 167, 600, 10],
          ['y', 187, 600, 10, MATH],
          [' as it is given to us here.', 192, 600, 10],
        ],
        ['Vorher ', ' von ', ' danach.'],
      ),
    ).toEqual({ crops: 2, inks: [1, 1] })
    expect(
      held(
        [
          ['We take the whole of the value ', 72, 600, 10],
          ['x =', 227, 600, 10, MATH],
          ['y+z', 72, 588, 10, MATH],
          [' as it is given to us here.', 87, 588, 10],
        ],
        ['Vorher ', ' danach.'],
      ),
    ).toEqual({ crops: 2, inks: [1, 1] })
    expect(
      held(
        [['2', 191, 600, 12, 'CMBX12'], ['The Reading of a Paper', 211, 600, 12, 'CMBX12'], ...para(PROSE, 580)],
        ['Lesen'],
      ),
    ).toEqual({ crops: 1, inks: [1] })
  })
})
