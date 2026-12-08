// @vitest-environment node
// A paper's macro whose body sets SEVERAL of its parameters as prose (docs/PDF-READER.md §18.73): where the body sets each of
// them once and in the order the call writes them, each argument is read as the one prose argument of a macro is (a pair round
// it in the unit the call stands in, a block of its own where the body sets it in an environment), and what the body sets
// between two of them takes effect where it stands: a paragraph's end ends the unit there, a forced break (`\\`, \newline) is a
// break of the unit's text. Any other shape (another order, a parameter set twice) stays one placeholder, as before. No mark
// stands between a call's arguments: a unit's marks go inside the braces of the arguments it holds. Sources of our own, read
// through the source reader's public reading (loadProject) and as the compile writes the marked original (originalFiles).
import { describe, expect, it } from 'vitest'
import { openPaper, originalFiles } from '../../src/compile/live.ts'
import { forcedBreak, inMemory, loadProject } from '../../src/source/latex-front.ts'
import { MARK_CLASSES } from '../../src/marks/marks.ts'
import { passedOf } from '../../src/instrument/instrument.ts'

type Piece = { t: string; s?: string; src?: string }
type Unit = { kind: string; pieces: Piece[]; cell?: { row: number; col: number } }
const enc = (s: string) => new TextEncoder().encode(s)
const doc = (preamble: string, body: string) =>
  `\\documentclass{article}\n\\usepackage{graphicx,xcolor,tikz,makecell}\n${preamble}\n\\begin{document}\nThe running text of the paper.\n\n${body}\n\\end{document}\n`
const unitsOf = (preamble: string, body: string): Unit[] =>
  loadProject(inMemory(new Map([['main.tex', enc(doc(preamble, body))]])), 'main.tex', { tables: true }).units
const marked = (preamble: string, body: string): string => {
  const out = new TextDecoder().decode(
    originalFiles(openPaper(new Map([['main.tex', enc(doc(preamble, body))]])), { lines: true, layout: MARK_CLASSES }).get(
      'main.tex',
    )!,
  )
  return out.slice(out.indexOf('The running text'), out.indexOf('\\end{document}'))
}
const words = (u: Unit) =>
  u.pieces
    .filter((p) => p.t === 'text')
    .map((p) => p.s)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
const holding = (us: Unit[], w: string) => us.filter((u) => words(u).includes(w))
const breaks = (u: Unit) => u.pieces.filter((p) => forcedBreak(p)).length
/** a call's arguments as the marked original writes them: nothing but `}{` (white space aside) between two of them */
const argumentsTouch = (m: string, name: string) => {
  const at = m.indexOf(`\\${name}{`)
  expect(at).toBeGreaterThanOrEqual(0)
  let depth = 0,
    k = at + name.length + 1
  const between: string[] = []
  for (let from = -1; k < m.length; k++) {
    const c = m[k]
    if (c === '\\') {
      k++
      continue
    }
    if (c === '{') {
      if (depth === 0 && from >= 0) between.push(m.slice(from, k))
      depth++
    } else if (c === '}' && --depth === 0) from = k + 1
    else if (depth === 0 && from >= 0 && !/\s/.test(c!)) break
  }
  return between.every((x) => !x.trim())
}

const PANEL = '\\newcommand{\\paneltitle}[2]{{\\small\\sffamily\\textbf{#1}}\\\\[-1pt]{\\scriptsize\\sffamily\\color{gray}#2}\\par\\vspace{2pt}}'
const LEGEND = [
  '\\newcommand{\\legbox}[1]{\\tikz[baseline=-0.6ex]\\fill[#1] (0,-0.1) rectangle (0.22,0.12);}',
  '\\newcommand{\\legitem}[2]{\\mbox{#1\\,#2}\\hspace{1.1em}}',
  '\\newcommand{\\figlegend}[1]{{\\centering\\footnotesize\\sffamily #1\\par}\\smallskip}',
].join('\n')
const CAPTION = '\\newcommand{\\figcap}[2]{%\n  \\par\\vspace{5pt}%\n  {\\footnotesize\\textbf{#1~$\\vert$~}#2\\par}}'

