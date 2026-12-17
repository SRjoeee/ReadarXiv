// The glance (prototype, behind Host.glance, off where the host gives none): while a cold open waits for its layer, the right
// pane's first pages show arXiv's page with its blocks laid again in the translation, as the final page will be, so that the
// reader reads a page and not a blank. Each page in view (the first GLANCE_PAGES) is read off its own text (read.ts), its
// blocks sent to the host's glance (our server, never a third party from the browser), laid by the reader's own typesetter,
// and drawn over the page view: each laid block's lines covered in white, its translation drawn, its formulas cut from the
// page. Drawn, it checks itself: a block whose runs collide, whose lines fall on another block's, or under whose lines the
// page's ink still shows (a figure's words translated over its drawing), stays the original's. The final page, once laid,
// takes the slot's place whole (the composer's swap): the glance is never in its way. A failure of any of it leaves arXiv's
// page, told nothing.
import type { Row, Unit } from '@readarxiv/format'
import type { Lay, Laid, Page } from '../compose/page.ts'
import { svgOf } from '../compose/paint.ts'
import type { Served } from '../compose/served.ts'
import type { SlotAt } from '../stack/stack.ts'
import { type Block, blocksOfPage, partOf } from './read.ts'

/** the pages a glance is drawn for, at most: the first ones, which a cold open's reader reads first */
export const GLANCE_PAGES = 3

export type GlanceAsk = (
  units: readonly Unit[],
  page: number,
  signal: AbortSignal,
) => AsyncIterable<Row> | Promise<readonly Row[]>
export interface GlanceDeps {
  served: Served
  lay: Lay
  ask: GlanceAsk
  lang(): string
  /** whether the glance is still to be drawn (its faces' demands let go where not: the final page's never wait behind them) */
  wanted?(): boolean
  /** each page's moments and counts (the probe's) */
  told?(n: number, what: Record<string, number>): void
}
type Laid1 = { page: Page; blocks: Block[] }

const SVG = 'http://www.w3.org/2000/svg'
type R = [number, number, number, number]

/** the over of a page's glance: an overlay returned at once (the original shows meanwhile) and drawn once its page is laid */
export function glanceOf(d: GlanceDeps): { over(at: SlotAt): HTMLElement } {
  const laid = new Map<number, Promise<Laid1 | null>>()
  const t0 = performance.now()
  const layOnce = (at: SlotAt) => {
    let p = laid.get(at.n)
    if (!p) {
      p = layPage(d, at).catch(() => null)
      laid.set(at.n, p)
    }
    return p
  }
  return {
    over(at) {
      const el = document.createElement('div')
      el.className = 'axt-over'
      el.dataset.axtGlance = ''
      void layOnce(at).then(async (l) => {
        if (!l || at.signal.aborted) return
        const t = performance.now()
        const dropped = await draw(el, l, at, d)
        d.told?.(at.n, {
          drawnAt: Math.round(performance.now() - t0),
          drawMs: Math.round(performance.now() - t),
          dropped,
        })
      })
      return el
    },
  }
}

/** the page read, its blocks asked of the host and laid once their faces are in; null where nothing of it is laid */
async function layPage(d: GlanceDeps, at: SlotAt): Promise<Laid1 | null> {
  const page = at.view.pdfPage
  if (!page || at.viewport.rotation % 360) return null
  const { blocks, lines } = await blocksOfPage(page)
  if (!blocks.length) return null
  const rows = new Map<string, Row>()
  // (each unit asked once: two blocks of the same content share its answer)
  const got = d.ask([...new Map(blocks.map((b) => [b.unit.id, b.unit])).values()], at.n, AbortSignal.timeout(20_000))
  if (Symbol.asyncIterator in got) for await (const r of got) rows.set(r.id, r)
  else for (const r of await got) rows.set(r.id, r)
  const part = partOf(at.n, blocks, lines)
  const view = { get: (id: string) => rows.get(id), done: true }
  for (let i = 0; i < 8; i++) {
    const p = d.lay(part, view)
    if (!p.wait.faces.length) return p.members.some((m) => m.state === 'laid') ? { page: p, blocks } : null
    // (wanted while the glance is, not while this drawing is: the laid page is kept for the page's next drawing)
    await d.served.faces.ready(p.wait.faces, () => d.wanted?.() ?? true)
  }
  return null
}

/** the laid page drawn into `el`: covers and translations in one SVG (each block's group, faded in one after another), the
 *  formulas' crops on a canvas; the self-check's blocks taken out before anything shows. The blocks taken out */
