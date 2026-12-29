// A paper's own macro that stands for an environment's boundary (docs/PDF-READER.md §18.73): read as the boundary it is, from the
// paper's definition in force where it is called, never from its name. Its call cuts the text as the written `\begin{…}` /
// `\end{…}` would: a list's or a box's opening ends the paragraph before it, a theorem's end closes the theorem, a display's
// opening and its end are one display. Kept as a placeholder inside the paragraph, TeX sets no ink for it, and the reader's
// layout could not prove the unit. A macro that only looks like one (its `\begin` in an argument it does not execute, in a
// conditional's branch, in a string) stays what it was. Read through the source reader's public entry, on sources of our own.
import { describe, expect, it } from 'vitest'
import { openPaper } from '../../src/index.ts'

type Piece = { t: string; s?: string; src?: string }
const enc = (s: string) => new TextEncoder().encode(s)
const doc = (body: string, preamble = '') =>
  `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`
const unitsOf = (body: string, preamble = '') =>
  openPaper(new Map([['main.tex', enc(doc(body, preamble))]])).units.map((u) => ({
    kind: u.kind,
    pieces: u.pieces as Piece[],
  }))
const textOf = (u: { pieces: Piece[] }) =>
  u.pieces
    .filter((p) => p.t === 'text')
    .map((p) => p.s)
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
/** each unit as its kind, its text and its placeholders' sources */
const read = (body: string, preamble = '') =>
  unitsOf(body, preamble).map((u) => ({
    kind: u.kind,
    text: textOf(u),
    phs: u.pieces.filter((p) => p.t === 'ph').map((p) => p.src),
  }))

const LIST = '\\newcommand{\\ben}{\\begin{enumerate}}\n\\newcommand{\\een}{\\end{enumerate}}\n'
const LIST_BODY =
  'Words of the paragraph before it\n\\ben\n\\item The first item has words\n\\item The second item has words\n\\een\nWords of the paragraph after it.'
const LIST_UNITS = [
  { kind: 'para', text: 'Words of the paragraph before it', phs: [] },
  { kind: 'para', text: 'The first item has words', phs: [] },
  { kind: 'para', text: 'The second item has words', phs: [] },
  { kind: 'para', text: 'Words of the paragraph after it.', phs: [] },
]

describe("a macro whose body opens or closes a list or a box: the paragraph ends at its call, as at the written \\begin's", () => {
  it('a list opened and closed by the paper\'s macros (`\\ben … \\een`)', () => {
    expect(read(LIST_BODY, LIST)).toEqual(LIST_UNITS)
  })
  it('a list closed by a written \\end, opened by the macro', () => {
    expect(read(LIST_BODY.replace('\\een', '\\end{enumerate}'), LIST)).toEqual(LIST_UNITS)
  })
  it('a box whose options the body writes (`\\begin{mdframed}[…]`): nothing after the call is its argument', () => {
    expect(
      read(
        'Words before the box.\n\\obox Boxed words are here.\n\\cbox\nWords after the box.',
        '\\newcommand{\\obox}{\\begin{mdframed}[backgroundcolor=blue!3]}\n\\newcommand{\\cbox}{\\end{mdframed}}\n',
      ),
    ).toEqual([
      { kind: 'para', text: 'Words before the box.', phs: [] },
      { kind: 'para', text: 'Boxed words are here.', phs: [] },
      { kind: 'para', text: 'Words after the box.', phs: [] },
    ])
  })
  it("a body that ends at `\\begin{…}`: the environment's own arguments are read after the call, as after the written one", () => {
    expect(
      read(
        'Words before the box.\n\\bbox{0.5\\textwidth} Boxed words are here.\n\\end{minipage}\nWords after the box.',
        '\\newcommand{\\bbox}{\\begin{minipage}}\n',
      ),
    ).toEqual([
      { kind: 'para', text: 'Words before the box.', phs: [] },
      { kind: 'para', text: 'Boxed words are here.', phs: [] },
      { kind: 'para', text: 'Words after the box.', phs: [] },
    ])
  })
  it("\\newenvironment's begin and end parts used apart (`\\note … \\endnote`)", () => {
    expect(
      read(
        'Words before the note.\n\\note Inside the note there are words.\n\\endnote\nWords after the note.',
        '\\newenvironment{note}{\\begin{quote}}{\\end{quote}}\n',
      ),
    ).toEqual([
      { kind: 'para', text: 'Words before the note.', phs: [] },
      { kind: 'para', text: 'Inside the note there are words.', phs: [] },
      { kind: 'para', text: 'Words after the note.', phs: [] },
    ])
  })
  it('through another of the paper\'s macros, and through a \\let of one', () => {
    expect(read(LIST_BODY.replace('\\ben', '\\bl').replace('\\een', '\\el'), `${LIST}\\newcommand{\\bl}{\\ben}\n\\let\\el\\een\n`)).toEqual(
      LIST_UNITS,
    )
  })
})

