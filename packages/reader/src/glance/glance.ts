// The glance (prototype, behind Host.glance, off where the host gives none): while a cold open waits for its layer, the right
// pane's first pages show arXiv's page with its blocks laid again in the translation, as the final page will be, so that the
// reader reads a page and not a blank. Each of the first GLANCE_PAGES pages, once the right pane has drawn it, is read off its
// own text (read.ts), its blocks sent to the host's glance (our server, never a third party from the browser), laid by the
// reader's own typesetter, and drawn in an overlay of its slot: each laid block's lines covered in white, its translation drawn,
// its formulas cut from the page's drawing. Before it is drawn it checks itself (badOf): a block whose lines would fall on
// another block's, or over ink of the page that still shows (a figure's words translated over its drawing), stays the
// original's.
//
// A page's glance only ever gives way to its final page. The overlay is the slot's, not a drawing's: whatever the slot draws
// under it meanwhile (the left's copy, the page's own view where the layer is refused or the page's lay failed, the same again
// after the page went far and came back, at another zoom) it stands, and `stack.on('shown')` below is the one place it goes:
// in the task the slot shows a page of the layer, fading out over it. A failure of any of it leaves arXiv's page, told nothing.
//
// Every character of a glance is drawn in its own face from the first frame it is seen in, and no face of it changes while it
// stands: a page is drawn only once its lay waits for no face (the typesetter lays no unit before every face of its runs is
// ready, B.cover; a slice is ready only once it is in the document, served.ts `addIn`), and a glance asks no face after that.
// What it waits for is made less, never drawn around: it sets no bold (read.ts partOf: one CJK face's slices, not two), and
// while its first answer comes it reads the first AHEAD slices of that face (served.ts `ahead`), each kept out of the
// document until the text that needs it adds it with its own.
//
// A reader has one ask of its glance on its way at a time, the page in view's first, then the pages in their order. A page
// refused is asked once more at the time the host says (a refusal's `afterMs`), one whose ask failed with nothing said (the
// network's failure, no answer in ASK_MS) a second later; given up if that fails too, or where the host says no time at all
// (`afterMs` null: refused for good): arXiv's page stays. Everything a glance does in time hangs on one signal (`gone`):
// `dispose` gives up the ask on its way, and nothing of it is asked, laid or drawn from then on.
import type { Row, Unit } from '@readarxiv/format'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { type Lay, type Laid, layAhead, type Page } from '../compose/page.ts'
import { svgOf } from '../compose/paint.ts'
import type { Served } from '../compose/served.ts'
import type { Stack } from '../stack/stack.ts'
import { type Block, blocksOfPage, partOf } from './read.ts'

/** the pages a glance is drawn for, at most: the first ones, which a cold open's reader reads first */
const GLANCE_PAGES = 3
/** the slices of the target's CJK text face read while the first ask's answer comes, the first of its table: 64 characters
 *  each, by how often the translations use them, so that the answer's text waits for the slices of its rarer characters
 *  alone. 12: every one of them is drawn by the first page of each of the nine cold papers (of 16, two papers leave one
 *  unused; of 24, a tenth of the bytes). On 4G (9 Mbps) no more gains anything: against none, 8 slices 0.22 s, 12 0.30 s,
 *  16, 24 and 39 the same 0.30 s (the link is full, and past the wave's width a slice is not sent before the answer). On a
 *  line of 30 Mbps each four more are 0.03 s more up to 16 (8 slices 0.04 s, 12 0.08 s, 16 0.11 s) */
const AHEAD = 12
/** an ask's answer is waited for this long (the server answers with what came after 8 s) */
const ASK_MS = 20_000
/** a page whose ask failed with nothing said is asked again this long after (the server's own figure for a slot taken) */
const AGAIN_MS = 1_000
/** a glance's overlay coming over arXiv's page, or going over its final page: resolved once it has */
const fade = (el: Element, from: number, to: number) =>
  el.animate([{ opacity: from }, { opacity: to }], 240).finished.catch(() => {})

/** the host's glance: the rows of the units it answers (a unit it answers none for stays the original's: one its server
 *  takes no more of in an ask). A throw is a failure: a refusal carries `afterMs`, when to ask again (the server's
 *  Retry-After) or null (never: an ask it will not take); any other throw is the network's */
export type GlanceAsk = (
  units: readonly Unit[],
  page: number,
  signal: AbortSignal,
) => AsyncIterable<Row> | Promise<readonly Row[]>
export interface GlanceDeps {
  /** the right pane's slots */
  stack: Stack
  /** the original, once open */
  doc(): PDFDocumentProxy | null
  /** the served faces, and the typesetter over their measure, once its patterns are read */
  served: Served
  lay: Promise<Lay>
  /** the font string of the target's CJK text face (compose/typeset.ts warmTypeset's first; none: an alphabet's) */
  cjk: readonly string[]
  ask: GlanceAsk
  lang(): string
  /** whether a glance not drawn yet is still to be: not once the layer is in (its faces' demands let go, so that the final
   *  page's never wait behind them) */
  wanted(): boolean
  /** each page's moments and counts (the probe's) */
  told?(n: number, what: Record<string, number>): void
}
type Laid1 = { page: Page; blocks: Block[] }
/** a page's glance: its page laid (null: not yet, or nothing of it to draw) and its overlay once drawn */
type Glance = { laid: Laid1 | null; el: HTMLElement | null }

