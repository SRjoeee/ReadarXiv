// The rule that ties a cited paper's record (Semantic Scholar's) to a reference of the paper (link previews' D §6.3, as research
// [RA] "With the surname rule" measured it, on the product's own reference text): pure, no clock, no network; the same input
// gives the same output. Its failure side is that a doubt ties nothing: the card then shows the reference's own text.
//
//   - A reference is a bibliography entry's unit (kind `reference` with `entry`) or a biblatex entry's (`inkreferences`): what
//     the head states a reference target for (locate/targets.ts). Its text is its own text over every member that places it
//     (format's referenceText: what its card shows); its ids are those its text, its elements' and groups' TeX and its links'
//     addresses name (ids.ts).
//   - A record is one entry of a provider's answers (Semantic Scholar's; arXiv's, read in the same shape: its paperId
//     `ARXIV:<id>`, the id its one external id), each call of the rule one provider's, which every field it ties names
//     (`from`). One whose paperId, arXiv id or DOI the withheld set names is
//     dropped first; a paperId met again is the record met before. A record with no paperId (Semantic Scholar's own reading of
//     a reference it matched to no paper) is never tied, and takes part in every guard below as any record does.
//   - (1) Id pairs, one to one: a record whose ids are named by exactly one reference, that reference's ids carried by exactly
//     that record. A pair is tied where a surname of the record stands in the reference's text; one that fails goes on to (2).
//     The reference's own printed words outrank its printed id: where the words (the title stage below run over every record
//     and every reference, no id read) tie the reference to another record, or the id's record to another reference, and the
//     id's record's title does not stand in the reference, its two pieces of evidence disagree. Nothing the rule holds tells a
//     misprinted id (another work, often of the same authors) from another version's record of the same work or from a name
//     the words took for a title, so the reference ties nothing (its card is its own text) and the id's record goes on to (2).
//   - (2) Titles, over the records and references (1) left: a record whose title stands in exactly one reference, that
//     reference claimed by no other record's title (both guards decided on the titles alone), then the surname test.
//   - A tie gives the record's title, white space collapsed, its first three authors' surnames as written and its count, its
//     year, its ids, its abstract where it has one of at most 12,000 characters (one longer is left out, never cut).
//
// Candidates for a title are found through an index of the references' words (the title's rarest word's references): the
// comparisons are not records times references.
import type { Part, Piece, Placed, Unit } from '@readarxiv/format'
import { Cite, type CiteSource, referenceText } from '@readarxiv/format/cites'
import { displaySurnameOf, fold, standsIn, surnameOf } from './fold.ts'
import { idsIn } from './ids.ts'
import { recordIdsOf, type S2Record, s2IdOf } from './s2.ts'

/** the rule's version: moved whenever what it ties moves, with its golden (tests/cite/golden.test.ts) */
export const CITE_RULE = 2
/** the SHA-256 of the canonical JSON of what the rule ties over its golden input (tests/cite/golden/cite-rule.json) */
export const CITE_RULE_DIGEST = '926390dfa9c622717b68c6392460e9c74bca2b640d985ed171857f0ddd80ad93'

/** a reference of the paper: its unit's id, its own text (what its card shows), the arXiv ids and DOIs it names */
export interface Reference {
  unit: string
  text: string
  arxiv: readonly string[]
  doi: readonly string[]
}

/** whether a unit is a reference: the head's reference target's rule (locate/targets.ts) */
export const isReference = (u: Unit): boolean =>
  (u.kind === 'reference' && u.entry === true) || u.kind === 'inkreferences'

/** the references of a layer: every reference unit that a part read places, its text over its members on its pages (`pages`:
 *  each unit's pages), its ids; in the units' order */