describe("a theorem's end by the paper's macro closes the theorem", () => {
  const THEOREMS = '\\newtheorem{thm}{Theorem}\n\\newcommand{\\bthm}{\\begin{thm}}\n\\newcommand{\\ethm}{\\end{thm}}\n'
  const UNITS = [
    { kind: 'theorem', text: 'Every graph here is fine.', phs: [] },
    { kind: 'para', text: 'Then the text goes on.', phs: [] },
  ]
  it('opened by the written \\begin', () => {
    expect(read('\\begin{thm} Every graph here is fine.\n\\ethm\nThen the text goes on.', THEOREMS)).toEqual(UNITS)
  })
  it("opened by the paper's macro too", () => {
    expect(read('\\bthm Every graph here is fine.\n\\ethm\nThen the text goes on.', THEOREMS)).toEqual(UNITS)
  })
})

describe("a display opened by the paper's macro is one display, whatever its definition takes", () => {
  const ONE = (src: string) => [{ kind: 'para', text: 'Words before the formula and words after it.', phs: [src] }]
  it('a macro of one argument, its body more than `\\begin{equation}` (`\\be{label}`)', () => {
    expect(
      read(
        'Words before the formula\n\\be{eq:a}\nx = y\n\\ee\nand words after it.',
        '\\newcommand{\\be}[1]{\\begin{equation}\\label{#1}}\n\\newcommand{\\ee}{\\end{equation}}\n',
      ),
    ).toEqual(ONE('\\be{eq:a}\nx = y\n\\ee'))
  })
  it('closed by a written \\end{equation}', () => {
    expect(
      read(
        'Words before the formula\n\\be{eq:a}\nx = y\n\\end{equation}\nand words after it.',
        '\\newcommand{\\be}[1]{\\begin{equation}\\label{#1}}\n',
      ),
    ).toEqual(ONE('\\be{eq:a}\nx = y\n\\end{equation}'))
  })
  it("a written \\begin{equation} closed by the paper's macro", () => {
    expect(
      read('Words before the formula\n\\begin{equation}\nx = y\n\\ee\nand words after it.', '\\newcommand{\\ee}{\\end{equation}}\n'),
    ).toEqual(ONE('\\begin{equation}\nx = y\n\\ee'))
  })
  it('a macro whose argument TeX delimits by a token (`\\def\\bal#1\\eal{\\begin{align}#1\\end{align}}`)', () => {
    expect(
      read('Words before the formula\n\\bal\nx &= y\n\\eal\nand words after it.', '\\def\\bal#1\\eal{\\begin{align}#1\\end{align}}\n'),
    ).toEqual(ONE('\\bal\nx &= y\n\\eal'))
  })
  it('a \\let of such a macro, and a macro whose body calls one', () => {
    const P = '\\newcommand{\\be}{\\begin{equation}}\n\\newcommand{\\ee}{\\end{equation}}\n'
    expect(read('Words before the formula\n\\bq\nx = y\n\\eq\nand words after it.', `${P}\\let\\bq\\be\n\\let\\eq\\ee\n`)).toEqual(
      ONE('\\bq\nx = y\n\\eq'),
    )
    expect(
      read('Words before the formula\n\\bx\nx = y\n\\ex\nand words after it.', `${P}\\newcommand{\\bx}{\\be}\n\\newcommand{\\ex}{\\ee}\n`),
    ).toEqual(ONE('\\bx\nx = y\n\\ex'))
    expect(
      read(
        'Words before the formula\n\\bx\nx = y\n\\ee\nand words after it.',
        `${P}\\newcommand{\\bel}[1]{\\begin{equation}\\label{#1}}\n\\newcommand{\\bx}{\\bel{eq:b}}\n`,
      ),
    ).toEqual(ONE('\\bx\nx = y\n\\ee'))
  })
})

