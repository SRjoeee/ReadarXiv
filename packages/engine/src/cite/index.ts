// `@readarxiv/engine/cite`: the engine's third entry (link previews, phase 2), pure and DOM-free. What a reference names, the
// normal form the rule compares in, Semantic Scholar's answers as this project asks for them, and the rule that ties a cited
// paper's record to its reference. Our server's cites attempt (the website's) and the lab's pass-mark run call it; the reader
// never does (it reads the file the rule's ties are written to, format's `@readarxiv/format/cites`).
export { displaySurnameOf, fold, standsIn, surnameOf } from './fold.ts'
export { arxivIdOf, doiOf, idsIn } from './ids.ts'
export {
  CITE_RULE,
  CITE_RULE_DIGEST,
  type CiteCounts,
  type CiteRecord,
  citesOf,
  type Fate,
  isReference,
  namedNotIn,
  type Reference,
  referencesOf,
  type Tie,
  tiesOf,
} from './rule.ts'
export {
  recordIdsOf,
  S2_API,
  S2_BATCH_MAX,
  S2_FIELDS,
  S2_REFERENCES_LIMIT,
  S2Batch,
  S2Record,
  S2References,
  s2IdOf,
} from './s2.ts'
