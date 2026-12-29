// Composing the right pane: what each slot of the right
// stack shows, from the documents open and the pages laid. The layer side (docs/PDF-READER.md §11.8) over the stack: each
// behaviour with the reason it was found.
//
// - A page not laid is arXiv's: the panes' original content (the left's own drawing while the page waits for its layer, its own
//   page view once it stays the original's, the skeleton with no original), or, by the reader's choice (`unlaid: 'composed'`),
//   the composed document's page with every group on.
// - A laid page is the composed document's page drawn by the same page view with its laid units' groups off (`laid`), under an
//   overlay of the translations (the SVG painter), the elements' and labels' crops, our text layer and our links; a unit of the
//   page that is not laid keeps its groups on and stays arXiv's. It is drawn beside the page shown and swapped in once drawn, in
//   one task (the stack's swap), with its size and the pane's scroll unchanged; its crops drawn again after a zoom.
// - **Laying, one page at a time.** The near pages are laid the page in the middle of the view first (then the pages after it
//   at an equal distance); from a page's commit until it is in place no other page is laid, HOLD_MS at most and while it stays
//   near, so that the page the reader waits on is shown first. A page commits when nothing it waits for is missing: its rows,
//   or its faces (asked in one wave for the near pages, the middle page first, each page laid again once its own are in; a page
//   still waiting for rows asks meanwhile those of the rows it has). The page in the middle of the view waiting for its faces
//   asks them at once and holds the next lay as its commit would, and is laid once they are in, before another page's hold. A page laid remembers every row its lay read and what it
//   saw of it (a translation, a refusal, none in yet), and is laid again, alone, when a row lands that stands otherwise than
//   it saw (one come, one failed, one stated again otherwise), its drawing kept until the new one is in place: so every page laid
//   is a lay over the rows as they stand and the toggles as they are (a translation a refusing service failed, brought
//   later by another or by a retry; the paper's own names, read and waited for by no page; a run's restated sentences).
// - **What stays the original's.** A page with no part (no layout), a page laid with nothing hidden, a page whose part or lay
//   or drawing failed (asked again on a zoom, coming near or the next scroll), a page not drawn PAGE_MS after its commit or its
//   return near (one warning; asked again on the next scroll), and a member whose groups the composed
//   document does not hold. The panes are told (`settle`), so that such a page is drawn by its own page view, its text layer
//   and links its own.
// - **Another target, the toggles, again** (a generation): every page laid again from the same parts and the same composed
//   document; a laid page stays what it is (the target before's) until its slot has taken the new one, muted meanwhile (nothing of
//   it lit or hit), and where the new generation lays it with nothing or fails: its record is kept (Commit), so that one far from
//   the view whose drawing the budget let go is drawn again as it was read. A kind put back to the original goes from the pages
//   that have it, at once and by itself; another document or another layer ends every record, its places being no longer the
//   page's. The left pane is not touched. A row stated again otherwise (our server's run on the source's
//   units, begun before the bundle states which units are cut into sentences, replaced mid-way by one on the layer's, which
//   states the same ids again with their sentences: our server's units wanted and its recent run; format.ts fits)
//   lays again the pages that read it, as any landing that changes what a page read: laid once for good, a page lit its units
//   whole in the tab that watched its rows arrive, and by sentence after a reload (on staging: 1706.03762v7 p2,
//   2610.21312v1 p1).
// - **Translating marks** on near pages not laid (marks.ts).
// - **The pages ahead**: once the rows have ended, the AHEAD_PAGES pages past the near ones the way the reader moves, laid and
//   drawn into drawings kept off the view at background priority while the view's own pages hold nothing, so that the reader
//   reaching one finds it put back at once.
import { type Part, type Placed, type Row, toggleKind } from '@readarxiv/format'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { GLANCE } from '../glance/built.ts'
import type { ClassName } from '../prefs.ts'
import type { Kit } from '../pdfjs/kit.ts'
import type { Clock } from '../stack/clock.ts'
import { onOf } from '../listeners.ts'
import { type DetailArea, type Drawn, type PageContent, PDF_TO_CSS, type SlotAt, type Stack } from '../stack/stack.ts'
import { kindShown, sameClasses } from './classes.ts'
import type { Faces } from './faces.ts'
import type { Groups } from './groups.ts'
import { type LinkHooks, linkLayer } from './links.ts'
import { createMarks, type MarkBox } from './marks.ts'
import { committed, type Lay, type Laid, type Page, type Rows } from './page.ts'
import { membersOnPage } from './turn.ts'
import {
  askDetail,
  cropGrid,
  cropsAway,
  cropsBack,
  cropsNow,
  cropsFor,
  cropsFree,
  detailAway,
  detailCropsFor,
  detailKept,
  detailPixels,
  dropAll,
  dropCanvas,
  holeOf,
  regionAnew,
  roundOf,
  svgOf,
  turned,
  uprightOf,
} from './paint.ts'
import { canvasMeasure, laidText, releaseText, type TextContent, textContentOf, textLayerOf } from './text.ts'
import { ATTRIBUTE, decidedFor, decideOnce, renderingOf } from './text-rendering.ts'

/** the device pixels a CSS px of a slot's page view (its output scale) */
const outputScaleOf = (at: SlotAt) =>
  (at.view as unknown as { outputScale?: { sx: number; sy: number } }).outputScale ?? { sx: 1, sy: 1 }
/** the crops' grid of a slot's page view as it stands: its device pixels, its rounding */
const cropGridOf = (at: SlotAt) => cropGrid(at.viewport, outputScaleOf(at), roundOf(at.view.div))
/** the most device pixels one canvas of page view `view` may hold: PDF.js's cap its canvases are drawn under (its
 *  maxCanvasPixels within capCanvasAreaFactor of the screen, OutputScale.capPixels); none known, no bound */
function capOf(kit: Kit, view: Drawn['view']): number {
  const lib = (kit as { lib?: Partial<Kit['lib']> }).lib
  const cap: unknown = lib?.OutputScale?.capPixels(view.maxCanvasPixels ?? -1, view.capCanvasAreaFactor ?? -1)
  return typeof cap === 'number' && cap > 0 ? cap : Number.POSITIVE_INFINITY
}
/** what the right draws of page n inside `box` at `scale` (a link preview's copy of a region, Composer.region), copied from
 *  its drawing `d` read whole (stack.read): its page view's pixels, its crops (their canvas, or while the page is parked off
 *  the view the copy it keeps of them) and its translation's drawing; with the device pixels across its copy of the page holds
 *  (`px`), its size (CSS px) and the cap its page view's canvases are drawn under. Null for a page turned by /Rotate or a box
 *  of no size */
