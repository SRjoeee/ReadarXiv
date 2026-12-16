// @vitest-environment node
// soul's `\hl`, `\ul` and `\st` (`\texthl`, `\textul`, `\textst`, of which they are copies) read as a text group of their unit, as
// ulem's `\uline` is, where soul sets the call's argument itself as text or as a box: characters, spaces and ties; the face
// commands and accents of soul's own table (soul-ori.sty's `\SOUL@cmds`), read as the reader reads them anywhere; a formula
// `$…$`; an `\mbox{…}` or `\hbox{…}`, whatever it holds and whatever the paper defines or registers for the name (soul meets
// the token itself and sets an `\hbox` of TeX's). Any other call stays one placeholder, as before: a brace group, a forced
// break, a declaration, a footnote, any other command, a command the paper registers with soul; `\so` and `\caps` (they space the
// letters); a call the paper defines itself, or one of a paper that does not load soul; a call glued to a letter, or in a table's
// cell (where soul's ground or line cannot be read as the group's); a paper's macro around a soul call (docs/PDF-READER.md §18.51).
// Sources of our own, read through the source reader's public reading (loadProject).
import { describe, expect, it } from 'vitest'
import { inMemory, loadProject, soulReadCount, walkStepCount } from '../../src/source/latex-front.ts'

type Piece = { t: string; s?: string; src?: string }
type Unit = { kind: string; pieces: Piece[] }
const enc = (s: string) => new TextEncoder().encode(s)
const SOUL = '\\usepackage{xcolor}\n\\usepackage{soul}'
const doc = (preamble: string, body: string) =>
  `\\documentclass{article}\n${preamble}\n\\begin{document}\nThe running text of the paper.\n\n${body}\n\n\\begin{thebibliography}{9}\\bibitem{a} A. Author. A title of a paper. 2020.\\end{thebibliography}\n\\end{document}\n`
const unitsOf = (preamble: string, body: string): Unit[] =>
  loadProject(inMemory(new Map([['main.tex', enc(doc(preamble, body))]])), 'main.tex', { tables: true }).units
/** the units of a paper whose class is a file of its own, `cls.cls` beside main.tex */
const unitsWith = (cls: string, text: string, preamble: string, body: string): Unit[] =>
  loadProject(
    inMemory(
      new Map([
        ['main.tex', enc(doc(preamble, body).replace('{article}', `{${cls}}`))],
        [`${cls}.cls`, enc(text)],
      ]),
    ),
    'main.tex',
    { tables: true },
  ).units
/** a unit's text pieces as they stand, nothing between them */
const plain = (u: Unit) =>
  u.pieces
    .filter((p) => p.t === 'text')
    .map((p) => p.s)
    .join('')
const holding = (us: Unit[], w: string) => us.filter((u) => plain(u).includes(w))
const opens = (u: Unit) => u.pieces.filter((p) => p.t === 'open').map((p) => p.src)

/** the call a group of its unit: the unit holding `words` holds the call's open among its groups, and its text */
const group = (body: string, words: string, open = '\\hl{', preamble = SOUL) => {
  const us = unitsOf(preamble, body)
  const [u] = holding(us, words)
  expect([body, u ? opens(u).includes(open) : null]).toEqual([body, true])
  return u!
}
/** the call one placeholder, as before: no unit holds its argument's words, and the unit holding `around` holds the call's
 *  source as one placeholder */
const element = (body: string, call: string, words: string, around = 'We read', preamble = SOUL) => {
  const us = unitsOf(preamble, body)
  expect([body, holding(us, words).map(plain)]).toEqual([body, []])
  const [u] = holding(us, around)
  expect([body, u?.pieces.some((p) => p.t === 'ph' && p.src === call)]).toEqual([body, true])
}