export function referencesOf(
  units: readonly Unit[],
  parts: ReadonlyMap<number, Part>,
  pages: ReadonlyMap<string, readonly number[]>,
): Reference[] {
  const out: Reference[] = []
  for (const u of units) {
    if (!isReference(u)) continue
    const placed: { m: Placed; part: Part }[] = []
    for (const page of [...new Set(pages.get(u.id) ?? [])].sort((a, b) => a - b)) {
      const part = parts.get(page)
      if (!part) continue
      for (const flow of part.flows) for (const m of flow) if (m.text === u.id) placed.push({ m, part })
    }
    const r = referenceText(
      u,
      placed.map((x) => x.m),
    )
    if (!r || r.text === '') continue
    const sources = [r.text]
    const walk = (pieces: readonly Piece[]) => {
      for (const p of pieces) {
        if (p.t === 'el') sources.push(p.src)
        else if (p.t === 'span') {
          if (p.open !== undefined) sources.push(p.open)
          walk(p.content)
        }
      }
    }
    walk(u.content)
    for (const { m, part } of placed)
      for (const l of part.links ?? []) if (l.owner?.[0] === m.ord && 'url' in l.to) sources.push(l.to.url)
    out.push({ unit: u.id, text: r.text, ...idsIn(sources) })
  }
  return out
}

const keysOfIds = (x: { arxiv: string | null; doi: string | null }): string[] => {
  const k: string[] = []
  if (x.arxiv !== null) k.push(s2IdOf({ arxiv: x.arxiv }))
  if (x.doi !== null) k.push(s2IdOf({ doi: x.doi }))
  return k
}
const keysOfRef = (f: Reference): string[] => [
  ...f.arxiv.map((arxiv) => s2IdOf({ arxiv })),
  ...f.doi.map((doi) => s2IdOf({ doi })),
]

/** the ids the references name that no record carries, as the batch takes them (`s2IdOf`), each once, sorted: what the batch
 *  asks (at most S2_BATCH_MAX a request, the caller cuts) */
export function namedNotIn(refs: readonly Reference[], records: readonly S2Record[]): string[] {
  const carried = new Set(records.flatMap((r) => keysOfIds(recordIdsOf(r))))
  const out = new Set<string>()
  for (const f of refs) for (const k of keysOfRef(f)) if (!carried.has(k)) out.add(k)
  return [...out].sort()
}

/** what the rule did, in all: the references and records given, the records with no paperId and those withheld, the ties by id
 *  and by title, the pairs a surname test refused (id pairs and title pairs), the id pairs the reference's own words
 *  contradict (each a reference that ties nothing), the records whose title stands in two references or more, the references
 *  two records' titles or more claim, the ties with an abstract and with neither id, the title comparisons made (the words'
 *  and the second stage's) */
export interface CiteCounts {
  references: number
  records: number
  stubs: number
  withheld: number
  byId: number
  byTitle: number
  surnameFailed: number
  contradicted: number
  titleShared: number
  claimedTwice: number
  withAbstract: number
  noId: number
  comparisons: number
}
/** what became of a record: tied by `id` or `title`; `withheld`; `same` (its paperId met before); `stub` (no paperId: never
 *  tied, where it alone claimed a reference); `unshown` (a tie its card could not show: no title of 1 to 1,000 characters or no
 *  author's surname); `unclaimed` (its title stands in no reference left); `shared` (in two or more); `claimed-twice` (its one
 *  reference claimed by another record's title too); `surname` (no surname of it stands in its one reference) */
export type Fate =
  | 'id'
  | 'title'
  | 'withheld'
  | 'same'
  | 'stub'
  | 'unshown'
  | 'unclaimed'
  | 'shared'
  | 'claimed-twice'
  | 'surname'
/** a tie: the reference's index, the record's index, how */
export interface Tie {
  ref: number
  record: number
  by: 'id' | 'title'
}

/** whether a value is one format's Cite holds in that field (the file's one statement of its bounds: an abstract past it is
 *  left out, never cut; a title or a count past it is a tie the card cannot show) */
const fits = (k: 'title' | 'count' | 'year' | 'arxiv' | 'doi' | 'abstract', v: unknown): boolean =>
  Cite.shape[k].safeParse(v).success
const titleOf = (r: S2Record): string => (r.title ?? '').replace(/\s+/g, ' ').trim()
const abstractOf = (r: S2Record): string | null =>
  r.abstract && r.abstract.trim() !== '' && fits('abstract', r.abstract) ? r.abstract : null
const shownAuthorsOf = (r: S2Record): string[] =>
  (r.authors ?? [])
    .map((a) => (a.name ? displaySurnameOf(a.name) : null))
    .filter((s): s is string => s !== null && Cite.shape.authors.element.safeParse(s).success)
    .slice(0, 3)
const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => {
  const l = m.get(k)
  if (l) l.push(v)
  else m.set(k, [v])
}
const once = (xs: number[]): number[] => [...new Set(xs)]