describe('the definition in force where the macro is called decides, in the order TeX reads them', () => {
  it('a redefinition later in the preamble replaces the boundary', () => {
    expect(read(LIST_BODY, `${LIST}\\renewcommand{\\ben}{\\textbf{N}}\n`)[0]!.phs).toEqual(['\\ben'])
  })
  it("a definition the reading does not take apart (xparse's \\RenewDocumentCommand) leaves no older boundary in force", () => {
    expect(read(LIST_BODY, `${LIST}\\RenewDocumentCommand{\\ben}{}{\\textbf{N}}\n`)[0]!.phs).toEqual(['\\ben'])
  })
  it('a boundary defined last in the preamble is one, whatever was defined before it', () => {
    expect(read(LIST_BODY, `\\newcommand{\\ben}{\\textbf{N}}\n\\renewcommand{\\ben}{\\begin{enumerate}}\n\\newcommand{\\een}{\\end{enumerate}}\n`)).toEqual(
      LIST_UNITS,
    )
  })
  it('the first of two preamble definitions TeX replaces is not read (`\\newcommand{\\be}[1]{…}` then `\\def\\be{…}`)', () => {
    expect(
      read(
        'Words before the formula\n\\be \\label{eq:c}\nx = y\n\\ee\nand words after it.',
        '\\newcommand{\\be}[1]{\\begin{equation}\\label{#1}}\n\\newcommand{\\ee}{\\end{equation}}\n\\def\\be{\\begin{equation}}\n',
      ),
    ).toEqual([{ kind: 'para', text: 'Words before the formula and words after it.', phs: ['\\be \\label{eq:c}\nx = y\n\\ee'] }])
  })
  it('a redefinition in the body ends the boundary from there on', () => {
    const us = read(
      'Words before the formula\n\\be\nx = y\n\\ee\nand words after it.\n\n\\renewcommand{\\be}{B}\\renewcommand{\\ee}{E}\nMore words \\be{} and \\ee{} here.',
      '\\newcommand{\\be}{\\begin{equation}}\n\\newcommand{\\ee}{\\end{equation}}\n',
    )
    expect(us[0]).toEqual({ kind: 'para', text: 'Words before the formula and words after it.', phs: ['\\be\nx = y\n\\ee'] })
    expect(us.at(-1)!.text).toBe('More words and here.')
  })
})

