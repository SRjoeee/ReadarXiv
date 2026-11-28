// Where a kept panel may be and how large or small it may be (link previews' kept panel, docs/PDF-READER.md §20.7: one plain
// limit each way on its size, its place its natural behaviour). Pure: rectangles and scales in, a place or a scale out.
// - ONE rule for its place, whoever moves it (a drag, the arrows, a zoom, its rim) and again when the reader's window is resized:
//   whole inside the reader's window, KEEP_EDGE from its sides and foot, under the toolbar (KEEP_TOP). Nothing else moves it.
//   Larger than the room (a window smaller than the panel at its least), its top-right corner stays inside: the ×'s.
// - Its size (a scale of the page it is cut from, 1 = 100 %) goes both ways about the one it opened at (its default): from the
//   least (the smaller of the default and the scale at which its shorter side is LEAST_SIDE) to the most (the smaller of
//   KEPT_MOST and the scale at which it fits that rule's room): its image always whole, nothing scrolling inside it.
// - A gesture meets a slight resistance over the last SOFT (in log scale) before either bound, a quarter of its speed at the
//   bound, and stops there; no bounce. Under reduced motion it simply stops.

/** the arrows' step; under the toolbar (its 44 px and 8); the window's margin, px [approved, P5 app.js:803-814; P8 app.js:1147] */
export const KEEP_STEP = 16
export const KEEP_TOP = 52
export const KEEP_EDGE = 8
/** a kept panel's padding round its image, px (a crop's own, place.ts CROP_PAD) [approved, P8 style.css:226] */
export const PANEL_PAD = 10
/** a kept panel's most: 300 % of the page's own size [approved, P8 app.js:20 ZMAX] */
export const KEPT_MOST = 3
/** a kept panel's least: where its shorter side, its padding included, is this many px (the × and the chip never meet, and the
 *  image is still an image) [approved, P9 app.js:1180 MIN_SIDE] */
export const LEAST_SIDE = 96
/** a key's step, the panes' own tenth (panes.ts zoomBy's 1.1) [approved, P8 app.js:20 STEP] */
export const KEPT_STEP = 1.1
/** a wheel's gesture has ended after this long with no event; the chip stays this long after a gesture's end; the chip wakes
 *  when the pointer comes this near it; the last stretch before a bound, in log scale; a size within this share of the one it
 *  opened at is the opening size [approved, P8 app.js:27, 1144, 1180] */
export const SETTLE_MS = 150
export const CHIP_AFTER_MS = 1200
export const WAKE_PX = 28
export const SOFT = Math.log(1.15)
export const INERT = 1.004
/** a key's step and the chip's return, ms: the layer's quick tempo and its once-only one [approved, P8 style.css:62] */
export const STEP_MS = 120
export const RESET_MS = 240

export interface Size {
  width: number
  height: number
}

/** THE rule for where a kept panel of `width` x `height` asked to stand at `left`, `top` (the window's px) may stand; wider or
 *  taller than the room, its right edge and its top inside (the × at its top-right always in reach) */
export function placeKept(
  b: { left: number; top: number; width: number; height: number },
  area: Size,
): { left: number; top: number } {
  return {
    left: Math.min(area.width - b.width - KEEP_EDGE, Math.max(KEEP_EDGE, b.left)),
    top: Math.max(KEEP_TOP, Math.min(area.height - b.height - KEEP_EDGE, b.top)),
  }
}

/** a kept panel's least: the scale at which its image's shorter side (`extent` CSS px at scale 1) and its padding are
 *  LEAST_SIDE; `s0`, the scale it opened at, where that is smaller still (a note's strip already under it) */
export function leastScale(o: { s0: number; extent: Size }): number {
  return Math.min(o.s0, (LEAST_SIDE - 2 * PANEL_PAD) / Math.min(o.extent.width, o.extent.height))
}

/** a kept panel's most: the smaller of KEPT_MOST and the scale at which its image (`extent` CSS px at scale 1, `segs` segments,
 *  each rounded up to a whole pixel) and its padding fit the rule's room; never less than `floor` (the scale it opened at when it
 *  is kept, its least when the reader's window is resized) */
