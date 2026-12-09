// A member laid in a frame (Part.frames: a unit TeX set turned, docs/PDF-READER.md §18.113) draws everything it draws on the
// page through the frame's turn: its lines, the boxes round its groups' runs and the lines under them (Laid.boxes, Laid.rules),
// each where the same member laid level in the frame's own coordinates draws it, turned onto the page (lay/entry.ts turnedOf);
// and its extent holds its boxes. A framed caption's frame was drawn in the frame's coordinates: off the page. Laid through
// layPage over hand-made parts. Words of our own.
import type { Part, Placed, Row } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { layPage } from '../../src/lay/entry.ts'
import { rulesFor } from '../../src/rules-for.ts'
import type { Laid, Metrics, OnLine, Rows } from '../../src/types.ts'

const metrics: Metrics = {
  ready: () => true,
  advance: (_f, size, t) => (size * [...t].length) / 2,
  ink: (_f, size, t) => [0.7 * size, 0.2 * size, (size * [...t].length) / 2],
}
const id = 'c'.repeat(64)
/** a caption of two lines in its frame's coordinates (x 100 to 220, baselines -300 and -312), its group `3` framed (`\fbox`) and
 *  its group `4` underlined (`\uline`) */
const cap: Placed = {
  ord: 3,
  kind: 'caption',
  text: id,
  lead: 12,
  style: { role: 'serif', size: 10, design: 'NimbusRomNo9L-Regu' },
  align: 'j',
  lines: [
    [1, 0, 100, 220, -300, -293, -302, 100, 220, 0, 10],
    [1, 0, 100, 160, -312, -305, -314, 100, 220, 0, 10],
  ],
  room: { below: 30 },
  els: [],
  spans: [
    ['3', { cmd: 'fbox', box: { left: 3.4, right: 3.4, up: 10.4, down: 5.4, pad: [3.4, 3.4], rule: [0.4, 0] } }],
    ['4', { cmd: 'uline', rules: [[2.69, 0.4]] }],
  ],
}
const row: Row = {
  id,
  ok: true,
  by: 'test',
  content: [
    { t: 'text', s: 'Les étapes du ' },
    { t: 'span', id: '3', content: [{ t: 'text', s: 'deuxième' }] },
    { t: 'text', s: ' passage de la ' },
    { t: 'span', id: '4', content: [{ t: 'text', s: 'série' }] },
    { t: 'text', s: '.' },
  ],
}
const rows: Rows = { get: (k) => (k === id ? row : undefined), done: true }
const paper = { faces: { fonts: [['NimbusRomNo9L-Regu', 100]] as [string, number][] } }
const layOf = (part: Part): Laid => {
  const m = layPage(part, rows, rulesFor('fr'), metrics).members[0]!
  expect(m.state).toBe('laid')
  return m
}
const level = (): Laid => layOf({ format: 1, page: 1, paper, flows: [[cap]] })
const framed = (dir: [number, number]): Laid =>
  layOf({ format: 1, page: 1, paper, flows: [], frames: [{ dir, flows: [[cap]] }] })

/** a drawn rectangle's four corners on the page as the painter draws it: about its line's origin (`at`) along its direction
 *  where it has one (reader compose/paint.ts), else where it stands */
const corners = (r: OnLine): [number, number][] => {
  const pts: [number, number][] = [
    [r.x0, r.y0],
    [r.x1, r.y0],
    [r.x1, r.y1],
    [r.x0, r.y1],
  ]
  if (!r.dir) return pts
  const [ux, uy] = r.dir
  const [ox, oy] = r.at
  return pts.map(([x, y]) => [ox + (x - ox) * ux - (y - oy) * uy, oy + (x - ox) * uy + (y - oy) * ux])
}
/** a point of the frame of direction (ux, uy) on the page (Part.frames: the frame's (x, y) is the page's (ux x - uy y, uy x + ux y)) */
const turn = ([ux, uy]: [number, number], [x, y]: [number, number]): [number, number] => [
  ux * x - uy * y,
  uy * x + ux * y,
]
const r6 = (v: number) => Math.round(v * 1e6) / 1e6
const same = (a: [number, number][], b: [number, number][]) =>
  expect(a.map(([x, y]) => [r6(x), r6(y)])).toEqual(b.map(([x, y]) => [r6(x), r6(y)]))
/** whether a box holds a point (to a millionth) */
const holds = (e: readonly number[], [x, y]: [number, number]) =>
  x >= e[0]! - 1e-6 && x <= e[2]! + 1e-6 && y >= e[1]! - 1e-6 && y <= e[3]! + 1e-6

const S30 = Math.sin(Math.PI / 6),
  C30 = Math.cos(Math.PI / 6)
describe('a member laid in a frame draws its boxes and its rules on the page through the turn, as its lines', () => {
  for (const [name, dir] of [
    ['a quarter turn (a sideways caption)', [0, 1]],
    ['a turn of 30° (\\rotatebox{30})', [C30, S30]],
  ] as [string, [number, number]][]) {
    it(`${name}: its lines from their origins turned (as before)`, () => {
      const L = level(),
        F = framed(dir)
      expect(F.lines.map(([y, x0]) => [r6(x0), r6(y)])).toEqual(
        L.lines.map(([y, x0]) => turn(dir, [x0, y]).map(r6) as [number, number]),
      )
    })
    it(`${name}: the frame round a group's run where the member laid level draws it, turned onto the page`, () => {
      const L = level(),
        F = framed(dir)
      expect(L.boxes?.length).toBe(1)
      expect(F.boxes?.length).toBe(1)
      same(
        corners(F.boxes![0]!),
        corners(L.boxes![0]!).map((p) => turn(dir, p)),
      )
      // (a quarter turn's frame here is the page's x 300 up, y 100 to 220: the frame on the page, x 0 to 612, y 0 to 792)
      if (dir[0] === 0) for (const p of corners(F.boxes![0]!)) expect(holds([0, 0, 612, 792], p)).toBe(true)
    })
    it(`${name}: the line under a group's run where the member laid level draws it, turned onto the page`, () => {
      const L = level(),
        F = framed(dir)
      expect(L.rules?.length).toBe(1)
      expect(F.rules?.length).toBe(1)
      same(
        corners(F.rules![0]!),
        corners(L.rules![0]!).map((p) => turn(dir, p)),
      )
      if (dir[0] === 0) for (const p of corners(F.rules![0]!)) expect(holds([0, 0, 612, 792], p)).toBe(true)
    })
  }
  for (const [name, dir] of [
    ['a quarter turn', [0, 1]],
    ['a turn of 30°', [C30, S30]],
  ] as [string, [number, number]][])
    it(`${name}: its extent holds its frame and its line turned, each in the extent of the line it is drawn on`, () => {
      const F = framed(dir)
      for (const r of [F.boxes![0]!, F.rules![0]!]) {
        for (const p of corners(r)) expect(holds(F.extent!, p)).toBe(true)
        const i = F.lines.findIndex(([y, x0]) => r.at[0] === x0 && r.at[1] === y)
        expect(i).toBeGreaterThanOrEqual(0)
        for (const p of corners(r)) expect(holds(F.lineExtents![i]!, p)).toBe(true)
      }
    })
})
