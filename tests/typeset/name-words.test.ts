// A babel name a paper writes itself is stated as the name in its part (packages/engine/src/bundle/bundle.ts writtenNameOf)
// exactly where every language the typesetter sets has a word for it (packages/typeset/src/data/rules: a rule set's `labels`).
// Such a unit is no longer asked of a translator, and the lay leaves a name with no word the original's (shared/names.ts
// nameInTarget): stated without a word in some target, a heading that read in translation would stand in English there. So a
// name some rule set leaves empty (babel's Chinese locales name no preface and no glossary, its Traditional one no proof) stays
// the unit a translator answers, in every target: the engine knows no target. Held both ways, so that a word added to the rule
// sets, or one taken out, says which list to move with it. Here, outside both packages, as tex-names.test.ts is.
import { describe, expect, it } from 'vitest'
import { NAME_ENGLISH, NAME_KEYS } from '../../packages/engine/src/marks/names.ts'
import { each, unitOf } from '../../packages/engine/tests/helpers/bundled.ts'
import { LANGUAGES } from '../../packages/typeset/src/data/rules/index.ts'

describe('a name a paper writes itself is stated where every target has its word', () => {
  /** whether the engine states a line that reads the name's English word as the name */
  const stated = (key: (typeof NAME_KEYS)[number]) =>
    typeof each([unitOf('inkorphan', NAME_ENGLISH[key])]).members[0]!.text !== 'string'
  /** the languages whose rule set has no word for the name */
  const without = (key: string) =>
    Object.entries(LANGUAGES).flatMap(([tag, l]) => (l.labels?.[key]?.trim() ? [] : [tag]))

  it('a name with a word in every rule set is stated, one with a word missing is not', () => {
    const wrong = NAME_KEYS.flatMap((k) =>
      stated(k) === (without(k).length === 0) ? [] : [`${k}: ${stated(k) ? 'stated' : 'not stated'}, no word in [${without(k)}]`],
    )
    expect(wrong).toEqual([])
  })
  it('the names left out today: Chinese has no word of babel’s for them', () => {
    expect(NAME_KEYS.filter((k) => without(k).length)).toEqual(['proof', 'preface', 'glossary'])
    expect(without('proof')).toEqual(['zh-TW'])
    expect(without('preface')).toEqual(['zh', 'zh-TW'])
    expect(without('glossary')).toEqual(['zh', 'zh-TW'])
  })
})