export function mostScale(o: { floor: number; extent: Size; segs: number; area: Size }): number {
  const w = o.area.width - 2 * KEEP_EDGE - 2 * PANEL_PAD - o.segs,
    h = o.area.height - KEEP_TOP - KEEP_EDGE - 2 * PANEL_PAD - o.segs
  const fit = Math.min(w / o.extent.width, h / o.extent.height)
  return Math.max(o.floor, Math.min(KEPT_MOST, fit))
}

/** where a panel at `left`, `top` (`from`, its image's size and padding) stands once a drag on its rim's `edge` (n, s, e, w, nw,
 *  ne, sw, se) asks `to`: the opposite corner held, or the opposite edge's midpoint (before the one rule) */
export function resizeAbout(o: { edge: string; left: number; top: number; from: Size; to: Size }): {
  left: number
  top: number
} {
  const dw = o.from.width - o.to.width,
    dh = o.from.height - o.to.height
  return {
    left: o.edge.includes('w') ? o.left + dw : o.edge.includes('e') ? o.left : o.left + dw / 2,
    top: o.edge.includes('n') ? o.top + dh : o.edge.includes('s') ? o.top : o.top + dh / 2,
  }
}

/** the scale a drag on its rim's `edge` by (dx, dy) asks of a panel whose image is `img` at scale `s`: the change the pointer asks
 *  along each axis it drags, the larger of the two at a corner (one scale: its proportions kept), before the bounds */
export function rimScale(o: { edge: string; s: number; img: Size; dx: number; dy: number }): number {
  const e = o.edge
  const kx = e.includes('e')
    ? (o.img.width + o.dx) / o.img.width
    : e.includes('w')
      ? (o.img.width - o.dx) / o.img.width
      : null
  const ky = e.includes('s')
    ? (o.img.height + o.dy) / o.img.height
    : e.includes('n')
      ? (o.img.height - o.dy) / o.img.height
      : null
  const big = (k: number) => Math.abs(Math.log(Math.max(k, 1e-3)))
  const k = kx === null ? (ky ?? 1) : ky === null ? kx : big(kx) >= big(ky) ? kx : ky
  return o.s * Math.max(k, 1e-3)
}

/** the scale a gesture's factor `f` takes a panel at `s` to, between `lo` and `hi`: slowed over the last SOFT before a bound */
export function softScale(o: { s: number; f: number; lo: number; hi: number; reduced: boolean }): number {
  const lo = Math.log(o.lo),
    hi = Math.log(o.hi),
    u = Math.log(o.s)
  let d = Math.log(o.f)
  if (!o.reduced) d *= Math.min(1, Math.max(0.25, (d > 0 ? hi - u : u - lo) / SOFT))
  // (a bound itself, not its logarithm's round trip)
  return u + d >= hi ? o.hi : u + d <= lo ? o.lo : Math.exp(u + d)
}

/** where a panel at `left`, `top` stands once its image goes `from` -> `to` about the pointer: the pointer's place in the image
 *  stays under the pointer (before the one rule) */
export function zoomAbout(o: { left: number; top: number; pointer: { x: number; y: number }; from: Size; to: Size }): {
  left: number
  top: number
} {
  const rx = o.pointer.x - (o.left + PANEL_PAD),
    ry = o.pointer.y - (o.top + PANEL_PAD)
  return {
    left: o.pointer.x - PANEL_PAD - rx * (o.to.width / o.from.width),
    top: o.pointer.y - PANEL_PAD - ry * (o.to.height / o.from.height),
  }
}

/** the layer's curve, cubic-bezier(0.2, 0, 0, 1) (styles.ts --axt-pv-ease), for the motions a script drives: y at x */
export function ease(x: number): number {
  const bx = (t: number) => 3 * 0.2 * t * (1 - t) ** 2 + t ** 3,
    by = (t: number) => 3 * t * t * (1 - t) + t ** 3
  let lo = 0,
    hi = 1
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2
    if (bx(m) < x) lo = m
    else hi = m
  }
  return by((lo + hi) / 2)
}
