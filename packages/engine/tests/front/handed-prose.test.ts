// @vitest-environment node
// A paper's macro whose body hands a parameter to another paper macro's prose argument (docs/PDF-READER.md §18.73): the
// parameter is prose too, as a parameter the body sets in \textbf is. Each body read once, after the bodies it calls, a cycle
// none; handed only through a callee defined once that sets nothing of its own beside the argument (no word, mark, space or
// break: the wrapper's call is a pair round the argument alone), and kept by a wrapper only where it sets nothing of its own
// either; a definition in a style or class file the paper ships keeping exactly the reading it had (a class's macros are its
// typesetting machinery), and a name defined more than once keeping the rule of several definitions. A call inside a formula
// is the formula's, as before. Sources of our own, read through the source reader's public reading (loadProject).
import { describe, expect, it } from 'vitest'
import { inMemory, loadProject } from '../../src/source/latex-front.ts'

type Piece = { t: string; s?: string; src?: string }
type Unit = { kind: string; pieces: Piece[] }
const enc = (s: string) => new TextEncoder().encode(s)
const doc = (preamble: string, body: string) =>
  `\\documentclass{article}\n\\usepackage{xcolor}\n${preamble}\n\\begin{document}\nThe running text of the paper.\n\n${body}\n\\end{document}\n`
const unitsOf = (preamble: string, body: string, more: [string, string][] = []): Unit[] =>
  loadProject(
    inMemory(new Map([['main.tex', enc(doc(preamble, body))], ...more.map(([f, t]): [string, Uint8Array] => [f, enc(t)])])),
    'main.tex',
  ).units
const words = (u: Unit) =>
  u.pieces
    .filter((p) => p.t === 'text')
    .map((p) => p.s)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
const holding = (us: Unit[], w: string) => us.filter((u) => words(u).includes(w))
const placeholders = (u: Unit) => u.pieces.filter((p) => p.t === 'ph').map((p) => p.src)

// (a highlight of the shape a paper uses for its run-in headings and its terms: a box of a colour, the text its second argument)
const HLBOX = '\\newcommand{\\hlbox}[2]{{\\setlength{\\fboxsep}{1pt}\\colorbox{#1}{#2}}}'
const HLY = '\\newcommand{\\hlY}[1]{\\hlbox{yellow}{#1}}'

describe('two levels: a parameter handed to another paper macro’s prose argument', () => {
  it('in a paragraph: the argument’s words are the paragraph’s (they were one placeholder, no word of it sent)', () => {
    const us = unitsOf(`${HLBOX}\n${HLY}`, 'We measure the \\hlY{catalog concentration} of the users.')
    expect(holding(us, 'We measure').map(words)).toEqual(['We measure the catalog concentration of the users.'])
  })
  it('a heading made of such calls alone: a unit of its own (it was none)', () => {
    const us = unitsOf(
      `${HLBOX}\n${HLY}`,
      '\\subsubsection{\\textcolor{red}{\\hlY{\\textbf{Leakage}}}}\\label{s:l}\nThe attack reads the memory.',
    )
    expect(holding(us, 'Leakage').map((u) => [u.kind, words(u)])).toEqual([['heading', 'Leakage']])
  })
  it('a .tex macro handing it to the prose argument of a macro a style file defines: that macro’s own reading', () => {
    const sty = `\\ProvidesPackage{hl}\n${HLBOX}\n`
    const us = unitsOf(`\\usepackage{hl}\n${HLY}`, 'We measure the \\hlY{catalog concentration} of the users.', [
      ['hl.sty', sty],
    ])
    expect(holding(us, 'We measure').map(words)).toEqual(['We measure the catalog concentration of the users.'])
  })
})

describe('three levels: the wrapper read after the wrapper it calls', () => {
  it('a wrapper of a wrapper of the highlight', () => {
    const us = unitsOf(`${HLBOX}\n${HLY}\n\\newcommand{\\hlZ}[1]{\\hlY{#1}}`, 'We measure the \\hlZ{item overlap} of the users.')
    expect(holding(us, 'We measure').map(words)).toEqual(['We measure the item overlap of the users.'])
  })
})

