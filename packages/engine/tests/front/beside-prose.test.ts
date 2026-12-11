// @vitest-environment node
// A direct call of a paper's macro of one prose argument is read as a pair round that argument only where what its body sets
// beside the prose is told, by the engine's own tables, to set no ink, no line or column break inside the unit, and no paragraph
// end the walk does not end the unit at (docs/PDF-READER.md §18.129). Anything else keeps the call one placeholder: a word, a
// punctuation mark, a symbol, a reference, a citation, a formula, a forced break, a conditional, a command the tables do not
// know (\xspace, which looks at what follows the call). A space the body sets at the prose's edge is a space of the unit's
// text, of no source, where TeX sets one there; a kern (a thin space, a length the body gives) is no word's edge, and none. Sources of our own, read through the source reader's public reading
// (loadProject).
import { describe, expect, it } from 'vitest'
import { inMemory, loadProject } from '../../src/source/latex-front.ts'

type Piece = { t: string; s?: string; src?: string }
type Unit = { kind: string; pieces: Piece[] }
const enc = (s: string) => new TextEncoder().encode(s)
const doc = (preamble: string, body: string) =>
  `\\documentclass{article}\n\\usepackage{xcolor}\n${preamble}\n\\begin{document}\nThe running text of the paper.\n\n${body}\n\\end{document}\n`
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

/** the call stays one placeholder: no unit holds its argument's words, and the paragraph's unit holds the call's source */
const placeholder = (def: string, body = 'We read \\tagged{alpha words} here.', call = '\\tagged{alpha words}') => {
  const us = unitsOf(def, body)
  expect([def, holding(us, 'alpha words').map(plain)]).toEqual([def, []])
  const [u] = holding(us, 'We read')
  expect([def, u!.pieces.some((p) => p.t === 'ph' && p.src === call)]).toEqual([def, true])
}
/** the call stays the pair round its argument: the paragraph's unit holds the argument's words and the pair's open */
const pair = (def: string, body = 'We read \\tagged{alpha words} here.', open = '\\tagged{') => {
  const us = unitsOf(def, body)
  const [u] = holding(us, 'alpha words')
  expect([def, u ? opens(u) : null]).toEqual([def, [open]])
  return plain(u!)
}

describe('ink beside the prose: the call one placeholder (a pair round the argument lost it)', () => {
  it('a word (in a group of the body, which setsWords does not read: `\\textbf{Note:} #1`; a word of one letter)', () => {
    placeholder('\\newcommand{\\tagged}[1]{\\textbf{Note:} #1}')
    placeholder('\\newcommand{\\tagged}[1]{#1 a}')
  })
  it('a punctuation mark: `#1:`, `\\textit{#1:}`', () => {
    placeholder('\\newcommand{\\tagged}[1]{#1:}')
    placeholder('\\newcommand{\\tagged}[1]{\\textit{#1:}}')
  })
  it('a bullet (a text symbol): `\\textbullet~#1`', () => {
    placeholder('\\newcommand{\\tagged}[1]{\\textbullet~#1}')
  })
  it('a reference: `#1~\\ref{sec:x}`', () => {
    placeholder('\\newcommand{\\tagged}[1]{#1~\\ref{sec:x}}')
  })
  it('a citation: `#1~\\cite{key}`', () => {
    placeholder('\\newcommand{\\tagged}[1]{#1~\\cite{key}}')
  })
  it('a formula: `$\\star$\\,#1`', () => {
    placeholder('\\newcommand{\\tagged}[1]{$\\star$\\,#1}')
  })
  it('a parameter that is no prose one (a label’s key too), set as text beside it', () => {
    placeholder(
      '\\newcommand{\\tagged}[2]{\\textbf{#1}\\label{#2}#2}',
      'We read \\tagged{alpha words}{key} here.',
      '\\tagged{alpha words}{key}',
    )
  })
})

