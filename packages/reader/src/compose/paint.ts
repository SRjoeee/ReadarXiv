// A laid page painted over its page view: the SVG painter (a <text> a line at its baseline, a <tspan>
// a run of one face at its own place, an oblique run skewed about its baseline, a line set turned turned about its origin), drawn
// from `Page` alone; and the crops, each element's (or label's) own ink cut from the crop render of the page it stands on and
// drawn where its item stands, darkened into the page so that paint order cannot change a pixel. A crop is cut
// by its own ink as TeX set it (its item's `ink`, the part's boxes) and its antialiased edge, a device pixel of the render it is
// cut from round it, clear of every other piece's ink and its edge (the Page's `inks`): the crop render shows every element
// and label of the page, so a source cut whole carries their ink (2610.21312v1-zh p5 t58: line 2's glyph tops left as dots),
// and a margin fixed in points is no antialiased edge at every zoom (a 1x screen's at 100 %: a device pixel 0.75 pt). A member laid
// across a page break may carry an element of one page onto a line of the other (its Ink's page): that crop is cut from its own
// page's render, where its ink is (2608.16117v1-de t11's p3 element on p4's line).
//
// The painting is in the page's own units (an SVG viewBox of the page, a canvas over the page's frame), so that a zoom scales it
// by CSS with the page view's own canvas, and nothing of it is made again at a scale (the crops are drawn again only where the
// page view is: `cropsFor`).
import type { PageViewport, PDFPageProxy } from 'pdfjs-dist'
import type { DetailArea, OptionalContentConfig } from '../stack/stack.ts'
import type { Faces } from './faces.ts'
import type { Ink, Item, OnLine, Page } from './page.ts'

const SVG = 'http://www.w3.org/2000/svg'
const n2 = (v: number) => Math.round(v * 100) / 100
/** a run's size and tracking to 1e-4: each multiplies along its run (a size rounded to 0.01 drew a word of 40 points 0.02 points
 *  off the layout's), where a place rounded to 0.01 is that far off once */
const n4 = (v: number) => Math.round(v * 1e4) / 1e4
/** an oblique run's slant, degrees (a face's own where the table names none) */
const OBLIQUE_DEG = 12

/** the page's frame: its view box [x0, y0, x1, y1] in PDF units, from its viewport (the page's own, whatever its turn) */
function frameOf(vp: PageViewport): [number, number, number, number] {
  return vp.viewBox as [number, number, number, number]
}

/** how far the page is turned (its /Rotate, as its viewport shows it): 0, 90, 180 or 270 */
const turnOf = (vp: PageViewport): number => (((vp.rotation ?? 0) % 360) + 360) % 360
/** the page's viewport as it would be unturned, at the same scale: what the overlay's drawing (its SVG, its crops, its links) is
 *  made in, turned then with the page as PDF.js turns its layers (the sheet's `[data-axt-turn]`: a
 *  page turned a quarter has its translation drawn turned with it, as the original's content is) */
export const uprightOf = (vp: PageViewport): PageViewport => (turnOf(vp) ? vp.clone({ rotation: 0 }) : vp)
/** an element of the overlay drawn in the page's own frame, marked to be turned with the page (none where it is not turned) */
export function turned<E extends Element>(el: E, vp: PageViewport): E {
  const t = turnOf(vp)
  if (t) el.setAttribute('data-axt-turn', String(t))
  return el
}

const isCrop = (i: Item): i is Extract<Item, { src: Ink }> => 'src' in i

/** the share of its size a run's face is drawn at: the face string's own size at 100 px (FaceId: a face's size correction,
 *  Source Han Serif K's 95.9px; served.ts parseFont), 1 for a face of a host's table, which names none */
export const faceScale = (id: string): number => {
  const px = /(?:^|\s)([\d.]+)px\s/.exec(id)?.[1]
  const v = px === undefined ? Number.NaN : Number(px) / 100
  return Number.isFinite(v) && v > 0 ? v : 1
}

/** the page's laid members' lines as one SVG, in the page's own units (viewBox): drawn, never read (out of selection and of the
 *  accessibility tree: the text layer holds the words). In the target's language (`lang`, its tag), whatever the page's
 *  interface is: a browser picks a face's glyphs and its fallbacks by it (docs/PDF-READER.md §18.48). Each run as the layout
 *  measured it: its face at its size with its size correction (faceScale), its tracking after each character */
