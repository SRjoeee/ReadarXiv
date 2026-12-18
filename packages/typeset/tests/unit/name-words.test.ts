// Each rule set's labels are the shared table's words (@readarxiv/text NAME_WORDS: what the translate chain answers a unit
// that is a babel name by), a word for every key; and a target's words are its rule set's.
import { NAME_KEYS, NAME_WORDS, nameWords } from '@readarxiv/text'
import { describe, expect, it } from 'vitest'
import { LANGUAGES } from '../../src/data/rules/index.ts'

describe('the babel names’ words: one table', () => {
  it('every rule set’s labels are the shared table’s words, a word for every key', () => {
    expect(Object.keys(LANGUAGES).sort()).toEqual(Object.keys(NAME_WORDS).sort())
    for (const [tag, lang] of Object.entries(LANGUAGES)) {
      expect(lang.labels, tag).toBe((NAME_WORDS as Record<string, unknown>)[tag])
      expect(Object.keys(lang.labels ?? {}).sort(), tag).toEqual([...NAME_KEYS].sort())
    }
  })
  it('a target’s words are its rule set’s: Chinese by its script, a regional tag by its language, none for a target with no set', () => {
    expect(nameWords('zh-Hans')?.abstract).toBe('摘要')
    expect(nameWords('zh-Hant')?.abstract).toBe('摘 要')
    expect(nameWords('zh-TW')?.abstract).toBe('摘 要')
    expect(nameWords('pt-BR')?.abstract).toBe('Resumo')
    expect(nameWords('eo')).toBeNull()
    expect(nameWords('not a tag')).toBeNull()
  })
})
