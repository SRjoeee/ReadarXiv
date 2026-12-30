// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { docker } from './helpers/tex'
import { placedHolding, prepareWhole, unitHolding } from './helpers/whole-prepare'

// The PDF our compile delivers holds the whole paper, or the prepare refuses it: a run that ends early leaves no error, a log that
// closes as any does and, where it ends on the last page, arXiv's page count, and what it did not set was read as one text, a
// table and a formula in it. Here a package of our own ends the run where the title it stored is not the one it expects, which
// our marks make it; every paper is ours, TeX runs in the pinned image, and arXiv's PDF is the paper's own compile

const CHECK = String.raw`\ProvidesPackage{local}
\RequirePackage{graphicx,xkeyval}
\def\checktitle{\par\def\expected{Large Sample Study}\ifx\@title\expected\else\expandafter\stop\fi}
\def\checkfinal{\ifGin@draft\let\act\relax\else\let\act\checktitle\fi\act}
`
const RESULTS = 'Our results hold across many independent measurements using the original protocol. '
const FINAL = 'The final statement follows from the argument above and the remaining assumptions. '
const REST = String.raw`The last claim holds for $\mathrm{FALSE}$ but not for $\mathrm{TRUE}$ in this experiment.

\begin{tabular}{ll}
Method & Outcome \\
Alpha & Failure \\
Beta & Success \\
\end{tabular}

\begin{equation}
\mathrm{Expected\ Profit}=\mathrm{Total\ Revenue}-\mathrm{Total\ Cost}
\end{equation}

`
const doc = (body: string, options = '') =>
  `\\documentclass${options}{article}\n\\usepackage{local}\n\\title{Large Sample Study}\n\\begin{document}\n${body}\\end{document}\n`
const paper = (body: string, options = '') => ({ 'main.tex': doc(body, options), 'local.sty': CHECK })
const endOf = async (sources: Record<string, string>) => {
  const m = await prepareWhole(sources)
  return 'ok' in m.end && m.end.ok ? 'made' : 'why' in m.end ? `${m.end.why}: ${m.end.detail}` : JSON.stringify(m.end)
}
const SHORT = /^cannot-typeset: our compile ends before the paper does/

describe.skipIf(!docker)('a compile that ends early is refused, however its log closes', () => {
  it.concurrent.each([
    ['before a table and a formula', paper(`${RESULTS.repeat(3)}\n\n\\checktitle\n${REST}${FINAL.repeat(2)}\n`)],
    ['before the last line alone', paper(`${RESULTS.repeat(3)}\n\n${REST}\\checktitle\nThanks to all.\n`)],
    ['with a footnote on the page', paper(`${RESULTS}\\footnote{The note says a small thing.} ${RESULTS.repeat(2)}\n\n\\checktitle\n${REST}`)],
    ['in the first of two columns', paper(`${RESULTS.repeat(3)}\n\n\\checktitle\n${REST}`, '[twocolumn]')],
    ['on the last of several pages', paper(`${`${RESULTS.repeat(8)}\n\n`.repeat(12)}\\checktitle\n${REST}`)],
  ])('%s', async (_, sources) => {
    expect(await endOf(sources)).toMatch(SHORT)
  }, 300_000)

  it.concurrent('and the same paper that runs to its end is made', async () => {
    expect(await endOf(paper(`${RESULTS.repeat(3)}\n\n${REST}${FINAL.repeat(2)}\n`))).toBe('made')
  }, 300_000)

  // (the marked compile makes the paper's five pages, and only the final pass, which sets the figures, ends early)
  it.concurrent('the PDF delivered is counted, not the log of the compile before it', async () => {
    const figure = (k: string) => `\\begin{figure}[p]\\centering\\rule{4cm}{3cm}\\caption{An unusual ${k} figure.}\\end{figure}\n`
    const body = `We show a Large Sample Study here.\n\\clearpage\n${figure('one')}${figure('two')}\\checkfinal\n\\clearpage\nThe figures end here.\n\\clearpage\nWe show the remaining cases on this page.\n`
    expect(await endOf(paper(body))).toMatch(/^cannot-typeset: our compile's PDF has \d pages, arXiv's 4$/)
  }, 300_000)
})

