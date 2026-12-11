// @vitest-environment node
// A command reads what its definition says (docs/PDF-READER.md §18.73): TeX's primitives by TeX's syntax (\par, \else, \fi take
// nothing), LaTeX's own commands by their definitions in latex.ltx and the standard class (tex-args.ts, generated), a paper's
// own by its own definition; only a command the reader cannot see (a package's the role table does not know) reads on, taking
// the groups after it. And its companion: a parameter a body hands to \footnote, \footnotetext or \thanks is a note, a unit of
// its own as the direct call's. Sources of our own, read through the source reader's public reading (loadProject).
import { describe, expect, it } from 'vitest'
import { openPaper } from '../../src/compile/live.ts'
import { probeSamples } from '../../src/marks/marks.ts'
import { completeMacros, inMemory, loadProject, readsOn } from '../../src/source/latex-front.ts'
import { KERNEL_NO_ARGUMENT, kernelArguments, takesNoArgument } from '../../src/source/tex-args.ts'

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
/** a call's argument that holds a paragraph, walked as the paragraphs it holds where the parameter is prose (a unit each), one
 *  placeholder where it is not; the direct call of a body with a conditional is one placeholder either way, the conditional no
 *  table's beside the prose (PDF-READER §18.129), so the reading of the parameter shows here */
const paragraphs = (preamble: string, name: string) =>
  unitsOf(preamble, `We read \\${name}{the cache is cleared\n\nand read again} here.`)
    .map(words)
    .filter((w) => w === 'the cache is cleared' || w === 'and read again')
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
    const def = '\\newcommand{\\adapt}[1]{\\ifdim\\linewidth>10cm #1\\else\\textit{#1}\\fi}'
    expect(paragraphs(def, 'adapt')).toEqual(['the cache is cleared', 'and read again'])
    expect(holding(unitsOf(def, 'We read \\adapt{the cache is cleared} here.'), 'cache')).toEqual([])
  })
  it('a parameter a branch sets twice is set twice on that run: no text, the call one placeholder', () => {
    // (the branches compared by how often each sets it, not only which they set: `#1\else #1#1` set the text once on one run and
    // twice on the other, and read as prose the unit held it once)
    for (const def of [
      '\\newcommand{\\twice}[1]{\\ifdim\\linewidth>10cm #1\\else #1#1\\fi}',
      '\\newcommand{\\twice}[1]{\\ifdim\\linewidth>10cm #1 #1\\else\\textit{#1} #1\\fi}',
    ]) {
      const us = unitsOf(def, 'We read \\twice{the cache is cleared} here.')
      expect([def, holding(us, 'cache')]).toEqual([def, []])
      expect(holding(us, 'We read')[0]!.pieces.some((p) => p.t === 'ph' && p.src === '\\twice{the cache is cleared}')).toBe(true)
    }
  })
  it('a parameter after \\fi is the body’s prose', () => {
    const def = `${PRE}\\newcommand{\\lead}[1]{\\ifbrief\\par\\fi #1}`
    expect(paragraphs(def, 'lead')).toEqual(['the cache is cleared', 'and read again'])
    expect(holding(unitsOf(def, 'Before the call.\n\n\\lead{The second method needs no training.}'), 'second method')).toEqual([])
  })
})

