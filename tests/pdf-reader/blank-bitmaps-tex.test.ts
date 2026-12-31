// @vitest-environment node
// A full pass that writes a blank pixel in the place of a paper's bitmaps (packages/engine/src/compile/live.ts BLANK_BITMAPS)
// sets what the pass that writes the bitmaps sets: a paper of our own that includes bitmaps in every way they can stand and
// reads their files itself, compiled in the pinned TeX Live image with each first line, read as the instrument reads B. And a paper
// that such a pass ends TeX on is typeset without it (paper.ts markedOfPaper). Docker and the image are needed: without them the
// cases are skipped.
import { crc32, deflateSync } from 'node:zlib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { BLANK_BITMAPS, BLANK_PNG, type CompileRequest, NO_DRIVER_GROUP, openPaper } from '../../packages/engine/src/compile/live.ts'
import { markedOfPaper } from '../../packages/engine/src/compile/paper.ts'
import { readPdf } from '../../packages/engine/src/read.ts'
import { docker, hostOf, runPdflatex } from './helpers/tex'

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
/** what TeX reads of a JPEG 140 by 180: its density, one sample a colour and 72 pixels an inch, and its frame */
const JPEG = Buffer.from('ffd8ffe000104a46494600010101004800480000ffc000110800b4008c03011100021100031100ffd9', 'hex')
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
/** the width in pixels of each picture a PDF holds */
const widths = (pdf: Uint8Array) => [...Buffer.from(pdf).toString('latin1').matchAll(/\/Subtype \/Image\s+\/Width (\d+)/g)].map((m) => +m[1]!).sort((a, b) => a - b)
/** `paper` compiled by a full pass as it was and by one that writes no bitmap: each PDF as the instrument reads it, every field of
 *  the reading (the glyphs, boxes, clips and forms of the instrument's own, and the Doc's), and its pictures' widths */
const both = (paper: string, more: [string, Uint8Array][], options: readonly string[] = []) => {
  const pass = async (head: string) => {
    const { pdf, log } = await runPdflatex(new Map([['main.tex', Buffer.from(`${head}\n${paper}`)], [...BLANK_PNG], ...more]), 1, 'main.tex', options)
    expect(log).not.toMatch(/^!/m)
    const { pages, recovered } = await readPdf({ getDocument, OPS } as never, pdf!, { turned: true, forms: true, rawGlyphs: false, shapes: false })
    return { read: { pages, recovered }, widths: widths(pdf!) }
  }
  return Promise.all([pass(NO_DRIVER_GROUP), pass(NO_DRIVER_GROUP + BLANK_BITMAPS)])
}

