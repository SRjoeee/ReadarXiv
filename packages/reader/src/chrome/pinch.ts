// Pinch zoom (the reader's design, §6.8): over the pages, a trackpad's pinch (a wheel event with Ctrl held) and two fingers on a
// touch screen (zoom-gesture.ts readTouchZoom) zoom both sides together through one path — PDF.js scales them by CSS while the
// gesture moves and draws them once, after it stops. A trackpad's small deltas zoom continuously, a mouse notch a tenth, about
// the pointer; two fingers by the ratio of their spread, about the point between them, which carries the point they came down
// over with it (what is under the fingers stays under them). One call per frame, with the frame's steps however small: the view
// carries what PDF.js's rounding to a hundredth leaves of each. ⌘ and Ctrl with − and + zoom by a tenth. The browser's own zoom
// is never the reader's: a zoom wheel's default is prevented over the pages, and every touch's page zoom is refused by the
// reader's `touch-action` (styles.ts), over the pages and the interface alike.
// Only Ctrl makes a wheel a zoom (a pinch, and a mouse's Ctrl-wheel). A wheel with ⌘ held is a scroll and never zooms:
// macOS's screenshot keys (⌘⇧4, ⌘⇧5) hold ⌘ while a scroll or its momentum runs, and the page zoomed under them while ⌘ made
// a wheel a zoom (§6.8); nor is ⌘ with the wheel Chrome's own zoom on macOS
import { type RefObject, useEffect } from 'react'
import { isZoomWheel, readTouchZoom, wheelStep } from '../zoom-gesture.ts'
import type { ReaderController, Side } from './model.ts'

export { wheelStep }

export function usePinch(controller: ReaderController, doc: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = doc.current
    if (!el) return
    const ac = new AbortController()
    let factor = 1,
      origin: [number, number] = [0, 0],
      side: Side = 'left',
      frame = 0
    /** two fingers over a pane: the pane, and the point they were over at the last call, which this frame's carries to `origin` */
    let touch: { side: Side; at: [number, number] } | null = null
    const flush = () => {
      frame = 0
      const t = touch
      if (factor === 1 && !(t && (origin[0] !== t.at[0] || origin[1] !== t.at[1]))) return
      const f = factor
      factor = 1
      if (t) {
        controller.pinch(t.side, f, origin, { from: t.at })
        t.at = origin
      } else controller.pinch(side, f, origin)
    }
    const onWheel = (e: WheelEvent) => {
      if (!isZoomWheel(e)) return
      const pane = (e.target as Element).closest<HTMLElement>('.pane')
      if (!pane) return
      e.preventDefault()
      factor *= Math.exp(-wheelStep(e.deltaY))
      origin = [e.clientX, e.clientY]
      side = pane.dataset.side as Side
      frame ||= requestAnimationFrame(flush)
    }
    readTouchZoom(
      el,
      {
        // (over the pages alone, the pane's scroller: over its pill or its scroll indicator, the pane's own interface, two
        // fingers zoom nothing)
        start(x, y, target) {
          const pages = (target as Element | null)?.closest?.('.viewerContainer')
          const pane = pages?.closest<HTMLElement>('.pane')
          touch = pane ? { side: pane.dataset.side as Side, at: [x, y] } : null
          origin = [x, y]
        },
        change(f, x, y) {
          if (!touch) return
          factor *= f
          origin = [x, y]
          frame ||= requestAnimationFrame(flush)
        },
        // (what its frame still holds is sent at once: the fingers' last step, before another gesture's)
        end() {
          if (frame) {
            cancelAnimationFrame(frame)
            flush()
          }
          touch = null
        },
      },
      ac.signal,
    )
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return
      if (e.key === '=' || e.key === '+') {
        e.preventDefault()
        controller.zoomBy(1.1)
      } else if (e.key === '-') {
        e.preventDefault()
        controller.zoomBy(1 / 1.1)
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false, capture: true })
    document.addEventListener('keydown', onKey)
    return () => {
      ac.abort()
      el.removeEventListener('wheel', onWheel, { capture: true })
      document.removeEventListener('keydown', onKey)
      cancelAnimationFrame(frame)
    }
  }, [controller, doc])
}