async function draw(el: HTMLElement, l: Laid1, at: SlotAt, d: GlanceDeps): Promise<number> {
  const { page } = l
  const vp = at.viewport
  const [x0, y0, x1, y1] = vp.viewBox as [number, number, number, number]
  el.style.setProperty('--axt-frame-w', `calc(var(--total-scale-factor) * ${x1 - x0}px)`)
  el.style.setProperty('--axt-frame-h', `calc(var(--total-scale-factor) * ${y1 - y0}px)`)
  const drawn = new Map<string, string>()
  for (const m of page.members)
    for (const [, , , items] of m.lines)
      for (const it of items) if ('face' in it) drawn.set(it.face, (drawn.get(it.face) ?? '') + it.s)
  await d.served.faces.ready([...drawn], () => !at.signal.aborted && (d.wanted?.() ?? true))
  const svg = svgOf(page, vp, d.served.faces, d.lang())
  const [vx0 = 0, , , vy1 = 0] = vp.viewBox
  const part = new Map(l.blocks.map((b, ord) => [ord, b]))
  // (each laid block's original covered: its lines, its elements' ink, white under its translation in its own group)
  for (const g of svg.querySelectorAll<SVGGElement>('g[data-axt-ord]')) {
    const b = part.get(Number(g.dataset.axtOrd))
    if (!b) continue
    const boxes: R[] = [
      ...b.lines.map((x): R => [x.x0, x.base - 0.26 * x.size, x.x1, x.base + 0.8 * x.size]),
      ...b.els.flatMap(([, e]) => e.ink.map((i): R => [i[1], i[2], i[3], i[4]])),
    ]
    for (const [x0, y0, x1, y1] of boxes) {
      const r = document.createElementNS(SVG, 'rect')
      for (const [k, v] of [
        ['x', x0 - vx0 - 0.7],
        ['y', vy1 - y1 - 0.7],
        ['width', x1 - x0 + 1.4],
        ['height', y1 - y0 + 1.4],
      ] as const)
        r.setAttribute(k, String(v))
      r.setAttribute('fill', '#fff')
      g.prepend(r)
    }
  }
  svg.style.visibility = 'hidden'
  el.append(svg)
  // (the check reads the drawing laid out: the overlay in its slot)
  for (let i = 0; i < 300 && !el.isConnected; i++) await new Promise((f) => requestAnimationFrame(f))
  if (!el.isConnected || at.signal.aborted) return 0
  const canvas = at.view.div.querySelector<HTMLCanvasElement>('.canvasWrapper canvas')
  const bad = canvas ? badOf(svg, page.members, canvas, vp) : new Set<number>()
  for (const g of svg.querySelectorAll<SVGGElement>('g[data-axt-ord]'))
    if (bad.has(Number(g.dataset.axtOrd))) g.remove()
  const kept = page.members.filter((m) => !bad.has(m.ord))
  const gs = [...svg.querySelectorAll<SVGGElement>('g[data-axt-ord]')]
  // (one after another in reading order, the last within 0.8 s: a page of many figure labels waits no longer for its text)
  const step = Math.min(60, 800 / gs.length)
  if (canvas) el.append(cropsOf(at.n, kept, canvas, vp, gs.length * step))
  svg.style.visibility = ''
  for (const [i, g] of gs.entries())
    g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: i * step, fill: 'backwards' })
  return bad.size
}

/** each element's crop cut from the page view's canvas (the original, as drawn) to where its item stands, on a canvas of the
 *  same pixels, shown once the last block is */
function cropsOf(
  n: number,
  members: Laid[],
  src: HTMLCanvasElement,
  vp: SlotAt['viewport'],
  delay: number,
): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = src.width
  c.height = src.height
  c.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;mix-blend-mode:darken;pointer-events:none'
  const ctx = c.getContext('2d') as CanvasRenderingContext2D
  const k = src.width / vp.width
  const P = (x: number, y: number) => vp.convertToViewportPoint(x, y).map((v) => v * k) as [number, number]
  for (const m of members)
    for (const [y, , , items] of m.lines)
      for (const it of items) {
        if (!('src' in it) || it.src[0] !== n) continue
        const [, a, b, cc, dd, base] = it.src
        const [sx, sy] = P(a, dd),
          [ex, ey] = P(cc, b),
          [tx, ty] = P(it.x, y + (dd - base) * it.k)
        if (ex > sx && ey > sy) ctx.drawImage(src, sx, sy, ex - sx, ey - sy, tx, ty, (ex - sx) * it.k, (ey - sy) * it.k)
      }
  c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay, fill: 'backwards' })
  return c
}