describe.skipIf(!docker)('a paper whose own class or file ends the document is whole', () => {
  it.concurrent.each([
    // (LaTeX's own end never runs, nor any hook of it)
    ['a class with an end of its own', String.raw`\makeatletter\def\enddocument{\par\vfil\penalty-\@M\csname @@end\endcsname}\makeatother`],
    ["\\stop at the document's end", String.raw`\AtEndDocument{\clearpage\stop}`],
    ['a page of its own after the last', String.raw`\AtEndDocument{\clearpage A closing page of the class.}`],
  ])('%s', async (_, pre) => {
    const body = `${RESULTS.repeat(3)}\n\n${REST}${FINAL.repeat(2)}\n`
    const m = await prepareWhole({ 'main.tex': doc(body).replace('\\begin{document}', `${pre}\n\\begin{document}`), 'local.sty': CHECK })
    expect('ok' in m.end && m.end.ok ? 'made' : m.end).toBe('made')
    expect(placedHolding(m, FINAL.trim()).map(([page]) => page)).toEqual([1])
  }, 300_000)
})

describe.skipIf(!docker)('every mark stays where keys are no text of the paper', () => {
  const KEYED = String.raw`\noindent\rule{1pt}{.99\textheight}

{\setkeys{Gin}{width=.86\linewidth}\begin{figure}[p]\centering\rule{4cm}{3cm}\caption{An unusual one figure.}\end{figure}}
\clearpage
The figures end here.
`
  const RUSSIAN = String.raw`\usepackage[T2A,T1]{fontenc}
\usepackage[russian,english]{babel}
`
  it.concurrent.each([
    ['letters of another alphabet and a paragraph over two pages', RUSSIAN,
      `The tiny office files contain enough information.\n\n\\foreignlanguage{russian}{Образец текста на другом языке.}\n\nThis is the beginning of the measured paragraph. ${RESULTS.repeat(52)}The measured paragraph ends with these words.\n\n`,
      ['Образец текста на другом языке.', 'This is the beginning of the measured paragraph.']],
    ['accents and ligatures', '', 'Café naïve façade. The tiny office files contain enough information.\n\nThe result in Straße was significantly better.\n\n',
      ['The tiny office files contain enough information.', 'was significantly better.']],
    ["a text that holds the keys' own words", '', `${RESULTS.repeat(3)}\n\nA useful description of width 86 gives the starting scale.\n\n`, ['A useful description of width 86 gives the starting scale.']],
  ])('%s', async (_, pre, body, words) => {
    const m = await prepareWhole({ 'main.tex': doc(`${body}\\clearpage\n${KEYED}`).replace('\\title', `${pre}\\title`), 'local.sty': CHECK })
    expect('ok' in m.end && m.end.ok ? 'made' : m.end).toBe('made')
    // (the probe, the first pass and the pass it settles in: no compile more, no unit's marks taken off)
    expect(m.asked.length).toBeLessThanOrEqual(3)
    expect(unitHolding(m, 'width=')).toBeUndefined()
    for (const w of words) expect(placedHolding(m, w).length, w).toBeGreaterThan(0)
  }, 300_000)

  it.concurrent("brackets in a cell inside an optional argument: no group is put round them", async () => {
    const cells = String.raw`\twocolumn[{\centering\begin{tabular}{ll}\toprule First item [left] & the first group \\ \midrule Second item [right] & the second group \\ \bottomrule\end{tabular}\par\bigskip}]`
    const m = await prepareWhole({ 'main.tex': doc(`${cells}\n${RESULTS.repeat(3)}\n`).replace('\\title', '\\usepackage{booktabs}\n\\title'), 'local.sty': CHECK })
    expect('ok' in m.end && m.end.ok ? 'made' : m.end).toBe('made')
    expect(m.asked.length).toBeLessThanOrEqual(3)
    for (const w of ['First item [left]', 'the second group']) expect(placedHolding(m, w), w).toHaveLength(1)
  }, 300_000)
})
