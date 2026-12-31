// Points the marking left out where TeX reads nothing past the place they go (docs/PDF-READER.md §18.136), each with the shapes
// beside it that keep the marking of before: mathtools' `\noeqref`, a `\protect` parted from its command by the white space TeX
// skips, a call whose every use holds a comment, a paragraph that opens with two groups, and a display a paper's shorthand sets
// among displays. Content of our own, through the source reader, the samples and the marking with TeX's answers given.
import { describe, expect, it } from 'vitest'
import { openPaper, originalFiles } from '../src/compile/live.ts'
import { aheadSamples, followsOf, LAYOUT_CLASSES, layoutMarking, probeSamples } from '../src/marks/marks.ts'
import type { MarkingOptions } from '../src/marks/marks.ts'
import { type SourceUnit, startOf } from '../src/source/latex-front.ts'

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

describe('a paragraph that opens with its number in a group and its words in a group of a face of their own', () => {
  /** what stands before the start mark, from the paragraph's first piece */
  const before = (body: string) => {
    const u = open(body, '\\newcommand{\\ours}[1]{$^{#1}$}').units[0]!,
      [at, cut] = startOf(u.pieces as never)
    if (at < 0) return null
    const src = (p: Ph) => p.src ?? p.s ?? ''
    return (u.pieces as Ph[]).slice(0, at).map(src).join('') + src(u.pieces[at] as Ph).slice(0, Math.max(cut, 0))
  }
  it('begins at the first word of the second group', () => {
    expect(before('{\\ours{1}}{\\it Our own institute, our own city, and our words}')).toBe('{\\ours{1}}{\\it ')
    expect(before('{\\ours{1}} {\\bf\nOur own institute, our own city, and our words}')).toBe('{\\ours{1}} {\\bf\n')
  })
  it('the marked TeX has the start mark there, the number with a point of its own before it', () => {
    const paper = open(
      '{\\ours{1}}{\\it Our own institute, our own city, and our words}',
      '\\newcommand{\\ours}[1]{$^{#1}$}',
    )
    const tex = new TextDecoder().decode(originalFiles(paper, { layout: LAYOUT_CLASSES }).get('main.tex'))
    expect(tex).toContain('{\\axthpk{p0.1a}\\ours{1}}{\\it \\leavevmode\\axtmark{0s}Our own institute')
  })
  it.each([
    ['a macro before the first word', '{\\ours{1}}{\\it \\foo Our own institute and our own city}'],
    ['a declaration that keeps the face', '{\\ours{1}}{\\rm Our own institute and our own city}'],
    ['no declaration', '{\\ours{1}}{Our own institute and our own city}'],
    ['a group a command opens', '{\\ours{1}}\\textbf{Our own institute and our own city}'],
    ['a command with no number', '{\\ours}{\\it Our own institute and our own city}'],
    ['letters, which may join with the word', '{\\ours{f}}{\\it fine words of our own institute}'],
    [
      'both inside another group, of a face of its own',
      '{\\itshape{\\ours{1}}{\\it Our own institute and our own city}}',
    ],
    ['a declaration before both', '\\itshape{\\ours{1}}{\\it Our own institute and our own city}'],
    ['a third group', '{\\ours{1}}{\\it {\\bf Our own institute and our own city}}'],
  ])('%s: no start mark, as before', (_, body) => {
    expect(before(body)).toBe(null)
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
