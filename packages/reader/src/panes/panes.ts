// The two panes (docs/PDF-READER.md §11.7): arXiv's PDF in the left, the right a page stack of the same pages at
// the same sizes and scale, each page the best version of it there is (composing's: compose/). Both panes hold the same pages at
// the same places, so the sync is the identity follower, the highlight needs no map, and a click levels the same point of the
// same page. The reading view's geometry, follower, inputs, zoom, fits, pinch, displays and jumps, each with the fix it found,
// over the stack: its marks on the reader's root (any element a host opens it on), its timers on the reader's clock, and its
// moments told as events.
//
// One scale for the paper: the left's viewer holds it, handed every fit as the reader's own number, its first page's whatever page
// is in view (fitScale; PDF-READER §3), never a fit's name, whose preset PDF.js fits to the page its viewer calls current; and the
// right's stack is set to it as it changes (`scalechanging`, a zoom's step delay with it), as the places followed it.
import { CONSTANTS, coarsePointer } from '@readarxiv/ui'
import type { PageViewport, PDFDocumentProxy } from 'pdfjs-dist'
import type { EventBus, PDFLinkService, PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs'
import { noPointer } from '../click.ts'
import { onOf } from '../listeners.ts'
import type { Kit } from '../pdfjs/kit.ts'
import type { OwnedClock } from '../stack/clock.ts'
import type { Scheduler } from '../stack/scheduler.ts'
import {
  type CoverContent,
  createStack,
  type PageContent,
  PDF_TO_CSS,
  roundingTable,
  type Stack,
  type ViewContent,
} from '../stack/stack.ts'
import { createFollower, type Follower, type FollowPane } from '../stack/sync.ts'
import { followTouches, readDoubleTap, readTouchZoom } from '../zoom-gesture.ts'
import { type Boxes, createBoxes } from './boxes.ts'
import { blockAt, FIT_PADDING, FIT_PADDING_Y, fitOf, type Measures, tapScale, viewFit } from './fit.ts'
import { type AheadHold, aheadHeld, letAheadGo, quietRoot } from './left.ts'

export type Side = 'left' | 'right'
export type Display = 'original' | 'bilingual' | 'translation'
/** a zoom: a fit, or a scale. `text-width` the paper's text fitted to the pane (a touch screen's opening fit, §6.8) */
export type Zoom = 'page-width' | 'page-fit' | 'page-actual' | 'text-width' | number
const DISPLAYS: readonly Display[] = ['original', 'bilingual', 'translation']
/** the fit a paper opens at, and one side become two or two one lay again: on a touch screen (a coarse primary pointer) its text's
 *  width, else the page's (§6.8) */
const openingFit = (): 'text-width' | 'page-width' => (coarsePointer() ? 'text-width' : 'page-width')
/** a double tap's motion, ms: the reader's entrance time (§4.2; the sheet's, the capsule's), on its one curve */
const TAP_MS = 240
/** HTML's interactive content a page holds (a link, a control): a tap on it acts, and a double tap with such a tap zooms nothing */
const ACTS = 'a, button, input, select, textarea, label, summary, [role="button"], [role="link"]'
/** CSS px: the widest a page is fitted in a single display (the reader's design, §3) */
const READING_WIDTH = 1060
/** a zoom's or a pinch's step: scaled by CSS at once, drawn this long after the last step (one redraw a burst) */
const STEP_DELAY = 400
/** a wheel's pinch (a trackpad's, which has no end event) is shown by transform while its wheels come, and committed this long
 *  after its last step, ms (PDF-READER §6.8); a ruling, unmeasured. Two fingers are committed as they lift: no timer runs under
 *  fingers at rest */
const PINCH_COMMIT_MS = 200
/** the reading line, as a share of the view's height, until a click moves it */
const READING_LINE = 0.25
/** within this a pane's layout is waited for after a zoom, ms (a pane of no size is never told); unmeasured */
const LAID_MS = 100
/** room left above a heading gone to (CSS px) */
const HEADING_ROOM = 28
/** the most the pages ahead of the view wait to be drawn (ms), from the panes' laying out: a layer's first page lets them go
 *  sooner (the web's holdAhead alike; PDF-READER §11.7); a ruling, unmeasured */
const AHEAD_HOLD_MS = 15_000
/** the paper's language, on the text layers of the original's words (docs/PDF-READER.md §13): the
 *  reader asks every translation from English */
const SOURCE_LANG = 'en'
/** PDF.js's page view states (pdf_viewer.mjs RenderingStates) */
const RUNNING = 1,
  PAUSED = 2,
  FINISHED = 3

interface PaneEvents {
  page: { side: Side; page: number; pages: number }
  scale: { scale: number; zoom: Zoom | null }
  sync: { on: boolean; available: boolean }
  display: { display: Display }
  /** the panes laid anew for a change of what is shown, narrow or not: told as it comes, and once each is put in its place */
  relaid: Record<never, never>
  /** a page of a pane drawn (the left's by PDF.js's viewer, the right's by the stack) */
  drawn: { side: Side; page: number; scale: number; key: string | null }
  /** the original's pages laid out on both panes */
  opened: { pages: number }
  scrolled: { side: Side }
  /** the pane read at rest after a scroll (the follower's word: stack/sync.ts `rested`) */
  rested: { side: Side }
}
type Listener<K extends keyof PaneEvents> = (e: PaneEvents[K]) => void

interface PanesOptions {
  /** the reader's root: what the view marks (`data-axt-pdf-mode`, `-narrow`, `-swapped`) is written here, never on <html> */
  root: HTMLElement
  left: HTMLElement
  right: HTMLElement
  kit: Kit
  scheduler: Scheduler
  clock: OwnedClock
  pageName(side: Side, n: number): string
  openExternal(url: string): void
  /** a jump inside the paper of either pane's PDF.js links, handed to the reader's one jump (session/one-jump.ts); none: the
   *  link service moves its own pane, as PDF.js does */
  jump?(j: PaneJump): void
  /** no scrollend comes (a test's), else the browser's own */
  scrollEnd?: 'timer' | 'native'
  /** the device pixels of laid pages' drawings the right keeps off the view (a host's own; 0 keeps none) */
  keepPixels?: number
  /** the paper's text by TeX's measure (fit.ts), as the layer's parts read so far state it: its block (the extent of the measures
   *  of its first page that has a part, PDF units; null before that part is read, or with no layer), page n's measures (null
   *  while its part is unread). None: no text known, every text fit the page's */
  text?: { block(): readonly [number, number] | null; measures(n: number): Measures | null }
  /** a translation to lie over the original's page n on the right, until a page of the layer takes its place */
  cover?(n: number): CoverContent | null
  warn?(what: string, e: unknown): void
}

interface PaneSide extends FollowPane {
  name: Side
  scrollX: number
  scrollY: number
}
/** a pane's view of a pinch: its page boxes, the gaps between them and its stack's box as the gesture began (scroll
 *  coordinates); the layout the commit will make and where its scroll will stand (`plan`); the point held and where it goes;
 *  the pane's box; its scroll, read as the gesture began and kept by its scroll events (`scroll`), and the scroll its shown
 *  transform was worked out for (`stepped`); the foot below its last page; `width`, the stack's width held at the scroll's
 *  right edge while the transform shrinks it (null: the view is not scrolled across, nothing to hold) */
interface PinchPane {
  t: PaneSide
  pages: { div: HTMLElement; left: number; top: number; w: number; h: number; centred: boolean }[]
  gaps: number[]
  stack: { x: number; y: number; w: number }
  plan: { lay: Layout; sx: number; sy: number } | null
  kept: Kept | null
  q: { x: number; y: number } | null
  box: { left: number; top: number; w: number; h: number }
  scroll: { x: number; y: number; w: number; h: number }
  stepped: { x: number; y: number }
  foot: number
  width: number | null
}
/** a pinch shown (panes.ts `preview`) */
interface Preview {
  want: number
  k: number
  timer: number
  panes: PinchPane[]
  carried: boolean
  touch: boolean
  fit?: Zoom | null
}
interface Layout {
  boxes: { left: number; top: number; w: number; h: number }[]
  height: number
  width: number
}
interface Kept {
  n: number
  v: { share: number } | { edge: number; px: number }
  across: number
}

/** a jump inside the paper as a pane's PDF.js links make one: the pane, the destination (a name, or an explicit one), whether a
 *  pointer made it (else Enter, or an assistive technology's click), the link's own box on its page where known */
export interface PaneJump {
  side: Side
  dest: string | unknown[]
  keyboard: boolean
  origin: { side: Side; page: number; box: [number, number, number, number] } | null
}
/**
 * A PDF.js link service's jumps inside the paper handed to the reader's one jump instead of moving its pane (PDF-READER §11.9):
 * a link's destination (`goToDestination`) and a page link (`goToPage`, as a destination of that page's top). `click`: the link
 * clicked for the jump in hand (its pane, its box, whether a pointer made it), read from the click that ran PDF.js's own
 * handler; null where none was clicked. Links out of the paper stay the host's (addLinkAttributes, below)
 */
export function routeInPaper(
  service: { goToDestination(dest: unknown): unknown; goToPage(val: unknown): unknown },
  side: Side,
  jump: (j: PaneJump) => void,
  click: () => { keyboard: boolean; origin: PaneJump['origin'] } | null,
): void {
  service.goToDestination = (dest: unknown) => {
    if (typeof dest !== 'string' && !Array.isArray(dest)) return Promise.resolve()
    const c = click()
    jump({ side, dest, keyboard: c?.keyboard ?? false, origin: c?.origin ?? null })
    return Promise.resolve()
  }
  service.goToPage = (val: unknown) => {
    const n = typeof val === 'number' ? val : Number(val)
    if (!Number.isInteger(n) || n < 1) return
    const c = click()
    jump({
      side,
      dest: [n - 1, { name: 'XYZ' }, null, null, null],
      keyboard: c?.keyboard ?? false,
      origin: c?.origin ?? null,
    })
  }
}

/**
 * The page a pane's pill reads, one rule for both panes, PDF.js's own (its viewer's update, which the left's pill reads): the
 * current page where it is still wholly in view, else the page whose own height the view shows the most of, the first of equals;
 * 0 where the view shows none. `pages`: each page's top and end in the pane's scroll coordinates (null: not laid out); the view
 * from `top`, `height` tall
 */
export function pageInView(
  pages: readonly ({ top: number; end: number } | null)[],
  top: number,
  height: number,
  current: number,
): number {
  let best = 0,
    most = 0
  const bottom = top + height
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i]
    if (!p || p.end <= top || p.top >= bottom) continue
    const share = (Math.min(p.end, bottom) - Math.max(p.top, top)) / Math.max(1, p.end - p.top)
    if (i + 1 === current && share >= 1) return current
    if (share > most) {
      most = share
      best = i + 1
    }
  }
  return best
}

