// The bundle of a few units set on a page of their own, for the tests of what a part states of a member (written-names.test.ts,
// and tests/typeset/name-words.test.ts outside the packages): the units, the lines of a page (docOf's) and each line's owner go
// through locate and bundle as a prepare's back half takes them.
import { type Piece, read, unitId } from '@readarxiv/format'
import { align } from '../../src/align/align.ts'
import { bundle } from '../../src/bundle/bundle.ts'
import { type Instrument, type InstrumentUnit, ownersOf, ROLE } from '../../src/instrument.ts'
import type { AddOn } from '../../src/wrap/wrap.ts'
import { docOf, type PageSpec } from './doc.ts'
import { locate } from './locate.ts'

export const text = (s: string) => ({ t: 'text' as const, s })
export const unitOf = (kind: string, content: string | Piece[], more: Partial<InstrumentUnit> = {}): InstrumentUnit => {
  const pieces = typeof content === 'string' ? [text(content)] : content
  return { id: unitId(kind, pieces), kind, content: pieces, ...more }
}
/** a line's owner: its unit, its role there, its piece's id where it is an element's */
type Own = [unit: number, role?: number, piece?: number]
/** the bundle of `units` over the lines given (docOf's: one after the other down the page), each line its owner's: the parts'
 *  members, the kinds of the units asked of a translator, and the head. `boxes`: the page's painted boxes (docOf's), each the
 *  first unit's own ink (a rule TeX drew under its text) */
export function bundled(
  units: InstrumentUnit[],
  lines: (string | { text: string; x: number; y: number })[],
  owners: Own[],
  boxes: PageSpec['boxes'] = [],
) {
  const B = docOf([{ lines, boxes }])
  const ins: Instrument = {
    ink: B,
    units,
    glyphs: B.pages.map((pg) => {
      const O = ownersOf(pg.glyphs.length)
      pg.glyphs.forEach((g, j) => {
        const [u, role = ROLE.text, piece = -1] = owners[g.n] ?? [-1, ROLE.none]
        O.unit[j] = u
        O.role[j] = role
        O.piece[j] = piece
      })
      return O
    }),
    boxes: B.pages.map((pg) => {
      const O = ownersOf(pg.kinds.length)
      boxes.forEach((_, j) => {
        O.unit[j] = 0
        O.role[j] = ROLE.text
      })
      return O
    }),
    tex: {},
    made: { compiler: 'pdflatex', tree: '2025', front: 'test' },
  }
  const L = locate(ins, B, align(B, B))
  const addOn = {
    bytes: new Uint8Array([1, 2, 3]),
    pages: new Map([[1, { ok: true }]]),
    groups: new Set(L.groups.flatMap((g) => g.glyphs.filter((x): x is string => x !== null))),
    ocgs: new Map(),
    lost: new Set(),
    stats: {},
  } as unknown as AddOn
  const objects = [
    ...bundle({
      ins,
      located: L,
      addOn,
      original: new Uint8Array(10),
      paper: { id: '2501.00001', version: 1, pages: 1 },
      made: 'test',
    }),
  ]
  const members = objects.flatMap((x) => (x.kind === 'part' ? read('part', x.bytes, x.digest).flows.flat() : []))
  return {
    members: members.map((m) => ({ kind: m.kind, of: m.of, text: m.text, plain: m.plain, ord: m.ord })),
    asked: objects.flatMap((x) =>
      x.kind === 'units' ? read('units', x.bytes, x.digest).units.map((u) => u.kind) : [],
    ),
    head: objects.flatMap((x) => (x.kind === 'head' ? [x.head] : []))[0]!,
  }
}
/** the bundle of units each set whole on a line of its own */
export const each = (units: InstrumentUnit[]) =>
  bundled(
    units,
    units.map((u) => (u.content[0] as { s: string }).s),
    units.map((_, i) => [i]),
  )
