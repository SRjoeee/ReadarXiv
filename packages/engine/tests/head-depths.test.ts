// The head's depths (docs/PDF-READER.md §6.3): a title set at two places is one unit, and its depth is its first place's. The
// head states the depth of each place whose command is not the unit's, so that the reader's contents list each at its own level.
import { type Head, read, type Unit, unitId } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { align } from '../src/align/align.ts'
import { bundle } from '../src/bundle/bundle.ts'
import { type Instrument, type InstrumentUnit, ownersOf, ROLE } from '../src/instrument.ts'
import type { AddOn } from '../src/wrap/wrap.ts'
import { docOf } from './helpers/doc.ts'
import { locate } from './helpers/locate.ts'

/** a unit of its own line: its words, and a heading's depth (none: a \paragraph's); `nowhere`, its glyphs are not known for its */
type Line = [kind: 'heading' | 'para', words: string, depth?: number, nowhere?: 'nowhere']

/** the head and the units of a page that sets these, a line each in this order */
function bundled(lines: Line[]): { head: Head; units: Unit[] } {
  const B = docOf([{ lines: lines.map(([, s]) => s) }])
  const units = lines.map(([kind, s, depth]): InstrumentUnit => {
    const content = [{ t: 'text' as const, s }]
    return { id: unitId(kind, content), kind, content, ...(depth === undefined ? {} : { depth }) }
  })
  const ins: Instrument = {
    ink: B,
    units,
    glyphs: B.pages.map((pg) => {
      const O = ownersOf(pg.glyphs.length)
      pg.glyphs.forEach((g, j) => {
        if (lines[g.n]?.[3]) return
        O.unit[j] = g.n
        O.role[j] = ROLE.text
      })
      return O
    }),
    boxes: B.pages.map((pg) => ownersOf(pg.kinds.length)),
    tex: {},
    made: { compiler: 'pdflatex', tree: '2025', front: 'test' },
  }
  const located = locate(ins, B, align(B, B))
  const addOn = {
    bytes: new Uint8Array([1, 2, 3]),
    pages: new Map([[1, { ok: true }]]),
    groups: new Set(located.groups.flatMap((g) => g.glyphs.filter((x): x is string => x !== null))),
    ocgs: new Map(),
    lost: new Set(),
    stats: {},
  } as unknown as AddOn
  const paper = { id: '2501.00001', version: 1, pages: 1 }
  const objects = [...bundle({ ins, located, addOn, original: new Uint8Array(10), paper, made: 'test' })]
  const head = objects.flatMap((x) => (x.kind === 'head' ? [read('head', x.bytes, x.digest)] : []))[0] as Head
  return { head, units: objects.flatMap((x) => (x.kind === 'units' ? read('units', x.bytes, x.digest).units : [])) }
}
const TEXT: Line = ['para', 'A paragraph of ours.']

describe("the head's depths", () => {
  it('states the place of a title whose level is not the first place’s', () => {
    const { head, units } = bundled([
      ['heading', 'Experiments', 1],
      ['heading', 'Setup', 3],
      TEXT,
      ['heading', 'Setup', 2],
    ])
    expect(units.filter((u) => u.kind === 'heading').map((u) => u.depth)).toEqual([1, 3])
    expect(head.outline?.map(([ord]) => ord)).toEqual([0, 1, 3])
    expect(head.depths).toEqual([[3, 2]])
  })
  it('states the level of a later section whose title first stood at a paragraph’s head, which has none', () => {
    const { head, units } = bundled([
      ['heading', 'Datasets'],
      TEXT,
      ['heading', 'Datasets', 2],
      ['heading', 'Datasets'],
    ])
    expect(units[0]).not.toHaveProperty('depth')
    expect(head.depths).toEqual([[2, 2]])
  })
  it('states that a later place has no level, where the title was first a section’s', () => {
    const { head } = bundled([['heading', 'Proof of Theorem 1', 1], TEXT, ['heading', 'Proof of Theorem 1']])
    expect(head.depths).toEqual([[2, null]])
  })
  it('states a place’s level against the one its unit has, its first place’s, where that one is located nowhere', () => {
    const { head, units } = bundled([
      ['heading', 'Setup', 2, 'nowhere'],
      ['heading', 'Experiments', 1],
      TEXT,
      ['heading', 'Setup', 1],
    ])
    expect(units[0]?.depth).toBe(2)
    expect(head.outline?.map(([ord]) => ord)).toEqual([1, 3])
    expect(head.depths).toEqual([[3, 1]])
  })
  it('states nothing where every place has its unit’s level: the head is, byte for byte, the one of before', () => {
    const { head } = bundled([
      ['heading', 'Experiments', 1],
      ['heading', 'Setup', 2],
      TEXT,
      ['heading', 'Setup', 2],
      ['heading', 'Seeds'],
      ['heading', 'Seeds'],
    ])
    expect(head.outline).toHaveLength(5)
    expect(head).not.toHaveProperty('depths')
  })
})