export function svgOf(page: Page, vp: PageViewport, faces: Faces, lang = ''): SVGSVGElement {
  const [vx0, vy0, vx1, vy1] = frameOf(vp)
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', `0 0 ${n2(vx1 - vx0)} ${n2(vy1 - vy0)}`)
  svg.setAttribute('preserveAspectRatio', 'none')
  svg.setAttribute('aria-hidden', 'true')
  if (lang) svg.setAttribute('lang', lang)
  const Y = (y: number) => n2(vy1 - y)
  const X = (x: number) => n2(x - vx0)
  // (what is set along a direction, a figure text the original sets turned or a line laid in a frame: drawn turned about the
  // point it is stated from, the SVG's y down)
  const turnAt = (x: number, y: number, [ux, uy]: readonly [number, number]) =>
    `translate(${X(x)} ${Y(y)}) rotate(${n2((-Math.atan2(uy, ux) * 180) / Math.PI)})`
  // (a box or a rule on its line (OnLine): where it stands, or about its line's origin along the line's direction, as the
  // line's runs are)
  const onLine = (r: OnLine) =>
    r.dir
      ? { turn: turnAt(r.at[0], r.at[1], r.dir), x: (v: number) => n2(v - r.at[0]), y: (v: number) => n2(r.at[1] - v) }
      : { turn: '', x: X, y: Y }
  for (const m of page.members) {
    if (m.state !== 'laid' || !m.lines.length) continue
    const g = document.createElementNS(SVG, 'g')
    g.dataset.axtOrd = String(m.ord)
    const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`
    // (the fills TeX painted behind a group's text, each round its translation's run: drawn before the text, behind it, as TeX
    // paints its box's fill before its text)
    for (const b of m.boxes ?? []) {
      if (b.fill === undefined) continue
      const at = onLine(b)
      const r = document.createElementNS(SVG, 'rect')
      if (at.turn) r.setAttribute('transform', at.turn)
      r.setAttribute('x', String(at.x(b.x0)))
      r.setAttribute('y', String(at.y(b.y1)))
      r.setAttribute('width', String(n2(b.x1 - b.x0)))
      r.setAttribute('height', String(n2(b.y1 - b.y0)))
      r.setAttribute('fill', hex(b.fill))
      g.append(r)
    }
    for (const [y, x0, , items] of m.lines) {
      let text: SVGTextElement | null = null
      let frame = ''
      for (const it of items) {
        if (isCrop(it)) continue
        // (a run set along a direction, a figure text the original sets turned: its line's <text> turned about the line's origin,
        // the SVG's y down; the run at its place along it, its raise across it)
        const turn = it.dir ? turnAt(x0, y, it.dir) : ''
        const span = document.createElementNS(SVG, 'tspan')
        span.setAttribute('class', faces.classOf(it.face))
        if (turn) {
          span.setAttribute('x', it.dx?.length ? it.dx.map((d) => n2(it.x + d - x0)).join(' ') : String(n2(it.x - x0)))
          span.setAttribute('y', String(n2(-(it.rise ?? 0))))
        } else {
          span.setAttribute('x', it.dx?.length ? it.dx.map((d) => X(it.x + d)).join(' ') : String(X(it.x)))
          // (a superscript's raise over the line's baseline: the typesetter's Item.rise)
          span.setAttribute('y', String(Y(y + (it.rise ?? 0))))
        }
        span.setAttribute('font-size', String(n4(it.size * faceScale(it.face))))
        if (it.track) span.setAttribute('letter-spacing', String(n4(it.track)))
        if (it.fill !== undefined) span.setAttribute('fill', `#${it.fill.toString(16).padStart(6, '0')}`)
        span.textContent = it.s
        if (it.skew) {
          const t = document.createElementNS(SVG, 'text')
          const at = turn ? n2(it.x - x0) : 0
          t.setAttribute(
            'transform',
            turn
              ? `${turn} translate(${at} 0) skewX(${-OBLIQUE_DEG}) translate(${-at} 0)`
              : `translate(${X(it.x)} ${Y(y)}) skewX(${-OBLIQUE_DEG}) translate(${-X(it.x)} ${-Y(y)})`,
          )
          t.append(span)
          g.append(t)
          text = null
          continue
        }
        if (!text || frame !== turn) {
          text = document.createElementNS(SVG, 'text')
          if (turn) text.setAttribute('transform', turn)
          frame = turn
          g.append(text)
        }
        text.append(span)
      }
    }
    // (the lines TeX drew under or through a group's text, each a rectangle under its translation's run, in its text's fill)
    for (const l of m.rules ?? []) {
      const at = onLine(l)
      const r = document.createElementNS(SVG, 'rect')
      if (at.turn) r.setAttribute('transform', at.turn)
      r.setAttribute('x', String(at.x(l.x0)))
      r.setAttribute('y', String(at.y(l.y1)))
      r.setAttribute('width', String(n2(l.x1 - l.x0)))
      r.setAttribute('height', String(n4(l.y1 - l.y0)))
      if (l.fill !== undefined) r.setAttribute('fill', `#${l.fill.toString(16).padStart(6, '0')}`)
      g.append(r)
    }
    // (the frames TeX drew round a group's text: the band between the box's outer edge and its rule's width inside it, filled as
    // TeX's four rules are)
    for (const b of m.boxes ?? []) {
      if (!b.rule) continue
      const [t, colour] = b.rule
      const { turn, x, y } = onLine(b)
      const p = document.createElementNS(SVG, 'path')
      if (turn) p.setAttribute('transform', turn)
      const out = `M${x(b.x0)} ${y(b.y1)}H${x(b.x1)}V${y(b.y0)}H${x(b.x0)}Z`
      const inn = `M${x(b.x0 + t)} ${y(b.y1 - t)}H${x(b.x1 - t)}V${y(b.y0 + t)}H${x(b.x0 + t)}Z`
      p.setAttribute('d', out + inn)
      p.setAttribute('fill-rule', 'evenodd')
      p.setAttribute('fill', hex(colour))
      g.append(p)
    }
    svg.append(g)
  }
  return svg
}

type Rect = [number, number, number, number]
const meet = (a: Rect, b: Rect): Rect | null => {
  const x0 = Math.max(a[0], b[0]),
    y0 = Math.max(a[1], b[1]),
    x1 = Math.min(a[2], b[2]),
    y1 = Math.min(a[3], b[3])
  return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null
}
const inside = (a: Rect, b: Rect) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3]
/** rectangle `r` less rectangle `n`: what of `r` stands left, right, under and over `n`, each a rectangle of its own */
function less(r: Rect, n: Rect): Rect[] {
  const m = meet(r, n)
  if (!m) return [r]
  const out: Rect[] = []
  if (m[0] > r[0]) out.push([r[0], r[1], m[0], r[3]])
  if (m[2] < r[2]) out.push([m[2], r[1], r[2], r[3]])
  if (m[1] > r[1]) out.push([m[0], r[1], m[2], m[1]])
  if (m[3] < r[3]) out.push([m[0], m[3], m[2], r[3]])
  return out
}

