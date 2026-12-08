// @vitest-environment node
// A command reads what its definition says (docs/PDF-READER.md §18.73): TeX's primitives by TeX's syntax (\par, \else, \fi take
// nothing), LaTeX's own commands by their definitions in latex.ltx and the standard class (tex-args.ts, generated), a paper's
// own by its own definition; only a command the reader cannot see (a package's the role table does not know) reads on, taking
// the groups after it. And its companion: a parameter a body hands to \footnote, \footnotetext or \thanks is a note, a unit of
// its own as the direct call's. Sources of our own, read through the source reader's public reading (loadProject).
import { describe, expect, it } from 'vitest'
import { inMemory, loadProject } from '../../src/source/latex-front.ts'
import { KERNEL_NO_ARGUMENT, takesNoArgument } from '../../src/source/tex-args.ts'

type Piece = { t: string; s?: string; src?: string; unit?: Unit }
type Unit = { kind: string; pieces: Piece[]; nested?: boolean }
const enc = (s: string) => new TextEncoder().encode(s)
const doc = (preamble: string, body: string) =>
  `\\documentclass{article}\n\\usepackage{graphicx,xcolor}\n${preamble}\n\\begin{document}\nThe running text of the paper.\n\n${body}\n\\end{document}\n`
const unitsOf = (preamble: string, body: string): Unit[] =>
  loadProject(inMemory(new Map([['main.tex', enc(doc(preamble, body))]])), 'main.tex', { tables: true }).units
const words = (u: Unit) =>
  u.pieces
    .filter((p) => p.t === 'text')
    .map((p) => p.s)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
const holding = (us: Unit[], w: string) => us.filter((u) => words(u).includes(w))
const figure = (inner: string) => `\\begin{figure}\n\\centering\n${inner}\n\\includegraphics{a.pdf}\n\\caption{A caption.}\n\\end{figure}`

describe('a wrapper whose body opens with TeX’s \\par: \\par takes nothing, the group after it is the body’s', () => {
  const LEGEND = '\\newcommand{\\figlegend}[1]{\\par{\\centering\\footnotesize\\sffamily #1\\par}\\smallskip}'
  it('its argument is prose: a unit of its words (\\par took the group, the call was one placeholder)', () => {
    const us = unitsOf(LEGEND, figure('\\figlegend{Higher bars are better on every task.}'))
    expect(holding(us, 'Higher').map(words)).toEqual(['Higher bars are better on every task.'])
  })
  it('a legend of two-parameter items inside it (a swatch, a label): one unit of the labels, each swatch a placeholder', () => {
    const ITEMS = [
      LEGEND,
      '\\newcommand{\\legbox}[1]{\\textcolor{#1}{\\rule{0.8em}{0.8em}}}',
      '\\newcommand{\\legitem}[2]{\\mbox{#1\\,#2}\\hspace{1.1em}}',
    ].join('\n')
    const body = figure(
      [
        '\\figlegend{%',
        '  \\legitem{\\legbox{red}}{Answer at once}%',
        '  \\legitem{\\legbox{blue}}{Shorten first}%',
        '  \\legitem{\\legbox{gray}}{Other}}',
      ].join('\n'),
    )
    const us = unitsOf(ITEMS, body)
    const [u, ...more] = holding(us, 'Answer')
    expect(more).toEqual([])
    expect(words(u!)).toBe('Answer at once Shorten first Other')
    expect(u!.pieces.some((p) => p.t === 'ph' && p.src === '\\legbox{red}')).toBe(true)
  })
})

describe('a conditional’s branches: \\else and \\fi take nothing', () => {
  const PRE = '\\newif\\ifbrief\n'
  // (but a parameter in one branch alone is one TeX may skip: the body sets it on some runs only, so it is no text of the call's,
  // PDF-READER §18.73; one every branch sets alike is set on every run, whichever branch TeX takes)
  it('a parameter after \\else alone is a branch TeX may skip: no text', () => {
    const us = unitsOf(
      `${PRE}\\newcommand{\\aside}[1]{\\ifbrief\\else #1\\par\\fi}`,
      '\\aside{The cache is cleared on every restart.}',
    )
    expect(holding(us, 'cache')).toEqual([])
  })
  it('a parameter every branch sets alike is the body’s prose', () => {
    const us = unitsOf(
      '\\newcommand{\\adapt}[1]{\\ifdim\\linewidth>10cm #1\\else\\textit{#1}\\fi}',
      'We read \\adapt{the cache is cleared} here.',
    )
    expect(holding(us, 'cache').map(words)).toEqual(['We read the cache is cleared here.'])
  })
  it('a parameter after \\fi is the body’s prose', () => {
    const us = unitsOf(
      `${PRE}\\newcommand{\\lead}[1]{\\ifbrief\\par\\fi #1}`,
      'Before the call.\n\n\\lead{The second method needs no training.}',
    )
    expect(holding(us, 'second method').map(words)).toEqual(['The second method needs no training.'])
  })
})

