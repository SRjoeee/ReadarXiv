// locate's phase 3b (locate/artefacts.ts keepOwnParagraphs): an element TeX set as a paragraph of its own keeps its rows. Its
// paragraph is told by B's ends of paragraphs, read at the element's glyphs that have a partner on B.
import { describe, expect, it } from 'vitest'
import { keepOwnParagraphs } from '../src/locate/artefacts.ts'
import type { Work } from '../src/locate/work.ts'

/** a unit of three lines, six glyphs each, the second an element's; `aToB` its glyphs' partners, a paragraph ending on B before
 *  the element's first and after its last */
function unitOf(aToB: number[]): Work {
  const glyph = (a: number) => {
    const x0 = 72 + (a % 6) * 5
    const y = 700 - Math.floor(a / 6) * 12
    return { u: 'a', x0, x1: x0 + 5, ix0: x0, ix1: x0 + 5, y, top: y + 7, bottom: y - 2, size: 10, font: 'F' }
  }
  const [first, table, last] = [0, 6, 12].map((n) => [0, 1, 2, 3, 4, 5].map((k) => n + k))
  const mem = {
    located: true,
    fixed: false,
    unit: 0,
    figure: false,
    text: [...first!, ...last!],
    els: new Map([['1', table!]]),
  }
  return {
    ix: { m: { aToB }, gA: glyph, atA: (a: number) => ({ page: 0, g: glyph(a) }), paraEnds: [6, 12] },
    members: [mem],
    units: [{ id: 'u', kind: 'para', content: [], classes: [['1', { cls: 'other' }]] }],
  } as unknown as Work
}
const all = Array.from({ length: 18 }, (_, a) => a)
const keptRows = (w: Work) => {
  keepOwnParagraphs(w)
  return [...(w.members[0]!.ownRows ?? [])]
}

describe('an element TeX set as a paragraph of its own', () => {
  it('keeps its rows', () => {
    expect(keptRows(unitOf(all))).toEqual(['1'])
  })
  it('keeps them where a glyph of it has no partner on B', () => {
    expect(keptRows(unitOf(all.map((a) => (a === 8 ? -1 : a))))).toEqual(['1'])
  })
  it('is not judged where none of its glyphs has one', () => {
    expect(keptRows(unitOf(all.map((a) => (a >= 6 && a < 12 ? -1 : a))))).toEqual([])
  })
})