describe('a macro that only looks like a boundary stays what it was (the controls)', () => {
  const kept = (preamble: string) => {
    const us = read(LIST_BODY, preamble)
    // (the call a placeholder of the paragraph before the list's items, as before)
    expect(us[0]!.phs).toEqual(['\\ben'])
    expect(us[0]!.text).toBe('Words of the paragraph before it')
  }
  it('its \\begin in a string', () => kept('\\newcommand{\\ben}{\\string\\begin\\{enumerate\\}}\n'))
  it("its \\begin in a conditional's branch", () => kept('\\newcommand{\\ben}{\\iffalse\\begin{enumerate}\\fi}\n'))
  it('its \\begin in an argument a macro does not execute', () =>
    kept('\\newcommand{\\gobble}[1]{}\n\\newcommand{\\ben}{\\gobble{\\begin{enumerate}}}\n'))
  it('a meaning the reading cannot tell (an \\edef, a \\let of a character) leaves the call as it was read, the rest read', () => {
    expect(read(LIST_BODY, `${LIST}\\edef\\cx{\\ben}\n\\let\\cy=y\n`)).toEqual(LIST_UNITS)
    expect(read('Words before \\cx{} and \\cy{} after it.', `${LIST}\\edef\\cx{\\ben}\n\\let\\cy=y\n`)).toEqual([
      { kind: 'para', text: 'Words before and after it.', phs: ['\\cx{}', '\\cy{}'] },
    ])
  })
  it('a \\let made before the macro it copies is defined', () => {
    const us = read(
      'Words before the formula\n\\bq\nx = y\n\\eq\nand words after it.',
      '\\let\\bq\\be\n\\let\\eq\\ee\n\\newcommand{\\be}{\\begin{equation}}\n\\newcommand{\\ee}{\\end{equation}}\n',
    )
    expect(us).toEqual([{ kind: 'para', text: 'Words before the formula x = y and words after it.', phs: ['\\bq', '\\eq'] }])
  })
  it("a theorem's look-alike end: the written \\end closes it", () => {
    expect(
      read(
        '\\begin{thm} Every graph here is fine.\n\\ethm more words.\n\\end{thm}\nThen the text goes on.',
        '\\newtheorem{thm}{Theorem}\n\\newcommand{\\ethm}{\\texttt{\\string\\end\\{thm\\}}}\n',
      ).map((u) => u.kind),
    ).toEqual(['theorem', 'para'])
  })
  it("a delimited macro whose body is no environment, and one whose body sets the display whole around an undelimited argument", () => {
    expect(read('Words before \\pair a b\\endpair{} and after it.', '\\def\\pair#1\\endpair{(#1)}\n')).toEqual([
      { kind: 'para', text: 'Words before a b and after it.', phs: ['\\pair', '\\endpair{}'] },
    ])
    expect(read('Words before the formula \\eqn{x = y} and words after it.', '\\newcommand{\\eqn}[1]{\\begin{equation}#1\\end{equation}}\n')).toEqual([
      { kind: 'para', text: 'Words before the formula and words after it.', phs: ['\\eqn{x = y}'] },
    ])
  })
})

describe("the review round's cases: a boundary only where TeX executes it, and nothing of the text lost", () => {
  const THM = '\\newtheorem{thm}{Theorem}\n\\newcommand{\\ethm}{\\end{thm}}\n'
  const kinds = (body: string, preamble: string) => read(body, preamble).map((u) => [u.kind, u.text])
  it('a closing macro TeX takes as an operand (`\\let\\dummy\\ethm`) closes nothing', () => {
    expect(kinds('\\begin{thm} First theorem words. \\let\\dummy\\ethm More theorem words.\n\\end{thm}\nAfter it.', THM)).toEqual([
      ['theorem', 'First theorem words. More theorem words.'],
      ['para', 'After it.'],
    ])
  })
  it('a closing macro named in \\verb closes nothing', () => {
    expect(kinds('\\begin{thm} First theorem words \\verb|\\ethm| more theorem words.\n\\end{thm}\nAfter it.', THM).map((x) => x[0])).toEqual([
      'theorem',
      'para',
    ])
  })
  it('a body that prints `\\end{…}` with \\string closes nothing', () => {
    expect(
      kinds(
        '\\begin{thm} First theorem words. \\literal More theorem words.\n\\end{thm}\nAfter it.',
        '\\newtheorem{thm}{Theorem}\n\\newcommand{\\literal}{\\string\\end{thm}}\n',
      ),
    ).toEqual([
      ['theorem', 'First theorem words. More theorem words.'],
      ['para', 'After it.'],
    ])
  })
  it("an opening macro whose body sets one of its arguments as prose keeps that prose", () => {
    expect(
      read(
        'Before the quote.\n\\startquote{This is the first quoted sentence.} Other quoted words are here.\n\\end{quote}\nAfter it.',
        '\\newcommand{\\startquote}[1]{\\begin{quote}#1}\n',
      ).some((u) => u.text.includes('This is the first quoted sentence.')),
    ).toBe(true)
  })
  it("a table opener whose body gives only some of the table's arguments is read as before: no cell holds an argument", () => {
    // (the arguments the source gives after the call are the table's, which this reading does not split: the call stays as the
    // reader read it before this rule, no table opened)
    const us = read('\\btab{\\textwidth}{l r}\nOne & Two \\\\\n\\end{tabular*}', '\\newcommand{\\btab}[1]{\\begin{tabular*}{#1}}\n')
    expect(us.filter((u) => u.kind === 'cell')).toEqual([])
  })
  it('a theorem a macro sets whole, closed by a closing macro, takes no prose after it', () => {
    expect(kinds('\\thmx{The whole theorem is here.}\nThe text after it.', `${THM}\\newcommand{\\thmx}[1]{\\begin{thm}#1\\ethm}\n`)).not.toContainEqual([
      'theorem',
      'The text after it.',
    ])
  })
  it('a display opener whose closing macro is defined where the reading cannot tell is read as before, its formula never text', () => {
    expect(
      read(
        'Words before the formula\n\\be\nx = y\n\\ee\nand words after it.',
        '\\newcommand{\\be}{\\begin{equation}}\n\\AtBeginDocument{\\newcommand{\\ee}{\\end{equation}}}\n',
      ),
    ).toEqual([{ kind: 'para', text: 'Words before the formula and words after it.', phs: ['\\be\nx = y\n\\ee'] }])
  })
})

