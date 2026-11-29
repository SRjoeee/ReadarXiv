// An element's ink is never switched off unless it is drawn (lay/read.ts readingsOf, unit/elements.ts U.render, lay/entry.ts
// groupsOn): an element the part does not state kept where it stands (no El.keep) has its ink in its member's element group,
// which the Page turns off on a page where any element of the member is drawn anew there. A held line (KEPT: a stretch of the
// original's that stays) on the same baseline as the element's own line, before it: the reading gave the element the held line
// by its baseline alone, the first on the tie, and resolved it `kept`, its ink "staying" while its group went off with its
// neighbour's crop: the formula's glyphs erased and drawn nowhere, a translated sentence with holes where its symbols stood.
// On hand-made members, a measurer of fixed widths.
import type { Part, Placed, Row } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { rectOf } from '../../src/lay/adapt.ts'
import { layPage } from '../../src/lay/entry.ts'
import { paperOf, readMember, type RowUnit } from '../../src/lay/read.ts'
import { rulesFor } from '../../src/rules-for.ts'
import type { Metrics, Rows } from '../../src/types.ts'
import type { V0Piece } from '../../src/unit/breaks.ts'

const metrics: Metrics = {
  ready: () => true,
  advance: (_f, size, t) => (size * [...t].length) / 2,
  ink: () => [0.7, 0.2, 0],
}
const rules = rulesFor('de')
const id = 'a'.repeat(64)
/** a paragraph of three lines: on its first baseline a held stretch of the original's (KEPT, x 60-84) and, after it, its own
 *  line (x 90-290) holding formula `2`; under them a line holding formula `1`. The part states neither formula kept */
const member = (o: Partial<Placed> = {}): Placed => ({
  ord: 0,
  kind: 'para',
  text: id,
  lead: 12,
  style: { role: 'serif', size: 10, design: 'NimbusRomNo9L-Regu' },
  align: 'j',
  lines: [
    [1, 0, 60, 84, 675.5, 683, 672, 60, 290, 1, 10],
    [1, 0, 90, 290, 675.5, 683, 672, 60, 290, 0, 10],
    [1, 0, 60, 290, 663.5, 671, 660, 60, 290, 0, 10],
  ],
  els: [
    ['1', { kind: 'other', ink: [[1, 100, 660, 130, 671, 663.5]], copy: 'x' }],
    ['2', { kind: 'other', ink: [[1, 120, 672, 150, 683, 675.5]], copy: 'W' }],
  ],
  room: { below: 20, next: 24 },
  ...o,
})
const part = (m: Placed): Part => ({
  format: 1,
  page: 1,
  paper: { faces: { fonts: [['NimbusRomNo9L-Regu', 100]] }, bases: 1 },
  flows: [[m]],
})
const row: Row = {
  id,
  ok: true,
  by: 'test',
  content: [
    { t: 'text', s: 'Jeder Kern nimmt ' },
    { t: 'el', id: '2' },
    { t: 'text', s: ' als Eingabe, wobei ' },
    { t: 'el', id: '1' },
    { t: 'text', s: ' gilt, und so weiter.' },
  ],
}
const rows: Rows = { get: (k) => (k === id ? row : undefined), done: true }

describe('an element on its own line beside a held stretch on the same baseline', () => {
  it('is drawn where the Page turns its element group off: every element of ink there a crop of it', () => {
    const p = layPage(part(member()), rows, rules, metrics)
    const [laid] = p.members
    expect(laid!.state).toBe('laid')
    expect(laid!.off & 2).toBe(2)
    // (a crop names its piece of the row: formula 2 the row's piece 1, formula 1 its piece 3)
    const drawn = new Set(laid!.lines.flatMap((l) => l[3]).flatMap((it) => ('piece' in it ? [it.piece] : [])))
    expect([...drawn].sort()).toEqual(['1', '3'])
  })
  it('stands on its own line, the one across its ink, not on the held stretch the baseline ties it to', () => {
    const m = member()
    const pieces = [
      { t: 'text', tr: true, s: 'Jeder Kern nimmt ' },
      { t: 'ph', src: '$W$', k: 2 },
      { t: 'text', tr: true, s: ' als Eingabe.' },
    ] as V0Piece[]
    const r = readMember({
      m,
      unit: { kind: 'para', state: 'whole', pieces } as RowUnit,
      rects: m.lines.map((l) => rectOf(l, m)),
      to: 'de',
      P: rules.set as never,
      paper: { ...paperOf([['NimbusRomNo9L-Regu', 100]], 'de', null), bases: true },
      labels: null,
      relabels: false,
      shown: Number.POSITIVE_INFINITY,
    })
    expect(r.resolutions.get(1)?.mode).toBe('crop')
  })
  it('stays where it stands where the part states it kept there (El.keep, its ink in no group), the held line’s', () => {
    // (the engine's statement, locate/facts-pass.ts: an element whose own line is the held one, its ink never erased)
    const m = member({
      els: [
        ['1', { kind: 'other', ink: [[1, 100, 660, 130, 671, 663.5]], copy: 'x' }],
        ['2', { kind: 'other', ink: [[1, 64, 672, 80, 683, 675.5]], copy: 'b', keep: 1 }],
      ],
    })
    const p = layPage(part(m), rows, rules, metrics)
    const drawn = new Set(p.members[0]!.lines.flatMap((l) => l[3]).flatMap((it) => ('piece' in it ? [it.piece] : [])))
    expect([...drawn]).toEqual(['3'])
  })
})
