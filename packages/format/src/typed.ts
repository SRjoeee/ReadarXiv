// What TeX's text font makes of the marks typed in its source: one statement, read wherever a reader draws a text a TeX source
// typed (the typesetter's rows, reader B.tokens; a citation's card, cites.ts referenceText). Imports nothing.
//
// The table is the Computer Modern roman's, the same in its two encodings: OT1 (cmr10.tfm's LIGTABLE) and T1 (ecrm1000.tfm's),
// read with tftopl. Their ligatures: `` to the opening double quote, '' to the closing one, -- to the en dash and the en dash
// followed by - to the em dash (so ---), !` to ¡ and ?` to ¿; their glyphs: ` is the opening single quote and ' the closing one
// (the apostrophe). Left as typed, what the two do not set alike or the fonts do not decide: T1's ,, << >> (OT1 sets ¡ and ¿
// for < and >), the straight " (OT1's closing double quote, T1's straight one), and the typewriter face (OT1's cmtt10 ligates
// !` ?` alone, T1's ectt1000 every ligature above but the em dash): a group in the typewriter face is never read (TYPEWRITER).

/** a typed sequence and what the roman font sets for it; `lig` a ligature of its table, else one character's own glyph */
const TABLE: readonly (readonly [typed: string, set: string, lig: boolean])[] = [
  ['---', '—', true],
  ['--', '–', true],
  ['``', '“', true],
  ["''", '”', true],
  ['!`', '¡', true],
  ['?`', '¿', true],
  ['`', '‘', false],
  ["'", '’', false],
]
const esc = (s: string) => s.replace(/[-?!`']/g, (c) => `\\${c}`)
/** each table's sequences, the longest first at each place */
const ALL = new RegExp(TABLE.map(([t]) => esc(t)).join('|'), 'g'),
  LIGS = new RegExp(
    TABLE.filter(([, , lig]) => lig)
      .map(([t]) => esc(t))
      .join('|'),
    'g',
  )
const SET = new Map(TABLE.map(([t, s]) => [t, s]))

/**
 * A text typed in TeX's source as its roman font sets it, in one pass left to right, the longest sequence at each place (as
 * TeX's ligatures chain: `----` is an em dash and a hyphen). `source`: the text is TeX's own source (the table whole); else a
 * reply that may echo TeX's source (a translator's), whose single ` and ' are not read: an apostrophe, a prime or a backtick
 * there is the reply's own. Never for a text in the typewriter face, nor for what no TeX source typed (an address, a formula, a
 * verbatim: elements, never a text piece)
 */
export function texTyped(s: string, source: boolean): string {
  return s.replace(source ? ALL : LIGS, (t) => SET.get(t) as string)
}

/** each sequence texTyped reads in a text, in the same pass: where it stands, how many characters it is and what the font sets
 *  for it. What a reader that maps a drawn text back to the typed one reads (the typesetter's word table), so that the two
 *  never differ */
export function texTypedMarks(s: string, source: boolean): { at: number; n: number; set: string }[] {
  return [...s.matchAll(source ? ALL : LIGS)].map((m) => ({
    at: m.index,
    n: m[0].length,
    set: SET.get(m[0]) as string,
  }))
}

/** a group's command (its open as the source types it, `\cmd{`, or a declaration, `\cmd`) that sets the typewriter face:
 *  article.cls's \tt, latex.ltx's \texttt and \ttfamily, url.sty's \url and \path, listings.sty's \lstinline, and \code, a
 *  paper's own (its cases the rule ledger's). The typesetter's style commands read it (B.tokens), as a citation's card does */
export const TYPEWRITER = /^\\(?:tt|texttt|ttfamily|url|path|code|lstinline)\b/
