// The rule that ties a cited paper's record (Semantic Scholar's) to a reference of the paper (link previews' D §6.3, as research
// [RA] "With the surname rule" measured it, on the product's own reference text): pure, no clock, no network; the same input
// gives the same output. Its failure side is that a doubt ties nothing: the card then shows the reference's own text.
//
//   - A reference is a bibliography entry's unit (kind `reference` with `entry`) or a biblatex entry's (`inkreferences`): what
//     the head states a reference target for (locate/targets.ts). Its text is its own text over every member that places it
//     (format's referenceText: what its card shows); its ids are those its text, its elements' and groups' TeX and its links'
//     addresses name (ids.ts: an address read as it means its characters, its escapes decoded once). CHANGED (round fb3): its
//     text as the source types it, no mark TeX's font sets (referenceText's `typed` false): an id is the source's characters.
//   - A record is one entry of a provider's answers, its provider its own `from`: Semantic Scholar's (a record naming none is
//     its), arXiv's read in the same shape (its paperId `ARXIV:<id>`, the id its one external id). One call of the rule reads
//     every provider's records together, so that two providers are never two chances (a reference refused on one provider's
//     records is not tied by the other's). One whose paperId, arXiv id or DOI the withheld set names is dropped first, and
//     with it every other provider's record of its work; a paperId met again within its provider's records is the record met
//     before. A record with no paperId (Semantic Scholar's own reading of a reference it matched to no paper) is never tied,
//     and takes part in every guard below as any record does.
//   - The candidates: each of Semantic Scholar's records one; each of arXiv's joined to the one candidate that is the same
//     work, where no other of arXiv's records is the same work as it, else a candidate of its own. The same work: the same
//     arXiv id or DOI; else, where they hold no two ids of one kind (two arXiv ids, two DOIs: two works), the same title in
//     the fold and a surname in common. Two records of one provider are never one candidate. A candidate carries its records'
//     ids, titles and surnames, and every guard below reads candidates: two records of different works claiming one
//     reference are two claimants, and tie nothing.
//   - (1) Id pairs, one to one: a candidate whose ids are named by exactly one reference, that reference's ids carried by
//     exactly that candidate. A pair is tied where a surname of the candidate stands in the reference's text; one that fails
//     goes on to (2). The reference's own printed words outrank its printed id: where the words (the title stage below run
//     over every candidate and every reference, no id read) tie the reference to another candidate, or the id's candidate to
//     another reference, and no title of the id's candidate stands in the reference, its two pieces of evidence disagree.
//     Nothing the rule holds tells a misprinted id (another work, often of the same authors) from another version's record of
//     the same work or from a name the words took for a title, so the reference ties nothing (its card is its own text) and
//     the id's candidate goes on to (2).
//   - (2) Titles, over the candidates and references (1) left: a candidate one of whose titles stands in exactly one
//     reference, that reference claimed by no other candidate's titles (both guards decided on the titles alone), then the
//     surname test.
//   - A tie gives its candidate's first record, in the providers' stated order, with a paperId and a card to show: its title,
//     white space collapsed, its first three authors' surnames as written and its count, its year, its ids; and the abstract
//     of at most 12,000 characters (one longer is left out, never cut) of that record, else of another provider's record of
//     the candidate under the same title in the fold (another version's abstract is not lent to a title it does not bear).
//
// The references a title can stand in are found through an index of the references' words (the title's rarest word's
// references), and another provider's record of the same work through an index of the candidates' ids and titles: the
// comparisons are not records times references.
import type { Part, Piece, Placed, Unit } from '@readarxiv/format'
import { Cite, type CiteSource, referenceText } from '@readarxiv/format/cites'
import { displaySurnameOf, fold, standsIn, surnameOf } from './fold.ts'
import { idsIn } from './ids.ts'
import { recordIdsOf, type S2Record, s2IdOf } from './s2.ts'

