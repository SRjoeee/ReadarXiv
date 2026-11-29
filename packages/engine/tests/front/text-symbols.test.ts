import { describe, expect, it } from 'vitest'
import { openPaper } from '../../src/compile/live.ts'
import { inkSamples } from '../../src/marks/marks.ts'
import { SOURCE_SYMBOLS, TEXT_CHARACTERS } from '../../src/source/latex-front.ts'
import { KERNEL_TEXT_SYMBOLS } from '../../src/source/tables.ts'
import { symbolText, TEXT_SYMBOLS } from '../../src/source/text-symbols.ts'

// today's 53 entries, as the table held them before the kernel's declarations were read (kept as they are)
const TODAY: Readonly<Record<string, string>> = {
  '\\%': '%', '\\&': '&', '\\#': '#', '\\$': '$', '\\_': '_', '\\{': '{', '\\}': '}', '\\textbackslash': '\\', '\\textless': '<',
  '\\textgreater': '>', '\\textbar': '|', '\\textasciitilde': '~', '\\textasciicircum': '^', '\\textunderscore': '_',
  '\\textdollar': '$', '\\textbraceleft': '{', '\\textbraceright': '}', '\\textquotesingle': "'", '\\textquotedbl': '"',
  '\\S': '§', '\\P': '¶', '\\textsection': '§', '\\textparagraph': '¶', '\\dag': '†', '\\ddag': '‡', '\\textdagger': '†',
  '\\textdaggerdbl': '‡', '\\copyright': '©', '\\textcopyright': '©', '\\textregistered': '®', '\\texttrademark': '™',
  '\\pounds': '£', '\\textsterling': '£', '\\textdegree': '°', '\\textbullet': '•', '\\textperiodcentered': '·', '\\ldots': '…',
  '\\dots': '…', '\\textellipsis': '…', '\\textendash': '–', '\\textemdash': '—', '\\o': 'ø', '\\O': 'Ø', '\\ss': 'ß',
  '\\ae': 'æ', '\\AE': 'Æ', '\\oe': 'œ', '\\OE': 'Œ', '\\aa': 'å', '\\AA': 'Å', '\\l': 'ł', '\\L': 'Ł', '\\slash': '/',
}

// LaTeX's text symbols are characters of the unit's text (F9 (d)): the front end's whole table of them (TEXT_SYMBOLS), not the
// eleven it read so before, so that a symbol inside a word or a phrase is no marker that cuts it ("don\textquotesingle t",
// "hole\textendash{}galaxy", "(\S\ref{…})"). An ASCII character of the table is text in every position (the coordinator's
// statement B: "\# layers" goes out whole). Two places stay as they were for a sign beyond ASCII, by TeX's reading of where it
// stands: before the unit's first word, where everything the unit opens with is its edge (a typed bullet that opens a hand-made
// list's item), and a note's mark — the symbols LaTeX's \@fnsymbol sets, †, ‡, § and ¶ — right after a word with no space, or alone in a
// superscript (the coordinator's ruling of 2026-11-11): "Beren Millidge\textdagger" keeps its person and its mark apart. A
// unit's letters are counted on its decoded text: a symbol's UTF-8 bytes are no letter

type Piece = { t: string; s?: string; src?: string }
const enc = (s: string) => new TextEncoder().encode(s)
const dec = (s: string) => new TextDecoder().decode(Uint8Array.from([...s].map((c) => c.charCodeAt(0) & 0xff)))
const unitsOf = (body: string, preamble = '') =>
  openPaper(
    new Map([['main.tex', enc(`\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`)]]),
  ).units.map((u) => ({ kind: u.kind, pieces: u.pieces as Piece[] }))
const said = (u: { pieces: Piece[] }) =>
  dec(
    u.pieces
      .filter((p) => p.t === 'text')
      .map((p) => p.s)
      .join(''),
  )
    .replace(/\s+/g, ' ')
    .trim()
const phs = (u: { pieces: Piece[] }) => u.pieces.filter((p) => p.t === 'ph').map((p) => p.src)
const one = (body: string, preamble = '') => unitsOf(body, preamble)[0]!

