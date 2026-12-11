import { describe, expect, it } from 'vitest'
import * as links from '../src/chrome/links.ts'
import * as status from '../src/chrome/status.ts'
import * as entry from '../src/index.ts'
import { type Origin, type ProvenCounts, READER_PURPOSE } from '../src/index.ts'

describe('@readarxiv/reader', () => {
  it('states what the package is for', () => {
    expect(READER_PURPOSE).toBe('the page stack, composing, session, highlight and the Host a reader runs in')
  })
  it('runs in the DOM environment its code needs', () => {
    expect('document' in globalThis).toBe(true)
  })
  it("names what a host gives for the original's origins and what it reads of their counts", () => {
    // (the types a host's code is written against: the typecheck holds them to the package's entry)
    const origins: Origin[] = [{ name: 'one', url: 'https://one.test/pdf/x' }]
    const counts: ProvenCounts = { origins: { one: { asks: 2, bytes: 0, proven: 0, left: null } } }
    expect([origins[0]?.name, counts.origins.one?.asks]).toEqual(['one', 2])
  })
  it('gives what a host’s own pages would otherwise repeat of the chrome: the abstract’s address, whether nothing is shown, whether the translation is there', () => {
    // (the chrome's own, not copies: a host's page reads them as the chrome does)
    const named = entry as Record<string, unknown>
    expect([named.arxivAbstract, named.nothingShown, named.translationThere]).toEqual([
      links.arxivAbstract,
      status.nothingShown,
      status.translationThere,
    ])
    expect(['arxivAbstract', 'nothingShown', 'translationThere'].filter((k) => typeof named[k] !== 'function')).toEqual(
      [],
    )
    expect(entry.arxivAbstract('2600.00001v1')).toBe('https://arxiv.org/abs/2600.00001v1')
  })
})
