import { describe, expect, it } from 'vitest'
import { openPaper, originalFiles } from '../../src/compile/live.ts'
import { LAYOUT_CLASSES } from '../../src/marks/marks.ts'

// More forms of a definition that ends the paragraph TeX is setting (beside paragraph-macros.test.ts): TeX's vertical commands
// at the body's top level (TeX inserts \par before each in horizontal mode), LaTeX's \medbreak family inside a body, a body that
// ends the paragraph through another of the paper's macros; and the controls, a \par inside a box's or an argument's own text,
// which ends a paragraph of that box alone. Words of our own.

type Piece = { t: string; s?: string }
const enc = (s: string) => new TextEncoder().encode(s)
const saidOf = (preamble: string, body: string) =>
  openPaper(
    new Map([['main.tex', enc(`\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`)]]),
  ).units.map((u) =>
    (u.pieces as Piece[])
      .filter((p) => p.t === 'text')
      .map((p) => p.s)
      .join('')
      .replace(/\s+/g, ' ')
      .trim(),
  )

describe('a definition that ends the paragraph in other forms', () => {
  it('a vertical command after the argument (\\vskip): the head and the words after it are two units', () => {
    expect(saidOf('\\newcommand{\\sect}[1]{\\textbf{#1}\\vskip 4pt}', '\\sect{A head of ours} Words of the next one.')).toEqual([
      'A head of ours',
      'Words of the next one.',
    ])
  })
  it('\\medbreak at the body’s head: the paragraph before the call ends there', () => {
    const said = saidOf(
      '\\newcommand{\\pb}[1]{\\medbreak\\noindent\\textbf{#1}}',
      'Words of the paragraph before it. \\pb{A head} and the words of the next one.',
    )
    // (the call and its head begin the second unit, whatever piece the reader makes of them)
    expect(said.length).toBe(2)
    expect(said[0]).toBe('Words of the paragraph before it.')
    expect(said[1]).toMatch(/and the words of the next one\.$/)
  })
  it('through another of the paper’s macros (\\endp is \\par): read as TeX expands it', () => {
    // (the call one placeholder, its body's \\endp no table's (PDF-READER §18.129): the unit it ends holds no text, and is
    // none, and the words after it are a unit of their own, without the call; read on, it was one unit with them)
    const units = openPaper(
      new Map([
        [
          'main.tex',
          enc(
            '\\documentclass{article}\n\\newcommand{\\endp}{\\par}\n\\newcommand{\\kick}[1]{{\\small #1}\\endp}\n\\begin{document}\n\\kick{Field notes} A small title of ours.\n\\end{document}\n',
          ),
        ],
      ]),
    ).units.map((u) => (u.pieces as { t: string; s?: string; src?: string }[]).map((p) => (p.t === 'text' ? p.s : p.src)).join('').trim())
    expect(units).toEqual(['A small title of ours.'])
  })
  it('the white space after a call TeX’s \\par ends is still the unit’s: a unit that ended there already keeps its text', () => {
    const textsOf = (def: string) =>
      openPaper(
        new Map([
          [
            'main.tex',
            enc(
              `\\documentclass{article}\n${def}\n\\begin{document}\n\\begin{center}\n\\pitem{Words of ours.}\n\\end{center}\n\\end{document}\n`,
            ),
          ],
        ]),
      ).units.map((u) => (u.pieces as Piece[]).map((p) => p.s ?? '').join(''))
    expect(textsOf('\\newcommand{\\pitem}[1]{\\par\\noindent #1\\par\\vspace{2pt}}')).toEqual(
      textsOf('\\newcommand{\\pitem}[1]{#1}'),
    )
  })
  it('an author block’s own text is read as before: a block separator of the paper’s that skips vertically (jmlr2e’s \\AND)', () => {
    // (2608.08872v1: jmlr2e.sty's `\\def\\AND{\\@endauthor\\rm\\hss \\vskip \\interauthorskip \\@startauthor}`, a block separator
    // the reader already reads as one (FRONT_AND); read as a paragraph's end inside the block, its walk numbered the block's
    // units otherwise and the marked TeX moved, no unit's text with it)
    const markedOf = (and: string) => {
      const sty = `\\def\\maketitle{\\par\\begingroup\\def\\addr{\\small\\it}\\def\\name{\\normalsize\\bf}\\def\\email#1{\\texttt{#1}}\\def\\AND{${and}}\\@author\\endgroup}\n`
      const main =
        '\\documentclass{article}\n\\usepackage{jm}\n\\author{\\name Ann Lee\\email a@b.c \\\\\n\t\\addr First Place of Ours\\\\\n\t\\AND\n\t\\name Bob Ray  \\email b@c.d \\\\\n\t\\addr Second Place of Ours\n}\n\\begin{document}\n\t\\title{A Title of Ours}\n\t\\maketitle\n\tWords of ours.\n\\end{document}\n'
      const paper = openPaper(
        new Map([
          ['jm.sty', enc(sty)],
          ['main.tex', enc(main)],
        ]),
      )
      return new TextDecoder('latin1').decode(originalFiles(paper, { lines: true, layout: LAYOUT_CLASSES }).get('main.tex'))
    }
    expect(markedOf('\\@endauthor\\rm\\hss \\vskip \\interauthorskip \\@startauthor')).toEqual(
      markedOf('\\@endauthor\\rm\\hss \\@startauthor'),
    )
  })
  it('a bare group after a command of no argument is read: its \\par ends the paragraph', () => {
    expect(saidOf('\\newcommand{\\lab}[1]{\\noindent{\\bfseries #1\\par}}', '\\lab{A head of ours} Words of the next one.')).toEqual([
      'A head of ours',
      'Words of the next one.',
    ])
  })
  it('a \\par in a branch TeX skips, or an operand of \\let, ends no paragraph: one unit (the review of #674)', () => {
    expect(
      saidOf('\\newcommand{\\outer}[1]{#1\\iffalse\\par\\fi}', 'Previous sentence. \\outer{Middle words} Following sentence.'),
    ).toEqual(['Previous sentence. Following sentence.'])
    expect(
      saidOf('\\newcommand{\\inline}[1]{#1\\let\\saved\\par}', 'See \\inline{the latest} results below.'),
    ).toEqual(['See results below.'])
    // (a branch the source cannot tell ends a paragraph not surely: none)
    expect(
      saidOf('\\newcommand{\\maybe}[1]{#1\\ifdefined\\foo\\par\\fi}', 'Previous sentence. \\maybe{Middle words} Following sentence.'),
    ).toEqual(['Previous sentence. Following sentence.'])
  })
  it('the side travels through a wrapper: after its argument where the macro it calls ends the paragraph after (the review of #674)', () => {
    // (each unit's text with its placeholders' sources: the wrapper's call stays a placeholder, its argument no prose of its own)
    const unitsOf = (preamble: string, body: string) =>
      openPaper(
        new Map([['main.tex', enc(`\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`)]]),
      ).units.map((u) =>
        (u.pieces as { t: string; s?: string; src?: string }[])
          .map((p) => (p.t === 'text' ? p.s : (p.src ?? '')))
          .join('')
          .replace(/\s+/g, ' ')
          .trim(),
      )
    expect(
      unitsOf(
        '\\newcommand{\\inner}[1]{\\textbf{#1}\\par}\n\\newcommand{\\outer}[1]{\\inner{#1}}',
        'Previous sentence. \\outer{Middle words} Following sentence.',
      ),
    ).toEqual(['Previous sentence. \\outer{Middle words}', 'Following sentence.'])
    expect(
      unitsOf(
        '\\newcommand{\\inner}[1]{{\\bfseries #1}\\par}\n\\newcommand{\\outer}[1]{\\inner{#1}}',
        'First words \\outer{label words} Last words.',
      ),
    ).toEqual(['First words \\outer{label words}', 'Last words.'])
    // (and before it, where the macro it calls ends the paragraph before its argument)
    expect(
      unitsOf(
        '\\newcommand{\\innerb}[1]{\\par\\textbf{#1}}\n\\newcommand{\\outerb}[1]{\\innerb{#1}}',
        'Words before it. \\outerb{A head} and after it.',
      ),
    ).toEqual(['Words before it.', '\\outerb{A head} and after it.'])
  })
  it('a \\par inside a box’s own text ends that box’s paragraph alone: one unit', () => {
    expect(
      saidOf(
        '\\newcommand{\\inbox}[1]{\\fbox{\\parbox{3cm}{#1\\par}}}',
        'A sentence of ours with \\inbox{boxed words} inside it goes on.',
      ),
    ).toEqual(['A sentence of ours with inside it goes on.'])
  })
})