describe('what stays as it was', () => {
  it('a cycle: two macros handing their parameter to each other, neither setting it, are no prose', () => {
    const us = unitsOf(
      '\\newcommand{\\cyA}[1]{\\cyB{#1}}\n\\newcommand{\\cyB}[1]{\\cyA{#1}}',
      'We measure the \\cyA{looped words} of the users.',
    )
    expect(holding(us, 'looped')).toEqual([])
    expect(placeholders(holding(us, 'We measure')[0]!)).toContain('\\cyA{looped words}')
  })
  it('a parameter handed to another paper macro’s argument that is no prose (the colour) stays none', () => {
    const us = unitsOf(`${HLBOX}\n\\newcommand{\\shade}[1]{\\hlbox{#1}{\\strut}}`, 'We measure the \\shade{orange} of the users.')
    expect(holding(us, 'orange')).toEqual([])
    expect(placeholders(holding(us, 'We measure')[0]!)).toContain('\\shade{orange}')
  })
  it('a macro of no parameter whose body has words of its own, in a highlight: read as before', () => {
    const us = unitsOf(`${HLBOX}\n${HLY}\n\\newcommand{\\named}{\\hlY{Named term}}`, 'We measure the \\named{} of the users.')
    expect(holding(us, 'We measure').map((u) => [words(u), placeholders(u)])).toEqual([
      ['We measure the of the users.', ['\\named{}']],
    ])
  })
  it('the same shape in a style file the paper ships: nothing gained', () => {
    const sty = `\\ProvidesPackage{hl}\n${HLBOX}\n${HLY}\n`
    const us = unitsOf('\\usepackage{hl}', 'We measure the \\hlY{catalog concentration} of the users.', [['hl.sty', sty]])
    expect(holding(us, 'catalog')).toEqual([])
    expect(placeholders(holding(us, 'We measure')[0]!)).toContain('\\hlY{catalog concentration}')
  })
  it('a name defined twice: the rule of several definitions, nothing gained', () => {
    const us = unitsOf(
      `${HLBOX}\n${HLY}\n\\renewcommand{\\hlY}[1]{\\hlbox{green}{#1}}`,
      'We measure the \\hlY{catalog concentration} of the users.',
    )
    expect(holding(us, 'catalog')).toEqual([])
  })
  it('a call inside a formula: the formula’s, read as before', () => {
    const us = unitsOf(`${HLBOX}\n${HLY}`, 'We measure the rate $a + \\hlY{b}$ of the users.')
    expect(holding(us, 'We measure').map((u) => [words(u), placeholders(u)])).toEqual([
      ['We measure the rate of the users.', ['$a + \\hlY{b}$']],
    ])
  })
})

describe('a parameter is handed only through a callee whose reading of the call is known whole', () => {
  it('a callee defined twice: which definition a call meets is unknown, the wrapper hands nothing (its label key no text)', () => {
    const us = unitsOf(
      '\\newcommand{\\inner}[1]{\\label{#1}}\n\\newcommand{\\wrap}[1]{\\inner{#1}}',
      'We measure the rate\\wrap{sec:key} of the users.\n\n\\renewcommand{\\inner}[1]{\\textbf{#1}}\nThe attack reads the memory.',
    )
    expect(holding(us, 'sec:key')).toEqual([])
    expect(placeholders(holding(us, 'We measure')[0]!)).toContain('\\wrap{sec:key}')
  })
  it('a callee a \\let gives another meaning is defined twice: the wrapper hands nothing (its label key no text)', () => {
    for (const re of ['\\let\\inner\\label', '\\let\\inner=\\label', '\\global\\let\\inner\\label']) {
      const us = unitsOf(
        `\\newcommand{\\inner}[1]{\\textbf{#1}}\n\\newcommand{\\wrap}[1]{\\inner{#1}}\n${re}`,
        'We measure the rate\\wrap{sec:key} of the users.',
      )
      expect.soft(holding(us, 'sec:key'), re).toEqual([])
      expect.soft(placeholders(holding(us, 'We measure')[0]!), re).toContain('\\wrap{sec:key}')
    }
  })
  it('a callee that prints words of its own: the wrapper is no prose (its call would lose them), the direct call as before', () => {
    const us = unitsOf(
      '\\newcommand{\\nb}[1]{Notebook~#1}\n\\newcommand{\\wnb}[1]{\\nb{#1}}',
      'We read \\nb{four} and \\wnb{six} of the users.',
    )
    expect(holding(us, 'We read').map((u) => [words(u), placeholders(u)])).toEqual([
      ['We read Notebook four and of the users.', ['\\wnb{six}']],
    ])
  })
  it('a wrapper is read once its callees are read: both its parameters prose whatever their depth, the rule of several applied to the two', () => {
    const pre = `${HLBOX}\n${HLY}\n\\newcommand{\\hlYY}[1]{\\hlY{#1}}`
    const flat = unitsOf(`${pre}\n\\newcommand{\\pair}[2]{\\hlY{#1}, \\hlY{#2}}`, 'We see \\pair{alpha one}{beta two} here.')
    const deep = unitsOf(`${pre}\n\\newcommand{\\pair}[2]{\\hlY{#1}, \\hlYY{#2}}`, 'We see \\pair{alpha one}{beta two} here.')
    const read = (us: Unit[]) => holding(us, 'We see').map((u) => [words(u), placeholders(u).length])
    expect(read(deep)).toEqual(read(flat))
    // (a body of two calls between its prose parameters is none the several rule vouches for: one placeholder, as it was)
    expect(read(flat)).toEqual([['We see here.', 1]])
  })
})

