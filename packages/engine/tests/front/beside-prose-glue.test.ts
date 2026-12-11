// @vitest-environment node
// What a paper macro's body sets beside its one prose argument, where TeX's glue decides the space at the prose's edge
// (docs/PDF-READER.md §18.129): a review's two findings on the edge spaces. \unskip takes off the glue set right before it:
// nothing where that glue is the argument's own, the body's own word space unset where that is what it set last, the call one
// placeholder anywhere else (it would take off what the text before the call set, or what the tables cannot tell). \ignorespaces
// as the body's last token skips the blanks after the call, which the pair cannot show: one placeholder. A blank in a text
// argument is a space of the unit's text only where that argument is set in the line (a face command, a colour, a horizontal
// box); in a paragraph box, a cell's box or a table's environment it stands at a paragraph's or a cell's edge, where TeX sets
// none. Sources of our own, read through the source reader's public reading (loadProject).
import { describe, expect, it } from 'vitest'
import { inMemory, loadProject } from '../../src/source/latex-front.ts'

type Piece = { t: string; s?: string; src?: string }
type Unit = { kind: string; pieces: Piece[] }
const enc = (s: string) => new TextEncoder().encode(s)
const doc = (preamble: string, body: string) =>
  `\\documentclass{article}\n\\usepackage{xcolor,multirow,makecell}\n${preamble}\n\\begin{document}\nThe running text of the paper.\n\n${body}\n\\end{document}\n`
const unitsOf = (preamble: string, body: string): Unit[] =>
  loadProject(inMemory(new Map([['main.tex', enc(doc(preamble, body))]])), 'main.tex', { tables: true }).units
/** a unit's text pieces as they stand, nothing between them */
const plain = (u: Unit) =>
  u.pieces
    .filter((p) => p.t === 'text')
    .map((p) => p.s)
    .join('')
const holding = (us: Unit[], w: string) => us.filter((u) => plain(u).includes(w))
const opens = (u: Unit) => u.pieces.filter((p) => p.t === 'open').map((p) => p.src)

const JOINED = 'We use \\tagged{multi}modal models.'
/** the call the pair round its argument: the text of the unit that holds the argument's word, the pair's open beside it */
const pair = (def: string, body = JOINED, word = 'multi') => {
  const [u] = holding(unitsOf(def, body), word)
  return [def, u ? opens(u) : null, u ? plain(u) : null]
}
/** the call one placeholder: no unit holds the argument's word, the paragraph's unit holds the call's source */
const placeholder = (def: string, body = JOINED, word = 'multi', call = '\\tagged{multi}') => {
  const us = unitsOf(def, body)
  const [u] = holding(us, 'We use')
  return [def, holding(us, word).map(plain), u?.pieces.some((p) => p.t === 'ph' && p.src === call) ?? null]
}

describe('\\unskip after the prose or before it', () => {
  it('the body’s own word space it takes off is no space of the text: `\\textbf{#1} \\unskip` sets “multimodal”', () => {
    const def = '\\newcommand{\\tagged}[1]{\\textbf{#1} \\unskip}'
    expect(pair(def)).toEqual([def, ['\\tagged{'], 'We use multimodal models.\n'])
  })
  it('before the prose: `~\\unskip\\textbf{#1}` takes the tie’s glue off, no space before the argument', () => {
    const def = '\\newcommand{\\tagged}[1]{~\\unskip\\textbf{#1}}'
    expect(pair(def, 'We use\\tagged{multi}modal models.')).toEqual([def, ['\\tagged{'], 'We usemultimodal models.\n'])
  })
  it('a space set earlier on that side by something else stays: `\\textbf{#1}~ \\unskip` sets “multi modal”', () => {
    const def = '\\newcommand{\\tagged}[1]{\\textbf{#1}~ \\unskip}'
    expect(pair(def)).toEqual([def, ['\\tagged{'], 'We use multi modal models.\n'])
  })
  it('the argument’s own glue (the prose and braces before it) it takes off is nothing to the pair: `\\textbf{#1}\\unskip`', () => {
    for (const def of ['\\newcommand{\\tagged}[1]{\\textbf{#1}\\unskip}', '\\newcommand{\\tagged}[1]{{#1}\\unskip}'])
      expect(pair(def)).toEqual([def, ['\\tagged{'], 'We use multimodal models.\n'])
  })
  it('nothing the body set before it: it takes off what the text before the call set, the call one placeholder', () => {
    const def = '\\newcommand{\\tagged}[1]{\\unskip\\textbf{#1}}'
    expect(placeholder(def)).toEqual([def, [], true])
  })
  it('after anything else the body set (a penalty, a box’s end, a colour’s end): not told, the call one placeholder', () => {
    for (const def of [
      '\\newcommand{\\tagged}[1]{\\textbf{#1} \\nobreak\\unskip}',
      '\\newcommand{\\tagged}[1]{\\mbox{#1 }\\unskip}',
      '\\newcommand{\\tagged}[1]{\\textcolor{red}{#1 }\\unskip}',
    ])
      expect(placeholder(def)).toEqual([def, [], true])
  })
})

