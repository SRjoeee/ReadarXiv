// LaTeX's text symbols: one table for every reader of a placeholder that is one. The ownership takes a symbol's glyphs
// that set its character as its unit's text (own/own.ts; marks/marks.ts followsOf reads it as that character); the layer
// draws one from its source as text, whose glyph its line's erasing covers (PDF-READER §18.17; texToText2, textSymbol:
// the layer's reading, copied in instrument/instrument.ts). Two copies of it drift apart: a layer that knew none of
// \textbackslash, \textasciicircum and \textbar would read them as a paper's own macros and leave their
// units the original's (2610.19159: 256 units, with \textquotesingle and \textquotedbl). Imports only the kernel's table
// generated from the trees (tables.ts).
import { KERNEL_TEXT_SYMBOLS } from './tables.ts'

/**
 * The names whose character a definition other than a declared text symbol sets, as the table held them before the kernel's
 * declarations were read from the trees, each as LaTeX's kernel and textcomp define it in every encoding (\textquotesingle
 * the straight quote ', \textquotedbl the straight double quote "); the kernel's control symbols (\%, \&, robust commands such
 * as \S, \dag, \dots, \pounds) and letters of Latin scripts (\o, \ss, \ae, \l: latex.ltx and the encodings' own) and
 * \slash (`/` and the permission to break after it), which a paper writes inside a word (`F\o lner`, `and\slash or`), where no
 * mark goes. Each is one character; most are one glyph in every encoding, but OT1 sets \l, \L, \aa and \AA of two (a bar or
 * a ring over a letter), which a page's text then gives as two characters, not the one: there none is found, and its ink
 * stays the placeholder's (own/own.ts). Where the kernel's table holds one of these too, the two agree (its test)
 */
const TODAY_SYMBOLS: Readonly<Record<string, string>> = Object.freeze({
  '\\%': '%',
  '\\&': '&',
  '\\#': '#',
  '\\$': '$',
  '\\_': '_',
  '\\{': '{',
  '\\}': '}',
  '\\textbackslash': '\\',
  '\\textless': '<',
  '\\textgreater': '>',
  '\\textbar': '|',
  '\\textasciitilde': '~',
  '\\textasciicircum': '^',
  '\\textunderscore': '_',
  '\\textdollar': '$',
  '\\textbraceleft': '{',
  '\\textbraceright': '}',
  '\\textquotesingle': "'",
  '\\textquotedbl': '"',
  '\\S': '§',
  '\\P': '¶',
  '\\textsection': '§',
  '\\textparagraph': '¶',
  '\\dag': '†',
  '\\ddag': '‡',
  '\\textdagger': '†',
  '\\textdaggerdbl': '‡',
  '\\copyright': '©',
  '\\textcopyright': '©',
  '\\textregistered': '®',
  '\\texttrademark': '™',
  '\\pounds': '£',
  '\\textsterling': '£',
  '\\textdegree': '°',
  '\\textbullet': '•',
  '\\textperiodcentered': '·',
  '\\ldots': '…',
  '\\dots': '…',
  '\\textellipsis': '…',
  '\\textendash': '–',
  '\\textemdash': '—',
  '\\o': 'ø',
  '\\O': 'Ø',
  '\\ss': 'ß',
  '\\ae': 'æ',
  '\\AE': 'Æ',
  '\\oe': 'œ',
  '\\OE': 'Œ',
  '\\aa': 'å',
  '\\AA': 'Å',
  '\\l': 'ł',
  '\\L': 'Ł',
  '\\slash': '/',
})
/**
 * The text symbols as LaTeX defines them, each the one character it sets: the kernel's (KERNEL_TEXT_SYMBOLS, tables.ts: every
 * name LaTeX's kernel declares a text symbol wherever it declares it, its character tuenc.def's, generated from the pinned
 * trees and held to them by the release check's `text-symbols`: the dotless \i and \j, T1's \DJ and \th, TS1's \textmu and
 * \texttimes, the quotation marks and guillemets), and the names whose definition is another command's, each read so
 * (TODAY_SYMBOLS, whose character stands where both hold a name: they agree, its test). The paper's own definition of a name comes first wherever the source reader reads one (latex-front.ts
 * ownLetters): there the name is the paper's macro, a coloured italic index `\i` no ı
 */
export const TEXT_SYMBOLS: Readonly<Record<string, string>> = Object.freeze({
  ...KERNEL_TEXT_SYMBOLS,
  ...TODAY_SYMBOLS,
})

/** a symbol's text: its source one of TEXT_SYMBOLS, alone or followed by an empty group (`\%{}`, `\dots{}`), else null */
export function symbolText(src: string | null | undefined): string | null {
  const m = /^(\\(?:[A-Za-z]+|[%&#$_{}]))(?:\{\})?$/.exec(src ?? '')
  return m && Object.hasOwn(TEXT_SYMBOLS, m[1]!) ? TEXT_SYMBOLS[m[1]!]! : null
}
