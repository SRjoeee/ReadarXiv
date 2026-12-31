// @vitest-environment node
// A full pass that writes a blank pixel in the place of a paper's bitmaps (packages/engine/src/compile/live.ts BLANK_BITMAPS)
// sets what the pass that writes the bitmaps sets: a paper of our own that includes bitmaps in every way they can stand and
// reads their files itself, compiled in the pinned TeX Live image with each first line, read as the instrument reads B. Docker
// and the image are needed: without them the cases are skipped.
import { crc32, deflateSync } from 'node:zlib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { BLANK_BITMAPS, BLANK_PNG, NO_DRIVER_GROUP } from '../../packages/engine/src/compile/live.ts'
import { readPdf } from '../../packages/engine/src/read.ts'
import { docker, runPdflatex } from './helpers/tex'

const chunk = (type: string, data: Uint8Array) => {
  const body = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), crc = Buffer.alloc(4)
  n.writeUInt32BE(data.length)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([n, body, crc])
}
const u32 = (...n: number[]) => Buffer.concat(n.map((x) => Buffer.from([x >>> 24, x >>> 16, x >>> 8, x])))
/** a PNG 100 by 63, of three colours and an alpha a pixel or of three colours, with `more` before its pixels */
const png = (alpha: boolean, ...more: Uint8Array[]) => Buffer.concat([
  Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
  chunk('IHDR', Buffer.concat([u32(100, 63), Buffer.from([8, alpha ? 6 : 2, 0, 0, 0])])), ...more,
  // (each row a filter's byte, none, and its samples)
  chunk('IDAT', deflateSync(Buffer.from(Array.from({ length: (1 + 100 * (alpha ? 4 : 3)) * 63 }, (_, i) => (i % (1 + 100 * (alpha ? 4 : 3)) ? (i * i * 7) >> 3 : 0))))),
  chunk('IEND', Buffer.alloc(0)),
])
const density = (n: number) => chunk('pHYs', Buffer.concat([u32(n, n), Buffer.from([1])]))
const spoilt = (c: Buffer) => Buffer.concat([c.subarray(0, -1), Buffer.from([c.at(-1)! ^ 1])])

const PAPER = String.raw`\documentclass{article}
\usepackage{graphicx,tikz}
\newsavebox\kept
\edef\size{\pdffilesize{alpha.png}}\edef\sum{\pdfmdfivesum file {alpha.png}}
\begin{document}
A picture of \size\ bytes, \sum: \includegraphics[width=4cm]{rgb.png}, and the same again \includegraphics[width=1cm]{rgb}.
\savebox\kept{\includegraphics{alpha}}\usebox\kept{} \resizebox{3cm}{!}{\usebox\kept} {\includegraphics{twice}}
\rotatebox{30}{\includegraphics[height=2cm]{alpha}} \includegraphics[decodearray={1 0 1 0 1 0}]{rgb}

\includegraphics[trim=5 10 15 20,clip,width=3cm]{rgb} \includegraphics[trim=5 10 15 20,width=3cm]{rgb}
\includegraphics[viewport=10 10 40 40]{rgb} \includegraphics[angle=90,scale=.5]{alpha}
\begin{tikzpicture}\node[draw]{\includegraphics[width=2cm]{alpha}};\end{tikzpicture} \includegraphics{drawing.png}

\pgfimage[width=2cm]{alpha} \pdfximage{twice.png}\pdfrefximage\pdflastximage\ the last word.
\end{document}
`
const files = (head: string, paper: string, more: [string, Uint8Array][]) =>
  new Map<string, Uint8Array>([['main.tex', Buffer.from(`${head}\n${paper}`)], [...BLANK_PNG], ...more])
/** the width in pixels of each picture a PDF holds */
const widths = (pdf: Uint8Array) => [...Buffer.from(pdf).toString('latin1').matchAll(/\/Subtype \/Image\s+\/Width (\d+)/g)].map((m) => +m[1]!).sort((a, b) => a - b)

describe.skipIf(!docker)('a pass that writes no bitmap', () => {
  it('sets what the pass that writes them sets, each where it stood; a PDF named .png, \\pgfimage\'s and a \\pdfximage of the paper\'s own are kept', async () => {
    const drawn = String.raw`\documentclass{article}\begin{document}\pdfpagewidth=90pt\pdfpageheight=20pt\shipout\hbox{\kern-1in\raise-1in\hbox{Words drawn}}\end{document}`
    const drawing = await runPdflatex(new Map([['main.tex', Buffer.from(drawn)]]), 1)
    const pictures: [string, Uint8Array][] = [
      ['rgb.png', png(false, density(11811))],
      ['alpha.png', png(true)],
      ['twice.png', png(false, spoilt(density(3780)), density(5906))],
      ['drawing.png', drawing.pdf!],
    ]
    const [ours, blank] = await Promise.all(
      [NO_DRIVER_GROUP, NO_DRIVER_GROUP + BLANK_BITMAPS].map(async (head) => {
        const { pdf, log } = await runPdflatex(files(head, PAPER, pictures), 1)
        expect(log).not.toMatch(/^!/m)
        // (every field of the reading: the glyphs, boxes, clips and forms of the instrument's own, and the Doc's)
        const { pages, recovered } = await readPdf({ getDocument, OPS } as never, pdf!, { turned: true, forms: true, rawGlyphs: false, shapes: false })
        return { pages, recovered, widths: widths(pdf!) }
      }),
    )
    expect(blank!.pages).toEqual(ours!.pages)
    expect(blank!.recovered).toEqual(ours!.recovered)
    expect(blank!.pages.flatMap((p) => p.page.glyphs.map((g) => g.u)).join('')).toContain('drawn')
    // (the case holds what it is about: only the last two pictures, and the alpha's mask, are the paper's own)
    expect(new Set(ours!.widths)).toEqual(new Set([100]))
    expect(blank!.widths.filter((w) => w === 100)).toHaveLength(3)
    expect(blank!.widths).toContain(1)
  }, 300_000)

  it('writes the first 400 so, and the paper\'s own after them: TeX holds the file of each picture it read and did not write', async () => {
    const paper = String.raw`\documentclass{article}\usepackage{graphicx}\begin{document}\count1=0 \loop\ifnum\count1<403 \includegraphics[width=1cm]{p\the\count1} \advance\count1 1 \repeat\end{document}`
    const one = png(false)
    const { pdf } = await runPdflatex(files(NO_DRIVER_GROUP + BLANK_BITMAPS, paper, Array.from({ length: 403 }, (_, i) => [`p${i}.png`, one])), 1)
    expect(widths(pdf!)).toEqual([...Array(400).fill(1), 100, 100, 100])
  }, 300_000)
})