const SVG = 'http://www.w3.org/2000/svg'
type R = [x0: number, y0: number, x1: number, y1: number]
type Viewport = NonNullable<ReturnType<Stack['viewport']>>

/** the glances of a visit, drawn as the right pane draws its first pages; `dispose` takes them all off (another target, the
 *  translation hidden, the reader closed) */
export function glance(d: GlanceDeps): { dispose(): void } {
  const pages = new Map<number, Glance>()
  /** the pages whose slot has shown its final page: no glance of them from then on */
  const final = new Set<number>()
  const t0 = performance.now()
  /** the glance's end: what its asks, its lays and its drawings hang on */
  const gone = new AbortController()
  const live = () => !gone.signal.aborted && d.wanted()
  /** the pages read and waiting to be asked, each with what lets it go on; whether an ask is on its way */
  const waiting = new Map<number, () => void>()
  let asking = false
  /** whether an ask has been sent, and whether one has ended: between the two, the head of the CJK text face is read */
  let asked = false
  let ended = false
  const pass = () => {
    const [n] = [...waiting.keys()].sort((a, b) => Number(d.stack.inView(b)) - Number(d.stack.inView(a)) || a - b)
    if (asking || n === undefined) return
    asking = true
    waiting.get(n)?.()
    waiting.delete(n)
  }
  /** page n's rows of the host, at its turn: asked once, and once more where that failed */
  async function rowsOf(units: readonly Unit[], n: number): Promise<Map<string, Row>> {
    await new Promise<void>((go) => {
      waiting.set(n, go)
      pass()
    })
    try {
      for (let first = true; ; first = false) {
        if (!live()) throw new Error('glance: not wanted')
        // (once a glance, with its first ask: a slice of the head not sent when an answer has come gives way to the slices
        // the answer's text needs, and is asked with them where it is one)
        if (!asked) void d.served.ahead(d.cjk, AHEAD, () => !ended && live())
        asked = true
        const ask = new AbortController()
        const end = () => ask.abort()
        gone.signal.addEventListener('abort', end)
        const late = setTimeout(end, ASK_MS)
        try {
          const rows = new Map<string, Row>()
          const got = d.ask(units, n, ask.signal)
          if (Symbol.asyncIterator in got) for await (const r of got) rows.set(r.id, r)
          else for (const r of await got) rows.set(r.id, r)
          return rows
        } catch (e) {
          // (a refusal with no time said is for good; a wait longer than an answer's is no time to ask again at either:
          // the final page comes first)
          const said = (e as { afterMs?: unknown } | null)?.afterMs
          const after = said === undefined ? AGAIN_MS : typeof said === 'number' && said >= 0 ? said : Infinity
          if (!first || !live() || after > ASK_MS) throw e
          await new Promise((f) => setTimeout(f, after))
        } finally {
          clearTimeout(late)
          gone.signal.removeEventListener('abort', end)
        }
      }
    } finally {
      ended = true
      asking = false
      pass()
    }
  }
  const pixels = (n: number) => d.stack.page(n)?.querySelector<HTMLCanvasElement>('.axt-slot-view canvas') ?? null
  /** page n's glance drawn over its slot, once its page is laid and the slot holds the page's pixels */
  async function show(n: number, g: Glance) {
    const slot = d.stack.page(n)
    const vp = d.stack.viewport(n)
    const canvas = pixels(n)
    if (gone.signal.aborted || !g.laid || g.el || final.has(n) || !slot || !vp || vp.rotation % 360 || !canvas?.width)
      return
    const el = document.createElement('div')
    g.el = el
    el.className = 'axt-over'
    el.dataset.axtGlance = ''
    el.style.zIndex = '1'
    const t = performance.now()
    const dropped = draw(el, g.laid, n, canvas, vp, d)
    // (first in its slot: the sheet hides the translating marks that follow a glance)
    slot.prepend(el)
    const drawMs = Math.round(performance.now() - t)
    // (told once the reader sees all of it: its text and its formulas come in one fade)
    await fade(el, 0, 1)
    d.told?.(n, { drawnAt: Math.round(performance.now() - t0), drawMs, dropped })
  }
  /** a page the right pane has drawn: one of the first read and laid, once, and shown at this drawing or the next after */
  function drawn(n: number) {
    const g = pages.get(n)
    if (g) return void show(n, g)
    const doc = d.doc()
    if (n > GLANCE_PAGES || final.has(n) || !doc || !pixels(n) || !live()) return
    const mine: Glance = { laid: null, el: null }
    pages.set(n, mine)
    void layPage(d, doc, n, rowsOf, live).then(
      (l) => {
        mine.laid = l
        void show(n, mine)
      },
      () => {},
    )
  }
  const offs = [
    d.stack.on('drawn', ({ n }) => drawn(n)),
    // The one place a glance goes: its slot shows a page of the layer, in place under it, and it fades out over that page
    d.stack.on('shown', ({ n, key }) => {
      if (!key.startsWith('laid:')) return
      final.add(n)
      const el = pages.get(n)?.el
      // (its laid page and its drawing let go with it)
      pages.delete(n)
      if (el) void fade(el, 1, 0).then(() => el.remove())
    }),
  ]
  // (the pages the pane drew before the glance's code came, the one in view read first: its ask is the first)
  for (let n = 1; n <= GLANCE_PAGES; n++) if (d.stack.inView(n)) drawn(n)
  for (let n = 1; n <= GLANCE_PAGES; n++) drawn(n)
  return {
    dispose() {
      gone.abort()
      for (const off of offs) off()
      for (const g of pages.values()) g.el?.remove()
      pages.clear()
    },
  }
}