/** the rule's ties, each record's fate, and the counts (citesOf over it gives the file's cites) */
export function tiesOf(
  refs: readonly Reference[],
  records: readonly S2Record[],
  o: { withheld?: ReadonlySet<string> } = {},
): { ties: Tie[]; fates: Fate[]; counts: CiteCounts } {
  const withheld = o.withheld ?? new Set<string>()
  const counts: CiteCounts = {
    references: refs.length,
    records: records.length,
    stubs: 0,
    withheld: 0,
    byId: 0,
    byTitle: 0,
    surnameFailed: 0,
    contradicted: 0,
    titleShared: 0,
    claimedTwice: 0,
    withAbstract: 0,
    noId: 0,
    comparisons: 0,
  }
  const fates: Fate[] = new Array<Fate>(records.length)
  const ids = records.map(recordIdsOf)
  const keys = ids.map(keysOfIds)
  const live: number[] = []
  const seen = new Set<string>()
  records.forEach((r, i) => {
    if ((r.paperId !== null && withheld.has(r.paperId)) || keys[i]!.some((k) => withheld.has(k))) {
      fates[i] = 'withheld'
      counts.withheld++
    } else if (r.paperId !== null && seen.has(r.paperId)) fates[i] = 'same'
    else {
      if (r.paperId === null) counts.stubs++
      else seen.add(r.paperId)
      live.push(i)
    }
  })
  const texts = refs.map((f) => fold(f.text))
  const surnames = new Map<number, string[]>()
  const passes = (i: number, f: number): boolean => {
    let s = surnames.get(i)
    if (!s) {
      s = [...new Set((records[i]!.authors ?? []).map((a) => (a.name ? surnameOf(a.name) : null)))].filter(
        (x): x is string => x !== null,
      )
      surnames.set(i, s)
    }
    return s.some((x) => standsIn(x, texts[f]!))
  }
  const shown = (i: number): boolean => {
    const r = records[i]!
    return fits('title', titleOf(r)) && fits('count', (r.authors ?? []).length) && shownAuthorsOf(r).length > 0
  }
  const ties: Tie[] = []
  const tiedRef = new Set<number>()
  const tiedRec = new Set<number>()
  const tie = (f: number, i: number, by: Tie['by']) => {
    ties.push({ ref: f, record: i, by })
    tiedRef.add(f)
    tiedRec.add(i)
    fates[i] = by
  }

  const titleText = (i: number): string => fold(records[i]!.title ?? '')
  /** the title stage over the references `open` admits and the records `recs`: a record whose title stands in exactly one of
   *  those references that no other of those records' titles claims, with a paperId, a card to show and a surname standing in
   *  it; each other record's fate; the comparisons made. It ties nothing itself: it is read twice (the words, then (2)) */
  const titles = (open: (f: number) => boolean, recs: readonly number[]) => {
    // (the candidates of a title: its rarest word's references)
    const index = new Map<string, number[]>()
    texts.forEach((t, f) => {
      if (!open(f)) return
      for (const w of new Set(t.split(' '))) if (w !== '') push(index, w, f)
    })
    let comparisons = 0
    const claims = new Map<number, number[]>()
    const claimants = new Map<number, number[]>()
    for (const i of recs) {
      const t = titleText(i)
      const found: number[] = []
      if (t !== '') {
        let best: number[] = []
        let first = true
        for (const w of new Set(t.split(' '))) {
          const c = index.get(w) ?? []
          if (first || c.length < best.length) best = c
          first = false
          if (c.length === 0) break
        }
        for (const f of best) {
          comparisons++
          if (standsIn(t, texts[f]!)) found.push(f)
        }
      }
      claims.set(i, found)
      // (a claim is a title standing in one reference alone: a title standing in several claims none of them, research [RA]'s
      // measured guard, align.py rule2)
      if (found.length === 1) push(claimants, found[0]!, i)
    }
    let claimedTwice = 0
    for (const rs of claimants.values()) if (rs.length > 1) claimedTwice++
    const pairs: { ref: number; record: number }[] = []
    const fate = new Map<number, Fate>()
    for (const [i, found] of claims) {
      if (found.length === 0) fate.set(i, 'unclaimed')
      else if (found.length > 1) fate.set(i, 'shared')
      else {
        const f = found[0]!
        if (claimants.get(f)!.length > 1) fate.set(i, 'claimed-twice')
        else if (records[i]!.paperId === null) fate.set(i, 'stub')
        else if (!shown(i)) fate.set(i, 'unshown')
        else if (passes(i, f)) pairs.push({ ref: f, record: i })
        else fate.set(i, 'surname')
      }
    }
    return { pairs, fate, claimedTwice, comparisons }
  }

  // the reference's own printed words: what the title stage ties over every record and every reference, no id read
  const words = titles(() => true, live)
  const recordOfWords = new Map(words.pairs.map((p) => [p.ref, p.record]))
  const refOfWords = new Map(words.pairs.map((p) => [p.record, p.ref]))
  const contradicted = new Set<number>()

  // (1) the id pairs, one to one
  const refKeys = refs.map(keysOfRef)
  const naming = new Map<string, number[]>()
  refKeys.forEach((ks, f) => {
    for (const k of new Set(ks)) push(naming, k, f)
  })
  const carrying = new Map<string, number[]>()
  for (const i of live) for (const k of keys[i]!) push(carrying, k, i)
  for (const i of live) {
    const fs = once(keys[i]!.flatMap((k) => naming.get(k) ?? []))
    if (fs.length !== 1) continue
    const f = fs[0]!
    if (once(refKeys[f]!.flatMap((k) => carrying.get(k) ?? [])).length !== 1) continue
    if (records[i]!.paperId === null || !shown(i)) continue
    if (!passes(i, f)) {
      counts.surnameFailed++
      continue
    }
    // (the words tie the reference to another record, or this record to another reference, and its title is not the
    // reference's own: the reference ties nothing, the record goes on to (2))
    const j = recordOfWords.get(f)
    const g = refOfWords.get(i)
    if (((j !== undefined && j !== i) || (g !== undefined && g !== f)) && !standsIn(titleText(i), texts[f]!)) {
      counts.contradicted++
      contradicted.add(f)
    } else tie(f, i, 'id')
  }

  // (2) the titles, over the records and references (1) left
  const left = titles(
    (f) => !tiedRef.has(f) && !contradicted.has(f),
    live.filter((i) => !tiedRec.has(i)),
  )
  counts.comparisons = words.comparisons + left.comparisons
  counts.claimedTwice = left.claimedTwice
  for (const [i, fate] of left.fate) {
    fates[i] = fate
    if (fate === 'shared') counts.titleShared++
    else if (fate === 'surname') counts.surnameFailed++
  }
  for (const p of left.pairs) tie(p.ref, p.record, 'title')
  for (const t of ties) {
    if (t.by === 'id') counts.byId++
    else counts.byTitle++
    if (abstractOf(records[t.record]!) !== null) counts.withAbstract++
    if (ids[t.record]!.arxiv === null && ids[t.record]!.doi === null) counts.noId++
  }
  return { ties, fates, counts }
}