/** the blocks the drawing shows wrong, read off it: a run drawn past the next run's start on its line (words run together); a
 *  block's lines over another's (the smaller taken out); the page's dark pixels under a drawn line that no cover and no crop
 *  stands on (the original showing through, or a figure's drawing under a translated label) */
function badOf(svg: SVGSVGElement, members: Laid[], canvas: HTMLCanvasElement, vp: SlotAt['viewport']): Set<number> {
  const bad = new Set<number>()
  const boxes: { ord: number; r: R; n: number }[] = []
  const covers: R[] = []
  const crops: R[] = []
  for (const g of svg.querySelectorAll<SVGGElement>('g[data-axt-ord]')) {
    const ord = Number(g.dataset.axtOrd)
    for (const r of g.querySelectorAll('rect[fill="#fff"]')) {
      const b = (r as SVGRectElement).getBBox()
      covers.push([b.x, b.y, b.x + b.width, b.y + b.height])
    }
    for (const t of g.querySelectorAll('text')) {
      const b = t.getBBox()
      if (b.width > 0)
        boxes.push({
          ord,
          r: [b.x, b.y + 0.2 * b.height, b.x + b.width, b.y + 0.85 * b.height],
          n: (t.textContent ?? '').length,
        })
      const spans = [...t.querySelectorAll('tspan')]
      for (let i = 0; i + 1 < spans.length; i++) {
        const [a, c] = [spans[i] as SVGTSpanElement, spans[i + 1] as SVGTSpanElement]
        const ax = a.getAttribute('x') ?? '',
          cx = c.getAttribute('x') ?? ''
        const at = (a.textContent ?? '').trimEnd()
        // (a CJK mark at the boundary is set half its width by design, the typesetter's squeeze, as on the final page)
        if (ax.includes(' ') || cx.includes(' ') || a.getAttribute('y') !== c.getAttribute('y') || !at) continue
        if (/[\u3000-\u303f\uff00-\uffef]$/.test(at) || /^[\u3000-\u303f\uff00-\uffef]/.test(c.textContent ?? ''))
          continue
        if (
          Number(ax) + a.getSubStringLength(0, at.length) - Number(cx) > 0.6 &&
          /[A-Za-z]/.test(at + (c.textContent ?? ''))
        )
          bad.add(ord)
      }
    }
  }
  const [vx0 = 0, , , vy1 = 0] = vp.viewBox
  for (const m of members)
    for (const [y, , , items] of m.lines)
      for (const it of items)
        if ('src' in it) {
          const [, a, b, c, d, base] = it.src
          const top = y + (d - base) * it.k
          crops.push([it.x - vx0, vy1 - top, it.x - vx0 + (c - a) * it.k, vy1 - top + (d - b) * it.k])
        }
  const area = (a: R) => (a[2] - a[0]) * (a[3] - a[1])
  const meet = (a: R, b: R) =>
    Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
  for (const a of boxes)
    for (const b of boxes)
      if (a.ord < b.ord && meet(a.r, b.r) > 0.15 * Math.min(area(a.r), area(b.r))) bad.add(a.n < b.n ? a.ord : b.ord)
  const k = canvas.width / (svg.viewBox.baseVal.width || 1)
  const cx = canvas.getContext('2d', { willReadFrequently: true })
  if (!cx) return bad
  const inside = (x: number, y: number, rs: R[], e: number) =>
    rs.some((r) => x >= r[0] - e && x <= r[2] + e && y >= r[1] - e && y <= r[3] + e)
  for (const b of boxes) {
    if (bad.has(b.ord)) continue
    const [x, y] = [Math.floor(b.r[0] * k), Math.floor(b.r[1] * k)]
    const [w, h] = [Math.ceil((b.r[2] - b.r[0]) * k), Math.ceil((b.r[3] - b.r[1]) * k)]
    if (w <= 0 || h <= 0) continue
    const px = cx.getImageData(x, y, w, h).data
    let dark = 0
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const o = (j * w + i) * 4
        if ((px[o] as number) + (px[o + 1] as number) + (px[o + 2] as number) > 420) continue
        const [X, Y] = [(x + i) / k, (y + j) / k]
        if (!inside(X, Y, covers, 0) && !inside(X, Y, crops, 0.7)) dark++
      }
    // (the third sample's bound, 30 pixels at 1.5 pixels a point: 13 square points)
    if (dark > 13.3 * k * k) bad.add(b.ord)
  }
  return bad
}
