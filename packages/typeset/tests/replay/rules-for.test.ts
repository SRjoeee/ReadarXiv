// rulesFor replayed: for each target of the tap's pairs, today's resolveRules(BUILTIN_RULES, target) as derive.mjs wrote it
// (lane L3's derived rules: the params, the patterns, the float labels) equals the port's over the data files, less the
// fields an owner's ruling removed from the port and with the leading a ruling set (tap.ts ruledParams: a borrowed line's
// clearance, `borrowGap`, 2026-11-08), and with the four labels a ruling set as a reader writes them (tap.ts ruledLabels:
// Korean's `abstract` and `contents`, Chinese's `preface` and `glossary`, each cell named with today's word and the port's).
import { describe, expect, it } from 'vitest'
import { resolveRules, rulesFor } from '../../src/rules-for.ts'
import { derived, firstDifference, hasDerived, ruledLabels, ruledParams } from './tap.ts'

type Want = { targets: Record<string, { params: unknown; patterns: string[]; labels: Record<string, string> }> }

describe.skipIf(!hasDerived('rules'))('rulesFor: today’s resolveRules on every target of the tap', () => {
  it('resolves each target’s params, patterns and labels as today', { timeout: 120_000 }, () => {
    const want = derived<Want>('rules').targets
    const differ: string[] = []
    for (const [t, w] of Object.entries(want)) {
      const r = resolveRules(t)
      const d =
        firstDifference(r.params, ruledParams(w.params, t), `${t}.params`) ??
        firstDifference(r.patterns, w.patterns, `${t}.patterns`) ??
        firstDifference(r.labels, ruledLabels(w.labels, t), `${t}.labels`)
      if (d) differ.push(d)
      expect(rulesFor(t).set).toEqual(r.params)
    }
    expect(differ).toEqual([])
    expect(Object.keys(want).sort()).toEqual(['de', 'es', 'fr', 'ja', 'ko', 'pl', 'ru', 'zh'])
  })
})