/** a box of the frame of direction (ux, uy) on the page: the box of its four corners turned by the direction about the page's
 *  origin (a frame's (x, y) is the page's (ux x - uy y, uy x + ux y), docs/PDF-READER.md §18.113) */
const onPage = ([ux, uy]: readonly [number, number], b: readonly number[]): Rect => {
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

/**
 * A crop item's source on its page (PDF units [x0, y0, x1, y1]), its own ink there, and the map of the page from its source to
 * where it is drawn (`to`): its source's base on its line's baseline (`y`), from its place along the line, scaled by `k`. An item
 * of a line laid in a frame (`dir`, a unit TeX set turned: its line stated from its origin on the page, `lx`, `y`) states its
 * source and ink in its frame: the map there is the same move and scale, which the turn carries onto the page as a move turned
 * and the same scale, so the crop is the original's turned ink moved where the translation's turned line sets it, its pixels
 * never turned (they stand turned on the original's page as the line does on ours); its source and ink on the page the boxes
 * of their turned corners
 */
function placeOf(
  it: Extract<Item, { src: Ink }>,
  y: number,
  lx: number,
): { from: number; src: Rect; own: Rect[] | null; k: number; to: (r: readonly number[]) => Rect } {
  const [from, x0, y0, x1, y1, base] = it.src
  const k = it.k
  const own = it.ink?.length ? it.ink : null
  if (!it.dir) {
    const to = ([a, b, c, d]: readonly number[]): Rect => [
      it.x + ((a as number) - x0) * k,
      y + ((b as number) - base) * k,
      it.x + ((c as number) - x0) * k,
      y + ((d as number) - base) * k,
    ]
    return { from, src: [x0, y0, x1, y1], own: own as Rect[] | null, k, to }
  }
  const [ux, uy] = it.dir
  // (the line's origin in its frame, and the item's place there along it)
  const fx = ux * lx + uy * y + (it.x - lx),
    fy = -uy * lx + ux * y
  const ox = fx - x0 * k,
    oy = fy - base * k
  const cx = ux * ox - uy * oy,
    cy = uy * ox + ux * oy
  const to = ([a, b, c, d]: readonly number[]): Rect => [
    k * (a as number) + cx,
    k * (b as number) + cy,
    k * (c as number) + cx,
    k * (d as number) + cy,
  ]
  return { from, src: onPage(it.dir, [x0, y0, x1, y1]), own: own ? own.map((b) => onPage(it.dir!, b)) : null, k, to }
}

/**
 * Each crop of the page: the page its ink is cut from (its Ink's), its source and where it is drawn, both in PDF units
 * [x0, y0, x1, y1], and its clip where it is drawn, where it has one (its source's rectangles moved and scaled as its source
 * is). `px`: a device pixel of the render it is cut from, PDF units across and up. A crop of its own ink stated (its item's
 * `ink`: the box it was cut from) is its ink's boxes whole and the device pixel round them, its antialiased edge, less every
 * other piece's ink with its own (the Page's `inks`, a box holding its own aside: its piece's whole): what TeX set for it and
 * nothing of its neighbours', at any zoom; its edge cut between two of its element's glyphs (a URL broken) takes none, its
 * element's ink going on past it. One of no ink stated is the typesetter's source whole (its ink and the margin cropOfBox
 * gives it)
 */
export function cropsOf(
  page: Page,
  px: { x: number; y: number },
): {
  from: number
  src: [number, number, number, number]
  at: [number, number, number, number]
  clip?: [number, number, number, number][]
  piece: string
  ord: number
}[] {
  const out: ReturnType<typeof cropsOf> = []
  for (const m of page.members) {
    if (m.state !== 'laid') continue
    for (const [y, lx, , items] of m.lines)
      for (const it of items) {
        if (!isCrop(it)) continue
        const placed = placeOf(it, y, lx)
        const { from, k, to } = placed
        const [x0, y0, x1, y1] = placed.src
        const own = placed.own
        if (!own) {
          out.push({ from, src: [x0, y0, x1, y1], at: to([x0, y0, x1, y1]), piece: it.piece, ord: m.ord })
          continue
        }
        void k
        // (its own ink, an edge cut between two glyphs cut there; and with the device pixel round it, none past a cut)
        const cl = it.dir ? 0 : (it.cut ?? 0) & 1,
          cr = it.dir ? 0 : (it.cut ?? 0) & 2
        const mine = own.flatMap((b): Rect[] => {
          const r: Rect = [cl ? Math.max(b[0], x0) : b[0], b[1], cr ? Math.min(b[2], x1) : b[2], b[3]]
          return r[2] > r[0] && r[3] > r[1] ? [r] : []
        })
        if (!mine.length) {
          out.push({ from, src: [x0, y0, x1, y1], at: to([x0, y0, x1, y1]), piece: it.piece, ord: m.ord })
          continue
        }
        const ring = mine.map(
          (b): Rect => [
            cl ? Math.max(b[0] - px.x, x0) : b[0] - px.x,
            b[1] - px.y,
            cr ? Math.min(b[2] + px.x, x1) : b[2] + px.x,
            b[3] + px.y,
          ],
        )
        // (every other piece's ink on its page with its own edge, where it meets the ring outside its own ink; a box that holds
        // its own is its piece's whole, of which the part states apart what it leaves behind: its brackets, its label's name)
        const holds = (k: readonly number[]) =>
          own.some((o) => k[1]! <= o[0] && k[2]! <= o[1] && k[3]! >= o[2] && k[4]! >= o[3])
        const hits = (page.inks ?? [])
          .filter((k) => k[0] === from && !holds(k))
          .map((k): Rect => [k[1] - px.x, k[2] - px.y, k[3] + px.x, k[4] + px.y])
          .filter((n) =>
            ring.some((r) => {
              const q = meet(r, n)
              return !!q && !mine.some((o) => inside(q, o))
            }),
          )
        const src: Rect = [
          Math.min(...ring.map((r) => r[0])),
          Math.min(...ring.map((r) => r[1])),
          Math.max(...ring.map((r) => r[2])),
          Math.max(...ring.map((r) => r[3])),
        ]
        let clip: Rect[] | undefined
        if (hits.length || ring.length > 1) {
          let clear = ring
          for (const n of hits) clear = clear.flatMap((r) => less(r, n))
          clip = [...mine, ...clear.filter((r) => !mine.some((o) => inside(r, o)))]
        }
        out.push({
          from,
          src,
          at: to(src),
          ...(clip ? { clip: clip.map(to) } : {}),
          piece: it.piece,
          ord: m.ord,
        })
      }
  }
  return out
}

/** a page view's box rounding, CSS px (PDF.js's --scale-round-x and -y on its page box: the denominator of its output scale's
 *  fraction, 1 at an integral pixel ratio) */
export type Rounding = { x: number; y: number }
/** the rounding PDF.js set on the page box it drew (where it set none, its sheet's 1 px): the crops' canvas is floored to it, as
 *  that box is (cropGrid) */
export function roundOf(box: HTMLElement | null | undefined): Rounding {
  const px = (side: string) => Number.parseFloat(box?.style.getPropertyValue(`--scale-round-${side}`) ?? '') || 1
  return { x: px('x'), y: px('y') }
}

/**
 * The crops' canvas on the page view's own pixel grid: the page view's viewport (its turn and all) floored to its rounding, as
 * PDF.js floors a page view's box (setLayerDimensions' `round(down, …, var(--scale-round-x))`), its pixels that box at the
 * output scale, as the page view's canvas's are (PDFPageView's floorToDivide). Shown in that box (`.axt-crops`, the same
 * `round(down, …)` of the frame) it maps pixel for pixel onto the device from the page's top-left corner, as the page view's
 * canvas does. A canvas shown in the frame itself, a fraction of a CSS px wider, is resampled by the compositor to the whole px
 * it snaps the box to (1587 device px shown in 1588 at a ratio of 2: the crops 0.063 % large against the page under them, a
 * device px at its right); one drawn upright and turned about its own box stands the frame's fraction of a px off the page
 * view, which is cut at its box from its own top-left corner
 */
export function cropGrid(
  vp: Pick<PageViewport, 'width' | 'height'>,
  scale: { sx: number; sy: number },
  round: Rounding = { x: 1, y: 1 },
): { css: [number, number]; px: [number, number] } {
  const css: [number, number] = [vp.width - (vp.width % round.x), vp.height - (vp.height % round.y)]
  return { css, px: [Math.max(1, Math.round(css[0] * scale.sx)), Math.max(1, Math.round(css[1] * scale.sy))] }
}

/** a page rendered in the crop configuration at the page view's resolution, on a canvas of its own `px` (its grid, cropGrid;
 *  a region of it from `origin`, device pixels, for a detail's crops); null where the render was let go (a page that leaves
 *  the view) */
async function cropRender(
  pdfPage: PDFPageProxy,
  vp: PageViewport,
  crops: Promise<OptionalContentConfig> | null,
  scale: { sx: number; sy: number },
  px: [number, number],
  signal?: AbortSignal,
  origin: readonly [number, number] = [0, 0],
): Promise<HTMLCanvasElement | null> {
  const source = document.createElement('canvas')
  source.width = px[0]
  source.height = px[1]
  const sctx = source.getContext('2d', { alpha: false }) as CanvasRenderingContext2D
  // (a crop render of a page that leaves the view is cancelled before it is drawn: its drawing let go)
  let stop = () => {}
  try {
    const task = pdfPage.render({
      canvas: source,
      canvasContext: sctx,
      viewport: vp,
      // (a region of the page from `origin`, its device pixels: a detail's sources; the whole page from its corner else)
      transform:
        scale.sx !== 1 || scale.sy !== 1 || origin[0] || origin[1]
          ? [scale.sx, 0, 0, scale.sy, -origin[0], -origin[1]]
          : undefined,
      optionalContentConfigPromise: crops,
      annotationMode: 0,
    } as Parameters<PDFPageProxy['render']>[0])
    stop = () => task.cancel()
    signal?.addEventListener('abort', stop, { once: true })
    await task.promise
  } catch (e) {
    dropCanvas(source)
    if (signal?.aborted) return null
    throw e
  } finally {
    signal?.removeEventListener('abort', stop)
  }
  return source
}

/**
 * The page's crops drawn on a canvas over its page view: each page a crop is cut from rendered once in the crop configuration
 * (`crops`: every unit's text group off) at the page view's own resolution (this page, and another page of a member laid
 * across a page break), each crop's source cut from its own page's render and drawn at its place, on the page view's pixel grid
 * (`cropGrid`, `round` the page view's rounding). Null where the page has none. `pageOf`: the document's page n. `scale`:
 * device pixels per CSS px (the page view's output scale). `vp`: the page view's own viewport, a turned page's turned: the
 * crops are ink of the page's own, drawn where the page view draws that ink, so they are made in its frame and never turned by
 * CSS (the SVG's text is made upright and turned: B-408); another page's is its own viewport at the same scale and turn, so
 * that its ink stands in this page's frame as this page's own does. `drawn`: this page as it stands drawn on that grid already
 * (a glance's: arXiv's own, in its slot), cut from as it is, nothing rendered; `crops` null: the document's own configuration
 */
export async function cropsFor(
  page: Page,
  pageOf: (n: number) => Promise<PDFPageProxy>,
  vp: PageViewport,
  crops: Promise<OptionalContentConfig> | null,
  scale: { sx: number; sy: number },
  signal?: AbortSignal,
  round: Rounding = { x: 1, y: 1 },
  drawn?: HTMLCanvasElement,
): Promise<HTMLCanvasElement | null> {
  // (a device pixel of the crop render, PDF units across and up: the page view's scale at its output scale, a quarter turn's
  // across its height)
  const quarter = turnOf(vp) % 180 !== 0
  const px = {
    x: 1 / (vp.scale * (quarter ? scale.sy : scale.sx)),
    y: 1 / (vp.scale * (quarter ? scale.sx : scale.sy)),
  }
  const list = cropsOf(page, px)
  if (!list.length || signal?.aborted) return null
  const [w, h] = cropGrid(vp, scale, round).px
  const out = document.createElement('canvas')
  out.className = 'axt-crops'
  out.width = w
  out.height = h
  // (its box the page view's: the frame, across where the page is turned a quarter, floored to the page view's rounding)
  out.style.setProperty(
    '--axt-crops-w',
    `round(down, var(${quarter ? '--axt-frame-h' : '--axt-frame-w'}, 100%), ${round.x}px)`,
  )
  out.style.setProperty(
    '--axt-crops-h',
    `round(down, var(${quarter ? '--axt-frame-w' : '--axt-frame-h'}, 100%), ${round.y}px)`,
  )
  out.setAttribute('aria-hidden', 'true')
  const ctx = out.getContext('2d') as CanvasRenderingContext2D
  // (each crop darkened in, as the canvas is into the page: one drawn after another, their margins overlapping where two lines
  // are drawn nearer than their sources stand, never covers the other's ink with its paper)
  ctx.globalCompositeOperation = 'darken'
  const devOf =
    (v: PageViewport) =>
    ([x0, y0, x1, y1]: [number, number, number, number]) => {
      const [ax, ay] = v.convertToViewportPoint(x0, y1) as [number, number],
        [bx, by] = v.convertToViewportPoint(x1, y0) as [number, number]
      return [
        Math.min(ax, bx) * scale.sx,
        Math.min(ay, by) * scale.sy,
        Math.abs(bx - ax) * scale.sx,
        Math.abs(by - ay) * scale.sy,
      ] as const
    }
  const at = devOf(vp)
  boxes.set(
    out,
    cropsBox(
      list.map((c) => at(c.at)),
      w,
      h,
    ),
  )
  for (const from of new Set(list.map((c) => c.from))) {
    const pdfPage = await pageOf(from)
    const v = from === page.page ? vp : pdfPage.getViewport({ scale: vp.scale, rotation: turnOf(vp) })
    const px = from === page.page ? ([w, h] as [number, number]) : cropGrid(v, scale, round).px
    const source = signal?.aborted ? null : (drawn ?? (await cropRender(pdfPage, v, crops, scale, px, signal)))
    if (!source) {
      dropCanvas(out)
      return null
    }
    const src = devOf(v)
    for (const c of list) {
      if (c.from !== from) continue
      const [sx, sy, sw, sh] = src(c.src),
        [dx, dy, dw, dh] = at(c.at)
      if (sw <= 0 || sh <= 0) continue
      // (through its clip where it states one: another piece's ink in its source left behind)
      if (c.clip) {
        ctx.save()
        ctx.beginPath()
        for (const r of c.clip) ctx.rect(...at(r))
        ctx.clip()
      }
      ctx.drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh)
      if (c.clip) ctx.restore()
    }
    if (source === drawn) break
    dropCanvas(source)
  }
  return out
}