function regionOf(
  stack: Stack,
  kit: Kit,
  n: number,
  d: Drawn,
  box: [number, number, number, number],
  scale: number,
): { el: HTMLElement; px: number; size: [number, number]; cap: number } | null {
  const vp = stack.viewport(n)
  if (!vp || (((vp.rotation ?? 0) % 360) + 360) % 360) return null
  const canvas = d.view.div.querySelector<HTMLCanvasElement>('.canvasWrapper canvas')
  if (!canvas?.width) return null
  const [vx0 = 0, , vx1 = 0, vy1 = 0] = vp.viewBox
  const vy0 = vp.viewBox[1] ?? 0
  // (the page at the stack's scale now, CSS px a PDF unit; the copy at the scale asked)
  const u = stack.scale * PDF_TO_CSS,
    k = scale / stack.scale
  const pw = (vx1 - vx0) * u,
    ph = (vy1 - vy0) * u
  const l = (box[0] - vx0) * u,
    t = (vy1 - box[3]) * u,
    w = (box[2] - box[0]) * u,
    h = (box[3] - box[1]) * u
  if (!(w > 0 && h > 0 && pw > 0)) return null
  const el = document.createElement('div')
  el.className = 'axt-pv-region'
  el.style.width = `${w * k}px`
  el.style.height = `${h * k}px`
  const dpr = globalThis.devicePixelRatio || 1
  /** a canvas of the page's frame cut to the box, at its own pixels or the device's at the scale asked, whichever is fewer:
   *  from `src`, which stands at (x, y) on a page-sized grid `gw` device pixels wide */
  const cut = (src: HTMLCanvasElement, gw: number, x: number, y: number, cls: string) => {
    const q = gw / pw
    const out = document.createElement('canvas')
    out.className = cls
    out.width = Math.max(1, Math.round(w * Math.min(q, k * dpr)))
    out.height = Math.max(1, Math.round(h * Math.min(q, k * dpr)))
    out.getContext('2d')?.drawImage(src, l * q - x, t * q - y, w * q, h * q, 0, 0, out.width, out.height)
    el.append(out)
  }
  cut(canvas, canvas.width, 0, 0, 'axt-pv-page')
  const over = d.over
  const crops = over ? cropsNow(over) : null
  if (crops) cut(crops.src, crops.grid[0], crops.x, crops.y, 'axt-pv-crops')
  const svg = over?.querySelector<SVGSVGElement>(':scope > svg') ?? null
  if (svg) {
    const copy = svg.cloneNode(true) as SVGSVGElement
    // (the box's own lines alone: a line of the page beyond it is no part of what the crop shows, and would be read as the
    // preview's text by assistive technology; in the SVG's units, y down from the page's top, a line kept where its band (its
    // size over its baseline, a third under) meets the box and it begins left of the box's right edge)
    const top = vy1 - box[3],
      bottom = vy1 - box[1],
      left = box[0] - vx0,
      right = box[2] - vx0
    for (const t of [...copy.querySelectorAll('text')]) {
      const span = t.querySelector('tspan')
      const at = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(t.getAttribute('transform') ?? '')
      const ys = (span?.getAttribute('y') ?? '').split(/[ ,]+/).map(Number)
      const xs = (span?.getAttribute('x') ?? '').split(/[ ,]+/).map(Number)
      const size = Number(span?.getAttribute('font-size')) || 10
      const y = at ? Number(at[2]) : (ys[0] ?? Number.NaN),
        x0 = at ? Number(at[1]) : Math.min(...xs),
        x1 = at ? Number(at[1]) : Math.max(...xs)
      // (across: where a line ends is known only where each character has its place (dx); a run of one place may reach
      // any length to its right)
      const across = x0 <= right && (at || xs.length < 2 || x1 + 2 * size >= left)
      const meets = y + size / 3 >= top && y - size <= bottom && across
      if (!(Number.isFinite(y) && meets)) t.remove()
    }
    copy.setAttribute('aria-hidden', 'true')
    copy.style.left = `${-l * k}px`
    copy.style.top = `${-t * k}px`
    copy.style.width = `${pw * k}px`
    copy.style.height = `${ph * k}px`
    el.append(copy)
  }
  const copied = el.querySelector<HTMLCanvasElement>(':scope > canvas.axt-pv-page')
  return { el, px: copied?.width ?? 0, size: [w * k, h * k], cap: capOf(kit, d.view) }
}

/** the laid pages a reader keeps, at most (a page's Page is some kilobytes; past it the least recently shown is let go) */
export const PAGES_KEPT = 600
/** how long a page's drawing, once committed, may take to be put in place before its slot shows the original's page, ms
 *  (PDF-READER §11.8); a ruling, unmeasured */
export const PAGE_MS = 30_000
/** the longest a page's commit holds the laying of the next, ms (PDF-READER §11.8): the commit's wait for
 *  the left's page, LEFT_WAIT_MS, and its copy's drawing in tenths of a second; past it the hold is a promise gone astray.
 *  Unmeasured */
export const HOLD_MS = 2000
/** how many pages past the near ones are laid ahead, the way the reader moves */
export const AHEAD_PAGES = 2
/** how long the near pages stay where they are before a window ahead is begun, ms: a page
 *  of a steady scroll comes near every half second or so, a fling's every tenth, as the scroll probe of PDF-READER §11.8
 *  measured them (1,500 px/s, a fling of 2,600 px, on 1706.03762v7) */
export const AHEAD_SETTLE_MS = 150

export interface Layer {
  /** page n's part, or null: nothing to lay there (the page is A) */
  part(n: number): Promise<Part | null>
  readonly pages: number
}
export interface RowsSource extends Rows {
  readonly target: string
  /** told each time a row (or the end) arrives */
  on(f: () => void): () => void
}

/** the composer's generation changed while every page was laid for a file (layAll) */
export class GenerationChanged extends Error {
  constructor() {
    super('what the reader shows changed while the file was made')
    this.name = 'GenerationChanged'
  }
}

export interface ComposerEvents {
  /** page n committed (its translation shown) or let go back to arXiv's */
  laid: { n: number; page: Page | null }
  /** the first page laid of a layer and target */
  first: { n: number }
  /** page n settled as the original's (a failure, a stall, the rule: no part, nothing of its own hidden), told no `laid` where
   *  nothing of it was committed: what the reader counts as held reads the page then (page(n)) */
  settled: { n: number }
  /** page n laid over the rows in, some of its own not among them */
  waits: { n: number }
}

export interface Composer {
  /** the documents the right draws: the original (until the composed opens, and under `unlaid: 'original'` for pages not
   *  laid), the composed one with its groups */
  setDocuments(d: { original: PDFDocumentProxy | null; composed: PDFDocumentProxy | null; groups: Groups | null }): void
  /** the layer (its parts) and the rows of the target shown: pages near laid now. Another target over the same layer is laid
   *  in place (the pages before kept until their new commits) */
  setLayer(layer: Layer | null, rows: RowsSource | null): void
  /** what the reader translates ("What to translate"): shown or hidden in place, nothing fetched or translated again */
  setClasses(classes: Readonly<Record<ClassName, boolean>> | null): void
  /** whether the right shows translations (the display) */
  setShown(on: boolean): void
  /** page n's committed Page, or null */
  laid(n: number): Page | null
  /** the Page laid for page n now (committed or waiting), or null */
  page(n: number): Page | null
  /** whether page n shows a drawing of another generation (another target's, the toggles' before), nothing of it lit or hit */
  muted(n: number): boolean
  /** page n as the right shows it laid in this generation (a link preview's crop of the right pane reads its extents): laid now
   *  where it is not (its part read, laid and committed, as a page ahead is). Null where the right shows arXiv's page for it: no
   *  translation shown, no part, nothing of its own laid, waiting for its rows or faces, settled as the original's */
  lay(n: number, signal: AbortSignal): Promise<Page | null>
  /** a copy of what the right draws of page n inside `box` (PDF units) at `scale` (the zoom): its page view's pixels, its crops
   *  and its translation's drawing, the page's top-left placed at the box's. Its drawing is read through the stack's `read`, the
   *  one answer to whether it can be read: where it is parked off the view it is read there, where it is not drawn it is drawn
   *  (as a page ahead is) and read once whole. Where that drawing holds fewer pixels than the scale asks (a kept panel zoomed
   *  past the pane's scale), the box's pixels and crops are drawn anew at the device's, in the scheduler's turn (`stack.turn`),
   *  each canvas within the cap its page view is drawn under; the copy where that gives no more or fails. Null where it cannot
   *  be had now (not laid in this generation, its drawing failed, `signal` aborted, a page turned by /Rotate: none rather than a
   *  doubtful one); nothing is remembered of a null */
  region(
    n: number,
    box: [number, number, number, number],
    scale: number,
    signal: AbortSignal,
  ): Promise<HTMLElement | null>
  /** whether page n stays the original's for now */
  settled(n: number): boolean
  /** whether page n has no page of the layer yet for want of rows: some of its own not among those in now, whatever was in as it
   *  was laid */
  waits(n: number): boolean
  /** whether the rows have ended and a page laid from them is in place: a page not laid yet then waits for its own turn alone */
  over(): boolean
  /** every member of the layer laid so far, by ord (the parts' Placed) */
  member(ord: number): Placed | null
  /** every page of the layer laid, for the PDF download (export/): a page's commit of this generation where it has one, else its
   *  part laid now over the rows, its faces waited for, nothing drawn; a page with no part, or nothing of its own laid, left
   *  out (the original's, as the reader shows it). Null where the layer or the rows are not there; it throws where a page
   *  cannot be laid, its part not read or its faces not had (the file would not be the page the reader shows) */
  layAll(o: {
    signal: AbortSignal
    /** the generation the file is of (`generation()` at its press): another under way (a target or a toggle changed) stops it,
     *  GenerationChanged — the file would mix what the reader showed with what it shows now, and be named for the first */
    gen: number
    progress?: (done: number, of: number) => void
  }): Promise<Map<number, Page> | null>
  /** what the composer lays now: its generation, which a new target, a new layer or the toggles start anew */
  generation(): number
  on<K extends keyof ComposerEvents>(type: K, f: (e: ComposerEvents[K]) => void): () => void
  probe(): Record<string, number | string>
  /** the last overlays' timings (ms) */
  timings(): readonly { n: number; svgMs: number; cropsMs: number; textMs: number; overlayMs: number }[]
  /** the last detail crops' cuts (docs/PDF-READER.md §11.8): their page, ms, their canvas's pixels and their sources' */
  details(): readonly { n: number; ms: number; px: number; srcPx: number }[]
  dispose(): void
}