describe('a name the paper defines takes what its own definition says, the kernel\'s table only where it does not define it', () => {
  it('a kernel command of no argument the paper redefines to take one (\\S): the group after it is its argument, no text', () => {
    // (the paper's \S sets a label: its key has no ink. Asked of the name alone, the kernel's \S took nothing, and the
    // wrapper's parameter was read as prose, a pair in the paragraph at the call)
    const us = unitsOf(
      '\\renewcommand{\\S}[1]{\\label{#1}}\n\\newcommand{\\sectionlabel}[1]{\\S{#1}}',
      'We read \\sectionlabel{method overview} here.',
    )
    expect(holding(us, 'method')).toEqual([])
    expect(holding(us, 'We read')[0]!.pieces.some((p) => p.t === 'ph' && p.src === '\\sectionlabel{method overview}')).toBe(
      true,
    )
  })
  it('one the paper redefines with no parameter (a class\'s \\large) still takes none: the group after it is the body\'s', () => {
    const us = unitsOf(
      '\\renewcommand{\\large}{\\fontsize{14}{16}\\selectfont}\n\\newcommand{\\head}[1]{\\large{#1}}',
      'We read \\head{the larger words} here.',
    )
    expect(holding(us, 'larger').map(words)).toEqual(['We read the larger words here.'])
  })
  it('one the paper \\let to a command that takes an argument: no text after it', () => {
    const us = unitsOf(
      '\\let\\S\\label\n\\newcommand{\\sectionlabel}[1]{\\S{#1}}',
      'We read \\sectionlabel{method overview} here.',
    )
    expect(holding(us, 'method')).toEqual([])
  })
})

describe('a command that does read on keeps its arguments', () => {
  it('LaTeX’s commands that read an optional argument are not in the table (\\item, \\bibitem, \\linebreak, \\sqrt)', () => {
    for (const n of ['item', 'bibitem', 'linebreak', 'pagebreak', 'sqrt', 'footnotemark', 'today', 'RequirePackage'])
      expect([n, takesNoArgument(n)]).toEqual([n, false])
    // (and the kernel's part is a definition's: \newline, \centering, \selectfont's font declarations, \maketitle)
    for (const n of ['newline', 'centering', 'bfseries', 'small', 'maketitle', 'par', 'else', 'fi'])
      expect([n, takesNoArgument(n)]).toEqual([n, true])
    expect(KERNEL_NO_ARGUMENT.length).toBeGreaterThan(500)
  })
  it('a wrapper of \\item, which reads an optional label on: \\item takes what follows it, as before (no prose of the call’s)', () => {
    const us = unitsOf(
      '\\newcommand{\\step}[2]{\\item[#1] #2}',
      '\\begin{description}\n\\step{First}{Read the input once.}\n\\end{description}\n\nThe paragraph after it.',
    )
    expect(holding(us, 'First')).toEqual([])
    expect(holding(us, 'Read the input')).toEqual([])
    expect(holding(us, 'paragraph after').map(words)).toEqual(['The paragraph after it.'])
  })
  it('a command of a package the reader cannot see still takes the groups after it (its parameter no prose)', () => {
    const us = unitsOf(
      '\\newcommand{\\pkgwrap}[1]{\\someunseenpackagecommand{x} #1}',
      '\\pkgwrap{Hidden words of an unseen command.}\n\nThe paragraph after it.',
    )
    expect(holding(us, 'Hidden')).toEqual([])
    expect(holding(us, 'paragraph after').map(words)).toEqual(['The paragraph after it.'])
  })
})

describe('a parameter handed to a note command is a note, a unit of its own as the direct call’s', () => {
  const nestedIn = (us: Unit[], w: string) =>
    us.filter((u) => u.pieces.some((p) => p.t === 'nested' && p.unit && words(p.unit).includes(w)))
  it('\\footnote{#1}: a footnote unit nested in its paragraph, as \\footnote written directly', () => {
    const us = unitsOf(
      '\\newcommand{\\fn}[1]{\\footnote{#1}}',
      'The method is fast.\\fn{Measured on one core.} It is also small.\\footnote{Under a megabyte.}',
    )
    expect(holding(us, 'Measured').map((u) => [u.kind, words(u)])).toEqual([['footnote', 'Measured on one core.']])
    expect(holding(us, 'Under').map((u) => [u.kind, words(u)])).toEqual([['footnote', 'Under a megabyte.']])
    expect(nestedIn(us, 'Measured').map(words)).toEqual(['The method is fast. It is also small.'])
  })
  it('\\footnotetext{#1} and \\thanks{#1}: each a footnote unit', () => {
    const us = unitsOf(
      '\\newcommand{\\ft}[1]{\\footnotemark\\footnotetext{#1}}\n\\newcommand{\\ack}[1]{\\thanks{#1}}',
      '\\title{A title\\ack{Funded by a grant of our own.}}\n\\author{Ada Lovelace}\n\\maketitle\nA sentence.\\ft{A note set apart.} More text.',
    )
    expect(holding(us, 'Funded').map((u) => u.kind)).toEqual(['footnote'])
    expect(holding(us, 'set apart').map((u) => [u.kind, words(u)])).toEqual([['footnote', 'A note set apart.']])
  })
  it('a note command with an optional mark beside a conditional (\\note[2][]{\\if!#1!…\\footnotetext{#2}\\else…\\fi}): the note its own unit', () => {
    const NOTE = [
      '\\newcommand{\\authnote}[2][]{%',
      '\\if!#1!%',
      '\\stepcounter{footnote}\\footnotetext{#2}%',
      '\\else%',
      '{\\renewcommand\\thefootnote{#1}\\footnotetext{#2}}%',
      '\\fi}',
    ].join('\n')
    const us = unitsOf(NOTE, 'Text of the paper.\\authnote{Corresponding author.} More text.')
    expect(holding(us, 'Corresponding').map((u) => [u.kind, words(u)])).toEqual([['footnote', 'Corresponding author.']])
    expect(holding(us, 'More text').map(words)).toEqual(['Text of the paper. More text.'])
  })
})
