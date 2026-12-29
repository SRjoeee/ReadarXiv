// What opening a paper costs, held to its source's length: a count of the reading's work, never a clock. The scope of a definition
// was read again from the definition at every later call of a macro (source/latex-front.ts envEnd), and the paper's files again for
// every command a macro's body names (bodiesIn): a bibliography of 160 entries took 45 seconds of CPU. Which macros may close an
// environment (Meanings) is asked at every call and every opening, and answered anew only where a definition changed it. Each
// source here is written at two sizes: twice the source, about twice the work.
import { describe, expect, it } from 'vitest'
import { openPaper } from '../../src/index.ts'

/** the work of opening a source: the regular expressions run, the characters handed whole to a replace or a matchAll, and the steps
 *  through what the reading keeps (a name looked up in a map or put in a set, a map's entry or an array's item enumerated) */
function workOf(files: Record<string, string>): number {
  const enc = new TextEncoder()
  const given = new Map(Object.entries(files).map(([name, text]) => [name, enc.encode(text)]))
  const { exec } = RegExp.prototype,
    { replace, matchAll } = String.prototype,
    { get } = Map.prototype,
    { add } = Set.prototype,
    { filter, some, findIndex } = Array.prototype,
    entries = Object.getPrototypeOf(new Map().values()) as { next: () => IteratorResult<unknown> },
    { next } = entries
  let work = 0
  const each = (f: (...a: never[]) => unknown) =>
    function (this: unknown[], ...a: never[]) {
      work += this.length
      return f.apply(this, a)
    }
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
  Map.prototype.get = function (k) {
    work++
    return get.call(this, k)
  }
  Set.prototype.add = function (v) {
    work++
    return add.call(this, v)
  }
  entries.next = function () {
    work++
    return next.call(this)
  }
  Object.assign(Array.prototype, { filter: each(filter), some: each(some), findIndex: each(findIndex) })
  try {
    openPaper(given)
  } finally {
    RegExp.prototype.exec = exec
    Object.assign(String.prototype, { replace, matchAll })
    Map.prototype.get = get
    Set.prototype.add = add
    entries.next = next
    Object.assign(Array.prototype, { filter, some, findIndex })
  }
  return work
}
const times = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('')
/** a macro's name of letters, one for each number */
const named = (i: number) => `word${String(i).replace(/\d/g, (d) => 'abcdefghij'[Number(d)]!)}`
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
  it('macros that call one another in a chain, its first called again and again', () => {
    const files = (n: number) =>
      article(
        `\\begin{equation}${`\\${named(0)} `.repeat(n)}\\end{equation}`,
        `\\newcommand{\\ben}{\\begin{enumerate}}\n${times(n, (i) => `\\def\\${named(i)}{\\${named(i + 1)}}\n`)}`,
      )
    expect(growth(files, 200)).toBeLessThan(2.2)
  })
  it('many definitions and many short environments', () => {
    const files = (n: number) => ({
      ...article(times(n, () => 'Words.\n\\begin{equation}x\\end{equation}\n'), '\\input{symbols}\n'),
      'symbols.tex': times(n, (i) => `\\def\\${named(i)}{x}\n`),
    })
    expect(growth(files, 400)).toBeLessThan(2.2)
  })
  it('many definitions and many environments that hold one of their own', () => {
    const files = (n: number) =>
      article(
        times(n, () => 'Words.\n\\begin{equation}\\def\\inner{x}\\inner\\end{equation}\n'),
        `\\newcommand{\\ben}{\\begin{enumerate}}\n${times(n, (i) => `\\def\\${named(i)}{x}\n`)}`,
      )
    expect(growth(files, 200)).toBeLessThan(2.2)
  })
  it('a macro redefined in each of many environments beside a chain of others: no dearer where its own answer was asked', () => {
    const files = (changed: string) => (n: number) => ({
      ...article(
        times(n, () => `Words.\n\\begin{equation}\\${named(0)} \\foo \\renewenvironment{${changed}}{}{}\\relax\n\\end{equation}\n`),
        '\\input{symbols}\n',
      ),
      'symbols.tex': `\\def\\hint{\\begin{quote}}\n\\newenvironment{foo}{z}{}\n\\newenvironment{baz}{z}{}\n${times(n, (i) => `\\def\\${named(i)}{\\let\\scratch\\${named(i + 1)}}\n`)}`,
    })
    expect(growth(files('foo'), 400)).toBeLessThan(2.2)
    expect(growth(files('baz'), 400)).toBeLessThan(2.2)
    expect(workOf(files('foo')(400)) / workOf(files('baz')(400))).toBeLessThan(1.1)
  })
})
