// A sectioning command's title of the paper's macros or a formula alone (`\section{\sys}`, `\subsection{$G=SL_2$}`): no word of its
// source's, so the source reader made no unit of it, and the contents listed no such section. It is a heading all the same: its
// whole argument marked as one text, which TeX's own print replaces once the marks are compiled (instrument/instrument.ts
// printedOf), and which no translator reads before. Content of our own; no TeX runs here.
import { describe, expect, it } from 'vitest'
import { openPaper } from '../../src/compile/live.ts'
import { sourceUnitsOf } from '../../src/front.ts'
import { printedOf, unitFactsOf } from '../../src/instrument/instrument.ts'
import { CARRY_TEX, GATED_MARKS, LAYOUT_TEX, POINTS_TEX, STATEMENTS_TEX } from '../../src/marks/marks.ts'
import { docOf } from '../helpers/doc.ts'

const enc = (s: string) => new TextEncoder().encode(s)
const PREAMBLE =
  '\\documentclass{article}\n\\usepackage{xspace}\n\\newcommand{\\sys}{QuietNet\\xspace}\n\\newcommand{\\ours}{Our Quiet Method}\n\\begin{document}\n'
const paperOf = (body: string) =>
  openPaper(new Map([['main.tex', enc(`${PREAMBLE}${body}\nThe text goes on here.\n\\end{document}\n`)]]))
type Paper = ReturnType<typeof paperOf>
const headings = (p: Paper) =>
  p.units
    .filter((u) => u.kind === 'heading')
    .map((u) => ({
      depth: u.depth,
      pieces: (u.pieces as { t: string; s?: string; src?: string }[]).map((x) => (x.t === 'text' ? x.s : [x.src])),
      bare: !!u.printed,
    }))

describe("a title of no word of its source's is a heading (source/latex-front.ts flush)", () => {
  it('of a macro of the paper’s, of two, and of a formula: the whole argument one text, at its command’s depth', () => {
    expect(headings(paperOf('\\section{\\sys}'))).toEqual([{ depth: 1, pieces: ['\\sys'], bare: true }])
    expect(headings(paperOf('\\subsection{\\ours{} (\\sys)}'))).toEqual([
      { depth: 2, pieces: ['\\ours{} (\\sys)'], bare: true },
    ])
    expect(headings(paperOf('\\subsubsection{$G = SL_2$}'))).toEqual([
      { depth: 3, pieces: ['$G = SL_2$'], bare: true },
    ])
  })
  it('with a label in it: what stands from its first piece of ink to its last', () => {
    expect(headings(paperOf('\\section{\\sys \\label{sec:sys}}')).map((h) => [h.depth, h.bare])).toEqual([[1, true]])
  })
  it('a title of words, with a macro or without, is read as before', () => {
    expect(headings(paperOf('\\section{The design of \\sys}'))).toEqual([
      { depth: 1, pieces: ['The design of ', ['\\sys']], bare: false },
    ])
  })
  it('a title of a label alone, of nothing, or of a command that prints nothing is none', () => {
    for (const title of ['\\label{sec:a}', '', '\\vspace{1ex}', '\\hspace{1em}\\label{b}'])
      expect(headings(paperOf(`\\section{${title}}`)), title).toEqual([])
  })
  it('a title that holds a note is none: the note is a unit of its own, as before', () => {
    const p = paperOf('\\section{\\sys\\footnote{A note of the authors.}}')
    expect(headings(p)).toEqual([])
    expect(p.units.map((u) => u.kind)).toEqual(['footnote', 'para'])
  })
  it('a paragraph, a caption or a cell of a macro alone is none, as before', () => {
    const p = paperOf('\\sys\n\n\\begin{figure}\\caption{\\sys}\\end{figure}\n')
    expect(p.units.filter((u) => u.printed)).toEqual([])
    expect(p.units.map((u) => u.kind)).toEqual(['para'])
  })
})

describe('before the marks are compiled no translator reads it (front.ts sourceUnitsOf)', () => {
  it('no unit of the early batch holds the title’s TeX; every other unit is there', () => {
    const p = paperOf('\\section{\\sys}\n\\subsection{\\ours{} (\\sys)}\n\\subsection{$x$}\n\\section{The design of \\sys}')
    const first = sourceUnitsOf(p)
    expect(p.units.filter((u) => u.printed)).toHaveLength(3)
    expect(first.map((u) => [u.kind, u.content.map((c) => (c.t === 'text' ? c.s.replace(/\n/g, '') : c.t))])).toEqual([
      ['heading', ['The design of ', 'el']],
      ['para', ['The text goes on here.']],
    ])
  })
  it('once its words are TeX’s own it is asked as any heading; a formula, or a name of the paper’s, is kept', () => {
    const p = paperOf(
      '\\section{\\ours}\n\\section{\\sys}\n\\section{$G = Sp(n,n)$}\n\\section{$a$ \\label{sec:a}}\nWe build QuietNet here, and QuietNet is ours.\n',
    )
    const words = ['Our Quiet Method', 'QuietNet', 'G = Sp(n,n)', 'a']
    const units = p.units.map((u, i) => (u.printed ? { ...u, pieces: [{ t: 'text' as const, s: words[i]! }] } : u))
    const { kept } = unitFactsOf({ ...p, units } as Paper)
    expect(words.map((_, i) => kept.has(i))).toEqual([false, true, true, true])
  })
})

