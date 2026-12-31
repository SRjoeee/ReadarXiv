// @vitest-environment node
// The pictures a full pass of the marked original is given in the place of the paper's PNGs (packages/engine/src/compile/blank.ts)
// set what the paper's own set: a paper of our own that includes a PNG of every kind in every way it can stand, compiled in the
// pinned TeX Live image under each engine with its own pictures and with the blank ones, read as the instrument reads B. Docker
// and the image are needed: without them the case is skipped.
import { deflateSync } from 'node:zlib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { blankPictures } from '../../packages/engine/src/compile/blank.ts'
import { isImage } from '../../packages/engine/src/doc.ts'
import { readPdf } from '../../packages/engine/src/read.ts'
import { inMemory } from '../../packages/engine/src/source/latex-front.ts'
import { png } from '../../packages/engine/tests/helpers/png.ts'
import { docker, runPdflatex } from './helpers/tex'

const PAPER = String.raw`\documentclass{article}
\usepackage{graphicx,tikz,iftex}
\newsavebox\kept
\begin{document}
Before \includegraphics[width=4cm]{rgb.png} after, and the same again \includegraphics[width=1cm]{rgb}.
\savebox\kept{\includegraphics{alpha}}\usebox\kept{} \resizebox{3cm}{!}{\usebox\kept}
\rotatebox{30}{\includegraphics[height=2cm]{alpha}}

\includegraphics[trim=5 10 15 20,clip,width=3cm]{grey} \includegraphics[trim=5 10 15 20,width=3cm]{palette}
\includegraphics[viewport=10 10 40 40]{palette} \includegraphics[angle=90,scale=.5]{deep} \includegraphics[page=1]{greyalpha}
\begin{tikzpicture}\node[draw]{\includegraphics[width=2cm]{greyalpha}};\end{tikzpicture} \pgfimage[width=2cm]{rgb}
\ifpdftex\pdfximage{alpha.png}\pdfrefximage\pdflastximage\fi
\ifluatex\saveimageresource{alpha.png}\useimageresource\lastsavedimageresourceindex\fi
\ifxetex\XeTeXpicfile "alpha.png" scaled 500 \fi
the last word.
\end{document}
`
const FILES = new Map<string, Uint8Array>([
  ['main.tex', new TextEncoder().encode(PAPER)],
  ['rgb.png', png({ width: 301, height: 203, type: 2, density: [11811, 11811] })],
  ['alpha.png', png({ width: 200, height: 150, type: 6, density: [5906, 2953] })],
  ['grey.png', png({ width: 257, height: 100, type: 0 })],
  ['palette.png', png({ width: 120, height: 90, type: 3, density: [3780, 3780] })],
  ['deep.png', png({ width: 150, height: 150, type: 2, depth: 16, density: [3937, 3937] })],
  ['greyalpha.png', png({ width: 99, height: 77, type: 4, density: [7874, 7874], late: true })],
])

describe('the blank pictures set what the pictures set', () => {
  it.skipIf(!docker).each(['pdflatex', 'xelatex', 'lualatex'])('%s', async (engine) => {
    const blank = blankPictures(inMemory(FILES), (b) => new Uint8Array(deflateSync(b)))
    expect([...blank.keys()].sort()).toEqual([...FILES.keys()].filter((p) => p !== 'main.tex').sort())
    const [ours, given] = await Promise.all(
      [FILES, new Map([...FILES, ...blank])].map(async (files) => {
        const { pdf, log } = await runPdflatex(files, 1, 'main.tex', engine)
        expect(log).not.toMatch(/^!/m)
        // (every field of the reading: the glyphs, boxes, clips and forms of the instrument's own, and the Doc's)
        const { pages, recovered } = await readPdf({ getDocument, OPS } as never, pdf!, { turned: true, forms: true, rawGlyphs: false, shapes: false })
        return { pages, recovered, size: pdf!.length }
      }),
    )
    expect(given!.pages).toEqual(ours!.pages)
    expect(given!.recovered).toEqual(ours!.recovered)
    // (the case holds what it is about: every picture is on the pages, and the second PDF has not the paper's pixels)
    expect(given!.pages.flatMap((p) => p.page.kinds).filter(isImage)).toHaveLength(13)
    expect(given!.size).toBeLessThan(ours!.size)
  }, 300_000)
})
