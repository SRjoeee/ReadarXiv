// Points the marking left out where TeX reads nothing past the place they go (docs/PDF-READER.md §18.136), each with the shapes
// beside it that keep the marking of before: mathtools' `\noeqref`, a `\protect` parted from its command by the white space TeX
// skips, a footnote whose every call holds a comment, and a display a paper's shorthand sets
// among displays. Content of our own, through the source reader, the samples and the marking with TeX's answers given.
import { describe, expect, it } from 'vitest'
import { openPaper } from '../src/compile/live.ts'
import { aheadSamples, followsOf, LAYOUT_CLASSES, layoutMarking, probeSamples } from '../src/marks/marks.ts'
import type { MarkingOptions } from '../src/marks/marks.ts'
import type { SourceUnit } from '../src/source/latex-front.ts'

const enc = (s: string) => new TextEncoder().encode(s)
type Ph = { t: string; s?: string; src?: string }
const open = (body: string, preamble = '') =>
  openPaper(
    new Map([
      ['main.tex', enc(`\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`)],
    ]),
  )
/** the marked source of every unit, our points as the TeX holds them */
const written = (body: string, o: MarkingOptions = {}, preamble = '') =>
  layoutMarking(open(body, preamble).units, LAYOUT_CLASSES, o)
    .units.map((u) => (u.pieces as Ph[]).map((p) => p.src ?? p.s ?? '').join(''))
    .join('\n')
const ANSWERED = { '\\ref': '00000000' }

describe("mathtools' \\noeqref reads nothing after it", () => {
  const body = (call = '\\noeqref{ours}') =>
    `Our own words before the display. ${call}\n\\begin{equation}\na = b\n\\end{equation}\nand our words go on.`
  const PRE = '\\usepackage{mathtools}'
  const none = { inkless: ['\\noeqref{ours}'] }

  it('the display after it has its opening point where TeX answered that the call sets no ink', () => {
    expect(written(body(), none, PRE)).toMatch(/\\noeqref\{ours\}\s*\\axtpma\{p0\.\d+a\}\\begin\{equation\}/)
  })
  it.each([
    ['TeX gave no answer for the call', {}, PRE],
    ['the paper defines it with an argument', none, `${PRE}\\renewcommand{\\noeqref}[1]{\\futurelet\\next\\ours}`],
    ['the paper defines it with none', none, `${PRE}\\renewcommand{\\noeqref}{\\futurelet\\next\\ours}`],
    ['the paper lets it be another command', none, `${PRE}\\let\\noeqref\\eqref`],
  ])('no point where %s', (_, o, preamble) => {
    expect(written(body(), o, preamble)).not.toMatch(/\\axtpma\{p\d+\.\d+a\}\\begin\{equation\}/)
  })
  it('no point after another macro of no ink, which may read what follows it', () => {
    expect(written(body('\\ours{x}'), { inkless: ['\\ours{x}'] }, PRE)).not.toMatch(
      /\\axtpma\{[^}]*\}\\begin\{equation\}/,
    )
  })
  it('no point on what follows it that is no display: a note keeps the marking of before', () => {
    const o = { ...none, switches: { '\\footnote': '00000000' } }
    expect(written('Our own words. \\noeqref{ours}\\footnote{Our note.} And more.', o, PRE)).not.toContain('\\axtpma')
  })
  it("TeX's own answer for the pair stands where it was asked: 2, no point", () => {
    const text = 'Our own words before it. \\noeqref{ours} $x$ and our words go on.'
    const pair = aheadSamples(open(text, PRE).units).find((s) => s.src === '\\noeqref{ours}')!
    const o = (code: string) => ({ ...none, switches: { [pair.key]: code } })
    expect(written(text, o('2'), PRE)).not.toContain('\\axtpmm')
    expect(written(text, o('0'), PRE)).toMatch(/\\noeqref\{ours\} \\axtpmm\{p0\.\d+a\}\$x\$/)
  })
})

