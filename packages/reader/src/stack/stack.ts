// The page stack (both panes are one kind of thing): a slot for every page of a document, all under one scale,
// each slot PDF.js's own page view of what that page shows now, drawn by the reader's one scheduler (in view, then near).
// Built for the right pane first; the left is put on it only if it matches the left PDF.js's viewer draws.
//
// - **Slots.** A slot is the page's box, sized by PDF.js's own rule (setLayerDimensions: `round(down, var(--total-scale-factor)
//   × the page's size, var(--scale-round-x))`) under the stack's `--scale-factor`, so that a slot of either pane and a page box of
//   PDF.js's viewer of the same page at the same scale are the same box, with nothing measured. The stack knows no page's box
//   itself: it asks its owner at each need (`frame(n)`), who tells it where one is another than it was (`framed(n)`), and has it
//   known before a picture of the page is drawn (`boxed(n)`). In the reader the one place it is known is the left's page view
//   (panes/boxes.ts), so no page has two boxes, and no picture stands in a box that is not its own.
// - **What a slot shows** is asked of the owner (`contentOf(n)`): a page view (a document, the optional content it is drawn
//   with, whether PDF.js's own text and annotation layers are on it, and what is laid over it), the left's own drawing of the
//   page (`left`: a copy of the left pane's canvas while the page waits for its layer, docs/PDF-READER.md §11.7, no second
//   render), or the skeleton of a page of text (no original to draw). A page view is drawn beside the shown one and swapped in,
//   in one task, once it has drawn: the slot's size and the pane's scroll never change, and nothing blank shows. An original's
//   page may have a translation to lie over it (`cover`), made of the pixels the slot holds: with the page under it as it is, that
//   alone is drawn and changed. Whichever it is, a slot has the picture its reader sees, the one that comes next, seen by nobody
//   until the slot has taken it, and the one on its way out, over what took its place: one at a time, and never under the reader's
//   hand (`put`, `leave`). Drawn is
//   finished at the scale it stands at: PDF.js's draw resolves as well where it gave its drawing up (a page view reset by a new
//   scale while it drew), and such a page view is drawn again at its turn (the reset's ask, which the scheduler keeps for a
//   job asked while it runs), the slot showing what it showed meanwhile (on staging, the relayout's fit landing while a page
//   drew left it in place undrawn, in view, until a zoom).
// - **Near and far.** A slot one pane's height above or below the view is near (an IntersectionObserver, which sees a slot where
//   it shows, the follower's transform and all: nothing is lent). A far slot lets its drawing go, canvas and all, but a laid
//   page's (one with an overlay), which is kept off the view within the device's budget, the farthest from the view let go
//   first, and put back as it comes near (no flash coming back, §11.8); and a page that holds the focus, kept in place until
//   the focus leaves it (read a task later: a native Tab clears the focus before it arrives at the next link). A kept drawing
//   stays in its slot out of the layout tree (`data-axt-kept` on the slot, `display: none` on its holder: styles.ts says why):
//   every face added to the document re-lays every text node laid out, and a reader keeping a whole paper's drawings in layout
//   paid that over 41-49k objects a time (verification/reader-perf.md §1); its slot keeps its box, so the pane's height, the
//   sync's places and the near observer never see it go.
// - **Scale.** One scale for every slot; a zoom's steps scale the page views by CSS at once and draw them again `drawingDelay`
//   after the last (PDF.js's own update), the stack marked `data-axt-scaling` from the first step to TEXT_BACK_MS after the
//   redraw (the laid pages' text layers out of layout meanwhile, styles.ts); a laid page's own drawings (its crops) drawn again
//   RECOPY_MS after the last change (`again`). `scale` is told once the layout stands at the new scale, `drawn` each time a page
//   is drawn at it.
// - **Focus.** A slot's content going (swapped) gives the focus back to the link of the same rank in what took its place, else to
//   the slot (a stop of its own), so it never falls to <body>.
// - **Detail.** At a high zoom PDF.js draws a page at a lower resolution and the part in view sharp (its detail view): the stack
//   tells each page view in view its visible area after a scroll and a scale (`updateVisibleArea`, public), and draws its detail
//   view through the scheduler.
// - **Parsed pages.** PDF.js keeps a page's operator list and decoded images until its `cleanup()`; a page view's reset keeps
//   them. A page of a laid page's document is kept parsed for the last WARM_PAGES pages let go (WARM_PAGES), the
//   oldest cleaned up past it; a page of the original's document is cleaned up only where the left does not hold it (`shared`:
//   never a page the other pane still shows).
import type { PageViewport, PDFDocumentProxy } from 'pdfjs-dist'
import type { PDFPageView } from 'pdfjs-dist/web/pdf_viewer.mjs'
import { onOf } from '../listeners.ts'
import type { Kit } from '../pdfjs/kit.ts'
import { backgroundTurn, type Clock, pause } from './clock.ts'
import type { Job, Scheduler } from './scheduler.ts'

/** a document's optional content configuration, as PDF.js reads it */
export type OptionalContentConfig = Awaited<ReturnType<PDFDocumentProxy['getOptionalContentConfig']>>
/** CSS px a PDF unit at scale 1 (PDF.js's PixelsPerInch.PDF_TO_CSS_UNITS) */
export const PDF_TO_CSS = 96 / 72
/** how far past the view a slot is near: one pane's height above and below */
const NEAR = '100% 0px 100% 0px'
/** how long after a keyboard's jump the slot jumped to may still take the focus when it comes to show its page, ms: the
 *  jump's scroll brings it near within a frame or two, and a slot that comes near later is the reader's own scroll.
 *  Unmeasured */
const FOCUS_WAIT_MS = 2000
/** how long after a zoom's or a pinch's steps are drawn again the laid pages' text layers stay out of style and layout (ms):
 *  steps a little further apart than their drawing delay find them still out (PDF-READER
 *  §11.11); unmeasured */
const TEXT_BACK_MS = 500
/** how long after a zoom's last step a laid page's own drawings (its crops) are drawn again, ms: PDF.js draws its page
 *  STEP_DELAY (400 ms) after it, and the 200 ms past that are unmeasured */
const RECOPY_MS = 600
/** the longest a laid page's drawing waits for the left's page being drawn before it is put in place, ms:
 *  the two panes paint within one frame of each other, the left first, unless the left is slower than this.
 *  It is past the 1.21 to 1.24 s the left's page took alone on 2602.23285v2's page 8 at k 2, measured in PDF-READER §11.8 */
const LEFT_WAIT_MS = 1500
/** the pages of a laid page's document kept parsed (operator lists, decoded images) after their drawings go */
const WARM_PAGES = 4
/** a picture's fade, ms: out over what took its place, or in over the original it is laid on */
const FADE_MS = 240
/** how long the left's copy waits for a translation on its way, ms: with a paper's files cached, nine translations in ten stood
 *  209 ms after a jump, 281 on the page under the one jumped to (measured 2026-12-28, PDF-READER §11.8) */
const SOON_MS = 250
/** the mark of a slot whose drawing is kept off the view: the reader's sheet holds the drawing out of the layout tree */
const KEPT = 'data-axt-kept'
/** the most device pixels of laid pages' drawings kept off the view on any device
 *  (docs/PDF-READER.md §11.8): 128 MiB at the 4 bytes a pixel a copy costs, some six and a half A4 pages at 120 % on a 2x
 *  screen, each measured at 19.6 MiB of the GPU process's memory in Chromium 153 on Metal */
export const KEEP_PIXELS = 2 ** 25
/** the most device pixels of those drawings kept on iOS and iPadOS (IOS_KEEP_PIXELS, §11.8): 32 MiB, under a third of
 *  the browser's lowest canvas cap reported there (about 200 MB on an iPhone SE before Safari 17, WebKit bug 195325), as
 *  its WebKit tells no memory and kills a tab past its process's limit */
export const IOS_KEEP_PIXELS = 2 ** 23
/** the share of a device's memory the kept drawings may take (KEEP_SHARE, §11.8) */
const KEEP_SHARE = 1 / 64
/** the memory a device is taken to have where the browser tells none, GiB as `navigator.deviceMemory` states it
 *  (KEEP_MEMORY_GB, §11.8); a ruling, unmeasured */
const KEEP_MEMORY_GB = 4
/** PDF.js's page view states (pdf_viewer.mjs RenderingStates) */
const INITIAL = 0,
  FINISHED = 3

/**
 * The device pixels of laid pages' drawings kept off the view on this device: KEEP_SHARE of its memory (`deviceMemory`, GB,
 * where the browser tells it, else KEEP_MEMORY_GB) at 4 bytes a pixel, never fewer than two of its screens' pixels, never more
 * than KEEP_PIXELS, nor than IOS_KEEP_PIXELS on iOS or iPadOS
 */
export function keepBudget(o: { deviceMemory?: number; screenPixels?: number; ios?: boolean } = {}): number {
  const gb =
    typeof o.deviceMemory === 'number' && Number.isFinite(o.deviceMemory) && o.deviceMemory > 0
      ? o.deviceMemory
      : KEEP_MEMORY_GB
  const byMemory = Math.floor((gb * 2 ** 30 * KEEP_SHARE) / 4)
  const floor =
    typeof o.screenPixels === 'number' && Number.isFinite(o.screenPixels) && o.screenPixels > 0 ? 2 * o.screenPixels : 0
  return Math.min(o.ios ? IOS_KEEP_PIXELS : KEEP_PIXELS, Math.max(byMemory, floor))
}
/** the kept drawings let go past `budget` (device pixels), in order: the farthest from page `at` (the page in the middle of the
 *  view) first, the one kept longest first between two as far */
export function pastBudget(kept: readonly { n: number; px: number }[], at: number, budget: number): number[] {
  let total = kept.reduce((a, x) => a + x.px, 0)
  const left = [...kept]
  const out: number[] = []
  while (total > budget && left.length) {
    let far = 0
    for (let i = 1; i < left.length; i++)
      if (Math.abs((left[i] as { n: number }).n - at) > Math.abs((left[far] as { n: number }).n - at)) far = i
    const [x] = left.splice(far, 1) as [{ n: number; px: number }]
    total -= x.px
    out.push(x.n)
  }
  return out
}
/** whether the browser runs on iOS or iPadOS (an iPad says it is a Mac, with a touch screen): its WebKit, whatever its name */
export const onIos = (
  nav: { userAgent?: string; maxTouchPoints?: number } | undefined = globalThis.navigator,
): boolean =>
  !!nav &&
  (/\biP(?:hone|ad|od)\b/.test(nav.userAgent ?? '') ||
    (/\bMacintosh\b/.test(nav.userAgent ?? '') && (nav.maxTouchPoints ?? 0) > 1))
const deviceKeep = (): number => {
  const g = globalThis as { navigator?: { deviceMemory?: number }; screen?: { width?: number; height?: number } }
  const dpr = globalThis.devicePixelRatio || 1
  return keepBudget({
    ...(g.navigator?.deviceMemory !== undefined ? { deviceMemory: g.navigator.deviceMemory } : {}),
    screenPixels: (g.screen?.width ?? 0) * (g.screen?.height ?? 0) * dpr * dpr,
    ios: onIos(),
  })
}

