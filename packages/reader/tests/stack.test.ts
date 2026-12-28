// The page stack's drawings against PDF.js's page views as pdfjs-dist 6.3.289 has them: a page view reset by a new scale while
// it draws gives its drawing up, and its draw() RESOLVES (pdf_viewer.mjs PDFPageView#draw returns `_drawCanvas`'s promise, which
// returns on a RenderingCancelledException; the cancel removes its canvases), and a zoom's step (`update` with a drawing delay)
// marks a view that is drawing finished, undrawn. The stack, its one scheduler, its observers and its clock driven by hand.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMarks } from '../src/compose/marks.ts'
import type { Kit } from '../src/pdfjs/kit.ts'
import type { Clock } from '../src/stack/clock.ts'
import { createScheduler } from '../src/stack/scheduler.ts'
import { createStack, type PageContent, type Stack, type ViewContent } from '../src/stack/stack.ts'
import { READER_CSS } from '../src/styles.ts'
import { drawing } from './drawing.ts'

const INITIAL = 0,
  RUNNING = 1,
  FINISHED = 3

interface Viewport {
  scale: number
  width: number
  height: number
  rotation: number
  rawDims: { pageWidth: number; pageHeight: number }
  /** the page's box and its points in the viewport's pixels: what a cover drawn for real reads (the glance's) */
  viewBox: number[]
  convertToViewportPoint(x: number, y: number): number[]
  clone(o: { scale: number }): Viewport
}
const viewportAt = (scale: number): Viewport => ({
  scale,
  width: 612 * scale,
  height: 792 * scale,
  rotation: 0,
  rawDims: { pageWidth: 612, pageHeight: 792 },
  viewBox: [0, 0, 612, 792],
  convertToViewportPoint: (x, y) => [x * scale, (792 - y) * scale],
  clone: (o) => viewportAt(o.scale),
})

/** a page view as PDF.js 6.3.289's PDFPageView behaves to the stack: draw, update, reset; `painted` the scale its canvas was
 *  drawn whole at (null: no canvas, as after a drawing given up) */
class PageView {
  static all: PageView[] = []
  div = document.createElement('div')
  renderingState = INITIAL
  scale: number
  viewport: Viewport
  pdfPage: unknown = null
  canvas: HTMLCanvasElement | null = null
  wrapper = document.createElement('div')
  /** the viewport its canvas was drawn at, which a step scales it by (`#originalViewport`): let go with the canvas */
  drawn: Viewport | null = null
  painted: number | null = null
  detailView = null
  /** the drawing under way: finished by the test, or given up */
  task: { done(drawn: boolean): void } | null = null
  constructor(o: { container: HTMLElement; scale: number; defaultViewport: Viewport }) {
    this.div.className = 'page'
    this.div.append(this.wrapper)
    o.container.append(this.div)
    this.scale = o.scale
    this.viewport = o.defaultViewport
    PageView.all.push(this)
  }
  setPdfPage(p: unknown) {
    this.pdfPage = p
  }
  draw(): Promise<void> {
    this.renderingState = RUNNING
    // (_createCanvas: the new canvas is the view's from now; the one before stays shown until the new one is whole)
    const before = this.canvas
    const canvas = document.createElement('canvas')
    this.canvas = canvas
    this.drawn = this.viewport
    const at = this.scale
    this.div.setAttribute('data-loaded', 'true')
    return new Promise<void>((resolve) => {
      this.task = {
        done: (drawn) => {
          this.task = null
          if (drawn) {
            this.renderingState = FINISHED
            before?.remove()
            this.wrapper.prepend(canvas)
            this.painted = at
          } else {
            // (the cancel's onCancel: the canvas before and the new one removed, `_resetCanvas`; `_drawCanvas` returns)
            before?.remove()
            this.canvas = null
            this.drawn = null
          }
          resolve()
        },
      }
    })
  }
  /** PDFPageView#update: a step of a zoom (a drawing delay under 1000 ms) on a view with a canvas scales it by CSS, a view that is
   *  drawing given up and marked finished; any other update a reset, its canvas kept */
  update({ scale, drawingDelay = -1 }: { scale: number; drawingDelay?: number }) {
    this.scale = scale
    this.viewport = viewportAt(scale)
    if (this.canvas && drawingDelay >= 0 && drawingDelay < 1000) {
      if (this.renderingState !== FINISHED) {
        this.task?.done(false)
        this.renderingState = FINISHED
      }
      if (this.canvas && !this.drawn) throw new TypeError('no viewport to scale its canvas by (cssTransform)')
      return
    }
    this.reset()
  }
  reset() {
    this.task?.done(false)
    this.renderingState = INITIAL
    this.div.removeAttribute('data-loaded')
  }
  updateVisibleArea() {}
}
class EventBus {
  on() {}
}
const kit = {
  lib: { setLayerDimensions: () => {}, AnnotationMode: { ENABLE: 1, DISABLE: 0 } },
  viewer: { PDFPageView: PageView, EventBus },
} as unknown as Kit

/** the browser's IntersectionObservers, told by hand */
class Observer {
  static all: Observer[] = []
  targets = new Set<Element>()
  cb: (e: { target: Element; isIntersecting: boolean }[]) => void
  constructor(cb: (e: { target: Element; isIntersecting: boolean }[]) => void) {
    this.cb = cb
    Observer.all.push(this)
  }
  observe(el: Element) {
    this.targets.add(el)
  }
  unobserve(el: Element) {
    this.targets.delete(el)
  }
  disconnect() {
    this.targets.clear()
  }
  /** nothing queued: a test tells each observer by hand */
  takeRecords() {
    return []
  }
}

/** a clock run by hand: its timers by `tick`; its frames (the visible area's) never come */
function handClock() {
  let now = 0,
    id = 0
  const timers = new Map<number, { at: number; f: () => void }>()
  const clock: Clock & { tick(ms: number): void } = {
    now: () => now,
    later(f, ms) {
      timers.set(++id, { at: now + ms, f })
      return id
    },
    clear: (i) => void timers.delete(i),
    frame: () => ++id,
    cancel: () => {},
    tick(ms) {
      now += ms
      for (const [i, t] of [...timers].sort((a, b) => a[1].at - b[1].at))
        if (t.at <= now) {
          timers.delete(i)
          t.f()
        }
    },
  }
  return clock
}

const page = { getViewport: ({ scale }: { scale: number }) => viewportAt(scale), cleanup: () => false }
const doc = { numPages: 2, getPage: async () => page }
/** the microtasks and the tasks a drawing's turn takes run out */
const settle = () => new Promise<void>((r) => setTimeout(r, 0))
const view = (key: string): PageContent => ({
  key,
  doc: doc as never,
  config: null,
  own: key === 'original',
  over: null,
})
/** a laid page's content: its page view with an overlay made once it has drawn */
const laid = (key: string): PageContent => ({
  key,
  doc: doc as never,
  config: null,
  own: false,
  over: () => Object.assign(document.createElement('div'), { className: 'axt-over' }),
})

describe('the stack: a page view reset by a new scale while it draws (staging, 2026-11-14)', () => {
  let stack: Stack, clock: ReturnType<typeof handClock>
  /** what each page shows: the original's page views, then its laid pages */
  let content: (n: number) => PageContent
  /** each content put in place, and its page view's own drawing then */
  let shown: { n: number; key: string; painted: number | null; state: number }[]
  const viewIn = (n: number) => {
    const div = stack.page(n)?.querySelector(':scope > .axt-slot-view > .page')
    return PageView.all.find((v) => v.div === div) ?? null
  }
  /** the drawings under way finished, each in its turn, until none is asked */
  const drawAll = async () => {
    for (let i = 0; i < 20; i++) {
      await settle()
      const busy = PageView.all.filter((v) => v.task)
      if (!busy.length) return
      for (const v of busy) v.task?.done(true)
    }
  }
  beforeEach(async () => {
    PageView.all = []
    Observer.all = []
    vi.stubGlobal('IntersectionObserver', Observer)
    const scroller = document.createElement('div')
    document.body.append(scroller)
    clock = handClock()
    stack = createStack({
      scroller,
      kit,
      scheduler: createScheduler(),
      clock,
      name: (n) => `page ${n}`,
      links: null,
      keepPixels: 0,
    })
    content = () => view('original')
    stack.contentOf = (n) => content(n)
    shown = []
    stack.on('shown', ({ n, key }) => {
      const v = viewIn(n)
      shown.push({ n, key, painted: v?.painted ?? null, state: v?.renderingState ?? -1 })
    })
    await stack.layout(doc as never, 1)
    // (page 1 in view, page 2 near: the observers' first word)
    const [near, inView] = Observer.all as [Observer, Observer]
    const slots = [stack.page(1), stack.page(2)] as HTMLElement[]
    near.cb(slots.map((target) => ({ target, isIntersecting: true })))
    inView.cb([
      { target: slots[0] as HTMLElement, isIntersecting: true },
      { target: slots[1] as HTMLElement, isIntersecting: false },
    ])
    await drawAll()
    expect(stack.showing(1)).toBe('original')
    expect(viewIn(1)?.painted).toBe(1)
  })
  afterEach(() => {
    stack.dispose()
    vi.unstubAllGlobals()
  })

  it('a new content asked, the scale changed while it draws (the original alone, then side by side): drawn at the new scale before it is put in place', async () => {
    content = (n) => laid(`laid:${n}`)
    stack.refresh()
    await settle()
    const drawing = PageView.all.filter((v) => v.renderingState === RUNNING)
    expect(drawing.length).toBeGreaterThan(0)
    // (the relayout's frame: a fit for the panes as they are now, drawn again at once)
    stack.setScale(0.75)
    await drawAll()
    expect(shown.filter((s) => s.key === 'laid:1')).toEqual([{ n: 1, key: 'laid:1', painted: 0.75, state: FINISHED }])
    expect(stack.showing(1)).toBe('laid:1')
    expect(stack.showing(2)).toBe('laid:2')
    expect(viewIn(1)?.painted).toBe(0.75)
    expect(viewIn(2)?.painted).toBe(0.75)
  })

  it('the page shown drawn again at a new scale, another scale while that drawing runs: drawn at the last', async () => {
    stack.setScale(1.5)
    await settle()
    expect(viewIn(1)?.renderingState).toBe(RUNNING)
    stack.setScale(0.75)
    await drawAll()
    expect(stack.showing(1)).toBe('original')
    expect(viewIn(1)?.renderingState).toBe(FINISHED)
    expect(viewIn(1)?.painted).toBe(0.75)
    expect(viewIn(2)?.painted).toBe(0.75)
  })

  it("a zoom's step while a new content draws (PDF.js marks the view finished, undrawn): drawn at the zoom's scale once the steps end, never put in place undrawn", async () => {
    content = (n) => laid(`laid:${n}`)
    stack.refresh()
    await settle()
    stack.setScale(1.1, 400)
    await settle()
    clock.tick(400)
    await drawAll()
    expect(shown.filter((s) => s.key === 'laid:1')).toEqual([{ n: 1, key: 'laid:1', painted: 1.1, state: FINISHED }])
    expect(viewIn(1)?.painted).toBe(1.1)
  })

  it.each([
    ['at another scale', [1.2]],
    ['at the scale the page was drawn at', [1]],
    ['at the scale the drawing cut short was of', [1.2, 1.1]],
  ])(
    'a zoom whose redraw the next step cuts short (PDF.js takes both canvases and marks the view finished), ending %s: the page keeps the canvas it had until it is drawn again there',
    async (_, steps) => {
      content = (n) => laid(`laid:${n}`)
      stack.refresh()
      await drawAll()
      const was = [1, 2].map((n) => viewIn(n)?.canvas)
      const canvases = () => [1, 2].map((n) => viewIn(n)?.wrapper.firstElementChild)
      expect(canvases()).toEqual(was)
      stack.setScale(1.1, 400)
      clock.tick(400)
      await settle()
      expect(viewIn(1)?.renderingState).toBe(RUNNING)
      for (const scale of steps) stack.setScale(scale, 400)
      await settle()
      expect(viewIn(1)?.renderingState).not.toBe(RUNNING)
      expect(canvases()).toEqual(was)
      clock.tick(400)
      await settle()
      expect(canvases()).toEqual(was)
      await drawAll()
      for (const n of [1, 2]) expect([viewIn(n)?.renderingState, viewIn(n)?.painted]).toEqual([FINISHED, steps.at(-1)])
      expect(canvases()).toEqual([1, 2].map((n) => viewIn(n)?.canvas))
      expect(canvases()[0]).not.toBe(was[0])
    },
  )

  it("the scale changed while a new content's overlay is made, its page view drawn: drawn again at the new scale before it is put in place", async () => {
    const overlay: { made?: () => void } = {}
    content = (n) =>
      n === 1
        ? {
            ...laid('laid:1'),
            over: () =>
              new Promise<HTMLElement>((done) => {
                overlay.made = () => done(Object.assign(document.createElement('div'), { className: 'axt-over' }))
              }),
          }
        : laid(`laid:${n}`)
    stack.refresh()
    await settle()
    // (page 1's new page view drawn at 1, its overlay being made)
    for (const v of PageView.all.filter((x) => x.renderingState === RUNNING)) v.task?.done(true)
    await settle()
    expect(overlay.made).toBeTypeOf('function')
    stack.setScale(0.75)
    overlay.made?.()
    await drawAll()
    expect(shown.filter((s) => s.key === 'laid:1')).toEqual([{ n: 1, key: 'laid:1', painted: 0.75, state: FINISHED }])
    expect(viewIn(1)?.painted).toBe(0.75)
  })
})

