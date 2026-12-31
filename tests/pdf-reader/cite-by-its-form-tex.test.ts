// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { docker } from './helpers/tex'
import { laidBack, placedHolding, prepareWhole, unitHolding } from './helpers/whole-prepare'

// A citation whose class defines its command with no argument (docs/PDF-READER.md §18.137), from the source to the page: its keys
// written over several lines, a comment after one and lines of comments between them. The paper is ours, TeX runs in the pinned
// image, and arXiv's PDF is the paper's own compile

const doc = (call: string) => String.raw`\documentclass{article}
\makeatletter
\let\oldcite\cite
\def\cite{\ours@start23}
\def\ours@start#1#2{\oldcite}
\makeatother
\begin{document}
Our own words cite \cite{a} once and go on.

Earlier work ${call} also reports this finding.
\begin{thebibliography}{2}
\bibitem{a} A source.
\bibitem{b} Another source.
\end{thebibliography}
\end{document}
`

describe.skipIf(!docker)('a citation whose class defines its command with no argument, its keys on several lines', () => {
  it.concurrent.each([
    ['a comment after a key', '\\cite{a,% one\n b}'],
    ['two lines of comments between the keys', '\\cite{a,% one\n% second\n b}'],
    ['three, and one before the first key', '\\cite{%\n  a,% one\n  % second\n%\n b}'],
  ])('%s: the paragraph is laid, its call one piece of it', async (_, call) => {
    const m = await prepareWhole({ 'main.tex': doc(call) })
    expect('ok' in m.end && m.end.ok ? 'made' : m.end).toBe('made')
    const [[page, x] = []] = placedHolding(m, 'also reports this finding.')
    const laid = laidBack(m, page!).members.find((l) => l.ord === x!.ord)
    const content = unitHolding(m, 'also reports this finding.')!.content as { t: string; s?: string; src?: string }[]
    expect([laid?.state, ...content.map((p) => p.src ?? p.s!.trim())]).toEqual(['laid', 'Earlier work', call, 'also reports this finding.'])
  }, 300_000)
})
