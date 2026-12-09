// Laid.extent: what a laid member draws on its page, as one box (the link previews: on the right pane a preview's crop is the
// translation's own extent, never only the original's box; docs/PDF-READER.md §20). The union, PDF units, of
// each item as the reader's painter draws it (packages/reader compose/paint.ts):
// - a run: from its x to its last advance (its characters' own places `dx` where it has them, the last one's advance after it),
//   its tracking after each character, or to its ink's right where that is further; over and under its baseline by its ink at
//   its size (Metrics.ink), raised by its `rise`, and its line whole: the band the typesetter sets a line in at the run's size
//   (emit/sentences.ts tokenBand: a Latin run's ascent and descent, a CJK run's em box), wherever its ink stops (a crop round a
//   caption cut its last line's descenders where the ink alone was read); an oblique run (`skew`) slanted about its baseline by
//   the painter's 12°;
// - a crop: its source's box moved and scaled onto its line, its base on the line's baseline (paint.ts placeOf);
// - a box drawn round a group's run (Laid.boxes: a fill, a frame), as it is stated for the painter (emit/display.ts
//   displayBoxes, its reach over and under its baseline breaker/break.ts boxRuns', the one statement the line's spacing reads
//   too): the line's whose origin it states (OnLine `at`: the line's x0 and baseline, exactly as `lines` states them, through a
//   frame's turn too); a frame round a line's last word reaches under its band by the run's ink and TeX's room under it
//   (#740's probe: a framed second line at baseline 688, its band's foot 685.8, the frame's 682.6);
// - a line drawn under or through a group's run (Laid.rules: an underline, a stroke), as it is stated for the painter
//   (emit/display.ts displayRules), by the same statement as a box: the line's whose origin it states; ulem's underline, at the
//   depth of `(j` (its foot 0.289 em under the baseline at 10 pt), reaches under the band (0.22 em);
// - a line set along a direction (`dir`: a turned figure text, a frame's line): each of those from the line's origin along it,
//   its ink across it, the page's box of the turned corners; a frame's line's boxes and rules the same (their `dir`).
// None for a member not laid, or laid with no item on the page.
import type { Box } from '@readarxiv/format'
import { CJK } from '../breaker/script.ts'
import { tokenBand } from '../emit/sentences.ts'
import type { Item, Laid, Metrics, OnLine } from '../types.ts'

/** the painter's slant of an oblique run (reader compose/paint.ts OBLIQUE_DEG) */
const OBLIQUE = Math.tan((12 * Math.PI) / 180)

type Run = Extract<Item, { face: string }>
type Crop = Extract<Item, { src: unknown }>

/** a run's box along its line and across it, from its line's origin: [a0, b0, a1, b1] (a along, b over the baseline) */
function runFrame(it: Run, lx: number, metrics: Metrics): [number, number, number, number] {
  const chars = [...it.s]
  const track = it.track ?? 0
  const w = it.dx?.length
    ? it.dx[it.dx.length - 1]! + metrics.advance(it.face, it.size, chars.at(-1) ?? '') + track
    : metrics.advance(it.face, it.size, it.s) + track * chars.length
  const [up, down, right] = metrics.ink(it.face, it.size, it.s)
  const rise = it.rise ?? 0
  const a0 = it.x - lx
  let lo = a0,
    hi = a0 + Math.max(w, right)
  if (it.skew) {
    lo -= down * OBLIQUE
    hi += up * OBLIQUE
  }
  // (its line's band at its size, unraised, with its ink)
  const band = tokenBand({ cls: CJK.test(it.s) ? 'cjk' : 'latin' }, { f: it.size }, 0)
  return [lo, Math.min(rise - down, band.bottom), hi, Math.max(rise + up, band.top)]
}

/** a box of the frame of direction (ux, uy) on the page: its four corners turned (paint.ts onPage) */
function onPage([ux, uy]: readonly [number, number], b: readonly number[]): Box {
  const c = [
    [b[0]!, b[1]!],
    [b[2]!, b[1]!],
    [b[0]!, b[3]!],
    [b[2]!, b[3]!],
  ].map(([x, y]) => [ux * x! - uy * y!, uy * x! + ux * y!] as const)
  return [
    Math.min(...c.map((q) => q[0])),
    Math.min(...c.map((q) => q[1])),
    Math.max(...c.map((q) => q[0])),
    Math.max(...c.map((q) => q[1])),
  ]
}

