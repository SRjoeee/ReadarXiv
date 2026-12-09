// Laid.extent (link previews, docs/PDF-READER.md §20; the design's L12: on the right pane a crop is what the translation draws):
// the union of everything a laid member draws on its page as the painter draws it, each run's ink box (its face's ink over and
// under the baseline at its size, raised where it is raised, from its x to its last advance or its ink's right, whichever is
// further; slanted where oblique) and each crop's placed box (its source moved and scaled onto its line, as paint.ts places it);
// a turned line's along its direction. A member not laid, or laid with nothing on the page, has none. Parts made by hand.
import type { El, Link, OutPiece, Part, Placed, Row } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { layPage } from '../../src/lay/entry.ts'
import { extentOf } from '../../src/lay/extent.ts'
import { rulesFor } from '../../src/rules-for.ts'
import type { Item, Laid, Metrics, Rows } from '../../src/types.ts'

// (half a size an advance, ink 0.7 of the size over and 0.2 under, its right at its advance)
const metrics: Metrics = {
  ready: () => true,
  advance: (_f, size, t) => (size * [...t].length) / 2,
  ink: (_f, size, t) => [0.7 * size, 0.2 * size, (size * [...t].length) / 2],
}
type Box = [number, number, number, number]
const inside = (a: Box, b: Box) =>
  a[0] >= b[0] - 1e-9 && a[1] >= b[1] - 1e-9 && a[2] <= b[2] + 1e-9 && a[3] <= b[3] + 1e-9
/** what the painter draws of an upright item, as this test reads it apart from the code (paint.ts svgOf and placeOf) */
const drawnBox = (it: Item, y: number): Box => {
  if ('src' in it) {
    const [, x0, y0, x1, y1, base] = it.src
    return [it.x, y + (y0 - base) * it.k, it.x + (x1 - x0) * it.k, y + (y1 - base) * it.k]
  }
  const n = [...it.s].length
  const last = it.dx?.length ? it.dx[it.dx.length - 1]! + metrics.advance(it.face, it.size, [...it.s].at(-1)!) : 0
  const w = it.dx?.length ? last + (it.track ?? 0) : metrics.advance(it.face, it.size, it.s) + (it.track ?? 0) * n
  const r = it.rise ?? 0
  // (its ink, raised, and its line's band at its size: 0.75 over the baseline, 0.22 under, a Latin line's)
  return [
    it.x,
    Math.min(y + r - 0.2 * it.size, y - 0.22 * it.size),
    it.x + w,
    Math.max(y + r + 0.7 * it.size, y + 0.75 * it.size),
  ]
}
const laid = (lines: Laid['lines'], o: Partial<Laid> = {}): Laid => ({
  ord: 0,
  page: 1,
  state: 'laid',
  off: 1,
  lines,
  lit: { left: [], right: [], own: [] },
  ...o,
})
const run = (s: string, x: number, o: Partial<Extract<Item, { face: string }>> = {}): Item => ({
  s,
  x,
  face: '400 100px "axt-nimbus-roman"',
  size: 10,
  ...o,
})

