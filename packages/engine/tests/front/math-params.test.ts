// @vitest-environment node
// A parameter a paper's macro sets where TeX sets it only in math is no prose (docs/PDF-READER.md §18.73): between `\left` and
// its `\right` (a `\middle` among them), and a script's base or operand, the group or token right before `_` or `^` or the
// operand right after one. Read as text, `\left\langle #1 \right\rangle` made the macro a wrapper of prose, and a call of it in
// a paragraph the reader reads as text put a formula's letters in a unit. Where the paper makes `_` or `^` a character of
// another kind (the underscore package, a \catcode), the script part does not apply. Sources of our own, read through the
// source reader's public reading (loadProject).
import { describe, expect, it } from 'vitest'
import { inMemory, loadProject } from '../../src/source/latex-front.ts'

type Piece = { t: string; s?: string; src?: string }
type Unit = { kind: string; pieces: Piece[] }
const enc = (s: string) => new TextEncoder().encode(s)
const doc = (preamble: string, body: string) =>
  `\\documentclass{article}\n${preamble}\n\\begin{document}\nThe running text of the paper.\n\n${body}\n\\end{document}\n`
const unitsOf = (preamble: string, body: string): Unit[] =>
  loadProject(inMemory(new Map([['main.tex', enc(doc(preamble, body))]])), 'main.tex').units
const words = (u: Unit) =>
  u.pieces
    .filter((p) => p.t === 'text')
    .map((p) => p.s)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
const read = (preamble: string, call: string) =>
  unitsOf(preamble, `We write ${call} here.`)
    .filter((u) => words(u).startsWith('We write'))
    .map(words)

const PS = '\\newcommand{\\ps}[1]{\\left\\langle #1 \\right\\rangle}'

describe('a parameter TeX sets only in math', () => {
  it('between \\left and \\right: no prose, the call one placeholder (it was a pair, its letters the unit’s)', () => {
    expect(read(PS, '\\ps{alpha words}')).toEqual(['We write here.'])
  })
  it('a wrapper handing it on, the group a script follows (`\\ps{#1}_{\\rho}`): no prose', () => {
    expect(read(`${PS}\n\\newcommand{\\psrreg}[1]{\\ps{#1}_{\\rho}}`, '\\psrreg{alpha words}')).toEqual(['We write here.'])
  })
  it('a script’s operand (`G_{#1}`): no prose', () => {
    expect(read('\\newcommand{\\gs}[1]{G_{#1}}', '\\gs{alpha words}')).toEqual(['We write here.'])
  })
  it('a script’s base (`#1^{\\!*}`): no prose', () => {
    expect(read('\\newcommand{\\kl}[1]{#1^{\\!*}}', '\\kl{alpha words}')).toEqual(['We write here.'])
  })
  it('in a paper whose \\catcode gives `_` and `^` no other kind: their own codes set again (natbib’s `=8`), `^^M` (a character TeX names by `^^`), a URL’s sanitizer inside a definition or a group, a code read (`\\chardef\\x=\\catcode94`)', () => {
    for (const pre of [
      '\\catcode`\\_=8 \\catcode`\\^=7',
      '\\catcode`\\^^M=13',
      '\\providecommand\\clean{\\catcode `\\^12\\catcode `\\_12\\relax}',
      '\\begingroup\n\\catcode`\\_\\active\n\\gdef\\clean{}\n\\endgroup',
      '{\\\\global\\catcode`\\_=12 }',
      '\\chardef\\hat=\\catcode94 \\catcode94=7',
    ])
      expect(read(`${pre}\n\\newcommand{\\gs}[1]{G_{#1}}`, '\\gs{alpha words}'), pre).toEqual(['We write here.'])
  })
  it('a macro never called whose body gives `_` another code under \\global: TeX never runs the body, `_` stays a script, the wrapper’s call one placeholder (read as the paper’s code, its math argument had been prose)', () => {
    expect(read('\\newcommand\\us{\\global\\catcode`\\_=12 }\n\\newcommand{\\gs}[1]{G_{#1}}', '\\gs{alpha words}')).toEqual([
      'We write here.',
    ])
  })
  it('the limit: a \\catcode under \\global inside a group is the group’s, as one in a body must be (TeX runs a body only when it is called, which the source alone does not tell), so a wrapper’s prose argument stays one placeholder: missing, never wrong', () => {
    for (const pre of [
      '{\\global\\catcode`\\_=12 }',
      '\\begingroup\n\\global \\catcode`\\_=12\n\\endgroup',
      '\\bgroup\\global\\catcode94=12 \\egroup',
    ])
      expect.soft(read(`${pre}\n\\newcommand{\\gs}[1]{G_{#1}}`, '\\gs{alpha words}'), pre).toEqual(['We write here.'])
  })
})

// (the parameter is prose where an argument that holds a paragraph is walked as the paragraphs it holds, a unit each; one TeX
// sets in math stays in the call's one placeholder. A direct call of such a body is one placeholder too: the character it sets
// beside its prose, `_` or `^^20`, is ink no unit holds, PDF-READER §18.129)
const paragraphs = (preamble: string, name: string) =>
  unitsOf(preamble, `We write \\${name}{alpha words\n\nbeta words} here.`)
    .map(words)
    .filter((w) => /^(?:alpha|beta) words$/.test(w))
const PROSE = ['alpha words', 'beta words']

describe('what stays text', () => {
  it('an escaped underscore beside the parameter (`\\textit{#1}\\_`): prose, as before; its direct call one placeholder', () => {
    expect(paragraphs('\\newcommand{\\under}[1]{\\textit{#1}\\_}', 'under')).toEqual(PROSE)
    expect(read('\\newcommand{\\under}[1]{\\textit{#1}\\_}', '\\under{alpha words}')).toEqual(['We write here.'])
  })
  it('a paper that makes `_` a character (the underscore package, a \\catcode): the script part does not apply', () => {
    for (const pre of ['\\usepackage{underscore}', '\\catcode`\\_=12'])
      expect(paragraphs(`${pre}\n\\newcommand{\\gs}[1]{G_{#1}}`, 'gs'), pre).toEqual(PROSE)
    // (and the control: in a paper that leaves `_` a script, the operand is math)
    expect(paragraphs('\\newcommand{\\gs}[1]{G_{#1}}', 'gs')).toEqual([])
  })
  it('a body defined inside a group that gives `_` another code: read as TeX reads it there, its `_` a character', () => {
    for (const pre of [
      '{\\catcode95=12 \\gdef\\plain#1{\\textbf{#1}_}}',
      '\\begingroup\\catcode`\\_=12\n\\gdef\\plain#1{\\textbf{#1}_}\\endgroup',
    ])
      expect(paragraphs(pre, 'plain'), pre).toEqual(PROSE)
    // (a body defined after that group closes: the script part applies)
    expect(paragraphs('{\\catcode95=12 \\gdef\\clean{}}\\gdef\\plain#1{\\textbf{#1}_}', 'plain')).toEqual([])
  })
  it('TeX’s character notation (`^^20`, a space) beside the parameter: no script, prose; `^^5f` names `_`, a script', () => {
    expect(paragraphs('\\newcommand{\\plain}[1]{\\textbf{#1}^^20}', 'plain')).toEqual(PROSE)
    expect(paragraphs('\\newcommand{\\gs}[1]{G^^5f{#1}}', 'gs')).toEqual([])
  })
})