describe('a panel title: two prose parameters, a forced break between them in the body', () => {
  const call = '\\paneltitle{Compression factor per call}{how many times smaller the request gets}'
  it('in a float: one unit, the title and the subtitle each a pair, the break between them (it was one placeholder)', () => {
    const us = unitsOf(PANEL, `\\begin{figure}\n\\centering\n${call}\n\\includegraphics{a.pdf}\n\\caption{A caption.}\n\\end{figure}`)
    const [u, ...more] = holding(us, 'Compression')
    expect(more).toEqual([])
    expect(words(u!)).toBe('Compression factor per call how many times smaller the request gets')
    expect(breaks(u!)).toBe(1)
    // (the subtitle's pair opens with the title's brace, `}{`: an open of `{` alone is a bare group, written as its content,
    // where TeX opens a paragraph of the call's under \centering, which nothing would then state: passedOf)
    expect(u!.pieces.filter((p) => p.t === 'open').map((p) => p.src)).toEqual(['\\paneltitle{', '}{'])
    expect(passedOf(u!.pieces as Parameters<typeof passedOf>[0])).toEqual([])
  })
  it('out of a float: the same pairs in the paragraph TeX sets them in, which the body ends after them (its \\par)', () => {
    const us = unitsOf(PANEL, `Text before the call.\n${call}\nText after it.`)
    expect(holding(us, 'Compression').map(words)).toEqual([
      'Text before the call. Compression factor per call how many times smaller the request gets',
    ])
    expect(holding(us, 'Text after').map(words)).toEqual(['Text after it.'])
  })
  it('its marks stand inside the arguments, none between them', () => {
    const m = marked(PANEL, `\\begin{figure}\n\\centering\n${call}\n\\caption{A caption.}\n\\end{figure}`)
    expect(m).toMatch(/\\paneltitle\{\\leavevmode\\axtmark\{\d+s\}Compression/)
    expect(m).toMatch(/gets\\axtend\{\d+e\}\}/)
    expect(argumentsTouch(m, 'paneltitle')).toBe(true)
  })
})

describe('a legend: a two-parameter item (a swatch, a label) inside a wrapper of one argument', () => {
  const body = [
    '\\begin{figure}',
    '\\centering',
    '\\figlegend{%',
    '  \\legitem{\\legbox{red}}{Return an answer}%',
    '  \\legitem{\\legbox{blue}}{Compact straight away}%',
    '  \\legitem{\\legbox{gray}}{Other}}',
    '\\includegraphics{a.pdf}',
    '\\caption{A caption.}',
    '\\end{figure}',
  ].join('\n')
  it('one unit of the labels, each swatch a placeholder in it (the items were placeholders: no unit at all)', () => {
    const us = unitsOf(LEGEND, body)
    const [u, ...more] = holding(us, 'Return')
    expect(more).toEqual([])
    expect(words(u!)).toBe('Return an answer Compact straight away Other')
    expect(u!.pieces.some((p) => p.t === 'ph' && /^\\legbox\{red\}$/.test(p.src ?? ''))).toBe(true)
    expect(breaks(u!)).toBe(0)
  })
  // (its start mark is the head rule's, startOf: a unit whose first group holds commands alone and is followed by another group
  // has none, as such a unit written in place has none)
  it('its end mark stands inside the last label, nothing between an item’s arguments', () => {
    const m = marked(LEGEND, body)
    expect(m).toMatch(/Other\\axtend\{\d+e\}\}/)
    expect(argumentsTouch(m, 'legitem')).toBe(true)
  })
})

describe('a caption made by a macro of two prose parameters (its label, its text)', () => {
  it('one unit of both, as one paragraph (it was one placeholder)', () => {
    const us = unitsOf(
      CAPTION,
      '\\begin{figure}\n\\includegraphics{a.pdf}\n\\figcap{Fig. 1}{The accountability gap and the position of this work.}\n\\end{figure}',
    )
    expect(holding(us, 'accountability').map(words)).toEqual([
      'Fig. 1 The accountability gap and the position of this work.',
    ])
  })
})

describe('the same in a table cell', () => {
  const HEAD = '\\newcommand{\\colhead}[2]{\\makecell[c]{\\textbf{#1}\\\\{\\scriptsize #2}}}'
  const tab = '\\begin{tabular}{l|c}\n\\hline\n\\colhead{Mean}{score of runs} & testing \\\\\n\\hline\n1.5 & 2.5 \\\\\n\\end{tabular}'
  it('the cell is one unit of both lines, a break between them', () => {
    const us = unitsOf(HEAD, tab)
    const cell = us.filter((u) => u.kind === 'cell' && u.cell?.row === 0 && u.cell?.col === 0)
    expect(cell.map(words)).toEqual(['Mean score of runs'])
    expect(breaks(cell[0]!)).toBe(1)
  })
  it("the cell's start mark stands before the call (outside the box that holds its lines), its end inside the last argument", () => {
    const m = marked(HEAD, tab)
    expect(m).toMatch(/\\leavevmode\\axtmark\{t\d+s\}\\colhead\{Mean\}/)
    expect(m).toMatch(/score of runs\\axtend\{t\d+e\}\}/)
  })
})

