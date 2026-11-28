// The rule's golden (`@readarxiv/engine/cite`): what citesOf ties over 48 references and records of our own, one group a row of
// the rule (golden/cite-rule.json), as canonical JSON, its SHA-256 the literal CITE_RULE_DIGEST beside CITE_RULE. A change of what
// the rule ties moves the digest, and the digest moves only with the rule's version: each version's digest is written once in
// RULES below and never edited, so a new output is a new version (every served file is then tied again from its stored answers).
import { readFileSync } from 'node:fs'
import { canonical, sha256Hex, utf8 } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { CITE_RULE, CITE_RULE_DIGEST, citesOf, idsIn, type Reference, type S2Record } from '../../src/cite/index.ts'

/** each version of the rule and the digest of its golden output, once (append, never edit) */
const RULES: Record<number, string> = {
  1: '9e01d8237a61c936434a06ef401c5ce3dd0077d3758f5478acc4164d805abffb',
  // (2: the reference's own words outrank its printed id; rows 41-48 added, rows 1-40 tie what they tied under 1)
  2: '926390dfa9c622717b68c6392460e9c74bca2b640d985ed171857f0ddd80ad93',
}

type GoldenRef = { unit: string; text: string; urls?: string[] }
const golden = JSON.parse(readFileSync(new URL('./golden/cite-rule.json', import.meta.url), 'utf8')) as {
  withheld: string[]
  refs: GoldenRef[]
  records: S2Record[]
}
const refs: Reference[] = golden.refs.map((r) => ({
  unit: r.unit,
  text: r.text,
  ...idsIn([r.text, ...(r.urls ?? [])]),
}))
const out = citesOf(refs, golden.records, { withheld: new Set(golden.withheld) })

describe('the rule’s golden', () => {
  it('the rule’s golden output is the one CITE_RULE names', () => {
    expect(golden.refs).toHaveLength(48)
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
    // absent, 47 an id whose record's title the reference prints)
    for (const n of [1, 2, 3, 4, 5, 23, 34, 35, 36, 46, 47]) expect([n, row(n)?.by]).toEqual([n, 'id'])
    for (const n of [6, 7, 13, 14, 21, 25, 27, 29, 30, 32, 33, 37, 40, 45])
      expect([n, row(n)?.by]).toEqual([n, 'title'])
    // (8 another work, 9-10 a title in two, 11 claimed twice, 12 a stub, 15-16 an id in two, 17-18 withheld, 19 no author,
    // 22 an id pair whose surname fails, 24 a reference of two records, 26 whole words, 28 another title, 31 a team, 38 no
    // record, 39 TeX in the record's title; the reference's words contradicting its id: 41 another work's, 42 another
    // version's, 43 a collaboration's name taken for a title, 44 the id of the record another reference prints; 48 no record)
    for (const n of [8, 9, 10, 11, 12, 15, 16, 17, 18, 19, 22, 24, 26, 28, 31, 38, 39, 41, 42, 43, 44, 48])
      expect([n, row(n)]).toEqual([n, undefined])
    expect(row(20)).toMatchObject({ by: 'id', abstract: null, from: ['s2', 's2', 's2', null] })
    expect(row(13)?.arxiv).toBe('2009.00014')
    expect(row(14)?.arxiv).toBe('2009.00013')
    expect(row(21)).toMatchObject({ authors: ['King', 'Berg', 'Lovelace'], count: 4, year: null })
    expect(row(37)?.year).toBeNull()
    expect(row(6)).toMatchObject({ arxiv: null, doi: null })
    expect(out.counts).toMatchObject({
      references: 48,
      records: 50,
      withheld: 2,
      stubs: 2,
      byId: 12,
      byTitle: 14,
      contradicted: 4,
    })
  })
})