describe("the front end's whole table of text symbols is text inside a unit (F9 (d))", () => {
  it("is one list with the table: every entry but `\\_` (the identifier rule's) and the kernel's letters (letters of their word, by Unicode's general category L)", () => {
    const letters = Object.entries(SOURCE_SYMBOLS)
      .filter(([k, c]) => /^\\[A-Za-z]+$/.test(k) && /^\p{L}$/u.test(c))
      .map(([k]) => k.slice(1))
    expect(letters.filter((n) => Object.hasOwn(TODAY, `\\${n}`)).sort()).toEqual(['AA', 'AE', 'L', 'O', 'OE', 'aa', 'ae', 'l', 'o', 'oe', 'ss'])
    expect([...TEXT_CHARACTERS.keys(), ...letters, '_'].map((n) => `\\${n}`).sort()).toEqual(Object.keys(SOURCE_SYMBOLS).sort())
    for (const [n, c] of TEXT_CHARACTERS) expect(SOURCE_SYMBOLS[`\\${n}`], n).toBe(c)
  })
  it('inside the text each is its character, TeX\'s skipped space after a control word with it', () => {
    const u = one('See \\S 3 at 20\\textdegree C on black hole\\textendash{}galaxy pairs\\dots{} as noted.')
    expect(said(u)).toBe('See §3 at 20°C on black hole–galaxy pairs… as noted.')
    expect(phs(u)).toEqual([])
  })
  it('a symbol inside a word is no marker that cuts it', () => {
    const u = one("We don\\textquotesingle t read the paper\\textquotesingle s tables and\\slash or its figures.")
    expect(said(u)).toBe("We don't read the paper's tables and/or its figures.")
  })
  it('a section sign after an opening parenthesis or a word and a space is text: (§ before a reference)', () => {
    const u = one('Results are shown later (\\S\\ref{sec:a}) and in \\S 4 of the report.')
    expect(said(u)).toBe('Results are shown later (§) and in §4 of the report.')
    expect(phs(u)).toEqual(['\\ref{sec:a}'])
  })
})

describe("an ASCII character of the table is text in every position; a sign beyond ASCII before the unit's first word is its edge (the coordinator's statement B)", () => {
  it('a typed bullet opening an item of a hand-made list: the edge', () => {
    const u = one('\\textbullet The driver mapping holds every field.')
    expect(phs(u)).toEqual(['\\textbullet'])
    expect(said(u)).toBe('The driver mapping holds every field.')
  })
  it('a section sign opening a unit: the edge', () => {
    const u = one('\\S 3 shows the bound on every case.')
    expect(phs(u)).toEqual(['\\S'])
    expect(said(u)).toBe('3 shows the bound on every case.')
  })
  it('after a formula that opens the unit, the first word as the start mark reads it, a sign is text', () => {
    const u = one('$x$\\textdegree{} of the rated angle at any time.')
    expect(phs(u)).toEqual(['$x$'])
    expect(said(u)).toBe('° of the rated angle at any time.')
  })
  it("`\\#` at a cell's head and `\\textbar` at a paragraph's head: text, the unit sent whole as today", () => {
    const cells = unitsOf('\\begin{tabular}{ll}\n\\# layers & Model size \\\\\n\\end{tabular}').filter((u) => u.kind === 'cell')
    expect(cells.map((c) => [phs(c), said(c)])).toEqual([
      [[], '# layers'],
      [[], 'Model size'],
    ])
    const u = one('\\textbar{} Variant on all benchmarks and both topologies.')
    expect([phs(u), said(u)]).toEqual([[], '| Variant on all benchmarks and both topologies.'])
  })
  it("a quotation mark at a unit's head is the text's", () => {
    const u = one("\\textquotesingle value\\textquotesingle{} is the key the parser reads.")
    expect([phs(u), said(u)]).toEqual([[], "'value' is the key the parser reads."])
  })
})

describe("a note's mark right after a word, or alone in a superscript, stays an element (the coordinator's ruling)", () => {
  it("an author's name and its dagger: the mark apart from the name", () => {
    const u = unitsOf('\\maketitle Body text here.', '\\title{A Title}\\author{Jane Doe\\textdagger, John Roe\\textdagger}').find(
      (x) => x.kind === 'author',
    )!
    expect(phs(u)).toEqual(['\\textdagger', '\\textdagger'])
    expect(said(u)).toBe('Jane Doe, John Roe')
  })
  it('a run of marks after a word, a group closed between them and the word: each an element', () => {
    const u = one('The \\textbf{result}\\dag\\ddag{} holds for every case.')
    expect(phs(u)).toEqual(['\\dag', '\\ddag{}'])
  })
  it('alone in a superscript: the superscript one element, as it was', () => {
    const u = one('The result\\textsuperscript{\\textdagger} holds for every case.')
    expect(phs(u)).toEqual(['\\textsuperscript{\\textdagger}'])
  })
  it('a mark after a space is text: a note key inside a note', () => {
    const u = one('Funded by the agency. \\textdagger Corresponding author of the work.')
    expect(said(u)).toBe('Funded by the agency. †Corresponding author of the work.')
  })
})