/** the rule's version: moved whenever what it ties moves, with its golden (tests/cite/golden.test.ts) */
export const CITE_RULE = 5
/** the SHA-256 of the canonical JSON of what the rule ties over its golden input (tests/cite/golden/cite-rule.json) */
export const CITE_RULE_DIGEST = '4e362098e49d4113389803a8d66a6fe2253fd426722fda6e1bede815f6540fcc'

/** a provider's record as the rule reads it: Semantic Scholar's as asked; arXiv's entry in the same shape (its paperId
 *  `ARXIV:<id>`, the id its one external id) with `from: 'arxiv'`. A record naming no provider is Semantic Scholar's */
export type CiteRecord = S2Record & { from?: CiteSource }
/** the providers in their stated order: a work both hold shows Semantic Scholar's record (its title, authors, year, ids and
 *  abstract) and arXiv's abstract where that record has none under the same title. Either provider's abstract is plain
 *  text that may hold TeX as its authors wrote it (Semantic Scholar's record of 2410.21276 writes `50\%`, as arXiv's does),
 *  kept as fetched; a card reads its text escapes (format's abstractText) */
const ORDER: readonly CiteSource[] = ['s2', 'arxiv']
const fromOf = (r: CiteRecord): CiteSource => r.from ?? 's2'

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
    const members = placed.map((x) => x.m)
    const r = referenceText(u, members)
    if (!r || r.text === '') continue
    // (CHANGED, round fb3: its ids read from its text as the source types it, never as TeX's font sets its marks: a DOI typed
    // `10.5555/example--v2` is that DOI, which the card shows with an en dash; the same pieces, `typed` false)
    const texts = [referenceText(u, members, false)?.text ?? '']
    const walk = (pieces: readonly Piece[]) => {
      for (const p of pieces) {
        if (p.t === 'el') texts.push(p.src)
        else if (p.t === 'span') {
          if (p.open !== undefined) texts.push(p.open)
          walk(p.content)
        }
      }
    }
    walk(u.content)
    const addresses: string[] = []
    for (const { m, part } of placed)
      for (const l of part.links ?? []) if (l.owner?.[0] === m.ord && 'url' in l.to) addresses.push(l.to.url)
    out.push({ unit: u.id, text: r.text, ...idsIn(texts, addresses) })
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
 *  contradict (each a reference that ties nothing), the candidates whose titles stand in two references or more, the
 *  references two candidates' titles or more claim, the ties with an abstract and with neither id, the title comparisons made
 *  (the words' and the second stage's), the records joined to another provider's record of the same work, and the ties whose
 *  abstract is another provider's record's */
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
  joined: number
  lent: number
}
/** what became of a record (each record of a candidate its candidate's): tied by `id` or `title`; `withheld`; `same` (its
 *  paperId met before among its provider's records); `stub` (no paperId: never tied, where it alone claimed a reference);
 *  `unshown` (a tie its card could not show: no title of 1 to 1,000 characters or no author's surname); `unclaimed` (its
 *  titles stand in no reference left); `shared` (in two or more); `claimed-twice` (its one reference claimed by another
 *  candidate's titles too); `surname` (no surname of it stands in its one reference) */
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
/** a tie: the reference's index, the index of the record its card shows, how, and the index of the record whose abstract it
 *  shows (that record's own, another provider's record of the same work under the same title, or none) */