describe('extentOf: the union of what a laid member draws on its page', () => {
  it('a run: from its x to its advance, its ink over and under the baseline', () => {
    const e = extentOf(laid([[700, 72, 112, [run('Wort', 72)]]]), metrics)!
    expect([e[0], e[2]]).toEqual([72, 92])
    expect(e[1]).toBeCloseTo(697.8, 9)
    expect(e[3]).toBeCloseTo(707.5, 9)
  })
  it('a raised run stands raised; a run of its own places (dx) ends at its last character’s advance; tracking widens it', () => {
    const e = extentOf(
      laid([
        [700, 72, 200, [run('a', 72, { rise: 3.6 })]],
        [688, 72, 200, [run('abc', 72, { dx: [0, 10, 30] }), run('xy', 120, { track: 1 })]],
      ]),
      metrics,
    )!
    expect(e[3]).toBeCloseTo(700 + 3.6 + 7, 9)
    expect(e[2]).toBeCloseTo(120 + 10 + 2, 9)
    // (dx: its last character 30 from x, its own advance 5 after it)
    const one = extentOf(laid([[688, 72, 200, [run('abc', 72, { dx: [0, 10, 30] })]]]), metrics)!
    expect(one[2]).toBeCloseTo(72 + 35, 9)
  })
  it('a crop: its source moved and scaled onto its line, as the painter places it', () => {
    const crop: Item = { s: 'x²', x: 100, src: [1, 150, 698, 170, 712, 700], k: 0.9, piece: '5' }
    expect(extentOf(laid([[690, 72, 200, [crop]]]), metrics)).toEqual([
      100,
      690 - 2 * 0.9,
      100 + 20 * 0.9,
      690 + 12 * 0.9,
    ])
  })
  it('an oblique run reaches right by its slant over the baseline', () => {
    const [, , x1] = extentOf(laid([[700, 72, 112, [run('Wort', 72, { skew: 1 })]]]), metrics)!
    expect(x1).toBeGreaterThan(92)
    expect(x1).toBeCloseTo(92 + 7 * Math.tan((12 * Math.PI) / 180), 6)
  })
  it('a turned line (dir): its runs along it from the line’s origin, their ink across it', () => {
    // (a quarter turn up: along the page's y, ink across to the left (over) and right (under) of the baseline at x 300)
    const e = extentOf(laid([[100, 300, 320, [run('Wort', 300, { dir: [0, 1] })]]]), metrics)!
    expect(e[0]).toBeCloseTo(300 - 7.5, 9)
    expect(e[2]).toBeCloseTo(300 + 2.2, 9)
    expect(e[1]).toBeCloseTo(100, 9)
    expect(e[3]).toBeCloseTo(120, 9)
  })
  it('holds its lines whole: a line set at its size reaches the face’s ascent and descent, whatever its ink (the lead’s look at a crop that cut a caption’s descenders)', () => {
    // (ink that stops on the baseline and under the x-height: the line's own band still holds it, 0.75 of the size over its
    // baseline and 0.22 under, as the typesetter sets a Latin line; a CJK run its em box)
    const flat: Metrics = { ...metrics, ink: (_f, size, t) => [0.4 * size, 0, (size * [...t].length) / 2] }
    const e = extentOf(laid([[700, 72, 112, [run('ace', 72)]]]), flat)!
    expect(e[1]).toBeCloseTo(700 - 0.22 * 10, 9)
    expect(e[3]).toBeCloseTo(700 + 0.75 * 10, 9)
    // (ink past the band still counts: a tall glyph)
    const tall: Metrics = { ...metrics, ink: (_f, size, t) => [1.2 * size, 0.5 * size, (size * [...t].length) / 2] }
    const f = extentOf(laid([[700, 72, 112, [run('ace', 72)]]]), tall)!
    expect(f[1]).toBeCloseTo(695, 9)
    expect(f[3]).toBeCloseTo(712, 9)
  })
  it('a member not laid, or laid with no line on the page, has none', () => {
    expect(extentOf(laid([[700, 72, 112, [run('Wort', 72)]]], { state: 'none' }), metrics)).toBeUndefined()
    expect(extentOf(laid([]), metrics)).toBeUndefined()
  })
})

// ---------------------------------------------------------------- through layPage
const rules = rulesFor('de')
const id = 'a'.repeat(64)
const member = (o: Partial<Placed> = {}): Placed => ({
  ord: 0,
  kind: 'para',
  text: id,
  lead: 12,
  style: { role: 'serif', size: 10, design: 'NimbusRomNo9L-Regu' },
  align: 'j',
  lines: [
    [1, 0, 72, 300, 700, 707, 698, 72, 300, 0, 10],
    [1, 0, 72, 200, 688, 695, 686, 72, 300, 0, 10],
  ],
  room: { below: 20, next: 24 },
  ...o,
})
const part = (ms: Placed[], links?: Link[]): Part => ({
  format: 1,
  page: 1,
  paper: { faces: { fonts: [['NimbusRomNo9L-Regu', 100]] } },
  flows: [ms],
  ...(links ? { links } : {}),
})
const rowsOf = (list: Row[], done = false): Rows => {
  const by = new Map(list.map((r) => [r.id, r]))
  return { get: (k) => by.get(k), done }
}
const row = (content: OutPiece[], rid = id): Row => ({ id: rid, ok: true, by: 'test', content })
const cite: [string, El] = ['5', { kind: 'cite', ink: [[1, 150, 698, 170, 707, 700]] }]

