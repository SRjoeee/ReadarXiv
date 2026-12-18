// The babel names are one list in two places: @readarxiv/text's (the keys, each one's English value, each target's words:
// what the typesetter's rule sets and the translate chain read) and this package's own (src/marks/names.ts, which the compile
// side reads: a byte of it moved is every stored compile asked again, so it is not made a re-export for a change that needs
// none). The two are held equal here.
import { NAME_ENGLISH as SHARED_ENGLISH, NAME_KEYS as SHARED_KEYS } from '@readarxiv/text'
import { describe, expect, it } from 'vitest'
import { NAME_ENGLISH, NAME_KEYS } from '../src/marks/names.ts'

describe('the babel names: one list', () => {
  it('the engine’s keys and English values are the shared list’s', () => {
    expect([...NAME_KEYS]).toEqual([...SHARED_KEYS])
    expect({ ...NAME_ENGLISH }).toEqual({ ...SHARED_ENGLISH })
  })
})