/** a page view of a document: what a slot shows of a page that is drawn */
export interface ViewContent {
  kind?: 'view'
  /** equal keys are the same drawing: a content of the key shown is not drawn again */
  key: string
  doc: PDFDocumentProxy
  /** the optional content it is drawn with; null: the document's own (read once by the owner, never per render) */
  config: Promise<OptionalContentConfig> | null
  /** PDF.js's own text layer and links over it (a page that is arXiv's); a laid page brings its own in `over` */
  own: boolean
  /** what is laid over the page view once it has drawn (the composed page's overlay, text layer, links): made then, in the
   *  drawing's own turn of the scheduler, before the swap */
  over: ((at: SlotAt) => Promise<HTMLElement | null> | HTMLElement | null) | null
  /** what is laid over drawn again at a new scale, RECOPY_MS after a zoom (the crops), in the slot's turn of the scheduler */
  again?: ((over: HTMLElement, at: SlotAt) => Promise<void>) | null
  /** what is laid over cut again for the area its page view's detail canvas draws (the crops at that canvas's resolution),
   *  once that canvas is drawn; `area` null where the page view draws none any more. Whether they stand for it once done */
  detail?: ((over: HTMLElement, at: SlotAt, area: DetailArea | null) => Promise<boolean>) | null
  /** what is laid over let go while the drawing is kept off the view, a small copy kept of it (the crops' page-sized bitmap: a
   *  far page holds one bitmap, its page view's): the device pixels the copy holds */
  away?: ((over: HTMLElement) => number) | null
  /** what `away` let go put back from its copy, in the caller's task, as it was: false where no copy fits (the scale moved while
   *  it was far), to be drawn anew (`again`) before the drawing is shown; `at` null: at the scale it was let go at, always */
  back?: ((over: HTMLElement, at: SlotAt | null) => boolean) | null
  /** what is laid over let go with its drawing (its text layer out of PDF.js's registry) */
  free?: ((over: HTMLElement) => void) | null
  /** an original's page: a translation to lie over it as it is drawn */
  cover?: CoverContent | null
}
/** a translation of a page made of the original's own drawing in its slot, with nothing under it drawn again (a glance) */
export interface CoverContent {
  kind: 'cover'
  key: string
  /** drawn over the pixels the slot holds (`Stack.pixels`), given up at `signal`: what of it can be read, all of it where another
   *  lies there (`over`). In the task it is asked in where it can be, so that a page comes back with it. Null: nothing to show */
  over(at: { signal: AbortSignal; over: boolean }): Promise<HTMLElement | null>
}
/** the left pane's own drawing of the page, copied (no second render), while it waits for its layer; `fallback` drawn where the
 *  left's drawing of it fails */
interface LeftContent {
  kind: 'left'
  key: string
  fallback: ViewContent
  /** its translation waits for its turn alone: the copy waits for it, SOON_MS at most */
  soon?: boolean
  cover?: CoverContent | null
}
/** a page of text in grey, while there is no original to draw */
interface SkeletonContent {
  kind: 'skeleton'
  key: string
}
export type PageContent = ViewContent | LeftContent | SkeletonContent
/** where a page view's detail canvas stands (PDF.js's detail view, past its canvas cap): its box in the page view's viewport
 *  (CSS px) and its pixels */
export type DetailArea = { left: number; top: number; width: number; height: number; px: readonly [number, number] }
/** a detail canvas's area read off it: its box (PDF.js stands it by shares of the page's frame, PDFPageDetailView.draw) and its
 *  pixels; null where it states none */
export function detailAreaOf(
  canvas: { width: number; height: number; style: { left: string; top: string; width: string; height: string } },
  vp: { width: number; height: number },
): DetailArea | null {
  const share = (v: string) => (v.endsWith('%') ? Number.parseFloat(v) / 100 : Number.NaN)
  const [l, t, w, h] = [canvas.style.left, canvas.style.top, canvas.style.width, canvas.style.height].map(share) as [
    number,
    number,
    number,
    number,
  ]
  if (![l, t, w, h].every(Number.isFinite) || !(w > 0) || !(h > 0) || !canvas.width || !canvas.height) return null
  return {
    left: l * vp.width,
    top: t * vp.height,
    width: w * vp.width,
    height: h * vp.height,
    px: [canvas.width, canvas.height],
  }
}

/** a slot as `over` is given it: its page, the page view drawn, its viewport, aborted once that drawing goes */
export interface SlotAt {
  n: number
  view: PDFPageView
  viewport: PageViewport
  signal: AbortSignal
}

export interface StackEvents {
  /** page n drawn at `scale` with the content `key` (its first drawing at a scale, or again) */
  drawn: { n: number; scale: number; key: string; detail: boolean }
  /** the layout stands at a new scale */
  scale: { scale: number }
  near: { n: number; on: boolean }
  /** slot n come into the view, or gone from it: each change of `inView(n)`, told once every slot of the same word of the
   *  observer has its own (a slot drawn while it was near and scrolled into the view has no other event: nothing of it is
   *  drawn then) */
  view: { n: number; on: boolean }
  /** what is in view of slot n, which has a cover, told anew as the stack reads it (a scroll, a zoom at rest, a drawing of it):
   *  its box in the page view's viewport. Nothing while a zoom goes on or the left's page is still to be drawn at its scale */
  area: { n: number; seen: readonly [number, number, number, number] }
  /** a content swapped in, or what lies over it */
  shown: { n: number; key: string; swapMs: number; drawMs: number }
  /** a page view drawn whole, to be put in its place: from here it waits for its reader's hand alone (`put`) */
  ready: { n: number; key: string }
  /** a page view's drawing, or what is laid over it, failed: let go, the slot keeps what it shows */
  failed: { n: number; key: string }
}
type Listener<K extends keyof StackEvents> = (e: StackEvents[K]) => void

/**
 * The page boxes' rounding the reader's panes share. PDF.js floors a page box to a multiple of its canvas's pixel fraction as
 * it draws it (`--scale-round-x`, `-y`: from the output scale, which a large page at a high zoom restricts), so that a page drawn
 * on one pane and not yet on the other would be a few pixels apart (2307.16209v1 p2 at 2.37: 1894 against 1899 px). The rounding
 * is a function of the page's viewport and the screen alone, so the first drawing of page n at a scale tells it for every pane
 */
interface Rounding {
  get(n: number, scale: number): readonly [string, string] | null
  set(n: number, scale: number, x: string, y: string): void
  on(f: (n: number) => void): () => void
}
export function roundingTable(): Rounding {
  const at = new Map<number, { scale: number; x: string; y: string }>()
  const listeners = new Set<(n: number) => void>()
  return {
    get(n, scale) {
      const r = at.get(n)
      return r && r.scale === scale ? [r.x, r.y] : null
    },
    set(n, scale, x, y) {
      const r = at.get(n)
      if (r && r.scale === scale && r.x === x && r.y === y) return
      at.set(n, { scale, x, y })
      for (const f of [...listeners]) f(n)
    },
    on(f) {
      listeners.add(f)
      return () => listeners.delete(f)
    },
  }
}

/** the left pane's pages, as a slot that shows the left's drawing reads them */
interface LeftPages {
  /** the left's canvas of page n where it is drawn at its page view's scale now, else null */
  canvas(n: number): HTMLCanvasElement | null
  /** the left's page box of page n (its loading mark is mirrored from its classes), or null */
  box(n: number): HTMLElement | null
  /** resolves once the left's page n is drawn where it is being drawn now (in the task it is told drawn in), else null */
  drawing(n: number): Promise<void> | null
  /** whether the left holds page n (its page view drawn or being drawn): its parse is the left's then */
  holds(n: number): boolean
}

interface StackOptions {
  scroller: HTMLElement
  kit: Kit
  scheduler: Scheduler
  clock: Clock
  /** the page's accessible name in the interface's language */
  name(n: number): string
  /** page n's box as it is known now, at any scale: its size, its turn, its unit; null: no document */
  frame(n: number): PageViewport | null
  /** page n's own box to be known by the owner (`frame`, `framed`) before a picture of the page is put in its slot; none: it is */
  boxed?(n: number): true | Promise<boolean>
  /** PDF.js's link service for a page view's own annotation layer (its links), or null for none */
  links: unknown | null
  /** the boxes' rounding shared with the reader's other pane (default its own) */
  rounding?: Rounding
  /** the device pixels of laid pages' drawings kept off the view (a host's own; 0 keeps none); default the device's
   *  (keepBudget) */
  keepPixels?: number
  /** the left pane's pages (a slot showing the left's drawing, a laid page waiting for the left's, parses shared) */
  left?: LeftPages
  /** the paper's language, on the text layer of a page view of the original's words (docs/PDF-READER.md §13) */
  sourceLang?: string
  warn?(what: string, e: unknown): void
}

interface Drawing {
  key: string
  content: PageContent | CoverContent
  holder: HTMLElement
  /** its page view (a page view's content), else null */
  view: PDFPageView | null
  over: HTMLElement | null
  /** an original's page: the translation that lies over it */
  cover: Drawing | null
  /** the copy of the left's canvas it shows (a left content's; out of its holder while it waits for a translation), else null */
  copy: HTMLCanvasElement | null
  /** the scale its canvas (a left content's: the left's) was last drawn at; 0: not yet */
  drawnAt: number
  /** the canvas it shows where its page view's last drawing was given up, until it is drawn again (`drawKept`) */
  was: HTMLCanvasElement | null
  job: Job | null
  detailJob: Job | null
  /** whether its overlay holds crops cut for its page view's detail canvas */
  detailCrops: boolean
  againJob: Job | null
  /** its page view's drawing, ms */
  drawMs: number
  /** aborted once it goes (its overlay's renders with it) */
  ac: AbortController
  /** a left content's: waiting for the left's drawing (its loading mark mirrored meanwhile) */
  mirror: MutationObserver | null
  /** a drawing of a page ahead (drawn while its slot is far, kept off the view): told whether it is kept */
  ahead: ((kept: boolean) => void) | null
  /** whole, the left's page drawn: it takes its place as the slot can take it (`put`) */
  ready?: true
  /** the document's time as its pixels were first in its slot */
  since?: number
}
/** a page's picture: the drawing shown, the one that comes next (a page, or a cover for the page shown), and the end of the one
 *  on its way out over what took its place (`leave`). There is no fourth, and `contentOf` alone says which is to come */
interface Slot {
  n: number
  div: HTMLElement
  shown: Drawing | null
  next: Drawing | null
  going?: (() => void) | null
  near: boolean
  inView: boolean
  /** a laid drawing kept off the view (its device pixels), else 0; when it was kept (an order) */
  kept: number
  keptAt: number
  /** the reads of its drawing waiting for it to be whole (stack.read) */
  readers: Set<Reader>
}
/** a read of a slot's drawing of content `key` waiting for it: served with the drawing whole, or null where it will not be */
interface Reader {
  key: string
  serve(d: Drawing | null): void
}
/** what a read of a slot's drawing is given, whole, in the task it reads it in: its page view and what is laid over it */
export interface Drawn {
  view: PDFPageView
  over: HTMLElement | null
}

