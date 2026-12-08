// @vitest-environment node
// A control symbol is one token whole (docs/PDF-READER.md §18.73): where the source reader trims a body's white space at its end,
// the space of a control space (`\ `, a backslash before a blank or a line's end) is the symbol's own, never the white space
// after it. Cut in two, `\def\newblock{\ }` (a bibliography style's) ended in a lone backslash, which the reader took for a
// command that reads on. Sources of our own, read through the source reader's public reading (loadProject) and its exports.
import { describe, expect, it } from 'vitest'
import { glueBody, inMemory, loadProject, readsOn } from '../../src/source/latex-front.ts'

type Piece = { t: string; s?: string; src?: string }
type Unit = { kind: string; pieces: Piece[] }
const enc = (s: string) => new TextEncoder().encode(s)
const words = (u: Unit) =>
  u.pieces
    .filter((p) => p.t === 'text')
    .map((p) => p.s)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()

describe('a body that ends in a control symbol reads nothing on', () => {
  it('a control space, a thin space and the escaped characters: none; a forced break looks ahead for its star and option', () => {
    for (const body of ['\\ ', 'and\\ ', '\\\n', '\\,', '\\;', '\\!', '\\%', '\\&', '\\#', '\\_'])
      expect([body, readsOn(body)]).toEqual([body, false])
    expect(readsOn('\\\\')).toBe(true)
    // (two backslashes and a blank: a forced break, then white space, whose look ahead goes on past it)
    expect(readsOn('\\\\ ')).toBe(true)
  })
})

describe('a glue body that ends in a control space keeps it whole', () => {
  it('the glue TeX reads is never a lone backslash at its end', () => {
    const g = glueBody('\\gap', new Map([['gap', '\\hskip 1em\\ ']]))
    expect(g).toBe('\\hskip 1em\\ ')
  })
})

describe('a bibliography style whose \\newblock is a control space', () => {
  it("a reference's journal name after \\newblock stays text of the reference", () => {
    const src = [
      '\\documentclass{article}',
      '\\begin{document}',
      'The running text of the paper.',
      '',
      '\\def\\newblock{\\ }',
      '\\begin{thebibliography}{1}',
      '\\bibitem{a} A.~Writer and B.~Reader.',
      '\\newblock A study of shaded regions.',
      '\\newblock {\\em Journal of Plain Results}, 12:1--9, 2020.',
      '\\end{thebibliography}',
      '\\end{document}',
      '',
    ].join('\n')
    const us = loadProject(inMemory(new Map([['main.tex', enc(src)]])), 'main.tex', { tables: true }).units as Unit[]
    const ref = us.filter((u) => words(u).includes('shaded regions'))
    expect(ref.length).toBe(1)
    expect(words(ref[0]!)).toContain('Journal of Plain Results')
  })
})
