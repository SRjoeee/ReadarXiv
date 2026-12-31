// What a bibliography's command prints is TeX's to say, never the source's alone. A class may define `\bibinfo` to set nothing
// (AASTeX 7 does without its `longbib` option: `\renewcommand\bibinfo[2]{\unskip\unskip\unskip}`), and natbib defines `\natexlab`
// empty where citations are numbers, whatever the style's `\providecommand\natexlab[1]{#1}` says after it. Read as text, a title
// and a letter TeX never set were the entry's words: sent to the translator, and past the ink of arXiv's page. Such a call is one
// placeholder, asked of TeX with the paper's other macros (marks.ts inkSamples): inkless where it sets nothing, its ink its own
// where it sets something. And the questions are asked so that each is answered: a source with an alignment tab outside its table
// errs once a tab and more a cell, and TeX stops at a hundred errors, every later question with it. Content of our own.
import { describe, expect, it } from 'vitest'
import { openPaper } from '../../src/compile/live.ts'
import { sourceUnitsOf } from '../../src/front.ts'
import { classesOf, inklessPieces } from '../../src/instrument/instrument.ts'
import { inkSamples, inkSection, leadSamples, probeSamples, readInkAnswers } from '../../src/marks/marks.ts'
import { paperOf as ownPaperOf } from '../../src/source/arg-roles.ts'
import { texFilesOf } from '../../src/source/latex-front.ts'

const enc = (s: string) => new TextEncoder().encode(s)
/** AASTeX 7's shape: what `\bibinfo` prints decided by an option, at the class's own set-up hook */
const CLASS = `\\ProvidesClass{letters}
\\newif\\iflongbib
\\DeclareOption{longbib}{\\global\\longbibtrue}
\\ProcessOptions
\\LoadClass{article}
\\appdef\\setup@hook{%
\\iflongbib
 \\renewcommand\\bibinfo[2]{#2}%
\\else
 \\renewcommand\\bibinfo[2]{\\unskip\\unskip\\unskip}%
\\fi
}%
`
const TITLE = 'A study of quiet rivers'
const bbl = (head: string, year: string) =>
  `\\begin{thebibliography}{9}\n${head}\\bibitem{a} Lee, A. ${year}, \\bibinfo{title}{${TITLE}}, River Journal, 12, 34\n\\end{thebibliography}\n`
const paperOf = (options: string, head = '', year = '2020', cls = CLASS) =>
  openPaper(
    new Map([
      [
        'main.tex',
        enc(
          `\\documentclass${options}{letters}\n\\begin{document}\nSome words of our own, a paragraph of them.\n\\bibliography{refs}\n\\end{document}\n`,
        ),
      ],
      ['letters.cls', enc(cls)],
      ['main.bbl', enc(bbl(head, year))],
    ]),
  )
type Paper = ReturnType<typeof paperOf>
const entryOf = (p: Paper) => p.units.find((u) => u.kind === 'reference')!
const srcs = (p: Paper) =>
  (entryOf(p).pieces as { t: string; src?: string }[]).flatMap((x) => (x.t === 'ph' ? [x.src!] : []))
const words = (p: Paper) =>
  (entryOf(p).pieces as { t: string; s?: string }[]).map((x) => (x.t === 'text' ? x.s : '')).join('')
/** every text the translator is sent of the paper, an element's source aside */
const sent = (p: Paper) => {
  const text = (c: readonly unknown[]): string =>
    (c as { t: string; s?: string; content?: unknown[] }[])
      .map((x) => (x.t === 'text' ? x.s : x.content ? text(x.content) : ''))
      .join('')
  return sourceUnitsOf(p)
    .map((u) => text(u.content))
    .join('\n')
}
const CALL = `\\bibinfo{title}{${TITLE}}`
/** the entry's elements the instrument states empty where TeX's box of every question asked is `box` */
const statedEmpty = (p: Paper, box: string) => {
  const log = inkSamples(p.units)
    .map((_, i) => `LAYOUT-PROBE 1 ink-at ${i}\n> \\box50=\n${box}\n\n! OK.\nLAYOUT-PROBE 1 ink-end ${i}\n`)
    .join('')
  const { inkless } = readInkAnswers(log, p.units)
  const classes = p.units.map((u) => new Map(classesOf(u.pieces as never, null, null, null, new Set(inkless))))
  const own = ownPaperOf(texFilesOf(p.fsys, p.meta.main!)).own
  return inklessPieces(p.units, { classes, inkless, own }).flatMap(({ unit, piece }) =>
    p.units[unit] === entryOf(p) ? [(entryOf(p).pieces as { src?: string }[])[Number(piece)]!.src] : [],
  )
}

describe('a field the class defines to set none of its arguments', () => {
  it('not printed: one placeholder, asked of TeX, its words sent to no translator', () => {
    const p = paperOf('')
    expect(srcs(p)).toContain(CALL)
    expect(words(p)).not.toContain('quiet')
    expect(sent(p)).toContain('River Journal')
    expect(sent(p)).not.toContain('quiet')
    expect(inkSamples(p.units)).toContain(CALL)
  })

  it('printed (the class’s option): the same placeholder, and TeX’s answer says which', () => {
    const p = paperOf('[longbib]')
    expect(srcs(p)).toContain(CALL)
    expect(statedEmpty(p, '\\hbox(0.0+0.0)x0.0')).toContain(CALL)
    expect(statedEmpty(p, '\\hbox(6.8+0.0)x5.0\n.\\OT1/cmr/m/n/10 A')).not.toContain(CALL)
  })

  it('a definition that sets the field’s words stays the pair it was, whoever makes it', () => {
    for (const p of [
      paperOf('', '\\providecommand{\\bibinfo}[2]{#2}\n', '2020', '\\LoadClass{article}\n'),
      paperOf('', '', '2020', '\\LoadClass{article}\n'),
    ]) {
      expect(words(p)).toContain(TITLE)
      expect(sent(p)).toContain(TITLE)
    }
  })
})

