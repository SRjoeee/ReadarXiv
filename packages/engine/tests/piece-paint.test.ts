// @vitest-environment node
// What TeX painted for a piece is the piece's ink, whatever PDF.js reads it as: a path, an image, and glyphs it gives as a box —
// a word filled by a shading (its glyphs a clip, `7 Tr`, the colour painted through them), a glyph set turned. A shading painted
// into no glyph is a ground: the file states nothing of whose it is, so it is no piece's ink, no evidence that a piece set any,
// and it numbers no image of the page.
//
// 2612.29408v1's abstract stayed English whole: the paper's name in it is set so (its \project: the word a clip inside a form,
// a TikZ shading painted through it), its ink read as none. The cases about grounds are the plan's review's (a shading laid
// under the word, a decoration by it, a page's ground before everything), each here on pages of our own: arXiv's page and the
// marked one painted alike, through the readings the prepare makes of both.
import { deflateSync, inflateSync } from 'node:zlib'
import * as PL from '@cantoo/pdf-lib'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { align } from '../src/align/align.ts'
import { inkBoxOf } from '../src/doc.ts'
import { pageInk } from '../src/ink.ts'
import { followsOf } from '../src/marks/marks.ts'
import { ownOf } from '../src/own/own.ts'
import { readPdf } from '../src/read.ts'
import { alignOf } from '../src/remove.ts'
import { wrap, wrapPageOf } from '../src/wrap/wrap.ts'

const OPTIONS = { verbosity: 0, useSystemFonts: false, isEvalSupported: false, fontExtraProperties: true }
const deflate = (b: Uint8Array) => new Uint8Array(deflateSync(b, { level: 6 }))
const inflate = (b: Uint8Array, limit: number) => new Uint8Array(inflateSync(b, { maxOutputLength: limit + 1 }))
/** a point of the marked compile */
const at = (name: string) => `/axt-${name} ri `
const say = (x: number, s: string) => `BT /F1 10 Tf 1 0 0 1 ${x} 700 Tm (${s}) Tj ET `
/** the word as the paper sets it: a form whose glyphs are the clip its shading is painted through (Fm); `more` painted by it */
const WORD = 'q 1 0 0 1 120 700 cm /Fm Do Q '
/** a shading through a rectangle of the page, no glyph in its clip */
const ground = (x: number, y: number, w: number, h: number) => `q ${x} ${y} ${w} ${h} re W n /GR sh Q `

/** a page's bytes: `content` its stream; F1 Helvetica, Fm the word's form, Im an image, GR a shading */
async function pdfOf(content: string): Promise<Uint8Array> {
  const doc = await PL.PDFDocument.create()
  const page = doc.addPage([612, 792])
  const { context: ctx } = doc
  const font = (await doc.embedFont(PL.StandardFonts.Helvetica)).ref
  const shading = ctx.register(
    ctx.obj({
      ShadingType: 2,
      ColorSpace: 'DeviceRGB',
      Coords: [0, 0, 612, 0],
      Extend: [true, true],
      Function: { FunctionType: 2, Domain: [0, 1], C0: [1, 0.6, 0.2], C1: [0.8, 0.2, 0.5], N: 1 },
    }),
  )
  const form = (stream: string, resources: Record<string, unknown>) =>
    ctx.register(
      ctx.stream(stream, { Type: 'XObject', Subtype: 'Form', BBox: [0, -3, 60, 9], Resources: resources as never }),
    )
  const sh = form('/GR sh', { Shading: { GR: shading } })
  const fm = form('q BT /F1 10 Tf 7 Tr (Brand) Tj ET q /Sh Do Q Q', { Font: { F1: font }, XObject: { Sh: sh } })
  const im = ctx.register(
    ctx.stream(new Uint8Array([10, 20, 30]), {
      Type: 'XObject',
      Subtype: 'Image',
      Width: 1,
      Height: 1,
      ColorSpace: 'DeviceRGB',
      BitsPerComponent: 8,
    }),
  )
  // (Fi a font whose codes 128 and 167 are signs of its own, named for what they show; 65 an A)
  const icons = ctx.register(
    ctx.obj({
      Type: 'Font',
      Subtype: 'Type1',
      BaseFont: 'Helvetica',
      Encoding: { Type: 'Encoding', Differences: [65, 'A', 128, 'globe', 167, 'github'] },
    }),
  )
  page.node.set(
    PL.PDFName.of('Resources'),
    ctx.obj({ Font: { F1: font, Fi: icons }, XObject: { Fm: fm, Im: im }, Shading: { GR: shading } }),
  )
  page.node.set(PL.PDFName.of('Contents'), ctx.register(ctx.stream(content)))
  return new Uint8Array(await doc.save({ useObjectStreams: false }))
}