describe("a kept page's pixels: its page view's, its detail canvas's past PDF.js's cap (#688's review, Devin 4709451334)", () => {
  let stack: Stack
  afterEach(() => {
    stack.dispose()
    vi.unstubAllGlobals()
  })
  it('counts the detail canvas PDF.js keeps with the page view in the keep budget', async () => {
    PageView.all = []
    Observer.all = []
    vi.stubGlobal('IntersectionObserver', Observer)
    const scroller = document.createElement('div')
    document.body.append(scroller)
    stack = createStack({
      scroller,
      kit,
      scheduler: createScheduler(),
      clock: handClock(),
      name: (n) => `page ${n}`,
      links: null,
      keepPixels: 1e9,
    })
    stack.contentOf = (n) => (n === 1 ? laid('t') : view('original'))
    await stack.layout(doc as never, 1)
    const [near, inView] = Observer.all as [Observer, Observer]
    const slots = [stack.page(1), stack.page(2)] as HTMLElement[]
    near.cb(slots.map((target) => ({ target, isIntersecting: true })))
    inView.cb(slots.map((target, i) => ({ target, isIntersecting: i === 0 })))
    for (let i = 0; i < 20; i++) {
      await settle()
      const busy = PageView.all.filter((v) => v.task)
      if (!busy.length && stack.showing(1) === 't') break
      for (const v of busy) v.task?.done(true)
    }
    expect(stack.showing(1)).toBe('t')
    // (page 1's page view: a canvas of 100 x 100 and, past the cap, a detail canvas of 30 x 20)
    const pv = PageView.all.find((v) => v.div === stack.page(1)?.querySelector(':scope > .axt-slot-view > .page'))!
    pv.canvas = Object.assign(document.createElement('canvas'), { width: 100, height: 100 })
    ;(pv as unknown as { detailView: unknown }).detailView = {
      renderingState: FINISHED,
      canvas: { width: 30, height: 20 },
    }
    // (page 1 far: kept)
    inView.cb([{ target: slots[0] as HTMLElement, isIntersecting: false }])
    near.cb([{ target: slots[0] as HTMLElement, isIntersecting: false }])
    await settle()
    expect(stack.probe().kept).toBe(1)
    expect(stack.probe().keptPixels).toBe(100 * 100 + 30 * 20)
  })
})

describe("a crop-only detail cut dropped while its page was out of view is asked again when it comes back (#688's review, Codex 4710771362)", () => {
  let stack: Stack
  afterEach(() => {
    stack.dispose()
    vi.unstubAllGlobals()
  })
  it('re-cuts the crops of a page back in view whose retry the scheduler dropped', async () => {
    PageView.all = []
    Observer.all = []
    vi.stubGlobal('IntersectionObserver', Observer)
    const scroller = document.createElement('div')
    document.body.append(scroller)
    // (a pane and pages of a size: the visible area is asked of a page some of which is seen alone)
    scroller.getBoundingClientRect = () => new DOMRect(0, 0, 400, 800)
    // (a clock whose frames run when the test says: the visible area's turn)
    const clock = handClock()
    const frames = new Map<number, () => void>()
    let fid = 0
    clock.frame = (f) => {
      frames.set(++fid, f)
      return fid
    }
    clock.cancel = (i) => void frames.delete(i)
    const runFrames = () => {
      const fs = [...frames.values()]
      frames.clear()
      for (const f of fs) f()
    }
    stack = createStack({
      scroller,
      kit,
      scheduler: createScheduler(),
      clock,
      name: (n) => `page ${n}`,
      links: null,
      keepPixels: 1e9,
    })
    let cuts = 0
    stack.contentOf = (n) =>
      n === 1
        ? {
            ...laid('t'),
            detail: async (_over, _at, area) => {
              if (area) cuts++
              return area !== null
            },
          }
        : view('original')
    await stack.layout(doc as never, 1)
    const [near, inView] = Observer.all as [Observer, Observer]
    const slots = [stack.page(1), stack.page(2)] as HTMLElement[]
    for (const slot of slots) slot.getBoundingClientRect = () => new DOMRect(0, 0, 200, 300)
    near.cb(slots.map((target) => ({ target, isIntersecting: true })))
    inView.cb(slots.map((target, i) => ({ target, isIntersecting: i === 0 })))
    // (page 1 drawn and put in place; page 2's drawing then running, left unfinished: the page views in the order made)
    for (let i = 0; i < 20 && stack.showing(1) !== 't'; i++) {
      await settle()
      PageView.all[0]?.task?.done(true)
    }
    await settle()
    expect(stack.showing(1)).toBe('t')
    const v2 = PageView.all[1]!
    expect(v2.task).not.toBeNull()
    const pv1 = PageView.all[0]!
    // (page 1 past PDF.js's cap: its detail canvas drawn, no crops cut for it)
    const canvas = { width: 300, height: 200, style: { left: '10%', top: '10%', width: '50%', height: '50%' } }
    ;(pv1 as unknown as { detailView: unknown }).detailView = { renderingState: FINISHED, canvas, draw: async () => {} }
    // (the visible area's turn: the crop-only cut asked, queued behind page 2's drawing)
    scroller.dispatchEvent(new Event('scroll'))
    runFrames()
    await settle()
    expect(cuts).toBe(0)
    // (page 1 leaves the view; page 2's drawing ends: the scheduler drops the cut, no longer wanted)
    inView.cb([{ target: slots[0] as HTMLElement, isIntersecting: false }])
    v2.task?.done(true)
    await settle()
    await settle()
    expect(cuts).toBe(0)
    // (page 1 back in view: its crops cut)
    inView.cb([{ target: slots[0] as HTMLElement, isIntersecting: true }])
    scroller.dispatchEvent(new Event('scroll'))
    runFrames()
    for (let i = 0; i < 5; i++) await settle()
    expect(cuts).toBe(1)
  })
})