// The second review round's four cases (F4's E5 carries them, each Codex's probe on content of our own): the boundary reading
// follows TeX's order inside the environment too, keeps the prose a closing macro sets before its \end, reads a definitions
// file each time the paper inputs it, and takes only the written \end for one.
describe("the second review round's cases: TeX's order, the prose kept, every \\input read, the written \\end alone", () => {
  const THM = '\\newtheorem{thm}{Theorem}\n\\newcommand{\\ethm}{\\end{thm}}\n'
  const kinds = (body: string, preamble: string) => read(body, preamble).map((u) => [u.kind, u.text])
  it('a closing macro redefined inside the environment before its call closes nothing there', () => {
    const units = kinds('\\begin{thm} First theorem words. \\renewcommand{\\ethm}{E} \\ethm More theorem words.\n\\end{thm}\nAfter it.', THM)
    expect(units.filter(([k]) => k === 'theorem').map(([, t]) => t).join(' ')).toContain('More theorem words.')
    expect(units.filter(([k]) => k === 'para').map(([, t]) => t)).toEqual(['After it.'])
  })
  it('a closing macro defined inside the environment before its call closes it there (the control)', () => {
    expect(kinds('\\begin{thm} First theorem words. \\renewcommand{\\ethm}{\\end{thm}} \\ethm\nAfter it.', '\\newtheorem{thm}{Theorem}\n\\newcommand{\\ethm}{E}\n')).toEqual([
      ['theorem', 'First theorem words.'],
      ['para', 'After it.'],
    ])
  })
  it('a closing macro that sets prose of its argument before its \\end: the call one placeholder (the \\end beside the prose is no table’s, PDF-READER §18.129; as a pair, the unit read on past it)', () => {
    const units = kinds(
      '\\begin{quote} First quoted words. \\finishquote{The final quoted sentence.} After the quote.\n\nThe next paragraph.',
      '\\newcommand{\\finishquote}[1]{#1\\end{quote}}\n',
    )
    const text = units.map(([, t]) => t).join(' ')
    expect(text).toContain('First quoted words.')
    expect(text).not.toContain('The final quoted sentence.')
  })
  it("a display's closing macro that sets more of the formula before its \\end closes it, one display (the control)", () => {
    expect(read('Words before the formula\n\\begin{equation} x = y \\eeq\nand words after it.', '\\newcommand{\\eeq}{\\nonumber\\end{equation}}\n')).toEqual([
      { kind: 'para', text: 'Words before the formula and words after it.', phs: ['\\begin{equation} x = y \\eeq'] },
    ])
  })
  it("a theorem's closing macro that sets no prose before its \\end closes it (the control: `\\qed\\end{thm}`)", () => {
    expect(kinds('\\begin{thm} Every graph here is fine.\n\\ethm\nThen the text goes on.', '\\newtheorem{thm}{Theorem}\n\\newcommand{\\ethm}{\\qed\\end{thm}}\n')).toEqual([
      ['theorem', 'Every graph here is fine.'],
      ['para', 'Then the text goes on.'],
    ])
  })
  const files = (main: string, more: Record<string, string>) =>
    openPaper(new Map([['main.tex', enc(main)], ...Object.entries(more).map(([k, v]) => [k, enc(v)] as [string, Uint8Array])]))
      .units.map((u) => ({ kind: u.kind, text: textOf({ pieces: u.pieces as Piece[] }), phs: (u.pieces as Piece[]).filter((p) => p.t === 'ph').map((p) => p.src) }))
  const DEFS = '\\def\\be{\\begin{equation}}\n\\def\\ee{\\end{equation}}\n'
  it('a definitions file the preamble inputs twice is read each time, as TeX executes each \\input', () => {
    expect(files(doc('Words before \\be x=y \\ee and words after.', '\\input{defs}\n\\def\\be{B}\n\\input{defs}\n'), { 'defs.tex': DEFS })).toEqual([
      { kind: 'para', text: 'Words before and words after.', phs: ['\\be x=y \\ee'] },
    ])
  })
  it('a package loaded twice is read once, as LaTeX loads it (the control)', () => {
    const units = files(doc('Words before \\be x=y \\ee and words after.', '\\usepackage{mine}\n\\def\\be{B}\n\\usepackage{mine}\n'), { 'mine.sty': DEFS })
    expect(units.map((u) => u.phs.join(' '))).not.toContain('\\be x=y \\ee')
  })
  type Closing = Piece & { closes?: number }
  const closesOf = (body: string, preamble: string) =>
    (openPaper(new Map([['main.tex', enc(doc(body, preamble))]])).units.flatMap((u) => u.pieces as Closing[]).find((p) => p.t === 'ph') as Closing | undefined)?.closes
  it('a display closed by a macro whose name begins with `end` has its close where that call begins, as one named otherwise', () => {
    const body = (m: string) => `Words before the formula\n\\begin{equation} x = y. \\${m}\nand words after it.`
    const by = closesOf(body('ee'), '\\newcommand{\\ee}{\\end{equation}}\n')
    expect(by).toBeTypeOf('number')
    expect(closesOf(body('endeq'), '\\newcommand{\\endeq}{\\end{equation}}\n')).toBe(by)
  })
  it('a display closed by its written \\end has no close of a macro (the control)', () => {
    expect(closesOf('Words before the formula\n\\begin{equation} x = y. \\end{equation}\nand words after it.', '')).toBeUndefined()
  })
})

