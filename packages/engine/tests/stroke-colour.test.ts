// @vitest-environment node
// A stroke's own reading (ink.ts Shape): its colour as the page's operators set it, which is not its fill's (a frame's thin
// rules are stroked in the frame's colour, the text inside it filled in another), its width on the page, its cap and its dash,
// which tell where a rule's true edge lies (locate/group-boxes.ts).
import * as PL from '@cantoo/pdf-lib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import type { Doc } from '../src/doc.ts'
import { pageInk, type Shape } from '../src/ink.ts'
import { type RuleBox, type RuleGlyph, groupRulesOf } from '../src/locate/group-rules.ts'
import { paintsOf } from '../src/locate/locate.ts'
import { lineRulesOf } from '../src/own/own.ts'

const OPTIONS = { verbosity: 0, useSystemFonts: false, isEvalSupported: false, fontExtraProperties: true }

/** the page pageInk reads of a page of 300 by 300 whose content is `content`, as locate reads A's (`turned`, every path's
 *  shape) */
async function inkOf(
  content: string,
  states: Record<string, Record<string, number | string>> = {},
): Promise<{ shapes: Map<number, Shape>; boxes: ArrayLike<number> }> {
  const doc = await PL.PDFDocument.create()
  const page = doc.addPage([300, 300])
  page.node.set(PL.PDFName.of('Contents'), doc.context.register(doc.context.stream(content)))
  // (the graphics states the content sets by name, `/G gs`: an alpha, a blend mode)
  if (Object.keys(states).length)
    page.node.set(
      PL.PDFName.of('Resources'),
      doc.context.obj({
        ExtGState: Object.fromEntries(
          Object.entries(states).map(([k, v]) => [
            k,
            doc.context.obj(
              Object.fromEntries(Object.entries(v).map(([e, x]) => [e, typeof x === 'string' ? PL.PDFName.of(x) : x])),
            ),
          ]),
        ),
      }),
    )
  const bytes = new Uint8Array(await doc.save({ useObjectStreams: false }))
  const task = getDocument({ ...OPTIONS, data: bytes.slice() } as never)
  try {
    const pg = await (await task.promise).getPage(1)
    const ink = pageInk(
      OPS as never,
      (await pg.getOperatorList()) as never,
      pg.commonObjs as never,
      { rotate: 0, indices: true, turned: true, shapesAll: true } as never,
    ) as unknown as { shapes: Map<number, Shape>; boxes: ArrayLike<number> }
    return ink
  } finally {
    await task.destroy()
  }
}
/** the shapes a page of 300 by 300 whose content is `content` paints, in the order painted */
async function shapesOf(content: string): Promise<Shape[]> {
  const ink = await inkOf(content)
  return [...ink.shapes.entries()].sort((a, b) => a[0] - b[0]).map(([, s]) => s)
}
/** the colour and true extent locate reads of each path of such a page (locate.ts paintsOf), by box index */
async function paintsOn(content: string, states: Record<string, Record<string, number | string>> = {}) {
  const ink = await inkOf(content, states)
  const paints = paintsOf({ pages: [{}] } as unknown as Doc, { pages: [ink] as never }).get(1) ?? new Map()
  return { ink, paints }
}

describe('a stroke’s colour, width, cap and dash on its shape', () => {
  it('reads the stroking colour apart from the filling one', async () => {
    const [rule, fill, after] = await shapesOf(
      '1 0 0 RG 0 0 1 rg 0.4 w 10 10 m 100 10 l S 10 20 80 5 re f 0 g 10 30 m 100 30 l S',
    )
    expect(rule).toMatchObject({ stroke: true, fill: false, strokeColour: 0xff0000 })
    expect(rule!.width).toBeCloseTo(0.4, 5)
    // (a fill carries its fill's colour and no stroke's)
    expect(fill).toMatchObject({ fill: true, stroke: false, colour: 0x0000ff })
    expect(fill!.strokeColour).toBeUndefined()
    expect(fill!.width).toBeUndefined()
    // (the fill's colour set again leaves the stroke's as it was)
    expect(after).toMatchObject({ stroke: true, strokeColour: 0xff0000 })
  })
  it('reads a stroke of PDF’s default black, every colour space as RGB, and a stroke and fill each in its own', async () => {
    const [black, grey, both] = await shapesOf(
      '10 10 m 100 10 l S 0.5 G 10 20 m 100 20 l S 0 1 0 RG 1 1 0 rg 10 30 80 5 re B',
    )
    expect(black!.strokeColour).toBe(0)
    expect(grey!.strokeColour).toBe(0x808080)
    expect(both).toMatchObject({ stroke: true, fill: true, strokeColour: 0x00ff00, colour: 0xffff00 })
  })
  it('reads the width on the page, the cap where not butt and a dash, and gives each back at a restore', async () => {
    const [scaled, capped, dashed, restored] = await shapesOf(
      'q 2 0 0 2 0 0 cm 0.5 w 5 5 m 50 5 l S Q q 2 J 10 20 m 100 20 l S [2 1] 0 d 10 30 m 100 30 l S Q 10 40 m 100 40 l S',
    )
    expect(scaled!.width).toBeCloseTo(1, 5)
    expect(scaled!.cap).toBeUndefined()
    expect(capped!.cap).toBe(2)
    expect(dashed).toMatchObject({ cap: 2, dashed: true })
    expect(restored!.cap).toBeUndefined()
    expect(restored!.dashed).toBeUndefined()
    expect(restored!.width).toBeCloseTo(1, 5)
  })
})

