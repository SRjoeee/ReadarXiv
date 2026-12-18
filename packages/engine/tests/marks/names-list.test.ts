// Babel's names stand in two lists. The engine's (packages/engine/src/marks/names.ts) is a file of the layout marks: its
// bytes are in the digest a stored set of marks and a prepare's build are keyed by, so it stays its own, naming no module,
// and what another package needs of it never moves it. @readarxiv/text's (its names.ts) is the copy the reader's glance
// reads, a package that reads the engine nowhere but its export. This holds the copy to the engine's list, key by key in
// order, and the engine's file to naming no module.
import { readFileSync } from 'node:fs'
import { NAME_ENGLISH as COPY_ENGLISH } from '@readarxiv/text'
import { describe, expect, it } from 'vitest'
import { NAME_ENGLISH, NAME_KEYS } from '../../src/marks/names.ts'

describe("babel's names: the engine's list and @readarxiv/text's copy", () => {
  it("the engine's file names no module: the list is in its own bytes", () => {
    const source = readFileSync(new URL('../../src/marks/names.ts', import.meta.url), 'utf8')
    expect(source.match(/\bfrom\s*['"][^'"]*['"]|\bimport\s*[('"]|\brequire\s*\(/gu)).toBeNull()
  })
  it("the copy is the engine's list: the same keys in the same order, each with the same English value", () => {
    expect(Object.keys(COPY_ENGLISH)).toEqual([...NAME_KEYS])
    expect(Object.entries(COPY_ENGLISH)).toEqual(Object.entries(NAME_ENGLISH))
  })
})