describe("a drawing in the scheduler's turn for a slot's content (a link preview's region drawn at a scale of its own: stack.turn)", () => {
  let stack: Stack
  afterEach(() => {
    stack.dispose()
    vi.unstubAllGlobals()
  })
  it("runs one at a time with the panes' drawings, in the turn of what is on the screen; none where the slot is to show another content at its turn, or the signal gave it up", async () => {
    PageView.all = []
    Observer.all = []
    vi.stubGlobal('IntersectionObserver', Observer)
    const scroller = document.createElement('div')
    document.body.append(scroller)
    stack = createStack({
      scroller,
      kit,
      scheduler: createScheduler(),
      clock: handClock(),
      name: (n) => `page ${n}`,
      links: null,
      keepPixels: 0,
    })
    let content = (n: number) => (n === 1 ? laid('t') : view('original'))
    stack.contentOf = (n) => content(n)
    await stack.layout(doc as never, 1)
    const [near, inView] = Observer.all as [Observer, Observer]
    const slots = [stack.page(1), stack.page(2)] as HTMLElement[]
    near.cb(slots.map((target) => ({ target, isIntersecting: true })))
    inView.cb(slots.map((target, i) => ({ target, isIntersecting: i === 0 })))
    await settle()
    // (page 1's page view drawing, the scheduler's job running: the turn waits for it)
    const drawing = PageView.all.find((v) => v.task)!
    expect(drawing).toBeDefined()
    const ran: string[] = []
    const a = stack.turn(1, 't', new AbortController().signal, async () => {
      ran.push('a')
      return 'drawn'
    })
    await settle()
    expect(ran).toEqual([])
    for (let i = 0; i < 10; i++) {
      await settle()
      for (const v of PageView.all.filter((x) => x.task)) v.task?.done(true)
    }
    expect(await a).toBe('drawn')
    expect(ran).toEqual(['a'])
    // (another content's key: none, never run)
    expect(await stack.turn(1, 'another', new AbortController().signal, async () => ran.push('b'))).toBeNull()
    // (given up before its turn: none, never run)
    stack.setScale(2)
    await settle()
    const ac = new AbortController()
    const c = stack.turn(1, 't', ac.signal, async () => ran.push('c'))
    ac.abort()
    expect(await c).toBeNull()
    // (the slot to show another content by its turn: none, never run)
    const d = stack.turn(1, 't', new AbortController().signal, async () => ran.push('d'))
    content = () => view('original')
    for (let i = 0; i < 10; i++) {
      await settle()
      for (const v of PageView.all.filter((x) => x.task)) v.task?.done(true)
    }
    expect(await d).toBeNull()
    expect(ran).toEqual(['a'])
  })
})

describe("a slot's coming into the view and going from it (the stack's `view`)", () => {
  let stack: Stack
  afterEach(() => {
    stack.dispose()
    vi.unstubAllGlobals()
  })
  const made = () => {
    PageView.all = []
    Observer.all = []
    vi.stubGlobal('IntersectionObserver', Observer)
    const scroller = document.createElement('div')
    document.body.append(scroller)
    stack = createStack({
      scroller,
      kit,
      scheduler: createScheduler(),
      clock: handClock(),
      name: (n) => `page ${n}`,
      links: null,
      keepPixels: 0,
    })
    stack.contentOf = () => view('original')
    /** each change told, with what the listener finds of both slots as it is told */
    const told: string[] = []
    stack.on('view', ({ n, on }) => told.push(`${n} ${on} [${stack.inView(1)} ${stack.inView(2)}]`))
    return { scroller, told }
  }
  it('is told at each change of `inView`, once every slot of the same word of the observer has its own, and not where nothing changed: a page drawn while it was near and scrolled into the view is told, though nothing of it is drawn then; the slots a layout lets go are told gone', async () => {
    const { told } = made()
    let drawn = 0
    stack.on('drawn', () => drawn++)
    await stack.layout(doc as never, 1)
    const [near, inView] = Observer.all as [Observer, Observer]
    const slots = [stack.page(1), stack.page(2)] as HTMLElement[]
    near.cb(slots.map((target) => ({ target, isIntersecting: true })))
    inView.cb(slots.map((target, i) => ({ target, isIntersecting: i === 0 })))
    expect(told).toEqual(['1 true [true false]'])
    for (let i = 0; i < 20; i++) {
      await settle()
      const busy = PageView.all.filter((v) => v.task)
      if (!busy.length) break
      for (const v of busy) v.task?.done(true)
    }
    expect([stack.showing(1), stack.showing(2), drawn]).toEqual(['original', 'original', 2])
    // (the reader scrolls on: the first page out and the second in, one word of the observer)
    inView.cb(slots.map((target, i) => ({ target, isIntersecting: i === 1 })))
    expect(told.slice(1)).toEqual(['1 false [false true]', '2 true [false true]'])
    await settle()
    expect(drawn).toBe(2)
    // (the same word again: nothing told)
    inView.cb([{ target: slots[1] as HTMLElement, isIntersecting: true }])
    expect(told).toHaveLength(3)
    await stack.layout(doc as never, 1)
    expect(told.slice(3)).toEqual(['2 false [false false]'])
  })
  it('is told of the slots a layout finds in the first view, which the observer’s first word then tells nothing more of', async () => {
    const { scroller, told } = made()
    Object.defineProperty(scroller, 'clientHeight', { value: 800 })
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(500)
    try {
      await stack.layout(doc as never, 1)
    } finally {
      height.mockRestore()
    }
    expect(told).toEqual(['1 true [true true]', '2 true [true true]'])
    const [, inView] = Observer.all as [Observer, Observer]
    inView.cb([stack.page(1), stack.page(2)].map((target) => ({ target: target as HTMLElement, isIntersecting: true })))
    expect(told).toHaveLength(2)
  })
  it('names the page the reader is at (`main`): the slot with the most of the view’s height in it where it stands now, whatever the observer has told yet (a pane back on screen at another place); 0 where none is; and whether a slot stands in it at all (`stands`)', async () => {
    const { scroller } = made()
    await stack.layout(doc as never, 1)
    const [, inView] = Observer.all as [Observer, Observer]
    const slots = [stack.page(1), stack.page(2)] as HTMLElement[]
    const at = (el: HTMLElement, top: number, bottom: number) => {
      el.getBoundingClientRect = () =>
        ({ top, bottom, left: 0, right: 600, width: 600, height: bottom - top }) as DOMRect
    }
    at(scroller, 0, 800)
    for (const s of slots) at(s, 0, 0)
    expect(stack.main()).toBe(0)
    // (the foot of page 1 at the top of the view, most of the view page 2's)
    at(slots[0] as HTMLElement, -700, 100)
    at(slots[1] as HTMLElement, 110, 910)
    inView.cb(slots.map((target) => ({ target, isIntersecting: true })))
    expect(stack.main()).toBe(2)
    // (scrolled back: most of it page 1's)
    at(slots[0] as HTMLElement, -300, 500)
    at(slots[1] as HTMLElement, 510, 1310)
    expect(stack.main()).toBe(1)
    // (page 1 told in view still, and page 2 not yet: a pane come back where its reader went meanwhile)
    inView.cb([{ target: slots[1] as HTMLElement, isIntersecting: false }])
    at(slots[0] as HTMLElement, -900, -100)
    at(slots[1] as HTMLElement, -90, 710)
    expect(stack.main()).toBe(2)
    // (`stands`, by the same boxes: the page told in view is not, the one not told is; one edge to edge with the view is)
    expect([1, 2, 3].map((n) => stack.stands(n))).toEqual([false, true, false])
    at(slots[0] as HTMLElement, -800, 0)
    expect(stack.stands(1)).toBe(true)
    at(slots[1] as HTMLElement, -1700, -900)
    expect(stack.main()).toBe(0)
  })
})