const read = async (bytes: Uint8Array) =>
  readPdf(pdfjs as never, bytes, {
    options: OPTIONS,
    turned: true,
    mapped: true,
    forms: true,
    extra: () => null,
  } as never)

const para = (pieces: unknown[]) => ({ file: null, kind: 'para', start: 0, end: 0, pieces })
const UNITS = [
  para([
    { t: 'text', s: 'Ours ' },
    { t: 'ph', src: '\\brand' },
    { t: 'text', s: ', next.' },
  ]),
]

/** the piece's claim on the marked page, its boxes' partners on arXiv's, and the wrap of arXiv's page with them its group:
 *  `piece` what the page paints for it, `first` what it paints before everything, `closed` the piece's closing mark set too */
async function made(piece: string, { first = '', closed = false, after = '' } = {}) {
  const body = (marked: boolean) => {
    const m = (name: string) => (marked ? at(name) : '')
    return `${first}${m('0s')}${say(72, 'Ours')}${m('p0.1a')}${piece}${closed ? m('p0.1b') : ''}${say(152, ', next.')}${m('0e')}${after}`
  }
  const bytesA = await pdfOf(body(false))
  const [A, B] = [await read(bytesA), await read(await pdfOf(body(true)))]
  const b = B.pages[0]!.raw!,
    a = A.pages[0]!.raw!
  const names = new Set(b.points.map((x) => x.name))
  const own = ownOf([{ ...b, paths: b.paths ?? [], view: [0, 0, 612, 792] }] as never, {
    units: UNITS as never,
    follows: followsOf(UNITS as never, names),
    turned: true,
  })
  const mine = own.boxes[0]!.map((g, x) => (g === 'u0.p' ? x : -1)).filter((x) => x >= 0)
  const m = align(B.doc, A.doc)
  const partners = mine.map((x) => (m.boxPage[0]![x] === 1 ? m.boxIndex[0]![x]! : -1))
  const box = (i: number) => [...a.boxes.slice(4 * i, 4 * i + 4)].map((v) => Math.round(v))
  // (arXiv's page wrapped, the piece's boxes its group's)
  const task = pdfjs.getDocument({ ...OPTIONS, data: bytesA.slice() })
  const facts = alignOf(pdfjs.OPS as never, (await (await (await task.promise).getPage(1)).getOperatorList()) as never)
  await task.destroy()
  const none = (l: ArrayLike<unknown>) => Array.from(l, () => null)
  const groups = {
    glyphs: none(a.glyphs),
    boxes: Array.from(a.paths ?? [], (_, i) => (partners.includes(i) ? '0.1.e' : null)),
    turned: none(a.turned ?? []),
  }
  const wrapped = (await wrap(
    bytesA,
    { groups: [groups], figureGroups: new Set() } as never,
    [wrapPageOf({ ...A.pages[0]!, extra: facts } as never)],
    { PL: PL as never, deflate, inflate },
  )) as unknown as { pages: Map<number, { ok: boolean; why?: string }>; groups: Set<string>; lost: Set<string> }
  return {
    lost: own.units.get(0)?.unhidden ?? null,
    ink: partners.map((i) => (i < 0 ? null : box(i))),
    page: wrapped.pages?.get(1),
    hidden: wrapped.groups?.has('0.1.e') ?? false,
    lostGroups: [...(wrapped.lost ?? [])],
  }
}

/** the word's box: its glyphs' band (Helvetica's 0.718 up, its 0.207 down at 10 pt), cut to its form's */
const WORD_BOX = [120, 698, 147, 707]