describe('what TeX printed of it (instrument/instrument.ts printedOf)', () => {
  const sys = [{ t: 'ph' as const, src: '\\sys' }]
  const told = new Map([['\\sys', 'QuietNet']])
  /** a page `before` the title, then the title as TeX set it, marked where it says */
  const pages = (title: string, marks: { start?: false; end?: false } = {}) => {
    const line = `1 ${title}`
    const d = docOf([{ lines: ['Words of the page before.'] }, { lines: [line, 'The text goes on here.'] }])
    const points = [
      { name: 'p0', glyph: 0, box: 0 },
      ...(marks.start === false ? [] : [{ name: 'h3s', glyph: 2, box: 0 }]),
      ...(marks.end === false ? [] : [{ name: 'h3e', glyph: line.length, box: 0 }]),
    ]
    return d.pages.map((p, i) => ({ glyphs: p.glyphs, points: i ? points : [] }))
  }
  it('the macro’s own text where TeX set its letters, in the case the macro writes them', () => {
    expect(printedOf(pages('QuietNet'), 3, sys, told)).toBe('QuietNet')
    expect(printedOf(pages('QUIETNET'), 3, sys, told)).toBe('QuietNet')
  })
  it('the glyphs’ text where they are others: what TeX printed, never the source', () => {
    expect(printedOf(pages('LoudNet'), 3, sys, told)).toBe('LoudNet')
    expect(printedOf(pages('QuietNet (QN)'), 3, [...sys, { t: 'text', s: ' (' }, { t: 'ph', src: '\\qn' }], told)).toBe(
      'QuietNet (QN)',
    )
  })
  it('a formula by its copy text, its letters those TeX set', () => {
    expect(printedOf(pages('G=SL2'), 3, [{ t: 'ph', src: '$G=SL_2$' }], null)).toBe('G=SL₂')
  })
  it('with no start mark on the page: the macro’s text where the letters before the end mark are its, nothing otherwise', () => {
    const at = (title: string) => {
      const [first, last] = pages(title, { start: false })
      return [first!, { ...last!, points: [{ name: 'p0', glyph: 2, box: 0 }, last!.points.at(-1)!] }]
    }
    expect(printedOf(at('QuietNet'), 3, sys, told)).toBe('QuietNet')
    expect(printedOf(at('LoudNet'), 3, sys, told)).toBe('')
    // (the number read in with the title: another text, so none)
    expect(printedOf(pages('QuietNet', { start: false }), 3, sys, told)).toBe('')
    // (nothing between the two: no text, whatever the source tells of itself)
    expect(printedOf(at(''), 3, [{ t: 'ph', src: '\\none' }], null)).toBe('')
  })
  it('nothing where TeX set no end mark: a title in a branch TeX never took', () => {
    expect(printedOf(pages('QuietNet', { end: false }), 3, sys, told)).toBe('')
  })
})

describe('the marks a title’s argument is looked at through (marks/marks.ts)', () => {
  // (a title's own mark, and those of a formula or a command in it: with the heading's alone so, a class that keeps its numbers by
  // title ended the name at the first of the others)
  it('every gated mark is nothing in the name of a control sequence (\\csname sec:#1\\endcsname), and its gate anywhere else', () => {
    for (const [cs, inner] of GATED_MARKS)
      expect(cs === 'axtpmd' ? CARRY_TEX : LAYOUT_TEX, cs).toContain(
        `\\def\\${cs}{\\ifincsname\\expandafter\\@gobble\\else\\expandafter\\axt@gate\\expandafter\\${inner}\\expandafter\\${cs}\\fi}`,
      )
    expect(LAYOUT_TEX).toContain(
      '\\def\\axt@gate#1#2{\\ifx\\protect\\@typeset@protect\\expandafter\\axt@lc\\expandafter#1\\else\\noexpand#2\\fi}',
    )
  })
  it('a heading’s own command is nothing in such a name too: a title stored by a plain \\edef has lost the gate before it', () => {
    for (const tex of [LAYOUT_TEX, STATEMENTS_TEX]) {
      expect(tex.match(/\\protected\\def\\axt@hm#1/g)).toHaveLength(1)
      expect(tex).toContain('\\protected\\def\\axt@hm#1{\\ifincsname\\else\\ifaxt@off\\else')
    }
  })
  it('\\xspace looks past a heading’s mark, its gate or what an upper-casing leaves of it, at the token it would have met', () => {
    expect(POINTS_TEX).toContain('\\axt@xt\\axthmark\\axt@xh{\\axt@xt\\axt@hm\\axt@xh\\axt@xs}')
  })
  it('a cell’s mark leaves nothing after a branch of \\mathchoice (group type 13): TeX reads the next branch’s brace after the first three', () => {
    expect(LAYOUT_TEX).toContain('\\ifnum\\currentgrouptype=13 \\else')
  })
})