export interface Panes {
  readonly right: Stack
  readonly leftViewer: PDFViewer
  /** the original shown on both panes: resolves 'opened' once its pages are laid out, or 'superseded' */
  open(doc: PDFDocumentProxy): Promise<'opened' | 'superseded'>
  /** the original let go: both panes empty */
  drop(): void
  readonly doc: PDFDocumentProxy | null
  readonly display: Display
  readonly scale: number
  readonly zoom: Zoom | null
  setDisplay(d: Display): void
  setNarrow(on: boolean, o?: { display?: Display }): void
  setSync(on: boolean): void
  setSwapped(on: boolean): void
  zoomTo(z: Zoom): void
  zoomBy(factor: number): void
  /** a step of a wheel's pinch over a side, shown by transform and committed once its steps stop (§6.8): `factor` about
   *  `origin`, a point of the window, the point under it now. Two fingers are read by the panes themselves */
  pinch(side: Side, factor: number, origin: [number, number]): void
  goToPage(side: Side, n: number): void
  /** `go`, a move to a place inside page n: at once where the page's own box is known, else once the page is read, and not at all
   *  where the reader has moved, or opened another document, by then (boxes.ts); before the panes are laid, held until they are.
   *  Every move below to a place inside a page is made so; what is read where one lands, or lit there, is read in `go` */
  ready(n: number, go: () => void): void
  /** the first rectangle [page, x0, y0, x1, y1] of a heading on the pane read, gone to with a line of room above it */
  goToRect(r: [number, number, number, number, number]): void
  lead(side: Side): void
  /** the focus given to page `n` of a side, where the side holds a target for it (the laid side's page, as a link followed by
   *  keyboard gives it: the stack's focus); false where it holds none (the original's PDF.js viewer) */
  focusPage(side: Side, n: number): boolean
  /** a destination inside the paper (a name, or an explicit one) followed on the right; the focus there where by keyboard */
  follow(dest: string | unknown[], how?: { keyboard?: boolean }): Promise<void>
  /** a destination inside the paper (a name, or an explicit one) resolved on the original: its page and its explicit form; null
   *  where it names nothing the paper has */
  resolve(dest: string | unknown[]): Promise<{ page: number; dest: unknown[] } | null>
  /** a jump's move: the pane jumped from to a resolved destination (as `follow` reads it), `room` CSS px above its point where
   *  it names one; the other pane following where the sync is on (the follower's driver) */
  goTo(t: { page: number; dest: unknown[] }, o: { side: Side; keyboard: boolean; room: number }): void
  /** a place read before gone back to on the pane it was read on (`side`; the pane read where that one is not shown), the
   *  other following where the sync is on */
  goToPlace(place: { page: number; at: number; side: Side }): void
  /** whether a place is in view on its pane (within `views` of the view's height of the reading line: a quarter), or a box of a
   *  page on it (its top inside the view) */
  inView(
    place: { page: number; at: number; side: Side },
    box?: { page: number; box: [number, number, number, number] } | null,
    views?: number,
  ): boolean
  /** where the reader is reading: the page at the reading line of the pane read and how far down it, and that pane; `side`,
   *  that pane's place instead where it is shown (a jump's origin is the place of the pane it moves) */
  reading(side?: Side): { page: number; at: number; side: Side } | null
  /** the reader put back at a place read before (a language switch keeps it) */
  putAt(place: { page: number; at: number }): void
  pageOf(side: Side): number
  /** when a pane last scrolled, by the clock. Not the follower's word of a rest (`rested`): that is of the driver's own scroll alone,
   *  and none comes of a jump, a level, or a scroll the other pane is taken up in */
  scrolledAt(): number
  /** a page's box on a pane in CSS px inside its page, for a rectangle of PDF units; `upright`: in the page's own frame, as if
   *  unturned (a turned page's drawing is made there and turned with the page, the sheet's `[data-axt-turn]`) */
  boxOf(
    side: Side,
    page: number,
    r: [number, number, number, number],
    o?: { upright?: boolean },
  ): { left: number; top: number; width: number; height: number } | null
  /** a page's own frame on a pane: how far it is turned (its /Rotate: 0, 90, 180 or 270), its size in PDF units (`w`, `h`) and
   *  in CSS px at its scale now (`width`, `height`), both unturned */
  frameOf(side: Side, page: number): { turn: number; w: number; h: number; width: number; height: number } | null
  pageElement(side: Side, n: number): HTMLElement | null
  /** the page of a pane under a point of the screen and the point in that page's box (its content box as laid out, CSS px, its
   *  turn not undone), by arithmetic over the places of the pane and its pages kept since its layout last changed and its scroll
   *  and the follower's shift as their events give them (PDF-READER §17.4: the pointer's frame tests no element and reads no
   *  layout, its scrollTop either); null off its pages.
   *  While a pinch is shown its pages stand where its transform draws them, which the places do not hold: read as shown then */
  pointAt(side: Side, x: number, y: number): { page: number; x: number; y: number } | null
  /** a pane's scroller */
  containerOf(side: Side): HTMLElement
  /** what the right shows of page n that is not laid: the left's own drawing of it while it waits for its layer and the left
   *  shows it (the sync on, both panes shown), else its own page view of the original; the skeleton with no original. `settled`:
   *  the page stays the original's (its own page view, with its text layer and links) */
  originalOf(n: number, settled?: boolean): PageContent | null
  /** the layer's word on the pages (`fn(n)`: whether page n stays the original's), the right's pages asked again */
  settle(fn: ((n: number) => boolean) | null): void
  /** no layer for this paper (refused, none): every page the original's own */
  noLayer(on: boolean): void
  /** the pages ahead of the view drawn from now on, on both panes (the layer's first page in place, a near page shown as the
   *  original's, no layer to wait for, or AHEAD_HOLD_MS) */
  letAheadGo(): void
  /** whether the pages ahead still wait */
  readonly aheadHeld: boolean
  /** whether the left's PDF.js is drawing page n now (its page view running or paused) */
  leftDrawing(n: number): boolean
  readonly follower: Follower<PaneSide>
  on<K extends keyof PaneEvents>(type: K, f: Listener<K>): () => void
  probe(): Record<string, unknown>
  dispose(): void
}