/**
 * The crops of the area a page view's detail canvas draws, past PDF.js's canvas cap (PDFPageView limits a page's canvas to
 * min(maxCanvasPixels, 3 screens of pixels) and halves it again for its detail canvas, which draws the part in view at the
 * device's own resolution: docs/PDF-READER.md §11.8), cut at that canvas's resolution: a canvas on the detail canvas's own grid
 * over the box of the crops' places in its area (detailBoxOf: its share of the page's frame), each crop whose place meets the
 * area cut from its page's crop
 * render of the region its sources span at that resolution, darkened in as the page's crops are. So a crop past the cap is as
 * sharp as the page around it; below the cap there is no detail canvas and none is made. A source region past four times the
 * box's pixels (crops whose sources stand far apart) is rendered crop by crop. Null where no crop meets the area. `told`
 * counts the pixels of the source regions rendered for it (each let go once cut). `frame` 'area': the canvas the area's own
 * pixels, its top-left the area's (a link preview's region drawn anew, whose page canvas it lies on pixel for pixel)
 */
export async function detailCropsFor(
  page: Page,
  pageOf: (n: number) => Promise<PDFPageProxy>,
  vp: PageViewport,
  crops: Promise<OptionalContentConfig> | null,
  area: DetailArea,
  signal?: AbortSignal,
  told?: { srcPx: number },
  frame: 'places' | 'area' = 'places',
): Promise<HTMLCanvasElement | null> {
  const sx = area.px[0] / area.width,
    sy = area.px[1] / area.height
  if (!Number.isFinite(sx) || !Number.isFinite(sy) || sx <= 0 || sy <= 0) return null
  const quarter = turnOf(vp) % 180 !== 0
  const px = {
    x: 1 / (vp.scale * (quarter ? sy : sx)),
    y: 1 / (vp.scale * (quarter ? sx : sy)),
  }
  const devOf =
    (v: PageViewport) =>
    ([x0, y0, x1, y1]: [number, number, number, number]) => {
      const [ax, ay] = v.convertToViewportPoint(x0, y1) as [number, number],
        [bx, by] = v.convertToViewportPoint(x1, y0) as [number, number]
      return [Math.min(ax, bx) * sx, Math.min(ay, by) * sy, Math.abs(bx - ax) * sx, Math.abs(by - ay) * sy] as const
    }
  const at = devOf(vp)
  const [ax, ay] = [area.left * sx, area.top * sy]
  const [aw, ah] = area.px
  const list = cropsOf(page, px).filter((c) => {
    const [x, y, w, h] = at(c.at)
    return x < ax + aw && x + w > ax && y < ay + ah && y + h > ay
  })
  if (!list.length || signal?.aborted) return null
  // (the canvas the box of those crops' places within the area, whole device pixels of the detail's grid: the area's own
  // pixels are some three screens', most of them no crop's; or the area itself)
  const places = list.map((c) => at(c.at))
  const onArea = frame === 'area'
  const ox = onArea ? ax : Math.max(ax, Math.floor(Math.min(...places.map((r) => r[0])))),
    oy = onArea ? ay : Math.max(ay, Math.floor(Math.min(...places.map((r) => r[1]))))
  const ow = onArea ? aw : Math.min(ax + aw, Math.ceil(Math.max(...places.map((r) => r[0] + r[2])))) - ox,
    oh = onArea ? ah : Math.min(ay + ah, Math.ceil(Math.max(...places.map((r) => r[1] + r[3])))) - oy
  if (ow <= 0 || oh <= 0) return null
  const out = document.createElement('canvas')
  out.className = 'axt-crops-detail'
  out.width = ow
  out.height = oh
  out.dataset.axtScale = String(vp.scale)
  const box: DetailArea = { left: ox / sx, top: oy / sy, width: ow / sx, height: oh / sy, px: [ow, oh] }
  detailBoxes.set(out, box)
  const pct = (v: number, of: number) => `${(v * 100) / of}%`
  out.style.left = pct(box.left, vp.width)
  out.style.top = pct(box.top, vp.height)
  out.style.width = pct(box.width, vp.width)
  out.style.height = pct(box.height, vp.height)
  out.setAttribute('aria-hidden', 'true')
  const ctx = out.getContext('2d') as CanvasRenderingContext2D
  ctx.globalCompositeOperation = 'darken'
  for (const from of new Set(list.map((c) => c.from))) {
    const pdfPage = await pageOf(from)
    const v = from === page.page ? vp : pdfPage.getViewport({ scale: vp.scale, rotation: turnOf(vp) })
    const src = devOf(v)
    const mine = list.filter((c) => c.from === from)
    const W = Math.round(v.width * sx),
      H = Math.round(v.height * sy)
    // (the region the sources span, whole device pixels within the page; crop by crop where it is past four of the area)
    const regionOf = (cs: typeof mine) => {
      const rs = cs.map((c) => src(c.src))
      const x0 = Math.max(0, Math.floor(Math.min(...rs.map((r) => r[0])))),
        y0 = Math.max(0, Math.floor(Math.min(...rs.map((r) => r[1]))))
      const x1 = Math.min(W, Math.ceil(Math.max(...rs.map((r) => r[0] + r[2])))),
        y1 = Math.min(H, Math.ceil(Math.max(...rs.map((r) => r[1] + r[3]))))
      return [x0, y0, x1 - x0, y1 - y0] as const
    }
    const whole = regionOf(mine)
    const groups = whole[2] * whole[3] > 4 * ow * oh ? mine.map((c) => [c]) : [mine]
    for (const g of groups) {
      const [rx, ry, rw, rh] = g === mine ? whole : regionOf(g)
      if (rw <= 0 || rh <= 0) continue
      const source = signal?.aborted
        ? null
        : await cropRender(pdfPage, v, crops, { sx, sy }, [rw, rh], signal, [rx, ry]).catch((e) => {
            dropCanvas(out)
            throw e
          })
      if (!source) {
        dropCanvas(out)
        return null
      }
      if (told) told.srcPx += rw * rh
      for (const c of g) {
        const [cx, cy, cw, ch] = src(c.src),
          [dx, dy, dw, dh] = at(c.at)
        if (cw <= 0 || ch <= 0) continue
        if (c.clip) {
          ctx.save()
          ctx.beginPath()
          for (const r of c.clip) {
            const [x, y, w, h] = at(r)
            ctx.rect(x - ox, y - oy, w, h)
          }
          ctx.clip()
        }
        ctx.drawImage(source, cx - rx, cy - ry, cw, ch, dx - ox, dy - oy, dw, dh)
        if (c.clip) ctx.restore()
      }
      dropCanvas(source)
    }
  }
  return out
}

