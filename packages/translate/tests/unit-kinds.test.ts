// A unit's kind (UnitIn.kind, format's Unit.kind as unitInOf keeps it) reaches the LLM translator's request alone: the LLM
// wire states it (adapters/llm-wire.ts writeUnit); the free adapters write and read every unit alike whatever kind it states,
// so the free chain's identity, and every row it made, stays as it was. Units here are the adapters' fixtures.
import { describe, expect, it } from 'vitest'
import { chrome } from '../src/adapters/chrome.ts'
import { google } from '../src/adapters/google.ts'
import { UNIT_KINDS } from '../src/adapters/llm-wire.ts'
import { microsoft } from '../src/adapters/microsoft.ts'
import type { Fetch, Translator, UnitIn } from '../src/contract.ts'
import { producerIdentityOf } from '../src/producers.ts'
import { GOOGLE_REPLIES, MICROSOFT_REPLIES, MICROSOFT_UNITS, TAGS_UNITS } from './adapters/fixtures.ts'

const fetch: Fetch = async () => {
  throw new Error('no request')
}
const kinds = [...Object.keys(UNIT_KINDS), 'poem']

describe("the free adapters do not read a unit's kind", () => {
  const cases: [string, Translator, readonly UnitIn[], readonly { unit: number; raw: string }[]][] = [
    ['google', google({ fetch }), TAGS_UNITS, GOOGLE_REPLIES],
    ['chrome', chrome({ api: null }), TAGS_UNITS, GOOGLE_REPLIES],
    ['microsoft', microsoft({ fetch }), MICROSOFT_UNITS, MICROSOFT_REPLIES],
  ]
  for (const [name, tr, units, replies] of cases)
    it(`${name}: every fixture unit written, and every recorded reply read, alike under every kind`, () => {
      for (const [i, u] of units.entries())
        for (const kind of kinds)
          expect(tr.write({ ...u, kind }, 'zh-Hans'), `${i} ${kind}`).toBe(tr.write(u, 'zh-Hans'))
      for (const [k, r] of replies.entries()) {
        const u = units[r.unit] as UnitIn
        for (const kind of kinds) expect(tr.read({ ...u, kind }, r.raw), `${k} ${kind}`).toEqual(tr.read(u, r.raw))
      }
    })
  it("the free chain's identity is the website's: google, then microsoft", async () => {
    expect(await producerIdentityOf([google({ fetch }), microsoft({ fetch })])).toBe('064ad25e3aad')
  })
})