export interface ComposerOptions {
  stack: Stack
  kit: Kit
  faces: Faces
  lay: Lay
  unlaid: 'original' | 'composed'
  /** the target's language tag: the drawing's (its SVG's `lang`, which the browser picks glyphs by) and the text layer's */
  lang(): string
  links: LinkHooks
  /** the reader's clock (default the browser's timers) */
  clock?: Clock
  /** the reader's root (the marks read the sheet's paddings there; the overlay's text rendering is written on it) */
  root?: HTMLElement
  /** what the right shows of a page not laid (the panes' originalOf); default its own page view of the original */
  original?(n: number, settled: boolean): PageContent | null
  /** the panes told which pages stay the original's */
  settle?(fn: ((n: number) => boolean) | null): void
  /** the pages ahead of the view let go (the layer's first page in place, a near page settled as the original's) */
  aheadGo?(): void
  /** whether the left pane is drawing page n (the pages ahead wait for the view's own pages) */
  leftDrawing?(n: number): boolean
  /** the reader's "What to translate" at the start (none: the defaults) */
  classes?: Readonly<Record<ClassName, boolean>> | null
  /** the pages laid ahead past the near ones (a host's own; 0 lays none) */
  ahead?: number
  warn?(what: string, e: unknown): void
}

/** what a page's lay read: each row id and the row it saw (undefined: none was in) */
type Read = Map<string, Row | undefined>
/** a page laid: all its slot needs to draw it, and to draw it again once that drawing has been let go. It is its page's until the
 *  slot has taken the next */
interface Commit {
  page: Page
  part: Part
  /** the language it is laid in */
  lang: string
  tick: number
  gen: number
  /** taken by its slot (its drawing put in place) */
  shown: boolean
  /** the one its slot had taken before, until this is: the page's again where this comes to nothing */
  was: Commit | null
  /** every row its lay read, as it saw it: a landing that changes one lays the page again (moved) */
  read: Read
  /** the served faces' slices lost for now a text of its lay needs (faces.ts `lostIn`): one that comes lays the page again */
  lost: readonly string[]
}
interface PageRec {
  failed: boolean
  stalled: boolean
  /** laid with nothing of its own, or no part: the original's by the rule */
  nothing: boolean
  /** laid with nothing of its own: every row its lay read, as a commit's `read`, and the slices lost for now it met, as its
   *  `lost` */
  read: Read
  lost: readonly string[]
  /** the stall clock, from the commit to the drawing in place */
  clock: number
}

const browserTimers: Clock = {
  now: () => performance.now(),
  later: (f, ms) => setTimeout(f, ms) as unknown as number,
  clear: (id) => clearTimeout(id),
  frame: (f) => requestAnimationFrame(() => f()),
  cancel: (id) => cancelAnimationFrame(id),
}
const keyOf = (c: Commit) => `laid:${c.lang}:${c.tick}`
const none = (): Read => new Map()

/** whether a page has a translation of its own to put in place of the original's words */
const hides = (page: Page) => page.members.some((m) => m.state === 'laid' && m.off)
/** the page with the members that go made the original's, their links back at A's boxes as the typesetter places a member not
 *  laid (Page.links' owner: the part's links it owns on this page; one moved with its translation would open over the
 *  original's text) */
function without(page: Page, part: Part, goes: (m: Laid) => boolean): Page {
  const unwrapped = new Set<number>()
  const out = page.members.map((m): Laid => {
    if (m.state !== 'laid' || !m.off || !goes(m)) return m
    unwrapped.add(m.ord)
    // (the original's: it draws nothing of its own, so it states no extent, nor any of its lines')
    const { extent: _e, lineExtents: _l, ...rest } = m
    return { ...rest, state: 'unwrapped', off: 0, lines: [], lit: { ...m.lit, right: m.lit.left, own: [] } }
  })
  if (!unwrapped.size) return page
  const links: Page['links'] = page.links.filter(([, , owner]) => owner === undefined || !unwrapped.has(owner))
  for (const l of part.links ?? [])
    if (l.owner && unwrapped.has(l.owner[0]) && (l.page ?? page.page) === page.page)
      links.push([l.box, l.to, l.owner[0], l.border, l.owner[1]])
  return { ...page, members: out, links }
}
/** whether a row a lay read stands otherwise now: come, failed, stated again otherwise (the same row read anew, as its run's
 *  whole states it again, is none: kept as the one read, so that it is compared once) */
const moved = (read: Read, rows: Rows): boolean => {
  for (const [id, was] of read) {
    const now = rows.get(id)
    if (now === was) continue
    if (!now || !was || JSON.stringify(now) !== JSON.stringify(was)) return true
    read.set(id, now)
  }
  return false
}