describe('\\protect applies to the command after it, past the white space TeX skips after a control word', () => {
  const marked = (gap: string, call = '\\ref{ours}') =>
    written(`Our own words read \\protect${gap}${call} here and go on.`, { switches: ANSWERED })

  it.each([
    ['none', ''],
    ['a space', ' '],
    ['spaces and a tab', ' \t '],
    ["one line's end", '\n  '],
  ])('%s between them: the point before the pair, never inside it', (_, gap) => {
    expect(marked(gap)).toMatch(/read \\axtpma\{p0\.\d+a\}\\protect\s*\\ref\{ours\}\\axtpm\{p0\.\d+b\} here/)
  })
  it("a blank line between them ends the paragraph: no point of the pair's", () => {
    expect(marked('\n\n')).not.toMatch(/\\axtpma\{[^}]*\}\\protect/)
  })
  it('after a tie, as after a space: the word before it has ended', () => {
    expect(written('Our own words of Eqs.~\\protect \\ref{ours} go on.', { switches: ANSWERED })).toMatch(
      /Eqs\.~\\axtpma\{p0\.\d+a\}\\protect \\ref\{ours\}\\axtpm\{p0\.\d+b\} go on/,
    )
  })
  it.each([
    ['a word', 'words'],
    ['a word and its comma', 'words,'],
    ['an opening bracket', 'words ('],
    ['a formula', 'words $x$'],
  ])('glued to %s: as before, no point where TeX would break the word it stands in', (_, end) => {
    const glued = (gap: string) =>
      /\\axtpma\{[^}]*\}\\protect/.test(
        written(`Our own ${end}\\protect${gap}\\ref{ours} go on.`, { switches: ANSWERED }),
      )
    expect([glued(' '), glued('\n')]).toEqual([false, false])
  })
  // (the white space the source writes there is none on the page: TeX skipped it, and the word before still stands against the
  // prefix. A point let TeX break that word: a page fewer than arXiv's, and the paper's preparation refused)
  it.each([
    ['in a narrow column', 'Our characterization\\ignorespaces \\protect \\textsuperscript{1} with more words.'],
    [
      'in an article of two',
      'a complete characterization\\ignorespaces \\protect \\textsuperscript{1} of these complex systems.',
    ],
    ['after another control word', 'One characterization\\relax \\protect \\ref{ours} with more words.'],
    ['at a line of its own', 'One characterization\\relax\n\\protect \\ref{ours} with more words.'],
    ['past a comment', 'One characterization\\relax %\n  \\protect \\ref{ours} with more words.'],
    ["a symbol's command", 'One word of ours\\textbackslash \\protect \\ref{ours} with more words.'],
  ])('past white space a control word before it skipped, as before: %s', (_, body) => {
    expect(written(body, { switches: ANSWERED })).not.toMatch(/\\axtpma\{[^}]*\}\\protect/)
  })
  // (TeX's rule read on the source before the prefix, whatever pieces it is cut in: the white space after a control word is
  // skipped, and a line's indent after a comment; all other white space is set)
  const APART = /\\axtpma\{p\d+\.\d+a\}\\protect\s+\\(?:ref|cite)/
  it.each([
    ['a group', 'The results are given in \\emph{Section} \\protect \\ref{ours} and explained in detail.'],
    ['a formula', 'The curve for $x$ \\protect \\ref{ours} is shown below.'],
    [
      'a formula, in a caption',
      '\\begin{figure}\\caption{Our results for $x$ \\protect \\cite{ours} in the low limit.}\\end{figure}',
    ],
    [
      'a group, in a caption',
      '\\begin{figure}\\caption{The result in \\emph{Section} \\protect \\ref{ours} for ours.}\\end{figure}',
    ],
    ['a group of no command', 'Our own words {more here} \\protect \\ref{ours} go on.'],
    ['a group a control word ends', 'Our own {words\\relax} \\protect \\ref{ours} go on.'],
    ['an empty group after a control word', 'Our own words\\relax{} \\protect \\ref{ours} go on.'],
    ['a word, a comment between', 'Our own words %\n  \\protect \\ref{ours} go on.'],
    [
      "a word at its line's end, a comment's line between",
      'Our own words\n% old words\n  \\protect \\ref{ours} go on.',
    ],
    ['a control symbol', 'Our own words\\@ \\protect \\ref{ours} go on.'],
    ['a sign a symbol sets', 'Our own 5\\% \\protect \\ref{ours} go on.'],
    ['a control space', 'Our own words\\ \\protect \\ref{ours} go on.'],
    ['a word right after a forced break', 'Our own\\\\words \\protect \\ref{ours} go on.'],
    ['a tie and a space', 'Our own words~ \\protect \\ref{ours} go on.'],
  ])('past white space TeX sets after %s: the point before the pair', (_, body) => {
    expect(written(body, { switches: { ...ANSWERED, '\\cite': '00000000' } })).toMatch(APART)
  })
  it.each([
    ['a word', 'Our own words%\n  \\protect \\ref{ours} go on.'],
    ['a group', 'Our own {words}%\n  \\protect \\ref{ours} go on.'],
    ['a formula', 'Our own $x$%\n  \\protect \\ref{ours} go on.'],
  ])("past a line's indent TeX skips after a comment, glued to %s: as before, no point", (_, body) => {
    expect(written(body, { switches: ANSWERED })).not.toMatch(/\\axtpma\{[^}]*\}\\protect/)
  })
  // (the shapes of the nine paragraphs the rule was made for, a heading and captions)
  it.each([
    ['a heading, a line between', '\\section{Proofs of our Theorems 1 and \\protect\n\\ref{ours}}'],
    ['a reference', '\\begin{figure}\\caption{Same as Figure \\protect \\ref{ours}, but larger.}\\end{figure}'],
    ['a reference and the stop', '\\begin{figure}\\caption{Symbols as in Figure \\protect \\ref{ours}.}\\end{figure}'],
    ['a citation', '\\begin{figure}\\caption{Our simulations of \\protect \\cite{ours}.}\\end{figure}'],
    ['its options', '\\begin{figure}\\caption{Our torque \\protect \\cite[e.g.][]{ours} here.}\\end{figure}'],
  ])('after a word and a space, in %s: the point before the pair', (_, body) => {
    expect(written(body, { switches: { ...ANSWERED, '\\cite': '00000000' } })).toMatch(
      /\\axtpma\{p\d+\.\d+a\}\\protect\s\\(?:ref|cite)/,
    )
  })
  it('the look-ahead pairs read the prefix by the same rule: a macro after one is asked about in neither form', () => {
    const asked = (gap: string) =>
      aheadSamples(open(`Our own words \\protect${gap}\\ours $x$ go on.`).units).map((s) => s.src)
    expect([asked(''), asked(' '), asked('\n')]).toEqual([[], [], []])
    expect(asked('\\relax ')).toEqual(['\\ours'])
  })
})