describe('a call of soul’s whose argument soul sets as text or as a box: a group of its unit', () => {
  it('each of the six commands, round words of the paragraph', () => {
    for (const cmd of ['hl', 'ul', 'st', 'texthl', 'textul', 'textst']) {
      const u = group(`We read \\${cmd}{alpha words} here.`, 'alpha words', `\\${cmd}{`)
      expect(plain(u)).toBe('We read alpha words here.')
    }
  })
  it('a call that is its paragraph’s whole text: a unit of its own, its text the argument’s', () => {
    const u = group('\\hl{A whole paragraph of words.}', 'A whole paragraph', '\\hl{')
    expect(plain(u).trim()).toBe('A whole paragraph of words.')
  })
  it('soulutf8, which loads soul, as soul itself', () => {
    group('We read \\hl{alpha words} here.', 'alpha words', '\\hl{', '\\usepackage{xcolor}\n\\usepackage{soulutf8}')
  })
  it('a formula, a tie, an \\mbox or \\hbox of anything, a line end: each as the reader reads it', () => {
    const u = group('We read \\hl{alpha $x$ words} here.', 'alpha', '\\hl{')
    expect(u.pieces.some((p) => p.t === 'ph' && p.src === '$x$')).toBe(true)
    group('We read \\hl{alpha~words} here.', 'alpha', '\\hl{')
    const m = group('We read \\hl{alpha \\mbox{\\cite{a}} words} here.', 'alpha', '\\hl{')
    expect(opens(m)).toEqual(['\\hl{', '\\mbox{'])
    group('We read \\hl{alpha \\hbox{boxed} words} here.', 'alpha', '\\hl{')
    group('We read \\hl{alpha\nwords} here.', 'alpha', '\\hl{')
  })
  it('a face command of soul’s table, round text or a formula, and an accent', () => {
    const u = group('We read \\hl{alpha \\textbf{bold} \\emph{one $y$} words} here.', 'alpha', '\\hl{')
    expect(opens(u)).toEqual(['\\hl{', '\\textbf{', '\\emph{'])
    group("We read \\hl{caf\\'e and na\\\"ive words} here.", 'and na', '\\hl{')
  })
  it('an escaped character (`\\%`, `\\&`), which the reader reads as its character', () => {
    group('We read \\hl{alpha 50\\% and \\& words} here.', 'alpha', '\\hl{')
  })
  it('beside punctuation and in parentheses, with no letter against it', () => {
    group('We read (\\hl{alpha words}) here.', 'alpha', '\\hl{')
    group('We read \\hl{alpha words}, and more.', 'alpha', '\\hl{')
    group('We read~\\hl{alpha words} here.', 'alpha', '\\hl{')
  })
})