export interface Tie {
  ref: number
  record: number
  by: 'id' | 'title'
  abstractFrom: number | null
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
const once = <T>(xs: readonly T[]): T[] => [...new Set(xs)]

/** the rule's ties, each record's fate, and the counts (citesOf over it gives the file's cites): over every provider's records
 *  at once, each record's provider its own `from` (Semantic Scholar's where it names none) */
export function tiesOf(
  refs: readonly Reference[],
  records: readonly CiteRecord[],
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
    joined: 0,
    lent: 0,
  }
  const fates: Fate[] = new Array<Fate>(records.length)
  const ids = records.map(recordIdsOf)
  const keys = ids.map(keysOfIds)
  // (the records left once those the withheld list names are marked and a paperId met again within its provider's is dropped)
  const kept: number[] = []
  const seen = new Set<string>()
  records.forEach((r, i) => {
    const own = r.paperId === null ? null : `${fromOf(r)} ${r.paperId}`
    if ((r.paperId !== null && withheld.has(r.paperId)) || keys[i]!.some((k) => withheld.has(k))) {
      fates[i] = 'withheld'
      counts.withheld++
      kept.push(i)
    } else if (own !== null && seen.has(own)) fates[i] = 'same'
    else {
      if (own !== null) seen.add(own)
      kept.push(i)
    }
  })
  const texts = refs.map((f) => fold(f.text))
  const titleText = records.map((r) => fold(r.title ?? ''))
  const surnames = new Map<number, string[]>()
  const surnamesOf = (i: number): string[] => {
    let s = surnames.get(i)
    if (!s) {
      s = [...new Set((records[i]!.authors ?? []).map((a) => (a.name ? surnameOf(a.name) : null)))].filter(
        (x): x is string => x !== null,
      )
      surnames.set(i, s)
    }
    return s
  }
  const shown = (i: number): boolean => {
    const r = records[i]!
    return fits('title', titleOf(r)) && fits('count', (r.authors ?? []).length) && shownAuthorsOf(r).length > 0
  }

  // the candidates, provider by provider in the stated order: a record joins the one candidate of the providers before its
  // own that is the same work as it, where no other record of its provider is the same work as that candidate; else it is a
  // candidate of its own. The same work: an id in common (where there is one, a title in common decides nothing); else the
  // same title in the fold with a surname in common, where they hold no two ids of one kind (two arXiv ids or two DOIs that
  // differ are two works)
  const groups: number[][] = []
  const sameByTitle = (i: number, j: number): boolean =>
    !(ids[i]!.arxiv !== null && ids[j]!.arxiv !== null) &&
    !(ids[i]!.doi !== null && ids[j]!.doi !== null) &&
    surnamesOf(i).some((s) => surnamesOf(j).includes(s))
  for (const p of ORDER) {
    const mine = kept.filter((i) => fromOf(records[i]!) === p)
    if (mine.length === 0) continue
    const byKey = new Map<string, number[]>()
    const byTitle = new Map<string, number[]>()
    groups.forEach((g, c) => {
      for (const j of g) {
        for (const k of keys[j]!) push(byKey, k, c)
        if (titleText[j] !== '') push(byTitle, titleText[j]!, c)
      }
    })
    const matches = mine.map((i) => {
      const byId = once(keys[i]!.flatMap((k) => byKey.get(k) ?? []))
      if (byId.length > 0) return byId
      return once(byTitle.get(titleText[i]!) ?? []).filter((c) => groups[c]!.some((j) => sameByTitle(i, j)))
    })
    const wanted = new Map<number, number>()
    for (const m of matches) for (const c of m) wanted.set(c, (wanted.get(c) ?? 0) + 1)
    mine.forEach((i, n) => {
      const m = matches[n]!
      if (m.length === 1 && wanted.get(m[0]!) === 1) {
        groups[m[0]!]!.push(i)
        counts.joined++
      } else groups.push([i])
    })
  }
  // (a candidate any record of which the withheld list names is kept out whole)
  const live: number[] = []
  groups.forEach((g, c) => {
    if (!g.some((i) => fates[i] === 'withheld')) live.push(c)
    else
      for (const i of g)
        if (fates[i] !== 'withheld') {
          fates[i] = 'withheld'
          counts.withheld++
        }
  })
  for (const c of live) for (const i of groups[c]!) if (records[i]!.paperId === null) counts.stubs++
  const keysOf = groups.map((g) => once(g.flatMap((i) => keys[i]!)))
  const titlesOf = groups.map((g) => once(g.map((i) => titleText[i]!).filter((t) => t !== '')))
  const paperOf = groups.map((g) => g.some((i) => records[i]!.paperId !== null))
  // (the record a tie's card shows: the first, in the stated order, with a paperId and a card to show)
  const cardOf = groups.map((g) => g.find((i) => records[i]!.paperId !== null && shown(i)) ?? null)
  const passes = (c: number, f: number): boolean =>
    groups[c]!.some((i) => surnamesOf(i).some((x) => standsIn(x, texts[f]!)))
  const ties: Tie[] = []
  const tiedRef = new Set<number>()
  const tiedCand = new Set<number>()
  const tie = (f: number, c: number, by: Tie['by']) => {
    const card = cardOf[c]!
    // (the card's own abstract, else another provider's record's of the same work under the same title)
    const abstractFrom =
      abstractOf(records[card]!) !== null
        ? card
        : (groups[c]!.find(
            (i) =>
              i !== card &&
              records[i]!.paperId !== null &&
              titleText[i] !== '' &&
              titleText[i] === titleText[card] &&
              abstractOf(records[i]!) !== null,
          ) ?? null)
    ties.push({ ref: f, record: card, by, abstractFrom })
    tiedRef.add(f)
    tiedCand.add(c)
    for (const i of groups[c]!) fates[i] = by
  }