describe("a slot's cover (Stack.coverOf): what its owner lays over the original's page before a layer's page takes its place", () => {
  let stack: Stack
  /** what each page shows; the left's canvases (a page it has drawn); the frames asked of the clock */
  let content: (n: number) => PageContent
  let left: Map<number, HTMLCanvasElement>
  let frames: (() => void)[]
  let clock: ReturnType<typeof handClock>
  /** the owner: the pages it has a cover for, each asking of it, each cover it made */
  let has: Set<number>
  let asked: [n: number, drawn: boolean][]
  let made: HTMLElement[]
  /** the fades begun (`kf`, `how`: the keyframes and the timing as given), each ended or given up when the test or the stack says */
  type Fade = {
    el: Element
    kf: unknown
    how: unknown
    live: boolean
    startTime?: number
    onfinish: (() => void) | null
    end(): void
    cancel(): void
  }
  let fades: Fade[]
  /** the left's page boxes, their loading marks mirrored; null: none */
  let leftBox: HTMLElement | null
  const leftOf = (): PageContent => ({ kind: 'left', key: 'left', fallback: view('original') as never })
  const coverOf = (n: number) => stack.page(n)?.querySelector<HTMLElement>(':scope > [data-cover]') ?? null
  const drawAll = async () => {
    for (let i = 0; i < 20; i++) {
      await settle()
      const busy = PageView.all.filter((v) => v.task)
      if (!busy.length) return
      for (const v of busy) v.task?.done(true)
    }
  }
  const frame = () => {
    for (const f of frames.splice(0)) f()
  }
  /** the near window told: the pages in it */
  const near = (...ns: number[]) =>
    (Observer.all[0] as Observer).cb(
      [1, 2].map((n) => ({ target: stack.page(n) as HTMLElement, isIntersecting: ns.includes(n) })),
    )
  /** the left's page n drawn: its canvas there, told */
  const leftDraws = (n: number) => {
    left.set(n, Object.assign(document.createElement('canvas'), { width: 10, height: 10 }))
    stack.leftDrawn(n, true)
    frame()
  }
  beforeEach(async () => {
    PageView.all = []
    Observer.all = []
    vi.stubGlobal('IntersectionObserver', Observer)
    fades = []
    Element.prototype.animate = function (this: Element, kf: unknown, how: unknown) {
      const fade: Fade = {
        el: this,
        kf,
        how,
        live: true,
        onfinish: null,
        // (an animation given up never finishes)
        end() {
          if (!fade.live) return
          fade.live = false
          fade.onfinish?.()
        },
        cancel() {
          fade.live = false
        },
      }
      fades.push(fade)
      return fade
    } as never
    const scroller = document.createElement('div')
    document.body.append(scroller)
    clock = handClock()
    frames = []
    clock.frame = (f) => frames.push(f as () => void)
    left = new Map()
    leftBox = null
    stack = createStack({
      scroller,
      kit,
      scheduler: createScheduler(),
      clock,
      name: (n) => `page ${n}`,
      links: null,
      keepPixels: 0,
      left: { canvas: (n) => left.get(n) ?? null, box: () => leftBox, drawing: () => null, holds: () => true },
    })
    content = leftOf
    stack.contentOf = (n) => content(n)
    has = new Set([1])
    asked = []
    made = []
    stack.coverOf = (n, drawn) => {
      asked.push([n, drawn])
      return !has.has(n)
        ? null
        : () => {
            const el = document.createElement('div')
            el.dataset.cover = String(made.push(el))
            return el
          }
    }
    await stack.layout(doc as never, 1)
    near(1)
    await settle()
  })
  afterEach(() => {
    stack.dispose()
    vi.unstubAllGlobals()
  })

  it("is made in the task the page's pixels are in the slot, first in it, and not before: its owner asked with whether they are", async () => {
    // (the left's page not drawn yet: the slot shows its drawing to come)
    expect(stack.showing(1)).toBe('left')
    expect(asked).toEqual([[1, false]])
    expect(coverOf(1)).toBeNull()
    leftDraws(1)
    expect(asked.at(-1)).toEqual([1, true])
    expect(coverOf(1)).toBe(made[0])
    expect(stack.page(1)?.firstElementChild).toBe(made[0])
    // (a page its owner has none for: asked, none made)
    near(1, 2)
    leftDraws(2)
    expect(asked.at(-1)).toEqual([2, true])
    expect(coverOf(2)).toBeNull()
    expect(fades).toEqual([])
    // (a page's word asked again is that page's alone)
    asked.length = 0
    stack.refresh(2)
    expect(asked).toEqual([[2, true]])
  })

  it("'s owner is told what of the page is in view and the pixels its slot shows: as the cover comes, and as the page is drawn at another scale; nothing of a slot with no cover, nor of one no part of which is seen", async () => {
    const told: [n: number, seen: readonly number[], pixels: HTMLCanvasElement | null][] = []
    stack.on('area', ({ n, seen, pixels }) => told.push([n, seen, pixels]))
    const box = (top: number, bottom: number) => () =>
      ({ left: 0, right: 100, width: 100, top, bottom, height: bottom - top }) as DOMRect
    const pane = document.body.lastElementChild as HTMLElement
    pane.getBoundingClientRect = box(0, 200)
    ;(stack.page(1) as HTMLElement).getBoundingClientRect = box(-50, 90)
    ;(stack.page(2) as HTMLElement).getBoundingClientRect = box(100, 240)
    const pixels = () => stack.page(1)?.querySelector('canvas') ?? null
    const inView = (on: boolean) =>
      (Observer.all[1] as Observer).cb(
        [1, 2].map((n) => ({ target: stack.page(n) as HTMLElement, isIntersecting: on })),
      )
    near(1, 2)
    inView(true)
    leftDraws(2)
    expect(told).toEqual([])
    leftDraws(1)
    frame()
    expect(told.at(-1)).toEqual([1, [0, 50, 100, 140], pixels()])
    // (the left's page drawn again: other pixels)
    const was = pixels()
    leftDraws(1)
    frame()
    expect(told.at(-1)?.[2]).toBe(pixels())
    expect(pixels()).not.toBe(was)
    expect(told.every(([n]) => n === 1)).toBe(true)
    // (no part of it seen, though not told out of view yet: its pane at no width, or the page moved past its edge)
    told.length = 0
    pane.getBoundingClientRect = () => new DOMRect(0, 0, 0, 200)
    leftDraws(1)
    frame()
    pane.getBoundingClientRect = box(100, 200)
    leftDraws(1)
    frame()
    expect(told).toEqual([])
    pane.getBoundingClientRect = box(0, 200)
    inView(false)
    leftDraws(1)
    frame()
    expect(told).toEqual([])
    // (a zoom: nothing while the page is still to be drawn at its scale, a step of it scrolled or the left's to come)
    inView(true)
    stack.setScale(2, 400)
    pane.dispatchEvent(new Event('scroll'))
    frame()
    stack.setScale(2)
    frame()
    expect(told).toEqual([])
    leftDraws(1)
    frame()
    expect(told.at(-1)?.[2]).toBe(pixels())
    // (the final page put in place: nothing while the cover fades)
    told.length = 0
    content = () => laid('laid:1')
    stack.refresh(1)
    await drawAll()
    pane.dispatchEvent(new Event('scroll'))
    frame()
    expect([coverOf(1), fades.length, told]).toEqual([made[0], 1, []])
  })

  it("is not made over a page's own view still being drawn (the left's drawing failed, or the page drawn again at another scale): its owner asked with no pixels, the cover made in the task the view is drawn", async () => {
    has.clear()
    leftDraws(1)
    stack.leftDrawn(1, false)
    content = () => view('original')
    await settle()
    // (the page's own view on its way: the slot still shows the left's copy, which is pixels)
    has.add(1)
    stack.refresh(1)
    expect(stack.showing(1)).toBe('left')
    expect(coverOf(1)).toBe(made[0])
    await drawAll()
    expect(stack.showing(1)).toBe('original')
    // (given up by its owner, then the page drawn again at another scale: no pixels until that drawing ends)
    has.clear()
    stack.refresh(1)
    expect(coverOf(1)).toBeNull()
    stack.setScale(2)
    await settle()
    has.add(1)
    stack.refresh(1)
    expect(asked.at(-1)).toEqual([1, false])
    expect(coverOf(1)).toBeNull()
    await drawAll()
    expect(asked.at(-1)).toEqual([1, true])
    expect(coverOf(1)).toBe(made[1])
  })

  it("stands whatever draws the original under it: the page's own view where the left's drawing failed, the same at another scale, its owner's word asked again", async () => {
    leftDraws(1)
    stack.leftDrawn(1, false)
    await drawAll()
    expect(stack.showing(1)).toBe('original')
    stack.setScale(2)
    await drawAll()
    stack.refresh()
    stack.refresh(1)
    expect(coverOf(1)).toBe(made[0])
    expect(made).toHaveLength(1)
    expect(fades).toEqual([])
  })

  it('goes out, fading, only over the laid page put in place under it, whole until then, and is gone once it has faded: one fade whatever commits come meanwhile', async () => {
    leftDraws(1)
    content = () => laid('laid:1')
    stack.refresh(1)
    // (the laid page asked, its drawing on its way: the cover stands whole over arXiv's page)
    expect(stack.showing(1)).toBe('left')
    expect(fades).toEqual([])
    await drawAll()
    expect(stack.showing(1)).toBe('laid:1')
    expect(fades).toHaveLength(1)
    // (a quarter of a second, its end held until it is gone: the one fade there is, the original's too)
    expect(fades[0]?.how).toEqual({ duration: 240, fill: 'forwards' })
    expect(coverOf(1)).toBe(made[0])
    content = () => laid('laid:2')
    stack.refresh(1)
    await drawAll()
    expect(stack.showing(1)).toBe('laid:2')
    expect(fades).toHaveLength(1)
    fades[0]?.end()
    await settle()
    expect(coverOf(1)).toBeNull()
    // (nothing of it over a laid page from then on)
    stack.refresh(1)
    expect(coverOf(1)).toBeNull()
    expect(made).toHaveLength(1)
  })

  it('fades to nothing from where it stands, one keyframe with no start of its own: a fade of its owner still coming in is left running under it, no step up in the task its page comes', async () => {
    leftDraws(1)
    const el = made[0] as HTMLElement
    el.animate([{ opacity: 0 }, { opacity: 1 }], 240)
    content = () => laid('laid:1')
    stack.refresh(1)
    await drawAll()
    expect(fades.map((f) => [f.kf, f.live])).toEqual([
      [[{ opacity: 0 }, { opacity: 1 }], true],
      [{ opacity: 0 }, true],
    ])
    // (its end is the cover's: nothing of it left, whatever of its owner's was still running)
    fades[1]?.end()
    expect(coverOf(1)).toBeNull()
  })

  it('has a signal of its own, told at its end alone, whatever ended it: its page far, its owner gone, or a final page, once it has faded', async () => {
    const signals: AbortSignal[] = []
    const covers: Stack['coverOf'] = () => (_canvas, _vp, signal) => {
      signals.push(signal)
      return document.createElement('i')
    }
    stack.coverOf = covers
    const told = () => signals.map((s) => s.aborted)
    leftDraws(1)
    // (its page drawn anew under it: it stands)
    leftDraws(1)
    expect(told()).toEqual([false])
    near()
    expect(told()).toEqual([true])
    near(1)
    leftDraws(1)
    expect(told()).toEqual([true, false])
    stack.coverOf = null
    stack.covers()
    expect(told()).toEqual([true, true])
    stack.coverOf = covers
    stack.covers()
    content = () => laid('laid:1')
    stack.refresh(1)
    await drawAll()
    expect(told()).toEqual([true, true, false])
    fades[0]?.end()
    expect(told()).toEqual([true, true, true])
  })

  it('stands whole again where the page that took its place is taken back while it fades, and is made again at once where it had gone', async () => {
    leftDraws(1)
    content = () => laid('laid:1')
    stack.refresh(1)
    await drawAll()
    expect(fades).toHaveLength(1)
    // (the laid page taken back, its reader's own doing: arXiv's page in the slot again, in the same task)
    stack.asked()
    content = leftOf
    stack.refresh(1)
    expect(stack.showing(1)).toBe('left')
    expect(fades[0]?.live).toBe(false)
    await settle()
    expect(coverOf(1)).toBe(made[0])
    expect(made).toHaveLength(1)
    // (laid again, faded out, gone; taken back after that: made anew in the task arXiv's page is back)
    content = () => laid('laid:2')
    stack.refresh(1)
    await drawAll()
    fades.at(-1)?.end()
    await settle()
    expect(coverOf(1)).toBeNull()
    stack.asked()
    content = leftOf
    stack.refresh(1)
    expect(coverOf(1)).toBe(made[1])
    expect(made).toHaveLength(2)
  })

  it('leaves a cover made since alone where the fade of one gone with its drawing ends late: a fade ends its own cover only', async () => {
    leftDraws(1)
    content = () => laid('laid:1')
    stack.refresh(1)
    await drawAll()
    expect(fades).toHaveLength(1)
    // (the page far while its cover fades, then back with arXiv's page in its slot: a cover made anew)
    near()
    expect(coverOf(1)).toBeNull()
    content = leftOf
    near(1)
    expect(coverOf(1)).toBe(made[1])
    fades[0]?.end()
    expect(coverOf(1)).toBe(made[1])
  })

  it("stands over arXiv's page whichever view draws it, the left's copy or the page's own: a layer's page alone takes its place", async () => {
    leftDraws(1)
    content = () => view('original')
    stack.refresh(1)
    await drawAll()
    stack.refresh()
    stack.covers()
    await settle()
    expect([stack.showing(1), coverOf(1), fades.length]).toEqual(['original', made[0], 0])
    // (far and back with no page of the layer to come: there again)
    near()
    expect(coverOf(1)).toBeNull()
    near(1)
    await drawAll()
    expect([stack.showing(1), coverOf(1), made.length]).toEqual(['original', made[1], 2])
    content = () => laid('laid:1')
    stack.refresh(1)
    await drawAll()
    expect([stack.showing(1), fades.map((f) => f.live)]).toEqual(['laid:1', [true]])
  })

  it('does not stand where its final page came while the page was not near, at its return: gone by the end of one fade, and never back', async () => {
    leftDraws(1)
    expect(coverOf(1)).toBe(made[0])
    near()
    content = () => laid('laid:1')
    stack.refresh()
    near(1)
    await drawAll()
    for (const f of fades) if (f.live) f.end()
    await settle()
    expect([stack.showing(1), coverOf(1)]).toEqual(['laid:1', null])
    stack.refresh()
    stack.covers()
    await drawAll()
    expect([stack.showing(1), coverOf(1)]).toEqual(['laid:1', null])
  })

  it('goes at once, its fade given up, where its owner is gone while it fades over the page that took its place (another language asked, the translation hidden)', async () => {
    leftDraws(1)
    content = () => laid('laid:1')
    stack.refresh(1)
    await drawAll()
    expect(fades.map((f) => f.live)).toEqual([true])
    stack.coverOf = null
    stack.refresh()
    expect(coverOf(1)).toBeNull()
    expect(fades[0]?.live).toBe(false)
  })

  it("is its own slot's: two pages covered, their final pages put in place out of order under keys of their own, each cover goes out over its own page; a fade given up or ended leaves the other slot's cover as it stood", async () => {
    has.add(2)
    near(1, 2)
    leftDraws(1)
    leftDraws(2)
    const [c1, c2] = [coverOf(1), coverOf(2)]
    expect([c1, c2]).toEqual([made[0], made[1]])
    const keys = new Map<number, string>()
    content = (n) => (keys.has(n) ? laid(keys.get(n) as string) : leftOf())
    // (page 2's final page first: its cover fades, page 1's stands)
    keys.set(2, 'laid:7')
    stack.refresh(2)
    await drawAll()
    expect([stack.showing(1), stack.showing(2)]).toEqual(['left', 'laid:7'])
    expect(fades.map((f) => [f.el, f.live])).toEqual([[c2, true]])
    // (then page 1's, while page 2's cover fades)
    keys.set(1, 'laid:3')
    stack.refresh(1)
    await drawAll()
    expect(fades.map((f) => [f.el, f.live])).toEqual([
      [c2, true],
      [c1, true],
    ])
    // (page 2's taken back, its reader's own doing: its fade given up, its cover whole; page 1's runs on)
    stack.asked()
    keys.delete(2)
    stack.refresh(2)
    expect(fades.map((f) => f.live)).toEqual([false, true])
    expect([coverOf(1), coverOf(2)]).toEqual([c1, c2])
    // (page 1's fade ended: its cover gone, page 2's there)
    fades[1]?.end()
    await settle()
    expect([coverOf(1), coverOf(2)]).toEqual([null, c2])
    // (page 2's final page again: its cover faded out and gone, no cover left in the pane)
    keys.set(2, 'laid:9')
    stack.refresh(2)
    await drawAll()
    expect([fades.length, fades[2]?.el]).toEqual([3, c2])
    fades[2]?.end()
    await settle()
    expect(document.querySelectorAll('[data-cover]')).toHaveLength(0)
  })

  // Known, and kept: the one step back with no failure behind it, where the layer's document is replaced by a newer one
  // (another catalog over the same original). The composer takes its pages back at once, as it does with no cover's owner,
  // and lays them again over the newer document; a page that had a cover shows the original under it meanwhile (final page,
  // glance, final page: never the original bare), a page that never had one shows the original as it always did. The rule
  // that a page only goes forward (the original, the glance, the final page) is of one document, and does not count this.
  it("is not made again where the layer's document is replaced: the pages laid stay in their slots, a page that had a cover and one that had none, and the next document's pages take their places with nothing faded over them", async () => {
    near(1, 2)
    leftDraws(1)
    leftDraws(2)
    const keys = new Map([1, 2].map((n) => [n, 'laid:A']))
    content = (n) => (keys.has(n) ? laid(keys.get(n) as string) : leftOf())
    stack.refresh()
    await drawAll()
    fades[0]?.end()
    await settle()
    const pages = [stack.showing(1), stack.showing(2), coverOf(1), coverOf(2)]
    expect(pages).toEqual(['laid:A', 'laid:A', null, null])
    // (the document replaced: its pages kept, no original in between and no cover)
    keys.clear()
    stack.refresh()
    expect([stack.showing(1), stack.showing(2), coverOf(1), coverOf(2)]).toEqual(pages)
    // (the next document's pages laid)
    for (const n of [1, 2]) keys.set(n, 'laid:B')
    stack.refresh()
    await drawAll()
    expect([stack.showing(1), stack.showing(2), coverOf(1), coverOf(2)]).toEqual(['laid:B', 'laid:B', null, null])
    expect([made.length, fades.length]).toEqual([1, 1])
  })
  it("is made again where arXiv's page is back in the place of a laid page by its reader's own doing (another language, what to translate), and nothing fades twice over the laid page that comes back", async () => {
    leftDraws(1)
    content = () => laid('laid:A')
    stack.refresh(1)
    await drawAll()
    for (const f of fades) f.end()
    await settle()
    expect(coverOf(1)).toBeNull()
    stack.asked()
    content = leftOf
    stack.refresh(1)
    expect([stack.showing(1), coverOf(1)]).toEqual(['left', made[1]])
    content = () => laid('laid:A')
    stack.refresh(1)
    await drawAll()
    expect([stack.showing(1), fades.length]).toEqual(['laid:A', 2])
  })

  it("goes at once with the slot's drawing where the page is far, and is made again in the task the page's pixels are back in the slot: never over a slot with no page under it", async () => {
    leftDraws(1)
    near()
    expect(stack.showing(1)).toBeNull()
    expect(coverOf(1)).toBeNull()
    expect(fades).toEqual([])
    // (back near while the left has let its drawing of the page go: the slot waits for it, no cover over it)
    left.delete(1)
    near(1)
    expect(stack.showing(1)).toBe('left')
    expect(coverOf(1)).toBeNull()
    leftDraws(1)
    expect(coverOf(1)).toBe(made[1])
    // (and at once where the left still holds its drawing)
    near()
    near(1)
    expect(coverOf(1)).toBe(made[2])
  })

  it("is each slot's own over the glance's three pages: covers and final pages put in place in the order 3, 1, 2, one page taken back, one replaced, the fades ended out of order, the owner gone and back, a page committed again; a fade a page, each over its own cover", async () => {
    await stack.layout({ numPages: 3, getPage: async () => page } as never, 1)
    const near3 = (...ns: number[]) =>
      (Observer.all[0] as Observer).cb(
        [1, 2, 3].map((n) => ({ target: stack.page(n) as HTMLElement, isIntersecting: ns.includes(n) })),
      )
    const covers = () => [1, 2, 3].map(coverOf)
    has = new Set([1, 2, 3])
    near3(1, 2, 3)
    await settle()
    for (const n of [3, 1, 2]) leftDraws(n)
    const [c1, c2, c3] = covers()
    expect([c1, c2, c3]).toEqual([made[1], made[2], made[0]])
    const keys = new Map<number, string>()
    content = (n) => (keys.has(n) ? laid(keys.get(n) as string) : leftOf())
    // (the final pages in that order: a fade each, over its own page's cover, the others' as they stood)
    for (const n of [3, 1, 2]) {
      keys.set(n, 'laid:A')
      stack.refresh(n)
      await drawAll()
    }
    expect([1, 2, 3].map((n) => stack.showing(n))).toEqual(['laid:A', 'laid:A', 'laid:A'])
    expect(fades.map((f) => [f.el, f.live])).toEqual([
      [c3, true],
      [c1, true],
      [c2, true],
    ])
    // (page 3's taken back, its reader's own doing: its fade given up, its cover whole; the other two run on)
    stack.asked()
    keys.delete(3)
    stack.refresh(3)
    expect(fades.map((f) => f.live)).toEqual([false, true, true])
    expect(covers()).toEqual([c1, c2, c3])
    // (page 1's replaced by a newer document's while its cover fades: the one fade runs on, none begun again)
    keys.set(1, 'laid:B')
    stack.refresh(1)
    await drawAll()
    expect([stack.showing(1), fades.length, fades[1]?.live]).toEqual(['laid:B', 3, true])
    // (the fades ended out of order, page 2's before page 1's: each ends its own cover)
    fades[2]?.end()
    await settle()
    expect(covers()).toEqual([c1, null, c3])
    fades[1]?.end()
    await settle()
    expect(covers()).toEqual([null, null, c3])
    // (the owner gone: page 3's cover at once; back: made again over the page that still shows the original, on no other)
    const owner = stack.coverOf
    stack.coverOf = null
    stack.refresh()
    expect(covers()).toEqual([null, null, null])
    stack.coverOf = owner
    stack.refresh()
    const again = coverOf(3)
    expect([coverOf(1), coverOf(2), again]).toEqual([null, null, made.at(-1)])
    expect(again).not.toBe(c3)
    // (page 3 committed again: its fade, the third page's as any page's, over the cover made since; ended, no cover left)
    keys.set(3, 'laid:B')
    stack.refresh(3)
    await drawAll()
    expect([fades.length, fades[3]?.el, fades[3]?.live]).toEqual([4, again, true])
    fades[3]?.end()
    await settle()
    expect(document.querySelectorAll('[data-cover]')).toHaveLength(0)
  })

  it("keeps the translating marks of its page out of sight, by the sheet's one rule: a glance (the cover its owner marks `data-axt-glance`) is first in its slot, the marks' element is put after it, and the rule's own selector finds the marks under a glance and nowhere else", async () => {
    // (the rule, read from the sheet: the one that takes the marks' element off, its selector what the test asks the page)
    const rules = [...READER_CSS.matchAll(/^([^{}\n]*\.axt-translating) \{ display: none; \}$/gm)].map((m) => m[1])
    expect(rules).toEqual(['.axt-reader [data-axt-glance] ~ .axt-translating'])
    const hidden = () => document.querySelector(rules[0] as string)
    document.body.classList.add('axt-reader')
    stack.coverOf = (n) =>
      !has.has(n)
        ? null
        : () => {
            const el = document.createElement('div')
            el.dataset.axtGlance = ''
            return el
          }
    near(1, 2)
    leftDraws(1)
    leftDraws(2)
    const marks = createMarks({ root: document.body, clock: handClock() })
    for (const n of [1, 2])
      marks.mark(n, stack.page(n) as HTMLElement, [0, 0, 612, 792], 0, [{ id: 'u', box: [72, 690, 300, 710] }])
    const [m1, m2] = [1, 2].map((n) => stack.page(n)?.querySelector('.axt-translating'))
    expect([m1, m2].every(Boolean)).toBe(true)
    // (page 1 under its glance: its marks hidden; page 2, no glance: its marks stand)
    expect(document.querySelectorAll(rules[0] as string)).toHaveLength(1)
    expect(hidden()).toBe(m1)
    // (the glance made again while the marks stand, its page far and back: first in the slot still, the marks after it)
    near(2)
    expect(hidden()).toBeNull()
    near(1, 2)
    expect(hidden()).toBe(m1)
    // (the final page in place of page 1's, its glance faded out and gone: the marks of the page are the rule's no more)
    content = (n) => (n === 1 ? laid('laid:1') : leftOf())
    stack.refresh(1)
    await drawAll()
    fades[0]?.end()
    await settle()
    expect(hidden()).toBeNull()
    expect(stack.page(1)?.querySelector('.axt-translating')).toBe(m1)
    marks.dispose()
    document.body.classList.remove('axt-reader')
  })

  /** a page of the original as PDF.js holds it once drawn, one title on it */
  const TITLE_OPS = { beginText: 1, setFont: 2, setTextMatrix: 3, showText: 4 }
  const titled = (n: number) => {
    const letters = [...'A sufficiently large title on the first page']
    const shown = letters.map((unicode, originalCharCode) => ({
      originalCharCode,
      unicode,
      fontChar: unicode,
      width: 400,
      isSpace: unicode === ' ',
      isInFont: true,
    }))
    const operatorList = {
      fnArray: [1, 2, 3, 4],
      argsArray: [null, ['b', 16], [[1, 0, 0, 1, 72, 660]], [shown]],
      lastChunk: true,
    }
    return {
      pageNumber: n,
      commonObjs: { has: () => true, get: () => ({ name: 'CMR10' }) },
      _intentStates: new Map([['', { displayReadyCapability: {}, operatorList }]]),
    }
  }

  it.each(['a page of it laid', 'its coming', 'its going'] as const)(
    "is judged alone at its owner's word of it, the glance's (glance/glance.ts: %s): the page's own view on its way where the left's drawing of the page failed is drawn and put in place, never given up for that word",
    async (when) => {
      const { glance } = await import('../src/glance/glance.ts')
      /** the page, had once the test says */
      let read = () => {}
      const pdf = {
        getOptionalContentConfig: async () => ({ isVisible: () => true }),
        getPage: (n: number) =>
          new Promise((f) => {
            read = () => f(titled(n))
          }),
      }
      const one = { page: 1, members: [{ ord: 0, state: 'laid', lines: [] }], links: [], wait: { rows: [], faces: [] } }
      const begin = () => {
        const g = glance({
          root: document.createElement('div'),
          stack,
          doc: () => pdf as never,
          ops: TITLE_OPS as never,
          may: () => true,
          stayMs: 0,
          lang: () => 'zh',
          classes: () => null,
          lay: Promise.resolve((() => one) as never),
          served: { faces: { ready: async () => {} } } as never,
          ask: async (units) => units as never,
        })
        g.run(true)
        return g
      }
      has.clear()
      leftDraws(1)
      let g = when === 'its coming' ? null : begin()
      await settle()
      // (the left's copy gone with the page far; the page back near, the left's drawing of it failed: its own view asked)
      near()
      left.delete(1)
      near(1)
      await settle()
      stack.leftDrawn(1, false)
      await settle()
      expect([PageView.all.filter((v) => v.task).length, stack.showing(1)]).toEqual([1, 'left'])
      if (when === 'a page of it laid') read()
      else if (when === 'its coming') g = begin()
      else g?.dispose()
      await settle()
      await drawAll()
      expect(stack.showing(1)).toBe('original')
      g?.dispose()
    },
  )

  it("is its page's alone, where the session's word of a glance is of the opening and of no page in view (glance/glance.ts, session/machine.ts `panes.glanced`): the page far, no cover stands, the word told at its first drawing is still true, and a hold that comes then leaves both panes; the page back near, its cover is made again and nothing is told again", async () => {
    const { glance } = await import('../src/glance/glance.ts')
    const M = await import('../src/session/machine.ts')
    const { DEFAULTS } = await import('../src/prefs.ts')
    const canvases = drawing()
    // (the session, its original open, as the reader feeds it: reader.ts `glanceSoon`)
    let s = M.init({
      paper: { id: '2600.00001', version: 1 },
      here: false,
      defaults: { ...DEFAULTS, display: 'bilingual', target: 'zh-Hans', sync: true },
      now: 0,
      visible: true,
      online: true,
    })
    const feed = (x: Parameters<typeof M.step>[1]) => {
      s = M.step(s, x, 0).state
    }
    const t = [...M.resources(s)].find(([, spec]) => spec.slot === 'original')?.[0] as string
    feed({ i: 'original.opened', t, pages: 2, bytes: 1 })
    const pdf = {
      getPage: async (n: number) => titled(n),
      getOptionalContentConfig: async () => ({ isVisible: () => true }),
    }
    const one = { page: 1, members: [{ ord: 0, state: 'laid', lines: [] }], links: [], wait: { rows: [], faces: [] } }
    const told: number[] = []
    // (happy-dom lays nothing out: the page the reader is at)
    Object.assign(stack, { main: () => 1 })
    const g = glance({
      root: document.createElement('div'),
      stack,
      doc: () => pdf as never,
      ops: TITLE_OPS as never,
      may: () => true,
      stayMs: 0,
      lang: () => 'zh',
      classes: () => null,
      lay: Promise.resolve((() => one) as never),
      served: { faces: { ready: async () => {} } } as never,
      ask: async (units) => units as never,
      told: (n) => {
        told.push(n)
        feed({ i: 'panes.glanced', on: true })
      },
    })
    g.run(true)
    const over = () => stack.page(1)?.querySelectorAll('[data-axt-glance]').length
    // (the reader at page 1: a glance is begun for a page in view alone)
    ;(Observer.all[1] as Observer).cb([{ target: stack.page(1) as HTMLElement, isIntersecting: true }])
    leftDraws(1)
    for (let i = 0; i < 5; i++) await settle()
    expect([over(), told, s.panes.glanced, M.displayOf(s)]).toEqual([1, [1], true, 'bilingual'])
    // (the reader far down the paper: the page's drawing let go, its cover with it; nothing tells the session)
    near()
    expect([stack.showing(1), over(), told, s.panes.glanced]).toEqual([null, 0, [1], true])
    // (the host holds the original then: the pane is kept by the word, though no page in view has a glance)
    feed({ i: 'cmd.hold', on: true })
    expect([s.held, s.panes.glanced, M.displayOf(s)]).toEqual([true, true, 'bilingual'])
    expect(M.displayOf({ ...s, panes: { ...s.panes, glanced: false } })).toBe('original')
    near(1)
    for (let i = 0; i < 5; i++) await settle()
    expect([over(), told, s.panes.glanced]).toEqual([1, [1], true])
    g.dispose()
    canvases.end()
  })

  describe("the original's picture going out over the translation that takes its place (docs/PDF-READER.md §11.8)", () => {
    /** the time of the frame the document is in */
    let now: number
    /** the original's pictures still over page 1, each first in its slot */
    const going = () => [...(stack.page(1)?.querySelectorAll<HTMLCanvasElement>(':scope > canvas[inert]') ?? [])]
    const size = (c: HTMLCanvasElement | undefined) => [c?.width, c?.height]
    /** the original's picture of page 1 seen for a frame, then its translation put in place */
    const swap = async (frames = 1) => {
      leftDraws(1)
      now += 16 * frames
      content = () => laid('laid:1')
      stack.refresh(1)
      await drawAll()
      expect(stack.showing(1)).toBe('laid:1')
    }
    const hidden = (on: boolean) => Object.defineProperty(document, 'hidden', { configurable: true, get: () => on })
    beforeEach(() => {
      now = 1000
      Object.defineProperty(document, 'timeline', { configurable: true, get: () => ({ currentTime: now }) })
      stack.coverOf = null
      stack.covers()
      ;(Observer.all[1] as Observer).cb([{ target: stack.page(1) as HTMLElement, isIntersecting: true }])
    })
    afterEach(() => {
      Reflect.deleteProperty(document, 'timeline')
      Reflect.deleteProperty(document, 'hidden')
    })

    it("the translation is whole in its slot in the task it is drawn and shows in the first picture: the original over it is not opaque from the start, out of the reader's way, and on its way out since this frame", async () => {
      await swap()
      const [px] = going()
      expect([!!stack.page(1)?.querySelector('.axt-over'), size(px), px?.inert]).toEqual([true, [10, 10], true])
      expect(stack.page(1)?.firstElementChild).toBe(px)
      const opacity = Number(px?.style.opacity)
      expect([opacity > 0, opacity < 1]).toEqual([true, true])
      expect(fades.map((f) => [f.el, f.startTime])).toEqual([[px, now]])
      fades[0]?.end()
      expect([going().length, size(px)]).toEqual([0, [0, 0]])
    })

    it("is the page's own view's canvas where one pane draws the original itself (a phone's)", async () => {
      content = () => view('original')
      stack.refresh(1)
      await drawAll()
      const own = PageView.all.at(-1)?.canvas as HTMLCanvasElement
      Object.assign(own, { width: 30, height: 40 })
      now += 16
      content = () => laid('laid:1')
      stack.refresh(1)
      await drawAll()
      expect([stack.showing(1), going()[0] === own, size(own)]).toEqual(['laid:1', true, [30, 40]])
    })

    it("is not there under a cover, whose own fade is the page's, nor where no frame has had the original in its slot: that page changes at once", async () => {
      stack.coverOf = () => () => {
        const el = document.createElement('div')
        el.dataset.cover = String(made.push(el))
        return el
      }
      await swap()
      expect([going().length, fades.map((f) => f.el)]).toEqual([0, [made[0]]])
      stack.coverOf = null
      content = leftOf
      stack.asked()
      await swap(0)
      expect([going().length, fades.length]).toEqual([0, 1])
    })

    it('is not there where the reader does not see the pane or the document: a pane kept in the layout and out of sight, one out of the layout, a tab behind another', async () => {
      const pane = stack.page(1)?.parentElement?.parentElement as HTMLElement
      for (const hide of [
        () => pane.style.setProperty('visibility', 'hidden'),
        () => pane.style.setProperty('display', 'none'),
        () => hidden(true),
      ]) {
        content = leftOf
        stack.asked()
        await settle()
        hide()
        await swap()
        expect([going().length, fades.length]).toEqual([0, 0])
        pane.removeAttribute('style')
        hidden(false)
      }
    })

    it('goes at once as its page leaves the view: never more of them than pages in view', async () => {
      await swap()
      const [px] = going()
      Object.assign(px as HTMLElement, { getAnimations: () => [{ finish: () => fades[0]?.end() }] })
      ;(Observer.all[1] as Observer).cb([{ target: stack.page(1) as HTMLElement, isIntersecting: false }])
      expect([px?.isConnected, size(px)]).toEqual([false, [0, 0]])
    })

    it('goes by itself and is emptied, whatever the page has come to meanwhile: another scale, another ask, the reader closed', async () => {
      await swap()
      const [px] = going()
      stack.setScale(2)
      content = leftOf
      stack.asked()
      stack.dispose()
      fades[0]?.end()
      expect([px?.isConnected, size(px)]).toEqual([false, [0, 0]])
    })
  })

  describe('the original on the right and a translation on its way (docs/PDF-READER.md §11.8)', () => {
    const copies = () => stack.page(1)?.querySelectorAll('canvas.axt-slot-copy').length
    const soon = (): PageContent => ({ ...leftOf(), soon: true }) as PageContent
    /** page 1 near again, the left not at its drawing yet */
    const jump = () => {
      content = leftOf
      near()
      left.clear()
      near(1)
    }
    beforeEach(() => {
      stack.coverOf = null
    })

    it('a page whose translation is on its way, laid or about to be, is not shown in the original first: its slot goes from nothing to the translation', async () => {
      for (const before of [soon, () => laid('laid:1')]) {
        jump()
        content = before
        stack.refresh(1)
        leftDraws(1)
        expect([stack.showing(1), copies()]).toEqual(['left', 0])
        content = () => laid('laid:1')
        stack.refresh(1)
        await drawAll()
        clock.tick(1000)
        expect([stack.showing(1), copies(), stack.probe().copies]).toEqual(['laid:1', 0, 0])
      }
    })

    it('the original comes where the translation does not: a quarter of a second after the left has drawn it, whether the page is still to be laid or its drawing hangs', async () => {
      for (const never of [soon, () => laid('laid:1')]) {
        jump()
        content = never
        stack.refresh(1)
        leftDraws(1)
        clock.tick(249)
        expect(copies()).toBe(0)
        clock.tick(1)
        expect([stack.showing(1), copies()]).toEqual(['left', 1])
      }
    })

    it('nor where the left has its page drawn as the slot comes near (a page seen before, its translation let go)', async () => {
      leftDraws(1)
      for (const [ms, there] of [
        [249, 0],
        [250, 1],
      ] as const) {
        content = soon
        near()
        near(1)
        expect([stack.showing(1), copies()]).toEqual(['left', 0])
        clock.tick(ms)
        expect(copies()).toBe(there)
      }
      near()
      near(1)
      content = () => laid('laid:1')
      stack.refresh(1)
      await drawAll()
      expect([stack.showing(1), copies()]).toEqual(['laid:1', 0])
    })

    it('a zoom shows the original that waits, before the scale changes: the left has no page to copy until it has drawn anew', () => {
      const drawn: number[] = []
      stack.on('drawn', (e) => drawn.push(e.scale))
      content = soon
      leftDraws(1)
      clock.tick(100)
      expect(copies()).toBe(0)
      // (the left's pixels are of another scale from the zoom's first step on: PanesOptions' left.canvas is null)
      left.clear()
      stack.setScale(2, 400)
      expect([copies(), stack.page(1)?.querySelector('canvas')?.width, drawn]).toEqual([1, 10, [1]])
      stack.setScale(3, 400)
      leftDraws(1)
      clock.tick(1000)
      expect([copies(), stack.probe().copies, drawn]).toEqual([1, 2, [1, 3]])
    })

    it('a slot waits once: the left drawn again shows the original at once, its first drawing copied or not, and no wait before it is run again', () => {
      content = soon
      leftDraws(1)
      clock.tick(100)
      leftDraws(1)
      expect([copies(), stack.probe().copies]).toEqual([1, 1])
      clock.tick(1000)
      expect(stack.probe().copies).toBe(1)
      jump()
      content = soon
      // (its scale gone before the frame the copy is taken in)
      stack.leftDrawn(1, true)
      frame()
      expect(copies()).toBe(0)
      leftDraws(1)
      expect(copies()).toBe(1)
    })

    it('no cover stands over an original that waits: over it once it is shown', () => {
      stack.coverOf = (_n, drawn) =>
        drawn ? () => Object.assign(document.createElement('p'), { id: 'over' }) : () => null
      const cover = () => stack.page(1)?.querySelectorAll('#over').length
      content = soon
      leftDraws(1)
      stack.covers(1)
      expect([copies(), cover()]).toEqual([0, 0])
      clock.tick(250)
      expect([copies(), cover()]).toEqual([1, 1])
    })

    it('the original that waits is shown as its translation is on its way no more: another target, a document withdrawn', () => {
      content = soon
      leftDraws(1)
      clock.tick(80)
      content = leftOf
      stack.refresh(1)
      expect(copies()).toBe(1)
      clock.tick(1000)
      expect(stack.probe().copies).toBe(1)
    })

    it("the left's loading mark stands on the right until the left has drawn, not for the wait after it", async () => {
      leftBox = document.createElement('div')
      leftBox.className = 'page loadingIcon loading'
      jump()
      await Promise.resolve()
      const marked = () => stack.page(1)?.classList.contains('loading')
      expect(marked()).toBe(true)
      content = soon
      leftDraws(1)
      expect([marked(), copies()]).toEqual([false, 0])
    })

    it('the original comes at once where no translation is on its way, and where the page turns out to have none', () => {
      leftDraws(1)
      expect(copies()).toBe(1)
      // (told before the left has drawn it, and after)
      jump()
      content = () => view('original')
      stack.refresh(1)
      leftDraws(1)
      expect([stack.showing(1), copies()]).toEqual(['left', 1])
      jump()
      content = soon
      leftDraws(1)
      expect(copies()).toBe(0)
      content = () => view('original')
      stack.refresh(1)
      expect([stack.showing(1), copies()]).toEqual(['left', 1])
    })

    it('an original in view already is taken again at once as the left draws it at another scale, its translation on its way or not', () => {
      leftDraws(1)
      content = soon
      leftDraws(1)
      expect([copies(), stack.probe().copies]).toEqual([1, 2])
    })
  })

  it('goes at once where its owner names none any more, and where the document is let go', async () => {
    leftDraws(1)
    has.clear()
    stack.refresh(1)
    expect(coverOf(1)).toBeNull()
    has.add(1)
    stack.refresh(1)
    expect(coverOf(1)).toBe(made[1])
    stack.coverOf = null
    stack.refresh()
    expect(coverOf(1)).toBeNull()
    stack.coverOf = () => () => document.createElement('p')
    stack.refresh(1)
    expect(stack.page(1)?.firstElementChild?.tagName).toBe('P')
    // (the skeleton put in its slot at its owner's word: at once, never a fade over no page)
    content = () => ({ kind: 'skeleton', key: 'skeleton' })
    stack.refresh(1)
    expect(stack.showing(1)).toBe('skeleton')
    expect(stack.page(1)?.querySelector('p')).toBeNull()
    expect(fades).toEqual([])
    content = leftOf
    stack.refresh(1)
    expect(stack.page(1)?.firstElementChild?.tagName).toBe('P')
    // (the document let go: the skeleton in its slot)
    content = () => ({ kind: 'skeleton', key: 'skeleton' })
    stack.blank()
    expect(stack.showing(1)).toBe('skeleton')
    expect(stack.page(1)?.querySelector('p')).toBeNull()
    expect(fades).toEqual([])
  })
})