describe('a footnote whose every call holds a comment is asked about as the paper writes it', () => {
  const asked = (body: string) => probeSamples(open(body).units).map((s) => s.src)

  it("the comments that end inside the call stay in the sample, the paper's own bytes", () => {
    expect(asked('Our own words.\\footnote{%\nThese are the words of our note.} More words of ours.')).toEqual([
      '\\footnote{%\nA note.}',
    ])
    expect(asked('Our own words.\\footnote{These are the words of our note.%}\n% old words\n} More words.')).toEqual([
      '\\footnote{A note.%}\n% old words\n}',
    ])
  })
  it('a control word before the comment is never joined to the next line', () => {
    const [src] = asked('Our own words.\\footnotemark[\\foo% ours\nbar] More words.')
    expect(src).toBe('\\footnotemark[\\foo% ours\nbar]')
  })
  it('a citation or a reference is not: a point before one glued to a word lets TeX break that word', () => {
    expect(asked('Our own words\\cite{one,%\n two} and \\ref{%\nours} go on.')).toEqual([])
    expect(asked('Our own words\\cite{one,%\n two} and \\cite{one} go on.')).toEqual(['\\cite{one}'])
  })
  it("a URL's percent sign is a character of it: such a call is no sample, and the next one is", () => {
    const bad = '\\url{https://a.com/x%20y}',
      good = '\\url{https://a.com/valid}'
    expect(asked(`Our words ${bad} and ${good} go on.`)).toEqual([good])
    expect(asked(`Our words ${bad} go on.`)).toEqual([])
    expect(asked('Our words \\url{https://a.com/x%\n20y} go on.')).toEqual([])
    expect(asked('Our words \\cite[\\url{https://a.com/x%20y},\n p.~3]{key} go on.')).toEqual([])
    expect(asked('Our words \\href{https://a.com/x%20y}{Title} go on.')).toEqual([])
  })
  it.each([
    ['a comment before a blank line', '\\footnotemark[1%\n\n]'],
    ["a line break's own backslashes before it", '\\footnotemark[a\\\\%\nb]'],
    ['an escaped percent sign', '\\footnotemark[5\\%\nof it]'],
  ])('%s: not asked', (_, call) => {
    expect(asked(`Our own words ${call} go on.`)).toEqual([])
  })
})

describe("a display a paper's shorthand sets is one of a group of displays", () => {
  const shorthand = (src: string) => {
    const p = { t: 'ph', src }
    Object.defineProperty(p, 'closes', { value: src.length - 4 })
    return p
  }
  const plain = { t: 'ph', src: '\\[ a = b \\]' },
    be = shorthand('\\be c = d \\ee')
  const group = (between: string, first: object, second: object, points = ['p0.1a']) =>
    followsOf(
      [
        {
          kind: 'para',
          pieces: [
            { t: 'text', s: 'We define ' },
            first,
            { t: 'text', s: between },
            second,
            { t: 'text', s: ' and go on.' },
          ],
        },
      ] as unknown as SourceUnit[],
      new Set(points),
    )('p0.1a')

  it('in either order, and with itself', () => {
    for (const [a, b] of [
      [plain, be],
      [be, plain],
      [be, be],
    ] as const)
      expect(group('\n', a, b)).toMatchObject({ group: ['p0.3a'], blocked: false, want: 'andgoon.' })
  })
  it('not past text, a point of its own, or a macro that sets no display', () => {
    expect(group(' or ', plain, be)!.group).toEqual([])
    expect(group('\n', plain, be, ['p0.1a', 'p0.3a'])!.group).toEqual([])
    expect(group('\n', plain, { t: 'ph', src: '\\be c = d \\ee' })!.group).toEqual([])
  })
})
