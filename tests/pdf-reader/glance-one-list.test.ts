// Two readers walk the list PDF.js draws a page from, each by itself: the glance's in the browser (packages/reader glyphs.ts)
// and the prepare's (packages/engine ink.ts). The reader may not import the engine for its glance, so neither calls the other,
// and here they are held to one another: a PDF.js that tells its list in another way is seen at its upgrade.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { beforeAll, expect, it, vi } from 'vitest'
import { pageInk } from '../../packages/engine/src/ink.ts'
import { glyphsOf } from '../../packages/reader/src/glance/glyphs.ts'
import { pdf } from '../../packages/reader/tests/export/pdf-build.ts'

/** a page of every command that moves text, and of a form's */
const commands = () =>
  pdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R /Resources << /Font << /F 5 0 R >> /XObject << /X 6 0 R >> >> >>',
    {
      dict: '',
      data: "/X Do q 2 0 0 2 0 0 cm BT /F 5 Tf 1 Tc 2 Tw 50 350 Td (a b) Tj ET Q BT /F 10 Tf 80 Tz 12 TL 100 600 Td [(ab) -200 (c)] TJ T* 3 Ts (d) Tj 0 Ts (e) ' 9 -14 TD (g) Tj 1 0 0 1 300 400 Tm (hi) Tj ET",
    },
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /FirstChar 32 /LastChar 126 /Widths [250 ${'500 '.repeat(94)}] >>`,
    {
      dict: '/Type /XObject /Subtype /Form /BBox [0 0 600 800] /Matrix [2 0 0 2 10 20] /Resources << /Font << /F 5 0 R >> >>',
      data: 'BT /F 10 Tf 40 50 Td (k) Tj ET',
    },
  ])

/** a canvas's context that draws nothing */
const blank = () => {
  const state: Record<string | symbol, unknown> = { canvas: { width: 600, height: 800, style: {}, getContext: () => context } }
  const still = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  const context: object = new Proxy(state, {
    get: (_, key) => key in state ? state[key] : key === 'currentTransform' ? still : () => (key === 'measureText' ? { width: 1 } : still),
  })
  return context as CanvasRenderingContext2D
}

// (how far the ink the browser measures goes is no part of this: a letter has some, a blank none)
beforeAll(() => {
  const box = (to: number) => ({ actualBoundingBoxLeft: 0, actualBoundingBoxRight: to, actualBoundingBoxAscent: to, actualBoundingBoxDescent: 0 })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ measureText: (said: string) => box(said.trim() ? 50 : 0) } as never)
})

it.each([
  ['a page of every text command', commands, 10],
  ['the pages of the sample paper', () => new Uint8Array(readFileSync(resolve('tests/fixtures/pdf/sample-1/sample-1.pdf'))), 1000],
])('the glance’s letters stand where the engine’s stand: %s', async (_, data, least) => {
  const task = getDocument({ data: data(), verbosity: 0 })
  const doc = await task.promise
  const place = (...v: number[]) => v.map(x => Math.round(x * 100) / 100)
  let letters = 0
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n)
    await page.render({ canvas: null, canvasContext: blank(), viewport: page.getViewport({ scale: 1 }) }).promise
    const { glyphs } = pageInk(OPS, await page.getOperatorList(), page.commonObjs, { rotate: page.rotate })
    const theirs = glyphs.filter(g => g.u.trim()).map(g => place(g.x0, g.x1, g.y, g.size))
    const ours = glyphsOf(page, OPS, await doc.getOptionalContentConfig())
    expect(typeof ours === 'string' ? ours : ours.glyphs.map(g => place(g.x0, g.x1, g.base, g.size))).toEqual(theirs)
    letters += theirs.length
  }
  expect(letters).toBeGreaterThan(least)
  await task.destroy()
})
