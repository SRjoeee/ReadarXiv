// @vitest-environment node
import * as PL from '@cantoo/pdf-lib'
import { alignOf, wrapOf } from '@readarxiv/engine'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { deflate, DOCUMENT_OPTIONS, inflate, pixelsApart, renderPage } from './helpers/ocg-pdfs'

// A figure two pages paint is one form XObject (pdfTeX writes a file included twice once). The reader turns a page's groups off
// in one configuration of the whole document (packages/reader/src/compose/groups.ts), so a group written in such a form hid the
// other page's text too, where no translation stands for it: 2608.01260v2's figure on its page 8, painted again on page 17,
// whose panel titles went with page 8's. A group is written only in a form its own page alone leads to.

interface PageOf {
  /** its resources but its font, what it paints at its foot, its annotations; `set`, entries of its dictionary written last */
  res: Record<string, unknown>
  paint: string
  annots?: PL.PDFRef[]
  set?: (page: PL.PDFRef) => Record<string, PL.PDFRef | never[]>
}
type Make = (dict: object, stream?: string, res?: Record<string, unknown>) => PL.PDFRef
const FORM = { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 400, 100] }
const FIGURE = 'BT /F1 20 Tf 10 10 Td (Performance drop) Tj ET'
const painted = (Fm: PL.PDFRef): PageOf => ({ res: { XObject: { Fm } }, paint: '/Fm Do' })

