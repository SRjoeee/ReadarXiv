// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { docker } from './helpers/tex'
import { paragraphPlaced, placedHolding, prepareWhole, unitHolding } from './helpers/whole-prepare'

// The PDF our compile delivers holds the whole paper, or the prepare refuses it: a run that ends early leaves no error, a log that
// closes as any does and, where it ends on the last page, arXiv's page count; what it did not set was read as one text, a table and a
// formula in it. TeX says whether a run came to the end of its document (tests/pdf-reader/document-end.test.ts). Here a package of
// ours ends the run where the title it stored is not the one it expects, which our marks make it; every paper is ours,
// TeX runs in the pinned image, and arXiv's PDF is the paper's own compile but where a test says otherwise

const CHECK = String.raw`\ProvidesPackage{local}
\RequirePackage{graphicx,xkeyval}
\def\checkhere{\def\expected{Large Sample Study}\ifx\@title\expected\else\expandafter\stop\fi}
\def\checktitle{\par\checkhere}
\def\onemorepage{\ifdefined\axtmark\ifGin@draft\else\clearpage A page more.\fi\fi}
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
/** the marked compile and the one after it both stopped before the document's end, no error stated: the whole of what a refusal
 *  says (no compile is made of the paper's own source to say whose stop it was, §18.135) */
const NO_END =
  /^cannot-typeset: the marked compile: compile: on TeX Live \d{4} the paper \(article\) does not run through: TeX states no error, and stops before the end of the document$/

describe.skipIf(!docker)('a compile that ends early is refused, however its log closes', () => {
  const TABLE = '\\begin{tabular}{ll}\nAlpha & Failure \\\\\nBeta & Success \\\\\n\\end{tabular}\n'
  it.concurrent.each([
    ['before a table and a formula', paper(`${RESULTS.repeat(3)}\n\n\\checktitle\n${REST}${FINAL.repeat(2)}\n`)],
    ['before the last paragraph', paper(`${RESULTS.repeat(3)}\n\n${REST}\\checktitle\n${FINAL.repeat(2)}\n`)],
    ['before the last line alone', paper(`${RESULTS.repeat(3)}\n\n${REST}\\checktitle\nThanks to all.\n`)],
    ['before a table the page ends with', paper(`${RESULTS.repeat(3)}\n\n\\checktitle\n${TABLE}`)],
    ['with a footnote on the page', paper(`${RESULTS}\\footnote{The note says a small thing.} ${RESULTS.repeat(2)}\n\n\\checktitle\n${REST}`)],
    ['in the first of two columns', paper(`${RESULTS.repeat(3)}\n\n\\checktitle\n${REST}`, '[twocolumn]')],
    ['on the last of several pages', paper(`${`${RESULTS.repeat(8)}\n\n`.repeat(12)}\\checktitle\n${REST}`)],
    // (what is missing stands on the line it stopped in: a table of one row, a formula)
    ['before a row of four cells on its line', paper(`${RESULTS.repeat(3)}\n\nComparison:\\checkhere{} \\begin{tabular}{|l|r|l|r|}\\hline TRUE & 1.50 & FALSE & 6.01\\\\\\hline\\end{tabular}.\n`)],
    ['before a row of three cells on its line', paper(`${RESULTS.repeat(3)}\n\nCase:\\checkhere{} \\begin{tabular}{|l|l|l|}\\hline FALSE & TRUE & NO CHANGE\\\\\\hline\\end{tabular}.\n`)],
    ['before the words that limit a statement', paper(`${RESULTS.repeat(3)}\n\nThe treatment helps every patient\\checkhere{} only under the conditions stated above.\n`)],
    ['before the condition of a hypothesis, a formula in it', paper(`${RESULTS.repeat(3)}\n\nWe accept the null hypothesis\\checkhere{} only under condition $x=0$.\n`)],
    ['before the references', paper(`${RESULTS.repeat(3)}\n\n\\checktitle\n\\begin{thebibliography}{9}\n\\bibitem{a} A. Author. A study of samples. 2020.\n\\end{thebibliography}\n`)],
    ['before a formula on its line', paper(`${RESULTS.repeat(3)}\n\nThus\\checkhere{} $\\mathrm{disease\\ free}\\ne\\mathrm{disease}$ in this table.\n`)],
  ])('%s', async (_, sources) => {
    expect(await endOf(sources)).toMatch(NO_END)
  }, 300_000)

  // (the paper's own source stops too, its figures frames: whose fault it is nothing tells, and the paper is not made)
  it.concurrent('nor where the paper itself ends early with its figures not drawn', async () => {
    const stops = `${CHECK}\\def\\endhere{\\ifGin@draft\\expandafter\\stop\\fi}\n`
    const body = `${RESULTS.repeat(3)}\n\nComparison:\\checkhere{} \\begin{tabular}{|l|r|l|r|}\\hline TRUE & 1.50 & FALSE & 6.01\\\\\\hline\\end{tabular}.\n\\endhere\n`
    expect(await endOf({ 'main.tex': doc(body), 'local.sty': stops })).toMatch(NO_END)
  }, 300_000)

  it.concurrent('and the same paper that runs to its end is made', async () => {
    expect(await endOf(paper(`${RESULTS.repeat(3)}\n\n${REST}${FINAL.repeat(2)}\n`))).toBe('made')
  }, 300_000)

  // (the marked compile makes the paper's pages, and the final pass alone, which sets the figures, another number)
  const FIGURES = ['one', 'two'].map((k) => `\\begin{figure}[p]\\centering\\rule{4cm}{3cm}\\caption{An unusual ${k} figure.}\\end{figure}\n`).join('')
  const figured = (last: string) => paper(`We show a Large Sample Study here.\n\\clearpage\n${FIGURES}\\clearpage\nThe figures end here.\n${last}`)
  it.concurrent('the PDF delivered is counted, not the log of the compile before it', async () => {
    expect(await endOf(figured('\\onemorepage\n'))).toMatch(
      /^cannot-typeset: the marked compile: compile: on TeX Live \d{4} the paper \(article\) makes 4 pages, arXiv's PDF has 3$/,
    )
  }, 300_000)
  it.concurrent('and one of as many pages is taken', async () => {
    expect(await endOf(figured(''))).toBe('made')
  }, 300_000)
})

// (arXiv's TeX and ours may differ in a page foot, in a picture's letters, in an entry: the last page then holds ink of arXiv's that
// ours lacks, and the paper is whole)
describe.skipIf(!docker)("a whole paper is made where arXiv's last page is not ours letter for letter", () => {
  const foot = (k: string) => `${CHECK}\\def\\@oddfoot{\\hfil ${k}\\hfil}\n`
  const picture = (k: string) => `${CHECK}\\def\\thediagram{\\setbox0\\vbox{\\hsize5cm\\hbox{Encoder ${k}}\\medskip\\hbox{Decoder ${k}}}\\pdfxform0\\pdfrefxform\\pdflastxform}\n`
  const body = `${RESULTS.repeat(3)}\n\n`
  const drawn = `${body}\\begin{center}\\thediagram\\end{center}\n\n${FINAL.repeat(2)}\n`
  const entries = (more: string) => `${body}\\begin{thebibliography}{9}\n\\bibitem{a} A. Author. A study of samples. 2020.\n${more}\\end{thebibliography}\n`
  it.concurrent.each([
    ['a page foot of another letter', { 'main.tex': doc(`${body}${FINAL.repeat(2)}\n`), 'local.sty': foot('2') }, { 'local.sty': foot('1') }],
    ["a picture's words, the text going on after it", { 'main.tex': doc(drawn), 'local.sty': picture('two') }, { 'local.sty': picture('one') }],
    ['one reference more', paper(entries('')), { 'main.tex': doc(entries('\\bibitem{b} B. Author. Another study of samples. 2021.\n')) }],
  ])('%s', async (_, sources, arxiv) => {
    const m = await prepareWhole(sources, arxiv)
    expect('ok' in m.end && m.end.ok ? 'made' : m.end).toBe('made')
    // (LaTeX's end was reached: nothing is compiled for it)
    expect(m.asked.length).toBeLessThanOrEqual(3)
    expect(paragraphPlaced(m, 'Our results hold', 'the original protocol.')).toBe(true)
  }, 300_000)
})

describe.skipIf(!docker)('a paper whose own class or file ends the document is whole', () => {
  const body = `${RESULTS.repeat(3)}\n\n${REST}${FINAL.repeat(2)}\n`
  const ending = (pre: string, text = body) => ({ 'main.tex': doc(text).replace('\\begin{document}', `${pre}\n\\begin{document}`), 'local.sty': CHECK })
  it.concurrent.each([
    // (LaTeX's own end never runs, nor any hook of it)
    ['a class with an end of its own', 3, String.raw`\makeatletter\def\enddocument{\par\vfil\penalty-\@M\csname @@end\endcsname}\makeatother`],
    // (LaTeX's end writes the number of pages into the .aux and this one does not: the pass after the draft is not the last)
    ["an end of its own where the figures are drawn, LaTeX's where they are not", 4, String.raw`\makeatletter\ifGin@draft\else\def\enddocument{\clearpage\@@end}\fi\makeatother`],
    ['a page of its own after the last', 3, String.raw`\AtEndDocument{\clearpage A closing page of the class.}`],
  ])('%s', async (_, compiles, pre) => {
    const m = await prepareWhole(ending(pre))
    expect('ok' in m.end && m.end.ok ? 'made' : m.end).toBe('made')
    // (nothing is compiled for it)
    expect(m.asked).toHaveLength(compiles)
    expect(placedHolding(m, FINAL.trim()).map(([page]) => page)).toEqual([1])
    expect(paragraphPlaced(m, 'The final statement', 'the remaining assumptions.')).toBe(true)
  }, 300_000)

  // (it never comes to an \end{document}: a stop of the paper's and one of our marks leave the same log)
  it.concurrent.each([
    ["\\stop at the document's end", ending(String.raw`\AtEndDocument{\clearpage\stop}`)],
    ['\\stop in its text, on the last of two pages', ending('', `${RESULTS.repeat(3)}\n\n\\clearpage\n${FINAL.repeat(2)}\\stop\n`)],
  ])('%s is not told from a stop of ours, and the refusal says that TeX stopped', async (_, sources) => {
    expect(await endOf(sources)).toMatch(NO_END)
  }, 300_000)
})

// (a package that compares the name of the references with the one it knew says an error and stops where our name marks changed it.
// The one compile more leaves out the name marks and those of the units on the lines TeX's errors name, both at once: §18.135)
describe.skipIf(!docker)('a paper our marks stop is made once they are off', () => {
  const START = 'Interpret these results under the usual conditions only if the label is unchanged.'
  const END = 'All observations are valid.'
  const stopped = (error: string) => {
    const names = `\\ProvidesPackage{names}\n\\let\\savedname\\refname\n\\def\\checklabel{\\let\\act\\relax\\ifx\\refname\\savedname\\else${error}\\let\\act\\stop\\fi\\act}\n`
    const text = `${RESULTS.repeat(3)}\n\n${START}\\checklabel{} ${END}\n\n${FINAL.repeat(2)}\n`
    return { 'main.tex': `\\documentclass{article}\n\\usepackage{names}\n\\begin{document}\n${text}\\end{document}\n`, 'names.sty': names }
  }
  it.concurrent("an error of the package's own, whose line is not read: every paragraph is the source's", async () => {
    const m = await prepareWhole(stopped('\\PackageError{names}{Unexpected name}{}'))
    expect('ok' in m.end && m.end.ok ? 'made' : m.end).toBe('made')
    expect(paragraphPlaced(m, START, END)).toBe(true)
  }, 300_000)

  // (TeX names the line of the paragraph the check stands in: it is written without marks, and read off arXiv's page, whole and once)
  it.concurrent("a command nothing defines: the paragraph on its line is the page's own words, the others the source's", async () => {
    const m = await prepareWhole(stopped('\\undefinedhere'))
    expect('ok' in m.end && m.end.ok ? 'made' : m.end).toBe('made')
    expect(unitHolding(m, START)).toMatchObject({ kind: 'inkorphan', content: [{ t: 'text', s: `${START} ${END}` }] })
    expect(m.units.filter((u) => JSON.stringify(u.content).includes('Interpret these results'))).toHaveLength(1)
    expect(placedHolding(m, START).map(([page, x]) => [page, x.lines.length])).toEqual([[1, 2]])
    expect(paragraphPlaced(m, 'Our results hold', 'the original protocol.')).toBe(true)
    expect(paragraphPlaced(m, 'The final statement', 'the remaining assumptions.')).toBe(true)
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
      // (a paragraph wholly in an argument the source reader takes for no text: read off the page)
      [['The tiny office', 'enough information.'], ['This is the beginning', 'with these words.']], ['Образец текста на другом языке.']],
    ['accents and ligatures', '', 'Café naïve façade. The tiny office files contain enough information.\n\nThe result in Straße was significantly better.\n\n',
      [['Café naïve façade.', 'enough information.'], ['The result in Straße', 'significantly better.']], []],
    ["a text that holds the keys' own words", '', `${RESULTS.repeat(3)}\n\nA useful description of width 86 gives the starting scale.\n\n`, [['Our results hold', 'the original protocol.'], ['A useful description of width 86', 'starting scale.']], []],
  ])('%s', async (_, pre, body, paragraphs, read) => {
    const m = await prepareWhole({ 'main.tex': doc(`${body}\\clearpage\n${KEYED}`).replace('\\title', `${pre}\\title`), 'local.sty': CHECK })
    expect('ok' in m.end && m.end.ok ? 'made' : m.end).toBe('made')
    // (the probe, the first pass and the pass it settles in: no compile more, no unit's marks taken off)
    expect(m.asked.length).toBeLessThanOrEqual(3)
    expect(unitHolding(m, 'width=')).toBeUndefined()
    for (const [start, end] of paragraphs) expect(paragraphPlaced(m, start!, end!), start).toBe(true)
    for (const w of read) expect(placedHolding(m, w).length, w).toBeGreaterThan(0)
  }, 300_000)

  it.concurrent("brackets in a cell inside an optional argument: no group is put round them", async () => {
    const cells = String.raw`\twocolumn[{\centering\begin{tabular}{ll}\toprule First item [left] & the first group \\ \midrule Second item [right] & the second group \\ \bottomrule\end{tabular}\par\bigskip}]`
    const m = await prepareWhole({ 'main.tex': doc(`${cells}\n${RESULTS.repeat(3)}\n`).replace('\\title', '\\usepackage{booktabs}\n\\title'), 'local.sty': CHECK })
    expect('ok' in m.end && m.end.ok ? 'made' : m.end).toBe('made')
    expect(m.asked.length).toBeLessThanOrEqual(3)
    for (const w of ['First item [left]', 'the second group']) expect(placedHolding(m, w), w).toHaveLength(1)
  }, 300_000)
})