// The kernel's text symbols (F4's E5): every name LaTeX's kernel declares a text symbol wherever it declares it — in the encodings
// fonttext.ltx loads (OML, OMS, OT1, T1, TS1; TU for the Unicode engines) and latex.ltx's defaults — is its one character
// (source/tables.ts, generated from the pinned trees by lab/source/tables.mjs and held to them by the release check's
// `text-symbols`): a letter (Unicode's general category L) a letter of its word, any other a character of the text. Where the
// paper defines the name itself it is the paper's macro: a paper's own `\i` (an index set in colour) stays a placeholder. A name
// some kernel encoding declares otherwise (OT1's `\l`, a bar laid over an l; the default `\textvisiblespace`, a drawn box) is not
// generated: today's entry, where the table holds one, stays as it is.
describe("the kernel's text symbols, read from the encodings, by the definition in force (E5)", () => {
  it('a dotless \\i inside a word is a letter of it, glued or in a group, after an accent too', () => {
    const u = one('We thank P\\i nar and P{\\i}nar Ka\\c{c}\\i nkaya and Alt\\i nel for their reading.')
    expect(said(u)).toBe('We thank Pınar and Pınar Kaçınkaya and Altınel for their reading.')
    expect(phs(u)).toEqual([])
  })
  it("T1's letters (\\DJ, \\dj, \\th, \\NG) are letters of their word", () => {
    const u = one('Players such as \\DJ okovi\\v{c}, \\dj ak, \\th orn and \\NG ole met.', '\\usepackage[T1]{fontenc}')
    expect(said(u)).toBe('Players such as Đokovič, đak, þorn and Ŋole met.')
    expect(phs(u)).toEqual([])
  })
  it("TS1's signs inside a word or a number are characters of the text", () => {
    const u = one('A 5\\textmu m film at 3\\texttimes 3 tiles and \\textpm 2 dB of loss.')
    expect(said(u)).toBe('A 5µm film at 3×3 tiles and ±2 dB of loss.')
    expect(phs(u)).toEqual([])
  })
  it("a paper's own \\i is its macro, not ı (the control)", () => {
    for (const preamble of ['\\renewcommand{\\i}{\\textit{i}}', '\\def\\i{\\textit{i}}', '\\let\\i\\relax', '\\DeclareTextCommand{\\i}{OT1}{\\textit{i}}']) {
      const u = one('The index \\i runs over every row of the table.', preamble)
      expect(phs(u), preamble).toEqual(['\\i'])
      expect(said(u), preamble).not.toContain('ı')
    }
    // (the readers of a placeholder read it by its source alone, the paper's definitions unknown to them: no kernel name is a
    // symbol of theirs, so the paper's own \i is asked of TeX, marked and drawn as the paper's macro, as before)
    expect(symbolText('\\i')).toBeNull()
    const own = openPaper(
      new Map([['main.tex', enc('\\documentclass{article}\n\\renewcommand{\\i}{\\textit{i}}\n\\begin{document}\nThe index \\i runs over every row.\n\\end{document}\n')]]),
    )
    expect(inkSamples(own.units).some((x) => x.startsWith('\\i'))).toBe(true)
  })
  it("\\l and \\L stay today's entries, letters of their word: OT1 declares them a command, so the generator does not hold them", () => {
    expect(KERNEL_TEXT_SYMBOLS).not.toHaveProperty('\\l')
    expect(KERNEL_TEXT_SYMBOLS).not.toHaveProperty('\\L')
    expect([TEXT_SYMBOLS['\\l'], TEXT_SYMBOLS['\\L']]).toEqual(['ł', 'Ł'])
    const u = one('We thank \\L ukasz and Micha\\l{} for their reading.')
    expect(said(u)).toBe('We thank Łukasz and Michał for their reading.')
  })
  it("today's entries are kept as they are, the placeholders' table, and agree with the generated table wherever it holds them", () => {
    for (const [k, c] of Object.entries(KERNEL_TEXT_SYMBOLS)) if (Object.hasOwn(TODAY, k)) expect(c, k).toBe(TODAY[k])
    expect(TEXT_SYMBOLS).toEqual(TODAY)
    for (const [k, c] of Object.entries(TODAY)) expect(SOURCE_SYMBOLS[k], k).toBe(c)
    expect(KERNEL_TEXT_SYMBOLS['\\i']).toBe('ı')
  })
})

describe("a unit's letters are counted on its decoded text", () => {
  it("an ellipsis's UTF-8 bytes are no letter: a cell of one letter and an ellipsis is no unit", () => {
    const cells = unitsOf('\\begin{tabular}{ll}\nOur method & 3k\\dots \\\\\n\\end{tabular}').filter((u) => u.kind === 'cell')
    expect(cells.map(said)).toEqual(['Our method'])
  })
})

describe("the review round: a paper's definition of a kernel name in any file of its own keeps it the paper's macro", () => {
  const units = (files: Record<string, string>) =>
    openPaper(new Map(Object.entries(files).map(([k, v]) => [k, enc(v)] as [string, Uint8Array]))).units.map((u) => ({ kind: u.kind, pieces: u.pieces as Piece[] }))
  it('a definition file the preamble inputs (`\\input{custom.def}`)', () => {
    const us = units({ 'main.tex': '\\documentclass{article}\n\\input{custom.def}\n\\begin{document}\nThe index \\i runs over every row of the table.\n\\end{document}\n', 'custom.def': '\\def\\i{\\textit{i}}\n' })
    expect(us.flatMap(phs)).toContain('\\i')
  })
  it("the job's .bbl, which redefines it in its head", () => {
    const us = units({
      'main.tex': '\\documentclass{article}\n\\begin{document}\nSome text.\n\\bibliography{refs}\n\\end{document}\n',
      'main.bbl': '\\begin{thebibliography}{9}\n\\renewcommand{\\i}{\\textit{i}}\n\\bibitem{a} A. Author, The index \\i of a table, 2020.\n\\end{thebibliography}\n',
    })
    expect(us.filter((u) => u.kind === 'reference').flatMap(phs)).toContain('\\i')
  })
})