describe('a rule’s colour is its stroke’s where it is stroked, its fill’s where it is filled', () => {
  // (a group's text, red, on baseline 120 from x 72: seven glyphs of 5)
  const glyphs: RuleGlyph[] = [...'garden!'].map((u, i) => ({
    u,
    page: 1,
    x0: 72 + 5 * i,
    x1: 77 + 5 * i,
    y: 120,
    size: 10,
    fill: 0xff0000,
  }))
  const qs = glyphs.map((_, i) => i)
  /** the lines read under the group off a page whose content is `content`: its one path a rule, as RuleBox reads it */
  const rulesOn = async (content: string) => {
    const { ink, paints } = await paintsOn(content)
    const b = ink.boxes
    const colour = paints.get(0)?.colour
    const box: RuleBox =
      colour !== undefined ? [1, b[0]!, b[1]!, b[2]!, b[3]!, colour] : [1, b[0]!, b[1]!, b[2]!, b[3]!]
    return groupRulesOf(new Map([['s1', qs]]), glyphs, [box])
  }
  it('`\\underline{\\textcolor{red}{…}}`: a black stroked line under red letters, its colour stated', async () => {
    // (pdfTeX's thin rule: a line 0.4 wide along its middle, 2.69 under the baseline, in the colour current outside the group)
    expect(await rulesOn('0 G 0 g 0.4 w 72 117.31 m 107 117.31 l S')).toEqual([['s1', [[2.69, 0.4]], 0]])
    // (its fill colour set otherwise: the stroke's colour is the line's)
    expect(await rulesOn('0 G 1 0 0 rg 0.4 w 72 117.31 m 107 117.31 l S')).toEqual([['s1', [[2.69, 0.4]], 0]])
  })
  it('`\\textcolor{red}{\\uline{…}}`: a red line under red letters, nothing more (drawn in its text’s red)', async () => {
    expect(await rulesOn('1 0 0 RG 1 0 0 rg 0.4 w 72 117.31 m 107 117.31 l S')).toEqual([['s1', [[2.69, 0.4]]]])
  })
  it('a rule filled (a thick one, pdfTeX’s `re f`): its fill’s colour, whatever the stroke’s', async () => {
    expect(await rulesOn('1 0 0 RG 0 g 72 116.81 35 1 re f')).toEqual([['s1', [[2.69, 1]], 0]])
  })
  it('a stroke’s true extent: its centre line widened by half its width, along by the cap where it is not butt', async () => {
    const level = (await paintsOn('1 0 0 RG 0.4 w 72 117.31 m 107 117.31 l S')).paints.get(0)
    expect(level).toMatchObject({ colour: 0xff0000, stroked: true })
    expect(level!.edge!.map((v: number) => Math.round(v * 1000) / 1000)).toEqual([72, 117.11, 107, 117.51])
    const upright = (await paintsOn('0.4 w 2 J 72 100 m 72 120 l S')).paints.get(0)
    expect(upright!.edge!.map((v: number) => Math.round(v * 1000) / 1000)).toEqual([71.8, 99.8, 72.2, 120.2])
    // (a dash, a slanted line: no edge)
    expect((await paintsOn('[2 1] 0 d 72 100 m 107 100 l S')).paints.get(0)?.edge).toBeUndefined()
    expect((await paintsOn('72 100 m 107 110 l S')).paints.get(0)?.edge).toBeUndefined()
  })
})