describe('the letter of one year’s works', () => {
  const HEAD = '\\providecommand \\natexlab [1]{#1}%\n'
  it('one placeholder, whatever the style provides: not sent, asked of TeX', () => {
    for (const head of [HEAD, '']) {
      const p = paperOf('', head, '2020{\\natexlab{a}}')
      expect(srcs(p)).toContain('\\natexlab{a}')
      expect(words(p)).not.toMatch(/20a|\ba\b,/)
      expect(inkSamples(p.units)).toContain('\\natexlab{a}')
    }
  })

  it('an argument alone: a bracket after it is the entry’s', () => {
    const p = paperOf('', HEAD, '2020\\natexlab{a}[in press]')
    expect(srcs(p)).toContain('\\natexlab{a}')
    expect(words(p)).toContain('[in press]')
  })
})

describe('a character by its code', () => {
  it.each(["\\char'100 ", '\\char"40 ', '\\char`\\@ ', '\\char64 '])('%s is one placeholder, its number no text', (c) => {
    const p = openPaper(
      new Map([
        [
          'main.tex',
          enc(
            `\\documentclass{article}\n\\begin{document}\nWrite to the author at ann${c}rivers.org about it.\n\\end{document}\n`,
          ),
        ],
      ]),
    )
    const u = p.units[0]!
    expect(
      (u.pieces as { t: string; s?: string; src?: string }[]).map((x) => (x.t === 'text' ? x.s : `<${x.src}>`)).join(''),
    ).toContain(`ann<${c}>rivers.org`)
  })
})

describe('one question’s errors are its own', () => {
  const head = (n: number) => `\\tablehead{${Array.from({ length: n }, (_, i) => `\\colhead{C${i}}`).join(' & ')}}`
  const paper = (body: string) =>
    openPaper(
      new Map([
        [
          'main.tex',
          enc(
            `\\documentclass{article}\n\\newcommand\\tablehead[1]{}\\newcommand\\river{River}\n\\begin{document}\n${body}\n\\end{document}\n`,
          ),
        ],
      ]),
    )

  it('a source with an alignment tab is no question; an escaped one is', () => {
    const p = paper(
      `Some words here ${head(14)} and \\river{} after them, a paragraph.\n\nMore of our words \\textsc{A \\& B} \\tablehead{A \\& B} there.`,
    )
    const asked = [...inkSamples(p.units), ...leadSamples(p.units)]
    expect(asked.some((x) => x.includes('\\colhead'))).toBe(false)
    expect(asked).toContain('\\tablehead{A \\& B}')
    expect(asked.some((x) => x.startsWith('\\river'))).toBe(true)
  })

  it('nor of the questions of what follows a macro; a citation’s key and an address may hold the character', () => {
    const p = paper(
      `Some words here ${head(3)} \\river{} and \\river{} ${head(3)} after them.\n\nMore words \\river{}\\cite{a&b} and \\river{} \\url{http://a.org/?a&b} there.`,
    )
    const all = probeSamples(p.units, p.project.complete),
      pairs = all.flatMap((x) => ('follows' in x ? [[x.src, x.follows]] : []))
    expect(all.some((x) => x.src.includes('\\colhead'))).toBe(false)
    expect(pairs.flat().some((x) => x.includes('\\colhead'))).toBe(false)
    expect(pairs.map(([, follows]) => follows)).toEqual(['\\cite{a&b}', '\\url{http://a.org/?a&b}'])
  })

  it('an empty paragraph stands after each question, where TeX counts its errors anew', () => {
    const tex = inkSection(['\\one', '\\two', '\\three'])
    expect(tex.match(/LAYOUT-PROBE 1 ink-end \d+\}\\noindent\\par/g)).toHaveLength(3)
  })

  it('a question of many errors gives no answer, and those after it theirs', () => {
    const p = paper('Some words here \\tablehead{x} and \\river{} after them, a paragraph.')
    const asked = inkSamples(p.units)
    const at = asked.findIndex((x) => x.startsWith('\\river'))
    expect(at).toBeGreaterThan(0)
    const row = (i: number, body: string) => `LAYOUT-PROBE 1 ink-at ${i}\n${body}\nLAYOUT-PROBE 1 ink-end ${i}\n`
    const errors = '! Undefined control sequence.\n<argument> \\colhead \nl.9 ...\n\n'.repeat(99)
    const box =
      '> \\box50=\n\\hbox(6.8+0.0)x26.0\n.\\OT1/cmr/m/n/10 R\n.\\OT1/cmr/m/n/10 i\n.\\OT1/cmr/m/n/10 v\n.\\OT1/cmr/m/n/10 e\n.\\OT1/cmr/m/n/10 r\n\n! OK.'
    const log = asked.map((_, i) => row(i, i < at ? `${errors}${box}` : box)).join('')
    const { texts } = readInkAnswers(log, p.units)
    expect(texts.map(([, t]) => t)).toEqual(asked.slice(at).map(() => 'River'))
  })
})