describe('a break inside the unit: the call one placeholder', () => {
  it('a line break: `#1\\newline`, `\\linebreak[4]#1`', () => {
    placeholder('\\newcommand{\\tagged}[1]{#1\\newline}')
    placeholder('\\newcommand{\\tagged}[1]{\\linebreak[4]#1}')
  })
  it('`\\\\` inside the unit: after the prose in a paragraph, in a box beside it in a cell', () => {
    placeholder('\\newcommand{\\tagged}[1]{\\textbf{#1}\\\\}')
    const def = '\\newcommand{\\tagged}[1]{\\shortstack{\\strut\\\\#1}}'
    const us = unitsOf(def, '\\begin{tabular}{ll}\nHead & \\tagged{alpha words} \\\\\n\\end{tabular}')
    expect(holding(us, 'alpha words')).toEqual([])
  })
  it('a paragraph end where the walk does not end the unit (a caption)', () => {
    const def = '\\newcommand{\\tagged}[1]{#1\\par}'
    const us = unitsOf(def, '\\begin{figure}\n\\caption{We read \\tagged{alpha words} here.}\n\\end{figure}')
    expect(holding(us, 'alpha words')).toEqual([])
  })
})

describe('what the tables cannot tell: the call one placeholder', () => {
  it('a conditional, of the paper’s own or a primitive one (no branch is evaluated)', () => {
    placeholder('\\newif\\ifshown\n\\newcommand{\\tagged}[1]{\\ifshown\\vspace{2pt}\\fi #1}')
    placeholder('\\newcommand{\\tagged}[1]{\\ifx\\relax\\undefined\\else\\vspace{2pt}\\fi #1}')
  })
  it('a body that ends in \\xspace (walked as a pair, past setsWords): one of words, one of a colour', () => {
    placeholder('\\usepackage{xspace}\n\\newcommand{\\tagged}[1]{Fig.~#1\\xspace}')
    placeholder('\\usepackage{xspace}\n\\newcommand{\\tagged}[1]{\\textcolor{black}{#1}\\xspace}')
  })
  it('a command the tables do not know (a font’s family, a primitive box), another of the paper’s macros', () => {
    placeholder('\\newcommand{\\tagged}[1]{\\fontfamily{ptm}\\selectfont #1}')
    placeholder('\\newcommand{\\tagged}[1]{\\leavevmode\\hbox{#1}}')
    placeholder('\\newcommand{\\ownskip}{\\vspace{1pt}}\n\\newcommand{\\tagged}[1]{\\ownskip #1}')
  })
})

describe('only what sets no ink beside the prose: the pair as before', () => {
  it('marks round it, `(#1)`, are the unit’s text, as wrapOf reads them', () => {
    const us = unitsOf('\\newcommand{\\tagged}[1]{(#1)}', 'We read \\tagged{alpha words} here.')
    expect(holding(us, 'alpha words').map(plain)).toEqual(['We read (alpha words) here.\n'])
  })
  it('a paragraph’s start, a vertical space, a group, a declaration, a penalty: `\\noindent\\vspace{2pt}{\\bfseries #1}\\nobreak`', () => {
    expect(pair('\\newcommand{\\tagged}[1]{\\noindent\\vspace{2pt}{\\bfseries #1}\\nobreak}')).toBe('We read alpha words here.\n')
  })
  it('a colour, its \\ignorespaces after it: `{\\color{black} #1}` sets no space before the argument', () => {
    expect(pair('\\newcommand{\\tagged}[1]{{\\color{black} #1}}', 'We read (\\tagged{alpha words}) here.')).toBe(
      'We read (alpha words) here.\n',
    )
  })
  it('a box round it: `\\raisebox{1pt}{\\fontsize{8}{8}\\selectfont #1}`', () => {
    expect(pair('\\newcommand{\\tagged}[1]{\\raisebox{1pt}{\\fontsize{8}{8}\\selectfont #1}}')).toBe('We read alpha words here.\n')
  })
  it('in a cell: a size `\\fontsize{6pt}{1pt}\\selectfont{#1}`, a table round it `\\begin{tabular}{@{}c@{}}#1\\end{tabular}`', () => {
    for (const def of [
      '\\newcommand{\\tagged}[1]{\\fontsize{6pt}{1pt}\\selectfont{#1}}',
      '\\newcommand{\\tagged}[1]{\\begin{tabular}{@{}c@{}}#1\\end{tabular}}',
    ]) {
      const us = unitsOf(def, '\\begin{tabular}{ll}\nHead & \\tagged{alpha words} \\\\\n\\end{tabular}')
      const [u] = holding(us, 'alpha words')
      expect([def, u?.kind, u ? opens(u) : null]).toEqual([def, 'cell', ['\\tagged{']])
    }
  })
  it('a paragraph end the walk ends the unit at: `\\par\\medskip\\noindent\\textbf{#1}`', () => {
    const us = unitsOf('\\newcommand{\\tagged}[1]{\\par\\medskip\\noindent\\textbf{#1}}', 'Before it. \\tagged{alpha words} Text after.')
    expect(holding(us, 'alpha words').map(plain)).toEqual(['alpha words Text after.\n'])
  })
})