  /** the title stage over the references `open` admits and the candidates `cands`: a candidate one of whose titles stands in
   *  exactly one of those references that no other of those candidates' titles claims, with a paperId, a card to show and a
   *  surname standing in it; each other candidate's fate; the comparisons made. It ties nothing itself: it is read twice (the
   *  words, then (2)) */
  const titles = (open: (f: number) => boolean, cands: readonly number[]) => {
    // (the references a title can stand in: its rarest word's)
    const index = new Map<string, number[]>()
    texts.forEach((t, f) => {
      if (!open(f)) return
      for (const w of new Set(t.split(' '))) if (w !== '') push(index, w, f)
    })
    let comparisons = 0
    const foundOf = (t: string): number[] => {
      let best: number[] = []
      let first = true
      for (const w of new Set(t.split(' '))) {
        const c = index.get(w) ?? []
        if (first || c.length < best.length) best = c
        first = false
        if (c.length === 0) break
      }
      const found: number[] = []
      for (const f of best) {
        comparisons++
        if (standsIn(t, texts[f]!)) found.push(f)
      }
      return found
    }
    const claims = new Map<number, number[]>()
    const claimants = new Map<number, number[]>()
    for (const c of cands) {
      const found = once(titlesOf[c]!.flatMap(foundOf))
      claims.set(c, found)
      // (a claim is a title standing in one reference alone: a title standing in several claims none of them, research [RA]'s
      // measured guard)
      if (found.length === 1) push(claimants, found[0]!, c)
    }
    let claimedTwice = 0
    for (const cs of claimants.values()) if (cs.length > 1) claimedTwice++
    const pairs: { ref: number; cand: number }[] = []
    const fate = new Map<number, Fate>()
    for (const [c, found] of claims) {
      if (found.length === 0) fate.set(c, 'unclaimed')
      else if (found.length > 1) fate.set(c, 'shared')
      else {
        const f = found[0]!
        if (claimants.get(f)!.length > 1) fate.set(c, 'claimed-twice')
        else if (!paperOf[c]) fate.set(c, 'stub')
        else if (cardOf[c] === null) fate.set(c, 'unshown')
        else if (passes(c, f)) pairs.push({ ref: f, cand: c })
        else fate.set(c, 'surname')
      }
    }
    return { pairs, fate, claimedTwice, comparisons }
  }

  // the reference's own printed words: what the title stage ties over every candidate and every reference, no id read
  const words = titles(() => true, live)
  const candOfWords = new Map(words.pairs.map((p) => [p.ref, p.cand]))
  const refOfWords = new Map(words.pairs.map((p) => [p.cand, p.ref]))
  const contradicted = new Set<number>()