describe('\\ignorespaces', () => {
  it('as the body’s last token (nothing but braces after it) it skips the blanks after the call: one placeholder', () => {
    for (const def of [
      '\\newcommand{\\tagged}[1]{\\textbf{#1}\\ignorespaces}',
      '\\newcommand{\\tagged}[1]{{\\textbf{#1}\\ignorespaces}}',
    ])
      expect(placeholder(def, 'We use \\tagged{multi} modal models.', 'multi')).toEqual([def, [], true])
  })
  it('elsewhere it is nothing: `\\ignorespaces\\textbf{#1}`', () => {
    const def = '\\newcommand{\\tagged}[1]{\\ignorespaces\\textbf{#1}}'
    expect(pair(def)).toEqual([def, ['\\tagged{'], 'We use multimodal models.\n'])
  })
})

describe('a blank at the edge of a box of its own: none in a paragraph box, a cell’s box, a table’s environment', () => {
  const BOXED = 'We read (\\tagged{alpha}) here.'
  it('a paragraph box: `\\parbox{2cm}{#1 }`, `\\parbox{2cm}{ #1}` set “(alpha)”', () => {
    for (const def of ['\\newcommand{\\tagged}[1]{\\parbox{2cm}{#1 }}', '\\newcommand{\\tagged}[1]{\\parbox{2cm}{ #1}}'])
      expect(pair(def, BOXED, 'alpha')).toEqual([def, ['\\tagged{'], 'We read (alpha) here.\n'])
  })
  it('a cell’s box: `\\makecell{ #1 }`, `\\shortstack{ #1 }`, `\\multirow{2}{*}{ #1 }`', () => {
    for (const def of [
      '\\newcommand{\\tagged}[1]{\\makecell{#1 }}',
      '\\newcommand{\\tagged}[1]{\\makecell{ #1}}',
      '\\newcommand{\\tagged}[1]{\\shortstack{#1 }}',
      '\\newcommand{\\tagged}[1]{\\shortstack{ #1}}',
      '\\newcommand{\\tagged}[1]{\\multirow{2}{*}{#1 }}',
      '\\newcommand{\\tagged}[1]{\\multirow{2}{*}{ #1}}',
    ])
      expect(pair(def, BOXED, 'alpha')).toEqual([def, ['\\tagged{'], 'We read (alpha) here.\n'])
  })
  it('a table’s environment in a cell: `\\begin{tabular}{c}#1 \\end{tabular}`, `\\begin{tabular}{c} #1\\end{tabular}`', () => {
    for (const def of [
      '\\newcommand{\\tagged}[1]{\\begin{tabular}{c}#1 \\end{tabular}}',
      '\\newcommand{\\tagged}[1]{\\begin{tabular}{c} #1\\end{tabular}}',
    ]) {
      const us = unitsOf(def, '\\begin{tabular}{ll}\nHead & (\\tagged{alpha}) \\\\\n\\end{tabular}')
      const [u] = holding(us, 'alpha')
      expect([def, u?.kind, u ? opens(u) : null, u ? plain(u) : null]).toEqual([def, 'cell', ['\\tagged{'], ' (alpha) '])
    }
  })
  it('the same blank set in the line is a space of the text: `\\textbf{#1 }`, `\\mbox{#1 }` set “multi modal”', () => {
    for (const def of ['\\newcommand{\\tagged}[1]{\\textbf{#1 }}', '\\newcommand{\\tagged}[1]{\\mbox{#1 }}'])
      expect(pair(def)).toEqual([def, ['\\tagged{'], 'We use multi modal models.\n'])
  })
})