describe.skipIf(!docker)('a pass that writes no bitmap', () => {
  it('sets what the pass that writes them sets, each where it stood; a PDF named .png, \\pgfimage\'s and a \\pdfximage of the paper\'s own are kept', async () => {
    const drawn = String.raw`\documentclass{article}\begin{document}\pdfpagewidth=90pt\pdfpageheight=20pt\shipout\hbox{\kern-1in\raise-1in\hbox{Words drawn}}\end{document}`
    const drawing = await runPdflatex(new Map([['main.tex', Buffer.from(drawn)]]), 1)
    const [ours, blank] = await both(PAPER, [
      ['rgb.png', png(false, density(11811))],
      ['alpha.png', png(true)],
      ['twice.png', png(false, spoilt(density(3780)), density(5906))],
      ['drawing.png', drawing.pdf!],
    ])
    expect(blank.read).toEqual(ours.read)
    expect(blank.read.pages.flatMap((p) => p.page.glyphs.map((g) => g.u)).join('')).toContain('drawn')
    // (the case holds what it is about: only the last two pictures, and the alpha's mask, are the paper's own)
    expect(new Set(ours.widths)).toEqual(new Set([100]))
    expect(blank.widths.filter((w) => w === 100)).toHaveLength(3)
    expect(blank.widths).toContain(1)
  }, 300_000)

  it('sets the pixel for each of 600 pictures on a page within 1,024 files (the website\'s NOFILE), and is read as the pass that writes them', async () => {
    const paper = String.raw`\documentclass{article}\usepackage{graphicx}\begin{document}\count1=0 \loop\ifnum\count1<600 \includegraphics[width=8pt]{p\the\count1} \advance\count1 1 \repeat\end{document}`
    const [ours, blank] = await both(paper, Array.from({ length: 600 }, (_, i) => [`p${i}.png`, png(false)]), ['--ulimit', 'nofile=1024:1024'])
    expect(blank.read).toEqual(ours.read)
    expect(ours.widths).toEqual(Array(600).fill(100))
    expect(blank.widths).toEqual(Array(600).fill(1))
  }, 300_000)

  // graphicx's final option, a picture's draft=false: a draft pass sets the paper's own pictures, and closes each page's as the page
  // ends; a full pass that sets the pixel in their place holds them all to its end
  it.each([
    ["graphicx's final option", '[final]', (k: string) => `\\includegraphics[width=8pt]{${k}}`, 120, ''],
    ["each picture's draft=false", '', (k: string) => `\\includegraphics[draft=false,width=8pt]{${k}}`, 120, ''],
    ['the final option, a picture set twice, read twice', '[final]', (k: string) => ['false', 'true'].map((i) => `\\includegraphics[interpolate=${i},width=8pt]{${k}}`).join(' '), 60, ''],
    ["the final option, after an error of the paper's own, which TeX passes", '[final]', (k: string) => `\\includegraphics[width=8pt]{${k}}`, 120, String.raw`\begin{figure}[H]\centering A sample.\end{figure}`],
  ])("one that dies, for want of files here, is followed by the paper compiled once more with its own pictures (%s)", async (_, option, set, n, first) => {
    const names = Array.from({ length: n }, (_, i) => `p${i}.png`)
    const lines = names.map((k, i) => `${set(k)}${(i + 1) % 10 ? '' : '\n\n\\clearpage'}`)
    const paper = `\\documentclass{article}\\usepackage${option}{graphicx}\n\\begin{document}\nWords before the pictures.\n\n${first}\n\n${lines.join('\n')}\nWords after them.\n\\end{document}\n`
    const files = new Map<string, Uint8Array>([['main.tex', Buffer.from(paper)], ...names.map((k): [string, Uint8Array] => [k, png(false)])])
    const host = hostOf(files, ['--ulimit', 'nofile=64:64']), blank: boolean[] = []
    const made = await markedOfPaper(openPaper(files), {
      compile: (q: CompileRequest) => {
        blank.push(q.overrides.has(BLANK_PNG[0]))
        return host.compile(q)
      },
    })
    // (the probe, which makes no page; a draft and the pass that dies; a draft and the paper)
    expect(host.runs.map(({ log }, i) => [blank[i], /^Output written/m.test(log)])).toEqual([[false, false], [false, true], [true, false], [false, true], [false, true]])
    if (!('base' in made && 'pdf' in made.base)) throw new Error(JSON.stringify(made))
    expect(new Set(widths(made.base.pdf))).toEqual(new Set([100]))
    // (the error is not what ended it, but its line's words lose their marks all the same)
    expect(made.unmarked).toEqual(first ? [1] : undefined)
  }, 300_000)

  it('keeps a JPEG as a driver of the paper\'s own reads it, where that is not as the driver reads a PNG', async () => {
    // (the image's own driver, but for a size of its own for a JPEG)
    const driver = String.raw`\@@input /usr/local/texlive/2025/texmf-dist/tex/latex/graphics-def/pdftex.def
\def\Gread@jpg#1{\Gread@png{#1}\def\Gin@urx{500}}
`
    const paper = String.raw`\documentclass{article}\usepackage{graphicx}\begin{document}Start \includegraphics[width=24pt]{photo.jpg} and \includegraphics[width=24pt]{rgb.png} end.\end{document}`
    const [ours, blank] = await both(paper, [['pdftex.def', Buffer.from(driver)], ['photo.jpg', JPEG], ['rgb.png', png(false)]])
    expect(blank.read).toEqual(ours.read)
    // (the size is the driver's: 24pt wide and as high as 500 to 180)
    expect(ours.widths).toEqual([100, 140])
    expect(blank.widths).toContain(1)
  }, 300_000)
})
