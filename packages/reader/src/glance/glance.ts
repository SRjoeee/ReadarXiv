// The glance (prototype, behind Host.glance, off where the host gives none): while a cold open waits for its layer, the right
// pane's first pages show arXiv's page with its blocks laid again in the translation, as the final page will be, so that the
// reader reads a page and not a blank. Each page in view (the first GLANCE_PAGES) is read off its own text (read.ts), its
// blocks sent to the host's glance (our server, never a third party from the browser), laid by the reader's own typesetter,
// and drawn over the page view: each laid block's lines covered in white, its translation drawn, its formulas cut from the
// page. Before it is drawn it checks itself (badOf): a block whose lines would fall on another block's, or over ink of the
// page that still shows (a figure's words translated over its drawing), stays the original's. The final page, once laid,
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
type R = [x0: number, y0: number, x1: number, y1: number]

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

/** the laid page drawn into `el`: the blocks the self-check lets stand, each a group of one SVG (its original covered in white,
 *  its translation over it; faded in one after another) and its formulas' crops on a canvas. The blocks taken out */
async function draw(el: HTMLElement, l: Laid1, at: SlotAt, d: GlanceDeps): Promise<number> {
  const vp = at.viewport
  const [x0, y0, x1, y1] = vp.viewBox as R
  el.style.setProperty('--axt-frame-w', `calc(var(--total-scale-factor) * ${x1 - x0}px)`)
  el.style.setProperty('--axt-frame-h', `calc(var(--total-scale-factor) * ${y1 - y0}px)`)
  const canvas = at.view.div.querySelector<HTMLCanvasElement>('.canvasWrapper canvas')
  const laid = l.page.members.filter((m) => m.state === 'laid')
  const bad = canvas ? badOf(laid, l.blocks, canvas, vp) : new Set<number>()
  const page = { ...l.page, members: laid.filter((m) => !bad.has(m.ord)) }
  const drawn = new Map<string, string>()
  for (const m of page.members)
    for (const [, , , items] of m.lines)
      for (const it of items) if ('face' in it) drawn.set(it.face, (drawn.get(it.face) ?? '') + it.s)
  await d.served.faces.ready([...drawn], () => !at.signal.aborted && (d.wanted?.() ?? true))
  if (at.signal.aborted) return 0
  const svg = svgOf(page, vp, d.served.faces, d.lang())
  const gs = [...svg.querySelectorAll<SVGGElement>('g[data-axt-ord]')]
  for (const g of gs)
    for (const [cx0, cy0, cx1, cy1] of coversOf(l.blocks[Number(g.dataset.axtOrd)] as Block)) {
      const r = document.createElementNS(SVG, 'rect')
      for (const [k, v] of [
        ['x', cx0 - x0],
        ['y', y1 - cy1],
        ['width', cx1 - cx0],
        ['height', cy1 - cy0],
      ] as const)
        r.setAttribute(k, String(v))
      r.setAttribute('fill', '#fff')
      g.prepend(r)
    }
  // (one after another in reading order, the last within 0.8 s: a page of many figure labels waits no longer for its text)
  const step = Math.min(60, 800 / gs.length)
  el.append(svg)
  if (canvas) el.append(cropsOf(at.n, page.members, canvas, vp, gs.length * step))
  for (const [i, g] of gs.entries())
    g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: i * step, fill: 'backwards' })
  return bad.size
}

/** what a block's translation is drawn over: each line's band down to the next line's (the leading between two lines is the
 *  block's too: a script set off its line stands there) and its elements' ink, a hair wider (page points, y up) */
const coversOf = (b: Block): R[] =>
  [
    ...b.lines.map((l, i): R => {
      const next = b.lines[i + 1]
      return [
        l.x0,
        Math.min(l.base - 0.26 * l.size, next ? next.base + 0.8 * next.size : Infinity),
        l.x1,
        l.base + 0.8 * l.size,
      ]
    }),
    ...b.els.flatMap(([, e]) => e.ink.map((i): R => [i[1], i[2], i[3], i[4]])),
  ].map(([cx0, cy0, cx1, cy1]) => [cx0 - 0.7, cy0 - 0.7, cx1 + 0.7, cy1 + 0.7])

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

const meet = (a: R, b: R) =>
  Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
/** the page's dark pixels a line may stand over, at most: 13 square points (the third sample's bound) */
const SHOWN_MAX = 13.3

/** the blocks that may not be drawn, read off the laid page and the page's own pixels before anything is: a block whose line
 *  would stand over another block's (the one of fewer characters goes), or over the page's ink where no block that stays covers
 *  it (the original showing through, a figure's drawing under its label). A block that goes uncovers its original, so the
 *  blocks that stay are read again until none goes: no translation is left over ink that shows */
function badOf(laid: Laid[], blocks: Block[], canvas: HTMLCanvasElement, vp: SlotAt['viewport']): Set<number> {
  const bad = new Set<number>()
  const cx = canvas.getContext('2d', { willReadFrequently: true })
  if (!cx) return bad
  const k = canvas.width / vp.width
  const perPoint = canvas.width / ((vp.viewBox[2] as number) - (vp.viewBox[0] as number))
  /** a box of the page in the canvas's pixels */
  const px = ([x0, y0, x1, y1]: R): R => {
    const [a, b] = vp.convertToViewportPoint(x0, y1)
    const [c, d] = vp.convertToViewportPoint(x1, y0)
    return [a * k, b * k, c * k, d * k]
  }
  const all = laid.map((m) => {
    const size = m.fit?.size ?? 10
    return {
      ord: m.ord,
      n: m.lines.reduce((n, [, , , items]) => n + items.reduce((c, it) => c + ('s' in it ? it.s.length : 0), 0), 0),
      // (a line's band: its glyphs' body, the accents and the descenders aside)
      lines: m.lines.map(([y, x0, x1]) => px([x0, y - 0.08 * size, x1, y + 0.67 * size])),
      covers: coversOf(blocks[m.ord] as Block).map(px),
    }
  })
  for (let was = -1; was < bad.size; ) {
    was = bad.size
    const kept = all.filter((b) => !bad.has(b.ord))
    const covers = kept.flatMap((b) => b.covers)
    /** the page's dark pixels in a box that no cover stands on */
    const shown = ([x0, y0, x1, y1]: R) => {
      const [x, y, w, h] = [Math.floor(x0), Math.floor(y0), Math.ceil(x1 - x0), Math.ceil(y1 - y0)]
      if (w <= 0 || h <= 0) return 0
      const data = cx.getImageData(x, y, w, h).data
      let dark = 0
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          const o = (j * w + i) * 4
          if ((data[o] as number) + (data[o + 1] as number) + (data[o + 2] as number) > 420) continue
          if (!covers.some((r) => x + i >= r[0] && x + i <= r[2] && y + j >= r[1] && y + j <= r[3])) dark++
        }
      return dark
    }
    for (const b of kept) {
      const under = kept.some(
        (o) =>
          (o.n > b.n || (o.n === b.n && o.ord < b.ord)) &&
          b.lines.some((p) => o.lines.some((q) => meet(p, q) > 0.15 * Math.min(meet(p, p), meet(q, q)))),
      )
      if (under || b.lines.some((r) => shown(r) > SHOWN_MAX * perPoint ** 2)) bad.add(b.ord)
    }
  }
  return bad
}
