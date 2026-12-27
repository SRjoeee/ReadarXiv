// The names babel gives a document's generated headings (its [captions]: \abstractname, \refname, …), each key's English
// value: the reader's copy of the engine's list (its marks/names.ts NAME_ENGLISH). The engine's file is one of the layout
// marks', and its bytes are in the digests stored marks and a prepare's build are keyed by, so it stays its own and names no
// module; the reader's glance, which knows a heading that is one of these names by its English value (glance/read.ts), reads
// the engine nowhere, so it reads this. A test holds the copy to the engine's list, key by key in order
// (packages/engine/tests/marks/names-list.test.ts), and the release check holds the engine's to babel's own files
// (lab/marks/babel-names.mjs). Imports nothing.

/** each name's English value by its key, babel's en [captions], in the engine's order */
export const NAME_ENGLISH = Object.freeze({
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
/** a babel name's key */
export type NameKey = keyof typeof NAME_ENGLISH