/** a crop's placed box on the page (paint.ts placeOf's map of its source) */
function cropBox(it: Crop, y: number, lx: number): Box {
  const [, x0, y0, x1, y1, base] = it.src
  const k = it.k
  if (!it.dir) return [it.x, y + (y0 - base) * k, it.x + (x1 - x0) * k, y + (y1 - base) * k]
  const [ux, uy] = it.dir
  const fx = ux * lx + uy * y + (it.x - lx),
    fy = -uy * lx + ux * y
  const ox = fx - x0 * k,
    oy = fy - base * k
  const cx = ux * ox - uy * oy,
    cy = uy * ox + ux * oy
  const s = onPage(it.dir, [x0, y0, x1, y1])
  return [k * s[0] + cx, k * s[1] + cy, k * s[2] + cx, k * s[3] + cy]
}

/** a box stated from a line's origin (lx, y), [a0, b0, a1, b1] along the line and across it, on the page: level, where it
 *  stands; along a direction, the page's box of its corners (along it by a, across it (its left, (-uy, ux)) by b) */
function alongBox(lx: number, y: number, [a0, b0, a1, b1]: Box, dir: readonly [number, number] | undefined): Box {
  if (!dir) return [lx + a0, y + b0, lx + a1, y + b1]
  const [ux, uy] = dir
  const pts = [
    [a0, b0],
    [a1, b0],
    [a0, b1],
    [a1, b1],
  ].map(([a, b]) => [lx + a! * ux - b! * uy, y + a! * uy + b! * ux] as const)
  return [
    Math.min(...pts.map((p) => p[0])),
    Math.min(...pts.map((p) => p[1])),
    Math.max(...pts.map((p) => p[0])),
    Math.max(...pts.map((p) => p[1])),
  ]
}

/** each item's drawn box on the page (a run of white space draws nothing and is none) */
function itemBox(it: Item, y: number, lx: number, metrics: Metrics): Box | null {
  if ('src' in it) return cropBox(it, y, lx)
  if (!it.s.trim()) return null
  return alongBox(lx, y, runFrame(it, lx, metrics), it.dir)
}

/** what a line draws beside its runs (OnLine: a box, a rule) on the page: where it stands, or along its line's direction from
 *  the line's origin, which it states (`at`) */
const onLineBox = (r: OnLine): Box =>
  r.dir
    ? alongBox(r.at[0], r.at[1], [r.x0 - r.at[0], r.y0 - r.at[1], r.x1 - r.at[0], r.y1 - r.at[1]], r.dir)
    : [r.x0, r.y0, r.x1, r.y1]

const union = (e: Box | null, b: Box): Box =>
  e ? [Math.min(e[0], b[0]), Math.min(e[1], b[1]), Math.max(e[2], b[2]), Math.max(e[3], b[3])] : b

/** each laid line's extent on its page, in its member's `lines` order (null: the line draws nothing), or none (not laid): what
 *  a preview's seam reads of the lines at a page's or a column's break, where the member's one box spans both of its parts */
export function lineExtentsOf(m: Laid, metrics: Metrics): (Box | null)[] | undefined {
  if (m.state !== 'laid') return undefined
  return m.lines.map(([y, lx, , items]) => {
    let e: Box | null = null
    for (const it of items) {
      const b = itemBox(it, y, lx, metrics)
      if (b) e = union(e, b)
    }
    // (each box and each rule drawn on this line: the one whose origin it states)
    for (const r of [...(m.boxes ?? []), ...(m.rules ?? [])])
      if (r.at[0] === lx && r.at[1] === y) e = union(e, onLineBox(r))
    return e
  })
}

/** a laid member's extent on its page, or none (not laid, nothing drawn): its lines' extents' union */
export function extentOf(m: Laid, metrics: Metrics): Box | undefined {
  let e: Box | null = null
  for (const b of lineExtentsOf(m, metrics) ?? []) if (b) e = union(e, b)
  return e ?? undefined
}

/** each laid member with its extent and its lines' extents stated (a member it states none of as it was) */
export function withExtents(members: readonly Laid[], metrics: Metrics): Laid[] {
  return members.map((m) => {
    const lineExtents = lineExtentsOf(m, metrics)
    let extent: Box | null = null
    for (const b of lineExtents ?? []) if (b) extent = union(extent, b)
    return extent && lineExtents ? { ...m, extent, lineExtents } : m
  })
}
