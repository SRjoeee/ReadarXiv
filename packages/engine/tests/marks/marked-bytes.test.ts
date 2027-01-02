// The marked TeX's bytes (marks/marks.ts), held as digests: a change of how its lists are written that means to move no byte moves
// none, and one that moves some says so here. The TeX itself, and the marked source of papers written here.
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { openPaper, originalFiles } from '../../src/compile/live.ts'
import { DVI_LAYOUT_TEX, LAYOUT_CLASSES, LAYOUT_TEX, POINTS_TEX } from '../../src/marks/marks.ts'

const enc = (s: string) => new TextEncoder().encode(s)
const sha = (b: string | Uint8Array) => createHash('sha256').update(b).digest('hex').slice(0, 16)
const readme = (compiler: string) =>
  JSON.stringify({ sources: [{ usage: 'toplevel', filename: 'main.tex' }], process: { compiler } })
/** a paper of every kind of thing the points are set around: a heading, a footnote, a figure with its caption, a table, a
 *  display, an alignment, a reference, a citation and its bibliography */
const PAPER = [
  '\\documentclass{article}',
  '\\usepackage{graphicx}\\usepackage{amsmath}',
  '\\begin{document}',
  '\\begin{abstract}A short abstract of the work.\\end{abstract}',
  '\\section{Introduction}\\label{s}',
  'We use the method of \\cite{a} as in Section~\\ref{s}.\\footnote{A note of the authors.}',
  '',
  '\\begin{figure}[t]\\centering\\includegraphics[width=2cm]{fig}\\caption{A figure of the method.}\\end{figure}',
  '\\begin{table}[t]\\centering\\begin{tabular}{lc}A cell & another cell\\\\ third & fourth\\end{tabular}\\caption{A table.}\\end{table}',
  'A paragraph before a display',
  '\\begin{equation}x = y + z\\end{equation}',
  'and an alignment',
  '\\begin{align}a &= b\\\\ c &= d\\end{align}',
  'with the end of its paragraph.',
  '',
  '\\begin{thebibliography}{1}\\bibitem{a} A. Author. A title of a paper. 2020.\\end{thebibliography}',
  '\\end{document}',
  '',
].join('\n')
const papers = {
  pdflatex: () => openPaper(new Map([['main.tex', enc(PAPER)]])),
  latex: () =>
    openPaper(
      new Map([
        ['main.tex', enc(PAPER)],
        ['00README.json', enc(readme('latex'))],
      ]),
    ),
}
const markedDigests = (paper: ReturnType<typeof openPaper>) =>
  [...originalFiles(paper, { layout: LAYOUT_CLASSES })].map(([p, b]) => `${p} ${sha(b)}`)

/** the TeX and the marked sources at 7d8fad7c4 (this file's computation run there); LAYOUT_TEX's and the
 *  marked sources' taken again where the gated marks became robust (marks.ts GATED_MARKS), and again where a box's first piece and
 *  a pended opening mark moved LAYOUT_TEX (\\axt@pmb, \\axt@pmv, PDF-READER §18.123); the points' too where the primitives they
 *  call took names of ours and a point became a \\special in every engine, and LAYOUT_TEX's alone where `\\/` is left to a
 *  paper that changed it (PDF-READER §18.134), and where a paragraph's end states its skips and the line probes went (§18.135);
 *  the points', LAYOUT_TEX's and the marked sources' where the point of a front matter environment's start went (§19.13), and
 *  again where a caption's text states where it begins and where it ends (§18.73); the points' where \xspace looks past a heading's
 *  mark, LAYOUT_TEX's where a gated mark, and the heading's own command behind it, is nothing in a control sequence's name and a
 *  cell's leaves no branch of \mathchoice, and the marked sources' because they hold both (§6.3, §18.111). The DVI forms' as they were */
const AT_BASE = {
  tex: { points: 'f9a3f81a1b8d630f', layout: '609ba154cd2df910', dvi: '651ee0348d79c9fc' },
  sources: { pdflatex: ['main.tex 9b9102454a3dffe4'], latex: ['main.tex b3f5c3cd1858c9de'] },
}

describe('no byte of the marked TeX moves', () => {
  it('the points, the layout marks and their DVI forms', () => {
    expect({ points: sha(POINTS_TEX), layout: sha(LAYOUT_TEX), dvi: sha(DVI_LAYOUT_TEX) }).toEqual(AT_BASE.tex)
  })
  it('the marked source of a paper under pdfLaTeX and under latex', () => {
    expect({ pdflatex: markedDigests(papers.pdflatex()), latex: markedDigests(papers.latex()) }).toEqual(
      AT_BASE.sources,
    )
  })
})

describe('a branch TeX skips', () => {
  // (TeX counts the conditionals of a branch it skips by what each token means: LaTeX's \@let@token is what it looked ahead at
  // last, an \if, an \else or a \fi of the paper's own preamble too. The native cases, lab/pdf/spikes/layout-marks-cases.mjs)
  it('holds no word the points look ahead with', () => {
    const words = POINTS_TEX.match(/\\(?:[A-Za-z@]+|.)/gs) ?? []
    const looked = new Set(words.filter((_, i) => words[i - 1] === '\\futurelet'))
    expect([...looked]).toEqual(['\\@let@token'])
    const skipped: string[] = []
    let depth = 0
    words.forEach((w, i) => {
      if (/^\\if/.test(w) && words[i - 1] !== '\\newif') depth++
      else if (w === '\\fi') depth--
      // (what an \ifx compares is read, never skipped, where its own branch is not)
      else if (looked.has(w) && depth - Number(words[i - 1] === '\\ifx') > 0)
        skipped.push(words.slice(i - 2, i + 2).join(''))
    })
    expect({ depth, skipped }).toEqual({ depth: 0, skipped: [] })
  })
})