describe('an \\mbox the paper defines: soul sets it by its token, never by the paper’s meaning', () => {
  // soul-ori.sty's \SOUL@eval meets the token `\mbox` (or `\hbox`) by `\ifx`, before it looks a token up in its table, and
  // \SOUL@addprotect drops it and sets `\hbox{…}` of what it holds: a definition of the paper's `\mbox` never runs there; one
  // of its `\hbox` does, soul's own `\hbox` being the paper's then
  /** a class of the paper's own that lets `\mbox` and `\hbox` be `\relax` while hyperref makes a bookmark (a hook's argument) */
  const HOOKED = [
    '\\NeedsTeXFormat{LaTeX2e}',
    '\\ProvidesClass{hooked}',
    '\\LoadClass{article}',
    '\\@ifundefined{pdfstringdefPreHook}{\\let\\pdfstringdefPreHook\\@empty}{}',
    '\\g@addto@macro\\pdfstringdefPreHook{\\let\\mbox\\relax\\let\\hbox\\relax}',
  ].join('\n')
  /** a preamble that defines `\mbox` again, a frame round what it holds */
  const FRAMED = `${SOUL}\n\\renewcommand{\\mbox}[1]{\\leavevmode\\hbox{\\vrule\\,#1\\,\\vrule}}`
  const cite = (u: Unit | undefined) => u?.pieces.some((p) => p.t === 'ph' && p.src === '\\cite{a}')
  const strip = (u: Unit | undefined) => u?.pieces.map((p) => [p.t, p.s ?? p.src ?? ''])
  it('a class that lets `\\mbox` be `\\relax` in a hook’s argument: the call a group, read as where it defines none', () => {
    const body = 'We read \\hl{alpha \\mbox{\\cite{a}} words} here.'
    const [u] = holding(unitsWith('hooked', HOOKED, SOUL, body), 'alpha')
    const [v] = holding(unitsOf(SOUL, body), 'alpha')
    expect([u && opens(u), cite(u), strip(u)]).toEqual([['\\hl{', '\\mbox{'], true, strip(v)])
  })
  it('an `\\hbox` the paper defines: one placeholder still (soul’s own `\\hbox{…}` runs the paper’s meaning)', () => {
    const us = unitsWith('hooked', HOOKED, SOUL, 'We read \\hl{alpha \\hbox{\\cite{a}} words} here.')
    expect(holding(us, 'alpha')).toEqual([])
    const [u] = holding(us, 'We read')
    expect(u?.pieces.some((p) => p.t === 'ph' && p.src === '\\hl{alpha \\hbox{\\cite{a}} words}')).toBe(true)
  })
  it('a preamble that defines `\\mbox` again: the call a group, its \\mbox a box of it, a formula in it its piece', () => {
    const [u] = holding(unitsOf(FRAMED, 'We read \\hl{alpha \\mbox{\\cite{a}} words} here.'), 'alpha')
    expect([u && opens(u), cite(u)]).toEqual([['\\hl{', '\\mbox{'], true])
    const [f] = holding(unitsOf(FRAMED, 'We read \\hl{alpha \\mbox{$x$} words} here.'), 'alpha')
    expect([f && opens(f), f?.pieces.some((p) => p.t === 'ph' && p.src === '$x$')]).toEqual([['\\hl{', '\\mbox{'], true])
  })
  it('outside a soul call, an \\mbox the paper defines reads as it did', () => {
    const body = 'We read alpha \\mbox{boxed $x$} and \\mbox{\\cite{a}} words here.'
    const all = (us: Unit[]) => us.map(strip)
    const plainly = all(unitsOf(SOUL, body))
    expect(all(unitsWith('hooked', HOOKED, SOUL, body))).toEqual(plainly)
    expect(all(unitsOf(FRAMED, body))).toEqual(plainly)
  })
  it('a paper that registers `\\mbox` or `\\hbox` with soul: a group still (soul meets them before it reads its table)', () => {
    for (const box of ['mbox', 'hbox'])
      group(`We read \\hl{alpha \\${box}{boxed} words} here.`, 'alpha', '\\hl{', `${SOUL}\n\\soulregister{\\${box}}{0}`)
  })
})

describe('what soul does not set as text or a box: the call one placeholder, as before', () => {
  it('a brace group, a forced break, a declaration, a footnote', () => {
    element('We read \\hl{alpha {grouped} words} here.', '\\hl{alpha {grouped} words}', 'alpha')
    element('We read \\hl{alpha \\\\ words} here.', '\\hl{alpha \\\\ words}', 'alpha')
    element('We read \\hl{alpha \\bfseries words} here.', '\\hl{alpha \\bfseries words}', 'alpha')
    element('We read \\hl{alpha\\footnote{A note.} words} here.', '\\hl{alpha\\footnote{A note.} words}', 'alpha')
  })
  it('any other command: a citation, a face the reader reads as an element, a text symbol, a formula of `\\(`', () => {
    element('We read \\hl{alpha \\cite{a} words} here.', '\\hl{alpha \\cite{a} words}', 'alpha')
    element('We read \\hl{alpha \\texttt{code} words} here.', '\\hl{alpha \\texttt{code} words}', 'alpha')
    element('We read \\hl{alpha \\MakeUppercase{up} words} here.', '\\hl{alpha \\MakeUppercase{up} words}', 'alpha')
    element('We read \\hl{alpha \\ldots{} words} here.', '\\hl{alpha \\ldots{} words}', 'alpha')
    element('We read \\hl{alpha \\(x\\) words} here.', '\\hl{alpha \\(x\\) words}', 'alpha')
  })
  it('a soul call inside another', () => {
    element('We read \\hl{alpha \\ul{inner} words} here.', '\\hl{alpha \\ul{inner} words}', 'alpha')
  })
  it('a command the paper registers with soul (`\\soulregister`), a face among them', () => {
    element(
      'We read \\hl{alpha \\textbf{bold} words} here.',
      '\\hl{alpha \\textbf{bold} words}',
      'alpha',
      'We read',
      `${SOUL}\n\\soulregister{\\textbf}{7}`,
    )
  })
  it('`\\so` and `\\caps`, which space the letters', () => {
    element('We read \\so{alpha words} here.', '\\so{alpha words}', 'alpha')
    element('We read \\caps{alpha words} here.', '\\caps{alpha words}', 'alpha')
  })
})