describe('layPage states each laid member’s extent', () => {
  it('every item a laid member draws lies inside its extent, and the extent is their union', () => {
    const p = layPage(
      part([member({ els: [cite] })]),
      rowsOf([
        row([
          { t: 'text', s: 'Ein Satz mit ' },
          { t: 'el', id: '5' },
          { t: 'text', s: ' darin, der weiter und weiter läuft, bis die Zeile bricht und noch eine kommt.' },
        ]),
      ]),
      rules,
      metrics,
    )
    const [m] = p.members
    expect(m!.state).toBe('laid')
    expect(m!.lines.some(([, , , items]) => items.some((it) => 'src' in it))).toBe(true)
    const e = m!.extent!
    expect(e).toBeDefined()
    const boxes = m!.lines.flatMap(([y, , , items]) =>
      items.filter((it) => !('s' in it && /^\s*$/.test(it.s) && !('src' in it))).map((it) => drawnBox(it, y)),
    )
    for (const b of boxes) expect(inside(b, e)).toBe(true)
    // (each edge is some item's)
    expect(Math.min(...boxes.map((b) => b[0]))).toBeCloseTo(e[0], 9)
    expect(Math.min(...boxes.map((b) => b[1]))).toBeCloseTo(e[1], 9)
    expect(Math.max(...boxes.map((b) => b[2]))).toBeCloseTo(e[2], 9)
    expect(Math.max(...boxes.map((b) => b[3]))).toBeCloseTo(e[3], 9)
  })
  it('each laid line’s extent, in its lines’ order: what that line draws, edge for edge; the member’s extent their union (a preview’s seam reads a line by its own)', () => {
    const p = layPage(
      part([member({ els: [cite] })]),
      rowsOf([
        row([
          { t: 'text', s: 'Ein Satz mit ' },
          { t: 'el', id: '5' },
          { t: 'text', s: ' darin, der weiter und weiter läuft, bis die Zeile bricht und noch eine kommt.' },
        ]),
      ]),
      rules,
      metrics,
    )
    const [m] = p.members
    const le = m!.lineExtents!
    expect(m!.lines.length).toBeGreaterThan(1)
    expect(le.length).toBe(m!.lines.length)
    m!.lines.forEach(([y, , , items], i) => {
      const boxes = items
        .filter((it) => !('s' in it && /^\s*$/.test(it.s) && !('src' in it)))
        .map((it) => drawnBox(it, y))
      const b = le[i]!
      expect(Math.min(...boxes.map((x) => x[1]))).toBeCloseTo(b[1], 9)
      expect(Math.max(...boxes.map((x) => x[3]))).toBeCloseTo(b[3], 9)
      expect(Math.min(...boxes.map((x) => x[0]))).toBeCloseTo(b[0], 9)
      expect(Math.max(...boxes.map((x) => x[2]))).toBeCloseTo(b[2], 9)
    })
    const e = m!.extent!
    expect(Math.min(...le.map((b) => b![1]))).toBeCloseTo(e[1], 9)
    expect(Math.max(...le.map((b) => b![3]))).toBeCloseTo(e[3], 9)
  })
  it('a box it draws round a group (SpanAt.box: a frame, a fill) lies inside its extent and inside the extent of the line it is drawn on (a framed last line: the frame’s rule under the line’s band)', () => {
    // (\fbox at 10 pt: \fboxsep 3 and its rule 0.4 on every side, 0.34 em; the group on the second line, at baseline 688: its
    // frame reaches the run's ink (0.2 em under the baseline) and 0.34 em under that, past the line's band (0.22 em under it).
    // #740's probe: at 10 pt the band's foot 685.8, the frame's 682.6)
    const box = {
      left: 3.4,
      right: 3.4,
      up: 10.4,
      down: 5.4,
      pad: [3.4, 3.4] as [number, number],
      rule: [0.4, 0] as [number, number],
    }
    const p = layPage(
      part([member({ els: [], spans: [['3', { cmd: 'fbox', box }]] })]),
      rowsOf([
        row([
          { t: 'text', s: 'Ein Satz, der weiter und weiter läuft, bis die Zeile bricht, und dann ' },
          { t: 'span', id: '3', content: [{ t: 'text', s: 'rot' }] },
          { t: 'text', s: '.' },
        ]),
      ]),
      rules,
      metrics,
    )
    const [m] = p.members
    expect(m!.state).toBe('laid')
    const boxes = m!.boxes ?? []
    expect(boxes.length).toBe(1)
    const b = boxes[0]!
    const drawn: Box = [b.x0, b.y0, b.x1, b.y1]
    // (the line it is drawn on: the one whose baseline its frame stands across, in its across)
    const i = m!.lines.findIndex(([y, x0, x1]) => b.y0 < y && y < b.y1 && b.x0 < x1 && b.x1 > x0)
    expect(i).toBe(m!.lines.length - 1)
    expect(m!.lines[i]![0]).toBe(688)
    expect(b.y0).toBeCloseTo(688 - 0.2 * m!.fit!.size - (3.4 / 10) * m!.fit!.size, 9)
    // (its foot first, the edge a preview cut it at)
    expect(m!.extent![1]).toBeLessThanOrEqual(b.y0 + 1e-9)
    expect(m!.lineExtents![i]![1]).toBeLessThanOrEqual(b.y0 + 1e-9)
    expect(inside(drawn, m!.extent!)).toBe(true)
    expect(inside(drawn, m!.lineExtents![i]!)).toBe(true)
    // (the line before it draws no box: its own extent is its items' alone, the frame of the line after it none of its)
    expect(m!.lineExtents![i - 1]![1]).toBeCloseTo(m!.lines[i - 1]![0] - 0.22 * m!.fit!.size, 9)
  })
  it('a line TeX drew under a group (SpanAt.rules: ulem’s, at its depth) lies inside its extent and inside the extent of the line it is drawn on, past the line’s band', () => {
    // (\uline at 10 pt: ulem's \ULdepth, the depth of `(j`, its line's middle 2.69 under the baseline and 0.4 thick: its foot
    // 0.289 em under the baseline, past the line's band (0.22 em under it) and the run's ink (0.2 em). The group on the second
    // line, at baseline 688)
    const p = layPage(
      part([member({ els: [], spans: [['3', { cmd: 'uline', rules: [[2.69, 0.4]] }]] })]),
      rowsOf([
        row([
          { t: 'text', s: 'Ein Satz, der weiter und weiter läuft, bis die Zeile bricht, und dann ' },
          { t: 'span', id: '3', content: [{ t: 'text', s: 'rot' }] },
          { t: 'text', s: '.' },
        ]),
      ]),
      rules,
      metrics,
    )
    const [m] = p.members
    expect(m!.state).toBe('laid')
    const size = m!.fit!.size
    const rs = m!.rules ?? []
    expect(rs.length).toBe(1)
    const r = rs[0]!
    const drawn: Box = [r.x0, r.y0, r.x1, r.y1]
    // (the line it is drawn on: the one whose origin it states)
    const i = m!.lines.findIndex(([y, x0]) => r.at[0] === x0 && r.at[1] === y)
    expect(i).toBe(m!.lines.length - 1)
    expect(m!.lines[i]![0]).toBe(688)
    expect(r.y0).toBeCloseTo(688 - 0.289 * size, 9)
    expect(r.y0).toBeLessThan(688 - 0.22 * size)
    // (its foot first, the edge a preview cut it at)
    expect(m!.extent![1]).toBeLessThanOrEqual(r.y0 + 1e-9)
    expect(m!.lineExtents![i]![1]).toBeLessThanOrEqual(r.y0 + 1e-9)
    expect(inside(drawn, m!.extent!)).toBe(true)
    expect(inside(drawn, m!.lineExtents![i]!)).toBe(true)
    // (the line before it draws no rule: its own extent is its items' alone)
    expect(m!.lineExtents![i - 1]![1]).toBeCloseTo(m!.lines[i - 1]![0] - 0.22 * size, 9)
  })
  it('a member not laid has no extent (its rows ended without its own; a page that waits)', () => {
    expect(layPage(part([member()]), rowsOf([], true), rules, metrics).members[0]!.extent).toBeUndefined()
    expect(layPage(part([member()]), rowsOf([]), rules, metrics).members[0]!.extent).toBeUndefined()
  })
})