/** a tie as its card shows it (format's Cite), each field its record's provider's */
function citeOf(unit: string, r: S2Record, by: Tie['by'], from: CiteSource): Cite {
  const { arxiv, doi } = recordIdsOf(r)
  const abstract = abstractOf(r)
  return {
    unit,
    title: titleOf(r),
    authors: shownAuthorsOf(r),
    count: (r.authors ?? []).length,
    year: r.year !== undefined && fits('year', r.year) ? r.year : null,
    arxiv: fits('arxiv', arxiv) ? arxiv : null,
    doi: fits('doi', doi) ? doi : null,
    abstract,
    from: [from, from, from, abstract !== null ? from : null],
    by,
  }
}

/** the rule (D §6.3, [RA] "With the surname rule") over one provider's records (`from`, Semantic Scholar's where none is
 *  named): pure; the same input gives the same output, sorted by unit */
export function citesOf(
  refs: readonly Reference[],
  records: readonly S2Record[],
  o: { withheld?: ReadonlySet<string>; from?: CiteSource } = {},
): { cites: Cite[]; counts: CiteCounts } {
  const { ties, counts } = tiesOf(refs, records, o)
  const from = o.from ?? 's2'
  const cites = ties
    .map((t) => citeOf(refs[t.ref]!.unit, records[t.record]!, t.by, from))
    .sort((a, b) => (a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0))
  return { cites, counts }
}