/**
 * A laid page's region drawn anew at a resolution of its own (a link preview's region past what the page's drawing holds): the
 * page rendered in the configuration its page view draws it in (`laid`: its laid units' groups off) on the box alone (PDF units),
 * `css` CSS px a PDF unit at `r` device px a CSS px, and the crops whose places meet the box cut on the box's own grid at that
 * resolution from the crop configuration's render (`crops`; detailCropsFor, its canvas the box's own pixels, lying on the page's
 * pixel for pixel, its place left to the caller). Its canvases (the page's, then the crops' where any meets the box); null where
 * `signal` gave it up; it throws where a render fails
 */
export async function regionAnew(
  page: Page,
  pageOf: (n: number) => Promise<PDFPageProxy>,
  box: readonly [number, number, number, number],
  o: {
    css: number
    r: number
    laid: Promise<OptionalContentConfig>
    crops: Promise<OptionalContentConfig>
    signal: AbortSignal
  },
): Promise<HTMLCanvasElement[] | null> {
  const { r, signal } = o
  const pdfPage = await pageOf(page.page)
  if (signal.aborted) return null
  const vp = pdfPage.getViewport({ scale: o.css })
  const [ax, ay] = vp.convertToViewportPoint(box[0], box[3]) as [number, number],
    [bx, by] = vp.convertToViewportPoint(box[2], box[1]) as [number, number]
  const area: DetailArea = {
    left: Math.min(ax, bx),
    top: Math.min(ay, by),
    width: Math.abs(bx - ax),
    height: Math.abs(by - ay),
    px: [Math.max(1, Math.round(Math.abs(bx - ax) * r)), Math.max(1, Math.round(Math.abs(by - ay) * r))],
  }
  const out = document.createElement('canvas')
  out.width = area.px[0]
  out.height = area.px[1]
  const ctx = out.getContext('2d', { alpha: false })
  if (!ctx) return null
  const task = pdfPage.render({
    canvas: out,
    canvasContext: ctx,
    viewport: pdfPage.getViewport({ scale: o.css * r }),
    transform: [1, 0, 0, 1, -area.left * r, -area.top * r],
    optionalContentConfigPromise: o.laid,
    annotationMode: 0,
  } as Parameters<PDFPageProxy['render']>[0])
  const stop = () => task.cancel()
  signal.addEventListener('abort', stop, { once: true })
  let crops: HTMLCanvasElement | null = null
  try {
    await task.promise
    crops = await detailCropsFor(page, pageOf, vp, o.crops, area, signal, undefined, 'area')
  } catch (e) {
    dropCanvas(out)
    if (signal.aborted) return null
    throw e
  } finally {
    signal.removeEventListener('abort', stop)
  }
  if (signal.aborted) {
    dropCanvas(out)
    if (crops) dropCanvas(crops)
    return null
  }
  if (!crops) return [out]
  crops.removeAttribute('style')
  delete crops.dataset.axtScale
  return [out, crops]
}