describe('a space the body sets at the prose’s edge: a space of the unit’s text, of no source, where TeX sets one', () => {
  it('after it: `\\textbf{#1}\\ `, before a word the source joins to the call', () => {
    expect(pair('\\newcommand{\\tagged}[1]{\\textbf{#1}\\ }', 'We read \\tagged{alpha words}here.')).toBe(
      'We read alpha words here.\n',
    )
  })
  it('before it: `~\\textbf{#1}`, after a word the source joins to the call', () => {
    expect(pair('\\newcommand{\\tagged}[1]{~\\textbf{#1}}', 'We read\\tagged{alpha words} here.')).toBe(
      'We read alpha words here.\n',
    )
  })
  it('none more where the source sets one there already, none where the call begins its paragraph', () => {
    expect(pair('\\newcommand{\\tagged}[1]{\\ \\textbf{#1}\\ }', 'We read \\tagged{alpha words} here.')).toBe(
      'We read alpha words here.\n',
    )
    const us = unitsOf('\\newcommand{\\tagged}[1]{\\ \\textbf{#1}}', 'Before it.\n\n\\tagged{alpha words} here.')
    expect(holding(us, 'alpha words').map(plain)).toEqual(['alpha words here.\n'])
  })
  it('an en space after a heading the body begins a paragraph with: `\\par\\medskip\\noindent\\textbf{#1}\\enspace`', () => {
    const us = unitsOf(
      '\\newcommand{\\tagged}[1]{\\par\\medskip\\noindent\\textbf{#1}\\enspace}',
      'Before it.\n\n\\tagged{Alpha words.}Text after.',
    )
    expect(holding(us, 'Alpha words.').map(plain)).toEqual(['Alpha words. Text after.\n'])
  })
  it('a kern is no word space: a length the body gives (`\\hspace{0.6pt}`) or a thin space (`\\,`) writes none, the pair kept', () => {
    expect(
      pair(
        '\\newcommand{\\tagged}[2]{{\\setlength{\\fboxsep}{0.4pt}\\colorbox{#1}{\\hspace{0.6pt}\\vphantom{Ag}#2\\hspace{0.6pt}}}}',
        'We read \\tagged{yellow}{alpha words}.',
        '\\tagged{yellow}{',
      ),
    ).toBe('We read alpha words.\n')
    expect(pair('\\newcommand{\\tagged}[1]{\\,\\textbf{#1}\\thinspace}', 'We read \\tagged{alpha words}.')).toBe(
      'We read alpha words.\n',
    )
  })
  it('the space is the unit’s text alone: the source after the call is written as it stands, the pair is the call’s', () => {
    const us = unitsOf('\\newcommand{\\tagged}[1]{\\textbf{#1}\\ }', 'We read \\tagged{alpha words}here.')
    const [u] = holding(us, 'alpha words')
    const k = u!.pieces.findIndex((p) => p.t === 'close')
    expect(u!.pieces[k + 1]).toMatchObject({ t: 'text', s: ' here.\n', src: 'here.\n' })
    expect(opens(u!)).toEqual(['\\tagged{'])
  })
})