describe('three prose parameters, a paragraph end between each two', () => {
  const TRI = '\\newcommand{\\three}[3]{\\textbf{#1}\\par\\medskip \\textbf{#2}\\par\\medskip \\emph{#3}\\par}'
  it('three units, one an argument', () => {
    const us = unitsOf(TRI, '\\three{First words here}{Second words here}{Third words here}')
    expect(holding(us, 'words here').map(words)).toEqual(['First words here', 'Second words here', 'Third words here'])
  })
  it('each marked inside its own braces', () => {
    const m = marked(TRI, '\\three{First words here}{Second words here}{Third words here}')
    expect(m).toMatch(
      /\\three\{\\leavevmode\\axtmark\{\d+s\}First words here\\axtend\{\d+e\}\}\{(?:\\axtlines\{\d+\})?\\leavevmode\\axtmark\{\d+s\}Second words here\\axtend\{\d+e\}\}\{/,
    )
    expect(argumentsTouch(m, 'three')).toBe(true)
  })
})

describe('two prose parameters the body sets in an environment of its own (a column of a panel and its label)', () => {
  const COL = '\\newcommand{\\column}[2]{\\begin{tabular}[b]{@{}c@{}}#1\\\\#2\\end{tabular}}'
  const fig = '\\begin{figure}\n\\column{\\includegraphics{a.pdf}}{Scene of the test}\\hfill\\column{\\includegraphics{b.pdf}}{Ground truth}\n\\end{figure}'
  it("each label a unit of its own, walked inside its braces (each call was one placeholder)", () => {
    const us = unitsOf(COL, fig)
    expect([...holding(us, 'Scene'), ...holding(us, 'Ground')].map(words)).toEqual(['Scene of the test', 'Ground truth'])
  })
  it('no mark between a call’s arguments', () => {
    const m = marked(COL, fig)
    expect(m).toMatch(/\\axtmark\{\d+s\}Scene of the test\\axtend\{\d+e\}\}/)
    expect(argumentsTouch(m, 'column')).toBe(true)
  })
})

describe('the shapes the rule refuses stay one placeholder, as before', () => {
  it('the body sets them in another order than the call writes them', () => {
    const us = unitsOf('\\newcommand{\\swapped}[2]{\\textbf{#2}\\\\#1}', 'We read \\swapped{alpha words}{beta words} here.')
    expect(holding(us, 'alpha')).toEqual([])
    expect(holding(us, 'We read').map(words)).toEqual(['We read here.'])
  })
  it('the body sets one of them twice', () => {
    const us = unitsOf('\\newcommand{\\twice}[2]{\\textbf{#1}: #2 (#1)}', 'We read \\twice{alpha words}{beta words} here.')
    expect(holding(us, 'alpha')).toEqual([])
  })
  it('a unit would run on from inside one argument into the next (a paragraph end, then none)', () => {
    const us = unitsOf(
      '\\newcommand{\\runon}[3]{\\textbf{#1}\\par\\medskip \\textbf{#2} \\emph{#3}}',
      'We read \\runon{alpha words}{beta words}{gamma words} here.',
    )
    expect(holding(us, 'alpha')).toEqual([])
    expect(holding(us, 'beta')).toEqual([])
  })
  it('one prose parameter and one that is not: the one prose argument read as before', () => {
    const us = unitsOf('\\newcommand{\\tinted}[2]{\\textcolor{#1}{#2}}', 'We read \\tinted{red}{the tinted words} here.')
    expect(holding(us, 'tinted words').map(words)).toEqual(['We read the tinted words here.'])
    expect(holding(us, 'red')).toEqual([])
  })
  it('a \\def whose parameter text delimits them (\\def\\foo#1 #2: TeX reads the first to a space)', () => {
    expect(holding(unitsOf('\\def\\spaced#1 #2{(#1|#2)}', 'We read \\spaced{alpha words}{beta words} here.'), 'alpha')).toEqual([])
  })
  it('a body that sets an alignment\'s tab between them (its cells)', () => {
    const us = unitsOf('\\newcommand{\\both}[2]{\\textbf{#1} & \\textit{#2}\\\\}', '\\begin{tabular}{ll}\n\\both{alpha words}{beta words}\n\\end{tabular}')
    expect(holding(us, 'alpha')).toEqual([])
  })
  it('a forced break at the body\'s own level, in a cell (its row\'s end there), and words of the body between them', () => {
    const us = unitsOf(
      '\\newcommand{\\stacked}[2]{\\textbf{#1}\\\\#2}\\def\\joined#1#2{#1 and #2\\caption}',
      '\\begin{tabular}{l}\n\\stacked{alpha words}{beta words} \\\\\nlast row words\n\\end{tabular}\n\n\\begin{figure}\\joined{gamma}{delta}{A caption of ours.}\\end{figure}',
    )
    expect([...holding(us, 'alpha'), ...holding(us, 'gamma')]).toEqual([])
  })
})