describe('a shading painted into a word’s glyphs is the word’s ink', () => {
  it('the word alone: its box the piece’s, its partner arXiv’s, the page wrapped with it hidden', async () => {
    const r = await made(WORD)
    expect(r.ink).toEqual([WORD_BOX])
    expect(r).toMatchObject({ page: { ok: true }, hidden: true, lost: null })
  })
  it('one glyph less in the clip, one box: the box is the glyphs’, not the form’s', async () => {
    expect((await made(WORD, { closed: true })).ink).toEqual([WORD_BOX])
  })
})

describe('a shading painted into no glyph is no piece’s ink', () => {
  it('left: a ground from under the word before to past the word: it stays, the word alone moves', async () => {
    const r = await made(ground(79, 698, 97, 14) + WORD)
    expect(r.ink).toEqual([WORD_BOX])
    expect(r).toMatchObject({ page: { ok: true }, hidden: true })
  })
  it('dec: a decoration under the word stays', async () => {
    expect((await made(ground(120, 697, 48, 1) + WORD)).ink).toEqual([WORD_BOX])
  })
  it('under: a ground the column wide, the word on it: the word is found all the same', async () => {
    const r = await made(ground(79, 698, 413, 14) + WORD)
    expect(r.ink).toEqual([WORD_BOX])
    expect(r).toMatchObject({ page: { ok: true }, hidden: true, lost: null })
  })
  for (const [name, painted] of [
    ['alone: a decoration and no word', ground(120, 697, 48, 1)],
    ['line: a line past the piece', ground(120, 698, 86, 1)],
    ['inside: a ground the column wide', ground(79, 698, 413, 14)],
    ['framed: a ground near the page’s size', ground(5, 5, 600, 780)],
  ] as const)
    it(`${name}: the piece has no ink`, async () => {
      expect((await made(painted)).ink).toEqual([])
      expect((await made(painted, { closed: true })).ink).toEqual([])
    })
  it('back: a page’s ground under no clip, before everything: the word is found and hidden', async () => {
    const r = await made(WORD, { first: '/GR sh ' })
    expect(r.ink).toEqual([WORD_BOX])
    expect(r).toMatchObject({ page: { ok: true }, hidden: true, lostGroups: [] })
  })
  it('an image after a page’s ground and a word keeps its own place', async () => {
    const r = await made('q 10 0 0 10 120 698 cm /Im Do Q ', {
      first: `/GR sh ${ground(300, 300, 9, 9)}`,
      closed: true,
    })
    expect(r.ink).toEqual([[120, 698, 130, 708]])
    expect(r).toMatchObject({ page: { ok: true }, hidden: true, lostGroups: [] })
  })
  it('one shading through the glyphs of two pieces is neither’s', async () => {
    const both = (mark: string) =>
      `q BT /F1 10 Tf 7 Tr 1 0 0 1 120 700 Tm (Br) Tj ET ${mark}BT 1 0 0 1 132 700 Tm (and) Tj ET /GR sh Q `
    // (a mark of the compile's own between the two, as a second piece's opening is)
    expect((await made(both(at('p0.1b')))).ink).toEqual([])
    expect((await made(both(''))).ink).toHaveLength(1)
  })
})

describe('a glyph not set level is its piece’s ink', () => {
  for (const [how, m] of [
    ['turned', '0 1 -1 0'],
    ['mirrored (a reversed arrow over a letter, 2509.02485v2)', '-1 0 0 1'],
  ])
    it(`a sign ${how} before a piece’s level letters: both are the piece’s, and hidden with it`, async () => {
      const r = await made(`BT /F1 10 Tf ${m} 130 700 Tm (X) Tj 1 0 0 1 132 698 Tm (W) Tj ET `, { closed: true })
      expect(r.ink).toHaveLength(1)
      expect(r.ink[0]).not.toBeNull()
      expect(r).toMatchObject({ page: { ok: true }, hidden: true, lostGroups: [] })
    })
})