describe('a translation painted stays until another one is drawn (docs/PDF-READER.md §11.8)', () => {
  let stack: Stack
  let scroller: HTMLElement
  let near: Observer, inView: Observer
  let content: PageContent
  let freed: string[]
  let fits: boolean
  /** the crops drawn anew */
  let cut: Promise<void>, cuts: number
  /** a laid page's content whose overlay's end is told, and whose crops kept off the view fit again while `fits`, or as they were
   *  (no page told them to fit) */
  const translation = (key: string): PageContent => ({
    ...(laid(key) as ViewContent),
    away: () => 0,
    back: (_, at) => fits || !at,
    again: () => {
      cuts++
      return cut
    },
    free: () => void freed.push(key),
  })
  /** the page view page 1 shows */
  const viewOf = () =>
    PageView.all.find((v) => v.div === stack.page(1)?.querySelector(':scope > .axt-slot-view > .page')) as PageView
  const see = (on: boolean) => {
    const e = [{ target: stack.page(1) as HTMLElement, isIntersecting: on }]
    if (on) near.cb(e)
    inView.cb(e)
    if (!on) near.cb(e)
  }
  const drawAll = async () => {
    for (let i = 0; i < 20; i++) {
      await settle()
      const busy = PageView.all.filter((v) => v.task)
      if (!busy.length) return
      for (const v of busy) v.task?.done(true)
    }
  }
  const ask = (c: PageContent) => {
    content = c
    stack.refresh()
  }
  beforeEach(async () => {
    PageView.all = []
    Observer.all = []
    freed = []
    fits = true
    cut = Promise.resolve()
    cuts = 0
    vi.stubGlobal('IntersectionObserver', Observer)
    scroller = document.createElement('div')
    document.body.append(scroller)
    stack = createStack({
      scroller,
      kit,
      scheduler: createScheduler(),
      clock: handClock(),
      name: (n) => `page ${n}`,
      links: null,
      keepPixels: 1e9,
    })
    content = translation('laid:1')
    stack.contentOf = (n) => (n === 1 ? content : view('original'))
    await stack.layout(doc as never, 1)
    ;[near, inView] = Observer.all as [Observer, Observer]
    see(true)
    await drawAll()
    expect(stack.showing(1)).toBe('laid:1')
    Object.assign(viewOf().canvas ?? {}, { width: 100, height: 100 })
  })
  afterEach(() => {
    stack.dispose()
    scroller.remove()
    vi.unstubAllGlobals()
  })

  it("asked for the original's page, it is left as it is; the next translation takes its place in one task", async () => {
    const was = viewOf()
    ask(view('original'))
    await drawAll()
    expect(viewOf()).toBe(was)
    expect(freed).toEqual([])
    ask(translation('laid:2'))
    await settle()
    // (the new one drawing: the old one is still there)
    expect(viewOf()).toBe(was)
    await drawAll()
    expect(stack.showing(1)).toBe('laid:2')
    expect(viewOf()).not.toBe(was)
    expect(freed).toEqual(['laid:1'])
  })

  it('is never drawn again: a zoom leaves its page view alone (its document may be gone), and the next one is drawn at the new scale', async () => {
    const was = viewOf()
    ask(view('original'))
    stack.setScale(1.5)
    await drawAll()
    expect([viewOf(), was.scale, was.painted, was.renderingState]).toEqual([was, 1, 1, FINISHED])
    ask(translation('laid:2'))
    await drawAll()
    expect(viewOf().painted).toBe(1.5)
  })

  it('two in a row: the one that never got drawn leaves nothing behind', async () => {
    const was = viewOf()
    ask(view('original'))
    ask(translation('laid:2'))
    await settle()
    ask(view('original'))
    await drawAll()
    expect(viewOf()).toBe(was)
    ask(translation('laid:3'))
    await drawAll()
    expect(stack.showing(1)).toBe('laid:3')
    expect(PageView.all.filter((v) => v.renderingState === FINISHED && v.scale === 1 && v.div.isConnected).length).toBe(
      1,
    )
    expect(stack.page(1)?.querySelectorAll('.axt-slot-view').length).toBe(1)
  })

  it('the next one fails to draw: it is still there, and the one after takes its place', async () => {
    const was = viewOf()
    const failed: string[] = []
    // (the composer's answer to it: the page is arXiv's from now)
    stack.on('failed', ({ key }) => {
      failed.push(key)
      ask(view('original'))
    })
    const draw = vi.spyOn(PageView.prototype, 'draw').mockRejectedValue(new Error('the canvas'))
    ask(translation('laid:2'))
    await drawAll()
    draw.mockRestore()
    await drawAll()
    expect([failed, viewOf(), stack.stays(1)]).toEqual([['laid:2'], was, true])
    ask(translation('laid:3'))
    await drawAll()
    expect(stack.showing(1)).toBe('laid:3')
  })

  it('the next one let go while its overlay waits for what never comes (PDF.js answers nothing of a document destroyed): the one after is drawn', async () => {
    const waits = translation('laid:2')
    let asked = 0
    ask({ ...waits, over: () => new Promise(() => void asked++) } as ViewContent)
    await drawAll()
    expect([asked, stack.showing(1)]).toEqual([1, 'laid:1'])
    ask(translation('laid:3'))
    await drawAll()
    expect(stack.showing(1)).toBe('laid:3')
  })

  it("the reader's own ask lets it go: the original's page takes its place", async () => {
    ask(view('original'))
    await drawAll()
    expect(stack.stays(1)).toBe(true)
    stack.asked()
    // (none that stays, at once: the page it goes to is still drawing)
    expect(stack.stays(1)).toBe(false)
    await drawAll()
    expect(stack.showing(1)).toBe('original')
    expect(freed).toEqual(['laid:1'])
    // (one drawn since stays as any)
    ask(translation('laid:2'))
    await drawAll()
    ask(view('original'))
    await drawAll()
    expect(stack.showing(1)).toBe('laid:2')
  })

  it('far and back it is there still', async () => {
    const was = viewOf()
    ask(view('original'))
    see(false)
    await settle()
    expect(stack.page(1)?.hasAttribute('data-axt-kept')).toBe(true)
    see(true)
    await drawAll()
    expect(viewOf()).toBe(was)
    expect(stack.page(1)?.hasAttribute('data-axt-kept')).toBe(false)
  })

  it('far, its translation gone, zoomed, and back: it is there as it was painted, its crops with it, nothing of it drawn again', async () => {
    const was = viewOf()
    see(false)
    await settle()
    // (its document gone while it is kept off the view: nothing asks its slot)
    ask(view('original'))
    stack.setScale(1.5)
    await drawAll()
    // (its crops fit no page of this scale, and what they were cut from is gone)
    fits = false
    see(true)
    await drawAll()
    expect([viewOf(), was.scale, was.painted, was.renderingState]).toEqual([was, 1, 1, FINISHED])
    expect(stack.page(1)?.hasAttribute('data-axt-kept')).toBe(false)
    expect([cuts, stack.stays(1)]).toEqual([0, true])
    // (scaled by the sheets, as its page is)
    expect((was.div.parentElement as HTMLElement).style.getPropertyValue('--scale-factor')).toBe('')
  })

  it('its translation gone while its crops are cut anew: back in the layout tree with those it was kept with', async () => {
    see(false)
    await settle()
    fits = false
    cut = new Promise(() => {})
    see(true)
    await settle()
    expect([cuts, stack.page(1)?.hasAttribute('data-axt-kept')]).toEqual([1, true])
    const was = viewOf()
    ask(view('original'))
    await drawAll()
    expect([viewOf(), stack.page(1)?.hasAttribute('data-axt-kept')]).toEqual([was, false])
  })

  it('its document gone while it was drawn again (PDF.js cancels the drawing and takes both canvases): there still, the canvas it had put back', async () => {
    const was = viewOf()
    const canvas = was.canvas
    stack.setScale(1.5)
    await settle()
    expect(was.task).not.toBeNull()
    ask(view('original'))
    was.task?.done(false)
    await drawAll()
    expect([viewOf(), was.wrapper.firstElementChild]).toEqual([was, canvas])
    expect(stack.stays(1)).toBe(true)
    // (and kept as any while it is far)
    see(false)
    await settle()
    expect(stack.page(1)?.hasAttribute('data-axt-kept')).toBe(true)
    see(true)
    await drawAll()
    expect([viewOf(), was.wrapper.firstElementChild]).toEqual([was, canvas])
    ask(translation('laid:2'))
    await drawAll()
    expect([stack.showing(1), viewOf().painted]).toEqual(['laid:2', 1.5])
  })
})