describe('a body is read through its callees only where each sets nothing of its own beside the argument', () => {
  // (a wrapper's call is a pair round its argument: it states a style, a colour, a fill or a frame round it, and sets no
  // character, space or break of a body's)
  const W = '\\newcommand{\\wrap}[1]{\\inner{#1}}'
  const read = (us: Unit[]) => holding(us, 'We read').map((u) => [words(u), placeholders(u)])
  it('a callee that prints parentheses round its argument: its direct call reads them, its wrapper is one placeholder', () => {
    const us = unitsOf(`\\newcommand{\\inner}[1]{(#1)}\n${W}`, 'We read \\inner{alpha} and \\wrap{beta} here.')
    expect(read(us)).toEqual([['We read (alpha) and here.', ['\\wrap{beta}']]])
  })
  it('a callee that prints any other mark, space or command of its own: its wrapper is one placeholder', () => {
    for (const body of [
      '[#1]',
      '#1:',
      '--#1--',
      '\\textbf{(#1)}',
      '#1 2',
      '~#1',
      '\\ #1',
      '\\S#1',
      '#1\\dag',
      '#1\\textsuperscript{*}',
      '$\\star$#1',
      '#1$^{*}$',
      '\\textbf{#1}\\xspace',
      '\\textbf{Note:} #1',
      '\\textbf{#1 more}',
      '\\textbf{#1} ',
      '\n\\textbf{#1}\n',
      '#1\\footnote{A note.}',
      '#1~\\cite{key}',
      '\\hspace{2pt}#1',
      '\\gdef\\kept{#1}(#1)',
    ]) {
      const us = unitsOf(`\\newcommand{\\inner}[1]{${body}}\n${W}`, 'We read \\wrap{beta} here.')
      expect.soft(read(us), JSON.stringify(body)).toEqual([['We read here.', ['\\wrap{beta}']]])
    }
  })
  it('a callee of two prose arguments given a word or a space of the wrapper’s own: the wrapper is one placeholder', () => {
    for (const [two, call] of [
      ['\\textbf{#1}\\textbf{#2}', '\\two{#1}{x}'],
      ['\\textbf{#1} \\textbf{#2}', '\\two{#1}{}'],
    ]) {
      const us = unitsOf(`\\newcommand{\\two}[2]{${two}}\n\\newcommand{\\wone}[1]{${call}}`, 'We read \\wone{beta} here.')
      expect.soft(read(us), `${two} ${call}`).toEqual([['We read here.', ['\\wone{beta}']]])
    }
  })
  it('a wrapper of such a wrapper: one placeholder too', () => {
    const us = unitsOf(
      `\\newcommand{\\inner}[1]{(#1)}\n${W}\n\\newcommand{\\outer}[1]{\\wrap{#1}}`,
      'We read \\wrap{beta} and \\outer{gamma} here.',
    )
    expect(read(us)).toEqual([['We read and here.', ['\\wrap{beta}', '\\outer{gamma}']]])
  })
  it('a wrapper that prints a mark of its own round a callee that prints none: one placeholder', () => {
    for (const body of ['(\\hlY{#1})', '\\hlY{#1}:', '~\\hlY{#1}', '\\hlY{#1}$^{*}$']) {
      const us = unitsOf(`${HLBOX}\n${HLY}\n\\newcommand{\\term}[1]{${body}}`, 'We read \\term{beta} here.')
      expect.soft(read(us), body).toEqual([['We read here.', ['\\term{beta}']]])
    }
  })
  it('a callee that sets nothing of its own beside its argument still hands it', () => {
    for (const [pre, call] of [
      [`\\newcommand{\\inner}[1]{\\textbf{#1}}\n${W}`, '\\wrap{beta}'],
      [`\\newcommand{\\inner}[1]{#1}\n${W}`, '\\wrap{beta}'],
      [`\\newcommand{\\inner}[1]{\\underline{#1}}\n${W}`, '\\wrap{beta}'],
      [`\\newcommand{\\inner}[1]{\\fbox{#1}}\n${W}`, '\\wrap{beta}'],
      [`\\newcommand{\\inner}[1]{{\\color{blue}#1}}\n${W}`, '\\wrap{beta}'],
      [`\\newcommand{\\inner}[1]{{\\itshape #1\\/}}\n${W}`, '\\wrap{beta}'],
      [`\\newcommand{\\inner}[1]{\\protect\\textbf{#1}\\relax}\n${W}`, '\\wrap{beta}'],
      [`\\newcommand{\\inner}[2][x]{\\textbf{#2}}\n${W}`, '\\wrap{beta}'],
      [`${HLBOX}\n${HLY}\n\\newcommand{\\term}[1]{\\textbf{\\hlY{#1}}}`, '\\term{beta}'],
      // (a colour given an empty group, the argument after it a group of its own; a fallback that sets its second argument)
      ['\\newcommand{\\BLACK}[1]{\\textcolor{black}{#1}}\n\\newcommand{\\rev}[1]{\\BLACK{}{#1}}', '\\rev{beta}'],
      ['\\newcommand{\\href}[2]{#2}\n\\newcommand{\\doiref}[2]{\\href{https://doi.org/#1}{#2}}', '\\doiref{10.1/x}{beta}'],
    ]) {
      const us = unitsOf(pre!, `We read ${call} here.`)
      expect.soft(read(us), call).toEqual([['We read beta here.', []]])
    }
  })
})
