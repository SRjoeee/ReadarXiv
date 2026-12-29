// PDF.js's page views as pdfjs-dist 6.3.289 has them to the page stack, its observers and its clock: each driven by hand.
import type { Kit } from '../../src/pdfjs/kit.ts'
import type { Clock } from '../../src/stack/clock.ts'

export const INITIAL = 0,
  RUNNING = 1,
  FINISHED = 3

/** a level page's viewport as PDF.js's own is built (`PageViewport`: what is seen of a page is one more of its class), each unit of the
 *  page `userUnit` points: in its size and its places, never in its `scale` */
export class Viewport {
  viewBox: number[]
  userUnit: number
  scale: number
  rotation = 0
  width: number
  height: number
  transform: number[]
  constructor({ viewBox, userUnit = 1, scale }: { viewBox: number[]; userUnit?: number; scale: number }) {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = viewBox
    const k = scale * userUnit
    this.viewBox = viewBox
    this.userUnit = userUnit
    this.scale = scale
    this.width = (x1 - x0) * k
    this.height = (y1 - y0) * k
    this.transform = [k, 0, 0, -k, -x0 * k, y1 * k]
  }
  get rawDims() {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = this.viewBox
    return { pageWidth: x1 - x0, pageHeight: y1 - y0 }
  }
  convertToViewportPoint(x: number, y: number): number[] {
    const [a = 0, , , d = 0, e = 0, f = 0] = this.transform
    return [a * x + e, d * y + f]
  }
  clone({ scale }: { scale: number }): Viewport {
    return new Viewport({ ...this, scale })
  }
}
export const viewportAt = (scale: number, userUnit = 1) => new Viewport({ viewBox: [0, 0, 612, 792], userUnit, scale })

/** a page view as PDF.js 6.3.289's PDFPageView behaves to the stack: draw, update, reset; `painted` the scale its canvas was
 *  drawn whole at (null: no canvas, as after a drawing given up) */
export class PageView {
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
class TextLayerBuilder {
  div = document.createElement('div')
  async render() {}
  cancel() {}
}
export const kit = {
  lib: { setLayerDimensions: () => {}, AnnotationMode: { ENABLE: 1, DISABLE: 0 } },
  viewer: { PDFPageView: PageView, EventBus, TextLayerBuilder },
} as unknown as Kit

/** the browser's IntersectionObservers, told by hand */
export class Observer {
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
export function handClock() {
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
