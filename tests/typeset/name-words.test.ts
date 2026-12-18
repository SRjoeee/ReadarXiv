// Every name the engine states in a part (packages/engine/src/marks/names.ts NAME_KEYS: LaTeX's own by its macro, and one a
// paper writes itself by its whole text, bundle.ts writtenNameOf) has a word in every language the typesetter sets
// (packages/typeset/src/data/rules: a rule set's `labels`). A name with no word is left the original's by the lay
// (shared/names.ts nameInTarget), and a name a paper writes itself was a unit a translator answered before the engine stated it:
// with a word missing, stating it would turn a translated heading back into English. So the table has no hole, and a language
// or a name added brings its words with it. Here, outside both packages, as tex-names.test.ts is.
import { describe, expect, it } from 'vitest'
import { NAME_KEYS } from '../../packages/engine/src/marks/names.ts'
import { LANGUAGES } from '../../packages/typeset/src/data/rules/index.ts'

describe('a name the engine states is set in the target’s word', () => {
  it('every language of the rule set holds a word for every name', () => {
    const none = Object.entries(LANGUAGES).flatMap(([tag, l]) =>
      NAME_KEYS.filter((k) => !l.labels?.[k]?.trim()).map((k) => `${tag}: ${k}`),
    )
    expect(none).toEqual([])
  })
})