/** each detail crops' canvas's box in the page view's viewport (CSS px) and its pixels */
const detailBoxes = new WeakMap<HTMLCanvasElement, DetailArea>()
/** a detail crops' canvas's box (detailCropsFor's), where its crops are drawn */
export const detailBoxOf = (c: HTMLCanvasElement): DetailArea | undefined => detailBoxes.get(c)

/** the page's crops cut away under a detail's area (a clip-path of the frame less the area, in the shares PDF.js stands its
 *  detail canvas by): every crop whose place meets the area is the detail's own drawing, so that none is drawn twice, and the
 *  base's coarser copy of one, spreading past the detail's box, never shows round it */
export function holeOf(area: DetailArea, vp: Pick<PageViewport, 'width' | 'height'>): string {
  const l = (area.left * 100) / vp.width,
    t = (area.top * 100) / vp.height,
    r = ((area.left + area.width) * 100) / vp.width,
    b = ((area.top + area.height) * 100) / vp.height
  const p = (x: number, y: number) => `${Math.round(x * 1e4) / 1e4}% ${Math.round(y * 1e4) / 1e4}%`
  return `polygon(evenodd, 0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 0%, ${p(l, t)}, ${p(r, t)}, ${p(r, b)}, ${p(l, b)}, ${p(l, t)})`
}