// (the kernel's table alone GRANTS that a command takes no argument; a paper's definition of the name can only WITHDRAW it, and
// never grants it: the reader cannot know a definition's scope, a class's `\let\cite\relax` inside a command of its own among
// them, which TeX never applies at the call)
describe('the table grants "takes no argument", a paper\'s definition of the name only withdraws it', () => {
  it('a kernel command of no argument the paper redefines to take one (\\S): its key is never text', () => {
    // (the paper's \S sets a label: its key has no ink. Asked of the table alone, \S took nothing, and the wrapper's
    // parameter was read as prose, a pair in the paragraph at the call)
    const us = unitsOf(
      '\\renewcommand{\\S}[1]{\\label{#1}}\n\\newcommand{\\sectionlabel}[1]{\\S{#1}}',
      'We read \\sectionlabel{method overview} here.',
    )
    expect(holding(us, 'method')).toEqual([])
    expect(holding(us, 'We read')[0]!.pieces.some((p) => p.t === 'ph' && p.src === '\\sectionlabel{method overview}')).toBe(
      true,
    )
  })
  it('a class-local `\\let\\cite\\relax` grants nothing: a cite key is never text, and \\cite reads its argument as before', () => {
    const us = unitsOf(
      '\\newcommand{\\plainrefs}{\\let\\cite\\relax}\n\\newcommand{\\paperI}{\\cite{keyone2025}}',
      'In \\paperI, we read the first paper. As \\cite{keytwo2024} found, it holds.',
    )
    expect(holding(us, 'keyone')).toEqual([])
    expect(holding(us, 'keytwo')).toEqual([])
    const u = holding(us, 'first paper')[0]!
    expect(u.pieces.some((p) => p.t === 'ph' && p.src === '\\cite{keytwo2024}')).toBe(true)
  })
  it("a class's \\renewcommand{\\large}{…} of no parameter still takes none, and the probe keeps its sample", () => {
    const STYLE = '\\NeedsTeXFormat{LaTeX2e}\n\\ProvidesPackage{ours}\n\\renewcommand{\\large}{\\@setfontsize\\large\\@xiipt{14}}\n'
    const paper = openPaper(
      new Map([
        [
          'main.tex',
          enc(
            '\\documentclass{article}\n\\usepackage{ours}\n\\begin{document}\nThe first paragraph says {\\large Provided} words follow here.\n\\end{document}\n',
          ),
        ],
        ['ours.sty', enc(STYLE)],
      ]),
    )
    expect(holding(paper.units as Unit[], 'Provided').map(words)).toEqual(['The first paragraph says Provided words follow here.'])
    expect(probeSamples(paper.units, paper.project.complete).some((s) => !s.ahead && s.command === '\\large')).toBe(true)
  })
  // (a body whose last command is a kernel one that takes arguments, all of them given inside the body, reads nothing on: the
  // table states how many each kernel command takes, read from latex.ltx's definitions, \@setfontsize's three. Its arguments
  // braced, or the first a bare control word, `\@setfontsize\large{12pt}{14}`, whose last control word is that argument)
  const sizedBy = (body: string) => {
    const STYLE = `\\NeedsTeXFormat{LaTeX2e}\n\\ProvidesPackage{ours}\n\\renewcommand{\\large}{${body}}\n`
    return openPaper(
      new Map([
        [
          'main.tex',
          enc(
            '\\documentclass{article}\n\\usepackage{ours}\n\\begin{document}\nThe first paragraph says {\\large Provided} words follow here.\n\\end{document}\n',
          ),
        ],
        ['ours.sty', enc(STYLE)],
      ]),
    )
  }
  const plainSample = (paper: ReturnType<typeof openPaper>) =>
    probeSamples(paper.units, paper.project.complete).some((s) => !s.ahead && s.command === '\\large')
  it("a class's size command that gives \\@setfontsize its three arguments takes none, braced or not", () => {
    for (const body of ['\\@setfontsize{\\large}{12}{14pt}', '\\@setfontsize\\large{12pt}{14}']) {
      const paper = sizedBy(body)
      expect([body, holding(paper.units as Unit[], 'Provided').map(words)]).toEqual([
        body,
        ['The first paragraph says Provided words follow here.'],
      ])
      expect([body, plainSample(paper)]).toEqual([body, true])
    }
  })
  it("a class's size command that gives \\@setfontsize two of its three reads the third on: withdrawn", () => {
    expect(plainSample(sizedBy('\\@setfontsize{\\large}{12}'))).toBe(false)
    expect(plainSample(sizedBy('\\@setfontsize\\large{12pt}'))).toBe(false)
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
  it('the table states how many arguments a kernel command takes where latex.ltx’s definitions give it, else nothing', () => {
    // (\@setfontsize#1#2#3, \textsuperscript's one; none for a name of no argument, an \@ifnextchar or \@ifstar front, an
    // optional argument, a delimited parameter text, a body that ends in its parameter, a \let, or a name the files do not define)
    expect(['@setfontsize', 'fontsize', 'textsuperscript'].map(kernelArguments)).toEqual([3, 2, 1])
    for (const n of ['small', 'item', 'section', '@ifnextchar', 'newcommand', '@firstofone', 'someunseenpackagecommand'])
      expect([n, kernelArguments(n)]).toEqual([n, null])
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

describe('the review of round fb2: what a body gives its last call, and how often a branch sets a parameter', () => {
  const complete = (def: string) => completeMacros([{ text: def }]).map(([n]) => n)
  it('a parameter standing unbraced as an operand is as many tokens as its argument has: the call not known complete', () => {
    // (`\size{\small}{12pt}` hands \@setfontsize two operands inside the body; its third is read from after the call)
    expect(complete('\\def\\size#1{\\@setfontsize#1\\f@size}')).toEqual([])
    expect(complete('\\def\\size#1{\\@setfontsize{#1}{9}{10pt}}')).toEqual(['size'])
  })
  it("a command TeX does not run, \\string's operand, is no call: the call after it takes its argument from after the body", () => {
    expect(complete('\\def\\labelled{\\string\\mbox\\textbf}')).toEqual([])
  })
  it('the kernel\'s table gives no count to a command whose body runs a parameter (\\@xdblarg: `#1[{#2}]{#2}`)', () => {
    expect(kernelArguments('@xdblarg')).toBe(null)
  })
  it('a parameter set once on every path through nested conditionals is set once: prose', () => {
    // (the inner conditional's arms each set #1 once, the outer \\else once: every run sets it once)
    const def = '\\newcommand{\\once}[1]{\\ifx\\a\\b\\ifdim\\linewidth>10cm #1\\else #1\\fi\\else #1\\fi}'
    expect(paragraphs(def, 'once')).toEqual(['the cache is cleared', 'and read again'])
    // (and one path of the inner conditional that sets it twice: no text)
    const twice = '\\newcommand{\\once}[1]{\\ifx\\a\\b\\ifdim\\linewidth>10cm #1\\else #1#1\\fi\\else #1\\fi}'
    expect(paragraphs(twice, 'once')).toEqual([])
  })
})

describe('the cloud review of round fb2: the last call is the last one at the body’s top level', () => {
  const complete = (def: string) => completeMacros([{ text: def }]).map(([n]) => n)
  it('a call inside the bracket of a command the table does not count says nothing of what the body reads on', () => {
    // (`\prefcite{key}`: \cite takes its key from after the body; \mbox{see} is its optional argument's, complete or not)
    expect(complete('\\newcommand{\\prefcite}{\\cite[\\mbox{see}]}')).toEqual([])
    expect(complete('\\def\\prefcite{\\cite[\\mbox{see}]}')).toEqual([])
    // (a counted call at the top level after it still ends the body)
    expect(complete('\\def\\seebox{\\cite[x]{key}\\mbox{see}}')).toEqual(['seebox'])
  })
  it('after a command known to take no argument a bracket is the body’s own text, a call in it read as before', () => {
    // (\bfseries takes nothing: `[` and `]` are characters the body sets, \mbox{ISO} its complete last call)
    expect(complete('\\newcommand{\\badge}{\\bfseries[\\mbox{ISO}]}')).toEqual(['badge'])
    const us = unitsOf('\\newcommand{\\badge}{\\bfseries[\\mbox{ISO}]}', 'We use \\badge{the standard method} here.')
    expect(holding(us, 'standard').map(words)).toEqual(['We use the standard method here.'])
  })
  it('a body of half-open intervals is read in time linear in its length (an unmatched bracket scanned once)', () => {
    // (32,000 intervals, one a line: read once, a few hundredths of a second; scanned again from each unmatched bracket to the
    // body's end, about twenty seconds. One time against a bound far from both, not a ratio of two times of a few
    // milliseconds, which moves with the load of the machine running the suite)
    const body = (n: number) => Array.from({ length: n }, () => '$\\left[0,1\\right)$').join('\n')
    readsOn(body(500))
    const b = body(32000),
      t0 = performance.now()
    readsOn(b)
    expect(performance.now() - t0).toBeLessThan(1000)
  })
})