describe('a fill’s colour and a stroke’s true extent: the review of round fb2', () => {
  /** the paints locate reads of a page whose shapes are `shapes` (box index, shape) */
  const paintsOfShapes = (shapes: [number, Partial<Shape>][]) =>
    paintsOf({ pages: [{}] } as unknown as Doc, {
      pages: [
        { shapes: new Map(shapes.map(([b, sh]) => [b, { hw: 0.25, stroke: false, fill: false, ...sh }])) },
      ] as never,
    }).get(1) ?? new Map()
  it('a fill painted translucent (under an alpha below 1, a blend mode, a soft mask): no colour of the page’s', () => {
    const segs = Float32Array.from([10, 10, 50, 10, 50, 10, 50, 20, 50, 20, 10, 20, 10, 20, 10, 10])
    const paints = paintsOfShapes([
      [0, { segs, fill: true, colour: 0xffff00 }],
      [1, { segs, fill: true, colour: 0xffff00, opaque: true }],
    ])
    expect(paints.get(0)).toBeUndefined()
    expect(paints.get(1)).toEqual({ colour: 0xffff00 })
  })
  it('a stroke under a transform that scales across and along differently: its width not read, no edge', async () => {
    // (x scaled by 4: a level line keeps its 0.4, an upright one is 1.6 wide; one width does not state them)
    const scaled = await shapesOf('q 4 0 0 1 0 0 cm 0.4 w 10 100 m 30 100 l S Q')
    expect(scaled[0]!.width).toBeUndefined()
    expect((await paintsOn('q 4 0 0 1 0 0 cm 0.4 w 10 100 m 30 100 l S Q')).paints.get(0)?.edge).toBeUndefined()
    // (scaled alike across and along, or turned a quarter: its width read, its edge stated)
    expect((await shapesOf('q 2 0 0 2 0 0 cm 0.5 w 5 5 m 50 5 l S Q'))[0]!.width).toBeCloseTo(1, 5)
    const turned = (await paintsOn('q 0 1 -1 0 200 0 cm 0.4 w 10 100 m 30 100 l S Q')).paints.get(0)
    expect(turned?.edge?.map((v: number) => Math.round(v * 1000) / 1000)).toEqual([99.8, 10, 100.2, 30])
  })
  it('collinear pieces stroked at once with a gap between them: no edge; pieces that meet: one', async () => {
    expect((await paintsOn('0.4 w 72 100 m 80 100 l 90 100 m 107 100 l S')).paints.get(0)?.edge).toBeUndefined()
    const met = (await paintsOn('0.4 w 72 100 m 90 100 l 90 100 m 107 100 l S')).paints.get(0)
    expect(met?.edge?.map((v: number) => Math.round(v * 1000) / 1000)).toEqual([72, 99.8, 107, 100.2])
  })
})

describe('the cloud review of round fb2: a stroke a frame reads is painted opaque and normal', () => {
  // (a red frame of four rules round a word, 0.4 wide: TeX's \fcolorbox drawn as one stroked rectangle)
  const FRAME = '1 0 0 RG 0.4 w 70 95 60 20 re S'
  it('a frame stroked at an alpha of a half, or under a blend mode other than Normal: no paint of the page’s', async () => {
    expect((await paintsOn(FRAME)).paints.get(0)).toMatchObject({ colour: 0xff0000, stroked: true })
    expect((await paintsOn(`/G gs ${FRAME}`, { G: { CA: 0.5 } })).paints.get(0)).toBeUndefined()
    expect((await paintsOn(`/G gs ${FRAME}`, { G: { BM: 'Multiply' } })).paints.get(0)).toBeUndefined()
    // (the fill's alpha is not the stroke's: a stroke at 1 under a fill alpha of a half is read)
    expect((await paintsOn(`/G gs ${FRAME}`, { G: { ca: 0.5 } })).paints.get(0)).toMatchObject({ colour: 0xff0000 })
  })
  it('a stroke the ink cannot tell is opaque is not claimed', () => {
    const segs = Float32Array.from([70, 95, 130, 95, 130, 95, 130, 115, 130, 115, 70, 115, 70, 115, 70, 95])
    const shapes = new Map<number, Shape>([[0, { segs, hw: 0.25, stroke: true, fill: false, strokeColour: 0xff0000 }]])
    const paints = paintsOf({ pages: [{}] } as unknown as Doc, { pages: [{ shapes }] as never }).get(1) ?? new Map()
    expect(paints.get(0)).toBeUndefined()
  })
})