/** a canvas taken out of the document and its bitmap let go */
export function dropCanvas(c: HTMLCanvasElement) {
  c.remove()
  c.width = 0
  c.height = 0
}
/** every canvas in `el` let go */
export function dropAll(el: HTMLElement) {
  for (const c of el.querySelectorAll('canvas')) dropCanvas(c)
}
/** each overlay's last detail cut asked (a count): a cut is its overlay's only while no later one is asked and its crops are
 *  not let go */
const detailTurns = new WeakMap<HTMLElement, number>()
/** a detail cut asked for an overlay: whether it is still the last asked, once it is cut (a cut that finishes after a zoom
 *  back let its crops go, or after a later cut was asked, is dropped: it would put back crops of another area or scale) */
export function askDetail(over: HTMLElement): () => boolean {
  const n = (detailTurns.get(over) ?? 0) + 1
  detailTurns.set(over, n)
  return () => detailTurns.get(over) === n
}
/** a page kept far (`over` its overlay): a detail cut under way for it dropped when it is done (the page's pixels are counted as
 *  it is kept), the crops cut before kept as they are */
export function detailKept(over: HTMLElement) {
  detailTurns.set(over, (detailTurns.get(over) ?? 0) + 1)
}
/** a page's detail crops let go (`over` its overlay), its base's crops whole again, a cut under way dropped when it is done */
export function detailAway(over: HTMLElement) {
  detailKept(over)
  const det = over.querySelector<HTMLCanvasElement>(':scope > canvas.axt-crops-detail')
  if (det) dropCanvas(det)
  over.querySelector<HTMLCanvasElement>(':scope > canvas.axt-crops')?.style.removeProperty('clip-path')
}
/** the pixels a page's detail crops hold */
export function detailPixels(over: HTMLElement): number {
  const det = over.querySelector<HTMLCanvasElement>(':scope > canvas.axt-crops-detail')
  return det ? det.width * det.height : 0
}