describe('an address in the call’s text, which the unit’s reading makes a placeholder: the call one placeholder, as before', () => {
  // (the unit's pieces are read once its walk ends (keepAddresses): an address there is a placeholder the marking boxes with its
  // marks, a box soul's lines never break where the paper's compile broke the address at its hyphens and slashes)
  it('a web address, one of www., an e-mail', () => {
    for (const [call, words] of [
      ['\\hl{the code at https://example.org/some-group/a-long-path/to-the-code-base here}', 'the code at'],
      ['\\ul{the site www.example-site.org/a-path/b-path here}', 'the site'],
      ['\\st{write to someone-x@example-host.org now}', 'write to'],
    ] as const)
      element(`We read ${call} and more.`, call, words)
  })
  it('inside an \\mbox of the call, which soul never scans: a group, the address its placeholder in the box', () => {
    const u = group('We read \\hl{the code at \\mbox{https://example.org/a-b/c-d} here} and more.', 'the code at', '\\hl{')
    expect(u.pieces.some((p) => p.t === 'ph' && p.src === 'https://example.org/a-b/c-d')).toBe(true)
  })
})

describe('a call whose text holds no letter or digit, which the located ink finds a group by: one placeholder, as before', () => {
  // (a group's glyphs are found by its letters and digits (locate/group-style.ts groupLettersOf), and a soul group's ground by
  // its glyphs: a group of marks alone is found nowhere, and its ground would stay under the unit's translated words)
  it('marks alone, a formula alone, a tie alone, in a box or a face too', () => {
    for (const call of [
      '\\hl{!!!}',
      '\\hl{??}',
      '\\ul{---}',
      '\\st{( )}',
      '\\hl{$x+y$}',
      '\\hl{~}',
      '\\hl{\\mbox{!!}}',
      '\\hl{\\textbf{?!}}',
      '\\hl{[ \\mbox{$x$} ]}',
    ]) {
      const us = unitsOf(SOUL, `We read ${call} here.`)
      const [u] = holding(us, 'We read')
      expect([call, u?.pieces.some((p) => p.t === 'ph' && p.src === call), u && opens(u)]).toEqual([call, true, []])
    }
  })
  it('one letter or one digit of its own text, in a box or a face too: a group', () => {
    for (const call of ['\\hl{a!}', '\\hl{(7)}', '\\hl{\\mbox{b?}}', '\\hl{\\textbf{c}:}', '\\hl{$x$ d}', '\\hl{é}']) {
      const us = unitsOf(SOUL, `We read ${call} here.`)
      const [u] = holding(us, 'We read')
      expect([call, u && opens(u).includes('\\hl{')]).toEqual([call, true])
    }
  })
})

