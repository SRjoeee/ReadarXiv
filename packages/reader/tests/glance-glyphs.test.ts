// Where a page's glyphs stand (glance/glyphs.ts), off the list the real PDF.js drew the page from: a page of a PDF written
// here, drawn on a context that draws nothing. Every letter of its face is a half of its size wide, a blank a quarter.
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { afterAll, describe, expect, it } from 'vitest'
import { glyphsOf } from '../src/glance/glyphs.ts'
import { pdf } from './export/pdf-build.ts'

/** a PDF of one page of these drawing commands: its face /F, a Type 3 face /T whose letter `a` is 600 of its thousand wide,
 *  and a form /X, `form` in a space of twice the page's size */
const paper = (content: string, form = '') =>
  pdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R /Resources << /Font << /F 5 0 R /T 6 0 R >> /XObject << /X 8 0 R >> >> >>',
    { dict: '', data: content },
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /FirstChar 32 /LastChar 126 /Widths [250 ${'500 '.repeat(94)}] >>`,
    '<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [.001 0 0 .001 0 0] /FirstChar 97 /LastChar 97 /Widths [600] /Encoding << /Differences [97 /a] >> /CharProcs << /a 7 0 R >> /Resources << >> >>',
    { dict: '', data: '600 0 0 0 500 500 d1 0 0 500 500 re f' },
    {
      dict: '/Type /XObject /Subtype /Form /BBox [0 0 600 800] /Matrix [2 0 0 2 10 20] /Resources << /Font << /F 5 0 R >> >>',
      data: form,
    },
  ])

/** a canvas's context that draws nothing */
const blank = () => {
  const canvas = { width: 600, height: 800, style: {}, getContext: () => context }
  const state: Record<string | symbol, unknown> = { canvas }
  const context: object = new Proxy(state, {
    get: (_, key) =>
      key in state
        ? state[key]
        : key === 'measureText'
          ? () => ({ width: 1 })
          : /^get(Current)?Transform$/.test(String(key)) || key === 'currentTransform'
            ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
            : () => undefined,
  })
  return context as CanvasRenderingContext2D
}
const open: { destroy(): Promise<void> }[] = []
afterAll(() => Promise.all(open.map((t) => t.destroy())))
const pageOf = async (content: string, form?: string) => {
  const task = getDocument({ data: paper(content, form), verbosity: 0 })
  open.push(task)
  return (await task.promise).getPage(1)
}
const draw = (page: Awaited<ReturnType<typeof pageOf>>, scale = 1) =>
  page.render({ canvas: null, canvasContext: blank(), viewport: page.getViewport({ scale }) })
/** the glyphs of a page of these commands once it is drawn: each its letter, its two ends, its baseline and its size */
const glyphs = async (content: string, form?: string) => {
  const page = await pageOf(content, form)
  await draw(page).promise
  const all = told(page)
  if (!all) throw new Error('no list')
  return all
}
const told = (page: Awaited<ReturnType<typeof pageOf>>) => {
  const all = glyphsOf(page, OPS)
  return all?.map((g) => [g.s, ...[g.x0, g.x1, g.base, g.size].map((v) => Math.round(v * 1000) / 1000)])
}

describe('a page’s glyphs, off the list it was drawn from', () => {
  it('stand where the page sets them, one after another by their widths and what the page moves between them', async () => {
    expect(await glyphs('BT /F 10 Tf 100 700 Td [(ab) -200 (c)] TJ ET')).toEqual([
      ['a', 100, 105, 700, 10],
      ['b', 105, 110, 700, 10],
      ['c', 112, 117, 700, 10],
    ])
  })

  it('stand apart by the page’s character and word spacing and its horizontal scale, and over the line by its rise', async () => {
    expect(await glyphs('BT /F 10 Tf 1 Tc 2 Tw 100 700 Td (a b) Tj ET')).toEqual([
      ['a', 100, 105, 700, 10],
      ['b', 111.5, 116.5, 700, 10],
    ])
    expect(await glyphs('BT /F 10 Tf 50 Tz 1 Tc 100 700 Td (ab) Tj 100 Tz 0 Tc 4 Ts (c) Tj ET')).toEqual([
      ['a', 100, 102.5, 700, 10],
      ['b', 103, 105.5, 700, 10],
      ['c', 106, 111, 704, 10],
    ])
  })

  it('follow the page from line to line, and take its state back where it does', async () => {
    const lines = 'BT /F 10 Tf 100 700 Td (a) Tj 0 -12 TD (b) Tj T* (c) Tj 1 0 0 1 300 400 Tm (d) Tj ET'
    expect((await glyphs(lines)).map((g) => [g[0], g[1], g[3]])).toEqual([
      ['a', 100, 700],
      ['b', 100, 688],
      ['c', 100, 676],
      ['d', 300, 400],
    ])
    // (a line begun by the text's own sign: a step PDF.js tells with nothing beside it)
    expect((await glyphs("BT /F 10 Tf 12 TL 100 700 Td (a) Tj (b) ' ET")).map((g) => [g[0], g[1], g[3]])).toEqual([
      ['a', 100, 700],
      ['b', 100, 688],
    ])
    const saved = '/F 10 Tf q 2 0 0 2 0 0 cm /F 5 Tf BT 50 50 Td (a) Tj ET Q BT 50 50 Td (b) Tj ET'
    expect(await glyphs(saved)).toEqual([
      ['a', 100, 105, 100, 10],
      ['b', 50, 55, 50, 10],
    ])
  })

  it('stand in a form where the form is set, at its scale, and after it where the page is', async () => {
    expect(await glyphs('/X Do BT /F 10 Tf 100 700 Td (b) Tj ET', 'BT /F 10 Tf 40 50 Td (a) Tj ET')).toEqual([
      ['a', 90, 100, 120, 20],
      ['b', 100, 105, 700, 10],
    ])
  })

  it('are as wide as their own space says where the page draws them as pictures (Type 3)', async () => {
    expect(await glyphs('BT /T 10 Tf 100 700 Td (aa) Tj ET')).toEqual([
      ['a', 100, 106, 700, 10],
      ['a', 106, 112, 700, 10],
    ])
  })

  it('leave out what is turned or mirrored, and tell how far a slanted letter leans', async () => {
    expect(await glyphs('BT /F 10 Tf 0 1 -1 0 100 700 Tm (a) Tj -1 0 0 1 100 700 Tm (b) Tj ET')).toEqual([])
    const page = await pageOf('BT /F 10 Tf 1 0 .25 1 100 700 Tm (a) Tj ET')
    await draw(page).promise
    expect(glyphsOf(page, OPS)).toMatchObject([{ s: 'a', x0: 100, x1: 105, base: 700, lean: 0.25 }])
  })

  it('are the same whatever scale the page is drawn at, and drawn again', async () => {
    const page = await pageOf('BT /F 10 Tf 100 700 Td (ab) Tj ET')
    await draw(page, 0.25).promise
    const first = told(page)
    await draw(page, 3).promise
    expect(told(page)).toEqual(first)
    expect(first).toHaveLength(2)
  })

  it('are none of a page not drawn, of one whose drawing was given up, and of one let go; and keep no page from being let go', async () => {
    const page = await pageOf('BT /F 10 Tf 100 700 Td (ab) Tj ET')
    expect(told(page)).toBeUndefined()
    const given = draw(page)
    given.cancel()
    await given.promise.catch(() => {})
    page.cleanup()
    expect(told(page)).toBeUndefined()
    await draw(page).promise
    expect(told(page)).toHaveLength(2)
    expect(page.cleanup()).toBe(true)
    expect(told(page)).toBeUndefined()
  })

  it('stand where they do where their face is not in yet, its name none and mathematics for all that is known', async () => {
    const page = await pageOf('BT /F 10 Tf 100 700 Td (ab) Tj ET')
    await draw(page).promise
    const late = { _intentStates: page._intentStates, commonObjs: { has: () => false } }
    expect(glyphsOf(late as unknown as typeof page, OPS)).toMatchObject([
      { s: 'a', x0: 100, font: '', math: true },
      { s: 'b', x0: 105, font: '', math: true },
    ])
  })

  it('say a ligature by its letters, a unit’s sign by the letter it is, and a sign TeX sets at a blank’s code by a private one; a blank the page says is one is none', async () => {
    const page = await pageOf('BT /F 10 Tf 100 700 Td (ab) Tj ET')
    await draw(page).promise
    const list = [...page._intentStates.values()][0].operatorList
    const show = list.argsArray[list.fnArray.indexOf(OPS.showText)][0]
    const first = (unicode: string, originalCharCode: number) => {
      show[0] = { ...show[0], unicode, originalCharCode }
      return glyphsOf(page, OPS)?.[0]
    }
    expect(first('\ufb01', 28)?.s).toBe('fi')
    expect(first('\u00b5', 22)?.s).toBe('\u03bc')
    expect(first('\r', 13)?.s).toBe('\ue000')
    expect(first('a', 97)).toMatchObject({ s: 'a', apart: false })
    expect(first('\t', 3)).toMatchObject({ s: 'b', apart: true })
  })

  it('are read behind a figure of a hundred thousand steps that no text needs', async () => {
    const figure = 'q 1 0 0 1 5 5 cm 0 0 m 9 9 l S 1 1 m 2 2 l S Q '.repeat(30_000)
    expect(await glyphs(`${figure}BT /F 10 Tf 100 700 Td (a) Tj ET`)).toEqual([['a', 100, 105, 700, 10]])
  })

  it('are read no further than 25,000 steps and glyphs, counted as they are read', async () => {
    const words = `BT /F 10 Tf 100 700 Td ${'(aaaaaaaaaa) Tj '.repeat(3000)}ET`
    const n = (await glyphs(words)).length
    expect(n).toBeGreaterThan(22_000)
    expect(n).toBeLessThan(25_000)
  })
})
