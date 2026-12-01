// The rule's golden (`@readarxiv/engine/cite`): what citesOf ties over 70 references and records of our own (Semantic
// Scholar's, and arXiv's where a record names `from`), one group a row of the rule (golden/cite-rule.json), as canonical JSON,
// its SHA-256 the literal CITE_RULE_DIGEST beside CITE_RULE. A change of what the rule ties moves the digest, and the digest
// moves only with the rule's version: each version's digest is written once in RULES below and never edited, so a new output
// is a new version (every served file is then tied again from its stored answers).
import { readFileSync } from 'node:fs'
import { canonical, sha256Hex, utf8 } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { CITE_RULE, CITE_RULE_DIGEST, type CiteRecord, citesOf, idsIn, type Reference } from '../../src/cite/index.ts'

/** each version of the rule and the digest of its golden output, once (append, never edit) */
const RULES: Record<number, string> = {
  1: '9e01d8237a61c936434a06ef401c5ce3dd0077d3758f5478acc4164d805abffb',
  // (2: the reference's own words outrank its printed id; rows 41-48 added, rows 1-40 tie what they tied under 1)
  2: '926390dfa9c622717b68c6392460e9c74bca2b640d985ed171857f0ddd80ad93',
  // (3: every provider's records read at once, the same work of two providers one candidate; rows 49-60 added, rows 1-48 tie
  // what they tied under 2)
  3: '8944f941d72de2d2fb875235b3e59d1b48a97813de402e3341674d9b399ed539',
  // (4: an arXiv id as arXiv's scheme defines it, an old-style id's subject class dropped, an id the scheme does not define
  // none; rows 61-63 added; of rows 1-60 only 34's id changes in what it gives, `math/0211159` where it gave the class)
  4: '979bf8852707bad6218abf97dbcedb8687904367281b90edfdf78a44a1bac134',
  // (5: a link's address read as it means its characters, its escapes decoded once, a DOI in it its characters to white space,
  // an address with a malformed escape naming none, rows 64-67 and 70; arXiv's DOI read as its arXiv id whatever its case, rows
  // 68-69; rows 1-63 tie what they tied under 4)
  5: '4e362098e49d4113389803a8d66a6fe2253fd426722fda6e1bede815f6540fcc',
}

type GoldenRef = { unit: string; text: string; urls?: string[] }
const golden = JSON.parse(readFileSync(new URL('./golden/cite-rule.json', import.meta.url), 'utf8')) as {
  withheld: string[]
  refs: GoldenRef[]
  records: CiteRecord[]
}
const refs: Reference[] = golden.refs.map((r) => ({
  unit: r.unit,
  text: r.text,
  ...idsIn([r.text], r.urls ?? []),
}))
const out = citesOf(refs, golden.records, { withheld: new Set(golden.withheld) })

