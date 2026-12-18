// The rule set's shapes (its fields: docs/PDF-READER.md §18.5). The data files beside this one are the source, edited here.
// What they mirror: a language's labels are babel's [captions] (babel 26.12 in TeX Live's locale files: the \figurename,
// \tablename, \abstractname, \refname and the rest \babelprovide prints; zh-TW's babel's zh-Hant's), each the word as a reader
// writes it. Two locale files set a space inside a word to widen a heading, and the word is held without it: zh-Hant's, every
// word of two characters or more (babel's file notes them as spaces to be made unbreakable, and the CJK package's zh-Hant.cpx
// writes the same words with ties, two in a word of two characters: `\u76ee~~\u9304`; Chinese writes no space between its
// characters), and ko's `abstract` and
// `contents` (one word each: polyglossia's gloss-korean.ldf and CJK's ko-Hang2.cpx write them whole, and keep the space of
// the names of two words, which stays here too). Where babel's is empty the word is polyglossia's (gloss-chinese.ldf: zh's
// preface and glossary, zh-TW's proof, preface and glossary), so every target names all thirteen
// (tests/unit/label-words.test.ts). Its `latinPatterns` and `cyrillicPatterns` name hyph-utf8's patterns (Russian's rules,
// Khmelev's, where `ru`), and each language's left and right hyphenation minimums are babel's; the heads and references are
// TeX Live's (heads.ts, refs.ts). The other fields are the rule set's own values.

/** the fit's knobs a script orders (ScriptRules.order) */
export type FitKnob = 'track' | 'borrow' | 'lead' | 'shrink'
/** a script's fields: the fit's, the breaking's, the cells', the faces' */
export type ScriptRules = {
  order: readonly FitKnob[]
  leadBase: number
  leadFloor: number
  /** a script whose class states its line pitch in ems of a block's own size (jlreq's 1.7 for Japanese): the leading the fit starts
   *  from is that pitch over the block's original pitch, never closer than the original's (U.params leadOf, docs/PDF-READER.md
   *  §18.89); none, the script's spread of a solid-set original, `leadBase` */
  leadEm: number | null
  trackMin: number
  compressMax: 0 | 1 | 2
  /** kept in the set, its schema unchanged (docs/PDF-READER.md §18.48); read by no part of the typesetter: a mark's blank half
   *  is the measure of the face that draws it (breaker/script.ts markOf), whatever the target */
  centredPunct: boolean
  borrow: 0 | 1
  floor: number
  step: number
  further: readonly ('widen' | 'shrink')[]
  floorMin: number
  cjkJust: number
  spaceMin: number
  spaceMax: number
  autospace: number
  adaptiveFill: { band: number; track: number; size: number } | null
  fillLead: number | null
  fillLeadRel: number | null
  /** whether a line breaks only at the script's spaces (the alphabets), never between two of its CJK characters */
  keepAll: boolean
  /** whether the script writes a space between its words (Korean and the alphabets; Chinese and Japanese write none): its own
   *  spaces separate its words, so a script that breaks between its characters and writes them (Korean, `keepAll` false) adds
   *  nothing after a title set in the line (docs/PDF-READER.md §18.85), and holds a formula set against a character with no space
   *  between to it, as xetexko sets no glue between a Hangul syllable and the math after it (§18.91); read by B.tokens only */
  spaced: boolean
  cjkQuotes: boolean
  noStart: string
  noEnd: string
  hyphen: 0 | 1
  latinPatterns: string
  cyrillicPatterns: string
  cellClear: number
  cellCapMin: number
  cjkFaces: { group: string } | null
}
/** a language's own fields: its labels (a float's and babel's names) and any script field it sets */
export type LanguageRules = Partial<ScriptRules> & {
  labels?: Readonly<Record<string, string>>
  hyphenation?: unknown
}
