// What opening a paper costs, held to its source's length: a count of the reading's work, never a clock. The scope of a definition
// was read again from the definition at every later call of a macro (source/latex-front.ts envEnd), and the paper's files again for
// every command a macro's body names (bodiesIn): a bibliography of 160 entries took 45 seconds of CPU. Each source here is written
// at two sizes: twice the source, about twice the work.
import { describe, expect, it } from 'vitest'
import { openPaper } from '../../src/index.ts'

/** the work of opening a source: the regular expressions run, and the characters handed whole to a replace or a matchAll */
function workOf(files: Record<string, string>): number {
  const enc = new TextEncoder()
  const given = new Map(Object.entries(files).map(([name, text]) => [name, enc.encode(text)]))
  const { exec } = RegExp.prototype,
    { replace, matchAll } = String.prototype
  let work = 0
  RegExp.prototype.exec = function (s) {
    work++
    return exec.call(this, s)
  }
  String.prototype.replace = function (this: string, ...a: Parameters<typeof replace>) {
    work += this.length
    return replace.apply(this, a)
  } as typeof replace
  String.prototype.matchAll = function (this: string, ...a: Parameters<typeof matchAll>) {
    work += this.length
    return matchAll.apply(this, a)
  } as typeof matchAll
  try {
    openPaper(given)
  } finally {
    RegExp.prototype.exec = exec
    Object.assign(String.prototype, { replace, matchAll })
  }
  return work
}
const times = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('')
/** a macro's name of letters, one for each number */
const named = (i: number) =>
  `x${String(i).replace(/\d/g, (d) => 'abcdefghij'[Number(d)]!)}`
const article = (body: string, preamble = '') => ({
  'main.tex': `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`,
})
/** the work at twice the size against the work at the size */
const growth = (files: (n: number) => Record<string, string>, n: number) => workOf(files(2 * n)) / workOf(files(n))

describe('the work of opening a paper grows as its source does', () => {
  it('a bibliography whose head defines its macros, each entry calling them', () => {
    const head = '\\makeatletter\n\\providecommand\\doi[1]{doi: #1}\n\\def\\bibinfo#1#2{#2}\n\\let\\bibnamefont\\relax\n'
    const files = (n: number) => ({
      ...article('Words of a paragraph.\n\\bibliography{refs}', '\\newcommand{\\ben}{\\begin{enumerate}}\n'),
      'main.bbl': `\\begin{thebibliography}{99}\n${head}${times(n, (i) => `\\bibitem{k${i}} \\bibnamefont{Writer}, \\bibinfo{title}{A title of words}, \\doi{10.1/${i}}.\n`)}\\end{thebibliography}\n`,
    })
    expect(growth(files, 200)).toBeLessThan(2.2)
  })
  it('definitions and calls of them through one environment, none undone', () => {
    const files = (n: number) =>
      article(
        `\\begin{quote}\n${times(n, (i) => `\\newcommand{\\${named(i)}}{word}Text \\${named(i)} here.\n\n`)}\\end{quote}`,
        '\\newcommand{\\ben}{\\begin{enumerate}}\n',
      )
    expect(growth(files, 200)).toBeLessThan(2.2)
  })
  it('definitions each in a group of its own, undone at its end', () => {
    const files = (n: number) =>
      article(
        `\\begin{quote}\n${times(n, () => '{\\def\\inner{word}Text \\inner{} here.}\n\n')}\\end{quote}`,
        '\\newcommand{\\ben}{\\begin{enumerate}}\n',
      )
    expect(growth(files, 200)).toBeLessThan(2.2)
  })
  it('a macro that stores its text and calls the paper’s others', () => {
    const files = (n: number) =>
      article(
        'Words \\keep{of a paragraph}.',
        `${times(n, (i) => `\\newcommand{\\${named(i)}}{word}\n`)}\\newcommand{\\keep}[1]{\\def\\kept{#1}${times(n, (i) => `\\${named(i)} `)}\\kept}\n`,
      )
    expect(growth(files, 200)).toBeLessThan(2.2)
  })
})
