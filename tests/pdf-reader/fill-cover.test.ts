import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { pageInk } from '@readarxiv/engine'
import { pathOf } from '../../packages/engine/src/ink-args.ts'

// What an opaque fill covers whole is decided by the same test whatever the fill's size; only its cost depends on the path. A
// fill's edges are prepared once and a glyph's test reads only the edges that can decide it (ink.ts fillRegion), so that a figure
// whose fill has a few hundred thousand path numbers over a few thousand glyphs is read whole, not capped at STEPS_MAX: a vector
// figure's page of 2611.26863v1, whose every unit was left unplaced (PDF-READER §18.98)

type Op = [number, unknown[]]
type Matrix = [number, number, number, number, number, number]
const list = (ops: Op[]) => ({ fnArray: ops.map((o) => o[0]), argsArray: ops.map((o) => o[1]) })
const g = (unicode: string, width = 500) => ({ unicode, width, isSpace: false, fontChar: unicode, vmetric: null })
const FONTS: Record<string, unknown> = {
  f1: { name: 'ABCDEF+CMR10', fontMatrix: [0.001, 0, 0, 0.001, 0, 0], ascent: 0.7, descent: -0.2, isType3Font: false, vertical: false },
}
const commonObjs = { get: (id: string) => { if (!(id in FONTS)) throw new Error(`no object ${id}`); return FONTS[id] } }
const text = (tm: number[], ...shown: Op[]): Op[] => [[OPS.beginText, []], [OPS.setFont, ['f1', 10]], [OPS.setTextMatrix, [tm]], ...shown, [OPS.endText, []]]
const show = (...glyphs: unknown[]): Op => [OPS.showText, [glyphs]]

describe('a fill of a few hundred thousand path numbers over a few thousand glyphs is read whole, its covered glyphs unseen', () => {
  // (a ring: an outer polygon of 60,000 corners on a circle of radius 279.63 and an inner one of 40,000 on a circle of radius 120.41, both
  // anticlockwise, about (300, 300): 300,002 path numbers. Under the nonzero rule the inner disc winds twice and is covered; under
  // the even-odd rule it is a hole. A box an edge passes through is not covered under either. Glyphs: rows of 96, each 6 across from x = 10, its band from y - 2 to y + 7, every 10 up from
  // y = 12; a glyph is covered where its box lies inside the region, read here from the circles: the inscribed polygons, their corners
  // held in 32 bits, lie within 1e-4 of them, and no glyph's box comes within 1e-3 of a circle (stated below))
  const C = 300, R_OUT = 279.63, R_IN = 120.41
  const ring = (n: number, r: number): number[] => {
    const d: number[] = []
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n
      d.push(k === 0 ? 0 : 1, C + r * Math.cos(a), C + r * Math.sin(a))
    }
    d.push(4)
    return d
  }
  const data = [...ring(60_000, R_OUT), ...ring(40_000, R_IN)]
  const fill = (op: number): Op => [OPS.constructPath, [op, [Float32Array.from(data)], Float32Array.from([C - R_OUT, C - R_OUT, C + R_OUT, C + R_OUT])]]
  const rows: Op[] = []
  const boxes: [number, number, number, number][] = []
  for (let y = 12; y < 600; y += 10) {
    rows.push(...text([1, 0, 0, 1, 10, y], show(...Array.from({ length: 96 }, () => g('a', 600)))))
    for (let k = 0; k < 96; k++) boxes.push([10 + 6 * k, y - 2, 16 + 6 * k, y + 7])
  }
  /** a box's nearest and farthest distances from the centre */
  const near = ([x0, y0, x1, y1]: number[]) => Math.hypot(Math.max(x0! - C, 0, C - x1!), Math.max(y0! - C, 0, C - y1!))
  const far = ([x0, y0, x1, y1]: number[]) => Math.hypot(Math.max(Math.abs(x0! - C), Math.abs(x1! - C)), Math.max(Math.abs(y0! - C), Math.abs(y1! - C)))
  const read = (op: number) => {
    const page = pageInk(OPS, list([...rows, fill(op)]), commonObjs, { rotate: 0, turned: true, indices: true })
    return { capped: page.capped, glyphs: page.glyphs.length, unseen: page.glyphs.flatMap((x, i) => (x.unseen ? [i] : [])) }
  }
  it('no glyph box comes within 1e-3 of either circle: each is read from the circles alone', () => {
    const close = (r: number) => boxes.filter((b) => Math.abs(near(b) - r) < 1e-3 || Math.abs(far(b) - r) < 1e-3)
    expect(boxes.length).toBe(5664)
    expect([...close(R_OUT), ...close(R_IN)]).toEqual([])
  })
  it('the nonzero rule: every box inside the outer circle is covered, the inner disc\'s too (it winds twice), but those the inner circle passes through', () => {
    const want = boxes.flatMap((b, i) => (far(b) < R_OUT && (near(b) > R_IN || far(b) < R_IN) ? [i] : []))
    const r = read(OPS.fill)
    expect(r.capped).toBe(false)
    expect(r.glyphs).toBe(5664)
    expect(want.length).toBe(3832)
    expect(r.unseen).toEqual(want)
  })
  it('the even-odd rule: the inner disc is a hole, its boxes and those across its circle shown', () => {
    const want = boxes.flatMap((b, i) => (far(b) < R_OUT && near(b) > R_IN ? [i] : []))
    const r = read(OPS.eoFill)
    expect(r.capped).toBe(false)
    expect(r.glyphs).toBe(5664)
    expect(want.length).toBe(3135)
    expect(r.unseen).toEqual(want)
  })
})