// The review round of F4's PR-4 (Devin's and Codex's probes, on content of our own): a definition inside a group the environment
// holds is undone where the group ends, as TeX undoes it; and what a closer sets before its \end through a command that prints no
// letter (the role table's: `\vspace{1ex}`, `\label{…}`) is no prose of the environment.
describe("the review round of the kernel's symbols: a group's definition undone, a closer's non-printing commands", () => {
  const THM = '\\newtheorem{thm}{Theorem}\n'
  const kinds = (body: string, preamble: string) => read(body, preamble).map((u) => [u.kind, u.text])
  for (const inner of ['{\\renewcommand{\\ee}{E}y}', '{\\def\\ee{X}}'])
    it(`a closer redefined inside a group the display holds closes it where TeX closes it (${inner})`, () => {
      const units = kinds(`Words before the formula\n\\begin{equation} x=${inner} \\ee\nand words after it.\n\nThe next paragraph.`, '\\newcommand{\\ee}{\\end{equation}}\n')
      expect(units.map(([, t]) => t)).toContain('The next paragraph.')
    })
  it('a definition whose scope outlasts that of one before it stays in force (a `%` in \verb hides a brace from the first alone)', () => {
    const display = '\\begin{align} x {\\def\\i{w}\\verb|%|\\def\\ee{w}{\n\\alpha} y \\ee z\n\\end{align}'
    const [u] = read(`Words before the formula\n${display}\nand words after it.`, '\\newcommand{\\ee}{\\end{align}}\n')
    expect(u?.phs).toEqual([display])
  })
  it('definitions that outlast a scope together stay in force in their order, the last of a name standing', () => {
    const display = '\\bal x \\def\\i{w}\\verb|%|\\def\\ee{w}\\let\\ee\\stopped\\verb|{|\n\\alpha} y \\ee'
    const [u] = read(
      `Words before the formula\n${display}\nand words after it.`,
      '\\newcommand{\\bal}{\\begin{align}}\n\\newcommand{\\stopped}{\\end{align}}\n',
    )
    expect(u?.phs).toEqual([display])
  })
  it('a definition inside a display is undone at its end: the next display is closed by the meaning before it', () => {
    const displays = ['\\begin{align} x \\def\\ee{w}\\ee y \\end{align}', '\\begin{align} z \\ee']
    const [u] = read(
      `Words before the formulas\n${displays[0]}\nand words between\n${displays[1]}\nand words after them.`,
      '\\newcommand{\\ee}{\\end{align}}\n',
    )
    expect(u?.phs).toEqual(displays)
  })
  it('a macro that closes a display through two others closes it', () => {
    const display = '\\begin{align} x \\ea'
    const [u] = read(
      `Words before the formula\n${display}\nand words after it.`,
      '\\newcommand{\\ec}{\\end{align}}\n\\newcommand{\\eb}{\\ec}\n\\newcommand{\\ea}{\\eb}\n',
    )
    expect(u?.phs).toEqual([display])
  })
  // (the closer asked, the macro it reaches redefined, the closer asked again: in a group and past its end, and for good)
  const CLOSERS = '\\newcommand{\\ec}{\\end{align}}\n\\newcommand{\\eb}{\\ec}\n\\newcommand{\\ea}{\\eb}\n'
  for (const [how, defs, inner] of [
    ['through two others', CLOSERS, '\\def\\ec{w}'],
    ['through a \\let of one that calls it', `${CLOSERS}\\let\\el\\ea\n\\renewcommand{\\ea}{\\el}\n`, '\\def\\ec{w}'],
    ['through macros that call each other', '\\newcommand{\\ea}{\\eb}\n\\newcommand{\\eb}{\\ea w\\end{align}}\n', '\\def\\eb{\\ea}'],
  ] as const) {
    it(`a closer whose meaning is changed ${how} in a group closes the display past the group's end`, () => {
      const displays = ['\\begin{align} x \\ea', `\\begin{align} y {${inner}\\ea z} \\ea`]
      const [u] = read(`Words before the formulas\n${displays[0]}\nand words between\n${displays[1]}\nand words after them.`, defs)
      expect(u?.phs).toEqual(displays)
    })
    it(`a closer that comes to be one ${how} closes the display after it`, () => {
      const displays = [`\\begin{align} x {${inner}\\ea} \\end{align}`, '\\begin{align} y \\ea']
      const [u] = read(`Words before the formulas\n${displays[0]}\nand words between\n${displays[1]}\nand words after them.`, defs)
      expect(u?.phs).toEqual(displays)
    })
  }
  it('a closer read through one that closed a display before it closes the next', () => {
    const displays = ['\\begin{align} x \\ec', '\\begin{align} y \\ea']
    const [u] = read(`Words before the formulas\n${displays[0]}\nand words between\n${displays[1]}\nand words after them.`, CLOSERS)
    expect(u?.phs).toEqual(displays)
  })
  for (const closer of ['\\vspace{1ex}\\end{thm}', '\\label{thm:main}\\end{thm}'])
    it(`a theorem's closer that sets no letter before its \\end closes it (${closer})`, () => {
      expect(kinds('\\begin{thm} Every graph here is fine.\n\\ethm\nThen the text goes on.', `${THM}\\newcommand{\\ethm}{${closer}}\n`)).toEqual([
        ['theorem', 'Every graph here is fine.'],
        ['para', 'Then the text goes on.'],
      ])
    })
})