describe('a far page held for the focus, its drawing let go (docs/PDF-READER.md §11.8)', () => {
  let stack: Stack
  let scroller: HTMLElement
  let near: Observer
  let clock: ReturnType<typeof handClock>
  let keys: string[]
  const see = (n: number, on: boolean) => near.cb([{ target: stack.page(n) as HTMLElement, isIntersecting: on }])
  const drawAll = async () => {
    for (let i = 0; i < 20; i++) {
      await settle()
      for (const v of PageView.all) v.task?.done(true)
    }
  }
  /** the holders page 1 has in its slot */
  const drawings = () => stack.page(1)?.querySelectorAll('.axt-slot-view').length
  /** what an assistive technology is told of page 1, and whether it holds the focus itself */
  const told = () => {
    const el = stack.page(1) as HTMLElement
    return [el.getAttribute('role'), el.getAttribute('aria-hidden'), document.activeElement === el]
  }
  /** page 1's focus: its own, as a jump from the contents gives it, or a link's in it */
  const focusOn = (what: 'page' | 'link') => {
    if (what === 'page') return stack.focus(1)
    const a = document.createElement('a')
    a.href = '#x'
    a.dataset.axtLink = '0'
    stack.page(1)?.querySelector('.axt-slot-view')?.append(a)
    a.focus()
    expect(document.activeElement).toBe(a)
  }
  beforeEach(async () => {
    PageView.all = []
    Observer.all = []
    vi.stubGlobal('IntersectionObserver', Observer)
    scroller = document.createElement('div')
    document.body.append(scroller)
    clock = handClock()
    stack = createStack({
      scroller,
      kit,
      scheduler: createScheduler(),
      clock,
      name: (n) => `page ${n}`,
      links: null,
      keepPixels: 1e9,
    })
    keys = ['laid:1', 'laid:2']
    stack.contentOf = (n) => laid(keys[n - 1] as string)
    await stack.layout(doc as never, 2)
    near = Observer.all[0] as Observer
    see(1, true)
    await drawAll()
    expect(stack.showing(1)).toBe('laid:1')
  })
  afterEach(() => {
    stack.dispose()
    scroller.remove()
    vi.unstubAllGlobals()
  })

  it.each(['page', 'link'] as const)(
    "the focus the %s had is the page's, named still; gone back to, the page shows its new drawing first",
    async (what) => {
      focusOn(what)
      see(1, false)
      await settle()
      expect(drawings()).toBe(1)
      // (one its owner does not name stays)
      stack.dropKept((key) => key !== 'laid:1')
      expect(drawings()).toBe(1)
      stack.dropKept()
      expect([drawings(), stack.showing(1), ...told()]).toEqual([0, null, 'region', null, true])
      keys[0] = 'laid:3'
      see(1, true)
      // (near and far again before it is drawn: held still)
      see(1, false)
      expect(told()).toEqual(['region', null, true])
      see(1, true)
      await settle()
      expect(drawings()).toBe(0)
      await drawAll()
      expect([stack.showing(1), ...told()]).toEqual(['laid:3', 'region', null, true])
    },
  )

  it('a focus that has just left it for another place stays there, its drawing let go all the same', async () => {
    const field = document.createElement('input')
    document.body.append(field)
    focusOn('link')
    see(1, false)
    // (the page held still: that the focus has moved is read a task later)
    field.focus()
    stack.dropKept()
    expect([document.activeElement, drawings()]).toEqual([field, 0])
    clock.tick(0)
    expect([document.activeElement, ...told()]).toEqual([field, null, 'true', false])
    field.remove()
  })

  it('the focus on its way to another page goes there once that page is drawn, and the page left is hidden again', async () => {
    focusOn('link')
    see(1, false)
    stack.focus(2)
    stack.dropKept()
    expect(told()).toEqual(['region', null, true])
    see(2, true)
    await drawAll()
    expect(document.activeElement).toBe(stack.page(2))
    // (read a task after the focus has moved)
    clock.tick(0)
    expect(told()).toEqual([null, 'true', false])
  })
})