/** a box of device pixels on a crops' grid */
interface PxBox {
  x: number
  y: number
  w: number
  h: number
}
/**
 * The smallest rectangle of whole device pixels that holds where a page's crops are drawn (`rects`, [x, y, w, h] device px on
 * their grid of `w` × `h`; a crop's clip lies inside its place, and a crop is drawn inside its place), within the grid: every
 * pixel the crops paint is in it. Empty where none is drawn
 */
export function cropsBox(rects: readonly (readonly [number, number, number, number])[], w: number, h: number): PxBox {
  let x0 = Number.POSITIVE_INFINITY,
    y0 = Number.POSITIVE_INFINITY,
    x1 = Number.NEGATIVE_INFINITY,
    y1 = Number.NEGATIVE_INFINITY
  for (const [x, y, dw, dh] of rects) {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x + dw)
    y1 = Math.max(y1, y + dh)
  }
  const bx = Math.max(0, Math.floor(x0)),
    by = Math.max(0, Math.floor(y0)),
    ex = Math.min(w, Math.ceil(x1)),
    ey = Math.min(h, Math.ceil(y1))
  return ex > bx && ey > by ? { x: bx, y: by, w: ex - bx, h: ey - by } : { x: 0, y: 0, w: 0, h: 0 }
}
/** each crops canvas's box (cropsFor), and what a canvas let go while its page is away holds: its grid, its box, the copy */
const boxes = new WeakMap<HTMLCanvasElement, PxBox>()
const held = new WeakMap<HTMLCanvasElement, { grid: [number, number]; box: PxBox; copy: HTMLCanvasElement | null }>()
const cropsIn = (over: HTMLElement) => over.querySelector<HTMLCanvasElement>(':scope > canvas.axt-crops')

/**
 * A page kept off the view lets its crops canvas's page-sized bitmap go (docs/PDF-READER.md §11.8): the crops' box
 * (`cropsBox`) copied one to one into a canvas of its own, never in the document and read by the CPU (`willReadFrequently`:
 * its pixels the renderer's, not the GPU's), and the canvas made 0 × 0, the element kept in place. The device pixels the copy
 * holds (what the page keeps beside its page view), its box marked on the canvas (`data-axt-away`) while it is away
 */
export function cropsAway(over: HTMLElement): number {
  const c = cropsIn(over)
  if (!c) return 0
  const was = held.get(c)
  if (was) return was.box.w * was.box.h
  if (!c.width || !c.height) return 0
  const box = boxes.get(c) ?? { x: 0, y: 0, w: c.width, h: c.height }
  let copy: HTMLCanvasElement | null = null
  if (box.w && box.h) {
    copy = document.createElement('canvas')
    copy.width = box.w
    copy.height = box.h
    const x = copy.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D
    x.imageSmoothingEnabled = false
    x.drawImage(c, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h)
  }
  held.set(c, { grid: [c.width, c.height], box, copy })
  c.width = 0
  c.height = 0
  c.dataset.axtAway = `${box.x},${box.y},${box.w},${box.h}`
  return box.w * box.h
}
/**
 * A page coming back: its crops canvas made page-sized again on `grid` (the page view's device pixels now; null: on the grid it
 * left, whatever the scale is) and its copy drawn at its place, one to one, over nothing, in the caller's task: the canvas holds
 * the pixels it held before it went away, and the compositor never sees another canvas. True where it is whole (put back, or
 * nothing was let go); false where no copy fits (the scale moved while it was away): its crops are then to be drawn anew (the
 * composer's `cropsAgain`)
 */
export function cropsBack(over: HTMLElement, grid: readonly [number, number] | null): boolean {
  const c = cropsIn(over)
  const h = c && held.get(c)
  if (!c || !h) return true
  if (grid && (h.grid[0] !== grid[0] || h.grid[1] !== grid[1])) return false
  held.delete(c)
  delete c.dataset.axtAway
  c.width = h.grid[0]
  c.height = h.grid[1]
  if (h.copy) {
    const x = c.getContext('2d') as CanvasRenderingContext2D
    x.globalCompositeOperation = 'source-over'
    x.imageSmoothingEnabled = false
    x.drawImage(h.copy, 0, 0, h.box.w, h.box.h, h.box.x, h.box.y, h.box.w, h.box.h)
    dropCanvas(h.copy)
  }
  return true
}
/** what a page's crops hold now, to be read (a link preview's copy of a region): the canvas, page-sized; or while the page is
 *  parked off the view, the copy of its box it keeps (`cropsAway`). The source, the width of the page-sized grid it stands on (its
 *  device pixels) and where the source's top-left stands on that grid; null where it holds nothing */
export function cropsNow(
  over: HTMLElement,
): { src: HTMLCanvasElement; grid: readonly [number, number]; x: number; y: number } | null {
  const c = cropsIn(over)
  if (!c) return null
  const h = held.get(c)
  if (h) return h.copy ? { src: h.copy, grid: h.grid, x: h.box.x, y: h.box.y } : null
  return c.width && c.height ? { src: c, grid: [c.width, c.height], x: 0, y: 0 } : null
}
/** the copy of a page's crops let go with its drawing */
export function cropsFree(over: HTMLElement) {
  const c = cropsIn(over)
  const h = c && held.get(c)
  if (!c || !h) return
  held.delete(c)
  if (h.copy) dropCanvas(h.copy)
}
