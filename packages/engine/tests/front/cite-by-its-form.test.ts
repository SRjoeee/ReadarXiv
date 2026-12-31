// @vitest-environment node
// A citation is read by the form LaTeX gives it, a star, options and a group of keys, where a class defines its command anew as
// one of no argument whose last step reads them (docs/PDF-READER.md §18.137): the call is one placeholder, its keys no text.
// Beside it, what keeps the reading of before: a command so named that no keys follow, and one defined with its arguments.
// Sources of our own.
import { describe, expect, it } from 'vitest'
import { openPaper } from '../../src/compile/live.ts'
import { LAYOUT_CLASSES, layoutMarking, probeSamples } from '../../src/marks/marks.ts'

type Piece = { t: string; s?: string; src?: string }
const enc = (s: string) => new TextEncoder().encode(s)
const open = (preamble: string, body: string) =>
  openPaper(
    new Map([
      [
        'main.tex',
        enc(
          `\\documentclass{article}\n\\makeatletter\n${preamble}\n\\makeatother\n\\begin{document}\n${body}\n\\end{document}\n`,
        ),
      ],
    ]),
  ).units
/** a unit as it was read: its text as written, every other piece's source between brackets */
const read = (u: { pieces: unknown[] }) =>
  (u.pieces as Piece[])
    .map((p) => (p.t === 'text' ? p.s : `<${p.src ?? p.t}>`))
    .join('')
    .trim()
const reads = (preamble: string, body: string) => open(preamble, body).map(read)

// the class's own: the two characters after \ours@start are its arguments, and its last step looks at what follows the call
const CLASS = [
  '\\def\\cite{\\ours@start23}',
  '\\def\\ours@start#1#2{\\def\\ours@form{#1#2}\\@ifstar{\\ours@bare}{\\ours@full}}',
  '\\def\\ours@bare#1{(#1)}',
  '\\def\\ours@full#1{[#1]}',
].join('\n')

describe('a citation whose class defines its command with no argument is its whole call', () => {
  it.each([
    '\\cite{ours}',
    '\\cite{ours,our_other}',
    '\\cite[p.~3]{ours}',
    '\\cite[see][p.~3]{ours}',
    '\\cite*{ours}',
    '\\cite {ours}',
    '\\cite\n{ours}',
  ])('%j', (call) => {
    expect(reads(CLASS, `Our own words read ${call} here and go on.`)).toEqual([
      `Our own words read <${call}> here and go on.`,
    ])
  })
  it("a citation's name of another package's, so defined", () => {
    expect(reads('\\def\\citeasnoun{\\ours@start23}', 'Our own words read \\citeasnoun{ours} here.')).toEqual([
      'Our own words read <\\citeasnoun{ours}> here.',
    ])
  })
  it('TeX is asked about the call with its keys, and the points stand about the whole of it', () => {
    const units = open(CLASS, 'Our own words read \\cite{ours} here and go on.')
    expect(probeSamples(units).map((s) => s.src)).toEqual(['\\cite{ours}'])
    const marked = layoutMarking(units, LAYOUT_CLASSES, { switches: { '\\cite': '00000000' } }).units.map(read)
    expect(marked.join('')).toMatch(/read <\\axtpma\{[^}]*\}><\\cite\{ours\}><\\axtpm\{[^}]*\}> here/)
  })
})

describe('what keeps the reading of before', () => {
  const SAID = 'Readers who use these data in their own work are kindly asked to name this article.'
  it.each(['\\howtocite', '\\howtocite{}', '\\howtocite{ }'])(
    'a paragraph a macro so named holds is a unit of its own, called %j',
    (call) => {
      const units = reads(`\\newcommand{\\howtocite}{${SAID}}`, `Our own words come first.\n\n${call}\n\nAnd more words follow.`)
      expect(units).toContain(SAID)
    },
  )
  it('the command alone, no keys after it', () => {
    expect(reads(CLASS, 'Our own words name \\cite itself here.')).toEqual(['Our own words name <\\cite> itself here.'])
  })
  it("a class's separator between two citations", () => {
    expect(reads('\\def\\citepunct{], [}', 'Our own words\\citepunct go on here.')).toEqual([
      'Our own words<\\citepunct> go on here.',
    ])
  })
  it('one defined with its argument: the definition says what it is', () => {
    expect(reads('\\newcommand{\\citesaid}[1]{\\textbf{#1}}', 'Our own words read \\citesaid{as we said} here.')).toEqual([
      'Our own words read <\\citesaid{>as we said<}> here.',
    ])
  })
  it('one defined with two', () => {
    expect(reads('\\newcommand{\\citesaid}[2]{(#1, #2)}', 'Our own words read \\citesaid{Ours}{1999} here.')).toEqual([
      'Our own words read <\\citesaid{Ours}{1999}> here.',
    ])
  })
  it('IEEEtran\'s \\IEEEcompsocitemizethanks, whose name holds "cite" by chance: its text is a note', () => {
    const said = 'Our author is with a department of our own.'
    const units = open(
      '\\newcommand{\\IEEEcompsocitemizethanks}[1]{\\thanks{#1}}\n\\newcommand{\\IEEEcompsocthanksitem}{\\par}',
      `\\title{Our own title}\n\\author{Our Author\\IEEEcompsocitemizethanks{\\IEEEcompsocthanksitem ${said}}}\n\\maketitle\nOur own words.`,
    )
    expect(units.map(read).filter((s) => s.includes(said) && !s.includes('Our Author'))).toHaveLength(1)
  })
})