describe('a piece’s painted ink is as tall as its glyphs’ own', () => {
  const { OPS } = pdfjs
  const near = (got: ArrayLike<number>, want: number[]) =>
    expect(Array.from(got, (v) => Math.round(v * 1e4) / 1e4)).toEqual(want)
  /** a page of one "n" of size 10, its outline 0.05 to 0.45 across and 0 to `up` up, its face's band 0.9 up and 0.4 down */
  const inkOf = (ops: [number, unknown][], up = 0.6) => {
    const font = { loadedName: 'f', name: 'F', ascent: 0.9, descent: -0.4, fontMatrix: [0.001, 0, 0, 0.001, 0, 0] }
    const path = { path: new Float32Array([0, 0.05, 0, 1, 0.45, 0, 1, 0.45, up, 4]) }
    const objs = { has: () => true, get: (id: string) => (id.includes('_path_') ? path : font) }
    const list = { fnArray: ops.map((x) => x[0]), argsArray: ops.map((x) => x[1]) }
    return pageInk(OPS as never, list as never, objs as never, { rotate: 0, indices: true, turned: true })
  }
  const n = [[{ unicode: 'n', fontChar: 'n', width: 500 }]]
  const set = (m: number[], before: [number, unknown][] = [], up?: number) => {
    const ink = inkOf(
      [
        ...before,
        [OPS.transform!, m],
        [OPS.beginText!, null],
        [OPS.setFont!, ['f', 10]],
        [OPS.showText!, n],
        [OPS.endText!, null],
      ],
      up,
    )
    expect([...(ink.paths ?? [])]).toEqual([-4])
    return inkBoxOf(ink, 0)
  }
  // (2608.17790v1's Koszul dual, a "!" turned over and raised over a word: its box its face's band, the feet of the line above in it)
  it('a glyph set turned or mirrored: its advance across, its outline up and down, not its face’s band', () => {
    near(set([-1, 0, 0, -1, 104, 210]), [99, 204, 104, 210])
    near(set([-1, 0, 0, 1, 104, 210]), [99, 210, 104, 216])
  })
  it('no more of it than its clip shows, and an outline past its face’s band whole', () => {
    const clip: [number, unknown][] = [
      [OPS.clip!, null],
      [OPS.constructPath!, [OPS.endPath, [null], new Float32Array([90, 206, 110, 230])]],
    ]
    near(set([-1, 0, 0, -1, 104, 210], clip), [99, 206, 104, 210])
    near(set([-1, 0, 0, -1, 104, 210], [], 1.2), [99, 198, 104, 210])
  })
  it('a path, an image, a glyph read without its own ink: their boxes', () => {
    expect(inkBoxOf({ boxes: [0, 0, 1, 1, 5, 5, 9, 9] }, 1)).toEqual([5, 5, 9, 9])
  })
  it('a word filled by a shading: its glyphs’ outlines, not their face’s band', () => {
    const ink = inkOf([
      [OPS.beginText!, null],
      [OPS.setFont!, ['f', 10]],
      [OPS.setTextRenderingMode!, [7]],
      [OPS.moveText!, [100, 200]],
      [OPS.showText!, n],
      [OPS.endText!, null],
      [OPS.shadingFill!, ['s']],
    ])
    expect([...(ink.paths ?? [])]).toEqual([-6])
    near(ink.boxes, [100, 200, 105, 206])
  })
})

describe('what a font says of a glyph’s own code, read from the page', () => {
  const shown = async (content: string) => {
    const pg = (await read(await pdfOf(content))).doc.pages[0]!
    return [...pg.glyphs, ...(pg.turned ?? [])].map((g) => [g.u, g.nu])
  }
  it('two signs their font names for what they show are no letters of its text, level or turned; its A is one', async () => {
    const text = '(A\\200\\247) Tj'
    const want = [
      ['A', undefined],
      ['\u0080', 'other'],
      ['§', 'other'],
    ]
    expect(await shown(`BT /Fi 10 Tf 1 0 0 1 72 700 Tm ${text} ET`)).toEqual(want)
    expect(await shown(`BT /Fi 10 Tf 0 1 -1 0 72 700 Tm ${text} ET`)).toEqual(want)
  })
  it('a word shown twice as written is read twice alike (PDF.js gives both shows one list of glyphs)', async () => {
    const twice = await shown(`${say(72, 'Agent')}${say(152, 'Agent')}`)
    expect(twice).toEqual([...'AgentAgent'].map((u) => [u, undefined]))
    const icon = 'BT /Fi 10 Tf 1 0 0 1 72 600 Tm (\\247) Tj ET '
    expect(await shown(icon + icon)).toEqual([
      ['§', 'other'],
      ['§', 'other'],
    ])
  })
})