describe('a parameter TeX may skip or set more than once (a conditional\'s branch, a loop\'s body): no text of the call\'s', () => {
  // (each parameter is set exactly once on every run, or the call is read as before: one placeholder. A branch TeX skips holds
  // no ink, and the marks a unit put in it were never set; a loop sets its body as often as it runs)
  const call = 'We read \\pick{draft words}{final words} here.'
  const opaque = (preamble: string) => {
    const us = unitsOf(preamble, call)
    expect(holding(us, 'draft words')).toEqual([])
    expect(holding(us, 'final words')).toEqual([])
    const [u] = holding(us, 'We read')
    expect(u!.pieces.some((p) => p.t === 'ph' && p.src === '\\pick{draft words}{final words}')).toBe(true)
  }
  it('the two branches of a conditional of the paper\'s own (\\newif)', () =>
    opaque('\\newif\\ifdraft\n\\newcommand{\\pick}[2]{\\ifdraft #1\\else #2\\fi}'))
  it('a primitive conditional', () => opaque('\\newcommand{\\pick}[2]{\\ifx\\relax#1\\relax #2\\else\\textbf{#1}\\fi}'))
  it('a test that takes its branches as arguments (ifthen\'s \\ifthenelse)', () =>
    opaque('\\usepackage{ifthen}\\newboolean{draft}\n\\newcommand{\\pick}[2]{\\ifthenelse{\\boolean{draft}}{#1}{#2}}'))
  it('a loop\'s body (the kernel\'s \\loop … \\repeat)', () =>
    opaque('\\newcount\\n\n\\newcommand{\\pick}[2]{\\n=0 \\loop #1 #2\\advance\\n 1 \\ifnum\\n<2 \\repeat}'))
})

describe('a macro the paper\'s files define more than once (a class\'s options): the reading only where every definition agrees', () => {
  // (a class of our own: under its option the macro measures its first argument too, otherwise it sets each once; which one is
  // in force the reader cannot know, so the call is read as before the rule, one placeholder)
  const cls = (journal: string, plain: string) =>
    ['\\NeedsTeXFormat{LaTeX2e}\\ProvidesClass{ownclass}', '\\newif\\ifown@journal', '\\DeclareOption{journal}{\\own@journaltrue}',
      '\\ProcessOptions\\relax', '\\LoadClass{article}', '\\ifown@journal', journal, '\\else', plain, '\\fi'].join('\n')
  const project = (journal: string, plain: string) =>
    loadProject(
      inMemory(
        new Map([
          ['ownclass.cls', enc(cls(journal, plain))],
          ['main.tex', enc('\\documentclass[journal]{ownclass}\n\\begin{document}\nThe running text of the paper.\n\n\\lead{Alpha}{beta words} and the paragraph goes on.\n\\end{document}\n')],
        ]),
      ),
      'main.tex',
      { tables: true },
    ).units
  it('two definitions that disagree: the call one placeholder, as before', () => {
    const us = project('\\def\\lead#1#2{\\setbox0\\hbox{#1}\\textbf{#1}#2}', '\\def\\lead#1#2{\\textbf{#1}#2}')
    expect(holding(us, 'Alpha')).toEqual([])
    const [u] = holding(us, 'paragraph goes on')
    expect(u!.pieces.some((p) => p.t === 'ph' && p.src === '\\lead{Alpha}{beta words}')).toBe(true)
  })
  it('two definitions that agree: read', () => {
    const us = project('\\def\\lead#1#2{\\textbf{#1}#2}', '\\def\\lead#1#2{\\textbf{#1}#2}')
    expect(holding(us, 'Alpha').map(words)).toEqual(['Alpha beta words and the paragraph goes on.'])
  })
})

describe('a macro that hands its text to the kernel\'s marks (stored for the running head, set on the pages after): no unit at the call', () => {
  // (the kernel's \markboth and \markright insert their text as marks the page's head reads; the walk keeps a direct call as
  // it is, and a wrapper's call is the same, of one parameter or of two)
  const pre = '\\newcommand\\rh[1]{\\markright{#1}}\n\\newcommand\\rb[2]{\\markboth{#1}{#2}}'
  it('one parameter', () => {
    const us = unitsOf(pre, '\\rh{Alpha head} The paragraph goes on.')
    expect(holding(us, 'Alpha')).toEqual([])
    expect(holding(us, 'paragraph goes on')[0]!.pieces.some((p) => p.t === 'ph' && p.src === '\\rh{Alpha head}')).toBe(true)
  })
  it('two parameters', () => {
    const us = unitsOf(pre, '\\rb{Beta head}{Gamma head} The paragraph goes on.')
    expect(holding(us, 'Beta').concat(holding(us, 'Gamma'))).toEqual([])
    expect(
      holding(us, 'paragraph goes on')[0]!.pieces.some((p) => p.t === 'ph' && p.src === '\\rb{Beta head}{Gamma head}'),
    ).toBe(true)
  })
})
