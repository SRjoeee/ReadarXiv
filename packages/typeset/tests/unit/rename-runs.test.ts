// The names a package generated in a reference drawn in more than one colour (`\cref{t,s}`, its links coloured and its "and" not):
// each renamed in its own run's style (breaker/tokens.ts renameRuns). A conjunction's spaces are its neighbours' where the page
// sets them so; a rename that asked the whole of ` and ` of one run gave the reference up, its names left English
// (2612.29408v1 page 4's "Tab. 1 and Sec. 6.1"). Texts of our own.
import { describe, expect, it } from 'vitest'
import { renameRuns } from '../../src/breaker/tokens.ts'

const RENAME: [number, number, string][] = [
  [0, 4, 'Tabelle'],
  [6, 11, ' und '],
  [11, 15, 'Abschnitt'],
]
/** the text cut into runs, a cut written `|`, coloured in turn */
const runs = (s: string) => s.split('|').map((text, k) => ({ text, link: k % 2 === 0 }))
const shown = (s: string, rename = RENAME) =>
  renameRuns(runs(s), rename)
    ?.map((r) => r.text)
    .join('|')

describe('the names of a reference in two colours', () => {
  it('are renamed each in its run, whichever run the spaces of the conjunction are in', () => {
    expect(shown('Tab. 1| and |Sec. 6.1')).toBe('Tabelle 1| und |Abschnitt 6.1')
    expect(shown('Tab. 1 |and| Sec. 6.1')).toBe('Tabelle 1 |und| Abschnitt 6.1')
    expect(shown('Tab. 1 |and |Sec. 6.1')).toBe('Tabelle 1 |und |Abschnitt 6.1')
    expect(renameRuns(runs('Tab. 1 |and| Sec. 6.1'), RENAME)?.map((r) => r.link)).toEqual([true, false, true])
  })
  it('of one colour as before', () => {
    expect(shown('Tab. 1 and Sec. 6.1')).toBe('Tabelle 1 und Abschnitt 6.1')
    // (a word that begins as the one it replaces, and one the same)
    expect(shown('Tab. 1 and Sec. 6.1', [[0, 4, 'Tableau']])).toBe('Tableau 1 and Sec. 6.1')
    expect(shown('Tab. 1 and Sec. 6.1', [[6, 11, ' and ']])).toBe('Tab. 1 and Sec. 6.1')
    // (a word taken away, its place kept)
    expect(shown('Tab. 1 and Sec. 6.1', [[6, 11, ' ']])).toBe('Tab. 1 Sec. 6.1')
  })
  it('none where a word lies over two runs: whose colour the new one takes the page does not say', () => {
    expect(shown('Tab. 1 a|nd Sec. 6.1')).toBeUndefined()
  })
})