export interface Stack {
  /** the stack element (what the follower's transform moves) */
  readonly element: HTMLElement
  readonly pages: number
  readonly scale: number
  /** one slot a page of `doc`, sized by `frame`; null: no slot */
  layout(doc: Pick<PDFDocumentProxy, 'numPages'> | null, scale: number): void
  /** page n's box is another than it was: its slot sized by it */
  framed(n: number): void
  /** the document let go, the slots kept at their sizes: every drawing let go, near slots asked again (the skeleton) */
  blank(): void
  /** the scale of every slot; `drawingDelay` ≥ 0: CSS at once, drawn again that long after (a zoom's step) */
  setScale(scale: number, drawingDelay?: number): void
  /** what slot n is to show (asked at each need); set by the owner */
  contentOf: (n: number) => PageContent | null
  /** slot n's content (every slot's without n) asked again: drawn where near and changed */
  refresh(n?: number): void
  /** slot n's translation holds what its reader has put back to the original: it gives way to what its slot is to show, the
   *  original too, and a far page's is let go */
  back(n: number): void
  /** the left's page n drawn (`ok` false where its drawing failed): a slot showing its drawing takes it again */
  leftDrawn(n: number, ok: boolean): void
  /** slot n's content drawn now though the slot is far (a page ahead), after the view's own drawings, and kept off the view
   *  within the budget: resolves whether it is kept (false: let go, failed, or given up by `signal`) */
  ahead(n: number, signal: AbortSignal): Promise<boolean>
  /**
   * Slot n's drawing of content `key` read by `f` in a task in which it is whole: at once where it is (in view, near, or kept off
   * the view: parked is no less drawn), else once it is drawn (a near slot's at its turn; a far one's drawn as a page ahead is, and
   * kept or let go after the read as any far drawing is; one a zoom reset while it was kept drawn again). The one answer to "can
   * this page's drawing be read now": nothing else says ready. Null where it will not be: the slot is to show another content, its
   * drawing failed, the stack went, or `signal` gave it up (whose drawing made for it alone is let go). Nothing is remembered: a
   * read after a null asks again
   */
  read<T>(n: number, key: string, signal: AbortSignal, f: (d: Drawn) => T): Promise<T | null>
  /**
   * `draw` run as a drawing of the scheduler's, in the turn of what is on the screen (rank 0): one at a time with the panes'
   * drawings, never beside them. For a drawing of slot n's content `key` that the stack does not hold (a link preview's region
   * drawn at a scale of its own, by its owner). Its result; null where at its turn the slot is to show another content or the
   * stack went, or where `signal` gave it up before it ran
   */
  turn<T>(n: number, key: string, signal: AbortSignal, draw: () => Promise<T>): Promise<T | null>
  page(n: number): HTMLElement | null
  viewport(n: number): PageViewport | null
  /** the content key slot n shows, or null */
  showing(n: number): string | null
  /** the canvas of the original slot n shows, once it is there; null for any other content, or while it is drawn */
  pixels(n: number): HTMLCanvasElement | null
  /** the key of what lies over it, or null */
  covering(n: number): string | null
  near(n: number): boolean
  /** when a page last came near or went far, by the stack's clock */
  nearAt(): number
  inView(n: number): boolean
  /** the page in the middle of the view (its slots in view), or 0 */
  centre(): number
  /** the page the reader is at: of the slots in view, the one with the most of the view's height, or 0 */
  main(): number
  /** whether slot n stands in the view now, by its box and the pane's own (`inView` is the observer's last word of it); a
   *  page with no slot does not */
  stands(n: number): boolean
  /** whether the scheduler is drawing a page view of slot n now (the original's or a laid page's) */
  drawing(n: number): boolean
  focus(n: number): void
  /** the near window held (a pinch shown by transform) and told at its end as it stands then */
  holdNear(on: boolean): void
  /** the pages ahead held (on) or let go: a slot near the view but not in it waits to draw its original's page view meanwhile
   *  (its page view made all the same; one that comes into view is drawn at once: only when a page is drawn changes, never
   *  what) */
  hold(on: boolean): void
  readonly held: boolean
  on<K extends keyof StackEvents>(type: K, f: Listener<K>): () => void
  probe(): Record<string, number>
  dispose(): void
}

const frameNow = () => Number(document.timeline?.currentTime ?? 0)
/** whether the reader has words selected (in `el`, where one is given): nothing changes under a selection */
export const selecting = (el?: Node): boolean => {
  const at = document.getSelection()
  return !!at && !at.isCollapsed && (!el || at.getRangeAt(0).intersectsNode(el))
}
/** whether el is there and under its reader's hand: pressed, or words of it selected */
export const inHand = (el: Element | null): boolean => !!el && (el.matches(':active') || selecting(el))
/** how long the near pages stay where they are before what waits for the view's rest is begun, ms: a page of a steady scroll
 *  comes near every half second or so, a fling's every tenth, as the scroll probe of PDF-READER §11.8 measured them (1,500 px/s,
 *  a fling of 2,600 px, on 1706.03762v7) */
export const SETTLE_MS = 150
/** a turn at background priority once SETTLE_MS have passed since the view last moved, `movedAt`, for what no picture waits for: the
 *  pages laid ahead, by when a page last came near (a steady scroll has time for them between two), and the words of a glance, by
 *  when a pane last scrolled (none are selected while it does). Whether a page is being drawn is no part of it: one whose drawing is
 *  paused may stay so for good, and a reader is not to be without the words of the page beside it as long */
export async function atRest(movedAt: () => number, clock: Clock, signal: AbortSignal): Promise<void> {
  const left = () => movedAt() + SETTLE_MS - clock.now()
  do {
    for (let ms = left(); ms > 0; ms = left()) await pause(clock, ms, signal)
    await backgroundTurn(clock, signal)
  } while (left() > 0)
}
/** drawing d's canvas: its page view's (PDF.js's types say it never has one), else the one put back */
const canvasOf = (d: Drawing | null | undefined) =>
  (d?.view?.canvas as unknown as HTMLCanvasElement | null | undefined) ?? d?.was ?? null
/** drawing d's page view drawn; false where that was given up, the canvas it had shown put back in the same task, so that a page
 *  is never without one, a zoom turned back while it draws or its document gone. PDF.js takes that canvas away with the new
 *  one, and nothing it can be told keeps it; its detail view puts its own back (PDFPageDetailView#draw). The view has it again
 *  as it is drawn, to put the new one in its place, and not before: it scales none whose viewport it has let go */
async function drawKept(d: Drawing, view: PDFPageView): Promise<boolean> {
  const was = canvasOf(d)
  const wrapper = was?.parentNode
  Object.assign(view, { canvas: was })
  d.was = null
  await view.draw()
  if (view.canvas) return true
  if (was && wrapper) wrapper.prepend(was)
  d.was = was
  return false
}
/** a drawing's work, over as well once the drawing is let go: what it waits for of a document destroyed, PDF.js never answers, and
 *  one drawing runs at a time */
const untilGone = (gone: AbortSignal, work: () => Promise<void>) => () =>
  Promise.race([work(), new Promise<void>((done) => gone.addEventListener('abort', () => done(), { once: true }))])
/** what the stack reads of a page view's detail view (PDF.js's PDFPageDetailView): its state, its canvas once drawn, its draw */
type DetailView = { renderingState: number; canvas?: HTMLCanvasElement | null; draw(): Promise<unknown> }
/** a page view's detail view, as the stack reads it */
const detailViewOf = (pv: PDFPageView | null | undefined) => (pv?.detailView ?? null) as unknown as DetailView | null
/** drawing d's crops cut for its page view's detail canvas, standing over `area`, or let go (null): its overlay's `detail`
 *  (docs/PDF-READER.md §11.8); nothing where it has none. `detailCrops` says whether they stand once it is done */
async function detailCut(d: Drawing, n: number, area: DetailArea | null): Promise<void> {
  const c = d.content
  if (!d.view || !d.over || !c || !(c.kind === undefined || c.kind === 'view') || !c.detail) return
  if (area === null) d.detailCrops = false
  const stand = await c.detail(d.over, { n, view: d.view, viewport: d.view.viewport, signal: d.ac.signal }, area)
  if (area !== null) d.detailCrops = stand
}
/** the job that cuts drawing d's crops for `detail`, its page view's detail canvas, once `first` is done (the canvas's draw, or
 *  nothing where it is drawn), while it still stands and the page is in view; `after` once it is done */
function detailJob(
  d: Drawing,
  n: number,
  detail: DetailView,
  o: { stands: () => boolean; inView: () => boolean; first: () => Promise<unknown>; after: () => void },
): Job {
  const job: Job = {
    rank: () => (o.stands() && o.inView() ? 0 : null),
    order: () => n + 0.5,
    run: async () => {
      try {
        await o.first()
        // (the crops in view cut at the detail canvas's resolution, as it stands: docs/PDF-READER.md §11.8)
        const area = detail.canvas && d.view ? detailAreaOf(detail.canvas, d.view.viewport) : null
        if (o.stands() && area) await detailCut(d, n, area)
      } finally {
        // (done, or given up: its canvas's draw cancelled, a cut that throws)
        if (d.detailJob === job) d.detailJob = null
      }
      o.after()
    },
    // (dropped unrun, its page out of view at its turn: the page back asks its cut again)
    dropped: () => {
      if (d.detailJob === job) d.detailJob = null
    },
  }
  return job
}

