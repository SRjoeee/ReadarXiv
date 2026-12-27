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
const CELL = { PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 400, 100], XStep: 400, YStep: 100 }
const PATTERN = '/Pattern cs /P1 scn 0 0 400 200 re f'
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

/** the pages `planned` wrapped, page p's line the group `u<p>`, each show after it the group `form` gives (its figure's `f<p>`) */
async function wrapPages(bytes: Uint8Array, planned: number[], form: (p: number, n: number) => string | null | undefined = (p) => `f${p}`) {
  const task = getDocument({ ...DOCUMENT_OPTIONS, data: bytes.slice() } as never)
  const doc = await task.promise
  const plans = new Map()
  for (const p of planned) {
    const facts = alignOf(OPS, await (await doc.getPage(p)).getOperatorList())
    const shows = new Map(facts.codes.map((codes, n) => [n, codes.map(() => (n ? form(p, n) : `u${p}`))]))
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
        const P1 = make(CELL, '/In Do', { XObject: { In } })
        return [painted(In), { res: { Pattern: { P1 } }, paint: PATTERN }]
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
        const made = await wrapPages(bytes, [1], (p) => (figure ? `f${p}` : null))
        expect(made.pages.get(1)).toMatchObject({ ok: true, forms: 0, names: new Set(['u1']) })
        expect(made.pages.get(1)?.figureWhy).toEqual(new Map(figure ? [['f1', 'bounds']] : []))
      })
})