// ---- the reference: ink.ts's holdsWhole as it was at 3fe720ced, verbatim, the test a fill's prepared region is held to answer
// for answer

function inside(t: [number, number], p: number, q: number): boolean {
  if (p === 0) return q >= 0
  const r = q / p
  if (p < 0) {
    if (r > t[1]) return false
    if (r > t[0]) t[0] = r
  } else {
    if (r < t[0]) return false
    if (r < t[1]) t[1] = r
  }
  return true
}
function entersBox(ax: number, ay: number, bx: number, by: number, x0: number, y0: number, x1: number, y1: number): boolean {
  const dx = bx - ax,
    dy = by - ay
  const t: [number, number] = [0, 1]
  if (!inside(t, -dx, ax - x0) || !inside(t, dx, x1 - ax) || !inside(t, -dy, ay - y0) || !inside(t, dy, y1 - ay))
    return false
  const mid = (t[0] + t[1]) / 2,
    mx = ax + mid * dx,
    my = ay + mid * dy
  return mx > x0 && mx < x1 && my > y0 && my < y1
}
const finite = (...xs: number[]): boolean => xs.every(Number.isFinite)
function holdsWhole(m: Matrix, path: unknown, evenOdd: boolean, x0: number, y0: number, x1: number, y1: number): boolean {
  const data = pathOf(path)
  if (!data || !(x1 > x0 && y1 > y0)) return false
  const cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2
  let wind = 0
  const cross = (ax: number, ay: number, bx: number, by: number): void => {
    if ((ay <= cy && by > cy) || (by <= cy && ay > cy)) {
      if (ax + ((cy - ay) / (by - ay)) * (bx - ax) > cx) wind += by > ay ? 1 : -1
    }
  }
  const X = (px: number, py: number): number => m[0] * px + m[2] * py + m[4],
    Y = (px: number, py: number): number => m[1] * px + m[3] * py + m[5]
  let px = Number.NaN,
    py = Number.NaN,
    sx = Number.NaN,
    sy = Number.NaN,
    open = false
  const edge = (ax: number, ay: number, bx: number, by: number): boolean => {
    if (entersBox(ax, ay, bx, by, x0, y0, x1, y1)) return false
    cross(ax, ay, bx, by)
    return true
  }
  const close = (): boolean => !open || (px === sx && py === sy) || edge(px, py, sx, sy)
  for (let i = 0; i < data.length; ) {
    const o = data.at(i++)
    if (o === 0) {
      if (!close()) return false
      px = sx = X(data.at(i), data.at(i + 1))
      py = sy = Y(data.at(i), data.at(i + 1))
      if (!finite(px, py)) return false
      open = true
      i += 2
    } else if (o === 1) {
      const qx = X(data.at(i), data.at(i + 1)),
        qy = Y(data.at(i), data.at(i + 1))
      if (!open || !finite(qx, qy) || !edge(px, py, qx, qy)) return false
      px = qx
      py = qy
      i += 2
    } else if (o === 2 || o === 3) {
      const n = o === 2 ? 6 : 4
      let bx0 = px,
        by0 = py,
        bx1 = px,
        by1 = py,
        ex = px,
        ey = py
      for (let q = 0; q < n; q += 2) {
        ex = X(data.at(i + q), data.at(i + q + 1))
        ey = Y(data.at(i + q), data.at(i + q + 1))
        if (!finite(ex, ey)) return false
        bx0 = Math.min(bx0, ex)
        by0 = Math.min(by0, ey)
        bx1 = Math.max(bx1, ex)
        by1 = Math.max(by1, ey)
      }
      if (!open || (bx0 < x1 && bx1 > x0 && by0 < y1 && by1 > y0)) return false
      cross(px, py, ex, ey)
      px = ex
      py = ey
      i += n
    } else if (o === 4) {
      if (!close()) return false
      px = sx
      py = sy
    } else return false
  }
  if (!close()) return false
  return evenOdd ? wind % 2 !== 0 : wind !== 0
}