describe('the local review of the fix round: a rule the ink cannot paint again as it is, no rule of a line', () => {
  /** a page of ours, B as the ownership reads it (its boxes' paths, no shapes): black words on baseline 700 from x 72 and
   *  `rule` painted under them, with the graphics states it sets by name */
  async function lineOf(rule: string, states: Record<string, Record<string, number | string>> = {}) {
    const doc = await PL.PDFDocument.create()
    const page = doc.addPage([612, 792])
    page.node.setFontDictionary(PL.PDFName.of('F1'), (await doc.embedFont(PL.StandardFonts.Helvetica)).ref)
    page.node.set(
      PL.PDFName.of('Resources'),
      doc.context.obj({
        Font: page.node.Resources()!.get(PL.PDFName.of('Font'))!,
        ExtGState: Object.fromEntries(
          Object.entries(states).map(([k, v]) => [
            k,
            doc.context.obj(
              Object.fromEntries(Object.entries(v).map(([e, x]) => [e, typeof x === 'string' ? PL.PDFName.of(x) : x])),
            ),
          ]),
        ),
      }),
    )
    page.node.set(
      PL.PDFName.of('Contents'),
      doc.context.register(doc.context.stream(`0 g BT /F1 10 Tf 72 700 Td (Words of ours here) Tj ET ${rule}`)),
    )
    const bytes = new Uint8Array(await doc.save({ useObjectStreams: false }))
    const task = getDocument({ ...OPTIONS, data: bytes.slice() } as never)
    try {
      const pg = await (await task.promise).getPage(1)
      return pageInk(
        OPS as never,
        (await pg.getOperatorList()) as never,
        pg.commonObjs as never,
        { rotate: 0, indices: true, turned: true, forms: true, shapes: false } as never,
      ) as unknown as {
        glyphs: { u?: string; x0: number; x1: number; y: number; size: number; fill?: number }[]
        boxes: number[]
        paths: number[]
        boxForms?: number[]
        unrepaintable?: Set<number>
      }
    } finally {
      await task.destroy()
    }
  }
  /** the rules the words' unit claims (own.ts lineRulesOf, erased with them) and the line its group of every word is stated
   *  (group-rules.ts groupRulesOf, off the claimed boxes and the colours locate reads of them) */
  async function claimedAndStated(rule: string, states: Record<string, Record<string, number | string>> = {}) {
    const ink = await lineOf(rule, states)
    const page = { ...ink, glyphs: ink.glyphs as never, forms: ink.boxForms }
    const claimed = lineRulesOf(
      [page],
      ink.glyphs.map((_, g) => [1, g] as [number, number]),
      ink.paths.map((_, b) => [1, b] as [number, number]),
    ).rules
    const paints = (await paintsOn(rule, states)).paints
    const glyphs: RuleGlyph[] = ink.glyphs.map((g) => ({ ...g, u: g.u ?? '', page: 1, fill: g.fill ?? 0 }))
    const boxes: RuleBox[] = claimed.map(([, b]) => {
      const B = ink.boxes,
        c = paints.get(b)?.colour
      return c !== undefined
        ? [1, B[4 * b]!, B[4 * b + 1]!, B[4 * b + 2]!, B[4 * b + 3]!, c]
        : [1, B[4 * b]!, B[4 * b + 1]!, B[4 * b + 2]!, B[4 * b + 3]!]
    })
    const stated = groupRulesOf(new Map([['s1', glyphs.map((_, q) => q)]]), glyphs, boxes)
    return { claimed: claimed.map(([, b]) => b), stated }
  }
  // (a red line 0.4 wide, 2.69 under the words' baseline, along them: Helvetica's 84.73 at 10)
  const RED = '1 0 0 RG 0.4 w 72 697.31 m 156.73 697.31 l S'
  it('an opaque red line under black words: claimed with them, stated in its red', async () => {
    const { claimed, stated } = await claimedAndStated(RED)
    expect(claimed).toEqual([0])
    expect(stated.map(([, , c]) => c)).toEqual([0xff0000])
  })
  it('the same line stroked translucent or under a blend mode: no rule of the line, the page’s ink, no line stated', async () => {
    for (const G of [{ CA: 0.5 }, { BM: 'Multiply' }] as Record<string, number | string>[]) {
      const { claimed, stated } = await claimedAndStated(`/G gs ${RED}`, { G })
      expect(claimed).toEqual([])
      expect(stated).toEqual([])
    }
  })
  it('a line filled translucent (`re f` under an alpha of a half): the same', async () => {
    const { claimed, stated } = await claimedAndStated('/G gs 1 0 0 rg 72 697.11 84.73 0.4 re f', { G: { ca: 0.5 } })
    expect(claimed).toEqual([])
    expect(stated).toEqual([])
  })
})