describe('the rule’s golden', () => {
  it('the rule’s golden output is the one CITE_RULE names', () => {
    expect(golden.refs).toHaveLength(70)
    const digest = sha256Hex(utf8(canonical(out.cites)))
    expect(digest).toBe(CITE_RULE_DIGEST)
    expect(RULES[CITE_RULE]).toBe(CITE_RULE_DIGEST)
    const digests = Object.values(RULES)
    expect(new Set(digests).size).toBe(digests.length)
    expect(Math.max(...Object.keys(RULES).map(Number))).toBe(CITE_RULE)
  })
  it('ties what each row of the rule says (the golden read)', () => {
    const by = new Map(out.cites.map((c) => [Number.parseInt(c.unit, 16), c]))
    const row = (n: number) => by.get(n)
    // (1-5 by id, 6-7 by title, 13-14 the misprinted id corrected, 21 the surnames, 25 a hyphenated surname, 27 accents,
    // 29 no abstract, 30 one word, 32-33 a common surname, 34-36 ids' forms, 37 a year out of range, 40 by title, 45 the
    // record another reference's id named, 46 the residue: another work's id sharing a surname, its printed title's record
    // absent, 47 an id whose record's title the reference prints; two providers: 51 arXiv's record alone, 53-56 the same
    // work from both (53 arXiv's abstract lent, 54 Semantic Scholar's first, 55 none lent across two titles, 56 the same work
    // by its title and a surname), 57 two arXiv ids two works, arXiv's the reference's own; an id as arXiv's scheme defines
    // it: 61 a subject class printed, arXiv's form carried, 63 its mirror; a link's address as it means its characters: 64 a
    // DOI's escaped `<` and `>`, 66 an escape escaped decoded once, 67 two addresses an escaped space joins; arXiv's DOI in
    // any case: 68 printed in lower case, 69 a record's in capitals; 70 an address's DOI ending in a parenthesis it escapes)
    for (const n of [1, 2, 3, 4, 5, 23, 34, 35, 36, 46, 47, 51, 53, 54, 55, 56, 57, 61, 63, 64, 66, 67, 68, 69, 70])
      expect([n, row(n)?.by]).toEqual([n, 'id'])
    // (59: Semantic Scholar's reading of the reference, a stub, and arXiv's record of that work: arXiv's; 62 an id the scheme
    // does not define, printed and carried by another work: no id, the printed title's record)
    for (const n of [6, 7, 13, 14, 21, 25, 27, 29, 30, 32, 33, 37, 40, 45, 59, 62])
      expect([n, row(n)?.by]).toEqual([n, 'title'])
    // (8 another work, 9-10 a title in two, 11 claimed twice, 12 a stub, 15-16 an id in two, 17-18 withheld, 19 no author,
    // 22 an id pair whose surname fails, 24 a reference of two records, 26 whole words, 28 another title, 31 a team, 38 no
    // record, 39 TeX in the record's title; the reference's words contradicting its id: 41 another work's, 42 another
    // version's, 43 a collaboration's name taken for a title, 44 the id of the record another reference prints; 48 no record;
    // two providers: 49 refused on Semantic Scholar's records and not tied by arXiv's, 50 its mirror, 52 arXiv's record whose
    // surname fails, 58 different works of one title, 60 a work the withheld list names by Semantic Scholar's paperId; 65 a
    // link's address with a malformed escape before a DOI: no id)
    for (const n of [
      8, 9, 10, 11, 12, 15, 16, 17, 18, 19, 22, 24, 26, 28, 31, 38, 39, 41, 42, 43, 44, 48, 49, 50, 52, 58, 60, 65,
    ])
      expect([n, row(n)]).toEqual([n, undefined])
    expect(row(51)).toMatchObject({ arxiv: '2105.00051', from: ['arxiv', 'arxiv', 'arxiv', 'arxiv'] })
    expect(row(53)).toMatchObject({ year: 2022, count: 2, from: ['s2', 's2', 's2', 'arxiv'] })
    expect(row(54)?.from).toEqual(['s2', 's2', 's2', 's2'])
    expect(row(55)).toMatchObject({ abstract: null, from: ['s2', 's2', 's2', null] })
    expect(row(56)).toMatchObject({ arxiv: null, doi: '10.1000/kites.56', from: ['s2', 's2', 's2', 'arxiv'] })
    expect(row(57)).toMatchObject({ arxiv: '2105.00057', from: ['arxiv', 'arxiv', 'arxiv', 'arxiv'] })
    expect(row(59)?.from).toEqual(['arxiv', 'arxiv', 'arxiv', 'arxiv'])
    expect(row(20)).toMatchObject({ by: 'id', abstract: null, from: ['s2', 's2', 's2', null] })
    expect(row(13)?.arxiv).toBe('2009.00014')
    expect(row(14)?.arxiv).toBe('2009.00013')
    expect(row(21)).toMatchObject({ authors: ['King', 'Berg', 'Lovelace'], count: 4, year: null })
    expect(row(37)?.year).toBeNull()
    expect(row(6)).toMatchObject({ arxiv: null, doi: null })
    // (an old-style id as arXiv writes it, its subject class dropped)
    expect([row(34)?.arxiv, row(61)?.arxiv, row(63)?.arxiv]).toEqual(['math/0211159', 'math/0601061', 'cs/0601063'])
    expect(row(62)).toMatchObject({ title: 'Hollow Drums of the Marsh', arxiv: null, doi: '10.1000/drums.62' })
    // (the DOI as the address means it: its `<` and `>`; an escape escaped kept one escape, never decoded twice)
    expect(row(64)?.doi).toBe('10.1000/1521-0064(199901)3:1<1::aid-gl64>3.0.co;2-z')
    expect(row(66)).toMatchObject({ title: 'Reed Pipes in Winter', doi: '10.1000/%28reed%29.66' })
    expect(row(67)?.doi).toBe('10.1000/looms.67')
    // (arXiv's DOI, whatever its case, is the arXiv id as arXiv writes it)
    expect([row(68)?.arxiv, row(69)?.arxiv, row(69)?.doi]).toEqual(['math/0601068', 'math/0601069', null])
    // (an address's DOI is its characters to white space: the parenthesis it escapes is the DOI's, and the record of the DOI
    // without it, another work of the same author, is not tied)
    expect(row(70)).toMatchObject({ title: 'Weather Vanes, Revisited', doi: '10.1000/vanes.70)' })
    expect(out.counts).toMatchObject({
      references: 70,
      records: 87,
      withheld: 4,
      stubs: 3,
      byId: 26,
      byTitle: 16,
      contradicted: 6,
      joined: 8,
      lent: 2,
    })
  })
})