/** the page read, its blocks asked of the host at the page's turn (`rowsOf`) and laid once their faces are in; null where
 *  nothing of it is laid, or the glance is no longer `live` */
async function layPage(
  d: GlanceDeps,
  doc: PDFDocumentProxy,
  n: number,
  rowsOf: (units: readonly Unit[], n: number) => Promise<Map<string, Row>>,
  live: () => boolean,
): Promise<Laid1 | null> {
  const { blocks, lines } = await blocksOfPage(await doc.getPage(n))
  if (!blocks.length) return null
  const part = partOf(n, blocks, lines)
  // (each unit asked once: two blocks of the same content share its answer; a page of names alone asks nothing. A refusal is
  // the page's, taken where it is awaited)
  const units = [...new Map(blocks.flatMap((b) => ('unit' in b ? [[b.unit.id, b.unit] as const] : []))).values()]
  const got = units.length ? rowsOf(units, n) : Promise.resolve(new Map<string, Row>())
  got.catch(() => {})
  const lay = await d.lay
  /** the faces a lay over `rows` waits for, asked while `wanted` */
  const faces = (rows: Map<string, Row>, wanted: () => boolean) =>
    layAhead(lay, part, { get: (id) => rows.get(id), done: true }, (fs, w) => d.served.faces.ready(fs, w), wanted)
  // (while the answer comes, the faces its Latin will be set in: those a lay of the blocks' own words waits for)
  let answered = false
  const own = units.map((u) => [u.id, { id: u.id, ok: true, content: u.content, by: '' } as Row] as const)
  void faces(new Map(own), () => !answered && live())
  const rows = await got.finally(() => {
    answered = true
  })
  if (live()) await faces(rows, live)
  if (!live()) return null
  const page = lay(part, { get: (id) => rows.get(id), done: true })
  return !page.wait.faces.length && page.members.some((m) => m.state === 'laid') ? { page, blocks } : null
}

/** the laid page drawn into `el`: the blocks the self-check lets stand, each a group of one SVG (its original covered in white,
 *  its translation over it) and its formulas' crops on a canvas. The blocks taken out */
function draw(el: HTMLElement, l: Laid1, n: number, canvas: HTMLCanvasElement, vp: Viewport, d: GlanceDeps): number {
  const [x0, y0, x1, y1] = vp.viewBox as R
  el.style.setProperty('--axt-frame-w', `calc(var(--total-scale-factor) * ${x1 - x0}px)`)
  el.style.setProperty('--axt-frame-h', `calc(var(--total-scale-factor) * ${y1 - y0}px)`)
  const laid = l.page.members.filter((m) => m.state === 'laid')
  const bad = badOf(laid, l.blocks, canvas, vp)
  const page = { ...l.page, members: laid.filter((m) => !bad.has(m.ord)) }
  const svg = svgOf(page, vp, d.served.faces, d.lang())
  for (const g of svg.querySelectorAll<SVGGElement>('g[data-axt-ord]'))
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
  el.append(svg, cropsOf(n, page.members, canvas, vp))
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

/** each element's crop cut from the slot's canvas (the original, as drawn) to where its item stands, on a canvas of the same
 *  pixels: the final page's crops' class, so the sheet's (styles.ts `axt-crops`: over the page darkening it, and on dimmed
 *  pages inverted with the page and lightening it; a blend of its own here left a dimmed page's formulas unseen) */
function cropsOf(n: number, members: Laid[], src: HTMLCanvasElement, vp: Viewport): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = src.width
  c.height = src.height
  c.className = 'axt-crops'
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
function badOf(laid: Laid[], blocks: Block[], canvas: HTMLCanvasElement, vp: Viewport): Set<number> {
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