describe('where the call is no package’s or its decoration no group’s: one placeholder, as before', () => {
  it('a paper’s own `\\st` (“such that”), `\\hl`: read as the paper’s macro, the same with soul loaded or not', () => {
    for (const [def, body] of [
      ['\\renewcommand{\\st}{\\ensuremath{\\;\\mathrm{s.t.}\\;}}', 'We read $x$ \\st{} $y > 0$ and \\st{alpha words} here.'],
      ['\\renewcommand{\\st}[1]{\\textsc{#1}}', 'We read \\st{alpha words} here.'],
      ['\\def\\hl#1{\\fbox{#1}}', 'We read \\hl{alpha words} here.'],
    ] as const) {
      const strip = (us: Unit[]) => us.map((u) => u.pieces.map((p) => [p.t, p.s ?? p.src ?? '']))
      expect([def, strip(unitsOf(`${SOUL}\n${def}`, body))]).toEqual([
        def,
        strip(unitsOf(`\\usepackage{xcolor}\n${def.replace('renewcommand', 'newcommand')}`, body)),
      ])
    }
  })
  it('a paper that does not load soul', () => {
    element('We read \\hl{alpha words} here.', '\\hl{alpha words}', 'alpha', 'We read', '\\usepackage{xcolor}')
  })
  it('a call glued to a letter before or after it, or to another call', () => {
    element('We read \\hl{guitar}s here.', '\\hl{guitar}', 'guitar')
    element('We read pre\\hl{fixed} here.', '\\hl{fixed}', 'fixed')
    element('We read \\hl{high}\\hl{lighted} here.', '\\hl{high}', 'high')
    element('We read \\hl{alpha words}\\footnote{A note.} here.', '\\hl{alpha words}', 'alpha')
  })
  it('in a table’s cell', () => {
    const us = unitsOf(SOUL, '\\begin{tabular}{ll}\nHead & \\hl{alpha words} \\\\\n\\end{tabular}')
    expect(holding(us, 'alpha words')).toEqual([])
  })
  it('a paper’s macro round a soul call: its call one placeholder (no new reading of a macro’s body)', () => {
    element(
      'We read \\hlg{alpha words} here.',
      '\\hlg{alpha words}',
      'alpha',
      'We read',
      `${SOUL}\n\\newcommand{\\hlg}[1]{{\\sethlcolor{green}\\hl{#1}}}`,
    )
    element(
      'We read \\redsout{alpha words} here.',
      '\\redsout{alpha words}',
      'alpha',
      'We read',
      `${SOUL}\n\\newcommand{\\redsout}[1]{\\st{#1}}`,
    )
  })
})

describe('a soul call inside another’s argument, in an \\mbox of it too: the outer call one placeholder, as before', () => {
  // soul cannot set it (soul-ori.sty v3.1 in both pinned years, a paper of our own compiled): "Reconstruction failed", a black
  // square where the box stood, the inner call's text never set. A group of the outer call would hold words, or an element,
  // the page does not show. And a call judged at each meeting was judged 2^(d-1) times at depth d: none is judged inside another
  const nest = (d: number): string => (d === 0 ? 'core words' : `\\hl{a \\mbox{${nest(d - 1)}} b}`)
  it('whatever soul command the inner call is, however deep in boxes and faces it stands, glued or starred', () => {
    for (const inner of [
      '\\hl{beta words}',
      '\\ul{beta words}',
      '\\st{beta words}',
      '\\textbf{\\hl{beta words}}',
      '\\mbox{\\ul{beta words}}',
      '\\sethlcolor{cyan}\\hl{beta words}',
      'x\\hl{beta words}',
      '\\hl*{beta words}',
    ]) {
      const call = `\\hl{alpha \\mbox{${inner}} here}`
      element(`We read ${call} and more.`, call, 'alpha')
      element(`We read ${call} and more.`, call, 'beta words')
    }
  })
  it('an inner call that is not soul’s (the paper defines the name): the outer call a group, the inner one the paper’s pair in its box', () => {
    const body = 'We read \\hl{alpha \\mbox{\\ul{beta words}} here} and more.'
    const u = group(body, 'alpha', '\\hl{', `${SOUL}\n\\renewcommand{\\ul}[1]{\\emph{#1}}`)
    expect(opens(u)).toEqual(['\\hl{', '\\mbox{', '\\ul{'])
  })
  it('a count of the judgements at depths 1, 5, 10 and 20: the outermost call’s alone', () => {
    for (const d of [2, 5, 10, 20]) {
      const before = soulReadCount()
      element(`We read ${nest(d)} here.`, nest(d), 'core words')
      expect([d, soulReadCount() - before]).toEqual([d, 1])
    }
    const before = soulReadCount()
    group(`We read ${nest(1)} here.`, 'a ', '\\hl{')
    expect(soulReadCount() - before).toBe(1)
  })
  it('the walk’s steps: the argument walked by its one judgement and by the unit’s walk, whatever the depth', () => {
    const steps = (d: number) => {
      const before = walkStepCount()
      unitsOf(SOUL, `We read ${nest(d)} here.`)
      return walkStepCount() - before
    }
    const none = steps(0),
      one = steps(1) - none
    for (const d of [5, 10, 20]) expect([d, steps(d) - none <= d * one]).toEqual([d, true])
  })
})