  // (1) the id pairs, one to one
  const refKeys = refs.map(keysOfRef)
  const naming = new Map<string, number[]>()
  refKeys.forEach((ks, f) => {
    for (const k of new Set(ks)) push(naming, k, f)
  })
  const carrying = new Map<string, number[]>()
  for (const c of live) for (const k of keysOf[c]!) push(carrying, k, c)
  for (const c of live) {
    const fs = once(keysOf[c]!.flatMap((k) => naming.get(k) ?? []))
    if (fs.length !== 1) continue
    const f = fs[0]!
    if (once(refKeys[f]!.flatMap((k) => carrying.get(k) ?? [])).length !== 1) continue
    if (cardOf[c] === null) continue
    if (!passes(c, f)) {
      counts.surnameFailed++
      continue
    }
    // (the words tie the reference to another candidate, or this candidate to another reference, and none of its titles is
    // the reference's own: the reference ties nothing, the candidate goes on to (2))
    const j = candOfWords.get(f)
    const g = refOfWords.get(c)
    if (
      ((j !== undefined && j !== c) || (g !== undefined && g !== f)) &&
      !titlesOf[c]!.some((t) => standsIn(t, texts[f]!))
    ) {
      counts.contradicted++
      contradicted.add(f)
    } else tie(f, c, 'id')
  }

  // (2) the titles, over the candidates and references (1) left
  const left = titles(
    (f) => !tiedRef.has(f) && !contradicted.has(f),
    live.filter((c) => !tiedCand.has(c)),
  )
  counts.comparisons = words.comparisons + left.comparisons
  counts.claimedTwice = left.claimedTwice
  for (const [c, fate] of left.fate) {
    for (const i of groups[c]!) fates[i] = fate
    if (fate === 'shared') counts.titleShared++
    else if (fate === 'surname') counts.surnameFailed++
  }
  for (const p of left.pairs) tie(p.ref, p.cand, 'title')
  for (const t of ties) {
    if (t.by === 'id') counts.byId++
    else counts.byTitle++
    if (t.abstractFrom !== null) counts.withAbstract++
    if (t.abstractFrom !== null && t.abstractFrom !== t.record) counts.lent++
    if (ids[t.record]!.arxiv === null && ids[t.record]!.doi === null) counts.noId++
  }
  return { ties, fates, counts }
}

/** a tie as its card shows it (format's Cite): the card's record's fields, each its provider's; the abstract `a`'s, of its
 *  provider */
function citeOf(unit: string, r: CiteRecord, by: Tie['by'], a: CiteRecord | null): Cite {
  const { arxiv, doi } = recordIdsOf(r)
  const from = fromOf(r)
  const abstract = a === null ? null : abstractOf(a)
  return {
    unit,
    title: titleOf(r),
    authors: shownAuthorsOf(r),
    count: (r.authors ?? []).length,
    year: r.year !== undefined && fits('year', r.year) ? r.year : null,
    arxiv: fits('arxiv', arxiv) ? arxiv : null,
    doi: fits('doi', doi) ? doi : null,
    abstract,
    from: [from, from, from, a !== null && abstract !== null ? fromOf(a) : null],
    by,
  }
}

/** the rule (D §6.3, [RA] "With the surname rule") over every provider's records at once, each record's provider its own
 *  `from` (Semantic Scholar's where it names none): pure; the same input gives the same output, sorted by unit */
export function citesOf(
  refs: readonly Reference[],
  records: readonly CiteRecord[],
  o: { withheld?: ReadonlySet<string> } = {},
): { cites: Cite[]; counts: CiteCounts } {
  const { ties, counts } = tiesOf(refs, records, o)
  const cites = ties
    .map((t) =>
      citeOf(refs[t.ref]!.unit, records[t.record]!, t.by, t.abstractFrom === null ? null : records[t.abstractFrom]!),
    )
    .sort((a, b) => (a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0))
  return { cites, counts }
}