export function createComposer(o: ComposerOptions): Composer {
  const { stack, faces } = o
  const clock = o.clock ?? browserTimers
  const aheadPages = typeof o.ahead === 'number' && o.ahead >= 0 ? Math.floor(o.ahead) : AHEAD_PAGES
  let original: PDFDocumentProxy | null = null,
    composed: PDFDocumentProxy | null = null,
    groups: Groups | null = null
  let layer: Layer | null = null,
    rows: RowsSource | null = null,
    unrows: (() => void) | null = null
  let classes: Readonly<Record<ClassName, boolean>> | null = o.classes ?? null
  let shown = true,
    gen = 0,
    disposed = false
  /** the parts read (a promise each, by page, and whether its part is in hand), the Page of each page laid this generation, the
   *  committed ones */
  const parts = new Map<number, { read: Promise<Part | null>; got: boolean }>()
  const pages = new Map<number, Page>()
  const commits = new Map<number, Commit>()
  const members = new Map<number, Placed>()
  /** each unit's toggleKind (format's: the block its source ties it to, else its kind), by its id: what the toggles read */
  const toggleOf = new Map<string, string>()
  const recs = new Map<number, PageRec>()
  const rec = (n: number): PageRec => {
    let P = recs.get(n)
    if (!P) {
      P = { failed: false, stalled: false, nothing: false, read: none(), lost: [], clock: 0 }
      recs.set(n, P)
    }
    return P
  }
  /** A's text content of each page of the composed document (the same for every target) */
  const texts = new Map<number, Promise<TextContent>>()
  let tick = 0,
    firstTold = false
  const counts = { lays: 0, commits: 0, uncommits: 0, overlays: 0, stalls: 0, failures: 0, ahead: 0, aheadKept: 0 }
  const timings: { n: number; svgMs: number; cropsMs: number; textMs: number; overlayMs: number }[] = []
  /** the last detail crops' cuts: their page, ms, the pixels their canvas holds and those of the sources rendered for it */
  const details: { n: number; ms: number; px: number; srcPx: number }[] = []
  // (the laid pages' measure, in the overlay's text rendering as the reader's root holds it once decided: renderingOf)
  const measure = canvasMeasure(() => renderingOf(o.root))
  const listeners = new Map<keyof ComposerEvents, Set<(e: unknown) => void>>()
  const tell = <K extends keyof ComposerEvents>(type: K, e: ComposerEvents[K]) => {
    for (const f of [...(listeners.get(type) ?? [])]) {
      try {
        f(e)
      } catch (err) {
        o.warn?.(`a ${type} listener`, err)
      }
    }
  }
  const warned = new Set<string>()
  const warnOnce = (what: string, e: unknown) => {
    if (warned.has(what)) return
    warned.add(what)
    o.warn?.(what, e)
  }
  const marks = createMarks({ root: o.root ?? document.documentElement, clock })
  /** the overlay's text rendering, decided once a reader by the fixed probe (text-rendering.ts decideOnce): asked as the pages
   *  are first to be laid, so that it is in before the first page commits, and awaited by every overlay before its drawing is
   *  made (so that no page is laid out under one rendering and then restyled, and every page is drawn under the same one) */
  let rendering: Promise<unknown> | null = null
  const renderingOnce = () =>
    (rendering ??= o.root
      ? (GLANCE ? decidedFor(o.root, faces) : decideOnce(o.root, faces, () => !disposed)).catch(() => null)
      : Promise.resolve(null))

  // ---------------------------------------------------------------- the rows a lay reads: a unit of a kind the toggles hide
  // reads as no translation (it stays the original's), whatever was translated
  const rowsView: Rows = {
    get(id) {
      const k = toggleOf.get(id)
      if (k !== undefined && !kindShown(k, classes)) return { id, ok: false, why: { kind: 'refused' } } as Row
      return rows?.get(id)
    },
    get done() {
      return rows?.done ?? false
    },
    kept: (id) => rows?.kept?.(id) ?? false,
  }
  /** the rows as if they had ended: what a page waiting for rows reads to ask the faces of the rows in (never committed) */
  const endedView: Rows = { get: (id) => rowsView.get(id), done: true, kept: rowsView.kept }
  /** a page laid over the rows now, with every row its lay read as it saw it (Commit.read) and the slices lost for now it met
   *  (Commit.lost) */
  const layRead = (part: Part): { page: Page; read: Read; lost: readonly string[] } => {
    const read: Read = new Map()
    const view: Rows = {
      get(id) {
        const r = rowsView.get(id)
        read.set(id, r)
        return r
      },
      get done() {
        return rowsView.done
      },
      kept: rowsView.kept,
    }
    const [page, lost] = lostIn(() => o.lay(part, view))
    return { page: held(page, part), read, lost }
  }
  /** a lay called, with the served faces' slices lost for now its texts need (none where a host gives its own faces) */
  const lostIn = <T>(f: () => T): [T, readonly string[]] => (faces.lostIn ? faces.lostIn(f) : [f(), []])
  /** page n's demand: near, in this generation, while the composer lives */
  const wantedOf = (n: number) => {
    const mine = gen
    return () => !disposed && mine === gen && stack.near(n)
  }
  /** the slices lost for now page n's text needs asked again by themselves while it is wanted (served.ts `heal`) */
  const healFor = (n: number, lost: readonly string[]) => {
    if (lost.length) faces.heal?.(lost, wantedOf(n))
  }
  /** the pages laid this generation whose lay read what stands otherwise now (`changed`: a row it read, or a slice lost for now
   *  it met that came) laid again, as follows */
  function layAgain(changed: (read: Read, lost: readonly string[]) => boolean) {
    // (a page laid this generation whose lay read a row that stands otherwise now: laid again, alone, here or once it comes near,
    // its drawing kept and muted until the new one's is in place; one laid with nothing of its own, the original's by the rule
    // no more, the same)
    for (const [n, c] of [...commits])
      if (c.gen === gen && changed(c.read, c.lost)) {
        c.gen = -1
        pages.delete(n)
        if (stack.near(n)) askLay(n)
      }
    for (const [n, P] of recs)
      if (P.nothing && changed(P.read, P.lost)) {
        P.nothing = false
        P.read = none()
        P.lost = []
        stack.refresh(n)
        if (stack.near(n)) askLay(n)
      }
  }

  // ---------------------------------------------------------------- what a slot shows
  const originalOf = (n: number, isSettled: boolean): PageContent | null => {
    if (o.unlaid === 'composed' && composed && groups)
      return { key: 'composed', doc: composed, config: groups.allOn, own: true, over: null }
    const c = o.original?.(n, isSettled)
    if (c !== undefined) return c
    const doc = original ?? composed
    if (!doc) return null
    return { key: 'original', doc, config: doc === composed && groups ? groups.allOn : null, own: true, over: null }
  }
  stack.contentOf = (n) => {
    const c = commits.get(n)
    if (c && composed && groups) {
      const doc = composed,
        g = groups,
        { page, lang } = c
      return {
        key: keyOf(c),
        doc,
        config: g.laid,
        own: false,
        over: (at) => overlay(n, page, lang, doc, g, at),
        again: (el, at) => cropsAgain(page, doc, g, el, at),
        detail: (el, at, area) => cropsDetail(page, doc, g, el, at, area),
        // (a far page's crops kept as a copy of their box, back in the task it returns: docs/PDF-READER.md §11.8; its detail's,
        // cut to their box already, kept as they are with the page view's detail canvas they match, and counted)
        away: (el) => {
          detailKept(el)
          return cropsAway(el) + detailPixels(el)
        },
        back: (el, at) => cropsBack(el, at && cropGridOf(at).px),
        free: (el) => {
          releaseText(el)
          detailAway(el)
          cropsFree(el)
        },
      }
    }
    const left = originalOf(n, settledOriginal(n))
    return left?.kind === 'left' && soon(n) ? { ...left, soon: true } : left
  }
  /** whether page n waits for its turn alone: a document to lay on, a page of the layer laid before, its part and the rows in
   *  hand. It then shows no original (LeftContent.soon) */
  function soon(n: number): boolean {
    return !!(composed && firstTold && rows?.done && parts.get(n)?.got)
  }
  /** whether page n stays the original's for now: it failed, stalled, has no part or was laid with nothing */
  function settledOriginal(n: number): boolean {
    if (disposed) return true
    const P = recs.get(n)
    return !!(P && (P.failed || P.stalled || P.nothing))
  }
  o.settle?.((n) => settledOriginal(n))
  /** page n settled as the original's (a failure, a stall, the rule): its slot drawn by its own page view; the pages ahead
   *  wait for it no more where it is near */
  function settledNow(n: number) {
    marks.unmark(n)
    if (stack.near(n)) o.aheadGo?.()
    stack.refresh(n)
    tell('settled', { n })
  }

  /** the overlay of a committed page over its page view: made in the drawing's turn, before the swap */
  async function overlay(n: number, page: Page, lang: string, doc: PDFDocumentProxy, g: Groups, at: SlotAt) {
    counts.overlays++
    const t0 = performance.now()
    // (each face with the texts it draws: a served face's slices are those texts')
    const drawn = new Map<string, string>()
    for (const m of page.members)
      for (const [, , , items] of m.lines)
        for (const it of items) if ('face' in it) drawn.set(it.face, (drawn.get(it.face) ?? '') + it.s)
    // (and the overlay's text rendering, decided once a reader before any drawing is made: written before the page is put in
    // place, so that it is laid out once)
    await Promise.all([faces.ready([...drawn]), renderingOnce()])
    const el = document.createElement('div')
    el.className = 'axt-over'
    // (the frame is the page's own, unturned: rawDims; a turned page's drawing is made in it and turned with the page, the text
    // layer by PDF.js as it turns its own)
    const raw = (at.viewport as unknown as { rawDims: { pageWidth: number; pageHeight: number } }).rawDims
    el.style.setProperty('--axt-frame-w', `calc(var(--total-scale-factor) * ${raw.pageWidth}px)`)
    el.style.setProperty('--axt-frame-h', `calc(var(--total-scale-factor) * ${raw.pageHeight}px)`)
    const up = uprightOf(at.viewport)
    el.append(turned(svgOf(page, at.viewport, faces, lang), at.viewport))
    const tSvg = performance.now()
    const pdfPage = await doc.getPage(n)
    const out = outputScaleOf(at)
    // (each crop cut from its own page: this one, or another of a member laid across a page break)
    const crops = await cropsFor(
      page,
      (k) => doc.getPage(k),
      at.viewport,
      g.crops,
      out,
      at.signal,
      roundOf(at.view.div),
    )
    if (crops) el.append(crops)
    const tCrops = performance.now()
    const text = texts.get(n) ?? textContentOf(pdfPage)
    texts.set(n, text)
    const laid = laidText(await text, page, members, faces, measure)
    el.append(await textLayerOf(o.kit, laid.content, at.viewport, lang, laid))
    const links = linkLayer(page, up, o.links, laid.content)
    if (links) el.append(turned(links, at.viewport))
    const tEnd = performance.now()
    timings.push({ n, svgMs: tSvg - t0, cropsMs: tCrops - tSvg, textMs: tEnd - tCrops, overlayMs: tEnd - t0 })
    if (timings.length > 64) timings.shift()
    return el
  }
  /** a laid page's crops drawn again at its page view's new resolution (a zoom): kept where it is at the resolution a crop
   *  render now would be at. Its detail's crops of another scale go with the old crops, in the same task (the base's own drawn
   *  there until the next detail draw cuts them again); those of this scale stay, the new base cut away under them */
  async function cropsAgain(page: Page, doc: PDFDocumentProxy, g: Groups, el: HTMLElement, at: SlotAt) {
    const was = el.querySelector<HTMLCanvasElement>(':scope > canvas.axt-crops')
    if (!was) return
    const out = outputScaleOf(at)
    const round = roundOf(at.view.div)
    if (was.width === cropGridOf(at).px[0]) return
    const next = await cropsFor(page, (k) => doc.getPage(k), at.viewport, g.crops, out, at.signal, round)
    if (!next || at.signal.aborted || was.parentNode !== el) return
    const det = el.querySelector<HTMLCanvasElement>(':scope > canvas.axt-crops-detail')
    if (det && det.dataset.axtScale === String(at.viewport.scale)) next.style.clipPath = was.style.clipPath
    else if (det) detailAway(el)
    was.replaceWith(next)
    dropCanvas(was)
  }
  /** a laid page's crops cut again for the area its page view's detail canvas draws, at that canvas's resolution (past PDF.js's
   *  canvas cap); `area` null where it draws none any more. Whether its crops for that area stand once it is done (false: let
   *  go, or the cut dropped). The hand-over in one task, once the new crops are cut: the base's
   *  crops cut away under the area and the new canvas in the old one's place, so that no frame shows a crop twice or none */
  async function cropsDetail(
    page: Page,
    doc: PDFDocumentProxy,
    g: Groups,
    el: HTMLElement,
    at: SlotAt,
    area: DetailArea | null,
  ): Promise<boolean> {
    const base = el.querySelector<HTMLCanvasElement>(':scope > canvas.axt-crops')
    if (!area) {
      detailAway(el)
      return false
    }
    // (a page with no crops: none to cut, its detail done)
    if (!base) return true
    // (the last cut asked of this overlay, still, once cut, at the scale it was cut for: else dropped)
    const mine = askDetail(el)
    const t0 = performance.now()
    const told = { srcPx: 0 }
    const next = await detailCropsFor(page, (k) => doc.getPage(k), at.viewport, g.crops, area, at.signal, told)
    if (at.signal.aborted || base.parentNode !== el || !mine() || at.view.viewport.scale !== at.viewport.scale) {
      if (next) dropCanvas(next)
      return false
    }
    const was = el.querySelector<HTMLCanvasElement>(':scope > canvas.axt-crops-detail')
    // (the base cut away under the whole area, not the box of the detail's places: every crop whose place meets the area is the
    // detail's, and the base's copy of one, cut on its coarser grid, spreads past that box)
    base.style.clipPath = next ? holeOf(area, at.viewport) : ''
    if (next) {
      if (was) was.replaceWith(next)
      else base.after(next)
    }
    if (was && was !== next) dropCanvas(was)
    details.push({ n: at.n, ms: performance.now() - t0, px: next ? next.width * next.height : 0, srcPx: told.srcPx })
    if (details.length > 64) details.shift()
    return true
  }

  // ---------------------------------------------------------------- laying, one page at a time
  const queue = new Set<number>()
  let pumping = false,
    pumpQueued = false
  /** the commit holding the next lay (until its drawing is in place, HOLD_MS at most), or the page in the middle of the view
   *  waiting for its faces (`faces`: until they are in, HOLD_MS at most) */
  let holding: { n: number; key: string; timer: number; faces?: true } | null = null
  /** when the middle page's wait for its faces stops holding: from its first lay waiting in its generation, laid again or not */
  let facesBy: { n: number; gen: number; at: number } | null = null
  /** the faces the pages laid this round wait for, asked in one wave once the round is laid */
  const wave = new Map<number, readonly (readonly [string, string])[]>()
  function partFor(n: number): Promise<Part | null> {
    let p = parts.get(n)
    if (!p && layer) {
      const read = layer.part(n).then((part) => {
        // (and its frames' members, the units TeX set turned (Part.frames): the toggles hold them as any member of their kind,
        // and the registry holds each on the page, its geometry turned onto it (onPage), as the text layer matches a run to its
        // member, the marks stand over it and a pane's sync finds it, in the page's coordinates)
        if (part && p && parts.get(n) === p) {
          p.got = true
          for (const m of membersOnPage(part))
            if (!members.has(m.ord)) {
              members.set(m.ord, m)
              if (typeof m.text === 'string') toggleOf.set(m.text, toggleKind(m))
            }
        }
        return part
      })
      // (a part that cannot be read is asked again on a zoom, coming near or the next scroll)
      read.catch(() => {
        if (parts.get(n) === p) parts.delete(n)
      })
      p = { read, got: false }
      parts.set(n, p)
    }
    return p?.read ?? Promise.resolve(null)
  }
  function askLay(n: number) {
    if (disposed || !layer || !rows || !composed) return
    const c = commits.get(n)
    if (c && c.gen === gen) return
    void partFor(n).catch(() => {})
    queue.add(n)
    // (a page of the view asked: the pages ahead give the line, the thread and the hold up to it, begun again once the view's
    // pages are in place)
    if (stack.near(n)) stopAhead()
    pumpSoon()
  }
  /** the pump once the task's notices are told: a jump's pages near and far all known before the next lay is picked */
  function pumpSoon() {
    if (pumpQueued) return
    pumpQueued = true
    queueMicrotask(() => {
      pumpQueued = false
      void pump()
    })
  }
  /** the next page to lay: the nearest the middle of the view, the page after it first at an equal distance */
  function pick(): number {
    const c = stack.centre()
    let best = 0,
      far = Number.POSITIVE_INFINITY
    for (const n of queue) {
      const d = c ? Math.abs(n - c) * 2 + (n < c ? 1 : 0) : n
      if (d < far) {
        far = d
        best = n
      }
    }
    return best
  }
  async function pump() {
    if (pumping || disposed) return
    pumping = true
    try {
      while (queue.size && !holding && !disposed) {
        const n = pick()
        queue.delete(n)
        if (!stack.near(n)) continue
        await layNow(n)
      }
    } finally {
      pumping = false
    }
    if (!holding && !queue.size) flushWave()
    aheadSoon()
  }
  /** page n laid in this generation, committed where nothing is waited for */
  async function layNow(n: number) {
    const mine = gen
    if (!layer || !rows || !composed || !groups) return
    const c = commits.get(n)
    if (c && c.gen === gen) return
    const P = rec(n)
    let part: Part | null
    try {
      part = await partFor(n)
    } catch (e) {
      if (mine !== gen || disposed) return
      warnOnce('a page of the layer', e)
      failed(n)
      return
    }
    if (mine !== gen || disposed) return
    if (!part) {
      // (no part: the page is arXiv's)
      P.nothing = true
      settledNow(n)
      return
    }
    counts.lays++
    let page: Page
    let read: Read
    let lost: readonly string[]
    try {
      ;({ page, read, lost } = layRead(part))
    } catch (e) {
      warnOnce('a page laid', e)
      failed(n)
      return
    }
    pages.set(n, page)
    healFor(n, lost)
    if (page.wait.rows.length) tell('waits', { n })
    if (page.wait.faces.length) {
      wave.set(n, page.wait.faces)
      // (the page in the middle of the view asks its faces now, first in any wave's order, and no other page is laid while they
      // come: the wave was asked once the round was laid, and a near page laid meanwhile committed and held it until drawn, its
      // drawing before the waiting page's (measured 2026-12-17: a jump's page waited for that on about half the jumps, 191 ms at
      // p50 at 1x CPU, 31 ms on the others))
      if (n === (stack.centre() || 1)) {
        flushWave()
        if (facesBy?.n !== n || facesBy.gen !== gen) facesBy = { n, gen, at: clock.now() + HOLD_MS }
        const left = facesBy.at - clock.now()
        if (left > 0) holding ??= { n, key: '', timer: clock.later(() => letHoldGo(), left), faces: true }
      }
      return
    }
    if (!committed(page)) {
      early(n, part)
      markSoon()
      return
    }
    // (a page that hides nothing is never put in place: what its slot has stays, arXiv's page or the one laid before, never the
    // composed page in its place)
    if (!hides(page)) {
      P.nothing = true
      P.read = read
      P.lost = lost
      untaken(n)
      settledNow(n)
      return
    }
    commit(n, { page, part, read, lost })
  }
  /** the page with every member whose groups the composed document does not hold made the original's (its ink would stay
   *  under its translation) */
  const held = (page: Page, part: Part): Page =>
    without(page, part, (m) => !!groups?.size && !groups.holds(m.ord, page.page, m.off))
  /** the rows page n still waited for when the faces of its rows in were last asked (`early`) */
  const earlyLeft = new Map<number, number>()
  /** a near page waiting for rows: the faces of the rows it has asked meanwhile, as it would wait for them were the rows ended
   *  (that lay is never committed), so that its slices come while the rest of its rows do, not after its last one (on staging,
   *  measured 2026-11-08: 2611.07042v1's page 1 had 32 of its 39 rows at 27 s and its last at 44.5 s, and only then asked its
   *  49 slices, 2.5 MB, in 16 s). Asked again only once more of its rows are in */
  function early(n: number, part: Part) {
    const left = pages.get(n)?.wait.rows.length ?? 0
    if (!left || rows?.done || (earlyLeft.get(n) ?? Number.POSITIVE_INFINITY) <= left) return
    earlyLeft.set(n, left)
    let want: Page['wait']['faces']
    let lost: readonly string[]
    try {
      const [p, met] = lostIn(() => o.lay(part, endedView))
      want = p.wait.faces
      lost = met
    } catch {
      return
    }
    healFor(n, lost)
    if (want.length) wave.set(n, want)
  }
  /** the faces the round's pages wait for, asked in one wave in the view's order (the page in the middle first), each page laid
   *  again once its own faces are in: never held by another page's (measured on staging 2026-11-08: 2611.07042v1's page 1,
   *  whose own faces were 49 slices, 2.5 MB, waited for the 64 of its wave, 3.9 MB) */
  function flushWave() {
    if (!wave.size) return
    const c = stack.centre() || 1
    const order = [...wave.keys()].sort((a, b) => Math.abs(a - c) - Math.abs(b - c) || b - a)
    const mine = gen
    // (each page's faces asked in that order: a slice another page asked first is read once, and this page waits for it too;
    // its loads not begun let go once the page is not near or its generation is gone, its early asks too)
    for (const n of order) {
      const wanted = () => !disposed && mine === gen && stack.near(n)
      void faces.ready(wave.get(n) ?? [], wanted).then(() => {
        if (wanted()) askLay(n)
        // (its own wait over; and the page in the middle of the view laid before another near page's hold, which is for the page
        // the reader waits on, while its own wait would still hold: past it the other hold stays, as a slice failing for now ends
        // the wait without its faces)
        const by = facesBy?.n === n && facesBy.gen === mine && clock.now() < facesBy.at
        if (holding && mine === gen && (holding.n === n ? holding.faces : by && n === stack.centre())) letHoldGo()
      })
    }
    wave.clear()
  }
  function failed(n: number) {
    const P = rec(n)
    P.failed = true
    counts.failures++
    untaken(n)
    settledNow(n)
  }
  function commit(n: number, laid: Pick<Commit, 'page' | 'part' | 'read' | 'lost'>) {
    if (!groups) return
    const { page } = laid
    groups.set(page)
    const before = commits.get(n)
    const was = before?.shown ? before : (before?.was ?? null)
    const c: Commit = { ...laid, lang: o.lang(), tick: ++tick, gen, shown: false, was }
    commits.set(n, c)
    counts.commits++
    // (the pages kept: the oldest committed far from the view let go past the bound, its groups back on)
    if (commits.size > PAGES_KEPT)
      for (const [k] of commits) {
        if (commits.size <= PAGES_KEPT) break
        if (!stack.near(k)) uncommit(k)
      }
    const P = rec(n)
    clock.clear(P.clock)
    P.clock = 0
    // (a page committed holds something of its own: the original's by the rule no more)
    P.nothing = false
    P.read = none()
    P.lost = []
    if (stack.near(n)) {
      // (the stall clock runs from the commit to the drawing whole: a page still waiting for its part or rows is never one, nor one
      // that waits for its reader to let go of the page before)
      P.clock = clock.later(() => stalled(n, c), PAGE_MS)
      clock.clear(holding?.timer ?? 0)
      holding = { n, key: keyOf(c), timer: clock.later(() => letHoldGo(), HOLD_MS) }
    }
    stack.refresh(n)
    tell('laid', { n, page })
    if (!firstTold) {
      firstTold = true
      tell('first', { n })
    }
  }
  function letHoldGo(soon = false) {
    if (!holding) return
    clock.clear(holding.timer)
    holding = null
    if (soon) pumpSoon()
    else void pump()
  }
  /** a commit not drawn PAGE_MS later: what its slot has stays, one warning a reader, asked again on the next scroll */
  function stalled(n: number, c: Commit) {
    const P = rec(n)
    P.clock = 0
    if (commits.get(n) !== c || c.shown || disposed) return
    P.stalled = true
    counts.stalls++
    rearm.add(n)
    warnOnce('wait', new Error(`page ${n} was not in place within ${PAGE_MS} ms: its slot shows the original's page`))
    uncommit(n)
    if (holding?.n === n) letHoldGo()
    settledNow(n)
  }
  const rearm = new Set<number>()
  /** page n's commit given up: the one its slot had taken before is the page's again, where there is one */
  function uncommit(n: number) {
    const c = commits.get(n)
    if (!c) return
    if (c.was) commits.set(n, c.was)
    else commits.delete(n)
    const P = recs.get(n)
    if (P?.clock) {
      clock.clear(P.clock)
      P.clock = 0
    }
    // (the groups of a page another generation still shows stay as they are until it goes)
    if (c.was) groups?.set(c.was.page)
    else groups?.clear(n)
    counts.uncommits++
    stack.refresh(n)
    tell('laid', { n, page: c.was?.page ?? null })
    if (holding?.n === n) letHoldGo()
  }
  /** page n's commit given up where its slot has not taken it: nobody has seen it */
  const untaken = (n: number) => {
    if (commits.get(n)?.shown === false) uncommit(n)
  }
  /** every commit gone, its document or its layer with it: what a slot shows stays there until the next one's page takes its place,
   *  and is drawn no more */
  const forget = () => {
    for (const [n, c] of [...commits]) {
      c.was = null
      uncommit(n)
    }
  }
  /** the pages near the right's view laid */
  function layNear() {
    for (let n = 1; n <= stack.pages; n++) if (stack.near(n)) askLay(n)
    markSoon()
  }

  // ---------------------------------------------------------------- a generation: another target, the toggles, another layer
  function newGeneration() {
    gen++
    stopAhead()
    aheadNothing.clear()
    queue.clear()
    wave.clear()
    earlyLeft.clear()
    if (holding) clock.clear(holding.timer)
    holding = null
    pages.clear()
    rearm.clear()
    for (const P of recs.values()) {
      clock.clear(P.clock)
      P.clock = 0
      P.failed = false
      P.stalled = false
      P.nothing = false
      P.read = none()
      P.lost = []
    }
    // (a laid page not in place yet is let go with its drawing: nothing the run before lays or draws is put in place)
    for (const n of [...commits.keys()]) untaken(n)
    stack.refresh()
    layNear()
  }

  // ---------------------------------------------------------------- the translating marks (marks.ts)
  let markQueued = false
  function markSoon() {
    if (markQueued || disposed) return
    markQueued = true
    queueMicrotask(() => {
      markQueued = false
      for (const n of marks.pages()) if (!stack.near(n)) marks.unmark(n)
      for (let n = 1; n <= stack.pages; n++) if (stack.near(n)) markPage(n)
    })
  }
  /** page n's marks: over each paragraph the parts read so far locate on it, while the page is not laid and can still be (the
   *  layer open, the page not settled as the original's): none for a unit whose class the toggles hide, nor for one the paper
   *  keeps as it is (never translated), nor for one whose rows ended with no row of it (it stays the original's) */
  function markPage(n: number) {
    const slot = stack.page(n)
    if (disposed || !layer || !rows || !composed || !shown || !slot || settledOriginal(n)) return marks.unmark(n)
    if (stack.showing(n)?.startsWith('laid:')) return marks.unmark(n)
    const boxes: MarkBox[] = []
    for (const m of members.values()) {
      if (m.why === 'unlocated' || m.why === 'page' || !kindShown(toggleKind(m), classes)) continue
      if (typeof m.text === 'string' && rowsView.kept?.(m.text)) continue
      if (rows.done && (typeof m.text !== 'string' || !rowsView.get(m.text)?.ok)) continue
      let x0 = Number.POSITIVE_INFINITY,
        y0 = Number.POSITIVE_INFINITY,
        x1 = Number.NEGATIVE_INFINITY,
        y1 = Number.NEGATIVE_INFINITY
      for (const l of m.lines) {
        if (l[0] !== n) continue
        x0 = Math.min(x0, l[2])
        x1 = Math.max(x1, l[3])
        y0 = Math.min(y0, l[6])
        y1 = Math.max(y1, l[5])
      }
      if (x1 > x0 && y1 > y0) boxes.push({ id: String(m.ord), box: [x0, y0, x1, y1] })
    }
    const vp = stack.viewport(n)
    marks.mark(n, slot, (vp?.viewBox as number[] | undefined) ?? null, vp?.rotation ?? 0, boxes)
  }

  // ---------------------------------------------------------------- the pages ahead
  let aheadAc: AbortController | null = null,
    aheadDir = 1,
    nearLo = 0,
    nearHi = 0,
    nearAt = 0,
    nearQueued = false
  const aheadNothing = new Set<number>()
  function nearSpan(): [number, number] {
    let lo = 0,
      hi = 0
    for (let n = 1; n <= stack.pages; n++)
      if (stack.near(n)) {
        if (!lo) lo = n
        hi = n
      }
    return [lo, hi]
  }
  function aheadWindow(): number[] {
    const [lo, hi] = nearSpan(),
      out: number[] = []
    if (!lo) return out
    for (let k = 1; k <= aheadPages; k++) {
      const m = aheadDir > 0 ? hi + k : lo - k
      if (m >= 1 && m <= stack.pages) out.push(m)
    }
    return out
  }
  /** the near pages moved: the way the reader moves told by the edge of the near run that moved past where it was (a run
   *  that shares no page with the one before is a jump, read on forward); a run under way given up where it turned */
  function nearMoved() {
    if (nearQueued || disposed) return
    nearQueued = true
    queueMicrotask(() => {
      nearQueued = false
      const [lo, hi] = nearSpan()
      if (!lo) return
      const dir = !nearLo || lo > nearHi || hi < nearLo ? 1 : hi > nearHi ? 1 : lo < nearLo ? -1 : aheadDir
      if (lo !== nearLo || hi !== nearHi) nearAt = clock.now()
      nearLo = lo
      nearHi = hi
      if (dir !== aheadDir) stopAhead()
      aheadDir = dir
      aheadSoon()
    })
  }
  /** whether the view's own pages hold the line or the thread: a page to lay or being put in place, or a near page drawn now on
   *  either pane */
  function viewBusy(): boolean {
    if (queue.size || pumping || holding || wave.size) return true
    const [lo, hi] = nearSpan()
    for (let n = lo; n && n <= hi; n++) if (stack.drawing(n) || o.leftDrawing?.(n)) return true
    return false
  }
  const aheadOk = () =>
    !disposed &&
    aheadPages > 0 &&
    !!layer &&
    !!rows?.done &&
    !!composed &&
    shown &&
    stack.centre() > 0 &&
    globalThis.document?.visibilityState !== 'hidden'
  function aheadSoon() {
    if (aheadAc || !aheadOk() || viewBusy()) return
    void layAhead()
  }
  function stopAhead() {
    aheadAc?.abort()
    aheadAc = null
  }
  const later = (ms: number, signal: AbortSignal) =>
    new Promise<void>((ok, no) => {
      if (signal.aborted) return no(signal.reason)
      const t = clock.later(() => ok(), ms)
      signal.addEventListener(
        'abort',
        () => {
          clock.clear(t)
          no(signal.reason)
        },
        { once: true },
      )
    })
  /** a turn of the main thread at background priority (scheduler.postTask's, once nothing of a higher priority waits; a task
   *  where the browser has no scheduler): not an idle callback, which Chromium gives no page while the reader scrolls */
  const backgroundTurn = (signal: AbortSignal) =>
    new Promise<void>((ok, no) => {
      if (signal.aborted) return no(signal.reason)
      const S = (globalThis as { scheduler?: { postTask?: (f: () => void, o: unknown) => Promise<unknown> } }).scheduler
      if (typeof S?.postTask === 'function') S.postTask(ok, { priority: 'background', signal }).catch(no)
      else {
        const t = clock.later(() => ok(), 0)
        signal.addEventListener('abort', () => {
          clock.clear(t)
          no(signal.reason)
        })
      }
    })
  async function layAhead() {
    const ac = new AbortController(),
      mine = gen
    aheadAc = ac
    const live = () => !ac.signal.aborted && !disposed && mine === gen && aheadOk()
    try {
      for (;;) {
        for (let wait = nearAt + AHEAD_SETTLE_MS - clock.now(); wait > 0; wait = nearAt + AHEAD_SETTLE_MS - clock.now())
          await later(wait, ac.signal)
        await backgroundTurn(ac.signal)
        if (!live() || viewBusy()) return
        const ms = aheadWindow().filter((q) => {
          const c = commits.get(q)
          return !stack.near(q) && !(c && c.gen === gen) && !aheadNothing.has(q) && !settledOriginal(q)
        })
        if (!ms.length) return
        for (const m of ms) {
          counts.ahead++
          let part: Part | null
          try {
            part = await partFor(m)
          } catch {
            aheadNothing.add(m)
            continue
          }
          if (!live()) return
          if (stack.near(m)) {
            askLay(m)
            return
          }
          const got = part ? layRead(part) : null
          const page = got?.page
          if (!part || !got || !page || !committed(page) || !hides(page)) {
            aheadNothing.add(m)
            continue
          }
          pages.set(m, page)
          await backgroundTurn(ac.signal)
          if (!live() || viewBusy()) return
          commit(m, { ...got, part })
          const kept = await stack.ahead(m, ac.signal)
          if (!live()) return
          if (kept) counts.aheadKept++
          // (a drawing the keep budget let go, or that failed: not laid ahead again while the window stays)
          else aheadNothing.add(m)
        }
      }
    } catch {
      // (given up: its wait for a turn aborted)
    } finally {
      ac.abort()
      if (aheadAc === ac) aheadAc = null
    }
  }

  // ---------------------------------------------------------------- the stack's events
  const offs = [
    stack.on('near', ({ n, on }) => {
      const P = recs.get(n)
      const c = commits.get(n)
      if (on) {
        // (a page that failed is asked again on coming near)
        if (P?.failed) {
          P.failed = false
          stack.refresh(n)
        }
        askLay(n)
        // (a page laid whose text needs a slice lost for now, near again: that slice asked again while it stays near)
        if (c?.gen === gen) {
          healFor(n, c.lost)
          // (near again and not in place: its stall clock runs from now)
          if (P && !P.clock && !c.shown) P.clock = clock.later(() => stalled(n, c), PAGE_MS)
        }
      } else {
        queue.delete(n)
        marks.unmark(n)
        // (a commit gone far before it is in place: its drawing went with its nearness (stack.ts goFar), and the hold and the
        // stall clock are the reader's wait for a page near the view; neither stays for it)
        if (P?.clock) {
          clock.clear(P.clock)
          P.clock = 0
        }
        if (holding?.n === n && !holding.faces) letHoldGo(true)
      }
      // (a wait for faces holds for the page in the middle of the view only: a jump away lets the next lay go)
      if (holding?.faces && holding.n !== (stack.centre() || 1)) letHoldGo(true)
      markSoon()
      nearMoved()
    }),
    stack.on('shown', ({ n, key }) => {
      const c = commits.get(n)
      if (!c || keyOf(c) !== key) return
      // (its marks go in the task its drawing is put in place)
      marks.unmark(n)
      c.shown = true
      c.was = null
      // (the layer's first page in place: the pages ahead draw the original's pages now)
      o.aheadGo?.()
      // (a muted commit's drawing in place while its page waits for the faces of its next lay: that wait holds)
      if (holding?.n === n && !holding.faces) letHoldGo()
      else aheadSoon()
    }),
    // (drawn, though its reader has hold of the page before: what is left to wait for is no failure of its own)
    stack.on('ready', ({ n, key }) => {
      const c = commits.get(n)
      const P = recs.get(n)
      if (!c || !P || keyOf(c) !== key) return
      clock.clear(P.clock)
      P.clock = 0
    }),
    stack.on('failed', ({ n, key }) => {
      const c = commits.get(n)
      if (!c || keyOf(c) !== key) return
      warnOnce('a page drawn', new Error(`page ${n}'s drawing failed: its slot shows the original's page`))
      rearm.add(n)
      uncommit(n)
      failed(n)
      if (holding?.n === n) letHoldGo()
    }),
    stack.on('scale', () => {
      // (a page that failed asked again on a zoom)
      for (const [n, P] of recs)
        if (P.failed && stack.near(n)) {
          P.failed = false
          stack.refresh(n)
          askLay(n)
        }
    }),
    // (a slice lost for now come: the pages whose lay met it laid again, as a row that lands otherwise lays them)
    faces.healed?.((key) => {
      layAgain((_, lost) => lost.includes(key))
      markSoon()
    }) ?? (() => {}),
  ]
  const onScroll = () => {
    // (the pages given up at PAGE_MS, and the failed, asked again on the next scroll where they are near)
    if (!rearm.size) return
    const again = [...rearm]
    rearm.clear()
    for (const n of again) {
      const P = rec(n)
      P.stalled = false
      P.failed = false
      if (stack.near(n)) {
        stack.refresh(n)
        askLay(n)
      }
    }
  }
  const scroller = stack.element.parentElement
  scroller?.addEventListener('scroll', onScroll, { passive: true })

  return {
    setDocuments(d) {
      original = d.original
      if (composed !== d.composed) {
        texts.clear()
        forget()
      }
      composed = d.composed
      groups = d.groups
      stack.refresh()
      layNear()
    },
    setLayer(next, nextRows) {
      // (the same layer whatever object carries it: its parts are read once)
      if (layer?.part !== next?.part) {
        parts.clear()
        members.clear()
        toggleOf.clear()
        firstTold = false
        forget()
      }
      layer = next
      unrows?.()
      rows = nextRows
      if (layer && rows) void renderingOnce()
      unrows =
        rows?.on(() => {
          layAgain((read) => moved(read, rowsView))
          // (a row in: the pages waiting laid again, and the pages another generation still shows where these rows have
          // ended; a committed page is final)
          for (const [n, p] of pages) {
            const c = commits.get(n)
            if ((!c || c.gen !== gen) && !committed(p) && stack.near(n)) askLay(n)
          }
          if (rows?.done) for (const [n, c] of commits) if (c.gen !== gen) askLay(n)
          markSoon()
          aheadSoon()
        }) ?? null
      newGeneration()
    },
    setClasses(next) {
      if (sameClasses(next, classes)) return
      const [was, before] = [classes, gen]
      classes = next
      if (!layer || !rows) return markSoon()
      newGeneration()
      for (const [n, c] of [...commits]) {
        const on = membersOnPage(c.part)
        const turned = on.filter((m) => kindShown(toggleKind(m), was) !== kindShown(toggleKind(m), next))
        // (a page with nothing of a kind turned on or off is laid by this choice as it was by the one before)
        if (!turned.length && c.gen === before) c.gen = gen
        // (what is put back to the original goes back now, by itself, whatever else is on its way for the page)
        const off = new Set(turned.filter((m) => !kindShown(toggleKind(m), next)).map((m) => m.ord))
        const page = without(c.page, c.part, (m) => off.has(m.ord))
        if (page === c.page) continue
        Object.assign(c, { page, tick: ++tick })
        if (hides(page)) groups?.set(page)
        else uncommit(n)
        stack.back(n)
      }
    },
    setShown(on) {
      if (shown === on) return
      shown = on
      markSoon()
      if (!on) stopAhead()
    },
    laid: (n) => commits.get(n)?.page ?? null,
    async lay(n, signal) {
      if (disposed || !shown || !composed || !groups || !layer || signal.aborted) return null
      const mine = gen
      const c = commits.get(n)
      if (c && c.gen === mine) return c.page
      if (settledOriginal(n)) return null
      const part = await partFor(n).catch(() => null)
      if (!part || signal.aborted || mine !== gen || disposed) return null
      const now = commits.get(n)
      if (now && now.gen === mine) return now.page
      const got = layRead(part)
      if (!committed(got.page) || !hides(got.page)) return null
      pages.set(n, got.page)
      commit(n, { ...got, part })
      return commits.get(n)?.page ?? null
    },
    async region(n, box, scale, signal) {
      for (;;) {
        const c = commits.get(n)
        if (!c || c.gen !== gen || !shown || signal.aborted || disposed) return null
        const key = keyOf(c)
        const got = await stack.read(n, key, signal, (d) => regionOf(stack, o.kit, n, d, box, scale))
        if (signal.aborted) {
          if (got) dropAll(got.el)
          return null
        }
        if (!got) {
          // (laid again while it was read, another generation's: the new one read)
          if (commits.get(n) === c) return null
          continue
        }
        // (its drawing holds fewer pixels than the scale asks (a kept panel zoomed past the pane's scale, a page view past PDF.js's
        // canvas cap): the box drawn anew at the device's pixels, in the scheduler's turn, each canvas within the cap its page
        // view is drawn under (the best it can past it); its copy where that gives it no more pixels, or where the drawing fails)
        const dpr = globalThis.devicePixelRatio || 1
        const r = Math.min(dpr, Math.sqrt(got.cap / (got.size[0] * got.size[1])))
        const doc = composed,
          g = groups
        if (!doc || !g || Math.max(1, Math.round(got.size[0] * r)) <= got.px) return got.el
        const drawn = await stack
          .turn(n, key, signal, () =>
            regionAnew(c.page, (k) => doc.getPage(k), box, {
              css: scale * PDF_TO_CSS,
              r,
              laid: g.laid,
              crops: g.crops,
              signal,
            }),
          )
          .catch((e: unknown) => {
            warnOnce("a preview's region drawn anew", e)
            return null
          })
        if (signal.aborted) {
          for (const x of drawn ?? []) dropCanvas(x)
          dropAll(got.el)
          return null
        }
        if (drawn) {
          for (const x of got.el.querySelectorAll<HTMLCanvasElement>(':scope > canvas')) dropCanvas(x)
          // (named as the copy's canvases are: the region's sheet lays the crops on the page by their blend)
          drawn.forEach((x, i) => {
            x.className = i ? 'axt-pv-crops' : 'axt-pv-page'
          })
          got.el.prepend(...drawn)
        }
        return got.el
      }
    },
    page: (n) => pages.get(n) ?? commits.get(n)?.page ?? null,
    muted: (n) => {
      const c = commits.get(n)
      const key = stack.showing(n)
      return (!!c && c.gen !== gen) || (!!key?.startsWith('laid:') && key !== (c && keyOf(c)))
    },
    settled: (n) => settledOriginal(n),
    waits: (n) => !commits.has(n) && !rows?.done && !!pages.get(n)?.wait.rows.some((id) => !rows?.get(id)),
    over: () => !!rows?.done && [...commits.values()].some((c) => c.shown && c.gen === gen),
    member: (ord) => members.get(ord) ?? null,
    generation: () => gen,
    async layAll({ signal, gen: asked, progress }) {
      const l = layer
      const same = () => {
        if (gen !== asked || layer !== l) throw new GenerationChanged()
      }
      same()
      if (!l || !rows) return null
      const out = new Map<number, Page>()
      for (let n = 1; n <= l.pages; n++) {
        if (signal.aborted) throw new DOMException('the export was cancelled', 'AbortError')
        same()
        const c = commits.get(n)
        let page: Page | null = c && c.gen === gen ? c.page : null
        if (!page) {
          const part = await partFor(n)
          if (part) {
            // (its faces loaded and laid again, as a page near the view waits for them: a few rounds at most, a slice a text
            // of its own needs at each)
            // (over the rows as ended: the files are offered once the translation the view waits for is final, chrome/model.ts
            // `download`; a unit with no row there is the original's, as the reader shows it)
            const lay = () => held(lostIn(() => o.lay(part, endedView))[0], part)
            let got = lay()
            for (let round = 0; got.wait.faces.length && round < 4; round++) {
              await faces.ready(got.wait.faces, () => !signal.aborted)
              got = lay()
            }
            if (got.wait.faces.length) throw new Error(`page ${n}: its faces could not be had`)
            page = got
          }
        }
        same()
        if (page && hides(page)) out.set(n, page)
        progress?.(n, l.pages)
        // (a turn between pages: the page stays answerable while a long paper is laid)
        await new Promise((ok) => setTimeout(ok, 0))
      }
      same()
      return out
    },
    on: onOf<ComposerEvents>(listeners),
    timings: () => timings,
    details: () => details,
    probe() {
      return {
        laidPages: Array.from({ length: stack.pages }, (_, i) => i + 1).filter(
          (n) => commits.has(n) || stack.showing(n)?.startsWith('laid:'),
        ).length,
        pagesLaid: pages.size,
        parts: parts.size,
        ...counts,
        gen,
        muted: [...commits].filter(([, c]) => c.gen !== gen).length,
        marked: marks.pages().length,
        aheadRunning: aheadAc ? 1 : 0,
        busy: viewBusy() ? 1 : 0,
        aheadOk: aheadOk() ? 1 : 0,
        target: rows?.target ?? '',
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const f of offs) f()
      scroller?.removeEventListener('scroll', onScroll)
      unrows?.()
      stopAhead()
      if (holding) clock.clear(holding.timer)
      for (const P of recs.values()) clock.clear(P.clock)
      marks.dispose()
      // (with a glance, the reader's to take off as it closes: a glance may stand after the layer's code)
      if (!GLANCE) o.root?.removeAttribute(ATTRIBUTE)
      o.settle?.(null)
      commits.clear()
      pages.clear()
      listeners.clear()
    },
  }
}

export type { Laid }

export { onPage } from './turn.ts'
