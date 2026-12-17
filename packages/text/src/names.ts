// The names babel gives a document's generated headings (its [captions]: \abstractname, \refname, …), by key, and each
// one's English value. One list: the engine's layout marks wrap them (its marks/names.ts tells it on, and the release check
// holds it to babel's own files), the typesetter names them in each target's words (its rule sets' `labels`, by these keys),
// and the reader's glance knows a heading that is one of them by its English value (glance/read.ts). Imports nothing.

/** the keys, babel's own (its ini files' [captions]): each a key of its English locale's [captions]
 *  (tex/generic/babel/locale/en/babel-en.ini) in every pinned compile image's TeX Live, as the release check's babel-names
 *  holds them (lab/marks/babel-names.mjs). `chapter` and `part` are not among them: their CJK names are templates around
 *  the number TeX sets after the name */
export const NAME_KEYS = Object.freeze([
  'abstract',
  'ref',
  'bib',
  'contents',
  'listfigure',
  'listtable',
  'appendix',
  'index',
  'proof',
  'preface',
  'glossary',
  'figure',
  'table',
] as const)
/** a babel name's key */
export type NameKey = (typeof NAME_KEYS)[number]
/** each name's English value, babel's en [captions] (the layout rules' pinned locale files; babel-en.ini's, held by the
 *  release check's babel-names): what a style that writes a name literally writes (marks.ts literalNames) */
export const NAME_ENGLISH: Readonly<Record<NameKey, string>> = Object.freeze({
  abstract: 'Abstract',
  ref: 'References',
  bib: 'Bibliography',
  contents: 'Contents',
  listfigure: 'List of Figures',
  listtable: 'List of Tables',
  appendix: 'Appendix',
  index: 'Index',
  proof: 'Proof',
  preface: 'Preface',
  glossary: 'Glossary',
  figure: 'Figure',
  table: 'Table',
})