/** a document of `pages`, each with a line of its own; `make` gives an object, a stream with its resources where it has one */
async function documentOf(pages: (make: Make) => PageOf[]) {
  const doc = await PL.PDFDocument.create(),
    ctx = doc.context
  const Font = { F1: ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' })) }
  const make: Make = (dict, stream, res) =>
    ctx.register(
      stream === undefined
        ? ctx.obj({ ...dict } as never)
        : ctx.stream(stream, { ...dict, Resources: { Font, ...res } } as never),
    )
  for (const { res, paint, annots, set } of pages(make)) {
    const { node, ref } = doc.addPage([612, 792])
    node.set(PL.PDFName.of('Resources'), ctx.obj({ Font, ...res } as never))
    const content = `BT /F1 12 Tf 72 700 Td (A line) Tj ET q 1 0 0 1 72 300 cm ${paint} Q`
    node.set(PL.PDFName.of('Contents'), ctx.register(ctx.stream(content)))
    if (annots) node.set(PL.PDFName.of('Annots'), ctx.obj(annots))
    for (const [k, v] of Object.entries(set?.(ref) ?? {})) node.set(PL.PDFName.of(k), ctx.obj(v as never))
  }
  return new Uint8Array(await doc.save({ useObjectStreams: false }))
}

/** the pages `planned` wrapped, page p's line the group `u<p>` and its figure's text `f<p>` */
async function wrapPages(bytes: Uint8Array, planned: number[], figure = true) {
  const task = getDocument({ ...DOCUMENT_OPTIONS, data: bytes.slice() } as never)
  const doc = await task.promise
  const plans = new Map()
  for (const p of planned) {
    const facts = alignOf(OPS, await (await doc.getPage(p)).getOperatorList())
    const shows = new Map(facts.codes.map((codes, n) => [n, codes.map(() => (n ? (figure ? `f${p}` : null) : `u${p}`))]))
    plans.set(p, { facts, shows, paths: new Map() })
  }
  await task.destroy()
  const made = await wrapOf(bytes, plans, { PL: PL as never, deflate, inflate })
  if ('refused' in made) throw new Error(made.why)
  return made
}
/** the pixels of page p that change when page `of`'s groups go off */
const changed = async (bytes: Uint8Array, p: number, of: number) =>
  pixelsApart(
    await renderPage(bytes, p),
    await renderPage(bytes, p, { off: (name) => name === `axt:u${of}` || name === `axt:f${of}` }),
  )

describe('a form two pages lead to', () => {
  const both = [[1], [2], [1, 2]]
  const cases: [string, number[][], (make: Make) => PageOf[]][] = [
    [
      'painted by both',
      both,
      (make) => {
        const figure = painted(make(FORM, FIGURE))
        return [figure, figure]
      },
    ],
    [
      'inside a form both paint',
      both,
      (make) => {
        const outer = painted(make(FORM, '/In Do', { XObject: { In: make(FORM, FIGURE) } }))
        return [outer, outer]
      },
    ],
    [
      'inside a form of each page',
      both,
      (make) => {
        const XObject = { In: make(FORM, FIGURE) }
        return [painted(make(FORM, '/In Do', { XObject })), painted(make(FORM, '/In Do', { XObject }))]
      },
    ],
    [
      "in the other page's pattern",
      [[1]],
      (make) => {
        const In = make(FORM, FIGURE)
        const cell = { PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 400, 100], XStep: 400, YStep: 100 }
        const P1 = make(cell, '/In Do', { XObject: { In } })
        return [painted(In), { res: { Pattern: { P1 } }, paint: '/Pattern cs /P1 scn 0 0 400 200 re f' }]
      },
    ],
    [
      "the appearance of the other page's annotation",
      [[1]],
      (make) => {
        const N = make(FORM, FIGURE)
        const stamp = make({ Type: 'Annot', Subtype: 'Stamp', Rect: [72, 300, 472, 400], F: 4, AP: { N } })
        return [painted(N), { res: {}, paint: '', annots: [stamp] }]
      },
    ],
    [
      "the other page's contents",
      [[1]],
      (make) => {
        const Contents = make(FORM, FIGURE)
        return [painted(Contents), { res: {}, paint: '', set: () => ({ Contents }) }]
      },
    ],
  ]
  for (const [name, plans, pages] of cases)
    for (const planned of plans)
      it(`${name}: no page's groups change the other (planned: ${planned.join(' and ')})`, async () => {
        const made = await wrapPages(await documentOf(pages), planned)
        for (const p of planned) {
          expect(await changed(made.bytes, 3 - p, p)).toBe(0)
          // (the page is wrapped, its line hidden with it; the figure's text is the original's)
          expect(await changed(made.bytes, p, p)).toBeGreaterThan(0)
          expect(made.pages.get(p)).toMatchObject({ ok: true, forms: 0 })
          expect(made.pages.get(p)?.figureWhy).toEqual(new Map([[`f${p}`, 'shared']]))
        }
      })

  it('the control: a form of one page is wrapped, beside another of the same text', async () => {
    const made = await wrapPages(
      await documentOf((make) => [painted(make(FORM, FIGURE)), painted(make(FORM, FIGURE))]),
      [1, 2],
    )
    for (const p of [1, 2]) {
      expect(await changed(made.bytes, 3 - p, p)).toBe(0)
      expect(made.pages.get(p)).toMatchObject({ ok: true, forms: 1 })
      expect(made.pages.get(p)?.figureWhy).toEqual(new Map())
    }
  })

  // (a page whose resources are no dictionary, and one that is its own parent: what two pages lead to is not told, so every
  // figure's text stays the original's, and the pages' own text is wrapped as ever; asked for figures alone)
  const broken: [string, PageOf['set']][] = [
    ['resources that are a list', () => ({ Resources: [] })],
    ['itself for a parent', (Parent) => ({ Parent })],
  ]
  for (const [name, set] of broken)
    for (const figure of [true, false])
      it(`a page with ${name} costs the paper its figures at most (${figure ? 'figures' : 'text alone'})`, async () => {
        const bytes = await documentOf((make) => [painted(make(FORM, FIGURE)), { res: {}, paint: '', set }])
        const made = await wrapPages(bytes, [1], figure)
        expect(made.pages.get(1)).toMatchObject({ ok: true, forms: 0, names: new Set(['u1']) })
        expect(made.pages.get(1)?.figureWhy).toEqual(new Map(figure ? [['f1', 'bounds']] : []))
      })
})