// ---- generated fills: each fill's region asked of many boxes, the reference's answer the one wanted

/** mulberry32: a seeded generator, the cases the same on every run */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const SEED = 20261207

describe('a fill\'s prepared region answers as holdsWhole did, box for box (generated fills, seed 20261207)', () => {
  const rnd = seeded(SEED)
  const between = (a: number, b: number) => a + (b - a) * rnd()
  const int = (a: number, b: number) => Math.floor(between(a, b + 1))
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!
  /** a closed polygon's subpath from its corners */
  const poly = (pts: number[][]): number[] => [...pts.flatMap((p, k) => [k === 0 ? 0 : 1, p[0]!, p[1]!]), 4]
  const circle = (cx: number, cy: number, r: number, n: number, turn = 1, r2 = r): number[][] =>
    Array.from({ length: n }, (_, k) => {
      const a = (turn * 2 * Math.PI * k) / n, rr = k % 2 ? r2 : r
      return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)]
    })
  /** a rounded rectangle, its corners cubics (2) or quadratics (3) */
  const rounded = (x0: number, y0: number, x1: number, y1: number, r: number, quad: boolean): number[] => {
    const k = 0.5523 * r
    const c = (ax: number, ay: number, bx: number, by: number, ex: number, ey: number) => (quad ? [3, ax, ay, ex, ey] : [2, ax, ay, bx, by, ex, ey])
    return [
      0, x0 + r, y0, 1, x1 - r, y0, ...c(x1 - r + k, y0, x1, y0 + r - k, x1, y0 + r),
      1, x1, y1 - r, ...c(x1, y1 - r + k, x1 - r + k, y1, x1 - r, y1),
      1, x0 + r, y1, ...c(x0 + r - k, y1, x0, y1 - r + k, x0, y1 - r),
      1, x0, y0 + r, ...c(x0, y0 + r - k, x0 + r - k, y0, x0 + r, y0), 4,
    ]
  }
  /** a staircase on whole numbers from (0, 0) to (64, 64) and back along the axes: its edges level and upright, on the grid's
   *  rows' and columns' boundaries where the prepared grid's cells are whole numbers across */
  const stairs = (steps: number): number[] => {
    const d = [0, 0, 0]
    let x = 0, y = 0
    const h = 64 / steps
    for (let k = 0; k < steps; k++) {
      x += h
      d.push(1, x, y)
      y += h
      d.push(1, x, y)
    }
    d.push(1, 0, 64, 4)
    return d
  }
  /** the kinds of fill: [name, its path's numbers] */
  const kinds: [string, () => number[]][] = [
    ['convex', () => poly(circle(between(40, 160), between(40, 160), between(5, 60), int(3, 400), pick([1, -1])))],
    ['convex, many corners', () => poly(circle(100, 100, between(20, 90), int(2_000, 6_000), pick([1, -1])))],
    ['concave (a star)', () => poly(circle(100, 100, between(40, 90), 2 * int(3, 300), 1, between(5, 35)))],
    ['self-crossing', () => poly(Array.from({ length: int(3, 300) }, () => [between(0, 200), between(0, 200)]))],
    ['self-crossing, many corners', () => poly(Array.from({ length: int(1_000, 3_000) }, () => [between(0, 200), between(0, 200)]))],
    ['with a hole, its turn the same or the other', () => [...poly(circle(100, 100, 90, int(50, 3_000))), ...poly(circle(between(80, 120), between(80, 120), between(10, 50), int(4, 2_000), pick([1, -1])))]],
    ['curves (cubics or quadratics)', () => rounded(between(0, 80), between(0, 80), between(100, 200), between(100, 200), between(1, 20), rnd() < 0.5)],
    ['curves, many', () => Array.from({ length: int(200, 600) }, () => rounded(between(0, 100), between(0, 100), between(100, 200), between(100, 200), between(0.5, 10), rnd() < 0.5)).flat()],
    ['degenerate edges (repeated points, spikes of no area, empty subpaths, closings twice)', () => {
      const d: number[] = []
      for (let s = int(1, 40); s > 0; s--) {
        const x = int(0, 200), y = int(0, 200)
        d.push(0, x, y)
        for (let k = int(0, 30); k > 0; k--) {
          const r = rnd()
          if (r < 0.2) d.push(1, x, y)
          else if (r < 0.4) d.push(1, int(0, 200), y, 1, x, y)
          else if (r < 0.5) d.push(4)
          else d.push(1, int(0, 200), int(0, 200))
        }
        if (rnd() < 0.5) d.push(4, 4)
      }
      return d
    }],
    ['edges on the rows\' boundaries (a staircase on whole numbers)', () => stairs(pick([16, 32, 64, 256, 512]))],
    ['far from the origin', () => poly(circle(1e7 + between(0, 100), -3e6, between(5, 60), int(3, 3_000)))],
    ['of no reading (a coordinate of no number, a line before a move, an unknown code, numbers cut short)', () => pick([
      [0, 10, 10, 1, Number.NaN, 20, 1, 30, 30, 4],
      [1, 10, 10, 1, 50, 50, 1, 10, 50, 4],
      [0, 10, 10, 1, 90, 10, 7, 1, 90, 90, 4],
      [0, 10, 10, 1, 90, 10, 1, 90],
      [0, 10, 10, 2, 50, 0, 90, 0],
      [3, 10, 10, 50, 50, 4],
    ])],
  ]
  const matrices: Matrix[] = [
    [1, 0, 0, 1, 0, 0],
    [2, 0, 0, 2, 10, -5],
    [0, 1, -1, 0, 200, 0],
    [1, 0, 0, -1, 0, 200],
    [Math.cos(0.3), Math.sin(0.3), -Math.sin(0.3), Math.cos(0.3), 20, -10],
    [1, 0, 0.25, 1, 0, 0],
  ]
  /** the boxes a fill is asked of: anywhere about its numbers' box; snapped to its corners' coordinates (a side on an edge, a
   *  corner on a corner); small and large; of no width or no height */
  const boxesFor = (m: Matrix, d: number[]): number[][] => {
    const xs: number[] = [], ys: number[] = []
    for (let i = 0; i < d.length; ) {
      const o = d[i++]!, n = o === 0 || o === 1 ? 2 : o === 2 ? 6 : o === 3 ? 4 : 0
      for (let q = 0; q < n; q += 2) {
        const x = d[i + q]!, y = d[i + q + 1]!
        if (Number.isFinite(x) && Number.isFinite(y)) {
          xs.push(m[0] * x + m[2] * y + m[4])
          ys.push(m[1] * x + m[3] * y + m[5])
        }
      }
      i += n
    }
    if (!xs.length) return [[0, 0, 10, 10]]
    let X0 = Infinity, X1 = -Infinity, Y0 = Infinity, Y1 = -Infinity
    for (const x of xs) { X0 = Math.min(X0, x); X1 = Math.max(X1, x) }
    for (const y of ys) { Y0 = Math.min(Y0, y); Y1 = Math.max(Y1, y) }
    const W = X1 - X0 || 1, H = Y1 - Y0 || 1
    const out: number[][] = []
    for (let k = 0; k < 60; k++) {
      const w = pick([W / 200, W / 40, W / 10, W / 2]) * between(0.2, 1), h = pick([H / 200, H / 40, H / 10, H / 2]) * between(0.2, 1)
      const r = rnd()
      let x0: number, y0: number
      if (r < 0.4) { x0 = between(X0 - W / 10, X1); y0 = between(Y0 - H / 10, Y1) }
      else { const j = int(0, xs.length - 1); x0 = xs[j]! - (rnd() < 0.5 ? 0 : w); y0 = ys[j]! - (rnd() < 0.5 ? 0 : h) }
      if (r > 0.9) out.push([x0, y0, x0, y0 + h])
      else if (r > 0.85) { const j = int(0, xs.length - 1); out.push([xs[j]!, ys[j]!, xs[int(0, xs.length - 1)]!, ys[int(0, ys.length - 1)]!]) }
      else out.push([x0, y0, x0 + w, y0 + h])
    }
    // (whole numbers, on a staircase's own coordinates and the grid's boundaries)
    for (let k = 0; k < 20; k++) { const x = int(-2, 66), y = int(-2, 66); out.push([x, y, x + int(1, 4), y + int(1, 4)]) }
    return out
  }
  it('every case answers as the reference: the counts stated', async () => {
    const { fillRegion } = await import('../../packages/engine/src/ink.ts')
    let cases = 0, held = 0, fills = 0
    const wrong: string[] = []
    for (const [name, make] of kinds)
      for (let n = 0; n < 12; n++) {
        const d = make(), m = pick(matrices), evenOdd = rnd() < 0.5
        const path = rnd() < 0.5 ? Float32Array.from(d) : d
        const region = fillRegion(m, path, evenOdd)
        fills++
        for (const b of boxesFor(m, d)) {
          const want = holdsWhole(m, path, evenOdd, b[0]!, b[1]!, b[2]!, b[3]!)
          const got = region.holds(b[0]!, b[1]!, b[2]!, b[3]!)
          cases++
          if (want) held++
          if (got !== want && wrong.length < 5) wrong.push(`${name} (${evenOdd ? 'even-odd' : 'nonzero'}) [${b.join(', ')}]: ${got}, wanted ${want}`)
        }
      }
    expect(wrong).toEqual([])
    expect({ fills, cases }).toEqual({ fills: 144, cases: 11520 })
    expect(held).toBe(1510)
  })
})