export function createStack(o: StackOptions): Stack {
  const { scroller, kit, scheduler, clock } = o
  // (a scroller the host's chrome renders holds its own `.pdfViewer`: taken, and left in place, emptied, at the end)
  const given = scroller.querySelector<HTMLElement>(':scope > .pdfViewer')
  const element = given ?? document.createElement('div')
  element.classList.add('pdfViewer', 'axt-stack')
  if (!given) scroller.append(element)
  const keepPixels = typeof o.keepPixels === 'number' ? Math.max(0, o.keepPixels) : deviceKeep()
  const round = o.rounding ?? roundingTable()
  let slots: Slot[] = []
  let gen = 0
  let scale = 1
  let disposed = false
  const listeners = new Map<keyof StackEvents, Set<(e: unknown) => void>>()
  const tell = <K extends keyof StackEvents>(type: K, e: StackEvents[K]) => {
    for (const f of [...(listeners.get(type) ?? [])]) {
      try {
        f(e)
      } catch (err) {
        o.warn?.(`a ${type} listener`, err)
      }
    }
  }
  const counts = { made: 0, released: 0, swaps: 0, keptDropped: 0, restored: 0, copies: 0, agains: 0, cleaned: 0 }
  let redrawTimer = 0,
    textTimer = 0,
    againTimer = 0
  let contentOf: (n: number) => PageContent | null = () => null
  /** whether the pages ahead wait (hold), and the slots whose page view waits for it */
  let aheadHeld = false
  const waiting = new Set<Slot>()
  let nearAt = 0
  /** drawing d of slot s asked of the scheduler, unless it is an original's page view of a slot out of view while the pages
   *  ahead wait */
  function ask(s: Slot, d: Drawing) {
    if (!d.job) return
    if (aheadHeld && !s.inView && isView(d.content) && d.content.own) {
      waiting.add(s)
      return
    }
    scheduler.want(d.job)
  }
  const isView = (c: PageContent | CoverContent): c is ViewContent => c.kind === undefined || c.kind === 'view'
  /** whether `c` is arXiv's own page, whichever view draws it: what a cover may lie over */
  const isOriginal = (c: PageContent | CoverContent): c is ViewContent | LeftContent =>
    c.kind === 'left' || (isView(c) && c.own)

  // ---------------------------------------------------------------- near and in view
  let nearHeld: Map<Element, boolean> | null = null
  const near = new IntersectionObserver(
    (entries) => {
      if (nearHeld) {
        for (const e of entries) nearHeld.set(e.target, e.isIntersecting)
        return
      }
      // (the view's word of the same frame taken first, where it is not told yet: the page in the middle of the view is the new
      // one when a jump's pages come near and the composer picks the first to lay; told after, the composer laid first the near
      // page closest to the page before the jump, which held the lay until drawn (measured 2026-12-17))
      inViewEntries(inView.takeRecords())
      nearEntries(entries.map((e) => ({ target: e.target, on: e.isIntersecting })))
    },
    { root: scroller, rootMargin: NEAR },
  )
  const slotOf = (el: Element): Slot | null => {
    const s = slots[Number((el as HTMLElement).dataset.pageNumber) - 1]
    return s && s.div === el ? s : null
  }
  function nearEntries(entries: { target: Element; on: boolean }[]) {
    for (const e of entries.sort(
      (a, b) =>
        Number((a.target as HTMLElement).dataset.pageNumber) - Number((b.target as HTMLElement).dataset.pageNumber),
    )) {
      const s = slotOf(e.target)
      if (!s || s.near === e.on) continue
      s.near = e.on
      if (s.near) {
        if (s.kept) unkeep(s, false)
        keptForFocus.delete(s)
        want(s)
      } else goFar(s)
      nearAt = clock.now()
      tell('near', { n: s.n, on: s.near })
    }
  }
  function inViewEntries(entries: IntersectionObserverEntry[]) {
    if (!entries.length) return
    const turned: Slot[] = []
    for (const e of entries) {
      const s = slotOf(e.target)
      if (!s) continue
      if (s.inView !== e.isIntersecting) turned.push(s)
      s.inView = e.isIntersecting
      if (!s.inView) s.going?.()
      if (s.inView && waiting.delete(s))
        for (const d of [s.next, s.shown]) if (d?.view?.renderingState === INITIAL) ask(s, d)
    }
    areaSoon()
    for (const s of turned) tell('view', { n: s.n, on: s.inView })
  }
  // (a pixel in: a slot whose edge is at the view's, nothing of it shown, meets the root as one in view does)
  const inView = new IntersectionObserver(inViewEntries, { root: scroller, rootMargin: '-1px 0px' })

  // ---------------------------------------------------------------- sizes
  const viewportAt = (n: number): PageViewport | null => o.frame(n)?.clone({ scale: scale * PDF_TO_CSS }) ?? null
  function size(s: Slot) {
    const vp = viewportAt(s.n)
    if (!vp) return
    kit.lib.setLayerDimensions(s.div as HTMLDivElement, vp, true, false)
    const unit = (vp as unknown as { userUnit?: number }).userUnit ?? 1
    if (unit !== 1) s.div.style.setProperty('--user-unit', String(unit))
    else s.div.style.removeProperty('--user-unit')
    const r = round.get(s.n, scale)
    for (const [v, x] of [
      ['--scale-round-x', r?.[0] ?? ''],
      ['--scale-round-y', r?.[1] ?? ''],
    ] as const) {
      if (s.div.style.getPropertyValue(v) === x) continue
      if (x) s.div.style.setProperty(v, x)
      else s.div.style.removeProperty(v)
    }
  }
  /** a slot's rounding as its page view drew it (PDF.js sets --scale-round-x on its page box as it sizes its canvas), told to
   *  every pane */
  function rounding(s: Slot) {
    const div = s.shown?.view?.div
    if (!div || !s.shown) return
    round.set(
      s.n,
      s.shown.drawnAt,
      div.style.getPropertyValue('--scale-round-x'),
      div.style.getPropertyValue('--scale-round-y'),
    )
  }
  const unround = round.on((n) => {
    const s = slots[n - 1]
    if (s) size(s)
  })

  // ---------------------------------------------------------------- drawings
  const rankOf = (s: Slot) => (!s.near ? null : s.inView ? 0 : 1)
  /** whether slot s shows a translation its page's content is no longer: a picture, which the sheets scale and nothing draws
   *  again, near or far (what it was drawn from is gone with its document, or its groups are another's) */
  const picture = (s: Slot, d = s.shown) => !!d?.over && d.key !== contentOf(s.n)?.key
  const holderOf = () => {
    const holder = document.createElement('div')
    holder.className = 'axt-slot-view'
    return holder
  }
  const drawingBase = (key: string, content: Drawing['content'], holder: HTMLElement): Drawing => ({
    key,
    content,
    holder,
    view: null,
    over: null,
    cover: null,
    copy: null,
    drawnAt: 0,
    was: null,
    job: null,
    detailJob: null,
    detailCrops: false,
    againJob: null,
    drawMs: 0,
    ac: new AbortController(),
    mirror: null,
    ahead: null,
  })
  /** a drawing of `content` for slot s: a page view in a holder of its own, out of the slot until it has drawn; the left's
   *  drawing (shown at once: its copy, or the left's loading mark until it comes); the skeleton */
  function drawingOf(s: Slot, content: PageContent): Drawing | null {
    if (content.kind === 'skeleton') {
      const holder = holderOf()
      holder.append(skeleton(s.n))
      return drawingBase(content.key, content, holder)
    }
    if (content.kind === 'left') return leftDrawing(s, content)
    return viewDrawing(s, content)
  }
  function viewDrawing(s: Slot, content: ViewContent): Drawing | null {
    const vp = viewportAt(s.n)
    if (!vp) return null
    const holder = holderOf()
    const V = kit.viewer
    const bus = new V.EventBus()
    const view = new V.PDFPageView({
      container: holder,
      id: s.n,
      scale,
      defaultViewport: vp,
      eventBus: bus,
      textLayerMode: content.own ? 1 : 0,
      annotationMode: content.own && o.links ? kit.lib.AnnotationMode.ENABLE : kit.lib.AnnotationMode.DISABLE,
      optionalContentConfigPromise: content.config ?? undefined,
      layerProperties: o.links ? ({ linkService: o.links } as never) : undefined,
      l10n: noL10n as never,
    } as ConstructorParameters<typeof V.PDFPageView>[0])
    // (the slot is the page's region, named; PDF.js's own name and landmark on its page go)
    view.div.removeAttribute('role')
    view.div.removeAttribute('data-l10n-id')
    view.div.removeAttribute('data-l10n-args')
    // (its text layer holds the original's words: marked as the paper's language, the layer alone, so that the page's name
    // and its links' names keep the interface's)
    if (content.own && o.sourceLang) {
      const lang = o.sourceLang
      bus.on('textlayerrendered', (e: { source?: { textLayer?: { div?: HTMLElement } } }) =>
        e.source?.textLayer?.div?.setAttribute('lang', lang),
      )
    }
    counts.made++
    const d = drawingBase(content.key, content, holder)
    d.view = view
    const mine = gen
    /** its page view finished drawing at scale k and stands at it. PDF.js's draw resolves as well where it gave the drawing
     *  up, its canvases removed: the page view reset by a new scale while it drew, or let go; a zoom's step marks a view that
     *  is drawing finished, undrawn, at its new scale (pdf_viewer.mjs PDFPageView#update, #draw) */
    const finishedAt = (k: number) => view.renderingState === FINISHED && view.scale === k
    d.job = {
      rank: () => (s.next === d || s.shown === d ? ((d.ahead || wanted(s, d.key)) && !s.near ? 2 : rankOf(s)) : null),
      order: () => s.n,
      run: untilGone(d.ac.signal, async () => {
        if (mine !== gen || (s.next !== d && s.shown !== d)) return
        if (!view.pdfPage) {
          // (the page's box known, and its slot sized by it, before a picture of that size is put in it)
          const [page] = await Promise.all([content.doc.getPage(s.n), o.boxed?.(s.n)])
          if (mine !== gen || (s.next !== d && s.shown !== d)) return
          view.setPdfPage(page)
        }
        if (view.renderingState !== INITIAL) return
        const at = view.scale
        const td = performance.now()
        try {
          if (!(await drawKept(d, view))) return
        } catch (e) {
          // (a drawing that fails, not one cancelled: let go and told, the slot keeping what it shows)
          if (mine !== gen || disposed || /cancel/i.test(`${(e as Error)?.name} ${(e as Error)?.message}`)) return
          o.warn?.(`page ${s.n} drawn`, e)
          return lost(s, d)
        }
        // (a drawing given up is no drawing: nothing is put in place or told, and the reset's own ask draws it at its turn, at
        // the scale it stands at)
        if (!finishedAt(at)) return
        d.drawMs = performance.now() - td
        if (mine !== gen || disposed) return
        d.drawnAt = at
        // (a new content's overlay made before it is swapped in: the swap is one task)
        if (s.next === d && content.over && !d.over) {
          try {
            d.over = await content.over({ n: s.n, view, viewport: view.viewport, signal: d.ac.signal })
          } catch (e) {
            // (an overlay that cannot be made: the drawing let go, the slot keeps what it shows; told)
            if (d.ac.signal.aborted) return
            o.warn?.(`page ${s.n}'s overlay`, e)
            return lost(s, d)
          }
          if (mine !== gen || disposed || s.next !== d) return
          // (the left first, or in the same frame: a laid page ready while the left's page is being drawn waits for it, at
          // most LEFT_WAIT_MS, and is put in place in the task the left's page is told drawn in)
          const left = o.left?.drawing(s.n)
          if (left) {
            await new Promise<void>((done) => {
              const t = clock.later(done, LEFT_WAIT_MS)
              void left.then(() => {
                clock.clear(t)
                done()
              })
            })
            if (mine !== gen || disposed || s.next !== d) return
          }
        }
        // (reset again while its overlay was made or the left's page drew: drawn again at its turn, put in place then)
        if (!finishedAt(d.drawnAt)) return
        if (s.next !== d) return drawnNow(s, d)
        d.ready = true
        tell('ready', { n: s.n, key: d.key })
        put(s)
      }),
    }
    return d
  }
  /** slot s's drawing to come let go, but where it is one of these contents (`but`) */
  function dropNext(s: Slot, ...but: (string | undefined)[]) {
    if (!s.next || but.includes(s.next.key)) return
    release(s.next, s)
    s.next = null
  }
  /** drawing d of slot s cannot be made: let go, the slot keeping what it shows; told */
  function lost(s: Slot, d: Drawing) {
    if (s.next === d) dropNext(s)
    unread(s, d.key)
    tell('failed', { n: s.n, key: d.key })
  }
  /** the left's drawing of page n in a canvas of the slot's (one drawImage at its size: the same pixels, the slot's box the left
   *  page box's), the one before let go; the left's loading mark until it is drawn */
  function leftDrawing(s: Slot, content: LeftContent): Drawing {
    const d = drawingBase(content.key, content, holderOf())
    copyLeft(s, d)
    return d
  }
  /** the left's pixels taken in a copy of d's, to be put in its place (`showLeft`) */
  function copyLeft(s: Slot, d: Drawing): boolean {
    const src = o.left?.canvas(s.n)
    if (!src) {
      mirrorLoading(s, d)
      return false
    }
    const c = document.createElement('canvas')
    c.className = 'axt-slot-copy'
    c.setAttribute('role', 'presentation')
    c.width = src.width
    c.height = src.height
    try {
      c.getContext('2d', { alpha: false })?.drawImage(src, 0, 0)
    } catch (e) {
      o.warn?.("the original's page copied", e)
      c.width = 0
      c.height = 0
      return false
    }
    stopMirror(s, d)
    if (d.copy) Object.assign(d.copy, { width: 0, height: 0 })
    d.copy = c
    d.drawnAt = scale
    return true
  }
  /** the copy slot s's drawing d holds put in its place, where it is not there yet */
  function showLeft(s: Slot, d = s.shown) {
    if (!d?.copy || d.copy.parentNode) return
    d.holder.replaceChildren(d.copy)
    d.since ??= frameNow()
    counts.copies++
    tell('drawn', { n: s.n, scale, key: d.key, detail: false })
    cover(s, true)
    areaSoon()
  }
  /** whether slot s's translation, `c` its content, is on its way: laid, or waiting for its turn alone */
  const coming = (c: PageContent | null) => !!c && (c.kind === 'left' ? !!c.soon : isView(c) && !c.own)
  /** slot s's first copy, in d, put in its place: at once, or SOON_MS from now where its translation is on its way */
  function showFirst(s: Slot, d: Drawing) {
    if (coming(contentOf(s.n))) clock.later(() => showLeft(s, d), SOON_MS)
    else showLeft(s, d)
  }
  const LOADING = ['loadingIcon', 'loading']
  /**
   * The slot's loading mark, from what it shows: the left's page box's, mirrored, while it shows the left's drawing still to
   * come (its mirror live); none for anything else. PDF.js's sheet draws its loading image over a `.page.loading` under a
   * `.pdfViewer` (z-index 5), so a mark left on a slot that shows a drawing covers it and takes its pointer (its links): the
   * left's page is told drawn (`pagerendered`) in the task its classes are cleared, and a mirror disconnected there never hears
   * that change (L11's gap 5)
   */
  function markOf(s: Slot) {
    const box = s.shown?.mirror ? o.left?.box(s.n) : null
    for (const c of LOADING) s.div.classList.toggle(c, !!box?.classList.contains(c))
  }
  function mirrorLoading(s: Slot, d: Drawing) {
    const box = o.left?.box(s.n)
    if (!box || d.mirror) return
    const sync = () => {
      if (s.shown === d) markOf(s)
    }
    d.mirror = new MutationObserver(sync)
    d.mirror.observe(box, { attributes: true, attributeFilter: ['class'] })
    queueMicrotask(sync)
  }
  /** the mirror let go where the left's drawing has come (or cannot): the mark goes with it where this drawing is shown */
  function stopMirror(s: Slot, d: Drawing) {
    d.mirror?.disconnect()
    d.mirror = null
    if (s.shown === d || s.shown === null) markOf(s)
  }
  /** a drawing's end: its canvas released, its holder out, its overlay's work aborted */
  function release(d: Drawing | null, s?: Slot) {
    if (!d) return
    if (s?.shown === d) s.going?.()
    release(d.cover)
    d.ac.abort()
    if (d.ahead) {
      const told = d.ahead
      d.ahead = null
      told(false)
    }
    if (d.job) scheduler.forget(d.job)
    if (d.detailJob) scheduler.forget(d.detailJob)
    if (d.againJob) scheduler.forget(d.againJob)
    if (d.mirror) {
      d.mirror.disconnect()
      d.mirror = null
      if (s) for (const c of LOADING) s.div.classList.remove(c)
    } else if (s && s.shown === d) for (const c of LOADING) s.div.classList.remove(c)
    if (d.copy) {
      d.copy.width = 0
      d.copy.height = 0
      d.copy = null
    }
    if (d.view) {
      try {
        d.view.reset()
      } catch {
        /* its page gone with its document */
      }
      if (s) parsed(s.n, d)
    }
    if (d.over && isView(d.content)) {
      try {
        d.content.free?.(d.over)
      } catch {
        /* its own */
      }
    }
    for (const c of d.over?.querySelectorAll('canvas') ?? []) {
      c.width = 0
      c.height = 0
    }
    d.over?.remove()
    d.holder.remove()
    counts.released++
    // (a read that waited for what went: its drawing asked again, or the read let go, once the caller is done)
    if (s && wanted(s, d.key))
      queueMicrotask(() => {
        if (s.readers.size) drive(s)
      })
  }
  /** what is kept parsed of page n once drawing d of it has gone: a laid page's document's last WARM_PAGES pages, the oldest
   *  cleaned up past it; an original's page cleaned up where the left does not hold it */
  const warm = new WeakMap<PDFDocumentProxy, number[]>()
  function parsed(n: number, d: Drawing) {
    const c = d.content
    if (!isView(c) || !d.view) return
    const page = d.view.pdfPage
    if (!page) return
    const inUse = (doc0: PDFDocumentProxy, m: number) => {
      const s = slots[m - 1]
      return !!s && [s.shown, s.next].some((x) => x && x !== d && x.view && isView(x.content) && x.content.doc === doc0)
    }
    try {
      if (c.own) {
        if (!o.left?.holds(n) && !inUse(c.doc, n) && page.cleanup()) counts.cleaned++
        return
      }
      const list = (warm.get(c.doc) ?? []).filter((m) => m !== n)
      list.push(n)
      while (list.length > WARM_PAGES) {
        const m = list.shift() as number
        if (inUse(c.doc, m)) continue
        c.doc.getPage(m).then(
          (p) => {
            if (!inUse(c.doc, m) && p.cleanup()) counts.cleaned++
          },
          () => {},
        )
      }
      warm.set(c.doc, list)
    } catch {
      /* its document gone */
    }
  }
  /** what slot s is to show, drawn (asked of the scheduler) where it is near and not shown or under way. A translation it shows
   *  gives way to another's drawing alone, or to the original where its reader has put it `back` (Stack.back) */
  function want(s: Slot, back = false) {
    if (s.readers.size) drive(s)
    if (disposed || !s.near) return
    const c = contentOf(s.n)
    if (!c) return
    if (!coming(c)) showLeft(s)
    // (over the page shown as it is to be: its cover, or its own page view where the left's drawing of it failed)
    const stands = s.shown?.key === c.key
    if (stands && isOriginal(c)) dropNext(s, c.cover?.key, c.kind === 'left' ? c.fallback.key : undefined)
    else dropNext(s, c.key)
    if (picture(s)) {
      for (const j of [s.shown?.job, s.shown?.detailJob, s.shown?.againJob]) if (j) scheduler.forget(j)
      // (one kept off the view and back, waiting for its crops to be cut anew: back with those it was kept with)
      keep(s, 0)
      if (!back && !(isView(c) && c.over)) return
    }
    if (stands) {
      // (shown at another scale, or let go by a reset: drawn again in place)
      if (s.shown?.view?.renderingState === INITIAL) ask(s, s.shown)
    } else {
      if (!s.next) s.next = drawingOf(s, c)
      // (the left's drawing and the skeleton are put in place at once: the left's loading mark shows meanwhile)
      if (s.next?.view) ask(s, s.next)
      else if (s.next) drawnNow(s, s.next)
    }
    cover(s)
  }
  /** the canvas of an original's page drawing d shows, once drawn */
  const pixelsShown = (d: Drawing) =>
    (d.copy ?? (d.view?.renderingState === FINISHED ? d.view.canvas : null)) as HTMLCanvasElement | null
  /** the canvas of the original slot s shows, once it is there (a copy that waits for its translation is not) */
  const pixels = (s: Slot | undefined) => {
    const d = s?.shown
    return d?.since !== undefined && isOriginal(d.content) ? pixelsShown(d) : null
  }
  /** what is to lie over the original slot s shows, drawn once the page's pixels are there and the slot has no other drawing to
   *  come; `anew`: they are others now, one begun over those before begun again. What lies there stands until that is whole, and
   *  goes at once where there is to be none */
  function cover(s: Slot, anew = false) {
    const d = s.shown
    const c = contentOf(s.n)
    if (!d || !c || !isOriginal(d.content) || !isOriginal(c)) return
    if (!c.cover) {
      release(d.cover)
      d.cover = null
    }
    if (s.next?.content.kind === 'cover' && (anew || s.next.key !== c.cover?.key)) dropNext(s)
    if (!c.cover || s.next || d.cover?.key === c.cover.key || !s.near || !pixels(s)) return
    const it = drawingBase(c.cover.key, c.cover, holderOf())
    s.next = it
    const drawn = (el: HTMLElement | null) => {
      if (s.next !== it) return
      if (!el) return dropNext(s)
      it.over = el
      it.ready = true
      put(s)
    }
    c.cover.over({ signal: it.ac.signal, over: !!d.cover }).then(drawn, () => drawn(null))
    // (one to take another's place is drawn as sharp as that stands)
    areaSoon()
  }
  /** what comes next put in its place where it is whole: one at a time, the picture before it gone, and none under the reader's
   *  hand (pressed, or words of it selected). Asked again as either ends (`released`) */
  function put(s: Slot) {
    const d = s.next
    const held = (s.shown?.view || s.shown?.cover) && inHand(s.div)
    if (disposed || s.going || held || !d?.ready) return
    // (one a new scale has reset is drawn again first)
    if (d.view && (d.view.renderingState !== FINISHED || d.view.scale !== d.drawnAt)) return
    if (d.view) drawnNow(s, d)
    else lay(s, d)
  }
  // (told of a press's end before the press is over: looked at a task later)
  const released = () => {
    if (!disposed && slots.some((s) => s.next?.ready)) clock.later(() => slots.forEach(put), 0)
  }
  const RELEASES = ['selectionchange', 'pointerup', 'pointercancel'] as const
  for (const e of RELEASES) document.addEventListener(e, released, true)
  /** el's fade, begun at this frame's time: the first picture shows it begun. Its end held until it is gone (WebKit showed it whole
   *  again between the two), and its start before it begins */
  const fade = (el: HTMLElement, how: KeyframeAnimationOptions) => {
    const f = el.animate({ opacity: 0 }, { duration: FADE_MS, ...how })
    f.startTime = frameNow()
    return f
  }
  /**
   * The one way a picture of slot s goes, whatever takes its place: that is whole under it and the reader's from the first frame;
   * the picture, drawing d, stands over it out of the reader's way, fades and is let go, at once where nobody sees it. One goes at a
   * time, and `Slot.going` ends it sooner, as often as it is called: its page out of view, let go, or at another scale
   * (PDF-READER §11.8)
   */
  function leave(s: Slot, d: Drawing) {
    s.going?.()
    const el = d.content.kind === 'cover' ? (d.over as HTMLElement) : d.holder
    const end = () => {
      if (s.going !== end) return
      s.going = null
      release(d, s)
      released()
    }
    s.going = end
    if (!s.inView || document.hidden || !s.div.checkVisibility({ checkVisibilityCSS: true })) return end()
    el.inert = true
    // (over the links, under the highlight; begun under 1, so that the first picture shows what is under it)
    Object.assign(el.style, { zIndex: '2', opacity: '0.95' })
    fade(el, { fill: 'forwards' }).onfinish = end
  }
  /** whether a frame may have shown the page of drawing d to its reader */
  const seen = (d: Drawing) => !!d.since && d.since < frameNow() && !!(d.over || pixelsShown(d))
  /** cover d laid over the original slot s shows: over the one before it, which goes as any picture does, or, the original its
   *  reader has seen being what it lies on, in by itself */
  function lay(s: Slot, d: Drawing) {
    const page = s.shown as Drawing
    const was = page.cover
    s.next = null
    page.cover = d
    s.div.prepend(d.over as HTMLElement)
    // (the focus its words had is the page's, the next one's words still to come)
    if (was?.over?.contains(document.activeElement)) focusSlot(s)
    if (was) leave(s, was)
    else if (seen(page)) fade(d.over as HTMLElement, { fill: 'backwards', direction: 'reverse' })
    tell('shown', { n: s.n, key: d.key, swapMs: 0, drawMs: 0 })
    areaSoon()
    // (what could be read first may be a part of what there is)
    cover(s)
  }
  /** a drawing finished: a new content swapped in, in one task, its overlay made; told */
  function drawnNow(s: Slot, d: Drawing) {
    const ahead = d.ahead
    d.ahead = null
    const swapped = s.next === d
    if (swapped) {
      const t0 = performance.now()
      const focus = focusIn(s)
      const was = s.shown
      if (d.over) d.holder.append(d.over)
      s.next = null
      s.shown = d
      if (was) {
        was.holder.before(d.holder)
        // (what its reader has seen of the page goes as a translation takes its place: its cover, or itself. The original's comes
        // at once, with the cover that lies over it)
        const out = d.over ? (was.cover ?? (seen(was) ? was : null)) : null
        if (isOriginal(d.content)) d.cover = was.cover
        if (d.cover || out) was.cover = null
        if (out) leave(s, out)
        else s.going?.()
        if (out !== was) release(was, s)
      } else s.div.append(d.holder)
      // (the left's mark mirrored where this is the left's drawing still to come, and gone for any other: a laid page put in
      // place in the task the left's page is told drawn in leaves none behind)
      markOf(s)
      counts.swaps++
      name(s)
      keepFocus(s, focus)
      tell('shown', { n: s.n, key: d.key, swapMs: performance.now() - t0, drawMs: d.drawMs })
    }
    if (d.copy) return showFirst(s, d)
    if (!d.view) return
    d.since ??= frameNow()
    rounding(s)
    tell('drawn', { n: s.n, scale: d.drawnAt, key: d.key, detail: false })
    // (the reads waiting for it served now, whole, before a far drawing is kept or let go)
    serve(s)
    // (a drawing put in place while its slot is far (a page ahead, or one a read asked for): kept off the view within the budget,
    // put back as it comes near)
    if ((ahead || swapped) && !s.near && s.shown === d && !keptForFocus.has(s)) {
      const px = d.over ? pixelsOf(d) : 0
      if (px && px <= keepPixels) {
        keep(s, px + awayOf(d))
        trim(s.n)
      } else {
        release(d, s)
        s.shown = null
        name(s)
      }
    }
    ahead?.(s.shown === d)
    cover(s, true)
    areaSoon()
  }

  // ---------------------------------------------------------------- reads of a drawing (stack.read)
  /** whether a read waits on slot s for its drawing of content `key` */
  const wanted = (s: Slot, key: string) => [...s.readers].some((r) => r.key === key)
  /** slot s's drawing of content `key` whole to be read now (its page view drawn and standing at its scale's turn, in the layout
   *  tree or kept off it), else null: the one test of it */
  const readable = (s: Slot, key: string): Drawing | null => {
    const d = s.shown
    return d?.view && d.key === key && d.view.renderingState === FINISHED ? d : null
  }
  /** the reads waiting on slot s served where its drawing is whole now, and let go (null) where it is to show another content */
  function serve(s: Slot) {
    if (!s.readers.size) return
    const c = disposed ? null : contentOf(s.n)
    for (const r of [...s.readers]) {
      const d = readable(s, r.key)
      if (d || !c || c.key !== r.key || !isView(c)) {
        s.readers.delete(r)
        r.serve(d)
      }
    }
  }
  /** the reads of content `key` on slot s let go (its drawing failed); its drawing made for reads alone let go with them */
  function unread(s: Slot, key: string) {
    for (const r of [...s.readers])
      if (r.key === key) {
        s.readers.delete(r)
        r.serve(null)
      }
  }
  /** slot s's drawing on its way for the reads that wait on it: served where it is whole; a near slot's drawn at its own turn; a
   *  far one's drawn as a page ahead is (or its kept drawing, reset by a zoom, drawn again) */
  function drive(s: Slot) {
    serve(s)
    if (disposed || !s.readers.size || s.near) return
    const c = contentOf(s.n)
    if (!c || !isView(c)) return
    if (s.shown?.key === c.key) {
      if (s.shown.view?.renderingState === INITIAL && s.shown.job) scheduler.want(s.shown.job)
      return
    }
    dropNext(s, c.key)
    s.next ??= viewDrawing(s, c)
    if (s.next?.job) scheduler.want(s.next.job)
    else unread(s, c.key)
  }
  /** a far slot's drawing made for reads that no read waits for now let go */
  function readsGone(s: Slot) {
    const d = s.next
    if (d && !s.near && !d.ahead && !wanted(s, d.key)) dropNext(s)
  }

  // ---------------------------------------------------------------- far: let go, kept, held for the focus
  let keepTick = 0
  /** the slots kept for the focus inside them while far (a link, or the slot a jump gave it to) */
  const keptForFocus = new Set<Slot>()
  const holdsFocus = (s: Slot) => {
    const at = document.activeElement
    return !!at && at !== document.body && s.div.contains(at)
  }
  /** slot s gone far: a laid drawing kept off the view within the budget, any other let go; held where it holds the focus */
  function goFar(s: Slot) {
    // (a drawing on its way goes with the slot's nearness, but one a read waits for, drawn on as a far one)
    if (s.next && !wanted(s, s.next.key)) dropNext(s)
    if (holdsFocus(s)) {
      keptForFocus.add(s)
      return
    }
    keptForFocus.delete(s)
    // (one whose drawing was let go while it held the focus is hidden again)
    if (!s.shown) return name(s)
    const d = s.shown
    const px = d.over && d.view ? pixelsOf(d) : 0
    if (!px || px > keepPixels) {
      release(d, s)
      s.shown = null
      return name(s)
    }
    keep(s, px + awayOf(d))
    trim(s.n)
  }
  /** slot s's drawing kept off the view (`px` its device pixels: its page view's and the copy its overlay keeps), marked so that
   *  the sheet holds it out of the layout tree; 0: kept no more, back in it once it is whole (`putBack`) */
  function keep(s: Slot, px: number) {
    s.kept = px
    if (px) {
      s.keptAt = ++keepTick
      s.div.setAttribute(KEPT, '')
    } else if (putBack(s)) s.div.removeAttribute(KEPT)
  }
  /** drawing d's overlay let go to its copy as d is kept off the view (its crops' page-sized bitmap: a kept page holds one
   *  bitmap, docs/PDF-READER.md §11.8): the device pixels the copy holds */
  function awayOf(d: Drawing): number {
    const c = d.content
    return d.over && isView(c) && c.away ? c.away(d.over) : 0
  }
  /** the drawings whose overlay is being drawn anew before they go back into the layout tree (no copy fitted) */
  const redrawing = new WeakSet<Drawing>()
  /**
   * Slot s's kept drawing made whole to go back into the layout tree in this task: what its overlay let go put back from its
   * copy, so that the page comes back as it left (the compositor only ever sees the page-sized crops canvas). Where no copy fits
   * (the scale moved while it was far) its overlay is drawn anew first and the drawing goes back once it is (false meanwhile):
   * a page is never shown without its crops. True where nothing waits
   */
  function putBack(s: Slot): boolean {
    const d = s.shown
    const c = d?.content
    if (!d?.view || !d.over || !c || !isView(c) || !c.back) return true
    const at = picture(s) ? null : { n: s.n, view: d.view, viewport: d.view.viewport, signal: d.ac.signal }
    if (c.back(d.over, at) || !at) return true
    if (redrawing.has(d)) return false
    if (!c.again) return true
    redrawing.add(d)
    counts.agains++
    void c
      .again(d.over, at)
      .catch(() => {})
      .finally(() => {
        redrawing.delete(d)
        if (s.shown !== d || disposed) return
        if (!s.kept) s.div.removeAttribute(KEPT)
        else if (s.div.hasAttribute(KEPT)) {
          // (kept still, or again: the crops drawn anew let go to a copy as well, and back from it as the jump's frame
          // callback or the near observer finds the page)
          awayOf(d)
          areaSoon()
        }
      })
    return false
  }
  /** the laid drawings kept past the budget let go, the farthest from the page in the middle of the view first (else from the
   *  page just kept), the one kept longest first between two as far */
  function trim(just: number) {
    const kept = slots
      .filter((x) => x.kept)
      .sort((a, b) => a.keptAt - b.keptAt)
      .map((x) => ({ n: x.n, px: x.kept }))
    for (const n of pastBudget(kept, stack.centre() || just, keepPixels)) unkeep(slots[n - 1] as Slot, true)
  }
  /** slot s's kept drawing taken out of the keep: let go (`drop`), or shown again (it came near) */
  function unkeep(s: Slot, drop: boolean) {
    if (!drop) {
      keep(s, 0)
      counts.restored++
      return
    }
    s.kept = 0
    s.div.removeAttribute(KEPT)
    release(s.shown, s)
    s.shown = null
    counts.keptDropped++
    name(s)
  }
  /** a drawing's bitmaps: its page view's canvas and, past PDF.js's cap, the detail canvas PDF.js keeps with it */
  const pixelsOf = (d: Drawing) => {
    const c = canvasOf(d)
    const dc = detailViewOf(d.view)?.canvas
    return (c ? c.width * c.height : 0) + (dc ? dc.width * dc.height : 0)
  }
  // The focus's move read a task later, never in a microtask: on a native Tab Chromium clears the focus, tells focusout and
  // runs its microtasks before the focus arrives at the next element
  let focusCheck = 0
  const focusMoved = () => {
    if (focusCheck || disposed || !keptForFocus.size) return
    focusCheck = clock.later(() => {
      focusCheck = 0
      for (const s of [...keptForFocus]) {
        if (holdsFocus(s)) continue
        keptForFocus.delete(s)
        if (!s.near) goFar(s)
      }
    }, 0)
  }
  document.addEventListener('focusin', focusMoved, true)
  document.addEventListener('focusout', focusMoved, true)

  // ---------------------------------------------------------------- the visible area (PDF.js's detail view)
  // (the part in view is the scroll's, the scale's and the pane's size: asked again as any of the three changes)
  let areaFrame = 0
  function areaSoon() {
    if (areaFrame || disposed || nearHeld) return
    areaFrame = clock.frame(() => {
      areaFrame = 0
      const view = scroller.getBoundingClientRect()
      // (a kept drawing a jump brought into view back in the layout tree in the jump's own frame, before it is laid out and
      // painted: the near observer tells it only in a task after that frame, which would show the bare page box for a frame)
      for (const s of slots) {
        if (!s.kept || !s.div.hasAttribute(KEPT)) continue
        const r = s.div.getBoundingClientRect()
        if (r.bottom > view.top && r.top < view.bottom && putBack(s)) s.div.removeAttribute(KEPT)
      }
      for (const s of slots) {
        const d = s.shown
        const pv = d?.view
        if (!d || !(pv || d.cover) || !s.inView || picture(s)) continue
        const r = s.div.getBoundingClientRect()
        const k = r.width / Math.max(1, s.div.offsetWidth || r.width)
        const minX = Math.max(0, view.left - r.left) / k,
          minY = Math.max(0, view.top - r.top) / k
        const maxX = (Math.min(view.right, r.right) - r.left) / k,
          maxY = (Math.min(view.bottom, r.bottom) - r.top) / k
        // (no part of it seen, its pane at no width or the page moved out of the view and not told yet: what is drawn stands)
        if (!(maxX > minX && maxY > minY)) continue
        // (its page at rest at this scale, the left's copy taken anew)
        if (d.cover && !redrawTimer && !(d.copy && d.drawnAt !== scale))
          tell('area', { n: s.n, seen: [minX, minY, maxX, maxY] })
        if (!pv) continue
        const whole = minX <= 0 && minY <= 0 && maxX >= r.width / k - 0.5 && maxY >= r.height / k - 0.5
        pv.updateVisibleArea(whole ? null : ({ minX, minY, maxX, maxY } as never))
        // (no detail canvas now, the page in view whole or under the cap: the crops cut for one go with it)
        if (!pv.detailView && d.detailCrops) void detailCut(d, s.n, null)
        const detail = detailViewOf(pv)
        const stands = () => s.shown === d && detailViewOf(pv) === detail
        // (a detail canvas to draw, then its crops cut; or one drawn with no crops standing for it, a cut dropped as the page
        // was kept far and the page back: its crops cut)
        const draw = detail?.renderingState === INITIAL
        const bare =
          detail?.renderingState === FINISHED && !!detail.canvas && !!d.over && !d.detailCrops && !d.detailJob
        if (detail && (draw || bare)) {
          const job = detailJob(d, s.n, detail, {
            stands,
            inView: () => s.inView,
            first: draw ? () => detail.draw() : async () => {},
            after: () => draw && s.shown === d && tell('drawn', { n: s.n, scale, key: d.key, detail: true }),
          })
          if (d.detailJob) scheduler.forget(d.detailJob)
          d.detailJob = job
          scheduler.want(job)
        }
      }
    })
  }
  scroller.addEventListener('scroll', areaSoon, { passive: true })
  const resized = new ResizeObserver(areaSoon)
  resized.observe(scroller)

  // ---------------------------------------------------------------- a laid page's own drawings again after a zoom
  function againSoon() {
    clock.clear(againTimer)
    againTimer = clock.later(() => {
      againTimer = 0
      for (const s of slots) {
        const d = s.shown
        const c = d?.content
        if (!d?.view || !d.over || !c || !isView(c) || !c.again || !s.near || picture(s)) continue
        if (d.againJob) scheduler.forget(d.againJob)
        const view = d.view,
          over = d.over,
          again = c.again
        const job: Job = {
          rank: () => (s.shown === d && d.againJob === job ? rankOf(s) : null),
          order: () => s.n + 0.25,
          run: async () => {
            counts.agains++
            await again(over, { n: s.n, view, viewport: view.viewport, signal: d.ac.signal })
          },
        }
        d.againJob = job
        scheduler.want(job)
      }
    }, RECOPY_MS)
  }

  // ---------------------------------------------------------------- focus and names
  let pending: { n: number; until: number } | null = null
  const giveUp = (e: FocusEvent) => {
    if (pending && e.target !== slots[pending.n - 1]?.div) pending = null
  }
  document.addEventListener('focusin', giveUp, true)
  function focusIn(s: Slot): string | null {
    const at = document.activeElement
    if (!at || at === document.body || !s.div.contains(at)) return null
    return at.getAttribute('data-axt-link') ?? ''
  }
  function keepFocus(s: Slot, focus: string | null) {
    if (focus === null || disposed) return
    // (in what it shows now: the picture before is there still, on its way out)
    const to = focus !== '' ? s.shown?.holder.querySelector<HTMLElement>(`a[data-axt-link="${focus}"]`) : null
    if (to) {
      to.focus({ preventScroll: true })
      return
    }
    if (s.div.getAttribute('aria-hidden') === 'true') return
    focusSlot(s)
  }
  function focusSlot(s: Slot) {
    pending = null
    s.div.tabIndex = -1
    s.div.focus({ preventScroll: true })
  }
  /** a slot's name for assistive technology: a page of its pane where it shows one (not the skeleton), else hidden; one far and
   *  held for the focus keeps the name it has */
  function name(s: Slot) {
    if (s.shown && s.shown.content.kind !== 'skeleton') {
      s.div.removeAttribute('aria-hidden')
      s.div.setAttribute('role', 'region')
      s.div.setAttribute('aria-label', o.name(s.n))
      if (pending?.n === s.n) {
        if (clock.now() <= pending.until) focusSlot(s)
        else pending = null
      }
    } else if (!keptForFocus.has(s)) {
      s.div.setAttribute('aria-hidden', 'true')
      s.div.removeAttribute('role')
      s.div.removeAttribute('aria-label')
      s.div.removeAttribute('tabindex')
    }
  }

  function letAllGo() {
    for (const s of slots) {
      for (const r of [...s.readers]) r.serve(null)
      s.readers.clear()
      release(s.next, s)
      release(s.shown, s)
      s.next = null
      s.shown = null
      keep(s, 0)
    }
    keptForFocus.clear()
    waiting.clear()
  }
  function clear() {
    letAllGo()
    const seen = slots.filter((s) => s.inView)
    for (const s of slots) {
      near.unobserve(s.div)
      inView.unobserve(s.div)
      s.div.remove()
    }
    slots = []
    for (const s of seen) tell('view', { n: s.n, on: false })
  }

  /** the height of slot s in the view now; under 0: how far out of it */
  const heightIn = (s: Slot) => {
    const [r, view] = [s.div.getBoundingClientRect(), scroller.getBoundingClientRect()]
    return Math.min(r.bottom, view.bottom) - Math.max(r.top, view.top)
  }
  const stack: Stack = {
    element,
    get pages() {
      return slots.length
    },
    get scale() {
      return scale
    },
    get contentOf() {
      return contentOf
    },
    set contentOf(f) {
      contentOf = f
    },
    layout(d, s) {
      if (disposed) return
      gen++
      clear()
      scale = s
      if (!d) return
      element.style.setProperty('--scale-factor', String(scale * PDF_TO_CSS))
      slots = Array.from({ length: d.numPages }, (_, i) => {
        const div = document.createElement('div')
        div.className = 'page axt-slot'
        div.dataset.pageNumber = String(i + 1)
        div.setAttribute('aria-hidden', 'true')
        return {
          n: i + 1,
          div,
          shown: null,
          next: null,
          near: false,
          inView: false,
          kept: 0,
          keptAt: 0,
          readers: new Set<Reader>(),
        }
      })
      for (const sl of slots) size(sl)
      element.append(...slots.map((sl) => sl.div))
      for (const sl of slots) {
        near.observe(sl.div)
        inView.observe(sl.div)
      }
      // the slots in the first view drawn now, not a frame later at the observers' first word (their geometry read once, here):
      // page 1 waited for the IntersectionObserver's first callback, 17 to 33 ms of first paint against PDF.js's viewer
      if (scroller.clientHeight) {
        const top = scroller.scrollTop,
          bottom = top + scroller.clientHeight
        const seen: Slot[] = []
        for (const sl of slots) {
          const y = sl.div.offsetTop
          if (y >= bottom) break
          if (y + sl.div.offsetHeight <= top) continue
          sl.near = true
          sl.inView = true
          want(sl)
          seen.push(sl)
        }
        for (const sl of seen) tell('view', { n: sl.n, on: true })
      }
    },
    framed(n) {
      const s = slots[n - 1]
      if (s) size(s)
    },
    blank() {
      if (disposed) return
      gen++
      letAllGo()
      for (const s of slots) {
        name(s)
        want(s)
      }
    },
    setScale(next, drawingDelay = -1) {
      if (disposed || !(next > 0)) return
      // (the copies that wait shown first, at the scale they are of: the left has none to copy until it is drawn at the next; what
      // is on its way out gone)
      for (const s of slots) {
        showLeft(s)
        s.going?.()
      }
      scale = next
      // (a zoom's or a pinch's steps: the laid pages' text layers out of layout from the first step until TEXT_BACK_MS after
      // the redraw, so that a run of steps sizes their spans once, after its last)
      if (drawingDelay >= 0) {
        clock.clear(textTimer)
        textTimer = 0
        element.setAttribute('data-axt-scaling', '')
      }
      element.style.setProperty('--scale-factor', String(scale * PDF_TO_CSS))
      for (const s of slots) size(s)
      for (const s of slots) {
        for (const d of [s.shown, s.next]) {
          if (!d?.view) continue
          if (picture(s, d)) d.holder.style.removeProperty('--scale-factor')
          else d.view.update(drawingDelay >= 0 ? { scale, drawingDelay } : { scale })
        }
      }
      clock.clear(redrawTimer)
      const redraw = () => {
        redrawTimer = 0
        if (element.hasAttribute('data-axt-scaling')) {
          clock.clear(textTimer)
          textTimer = clock.later(() => {
            textTimer = 0
            element.removeAttribute('data-axt-scaling')
          }, TEXT_BACK_MS)
        }
        // (the drawing shown and the one to come alike: a page view PDF.js holds finished at a scale it was not drawn at (a
        // zoom's steps scaled it by CSS, or cut its drawing short) drawn again at this one)
        for (const s of slots)
          for (const d of [s.shown, s.next]) {
            if (!d?.view || picture(s, d)) continue
            if (d.view.renderingState === FINISHED && (d.was || d.drawnAt !== d.view.scale))
              d.view.update({ scale: d.view.scale })
            if (d.view.renderingState === INITIAL) ask(s, d)
          }
        tell('scale', { scale })
        areaSoon()
      }
      if (drawingDelay >= 0) redrawTimer = clock.later(redraw, drawingDelay)
      else redraw()
      againSoon()
    },
    refresh(n) {
      if (n === undefined) for (const s of slots) want(s)
      else if (slots[n - 1]) want(slots[n - 1] as Slot)
    },
    back(n) {
      const s = slots[n - 1]
      if (!s?.shown?.over) return
      if (!(s.kept || keptForFocus.has(s))) return want(s, true)
      // (held in place for the focus: the page itself has it from now, a link of the drawing's too; not one that has just left. A
      // focus on its way to another page goes there all the same)
      const to = pending
      if (!s.kept && holdsFocus(s)) focusSlot(s)
      unkeep(s, true)
      pending = to
    },
    leftDrawn(n, ok) {
      const s = slots[n - 1]
      const d = s?.shown
      if (!s || !d || d.content.kind !== 'left' || !s.near) return
      if (!ok) {
        // (the left's drawing failed: the page drawn by its own page view, the copy kept over it until that is drawn)
        if (s.next?.content.kind === 'cover') dropNext(s)
        if (s.next) return
        s.next = viewDrawing(s, d.content.fallback)
        if (s.next?.job) scheduler.want(s.next.job)
        return
      }
      // (the copy taken in the next frame: the left's page is painted in the frame it was drawn for, nothing of the right's in its
      // task; the left's loading mark kept as it stands until then)
      d.mirror?.disconnect()
      d.mirror = null
      // (the first alone may wait for the page's translation: held back, SOON_MS at most)
      const first = !d.drawnAt
      d.drawnAt ||= scale
      clock.frame(() => {
        if (s.shown !== d || disposed) return
        if (!copyLeft(s, d)) for (const c of LOADING) s.div.classList.remove(c)
        else if (first) showFirst(s, d)
        else showLeft(s, d)
      })
    },
    ahead(n, signal) {
      const s = slots[n - 1]
      if (disposed || !s || s.near || signal.aborted) return Promise.resolve(false)
      const c = contentOf(n)
      if (!c || !isView(c) || !c.over) return Promise.resolve(false)
      if (s.shown?.key === c.key) return Promise.resolve(true)
      dropNext(s, c.key)
      const d = s.next ?? viewDrawing(s, c)
      if (!d?.job) return Promise.resolve(false)
      s.next = d
      return new Promise<boolean>((done) => {
        d.ahead = done
        signal.addEventListener(
          'abort',
          () => {
            if (s.next === d && !s.near && !wanted(s, d.key)) dropNext(s)
          },
          { once: true },
        )
        scheduler.want(d.job as Job)
      })
    },
    read(n, key, signal, f) {
      const s = slots[n - 1]
      if (disposed || !s || signal.aborted) return Promise.resolve(null)
      const now = readable(s, key)
      if (now?.view) return Promise.resolve(f({ view: now.view, over: now.over }))
      const c = contentOf(n)
      if (!c || c.key !== key || !isView(c)) return Promise.resolve(null)
      return new Promise((done, fail) => {
        const off = () => {
          if (!s.readers.delete(r)) return
          done(null)
          readsGone(s)
        }
        const r: Reader = {
          key,
          serve(d) {
            signal.removeEventListener('abort', off)
            try {
              done(d?.view ? f({ view: d.view, over: d.over }) : null)
            } catch (e) {
              fail(e)
            }
          },
        }
        signal.addEventListener('abort', off, { once: true })
        s.readers.add(r)
        // (a near slot's drawing at its own turn, a far one's now)
        if (s.near) want(s)
        else drive(s)
      })
    },
    turn(n, key, signal, draw) {
      if (disposed || !slots[n - 1] || signal.aborted) return Promise.resolve(null)
      return new Promise((done, fail) => {
        const off = () => {
          scheduler.forget(job)
          done(null)
        }
        const job: Job = {
          rank: () => (disposed || signal.aborted ? null : 0),
          order: () => n + 0.75,
          run: async () => {
            signal.removeEventListener('abort', off)
            if (disposed || signal.aborted || contentOf(n)?.key !== key) return done(null)
            try {
              done(await draw())
            } catch (e) {
              fail(e)
            }
          },
          dropped: () => {
            signal.removeEventListener('abort', off)
            done(null)
          },
        }
        signal.addEventListener('abort', off, { once: true })
        scheduler.want(job)
      })
    },
    page: (n) => slots[n - 1]?.div ?? null,
    viewport: (n) => viewportAt(n),
    showing: (n) => {
      const s = slots[n - 1]
      return s?.shown && !s.kept ? s.shown.key : null
    },
    pixels: (n) => pixels(slots[n - 1]),
    covering: (n) => slots[n - 1]?.shown?.cover?.key ?? null,
    near: (n) => !!slots[n - 1]?.near,
    nearAt: () => nearAt,
    inView: (n) => !!slots[n - 1]?.inView,
    centre() {
      const seen = slots.filter((s) => s.inView)
      return seen.length ? (seen[Math.floor((seen.length - 1) / 2)] as Slot).n : 0
    },
    main() {
      let at = 0,
        most = 0
      for (const s of slots) {
        const h = heightIn(s)
        if (h > most) [at, most] = [s.n, h]
      }
      return at
    },
    // (edge to edge counts, as with the observer: it tells nothing more of a slot that comes further in from there)
    stands: (n) => slots.slice(n - 1, n).some((s) => heightIn(s) >= 0),
    drawing(n) {
      const s = slots[n - 1]
      const j = scheduler.running
      return !!s && !!j && [s.shown, s.next].some((d) => d?.job === j)
    },
    focus(n) {
      const s = slots[n - 1]
      if (disposed || !s) return
      if (s.div.getAttribute('aria-hidden') !== 'true') {
        focusSlot(s)
        return
      }
      pending = { n, until: clock.now() + FOCUS_WAIT_MS }
    },
    holdNear(on) {
      // (a pinch's preview is a transform the near observer is held through: the kept drawings in the layout tree while it is
      // held, so that a page it brings into view is drawn there, and out of it again at its end where they are still far)
      if (on) {
        nearHeld ??= new Map()
        for (const s of slots) if (s.kept) s.div.removeAttribute(KEPT)
        return
      }
      const held = nearHeld
      nearHeld = null
      if (held?.size) nearEntries([...held].map(([target, on]) => ({ target, on })))
      for (const s of slots) if (s.kept) s.div.setAttribute(KEPT, '')
      areaSoon()
    },
    hold(on) {
      if (disposed || aheadHeld === on) return
      aheadHeld = on
      if (on) return
      const run = [...waiting]
      waiting.clear()
      for (const s of run) for (const d of [s.next, s.shown]) if (d?.view?.renderingState === INITIAL) ask(s, d)
    },
    get held() {
      return aheadHeld
    },
    on: onOf<StackEvents>(listeners),
    probe() {
      let views = 0,
        nearN = 0,
        pixels = 0,
        kept = 0,
        keptPixels = 0,
        lefts = 0,
        skeletons = 0
      for (const s of slots) {
        if (s.shown?.view) views++
        if (s.shown?.content.kind === 'left') lefts++
        if (s.shown?.content.kind === 'skeleton') skeletons++
        if (s.near) nearN++
        if (s.kept) {
          kept++
          keptPixels += s.kept
        }
        const c = canvasOf(s.shown)
        if (c) pixels += c.width * c.height
      }
      return {
        slots: slots.length,
        views,
        near: nearN,
        pixels,
        kept,
        keptPixels,
        keepPixels,
        lefts,
        skeletons,
        focusHeld: keptForFocus.size,
        reads: slots.reduce((a, s) => a + s.readers.size, 0),
        made: counts.made,
        released: counts.released,
        swaps: counts.swaps,
        keptDropped: counts.keptDropped,
        restored: counts.restored,
        copies: counts.copies,
        agains: counts.agains,
        cleaned: counts.cleaned,
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      gen++
      pending = null
      for (const e of RELEASES) document.removeEventListener(e, released, true)
      document.removeEventListener('focusin', giveUp, true)
      document.removeEventListener('focusin', focusMoved, true)
      document.removeEventListener('focusout', focusMoved, true)
      scroller.removeEventListener('scroll', areaSoon)
      clock.clear(redrawTimer)
      clock.clear(textTimer)
      clock.clear(againTimer)
      clock.clear(focusCheck)
      clock.cancel(areaFrame)
      unround()
      near.disconnect()
      inView.disconnect()
      resized.disconnect()
      clear()
      if (given) {
        element.replaceChildren()
        element.classList.remove('axt-stack')
        element.removeAttribute('data-axt-scaling')
        element.style.removeProperty('--scale-factor')
      } else element.remove()
      listeners.clear()
    },
  }
  return stack
}

// ---------------------------------------------------------------- the skeleton
const part = (cls: string, style: Record<string, string> = {}) => {
  const e = document.createElement('i')
  if (cls) e.className = cls
  for (const [k, v] of Object.entries(style)) e.style.setProperty(k, v)
  return e
}
/** a paragraph of `n` lines, its last one short by `rest` of the measure */
const lines = (n: number, rest: number) =>
  part('axt-sk-lines', { '--axt-sk-n': String(n), '--axt-sk-rest': `${rest}%` })
const head = (width: number, more: Record<string, string> = {}) =>
  part('axt-sk-head', { 'inline-size': `${width}%`, ...more })
/** a page's grey text: the first page a title, twelve authors, the abstract's label and its lines, a heading; the others a
 *  heading, paragraphs, every third page a figure. The same for page `n` whenever it is drawn */
export function skeleton(n: number): HTMLElement {
  const sk = document.createElement('div')
  sk.className = 'axt-sk'
  sk.setAttribute('aria-hidden', 'true')
  if (n === 1) {
    const authors = document.createElement('div')
    authors.className = 'axt-sk-authors'
    for (let i = 0; i < 12; i++) authors.append(part(''))
    const abstract = document.createElement('div')
    abstract.className = 'axt-sk-abstract'
    abstract.append(lines(13, 54))
    sk.append(
      part('axt-sk-title'),
      authors,
      part('axt-sk-label'),
      abstract,
      head(22, { 'margin-block-start': '4.6cqw' }),
      lines(7, 20),
    )
    return sk
  }
  sk.append(head(24 + ((n * 7) % 18)), lines(9 + (n % 4), 30 + ((n * 13) % 40)), part('axt-sk-gap'))
  if (n % 3 === 0) sk.append(part('axt-sk-figure'))
  sk.append(
    lines(11 + (n % 3), 22 + ((n * 11) % 45)),
    part('axt-sk-gap'),
    head(30 + ((n * 5) % 20)),
    lines(14, 40),
    part('axt-sk-gap'),
    lines(12, 18),
  )
  return sk
}

/** PDF.js's translator for a page view's own strings, which the slot does not show (its region is named by the stack) */
const noL10n = {
  getLanguage: () => null,
  getDirection: () => 'ltr',
  get: async (id: string) => id,
  translate: async () => {},
  translateOnce: async () => {},
  pause: () => {},
  resume: () => {},
  destroy: async () => {},
}