describe('a definition that ends the paragraph: the review of round 2 into main (#676)', () => {
  /** the marked main file's body as the marked compile writes it (with the line probes) */
  const markedBody = (preamble: string, body: string) => {
    const paper = openPaper(
      new Map([['main.tex', enc(`\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`)]]),
    )
    const out = new TextDecoder('latin1').decode(
      originalFiles(paper, { lines: true, layout: LAYOUT_CLASSES }).get('main.tex'),
    )
    return out.slice(out.indexOf('\\begin{document}'), out.indexOf('\\end{document}'))
  }
  it('no mark nor line probe between a call and the argument the command its body ends in takes', () => {
    // (`\labelthen{Label words}{Next words.}` is `Label words\par\strong{Next words.}`: TeX's paragraph ends inside the call,
    // where no mark can stand; a unit begun at the call's end set its line probe before `{Next words.}`, and \strong took the
    // probe for its argument: the marked TeX set other text than the paper's)
    const strong = '\\newcommand{\\strong}[1]{\\textbf{#1}}\n'
    for (const [def, tail] of [
      [`${strong}\\newcommand{\\labelthen}[1]{#1\\par\\strong}`, 'strong'],
      ['\\newcommand{\\labelthen}[1]{#1\\par\\textbf}', 'textbf'],
      [`${strong}\\newcommand{\\labelthen}[1]{#1\\vskip 2pt\\strong}`, 'vskip'],
    ] as const) {
      const marked = markedBody(def, 'Words before. \\labelthen{Label words}{Next words.} More words after.')
      expect(marked, tail).toMatch(/\\labelthen\{[^{}]*\}\{/)
      // (one unit, as the reading was before it read the definition's end, of TeX's two paragraphs; the call's prose in its
      // placeholder, the command its body ends in no table's, PDF-READER §18.129)
      expect(saidOf(def, 'Words before. \\labelthen{Label words}{Next words.} More words after.'), tail).toEqual([
        'Words before. Next words. More words after.',
      ])
    }
  })
  it('a \\par in a branch of a paper’s own conditional TeX does not take ends no paragraph (\\newif, never set: false)', () => {
    // (the call one placeholder: a conditional beside its prose is no table's, PDF-READER §18.129)
    const def = '\\newif\\ifdraft\n\\newcommand{\\maybe}[1]{#1\\ifdraft\\par\\fi}'
    expect(saidOf(def, 'Previous sentence. \\maybe{The first half} continues here.')).toEqual([
      'Previous sentence. continues here.',
    ])
    // (and one TeX surely takes, the conditional set true wherever TeX reads it: the paragraph ends there)
    expect(saidOf(`${def}\n\\drafttrue`, 'Previous sentence. \\maybe{The first half} continues here.')).toEqual([
      'Previous sentence.',
      'continues here.',
    ])
  })
  it('a paragraph command the paper defines anew is its own command (\\renewcommand{\\medbreak}{}): no paragraph end', () => {
    expect(
      saidOf(
        '\\renewcommand{\\medbreak}{}\n\\newcommand{\\inlinepiece}[1]{#1\\medbreak}',
        'Previous sentence. \\inlinepiece{an inline sentence} goes on.',
      ),
    ).toEqual(['Previous sentence. goes on.'])
  })
  it('a \\par inside a box nested in a box of the same environment is the outer box’s own: no paragraph end', () => {
    expect(
      saidOf(
        '\\newcommand{\\inbox}[1]{#1 \\begin{minipage}{3cm}\\begin{minipage}{2cm}Inner words.\\end{minipage}\\par Outer words.\\end{minipage}}',
        'A sentence of ours with \\inbox{boxed words} inside it goes on.',
      ),
    ).toEqual(['A sentence of ours with inside it goes on.'])
  })
})

describe('a definition that ends the paragraph: the review of #677', () => {
  it('a \\newif flag set later in the document than the call is no value proven at the call: no paragraph end read from it', () => {
    // (TeX runs `\newif` and the flag is false at the call; the paper's only `\drafttrue` stands after it. Read as true
    // wherever TeX reads it, the `\par` of the true branch cut the paragraph TeX does not end)
    const def = '\\newif\\ifdraft\n\\newcommand{\\maybe}[1]{#1\\ifdraft\\par\\fi}'
    expect(saidOf(def, 'Previous sentence. \\maybe{The first half} continues here.\n\n\\drafttrue Later words.')).toEqual([
      'Previous sentence. continues here.',
      'Later words.',
    ])
  })
  // RECORDED, NOT BUILT (Codex and Devin on #677; each fails until it is; over the lab's 245 papers no unit merges by them: the
  // units at this round's head are the line's byte for byte): where the reading cannot tell what TeX runs, it reads no
  // paragraph end, two of TeX's paragraphs one unit as before the definitions' ends were read
  it.fails('an environment opened in a branch TeX skips is no nesting: the \\par after the outer box ends the paragraph', () => {
    expect(
      saidOf(
        '\\newcommand{\\boxedline}[1]{#1 \\begin{minipage}{3cm}\\iffalse\\begin{minipage}{2cm}\\fi Boxed text.\\end{minipage}\\par}',
        'Previous sentence. \\boxedline{First paragraph.} Second paragraph.',
      ),
    ).toHaveLength(2)
  })
  it.fails('a redefinition TeX skips leaves the paragraph command its own: \\medbreak still ends the paragraph', () => {
    expect(
      saidOf(
        '\\iffalse\\renewcommand{\\medbreak}{}\\fi\n\\newcommand{\\labelpiece}[1]{#1\\medbreak}',
        'Previous sentence. \\labelpiece{First paragraph.} Second paragraph.',
      ),
    ).toHaveLength(2)
  })
})