// A paper's own text in a form with other ink: a paper bound into another file (its whole page one form), a boxed passage made a
// form of its own. The page was refused whole, `a form partly owned`, though the form is written as a figure's is
describe("a form that holds units' text beside other ink", () => {
  const line = (x: number, y: number, text: string) => `BT /F1 20 Tf ${x} ${y} Td (${text}) Tj ET`
  const BODY = `${line(10, 60, 'First unit')} ${line(10, 35, 'Second unit')} ${line(10, 10, 'no unit')}`
  const texts = (p: number, n: number) => ['a', 'b', null][(n - 1) % 3] && `u${p}${['a', 'b'][(n - 1) % 3]}`
  const off = (bytes: Uint8Array, p: number, ...names: string[]) =>
    renderPage(bytes, p, { off: (name) => names.includes(name) })
  /** page 1 with these lines of its form alone, no group: what the page with the others' groups off must show */
  const left = async (...lines: string[]) =>
    renderPage(await documentOf((make) => [painted(make(FORM, lines.join(' ')))]), 1)

  it('is wrapped, each unit its own ink and no other', async () => {
    const bytes = await documentOf((make) => [painted(make(FORM, BODY))])
    const made = await wrapPages(bytes, [1], texts)
    expect(made.pages.get(1)).toMatchObject({ ok: true, forms: 1, names: new Set(['u1', 'u1a', 'u1b']) })
    expect(pixelsApart(await renderPage(bytes, 1), await renderPage(made.bytes, 1))).toBe(0)
    const none = line(10, 10, 'no unit')
    expect(pixelsApart(await off(made.bytes, 1, 'axt:u1a'), await left(line(10, 35, 'Second unit'), none))).toBe(0)
    expect(pixelsApart(await off(made.bytes, 1, 'axt:u1a', 'axt:u1b'), await left(none))).toBe(0)
  })
  it("is wrapped with a figure's text and a picture in it, each its own", async () => {
    const picture = '0.5 g 300 10 40 40 re f'
    const bytes = await documentOf((make) => [painted(make(FORM, `${BODY} ${picture}`))])
    const made = await wrapPages(bytes, [1], (p, n) => (n === 3 ? `f${p}` : texts(p, n)))
    expect(made.pages.get(1)).toMatchObject({ ok: true, forms: 1 })
    expect(made.pages.get(1)?.figureWhy).toEqual(new Map())
    expect(pixelsApart(await off(made.bytes, 1, 'axt:u1a', 'axt:u1b', 'axt:f1'), await left(picture))).toBe(0)
  })
  it('in a form inside a form, written in the one that shows it', async () => {
    const bytes = await documentOf((make) => [painted(make(FORM, '/In Do', { XObject: { In: make(FORM, BODY) } }))])
    const made = await wrapPages(bytes, [1], texts)
    expect(made.pages.get(1)).toMatchObject({ ok: true, forms: 1 })
    expect(pixelsApart(await off(made.bytes, 1, 'axt:u1a', 'axt:u1b'), await left(line(10, 10, 'no unit')))).toBe(0)
  })
  // (a group in such a form hides ink where no translation stands: the page is the original's, as it was)
  const kept: [string, (make: Make) => PageOf[]][] = [
    ['painted by two pages', (make) => [make(FORM, BODY)].flatMap((form) => [painted(form), painted(form)])],
    [
      'painted twice on its page',
      (make) => [{ ...painted(make(FORM, BODY)), paint: '/Fm Do 1 0 0 1 0 200 cm /Fm Do' }],
    ],
    [
      'inside a form painted twice',
      (make) => {
        const outer = make(FORM, '/In Do', { XObject: { In: make(FORM, BODY) } })
        return [{ ...painted(outer), paint: '/Fm Do 1 0 0 1 0 200 cm /Fm Do' }]
      },
    ],
    [
      'beside a page the document cannot tell the forms of',
      (make) => [painted(make(FORM, BODY)), { res: {}, paint: '', set: () => ({ Resources: [] }) }],
    ],
  ]
  for (const [name, pages] of kept)
    it(`${name}: the page is the original's`, async () => {
      const made = await wrapPages(await documentOf(pages), [1], texts)
      expect(made.pages.get(1)).toMatchObject({ ok: false })
      expect(made.groups.size).toBe(0)
    })
  // (a second way to the form that its page's own operators do not take: the walk meets one Do, and the ink stands in two places)
  const again: [string, (make: Make, form: PL.PDFRef) => PageOf][] = [
    [
      'a soft mask',
      (make, G) => ({
        res: { ExtGState: { Mask: make({ Type: 'ExtGState', SMask: { S: 'Alpha', G } }) } },
        paint: '/Mask gs 0 0 400 100 re f',
      }),
    ],
    [
      'a pattern',
      (make, In) => ({ res: { Pattern: { P1: make(CELL, '/In Do', { XObject: { In } }) } }, paint: PATTERN }),
    ],
    [
      "a form of a pattern's",
      (make, In) => {
        const Out = make(FORM, '/In Do', { XObject: { In } })
        return { res: { Pattern: { P1: make(CELL, '/Out Do', { XObject: { Out } }) } }, paint: PATTERN }
      },
    ],
    [
      'a Type 3 glyph',
      (make, In) => {
        const glyphs = { Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 400, 100], FontMatrix: [0.001, 0, 0, 0.001, 0, 0] }
        const codes = { FirstChar: 65, LastChar: 65, Widths: [400], Encoding: { Type: 'Encoding', Differences: [65, 'A'] } }
        const T3 = make({ ...glyphs, ...codes, CharProcs: { A: make({}, '400 0 d0 /In Do') }, Resources: { XObject: { In } } })
        const Aux = make(FORM, 'BT /T3 1000 Tf (A) Tj ET', { Font: { T3 } })
        return { res: { XObject: { Aux } }, paint: '/Aux Do' }
      },
    ],
  ]
  for (const [name, use] of again) {
    /** the form painted once at its place, and 100 up by `use`: the same object, or (`apart`) another of the same stream */
    const document = (apart: boolean) =>
      documentOf((make) => {
        const group = { ...FORM, Group: { S: 'Transparency', CS: 'DeviceRGB', I: true } }
        const Fm = make(group, BODY),
          { res, paint } = use(make, apart ? make(group, BODY) : Fm)
        const XObject = { Fm, ...(res.XObject as object | undefined) }
        return [{ res: { ...res, XObject }, paint: `/Fm Do 1 0 0 1 0 100 cm ${paint}` }]
      })
    const unit = (p: number, n: number) => (n < 4 ? texts(p, n) : null)
    const figure = (p: number, n: number) => (n === 1 ? `f${p}` : null)
    it(`painted once and by ${name} of its page: the page is the original's, a figure's text alone left out`, async () => {
      expect((await wrapPages(await document(false), [1], unit)).pages.get(1)).toMatchObject({ ok: false })
      const made = await wrapPages(await document(false), [1], figure)
      expect(made.pages.get(1)).toMatchObject({ ok: true, forms: 0, figureWhy: new Map([['f1', 'shared']]) })
    })
    it(`painted once, another of the same text by ${name}: wrapped, and the other stays`, async () => {
      for (const groups of [unit, figure])
        expect((await wrapPages(await document(true), [1], groups)).pages.get(1)).toMatchObject({ ok: true, forms: 1 })
    })
  }
  it('whose own /Properties name a group of ours is not written, and costs no other page', async () => {
    const named = (key: string) =>
      documentOf((make) => [
        painted(make(FORM, BODY, { Properties: { [key]: make({ Type: 'Span' }) } })),
        painted(make(FORM, BODY)),
      ])
    const unit = await wrapPages(await named('axtu1a'), [1, 2], texts)
    expect(unit.pages.get(1)).toMatchObject({ ok: false })
    expect(unit.pages.get(2)).toMatchObject({ ok: true, forms: 1 })
    const figures = (p: number, n: number) => (n === 1 ? `f${p}` : null)
    const figure = await wrapPages(await named('axtf1'), [1, 2], figures)
    expect(figure.pages.get(1)).toMatchObject({ ok: true, forms: 0, figureWhy: new Map([['f1', 'shared']]) })
    expect(figure.pages.get(2)).toMatchObject({ ok: true, forms: 1 })
    const near = await wrapPages(await named('axtfoo'), [1, 2], texts)
    for (const p of [1, 2]) expect(near.pages.get(p)).toMatchObject({ ok: true, forms: 1 })
  })
  // (an entry of no value is an entry: the writer keeps it beside ours, and the document's proof refused the paper for the two)
  it('a name of ours that stands for null, in the page or in its form, costs no other page', async () => {
    const Properties = { axtu1a: null }
    const both = [{ res: { Properties }, own: {} }, { res: {}, own: { Properties } }]
    for (const { res, own } of both) {
      const bytes = await documentOf((make) => {
        const first = painted(make(FORM, BODY, own))
        return [{ ...first, res: { ...first.res, ...res } }, painted(make(FORM, BODY))]
      })
      const made = await wrapPages(bytes, [1, 2], texts)
      expect(made.pages.get(1)).toMatchObject({ ok: false })
      expect(made.pages.get(2)).toMatchObject({ ok: true, forms: 1 })
    }
  })
  it("a form all of one unit's ink is hidden whole at its place, one two pages paint too", async () => {
    const bytes = await documentOf((make) => [make(FORM, FIGURE)].flatMap((form) => [painted(form), painted(form)]))
    const made = await wrapPages(bytes, [1], (p) => `u${p}`)
    expect(made.pages.get(1)).toMatchObject({ ok: true, forms: 0 })
    expect(await changed(made.bytes, 2, 1)).toBe(0)
  })
})
