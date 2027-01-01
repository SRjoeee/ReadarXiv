// @vitest-environment node
// A paragraph that opens with a macro of the paper's own, `\ours`: TeX sets the macro's ink before the unit's start mark, its
// opening point before it, which the start mark closes (own/stream.ts ownedOf). Read as an opening alone, the piece was to end
// where the text after it begins, which stands past that mark: no such text was found, and the unit was told it had lost a piece.
// The flag alone costs a unit little, but the words of others inside its range are then left in its text: a paragraph that
// crosses the column over the authors' note, which AASTeX sets at the foot of the column inside its body, read on "…
// Corresponding author: …" and stayed the original's whole. A paper of our own, TeX in the pinned image, arXiv's PDF its own compile.
import { beforeAll, describe, expect, it } from 'vitest'
import { docker } from './helpers/tex'
import { laidBack, placedHolding, type Prepared, prepareWhole } from './helpers/whole-prepare'

const said = (n: number, what: string) =>
  Array.from({ length: n }, (_, k) => `The ${what} sentence number ${k + 1} of ours says a little more of what we did in our own work.`).join(' ')
// (the macro's word ends in no letter the words after it begin with: one that did would pass for the start of them)
const PAPER = String.raw`\documentclass[twocolumn]{aastex701}
\newcommand{\ours}{Tern}
\newcommand{\theirs}{Petrel-Skua-Auk}
\begin{document}
\title{A paper of our own words}
\correspondingauthor{Ann Author}
\author{Ann Author}
\affiliation{An institute of our own}
\email{ann@example.org}
\begin{abstract}A short abstract of our own words.\end{abstract}
\section{First}
${said(9, 'filling')}

\ours\ keeps to its column in this short paragraph of ours.

\begin{minipage}{2cm}
\theirs{} opens a narrow paragraph of ours and goes on for some lines.
\end{minipage}

\ours{} leads a long paragraph of ours. ${said(13, 'crossing')} Here the long paragraph ends.

${said(30, 'closing')}
\end{document}
`

describe.skipIf(!docker)("a paper's macro at a paragraph's head, its point read once", () => {
  let made: Prepared
  beforeAll(async () => {
    made = await prepareWhole({ 'main.tex': PAPER })
  }, 300_000)
  /** the text a reader gets on page 1 of the paragraph that holds `words`, and its lines' left ends */
  const laid = (words: string) => {
    const unit = placedHolding(made, words).find(([page]) => page === 1)?.[1]
    const lines = laidBack(made, 1).members.flatMap((m) => (m.ord === unit?.ord && m.state === 'laid' ? m.lines : []))
    return {
      text: lines.map((l) => l[3].map((i) => i.s).join('').trim()).join(' '),
      lefts: [...new Set(lines.map((l) => Math.round(l[1] / 100)))],
    }
  }

  it('is laid across the column, the note between its two parts none of its text', () => {
    const { text, lefts } = laid('Here the long paragraph ends')
    expect(text).toMatch(/^Tern leads a long paragraph of ours\. .* Here the long paragraph ends\.$/)
    expect(text).not.toMatch(/Corresponding|example/)
    expect(lefts).toHaveLength(2)
  })
  it('takes the macro\'s ink whole where it is set over the end of a line', () => {
    expect(laid('opens a narrow paragraph').text.replace(/\s/g, '')).toMatch(/^Petrel-Skua-Aukopensanarrow/)
    const [, unit] = placedHolding(made, 'opens a narrow paragraph')[0]!
    expect(unit.els![0]![1].ink).toHaveLength(2)
  })
  it('sets its word once in a paragraph of one column, and the space `\\ ` after it', () =>
    expect(laid('keeps to its column').text).toBe('Tern keeps to its column in this short paragraph of ours.'))
})
