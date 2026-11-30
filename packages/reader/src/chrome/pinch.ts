// Pinch zoom (the reader's design, §6.8): over the pages, a trackpad's pinch (a wheel event with Ctrl held) zooms both sides
// together through the panes' one preview — one transform on each pane's pages while the wheels come, the pages drawn once after
// they stop. A trackpad's small deltas zoom continuously, a mouse notch a tenth, about the pointer. One call per frame, with the
// frame's steps however small: the view carries what PDF.js's rounding to a hundredth leaves of each. ⌘ and Ctrl with − and +
// zoom by a tenth. Two fingers on a touch screen are not the chrome's: the panes read them over the pages themselves (panes.ts),
// one preview from the second finger down and one commit as they lift, so that nothing of the chrome runs while they move. The
// browser's own zoom is never the reader's: a zoom wheel's default is prevented over the pages, and every touch's page zoom is
// refused by the reader's `touch-action` (styles.ts), over the pages and the interface alike.
// Only Ctrl makes a wheel a zoom (a pinch, and a mouse's Ctrl-wheel). A wheel with ⌘ held is a scroll and never zooms:
// macOS's screenshot keys (⌘⇧4, ⌘⇧5) hold ⌘ while a scroll or its momentum runs, and the page zoomed under them while ⌘ made
// a wheel a zoom (§6.8); nor is ⌘ with the wheel Chrome's own zoom on macOS
import { type RefObject, useEffect } from 'react'
import { isZoomWheel, wheelStep } from '../zoom-gesture.ts'
import type { ReaderController, Side } from './model.ts'

export { wheelStep }

export function usePinch(controller: ReaderController, doc: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = doc.current
    if (!el) return
    let factor = 1,
      origin: [number, number] = [0, 0],
      side: Side = 'left',
      frame = 0
    const flush = () => {
      frame = 0
      if (factor === 1) return
      const f = factor
      factor = 1
      controller.pinch(side, f, origin)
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
      el.removeEventListener('wheel', onWheel, { capture: true })
      document.removeEventListener('keydown', onKey)
      cancelAnimationFrame(frame)
    }
  }, [controller, doc])
}