export function createPanes(o: PanesOptions): Panes {
  const { kit, clock, root } = o
  const V = kit.viewer
  const ac = new AbortController(),
    signal = ac.signal
  let disposed = false
  const warn = (what: string, e: unknown) => o.warn?.(what, e)
  const listeners = new Map<keyof PaneEvents, Set<(e: unknown) => void>>()
  // (the pointer's places, kept and read again where the layout changed: below, `placesOf`)
  type Places = {
    left: number
    top: number
    pages: ({ top: number; left: number; w: number; h: number; end: number } | null)[]
  }
  const places = new Map<PaneSide, Places>()
  /** whether the right's kept scroll position (its scroll events') stands for its layout: lost where the places are read again
   *  (`replace`: a scale, a display, a resize, a document opened move the pane before its scroll event comes), found again at
   *  its next scroll event (tellRightPage reads it fresh meanwhile) */
  let rightKnown = false
  let scrolledAt = 0
  const replace = () => {
    places.clear()
    rightKnown = false
  }
  const tell = <K extends keyof PaneEvents>(type: K, e: PaneEvents[K]) => {
    if (disposed) return
    // (a scale, a display or a document opened moves the pages: their places read again at the next look)
    if (type === 'scale' || type === 'display' || type === 'opened') replace()
    for (const f of [...(listeners.get(type) ?? [])]) {
      try {
        f(e)
      } catch (err) {
        warn(`a ${type} listener`, err)
      }
    }
  }
  const observers = new Set<{ disconnect(): void }>()
  const observe = <T extends { disconnect(): void }>(x: T) => {
    observers.add(x)
    return x
  }

  let mode: Display = 'bilingual',
    narrow = false,
    syncOn = true,
    readingLine = READING_LINE
  let doc: PDFDocumentProxy | null = null,
    laid = false,
    boxes: Boxes | null = null,
    opening: { doc: PDFDocumentProxy; done(v: boolean): void } | null = null
  let kept: ReturnType<typeof readingPlace> | null = null
  let held: (() => void)[] = []
  let due = false,
    duePlace: ReturnType<typeof placesNow> = null,
    relaying = false
  let zoomChosen: Zoom | null = openingFit()
  let stepDelay = -1
  const counts = { layouts: 0, opens: 0 }

  // ---------------------------------------------------------------- the panes
  quietRoot(document.documentElement.style)
  // (a scroller the host's chrome renders holds its own `.pdfViewer`: taken, and left in place, emptied, at the end)
  const givenLeft = o.left.querySelector<HTMLElement>(':scope > .pdfViewer')
  const leftStack = givenLeft ?? document.createElement('div')
  leftStack.classList.add('pdfViewer')
  if (!givenLeft) o.left.append(leftStack)
  const L: PaneSide = {
    name: 'left',
    container: o.left,
    stack: leftStack,
    scrollX: 0,
    scrollY: 0,
    redraw: () => {},
    lend: () => {},
  }
  const R: PaneSide = {
    name: 'right',
    container: o.right,
    stack: null as unknown as HTMLElement,
    scrollX: 0,
    scrollY: 0,
    redraw: () => {},
    lend: () => {},
  }
  const sides = [L, R]
  const other = (s: PaneSide) => (s === L ? R : L)
  const bus: EventBus = new V.EventBus()
  const linkService: PDFLinkService = new V.PDFLinkService({ eventBus: bus, externalLinkTarget: V.LinkTarget.BLANK })
  // the right's own pages (arXiv's, not laid) carry PDF.js's links: a link service whose viewer is the right's pages, so that a
  // link inside the paper followed there moves the right (a destination, a page, the named actions, the optional content the
  // document's)
  const rightLinks: PDFLinkService = new V.PDFLinkService({
    eventBus: new V.EventBus(),
    externalLinkTarget: V.LinkTarget.BLANK,
  })
  // a link out of the paper, on either pane's own annotations, goes out through the host alone
  for (const one of [linkService, rightLinks]) {
    const ls = one as unknown as {
      addLinkAttributes(link: HTMLAnchorElement, url: string, newWindow?: boolean): void
    }
    const bind = ls.addLinkAttributes.bind(ls)
    ls.addLinkAttributes = (link, url, newWindow) => {
      bind(link, url, newWindow)
      link.addEventListener(
        'click',
        (e) => {
          e.preventDefault()
          o.openExternal(url)
        },
        { signal },
      )
    }
  }
  const hold: AheadHold = { on: false, viewers: new Set() }
  const Viewer = aheadHeld(V.PDFViewer, hold)
  const viewer = new Viewer({
    container: o.left as HTMLDivElement,
    viewer: leftStack as HTMLDivElement,
    eventBus: bus,
    linkService,
    textLayerMode: 1,
    removePageBorders: false,
    abortSignal: signal,
  } as ConstructorParameters<typeof V.PDFViewer>[0])
  linkService.setViewer(viewer)
  // a jump inside the paper of either pane's PDF.js links goes through the reader's one jump: the link clicked
  // for it read from the click whose handler PDF.js runs (a capture of each pane's clicks on a link annotation's anchor, read in
  // the same dispatch), its box on its page from where the annotation layer draws it
  if (o.jump) {
    const jump = o.jump
    let clicked: { s: PaneSide; a: Element; keyboard: boolean } | null = null
    for (const s of [L, R])
      s.container.addEventListener(
        'click',
        (e) => {
          const a = (e.target as Element | null)?.closest?.('.annotationLayer a')
          clicked = a ? { s, a, keyboard: noPointer(e as MouseEvent) } : null
          // (kept to the end of this task: a microtask would run before PDF.js's own handler, a browser checking its microtasks
          // after each listener of a click the user made; seen in a real browser, the link left unlit on the way back)
          if (a) setTimeout(() => (clicked = null), 0)
        },
        { capture: true, signal },
      )
    const clickOf = (side: Side) => () => {
      const c = clicked
      if (!c || c.s.name !== side) return null
      return { keyboard: c.keyboard, origin: originOf(c.s, c.a) }
    }
    routeInPaper(linkService, 'left', jump, clickOf('left'))
    routeInPaper(rightLinks, 'right', jump, clickOf('right'))
  }
  /** a PDF.js link's box on its page (PDF units), from where its annotation layer draws it; null where it cannot be read */
  function originOf(s: PaneSide, a: Element): PaneJump['origin'] {
    const box = a.closest('section') ?? a.parentElement
    const layer = a.closest('.annotationLayer')
    const n = Number((a.closest('.page') as HTMLElement | null)?.dataset.pageNumber)
    const vp = n ? viewportOf(n) : null
    if (!box || !layer || !vp) return null
    const lr = layer.getBoundingClientRect(),
      r = box.getBoundingClientRect()
    if (!lr.width || !lr.height) return null
    const kx = vp.width / lr.width,
      ky = vp.height / lr.height
    const [ax, ay] = vp.convertToPdfPoint((r.left - lr.left) * kx, (r.bottom - lr.top) * ky) as [number, number]
    const [bx, by] = vp.convertToPdfPoint((r.right - lr.left) * kx, (r.top - lr.top) * ky) as [number, number]
    return { side: s.name, page: n, box: [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)] }
  }
  // (the page boxes' rounding, one table for both panes: whichever draws page n at a scale first tells it)
  const rounding = roundingTable()
  /** the scale each page of the left was last drawn at, as PDF.js told it drawn (pagerendered): its canvas is that scale's while
   *  its page view's scale is the same; the pages being drawn, each told once drawn */
  const leftAt = new Map<number, number>()
  const leftWaits = new Map<number, (() => void)[]>()
  type LeftView = { div?: HTMLElement; canvas?: HTMLCanvasElement | null; renderingState?: number; scale?: number }
  const leftView = (n: number) => (laid ? (viewer.getPageView(n - 1) as LeftView | undefined) : undefined)
  const right = createStack({
    rounding,
    scroller: o.right,
    kit,
    scheduler: o.scheduler,
    clock,
    name: (n) => o.pageName('right', n),
    frame: (n) => viewportOf(n),
    boxed: (n) => boxes?.known(n) ?? true,
    links: rightLinks,
    sourceLang: SOURCE_LANG,
    ...(typeof o.keepPixels === 'number' ? { keepPixels: o.keepPixels } : {}),
    left: {
      canvas(n) {
        const lv = leftView(n)
        return lv?.canvas && lv.renderingState === FINISHED && leftAt.get(n) === lv.scale && lv.canvas.width > 0
          ? lv.canvas
          : null
      },
      box: (n) => leftView(n)?.div ?? null,
      drawing(n) {
        const st = leftView(n)?.renderingState
        if (!shown(L) || (st !== RUNNING && st !== PAUSED)) return null
        return new Promise<void>((done) => {
          const list = leftWaits.get(n) ?? []
          list.push(done)
          leftWaits.set(n, list)
        })
      },
      holds: (n) => !!leftView(n)?.renderingState,
    },
    warn,
  })
  R.stack = right.element
  rightLinks.setViewer({
    scrollPageIntoView: (x: { pageNumber: number; destArray?: unknown[] | null }) => jump(R, x),
    get currentPageNumber() {
      return rightPage
    },
    set currentPageNumber(n: number) {
      goToPage('right', Math.min(right.pages, Math.max(1, n)))
    },
    get pagesCount() {
      return right.pages
    },
    nextPage() {
      if (rightPage >= right.pages) return false
      goToPage('right', rightPage + 1)
      return true
    },
    previousPage() {
      if (rightPage <= 1) return false
      goToPage('right', rightPage - 1)
      return true
    },
    get pagesRotation() {
      return 0
    },
    set pagesRotation(_: number) {},
    get optionalContentConfigPromise(): unknown {
      return viewer.optionalContentConfigPromise
    },
    set optionalContentConfigPromise(p: unknown) {
      viewer.optionalContentConfigPromise = p as never
    },
    isInPresentationMode: false,
    pageLabelToPageNumber: () => null,
  } as never)

  // ---------------------------------------------------------------- geometry
  const pageCount = (s: PaneSide) => (s === L ? (laid ? viewer.pagesCount : 0) : right.pages)
  const pageDiv = (s: PaneSide, n: number): HTMLElement | null =>
    (s === L ? (viewer.getPageView(n - 1) as { div?: HTMLElement } | undefined)?.div : right.page(n)) ?? null
  /** page n's box, how it is turned and its points, at the paper's scale: the left's page view's, the one place it is known, for
   *  either pane (page 1's until the page is read: boxes.ts); null: no document */
  const viewportOf = (n: number): PageViewport | null =>
    (viewer.getPageView(n - 1) as { viewport: PageViewport } | undefined)?.viewport ?? null
  function pageTop(s: PaneSide, n: number): number | null {
    const div = pageDiv(s, n)
    if (!div) return null
    return div.offsetTop + div.clientTop + (div.offsetParent === s.stack ? s.stack.offsetTop + s.stack.clientTop : 0)
  }
  /** where what a destination names on page n stands in the page's box (CSS px: a point, or a rectangle's top left as shown), and
   *  whether it names a place down as the page is shown: on a page on its side its x says how far down, its y how far across. What
   *  it leaves out is the left, or the top, of the page as shown. null: no such page */
  function namedOn(n: number, dest: readonly unknown[]) {
    const [a, b, c, d] = dest.slice(2).map((v) => (typeof v === 'number' ? v : undefined))
    const flat = [undefined, a !== undefined && a >= 0 ? a : undefined]
    const by: Record<string, (number | undefined)[]> = {
      XYZ: [a, b],
      FitH: flat,
      FitBH: flat,
      FitV: [a],
      FitBV: [a],
      FitR: [a, d, c, b],
    }
    const [x, y, x1 = x, y1 = y] = by[(dest[1] as { name?: string } | undefined)?.name ?? ''] ?? []
    const at = panes.boxOf('right', n, [x ?? 0, y1 ?? 0, x1 ?? 0, y ?? 0])
    if (!at) return null
    const named = [x !== undefined, y !== undefined]
    const [across, down] = (viewportOf(n)?.rotation ?? 0) % 180 ? named.reverse() : named
    return { left: across ? Math.max(0, at.left) : 0, top: down ? Math.max(0, at.top) : 0, down }
  }
  const pageHeight = (s: PaneSide, n: number) => pageDiv(s, n)?.offsetHeight ?? 0
  function pageAt(s: PaneSide, y: number): number {
    const n = pageCount(s)
    if (!n) return 0
    let lo = 1,
      hi = n
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if ((pageTop(s, mid) ?? 0) + pageHeight(s, mid) > y) hi = mid
      else lo = mid + 1
    }
    return lo
  }
  /**
   * Whether a pane is shown (has a width), kept: read where a page is put in place and in a scroll, reading the pane's width
   * there paid the pending whole-document relayout in that task (docs/PDF-READER.md §17.9). Read as the panes are made
   * and where the reader changes a pane's display (`showMode`, the narrow view), and kept by a ResizeObserver of each pane's
   * container, whose callback runs once layout is done
   */
  const shownNow = new Map<PaneSide, boolean>()
  /** each pane's view height, kept with its width (the pill's page reads it: pageInView) */
  const heightNow = new Map<PaneSide, number>()
  const readShown = () => {
    for (const s of sides) {
      shownNow.set(s, s.container.clientWidth > 0)
      heightNow.set(s, s.container.clientHeight)
    }
  }
  const shown = (s: PaneSide) => shownNow.get(s) ?? false
  readShown()
  const widths = observe(new ResizeObserver(readShown))
  for (const s of sides) widths.observe(s.container)
  /**
   * Each pane's place as it last stood: the pane's height and its scroll, where its place was put (putAtPlace) or the pane
   * scrolled at the height its last layout gave (`heightNow`; a scroll at another is the browser's clamp inside a resize not
   * handled yet, never recorded), and as the pane stands once a resize of it is handled (the refit's observer, whatever it
   * laid: its first observation seeds it). Read by the place's one reader (readingPlace): where the pane's height is another
   * (inside a resize, which the browser lays out at the new height before any code of the reader runs, holding the scroll
   * within the pane's new end) the place is read as it stood, the place the reader was at before the resize (§11.7); once the
   * resize is handled, the pane as it is
   */
  const placedAt = new Map<PaneSide, { height: number; top: number }>()
  /** the page at `y` (the pane's scroll coordinates), read off its kept places as pageAt reads the layout */
  function keptPageAt(s: PaneSide, y: number): number {
    const ps = placesOf(s).pages
    let lo = 1,
      hi = ps.length
    if (!hi) return 0
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if ((ps[mid - 1]?.end ?? 0) > y) hi = mid
      else lo = mid + 1
    }
    return lo
  }

  // ---------------------------------------------------------------- the pointer's places (PDF-READER §17.4)
  /** each pane's content box on the screen and its pages' content boxes in its scroll coordinates, read once its layout changed
   *  (`replace`: a pane or its page stack resized, the window resized, a scale, a display, a document opened or laid) and kept,
   *  so that the page under the pointer is arithmetic in every frame of a scroll: the highlight's DOM hit test there
   *  (elementFromPoint, and the page's box read again each look) was a tenth of a scroll's main-thread time (§17.9) */
  /** an element's border box's top left on the screen as its layout places it, a transform left out (a follower's glide on the
   *  compositor, the contents panel's slide, a pinch shown): the offsets' chain, which no transform moves, to the whole pixel;
   *  its box on the screen, exact, where the two agree */
  function screenPlaceOf(el: HTMLElement): { left: number; top: number } {
    let x = el.offsetLeft,
      y = el.offsetTop
    for (let p = el.offsetParent as HTMLElement | null; p; p = p.offsetParent as HTMLElement | null) {
      x += p.offsetLeft + p.clientLeft - p.scrollLeft
      y += p.offsetTop + p.clientTop - p.scrollTop
    }
    const b = el.getBoundingClientRect()
    return Math.abs(b.left - x) < 1 && Math.abs(b.top - y) < 1 ? b : { left: x, top: y }
  }
  function placesOf(s: PaneSide): Places {
    const known = places.get(s)
    if (known) return known
    const c = s.container,
      b = screenPlaceOf(c),
      pages: Places['pages'] = []
    // (every page view the pane holds, laid or not yet: the left's from PDF.js's pages' init on)
    const total = s === L ? viewer.pagesCount : right.pages
    for (let n = 1; n <= total; n++) {
      const div = pageDiv(s, n),
        top = pageTop(s, n)
      const inStack = div?.offsetParent === s.stack
      pages.push(
        div && top !== null
          ? {
              top,
              left: div.offsetLeft + div.clientLeft + (inStack ? s.stack.offsetLeft + s.stack.clientLeft : 0),
              w: div.clientWidth,
              h: div.clientHeight,
              // (where the page ends as pageAt reads it: its border box's bottom)
              end: top + div.offsetHeight,
            }
          : null,
      )
    }
    const p = { left: b.left + c.clientLeft, top: b.top + c.clientTop, pages }
    places.set(s, p)
    return p
  }
  const bothShown = () => mode === 'bilingual' && !narrow
  const available = () => !!doc && laid && right.pages > 0
  const active = () => syncOn && available() && bothShown()
  function levelTo(from: PaneSide): number | null {
    const to = other(from),
      D = from.container.scrollTop,
      n = pageAt(from, D)
    if (!n) return null
    const a = pageTop(from, n),
      b = pageTop(to, n),
      ha = pageHeight(from, n),
      hb = pageHeight(to, n)
    if (a == null || b == null || !ha) return null
    return (
      b + (D - a) * (hb / ha) + to.container.getBoundingClientRect().top - from.container.getBoundingClientRect().top
    )
  }
  const laidOut = (el: Element) =>
    new Promise<void>((resolve) => {
      const done = () => {
        seen.disconnect()
        observers.delete(seen)
        clock.clear(late)
        resolve()
      }
      const seen = observe(new ResizeObserver(done))
      const late = clock.later(done, LAID_MS)
      seen.observe(el)
    })

  // ---------------------------------------------------------------- the follower
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? { matches: false }
  /** PDF.js told the left shows `shift()` px below its scrollTop (its private `_getVisiblePages`, lent: listed) */
  L.lend = (shift) => {
    const v = viewer as unknown as { _getVisiblePages?: () => unknown; container: unknown }
    if (!shift) {
      delete v._getVisiblePages
      return
    }
    v._getVisiblePages = function (this: { container: HTMLElement }) {
      const real = this.container
      this.container = {
        scrollTop: real.scrollTop + shift(),
        scrollLeft: real.scrollLeft,
        clientHeight: real.clientHeight,
        clientWidth: real.clientWidth,
      } as HTMLElement
      try {
        return (Object.getPrototypeOf(this) as { _getVisiblePages(): unknown })._getVisiblePages.call(this)
      } finally {
        this.container = real
      }
    }
  }
  L.redraw = () => viewer.update()
  R.redraw = () => tellRightPage()
  const follower = createFollower<PaneSide>({
    panes: { left: L, right: R },
    active,
    target: levelTo,
    rested: (s) => tell('rested', { side: s.name }),
    clock,
    laidOut,
    timer: o.scrollEnd === 'timer' || !('onscrollend' in globalThis),
    compositor:
      typeof (globalThis as { ScrollTimeline?: unknown }).ScrollTimeline === 'function'
        ? (globalThis as unknown as { ScrollTimeline: never }).ScrollTimeline
        : null,
    reduced: () => reduced.matches,
    window: globalThis,
    signal,
  })

  // ---------------------------------------------------------------- the panes' inputs
  /** whether two fingers have been down since a finger last came down alone: no release of theirs is a tap. Read from each
   *  touchstart's own list of the fingers on the surface, so that no lost end leaves it standing (§6.8: a count of the
   *  pointers' ends stood where an end never reached the pane, the element its finger came down on replaced under it, and
   *  every tap after it would have been none) */
  let manyFingers = false
  document.addEventListener(
    'touchstart',
    (e) => {
      const n = e.touches.length
      if (n > 1) manyFingers = true
      else if (n === 1) manyFingers = false
    },
    { capture: true, passive: true, signal },
  )
  for (const s of sides) {
    const c = s.container,
      opts = { passive: true, signal }
    c.addEventListener(
      'scroll',
      () => {
        // (nothing of the reader scrolls a pane while a pinch is shown. Two fingers': a scroll under them is the browser's own pan
        // of a scroll the first finger began before the second came down (Chromium goes on with it, its moves no longer
        // cancelable), and the next step's transform stands on it, the point the fingers hold kept under them. Any other
        // preview's (a wheel's, a double tap's): a scroll another made (the find bar, a script) commits it first, the pane kept
        // where that scroll took it)
        const p = preview?.panes.find((x) => x.t === s)
        if (p) p.scroll = { ...p.scroll, x: c.scrollLeft, y: c.scrollTop }
        if (preview?.touch) stepSoon()
        else if (preview) settle()
        s.scrollX = c.scrollLeft
        s.scrollY = c.scrollTop
        // (the pane moved: its place stands where it scrolled to, at the reading line of the height its layout last gave. A
        // scroll at another height is no move of the reader's but the browser's clamp inside a resize not handled yet: the pane
        // laid out at its new height, its scroll held within its new end, an event WebKit and Firefox dispatch before the
        // resize's observers run, Chromium a frame after them. The place stays where it stood, for the resize's handling to
        // read (§11.7). The height read lays nothing out: the scroll's reads above did, where anything was to lay out)
        const laidHeight = heightNow.get(s)
        if (laidHeight !== undefined && c.clientHeight === laidHeight)
          placedAt.set(s, { height: laidHeight, top: c.scrollTop })
        follower.scrolled(s)
        if (s === R) {
          rightKnown = true
          tellRightPage()
        }
        scrolledAt = clock.now()
        tell('scrolled', { side: s.name })
      },
      opts,
    )
    // (a wheel with Ctrl is a zoom, never a scroll: the pinch's step makes its pane the driver, and binds nothing; a wheel with
    // ⌘ held is a scroll, as the chrome's pinch has it, §6.8)
    // (any other input ends a pinch under way: it is committed first)
    for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown'])
      c.addEventListener(
        type,
        (e) => {
          boxes?.moved()
          if (type !== 'wheel' || !(e as WheelEvent).ctrlKey) {
            settle()
            follower.input(s, type)
          }
        },
        opts,
      )
    c.addEventListener('pointermove', () => follower.hover(s), opts)
    c.addEventListener('scrollend', () => follower.ended(s), opts)
    // a click, told apart from a drag that selects text, by the press and its release; none while two fingers have been down
    // (a pinch's planted finger lifted first had been a tap, and levelled the other pane to it)
    let press: { x: number; y: number; t: number } | null = null
    c.addEventListener(
      'pointerdown',
      (e) => {
        press = e.button === 0 ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null
      },
      opts,
    )
    c.addEventListener(
      'pointerup',
      (e) => {
        const p = press
        press = null
        if (
          !p ||
          (e.pointerType === 'touch' && manyFingers) ||
          Math.hypot(e.clientX - p.x, e.clientY - p.y) > 4 ||
          e.timeStamp - p.t > 600 ||
          !(globalThis.getSelection?.()?.isCollapsed ?? true)
        )
          return
        if ((e.target as Element | null)?.closest?.('a[href]')) return
        alignClick(s, e)
      },
      { signal },
    )
    // (a finger's double tap fits the block under it, §6.8: a mouse's double click stays what it is)
    readDoubleTap(c, (x, y, on) => tapZoom(s, x, y, on), signal)
  }
  // two fingers over the pages (§6.8): the gesture is the reader's alone from the second finger down until they lift. Read on
  // the reader's root, so that two fingers come down anywhere around the panes; taken where the first came down on a pane's
  // pages (its scroller: never its pill, its scroll indicator, the toolbar or a card), the preview begun there (every box read,
  // the one layer made ready), each frame's moves one step of it, committed once as they lift
  readTouchZoom(
    root,
    {
      start(x, y, target) {
        const s = target instanceof Node ? sides.find((t) => t.container.contains(target)) : undefined
        if (!s || disposed || !laid || !shown(s)) return false
        settle()
        if (!beginPinch(s)) return false
        const pv = preview as Preview
        pv.touch = true
        touch = { s, pv, at: [x, y], f: 1, q: [x, y], frame: 0 }
      },
      change(f, x, y) {
        if (!touch) return
        touch.f *= f
        touch.q = [x, y]
        stepSoon()
      },
      end() {
        const t = touch
        touch = null
        if (!t || preview !== t.pv) return
        clock.cancel(t.frame)
        // (the moves its frame still held, taken in the commit: the fingers' last step)
        if (t.f !== 1 || t.q[0] !== t.at[0] || t.q[1] !== t.at[1]) stepPinch(t.pv, t.s, t.f, t.q, t.at, false)
        commitPinch()
      },
    },
    signal,
  )
  globalThis.addEventListener('touchstart', (e) => follower.touches((e as TouchEvent).touches?.length ?? 1), {
    passive: true,
    capture: true,
    signal,
  })
  // (the fingers' lifts told the follower whatever becomes of the element they came down on: followTouches, §6.8)
  followTouches(document.documentElement, (e, how) => how !== 'start' && follower.touches(e.touches.length), signal)
  const refit = observe(
    new ResizeObserver((entries) => {
      const resized = entries.map(({ target }) => (target === L.container ? L : target === R.container ? R : null))
      if (laid && !relaying && !preview && typeof zoomChosen === 'string')
        for (const s of resized) {
          if (!s || !shown(s) || (s === R && shown(L))) continue
          scaled(() => fitShown(zoomChosen as Exclude<Zoom, number>))
        }
      // (the resize handled, whatever it laid, a fixed zoom's included: each pane's place is the pane as it now is, so that
      // no later reading, a zoom's or a jump's, takes it for a resize under way)
      for (const s of resized) if (s) placedAt.set(s, { height: s.container.clientHeight, top: s.container.scrollTop })
      // (each pane resized asked what it has in view. The left is PDF.js's: its viewer reads that, the part to draw and the page
      // shown, on a scroll and a new scale alone, and its own application has it read again as the window is resized. The right's
      // page is told here, its part in view the stack's to ask)
      if (laid && resized.includes(L) && shown(L)) viewer.update()
      if (laid && resized.includes(R)) tellRightPage(true)
    }),
  )
  for (const s of sides) refit.observe(s.container)
  // (the pointer's places read again where a pane, its page stack or the window is resized: the contents panel's slide, the
  // narrow view, a page laid, a zoom's pages)
  const placed = observe(new ResizeObserver(replace))
  for (const s of sides) {
    placed.observe(s.container)
    placed.observe(s.stack)
  }
  globalThis.addEventListener('resize', replace, { signal })

  // ---------------------------------------------------------------- the original's pages on the right; the pages ahead
  let settled: (n: number) => boolean = () => false,
    layerless = false
  function originalOf(n: number, isSettled = false): PageContent | null {
    if (!doc || !laid) return right.pages ? { kind: 'skeleton', key: 'skeleton' } : null
    const cover = o.cover?.(n) ?? null
    const view: ViewContent = { key: 'original', doc, config: null, own: true, over: null, cover }
    if (isSettled || layerless || settled(n) || !active()) return view
    return { kind: 'left', key: 'left', fallback: view, cover }
  }
  right.contentOf = (n) => originalOf(n)
  let aheadTimer = 0
  function holdAhead() {
    clock.clear(aheadTimer)
    hold.on = true
    right.hold(true)
    aheadTimer = clock.later(() => goAhead(), AHEAD_HOLD_MS)
  }
  function goAhead() {
    clock.clear(aheadTimer)
    aheadTimer = 0
    right.hold(false)
    letAheadGo(hold)
  }

  // ---------------------------------------------------------------- PDF.js's events, the stack's
  const on = (name: string, fn: (e: never) => void) => bus.on(name, fn as (e: unknown) => void, { signal } as never)
  on('pagesinit', () => {
    if (!doc || !opening) return
    if (typeof zoomChosen === 'number') setScale(zoomChosen)
    else if (zoomChosen === null && scaleTold) setScale(scaleTold.scale)
    // (a fit: the reader's own number, the first page's; the right alone is fitted once its pages are laid, below)
    else setScale((shown(L) ? fitNow(zoomChosen ?? 'page-width') : null) ?? 1)
    const mine = opening
    // (another document: its pages ahead wait for its layer's first page, or the bound, again)
    holdAhead()
    const own = createBoxes({
      viewer,
      doc: mine.doc,
      clock,
      held: () => !!preview,
      framed: (n) => right.framed(n),
      still,
    })
    boxes = own
    right.layout(mine.doc, viewer.currentScale)
    laid = true
    if (!shown(L) && shown(R) && typeof zoomChosen === 'string') fitShown(zoomChosen)
    else if (zoomChosen === 'text-width') centreText()
    nameLeft()
    if (kept) panes.putAt(kept)
    else {
      const level = shown(L) && shown(R) ? levelTo(L) : null
      if (level != null) follower.put(R.container, level)
    }
    kept = null
    follower.invalidate()
    // (the slots in the first view were asked while the pages were laid out, the original not yet laid on them: the skeleton.
    // Asked again now, whatever the borrow, at the scale and the place just set: a page in view shows the original's own view
    // as soon as it can be drawn, page 1 as page 2, where only a change of the borrow (both panes shown) asked them before)
    right.refresh()
    reportSync()
    tellLeftPage()
    tellRightPage(true)
    opening = null
    const run = held
    held = []
    for (const f of run) {
      try {
        f()
      } catch (e) {
        warn('a command given while the original opened', e)
      }
    }
    // (every page read once one of it is drawn on either pane, none beside the first drawing, or at once where PDF.js draws none)
    viewer.pagesPromise?.then(own.readAll, () => {})
    mine.done(true)
  })
  on('scalechanging', ({ scale }: { scale: number }) => {
    follower.invalidate()
    if (right.pages) right.setScale(scale, stepDelay)
    tellScale(scale)
  })
  on('pagerendered', (e: { source: unknown; pageNumber: number; error?: unknown; isDetailView?: boolean }) => {
    const { pageNumber, error } = e
    // (a page of this document: one of a document let go may end its drawing late)
    if (!laid || e.isDetailView || e.source !== viewer.getPageView(pageNumber - 1)) return
    // (the left's drawing, where a page of the right shows it or waits for it: taken again, or its own page view where it failed)
    const lv = leftView(pageNumber)
    if (lv && !error) leftAt.set(pageNumber, lv.scale ?? 0)
    else leftAt.delete(pageNumber)
    const waits = leftWaits.get(pageNumber)
    leftWaits.delete(pageNumber)
    for (const f of waits ?? []) f()
    right.leftDrawn(pageNumber, !error)
    if (error) return
    const div = pageDiv(L, pageNumber)
    if (div)
      rounding.set(
        pageNumber,
        viewer.currentScale,
        div.style.getPropertyValue('--scale-round-x'),
        div.style.getPropertyValue('--scale-round-y'),
      )
    tell('drawn', { side: 'left', page: pageNumber, scale: viewer.currentScale, key: null })
  })
  on('pagechanging', () => tellLeftPage())
  // a page view's text layer holds the original's words: marked as the paper's language, the layer alone, so that the page's
  // name, its links' names and the chrome keep the interface's
  on('textlayerrendered', (e: { source?: { textLayer?: { div?: HTMLElement } } }) =>
    e.source?.textLayer?.div?.setAttribute('lang', SOURCE_LANG),
  )
  right.on('drawn', (e) => {
    void boxes?.readAll()
    if (!e.detail) tell('drawn', { side: 'right', page: e.n, scale: e.scale, key: e.key })
  })
  right.on('shown', () => tellRightPage())
  // a page the right drew first at a scale: the left's page box takes its rounding until PDF.js draws it there (the same value)
  const unround = rounding.on((n) => {
    const pv = viewer.getPageView(n - 1) as { div?: HTMLElement; renderingState?: number; scale?: number } | undefined
    const r = rounding.get(n, viewer.currentScale)
    if (!pv?.div || !r || pv.renderingState === 3) return
    for (const [v, x] of [
      ['--scale-round-x', r[0]],
      ['--scale-round-y', r[1]],
    ] as const) {
      if (pv.div.style.getPropertyValue(v) === x) continue
      if (x) pv.div.style.setProperty(v, x)
      else pv.div.style.removeProperty(v)
    }
  })
  function nameLeft() {
    for (let i = 0; i < viewer.pagesCount; i++) {
      const pv = viewer.getPageView(i) as { div: HTMLElement; id: number } | undefined
      if (!pv) continue
      pv.div.removeAttribute('data-l10n-id')
      pv.div.removeAttribute('data-l10n-args')
      pv.div.setAttribute('aria-label', o.pageName('left', pv.id))
    }
  }

  // ---------------------------------------------------------------- what is told
  let leftTold = '',
    rightTold = '',
    rightPage = 1,
    syncTold: { on: boolean; available: boolean } | null = null,
    scaleTold: { scale: number; zoom: Zoom | null } | null = null
  function tellLeftPage() {
    if (!laid) return
    const key = `${viewer.currentPageNumber}/${viewer.pagesCount}`
    if (key === leftTold) return
    leftTold = key
    tell('page', { side: 'left', page: viewer.currentPageNumber, pages: viewer.pagesCount })
  }
  /**
   * The right's page told (the chrome's page number): the page at the right's shown top. It reads no layout
   * (docs/PDF-READER.md §17.9): it runs where a page is put in place (the stack's `shown`) and in every scroll, and a
   * read there paid the pending whole-document relayout (56 forced layouts, 344 ms, over a scroll of 2610.20808v1): the scroll
   * position the pane's scroll events keep, the page from the pointer's kept places (read again only once a layout changed:
   * `replace`). Fresh (`fresh`, or the kept position not standing: `rightKnown`) where the pane has moved before its scroll event
   * came: the reader moved it itself (its places put, a relayout), or a scale, a display or a resize moved its pages; told from
   * kept values there, 2 of 248 tells differed over the lab paper's display change and narrow view, the kept position the old
   * scale's while the places were the new one's (docs/PDF-READER.md §17.9)
   */
  function tellRightPage(fresh = false) {
    if (!right.pages || !shown(R)) return
    // (the page the left's PDF.js would read of the same view: pageInView, its rule; before, the page at the view's top, which
    // at a paper's end read page 1 over the last lines of it while the left read 2)
    const top = fresh || !rightKnown ? follower.shownAt(R) : follower.shownAt(R, (q) => q.scrollY)
    if (fresh || !rightKnown) places.delete(R)
    const n =
        pageInView(placesOf(R).pages, top, heightNow.get(R) || R.container.clientHeight, rightPage) ||
        (fresh || !rightKnown ? pageAt(R, top + 1) : keptPageAt(R, top + 1)) ||
        1,
      pages = right.pages,
      key = `${n}/${pages}`
    rightPage = n
    if (key === rightTold) return
    rightTold = key
    tell('page', { side: 'right', page: n, pages })
  }
  function tellScale(scale: number) {
    if (scaleTold && scaleTold.scale === scale && scaleTold.zoom === zoomChosen) return
    scaleTold = { scale, zoom: zoomChosen }
    tell('scale', { scale, zoom: zoomChosen })
  }
  /** whether the right's waiting pages show the left's drawing: told the stack where it changes */
  let borrowing = false
  function reborrow() {
    const b = active()
    if (b === borrowing) return
    borrowing = b
    right.refresh()
  }
  function reportSync() {
    reborrow()
    const a = available(),
      now = syncOn && a
    if (syncTold && syncTold.on === now && syncTold.available === a) return
    syncTold = { on: now, available: a }
    tell('sync', { on: now, available: a })
    follower.reset()
  }
  function showMode() {
    root.setAttribute('data-axt-pdf-mode', mode)
    readShown()
    tell('display', { display: mode })
  }

  // ---------------------------------------------------------------- the original
  function open(next: PDFDocumentProxy): Promise<'opened' | 'superseded'> {
    if (disposed) return Promise.resolve('superseded')
    settle()
    if (opening) opening.done(false)
    if (doc && laid) letGo()
    counts.opens++
    return new Promise((resolve) => {
      opening = { doc: next, done: (ok) => resolve(ok ? 'opened' : 'superseded') }
      doc = next
      viewer.setDocument(next)
      linkService.setDocument(next)
      rightLinks.setDocument(next)
    }).then((r) => {
      if (r === 'opened') tell('opened', { pages: next.numPages })
      return r as 'opened' | 'superseded'
    })
  }
  function letGo() {
    settle()
    if (laid) kept = readingPlace(readSide())
    doc = null
    laid = false
    boxes?.close()
    boxes = null
    leftAt.clear()
    for (const list of leftWaits.values()) for (const f of list) f()
    leftWaits.clear()
    // (the slots keep their sizes and show the skeleton until an original is shown again)
    right.blank()
    viewer.setDocument(null as never)
    linkService.setDocument(null as never)
    rightLinks.setDocument(null as never)
    leftTold = ''
    follower.invalidate()
    reportSync()
  }

  // ---------------------------------------------------------------- zoom and fit
  /** the scale PDF.js's viewer holds, given as a number: never a fit's name, whose preset fits the page in view (fitScale) */
  const setScale = (v: number) => {
    viewer.currentScaleValue = String(v)
  }
  function pageSize() {
    const vp = viewportOf(1)
    return vp?.scale ? { w: (vp.width / vp.scale) * PDF_TO_CSS, h: (vp.height / vp.scale) * PDF_TO_CSS } : null
  }
  /**
   * A fit's scale on the panes shown (PDF-READER §3): the paper's own, its first page's whatever page is in view, so that the
   * paper stands at one scale in both panes; PDF.js is given the number, never the fit's name (its preset fits the page its
   * viewer calls current: on a paper of mixed page sizes, a refit with a wide page in view rescaled the whole paper, and the
   * left stood at another scale than the right alone at the same width). Where the left is shown, PDF.js's own arithmetic of the
   * preset over the first page's view (fit.ts viewFit), so that on a paper of one size the scale is the one the preset set, to
   * its last bit; the reading width bounds the page's width in a single display (§3), as before; the right alone, by the
   * reader's arithmetic from the page's size, as it has always been fitted. null where nothing is laid or the pane has no room
   */
  function fitScale(fit: Exclude<Zoom, number | 'text-width'>): number | null {
    const size = pageSize(),
      s = shown(L) ? L : shown(R) ? R : null,
      v = viewer.getPageView(0) as { width: number; height: number; scale: number } | undefined
    if (!size || !s) return null
    if (fit === 'page-actual') return 1
    const c = s.container,
      single = !bothShown() || s === R
    let scale: number
    if (fit === 'page-width' && single && c.clientWidth - FIT_PADDING > READING_WIDTH) scale = READING_WIDTH / size.w
    else if (s === L) {
      if (!v?.width) return null
      scale = viewFit(fit, c.clientWidth, c.clientHeight, v)
    } else {
      const byWidth = (c.clientWidth - FIT_PADDING) / size.w
      scale = fit === 'page-fit' ? Math.min(byWidth, (c.clientHeight - FIT_PADDING_Y) / size.h) : byWidth
    }
    return scale > 0 ? scale : null
  }
  /** a zoom's scale on the panes shown, a number: a fit's the paper's own (fitScale); the text's fit where the paper's block is
   *  known (textScale), else the page's, as before (a paper still being made: no part read yet); null where nothing is laid */
  function fitNow(z: Exclude<Zoom, number>): number | null {
    if (z !== 'text-width') return fitScale(z)
    const s = shown(L) ? L : shown(R) ? R : null
    return (s ? textScale(s) : null) ?? fitScale('page-width')
  }
  /** a fit laid on the panes shown, the text's block in their middle where the fit is the text's (§6.8) */
  function fitShown(fit: Exclude<Zoom, number>) {
    const scale = fitNow(fit)
    if (scale === null) return
    setScale(scale)
    if (fit === 'text-width') centreText()
  }
  /** a page fit as a scale for a pane `w` wide and a page `pageW` wide (CSS px at scale 1): the page's width in the pane less
   *  FIT_PADDING, bounded by the reading width in a single display (§3), by the reader's arithmetic (a touch screen's fits) */
  const pageFitOf = (w: number, pageW: number) =>
    (!bothShown() && w - FIT_PADDING > READING_WIDTH ? READING_WIDTH : w - FIT_PADDING) / pageW
  /** the text's fit in pane s (§6.8): fit.ts fitOf over the paper's block; null where the block is not known */
  function textScale(s: PaneSide): number | null {
    const size = pageSize(),
      block = o.text?.block() ?? null,
      w = s.container.clientWidth
    if (!size || !block || !w) return null
    return fitOf(pageFitOf(w, size.w), w, (block[1] - block[0]) * PDF_TO_CSS)
  }
  /** the paper's block in the middle of each pane shown, on the page the pane reads (§6.8): its left edge FIT_PADDING / 2 from
   *  the pane's where the fit is the block's own; a page no wider than its pane is left centred, as it is laid */
  function centreText() {
    const block = o.text?.block()
    if (!block) return
    for (const s of sides) {
      if (!shown(s)) continue
      const c = s.container,
        n = pageAt(s, c.scrollTop + c.clientHeight * readingLine) || 1,
        div = pageDiv(s, n),
        vp = viewportOf(n)
      if (!div || !vp || vp.rotation) continue
      const left =
        div.offsetLeft + div.clientLeft + (div.offsetParent === s.stack ? s.stack.offsetLeft + s.stack.clientLeft : 0)
      const a = vp.convertToViewportPoint(block[0], 0)[0] as number,
        b = vp.convertToViewportPoint(block[1], 0)[0] as number
      c.scrollLeft = left + (a + b) / 2 - c.clientWidth / 2
    }
  }
  const readSide = () => {
    const d = follower.driver()
    return d && shown(d) ? d : shown(L) ? L : R
  }
  /** the place pane s reads: the page at its reading line and how far down it; inside a resize (the pane at another height than
   *  its place's, placedAt) the place as it stood, its line at the height before and its scroll as it was; with the line's height,
   *  the page's and the scale, for putAtPlace */
  function readingPlace(s: PaneSide) {
    const c = s.container,
      was = placedAt.get(s),
      resized = !!was && was.height !== c.clientHeight,
      lineHeight = was && resized ? was.height : c.clientHeight,
      scroll = was && resized ? was.top : c.scrollTop,
      place = {
        doc: scroll / Math.max(1, c.scrollHeight - c.clientHeight),
        page: 0,
        at: 0,
        tall: 0,
        h: lineHeight,
        k: viewer.currentScale,
        x: c.scrollLeft,
      }
    if (!shown(s) || !pageCount(s)) return place
    const y = scroll + lineHeight * readingLine,
      n = pageAt(s, y),
      top = pageTop(s, n),
      h = pageHeight(s, n)
    return top == null || !h ? place : { ...place, page: n, at: (y - top) / h, tall: h }
  }
  /** pane s put at `place`: at the reading line of the pane as it now is, where the pages were rescaled since the place was read
   *  (a fit at a resize, a zoom, a display's fit); where they were not, at the line the place was read at, so that nothing moves
   *  (the browser keeps the view's top across a resize that rescales nothing, §6.8), and as far below the page's top as it was
   *  read, where the page's own box has come since (`still`). A place given from outside (`putAt`) names none of them: the pane
   *  as it now is */
  function putAtPlace(
    s: PaneSide,
    place: { doc: number; page: number; at: number; tall?: number; h?: number; k?: number },
  ) {
    const c = s.container,
      same = place.k === viewer.currentScale,
      lineHeight = (same && place.h) || c.clientHeight
    const top = place.page ? pageTop(s, place.page) : null,
      h = place.page ? pageHeight(s, place.page) : 0
    if (top != null && h) follower.put(c, top + place.at * ((same && place.tall) || h) - lineHeight * readingLine)
    else follower.put(c, place.doc * (c.scrollHeight - c.clientHeight))
    // (the pane as it now is: a place put where it was read, at the line of the height before, stands at no resize under way)
    placedAt.set(s, { height: c.clientHeight, top: c.scrollTop })
  }
  /** where the panes are read: scrolled together they have one place, the one's the reader moves, which the other is brought to;
   *  apart, each its own */
  function placesNow() {
    if (!laid) return null
    const own = new Map<PaneSide, ReturnType<typeof readingPlace>>()
    if (!active()) for (const s of sides) if (shown(s)) own.set(s, readingPlace(s))
    return { read: own.get(readSide()) ?? readingPlace(readSide()), own }
  }
  function putAll(at: ReturnType<typeof placesNow>) {
    if (!at || !laid) return
    follower.bake()
    for (const s of sides) if (shown(s)) putAtPlace(s, at.own.get(s) ?? at.read)
    // (the next step is counted from here, not from where it ends)
    follower.rebase()
  }
  function scaled(change: () => void) {
    const at = placesNow()
    change()
    putAll(at)
  }
  /** `set`, which gives pages their own boxes, on both panes in this one task: what the reader sees stays where it is, the page
   *  at the reading line as far below its top */
  function still(set: () => void) {
    settle()
    scaled(set)
    replace()
    tellRightPage(true)
  }
  /** pane s the one the reader moves, to a place */
  function lead(s: PaneSide) {
    boxes?.moved()
    follower.take(s)
  }
  function zoomTo(z: Zoom) {
    if (disposed) return
    settle()
    if (!laid) {
      held.push(() => zoomTo(z))
      return
    }
    zoomChosen = z
    scaled(() => (typeof z === 'string' ? fitShown(z) : setScale(z)))
    tellScale(viewer.currentScale)
    follower.zoomed()
  }
  function zoomBy(factor: number) {
    if (disposed) return
    settle()
    if (!laid) {
      held.push(() => zoomBy(factor))
      return
    }
    zoomChosen = null
    const cur = viewer.currentScale,
      next = Math.min(4, Math.max(0.25, cur * factor))
    scaled(() => {
      if (next === cur) return
      stepDelay = STEP_DELAY
      try {
        viewer.updateScale({ scaleFactor: next / cur, drawingDelay: STEP_DELAY })
      } finally {
        stepDelay = -1
      }
    })
    tellScale(viewer.currentScale)
    follower.zoomed()
  }

  // ---------------------------------------------------------------- the pinch (docs/PDF-READER.md §6.8)
  // One preview for every zoom gesture (a wheel's pinch, two fingers, a double tap): from its start until its commit it moves one
  // thing, each pane's stack by one transform, the zoom and the pan together (uniform: what is under the gesture stays under it);
  // every box is read as it begins, a step writes that transform alone, nothing scrolls, nothing is drawn or told; one commit
  let pinchRest = 1,
    pinchScale = 0,
    pinchWay = 0
  /** the pinch shown: the factor asked, the factor shown (what the last pinch's rounding left with it), its commit's timer (a
   *  wheel's and a double tap's: two fingers are committed as they lift), each pane's view of it; `carried`, whether two fingers
   *  carried a point (its commit puts each pane's at the fingers, its scale changed or not); `touch`, two fingers' (the
   *  gesture the reader's alone until they lift); `fit`, a double tap's fit, the zoom chosen once it is committed (a pinch's:
   *  none) */
  let preview: Preview | null = null
  /** two fingers down over a pane's pages: the pane, the preview they began, the point they were over at the last step, the
   *  factor and the point their moves since make, the frame that steps them */
  let touch: {
    s: PaneSide
    pv: Preview
    at: [number, number]
    f: number
    q: [number, number]
    frame: number
  } | null = null
  const pagesOf = (t: PaneSide): HTMLElement[] => {
    const out: HTMLElement[] = []
    for (let n = 1; n <= pageCount(t); n++) {
      const d = pageDiv(t, n)
      if (d) out.push(d)
    }
    return out
  }
  /** a step of a zoom gesture over side `which` (a wheel's from the chrome, once a frame): its preview begun at its first, the
   *  step shown, committed PINCH_COMMIT_MS after its last */
  function pinch(which: Side, factor: number, origin: [number, number]) {
    if (disposed || !laid || !(factor > 0)) return
    const s = which === 'left' ? L : R
    // (two fingers' preview is theirs until they lift)
    if (preview?.touch) return
    if (!preview && !beginPinch(s)) return
    const pv = preview as Preview
    if (!pv.panes.some((p) => p.t === s)) return
    stepPinch(pv, s, factor, origin, undefined, true)
    clock.clear(pv.timer)
    pv.timer = clock.later(commitPinch, PINCH_COMMIT_MS)
  }
  /** a preview begun over pane s: the follower held, the near window held, every pane shown read (its pages' boxes, its scroll,
   *  its stack), then each one's layer made ready, the stack's width held where the view is scrolled across (all the reads,
   *  then the writes: no layout read between two writes) */
  function beginPinch(s: PaneSide): boolean {
    if (!shown(s)) return false
    follower.zooming(s)
    right.holdNear(true)
    const pv: Preview = { want: 1, k: 1, timer: 0, panes: [], carried: false, touch: false }
    for (const t of sides) if (shown(t)) pv.panes.push(readPane(t))
    for (const p of pv.panes) {
      const st = p.t.stack.style
      st.setProperty('transform-origin', '0 0')
      st.setProperty('will-change', 'transform')
      if (p.width !== null) st.setProperty('min-width', `${p.width}px`)
    }
    preview = pv
    return true
  }
  /** two fingers' moves stepped in the next frame: one step a frame however many moves it holds */
  function stepSoon() {
    const t = touch
    if (!t || t.frame) return
    t.frame = clock.frame(() => {
      t.frame = 0
      if (touch !== t || preview !== t.pv) return
      stepPinch(t.pv, t.s, t.f, t.q, t.at, true)
      t.at = t.q
      t.f = 1
    })
  }
  /** a step: the factor carried whole (the fingers' own, never rounded: a step rounded to PDF.js's hundredth held the picture for
   *  frames between its changes), the point under the gesture held (two fingers: the point they were over at the step before,
   *  carried to where they are now; a wheel: the point under the pointer now, taken again as it moves), the layout the commit
   *  will make worked out from the boxes read as the preview began, and shown where `show` */
  function stepPinch(
    pv: Preview,
    s: PaneSide,
    factor: number,
    origin: [number, number],
    from: [number, number] | undefined,
    show: boolean,
  ) {
    const cur = viewer.currentScale
    pv.want = Math.min(25 / cur, Math.max(0.1 / cur, pv.want * factor))
    const way = Math.sign(pv.want - 1),
      rest = cur === pinchScale && way === pinchWay ? pinchRest : 1
    // (fingers that carry the pages and ask no scale keep the one they began at, unrounded, and the fit chosen with it)
    pv.k = pv.want === 1 ? 1 : Math.min(25 / cur, Math.max(0.1 / cur, pv.want * rest))
    const b = pv.panes.find((p) => p.t === s)?.box
    for (const p of pv.panes) {
      const at = (x: number, y: number) => ({
        x: Math.min(p.box.w, Math.max(0, x - (b ?? p.box).left)),
        y: Math.min(p.box.h, Math.max(0, y - (b ?? p.box).top)),
      })
      const q = at(...origin)
      if (from) {
        p.kept ??= keptAt(p, at(...from))
        p.q = q
        pv.carried = true
      } else if (!p.kept || !p.q || q.x !== p.q.x || q.y !== p.q.y) {
        p.kept = keptAt(p, q)
        p.q = q
      }
      p.plan = planOf(p, pv.k)
      if (show) showPreview(p, pv.k)
    }
    if (pv.want !== 1) zoomChosen = null
  }
  function readPane(t: PaneSide): PinchPane {
    const c = t.container,
      cb = c.getBoundingClientRect(),
      sb = t.stack.getBoundingClientRect()
    const ox = cb.left + c.clientLeft - c.scrollLeft,
      oy = cb.top + c.clientTop - c.scrollTop
    const pages = pagesOf(t).map((div) => {
      const r = div.getBoundingClientRect()
      return { div, left: r.left - ox, top: r.top - oy, w: r.width, h: r.height, centred: false }
    })
    const gaps = [0]
    for (let i = 1; i < pages.length; i++)
      gaps.push(
        (gaps[i - 1] as number) +
          ((pages[i] as { top: number }).top -
            (pages[i - 1] as { top: number; h: number }).top -
            (pages[i - 1] as { h: number }).h),
      )
    const last = pages.at(-1),
      stack = { x: sb.left - ox, y: sb.top - oy, w: sb.width }
    for (const g of pages) g.centred = Math.abs(g.left - stack.x - Math.max(0, (stack.w - g.w) / 2)) < 1.5
    // (a page wider than the pane overflows its stack, and the scroll across stands on that page's box alone: shrunk by the
    // transform, it no longer reaches the scroll's right edge, and the browser takes the scroll back (Chromium, WebKit and
    // Firefox alike). The stack's own box holds it, widened to that edge: in the block axis its in-flow box holds the range
    // already. A page as wide as the paper's stays where it is: wider than that edge, it overflows the widened stack as before)
    const need = c.scrollLeft + c.clientWidth - stack.x
    const width =
      c.scrollLeft > 0 && need > sb.width ? Number.parseFloat(getComputedStyle(t.stack).width) + need - sb.width : null
    return {
      t,
      pages,
      gaps,
      stack,
      plan: null,
      kept: null,
      q: null,
      box: { left: cb.left + c.clientLeft, top: cb.top + c.clientTop, w: c.clientWidth, h: c.clientHeight },
      scroll: { x: c.scrollLeft, y: c.scrollTop, w: c.scrollWidth, h: c.scrollHeight },
      stepped: { x: c.scrollLeft, y: c.scrollTop },
      foot: last ? footOf(c, t.stack, sb.bottom - oy) - last.top - last.h : 0,
      width,
    }
  }
  function footOf(c: HTMLElement, stack: HTMLElement, stackEnd: number) {
    if (c.scrollHeight > c.clientHeight + 0.5) return c.scrollHeight
    const px = (v: string) => Number.parseFloat(v) || 0
    return stackEnd + px(getComputedStyle(stack).marginBottom) + px(getComputedStyle(c).paddingBottom)
  }
  function layoutAt(p: PinchPane, k: number): Layout {
    const first = p.pages[0]?.top ?? 0
    const boxes = p.pages.map((g, i) => {
      const w = g.w * k,
        h = g.h * k
      return {
        left: g.centred ? p.stack.x + Math.max(0, (p.stack.w - w) / 2) : g.left,
        top: first + k * (g.top - first - (p.gaps[i] as number)) + (p.gaps[i] as number),
        w,
        h,
      }
    })
    const last = boxes.at(-1)
    const height = last ? last.top + last.h + p.foot : p.scroll.h,
      width = Math.max(p.box.w, ...boxes.map((r) => r.left + r.w))
    return { boxes, height, width }
  }
  function keptAt(p: PinchPane, q: { x: number; y: number }): Kept | null {
    const lay = p.plan?.lay ?? layoutAt(p, 1),
      sx = p.plan?.sx ?? p.scroll.x,
      sy = p.plan?.sy ?? p.scroll.y
    const Y = sy + q.y,
      X = sx + q.x,
      boxes = lay.boxes
    if (!boxes.length) return null
    let n = boxes.findIndex((r) => r.top + r.h > Y)
    if (n < 0) n = boxes.length - 1
    const r = boxes[n] as Layout['boxes'][number]
    if (!r.w || !r.h) return null
    const v =
      Y < r.top
        ? { edge: 0, px: Y - r.top }
        : Y > r.top + r.h
          ? { edge: 1, px: Y - r.top - r.h }
          : { share: (Y - r.top) / r.h }
    return { n, v, across: (X - r.left) / r.w }
  }
  /** the layout the commit will make at factor k and where its scroll will stand: the point held at the gesture's place, the
   *  scroll held within the paper's ends (a page that ends narrower than the pane centred, as the layout centres it) */
  function planOf(p: PinchPane, k: number) {
    const lay = layoutAt(p, k),
      a = p.kept
    if (!a || !p.q) return { lay, sx: p.scroll.x, sy: p.scroll.y }
    const r = lay.boxes[a.n] as Layout['boxes'][number],
      Y = 'share' in a.v ? r.top + a.v.share * r.h : r.top + a.v.edge * r.h + a.v.px,
      X = r.left + a.across * r.w
    const sy = Math.min(Math.max(0, lay.height - p.box.h), Math.max(0, Y - p.q.y)),
      sx = Math.min(Math.max(0, lay.width - p.box.w), Math.max(0, X - p.q.x))
    return { lay, sx, sy }
  }
  /**
   * A step shown: the pane's stack scaled by k and moved, one transform, so that the held point's page stands where the commit
   * will put it (under the gesture, or where the paper's ends hold it; a page that ends narrower than the pane at its middle),
   * for the scroll the pane holds now. Every other page moves with it: the gaps between the pages are scaled with them until the
   * commit lays them unscaled (§6.8, the shift at the commit)
   */
  function showPreview(p: PinchPane, k: number) {
    const plan = p.plan,
      n = p.kept?.n ?? 0
    const g0 = p.pages[n],
      r0 = plan?.lay.boxes[n]
    if (!plan || !g0 || !r0) return
    const tx = r0.left - plan.sx + p.scroll.x - p.stack.x - k * (g0.left - p.stack.x),
      ty = r0.top - plan.sy + p.scroll.y - p.stack.y - k * (g0.top - p.stack.y)
    p.stepped = { x: p.scroll.x, y: p.scroll.y }
    p.t.stack.style.setProperty('transform', `translate(${tx}px, ${ty}px) scale(${k})`)
  }
  function clearPreview(p: PinchPane) {
    // (a double tap's motion taken off with its transform, in the same task: the layout committed under it is not animated)
    const st = p.t.stack.style
    for (const k of ['transition', 'transform', 'transform-origin', 'will-change', 'min-width']) st.removeProperty(k)
  }
  function commitPinch() {
    const p0 = preview
    if (!p0) return
    preview = null
    if (touch?.pv === p0) {
      clock.cancel(touch.frame)
      touch = null
    }
    try {
      commitAt(p0)
    } finally {
      right.holdNear(false)
    }
  }
  /** the commit, in one task: the transform taken off, the scale written once (PDF.js's hundredth of what the last step showed,
   *  what it leaves carried to the next pinch), each pane's scroll put so that the held point stands where the preview showed it */
  function commitAt(p0: Preview) {
    clock.clear(p0.timer)
    for (const p of p0.panes) clearPreview(p)
    if (disposed || !laid) {
      follower.zoomed()
      return
    }
    const cur = viewer.currentScale,
      way = Math.sign(p0.want - 1)
    if (cur !== pinchScale || way !== pinchWay) pinchRest = 1
    pinchWay = way
    const want = p0.want * pinchRest,
      next = p0.want === 1 ? cur : Math.min(25, Math.max(0.1, Math.round(cur * want * 100) / 100))
    if (p0.want !== 1) {
      pinchRest = (want * cur) / next
      pinchScale = cur
    }
    // (where the held point stands: under the gesture; a wheel's or a double tap's moved with a scroll another made since its last
    // step, which keeps the place it took the pane to)
    const anchors = p0.panes
      .filter((p) => p.kept && p.q && shown(p.t))
      .map((p) => ({
        t: p.t,
        n: (p.kept as Kept).n + 1,
        v: (p.kept as Kept).v,
        across: (p.kept as Kept).across,
        x: (p.q as { x: number }).x - (p0.touch ? 0 : p.scroll.x - p.stepped.x),
        y: (p.q as { y: number }).y - (p0.touch ? 0 : p.scroll.y - p.stepped.y),
      }))
    // (a double tap's fit, chosen as it lands)
    if (p0.fit !== undefined) zoomChosen = p0.fit
    if (next === cur) {
      // (fingers that carried the page and end at the scale they began at: each pane where they took it)
      if (p0.carried) for (const a of anchors) keepAnchor(a)
      tellScale(cur)
      follower.zoomed()
      return
    }
    stepDelay = 0
    try {
      viewer.updateScale({ scaleFactor: next / cur, drawingDelay: 0 })
    } finally {
      stepDelay = -1
    }
    pinchScale = viewer.currentScale
    for (const a of anchors) keepAnchor(a)
    tellScale(viewer.currentScale)
    follower.zoomed()
  }
  /**
   * A finger's double tap on pane s at (x, y) (§6.8): the block under it fitted, max(the page fit, min(1, (the pane - FIT_PADDING)
   * / the block)), the block its line's measure as TeX set it (fit.ts blockAt), the paper's where none holds the point, the
   * natural size where nothing of its text is known; from that fit, the page's. What is under the finger stays under it, the
   * block in the pane's middle where it fits it (its left edge FIT_PADDING / 2 in). Shown through the pinch's preview, its one
   * transform moving TAP_MS on the reader's curve (none under reduced motion), and committed once, as a pinch is. Nothing where
   * either tap was on a link or a control (it acted: a link's preview, its jump)
   */
  function tapZoom(s: PaneSide, x: number, y: number, on: readonly (EventTarget | null)[]) {
    if (disposed || !laid || !shown(s) || on.some((t) => !!(t as Element | null)?.closest?.(ACTS))) return
    settle()
    const size = pageSize(),
      c = s.container
    if (!size || !c.clientWidth) return
    const cur = viewer.currentScale,
      page = pageFitOf(c.clientWidth, size.w),
      n = panes.pointAt(s.name, x, y)?.page ?? 0,
      div = n ? pageDiv(s, n) : null,
      vp = n ? viewportOf(n) : null
    // (the point in its page's box as the preview reads the page, its box on the screen: the pointer's places hold whole pixels)
    const r = div?.getBoundingClientRect(),
      at = r && div ? { x: x - r.left - div.clientLeft, y: y - r.top - div.clientTop } : null
    // (the block under the finger, in its page's PDF units: its line's measure, else the paper's text; none on a turned page)
    let block: readonly [number, number] | null = null,
      py = 0
    if (at && vp && !vp.rotation) {
      const p = vp.convertToPdfPoint(at.x, at.y) as [number, number]
      py = p[1]
      const m = o.text?.measures(n) ?? null
      block = (m && blockAt(m, p[0], p[1])) ?? o.text?.block() ?? null
    }
    const fit = block ? fitOf(page, c.clientWidth, (block[1] - block[0]) * PDF_TO_CSS) : Math.max(page, 1)
    const to = tapScale(cur, fit, page)
    if (Math.round(to * 100) === Math.round(cur * 100)) return
    // (where the tapped point goes across: the block in the pane's middle where it fits the pane, else under the finger)
    let tx = x
    if (block && at && vp) {
      const k = to / cur,
        a = vp.convertToViewportPoint(block[0], py)[0] as number,
        b = vp.convertToViewportPoint(block[1], py)[0] as number
      const left = c.getBoundingClientRect().left + c.clientLeft
      if ((b - a) * k <= c.clientWidth - FIT_PADDING + 1) tx = left + (c.clientWidth - (b - a) * k) / 2 + (at.x - a) * k
    }
    pinchRest = 1
    if (!beginPinch(s)) return
    const pv = preview as Preview
    pv.fit = to === fit ? null : 'page-width'
    if (reduced.matches) {
      stepPinch(pv, s, to / cur, [tx, y], [x, y], false)
      commitPinch()
      return
    }
    // (the motion on the one element, set with the transform it runs to: one style change, which the transition takes)
    const motion = `${TAP_MS}ms ${CONSTANTS.ease}`
    for (const p of pv.panes) p.t.stack.style.setProperty('transition', `transform ${motion}`)
    stepPinch(pv, s, to / cur, [tx, y], [x, y], true)
    pv.timer = clock.later(commitPinch, TAP_MS)
  }
  const settle = () => {
    if (preview) commitPinch()
  }
  function boxIn(t: PaneSide, n: number) {
    const div = pageDiv(t, n)
    if (!div) return null
    const c = t.container,
      r = div.getBoundingClientRect(),
      p = c.getBoundingClientRect()
    return {
      top: r.top - p.top - c.clientTop + c.scrollTop,
      left: r.left - p.left - c.clientLeft + c.scrollLeft,
      width: r.width,
      height: r.height,
    }
  }
  function keepAnchor(a: { t: PaneSide; n: number; v: Kept['v']; across: number; x: number; y: number }) {
    const box = boxIn(a.t, a.n)
    if (!box?.height) return
    const Y = 'share' in a.v ? box.top + a.v.share * box.height : box.top + a.v.edge * box.height + a.v.px
    a.t.container.scrollLeft = box.left + a.across * box.width - a.x
    follower.put(a.t.container, Y - a.y)
  }

  // ---------------------------------------------------------------- displays
  /** the panes laid again at the next frame after a change of what is shown: `place` the place read and `both` whether both
   *  sides were shown (`bothShown`) as the change came, the first change's where several come within a frame */
  function relayout(place: ReturnType<typeof placesNow>, both: boolean) {
    settle()
    tell('relaid', {})
    if (due) return
    due = true
    duePlace = place
    relaying = true
    follower.bake()
    clock.frame(() => {
      const at = duePlace
      due = false
      duePlace = null
      if (!laid) {
        relaying = false
        return
      }
      counts.layouts++
      // (as many sides shown as before: the zoom the reader chose stands, at its place across, and a fit is reckoned anew, the
      // pane's width or the text's another by now (§6.8). Another count: the opening fit, §3)
      if (both !== bothShown()) zoomChosen = openingFit()
      else if (at) readSide().container.scrollLeft = at.read.x
      if (typeof zoomChosen === 'string') fitShown(zoomChosen)
      // (the fit chosen told where its scale is the one held: PDF.js tells no scale it already holds)
      tellScale(viewer.currentScale)
      clock.frame(() => {
        relaying = false
        putAll(at)
        tellRightPage(true)
        reborrow()
        tell('relaid', {})
      })
    })
  }
  const placeNow = () => (due ? null : placesNow())

  // ---------------------------------------------------------------- going places
  /** a destination followed on pane s: its zoom taken by the reader (a fit, the paper's own: fitShown; a scale the destination
   *  names, reckoned from its own page), then the pane moved to its point (`namedOn`), either pane alike. PDF.js's own would fit
   *  a fit's name to the page in view and leave the reader's zoom as it was (PDF-READER §3) */
  function jump(s: PaneSide, t: { pageNumber: number; destArray?: unknown[] | null }) {
    if (disposed || !boxes) return
    // (a page's top is known before its box is)
    if (t.destArray) boxes.ready(t.pageNumber, () => jumpTo(s, t.pageNumber, t.destArray))
    else jumpTo(s, t.pageNumber)
  }
  function jumpTo(s: PaneSide, n: number, destArray?: unknown[] | null) {
    settle()
    lead(s)
    const vp0 = viewportOf(n),
      c = s.container
    if (!vp0) return
    const kind = Array.isArray(destArray) ? (destArray[1] as { name?: string } | undefined)?.name : null
    const d = (destArray ?? []) as number[]
    const h = (vp0.height / vp0.scale) * PDF_TO_CSS
    let zoom: Zoom | null = null
    if (kind === 'XYZ') {
      if ((d[4] ?? 0) > 0) zoom = d[4] as number
    } else if (kind === 'Fit' || kind === 'FitB') zoom = 'page-fit'
    else if (kind === 'FitH' || kind === 'FitBH') zoom = 'page-width'
    else if (kind === 'FitV' || kind === 'FitBV') zoom = (c.clientHeight - FIT_PADDING_Y) / h
    else if (kind === 'FitR')
      zoom =
        Math.min(
          Math.abs((c.clientWidth - FIT_PADDING) / ((d[4] as number) - (d[2] as number))),
          Math.abs((c.clientHeight - FIT_PADDING_Y) / ((d[5] as number) - (d[3] as number))),
        ) / PDF_TO_CSS
    // (the left's FitH that names no top keeps the point PDF.js holds as its location, read as PDF.js reads it, before the
    // zoom: the zoom moves the location wherever its fit takes the scroll back, at the paper's end)
    const loc = viewer._location
    const held = s === L && (kind === 'FitH' || kind === 'FitBH') && d[2] === null && loc ? [loc.left, loc.top] : null
    if (
      zoom !== null &&
      (typeof zoom === 'string' || (zoom > 0 && Number.isFinite(zoom) && zoom !== viewer.currentScale))
    ) {
      zoomChosen = typeof zoom === 'string' || kind === 'XYZ' ? zoom : null
      if (typeof zoom === 'string') fitShown(zoom)
      else setScale(zoom)
      tellScale(viewer.currentScale)
      follower.zoomed()
    }
    const top = pageTop(s, n),
      at = namedOn(n, held ? [n, { name: 'XYZ' }, ...held] : (destArray ?? [])),
      div = pageDiv(s, n)
    if (top == null || !at || !div) return
    // (PDF.js's current page, shown from its top: the destination given, it would read it again, by the file's own turn)
    if (s === L) viewer.scrollPageIntoView({ pageNumber: n })
    if (destArray && zoom !== 'page-fit') c.scrollLeft = div.offsetLeft + div.clientLeft + at.left
    c.scrollTop = top + at.top
  }
  function alignClick(from: PaneSide, e: PointerEvent) {
    settle()
    if (!bothShown() || !available()) return
    const div = (e.target as Element | null)?.closest?.('.page') as HTMLElement | null,
      n = Number(div?.dataset.pageNumber)
    if (!n) return
    follower.bake()
    const to = other(from),
      c = from.container,
      y = e.clientY - c.getBoundingClientRect().top,
      Y = y + c.scrollTop
    const a = pageTop(from, n),
      b = pageTop(to, n),
      ha = pageHeight(from, n),
      hb = pageHeight(to, n)
    if (a == null || b == null || !ha) return
    readingLine = Math.min(0.95, Math.max(0.05, follower.level(from, y, b + (Y - a) * (hb / ha))))
  }
  function goToPage(which: Side, n: number) {
    if (disposed) return
    settle()
    if (!laid) {
      held.push(() => goToPage(which, n))
      return
    }
    const s = which === 'left' ? L : R
    lead(s)
    if (s === L) viewer.currentPageNumber = n
    else {
      const top = pageTop(R, n)
      if (top != null) R.container.scrollTop = top
    }
  }

  const panes: Panes = {
    right,
    leftViewer: viewer,
    follower,
    open,
    drop() {
      if (doc) letGo()
    },
    get doc() {
      return laid ? doc : null
    },
    get display() {
      return mode
    },
    get scale() {
      return viewer.currentScale
    },
    get zoom() {
      return zoomChosen
    },
    setDisplay(d) {
      if (disposed || !DISPLAYS.includes(d) || d === mode) return
      settle()
      const place = placeNow(),
        both = bothShown()
      mode = d
      showMode()
      relayout(place, both)
    },
    setNarrow(onNow, x = {}) {
      if (disposed) return
      const next = x.display && DISPLAYS.includes(x.display) ? x.display : mode
      if (narrow === onNow && next === mode) return
      settle()
      const place = placeNow(),
        both = bothShown()
      narrow = onNow
      root.toggleAttribute('data-axt-narrow', onNow)
      readShown()
      if (next !== mode) {
        mode = next
        showMode()
      }
      relayout(place, both)
    },
    setSync(onNow) {
      if (disposed) return
      syncOn = !!onNow
      reportSync()
    },
    setSwapped(onNow) {
      // (the panes trade places: a pinch shown about their old places committed first)
      if (root.hasAttribute('data-axt-swapped') !== !!onNow) settle()
      root.toggleAttribute('data-axt-swapped', onNow)
    },
    zoomTo,
    zoomBy,
    pinch,
    goToPage,
    focusPage(side, n) {
      if (disposed || side !== 'right' || n < 1 || n > right.pages) return false
      right.focus(n)
      return true
    },
    goToRect([page, ...box]) {
      panes.ready(page, () => {
        settle()
        const s = readSide(),
          top = pageTop(s, page),
          at = panes.boxOf(s.name, page, box)
        if (top == null || !at) return
        const y = top + at.top - HEADING_ROOM
        lead(s)
        s.container.scrollTop = y
        if (!active() && shown(other(s))) follower.put(other(s).container, y)
      })
    },
    lead(which) {
      if (!disposed) {
        settle()
        lead(which === 'left' ? L : R)
      }
    },
    async follow(dest, how = {}) {
      const at = await panes.resolve(dest)
      if (!at || disposed) return
      panes.ready(at.page, () => {
        jumpTo(R, at.page, at.dest)
        if (how.keyboard) right.focus(at.page)
      })
    },
    async resolve(dest) {
      const d = doc
      if (disposed || !d || !laid) return null
      try {
        const explicit = typeof dest === 'string' ? await d.getDestination(dest) : dest
        if (!Array.isArray(explicit) || !explicit.length) return null
        const ref = explicit[0]
        const n =
          ref && typeof ref === 'object'
            ? (await d.getPageIndex(ref as never)) + 1
            : Number.isInteger(ref)
              ? (ref as number) + 1
              : null
        if (disposed || doc !== d || !laid || n === null || n < 1 || n > right.pages) return null
        return { page: n, dest: explicit as unknown[] }
      } catch (e) {
        warn("a link's destination", e)
        return null
      }
    },
    ready(n, go) {
      if (boxes) boxes.ready(n, go)
      else if (!disposed) held.push(() => panes.ready(n, go))
    },
    goTo(t, x) {
      panes.ready(t.page, () => {
        const s = x.side === 'left' && shown(L) ? L : shown(R) ? R : L
        jumpTo(s, t.page, t.dest)
        // (the room above a point the destination names: the target's line not at the view's very edge. Taken from the point's own
        // place, which the jump put at the view's top where the paper lets it, the browser's clamp after: at the paper's end the
        // point already stands lower, and the view moves only for what room it lacks)
        const at = namedOn(t.page, t.dest)
        if (at?.down && x.room > 0) s.container.scrollTop = Math.max(0, (pageTop(s, t.page) ?? 0) + at.top - x.room)
      })
    },
    goToPlace(place) {
      panes.ready(place.page, () => {
        settle()
        const want = place.side === 'left' ? L : R
        const s = shown(want) ? want : readSide()
        const top = pageTop(s, place.page),
          h = pageHeight(s, place.page)
        if (top == null || !h) return
        lead(s)
        s.container.scrollTop = Math.max(0, top + place.at * h - s.container.clientHeight * readingLine)
      })
    },
    inView(place, box, views = 1 / 4) {
      if (disposed || !laid) return false
      const want = place.side === 'left' ? L : R
      const s = shown(want) ? want : readSide()
      const c = s.container,
        t = c.scrollTop,
        vh = c.clientHeight
      if (box) {
        const top = pageTop(s, box.page),
          r = panes.boxOf(s.name, box.page, box.box)
        if (top != null && r) {
          const y = top + r.top
          return y > t + 8 && y < t + vh - 60
        }
      }
      const top = pageTop(s, place.page),
        h = pageHeight(s, place.page)
      if (top == null || !h) return false
      return Math.abs(top + place.at * h - (t + vh * readingLine)) < vh * views
    },
    reading(side) {
      if (!laid) return null
      const want = side === 'left' ? L : side === 'right' ? R : null
      const s = want && shown(want) ? want : readSide()
      const p = readingPlace(s)
      return p.page ? { page: p.page, at: p.at, side: s.name } : null
    },
    putAt(place) {
      if (!laid) return
      const put = () => {
        for (const s of sides) if (shown(s)) putAtPlace(s, { doc: 0, ...place })
      }
      put()
      // (again by its page's own box, once that is known)
      boxes?.ready(place.page, put)
    },
    pageOf: (side) => (side === 'left' ? viewer.currentPageNumber : rightPage),
    scrolledAt: () => scrolledAt,
    boxOf(_, page, r, o) {
      const v = viewportOf(page)
      if (!v) return null
      const vp = o?.upright && v.rotation ? v.clone({ rotation: 0 }) : v
      const [ax, ay] = vp.convertToViewportPoint(r[0], r[3]) as [number, number],
        [bx, by] = vp.convertToViewportPoint(r[2], r[1]) as [number, number]
      return { left: Math.min(ax, bx), top: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) }
    },
    frameOf(_, page) {
      const vp = viewportOf(page)
      if (!vp) return null
      const turn = vp.rotation
      const raw = (vp as unknown as { rawDims: { pageWidth: number; pageHeight: number } }).rawDims
      return {
        turn,
        w: raw.pageWidth,
        h: raw.pageHeight,
        width: turn % 180 ? vp.height : vp.width,
        height: turn % 180 ? vp.width : vp.height,
      }
    },
    pageElement: (side, n) => pageDiv(side === 'left' ? L : R, n),
    pointAt(side, x, y) {
      const s = side === 'left' ? L : R
      // (a pinch shown and not committed, a gesture's few frames: the page as it shows, the preview's transform in its box)
      if (preview) {
        const el = document.elementFromPoint(x, y)?.closest?.('.page') as HTMLElement | null
        const n = Number(el?.dataset.pageNumber)
        if (!el || !n || pageDiv(s, n) !== el) return null
        const r = el.getBoundingClientRect(),
          k = r.width / Math.max(1, el.offsetWidth)
        return { page: n, x: (x - r.left - el.clientLeft * k) / k, y: (y - r.top - el.clientTop * k) / k }
      }
      const p = placesOf(s),
        X = x - p.left + s.scrollX,
        Y = y - p.top + follower.shownAt(s, (q) => q.scrollY)
      for (let i = 0; i < p.pages.length; i++) {
        const g = p.pages[i]
        if (g && Y >= g.top && Y <= g.top + g.h && X >= g.left && X <= g.left + g.w)
          return { page: i + 1, x: X - g.left, y: Y - g.top }
      }
      return null
    },
    containerOf: (side) => (side === 'left' ? L : R).container,
    originalOf,
    settle(fn) {
      settled = fn ?? (() => false)
      right.refresh()
    },
    noLayer(onNow) {
      if (layerless === onNow) return
      layerless = onNow
      right.refresh()
      if (onNow) goAhead()
    },
    letAheadGo: () => goAhead(),
    leftDrawing(n) {
      const st = leftView(n)?.renderingState
      return st === RUNNING || st === PAUSED
    },
    get aheadHeld() {
      return right.held
    },
    on: onOf<PaneEvents>(listeners),
    probe() {
      const d = follower.driver()
      return {
        original: doc ? (laid ? 'open' : 'laying') : 'none',
        pages: laid ? viewer.pagesCount : 0,
        display: mode,
        narrow,
        sync: syncOn,
        available: available(),
        driver: d === L ? 'left' : d === R ? 'right' : null,
        compositing: follower.compositing(),
        levelError: available() && bothShown() ? follower.levelError(d ?? L) : null,
        scale: viewer.currentScale,
        zoom: zoomChosen,
        pinching: preview ? preview.k : null,
        readingLine,
        layouts: counts.layouts,
        opens: counts.opens,
        ...Object.fromEntries(Object.entries(right.probe()).map(([k, v]) => [`right.${k}`, v])),
      }
    },
    dispose() {
      if (disposed) return
      if (preview) {
        clock.clear(preview.timer)
        for (const p of preview.panes) clearPreview(p)
        preview = null
      }
      if (touch) clock.cancel(touch.frame)
      touch = null
      disposed = true
      opening?.done(false)
      follower.stop()
      boxes?.close()
      boxes = null
      if (doc) {
        doc = null
        laid = false
        viewer.setDocument(null as never)
        linkService.setDocument(null as never)
      }
      unround()
      clock.clear(aheadTimer)
      right.dispose()
      ac.abort()
      for (const x of observers) x.disconnect()
      observers.clear()
      listeners.clear()
      root.removeAttribute('data-axt-pdf-mode')
      root.removeAttribute('data-axt-narrow')
      root.removeAttribute('data-axt-swapped')
      if (givenLeft) leftStack.replaceChildren()
      else leftStack.remove()
    },
  }
  showMode()
  reportSync()
  return panes
}
