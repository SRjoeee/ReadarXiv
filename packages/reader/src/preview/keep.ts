// A crop kept on screen (PDF-READER §20.7): a click or Enter on a
// figure's, a table's, a display's, a section's or a note's preview keeps it where it stands, the same cut at the same size.
// Keeping is felt, not explained: it starts lifted and settles in the capsules' tempo, then
// looks like any preview. It moves by a drag anywhere on it (grabbed, lifted in the hand) and by the arrows while it has the
// focus (KEEP_STEP), through the one rule for where it may be (panel.ts placeKept), which a resize of the reader's window
// applies again (its size brought down to the new window's most where it is past it). Its close is a round ×, shown on hover and
// on the keyboard's focus, never on the focus a drag leaves (the sheet's rule). Esc closes the topmost thing (the preview first:
// previews.ts), the focus back to the link it came from. One at a time: keeping another replaces it. To assistive technology a
// dialog named by its label, its × named to close it (UI.md S-R-32).
// Its own zoom (docs/PDF-READER.md §20.7): a zoom gesture on it (zoom-gesture.ts: Ctrl
// and the wheel, a trackpad's pinch in Chrome; WebKit's gesture events; two fingers, read as the panes read them) zooms its image about the pointer,
// never the browser's page, both ways about the size it opened at (its default), between its least and its most (panel.ts
// leastScale, mostScale), the image always whole; the keys + and - by the panes' tenth, 0 back to the default. Its rim resizes
// it: a drag (mouse or pen, the primary button: not a touch target) on a band straddling an edge, or on a square at a corner,
// scales its image by the change the pointer asks along that axis (a corner: the larger of the two), the opposite corner held
// or the opposite edge's midpoint, within the same bounds, through the one rule; the system's resize cursor its only affordance,
// held over the whole reader while the drag runs (`data-axt-resizing` on the reader's root). While a gesture or a resize runs
// its drawing is scaled from its own box onto its image's (a transform, on the compositor: its picture whole at every frame,
// made smaller as made larger); settled, the crop is drawn again at that scale (the content's own
// `zoom.draw`: the left's arXiv drawing, the right's page through the stack's one read, its box drawn anew at the device's
// pixels past the pane's own; never more pixels than the size shown), swapped in with one replaceChildren in the box the bitmap
// was scaled in, and the drawing it replaces is let go. Its percentage (UI.md S-R-34, the chip) at the top-left, opposite the ×:
// `data-axt-chip` none | live (a zoom running: digits at full ink, no pointer events) | ghost (glass: for CHIP_AFTER_MS after a
// zoom, and while the size is not the default and the pointer or the keyboard's focus is on the panel) | awake (the pointer
// within WAKE_PX of it, never from the rim, or the keyboard on it: the ×'s own dress, pressable); a press returns it to the
// default in RESET_MS. A window too small for the default holds it at its most, which is its default there. Where the least is
// the most a gesture does nothing and no chip shows.
import type { Clock } from '../stack/clock.ts'
import { isZoomWheel, readGestureZoom, readTouchZoom, zoomFactor } from '../zoom-gesture.ts'
import {
  CHIP_AFTER_MS,
  ease,
  INERT,
  KEEP_STEP,
  KEPT_STEP,
  leastScale,
  mostScale,
  PANEL_PAD,
  placeKept,
  RESET_MS,
  resizeAbout,
  rimScale,
  SETTLE_MS,
  type Size,
  STEP_MS,
  softScale,
  WAKE_PX,
  zoomAbout,
} from './panel.ts'
import type { KeepHost, PreviewContent, PreviewWords } from './previews.ts'

export { KEEP_EDGE, KEEP_STEP, KEEP_TOP } from './panel.ts'

/** the capsules' tempo out, ms (the reader's §6.6: 160 ms; the element let go just after) */
const OUT_MS = 170

const SVG = 'http://www.w3.org/2000/svg'
/** lucide's X, 13 px in the ×'s 24 */
function xIcon(): SVGSVGElement {
  const s = document.createElementNS(SVG, 'svg')
  s.setAttribute('viewBox', '0 0 24 24')
  s.setAttribute('aria-hidden', 'true')
  for (const d of ['M18 6 6 18', 'm6 6 12 12']) {
    const p = document.createElementNS(SVG, 'path')
    p.setAttribute('d', d)
    s.append(p)
  }
  return s
}

/** a drawing let go: its canvases' pixels released at once, not when the collector comes */
function release(el: Element | null) {
  for (const c of el?.querySelectorAll('canvas') ?? []) {
    c.width = 0
    c.height = 0
  }
}
const pct = (s: number) => `${Math.round(s * 100)}%`
/** the rim's zones (its edges and its corners) and the system's cursor of each [approved, P9 app.js:1190 RIM_CURSOR] */
const RIM: Record<string, string> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
}

type Chip = 'none' | 'live' | 'ghost' | 'awake'
interface Zoom {
  z: NonNullable<PreviewContent['zoom']>
  /** the default (the size it opened at), the least, the most, the scale now, the scale its crop is drawn at */
  s0: number
  min: number
  max: number
  s: number
  drawn: number
  /** a drag on its rim running, and what ends it (the panel closed under it) */
  resizing: boolean
  unrim: (() => void) | null
  kv: HTMLElement
  crop: HTMLElement
  chip: HTMLButtonElement
  /** where it stands now (the window's px, before rounding) */
  left: number
  top: number
  zooming: boolean
  after: boolean
  hover: boolean
  near: boolean
  settleT: number
  chipT: number
  /** the drawing again at the size a resize of the window brought it down to, once the window stands */
  fitT: number
  anim: number
  wheel: { f: number; x: number; y: number; frame: number }
  redraw: AbortController | null
}

export function createKeep(o: {
  clock: Clock
  words(): PreviewWords
  /** the window the one rule keeps it inside (the reader's: the window) */
  area?(): Size
  /** whether motion is reduced (the steps and the reset at once, the soft stop a plain stop) */
  reduced?(): boolean
}): KeepHost {
  const { clock } = o
  const area = o.area ?? (() => ({ width: window.innerWidth, height: window.innerHeight }))
  const reduced = o.reduced ?? (() => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
  let kept: {
    el: HTMLElement
    link: HTMLElement
    /** the focus given back to its link as the previews give it (no preview opened by it) */
    back: (el: HTMLElement) => void
    off: AbortController
    zoom: Zoom | null
  } | null = null

  /** its size now: its image's and its padding where it zooms, else as laid out */
  const sizeOf = (el: HTMLElement, zm: Zoom | null): Size => {
    if (!zm) return { width: el.offsetWidth, height: el.offsetHeight }
    const i = zm.z.size(zm.s)
    return { width: i.width + 2 * PANEL_PAD, height: i.height + 2 * PANEL_PAD }
  }
  /** the one rule applied to a place asked for */
  function put(el: HTMLElement, zm: Zoom | null, left: number, top: number) {
    const p = placeKept({ left, top, ...sizeOf(el, zm) }, area())
    el.style.left = `${Math.round(p.left)}px`
    el.style.top = `${Math.round(p.top)}px`
    if (zm) {
      zm.left = p.left
      zm.top = p.top
    }
  }
  const at = (el: HTMLElement) => ({
    left: Number.parseFloat(el.style.left) || el.offsetLeft,
    top: Number.parseFloat(el.style.top) || el.offsetTop,
  })

  // ---------------------------------------------------------------- the zoom
  const inert = (zm: Zoom) => zm.max <= zm.min * INERT
  /** its default as the window allows it: the size it opened at, or its most where a smaller window holds less */
  const home = (zm: Zoom) => Math.min(zm.s0, zm.max)
  const zoomed = (zm: Zoom) => Math.abs(zm.s / home(zm) - 1) > INERT - 1
  function chipState(el: HTMLElement, zm: Zoom) {
    let kbd = false
    try {
      kbd = el.matches(':focus-visible') || zm.chip.matches(':focus-visible')
    } catch {
      /* a browser that cannot tell: none */
    }
    let s: Chip = 'none'
    if (zm.zooming) s = 'live'
    else if (zm.after || (zoomed(zm) && (zm.hover || kbd)))
      s = zm.near || (kbd && document.activeElement === zm.chip) ? 'awake' : 'ghost'
    if (el.dataset.axtChip !== s) el.dataset.axtChip = s
  }
  /** its image at scale `s2` with the panel asked to stand at (left, top): the bitmap scaled, the place through the one rule. The
   *  drawing is scaled from its own box (its size at the scale it was drawn at: the crop's box is its segments', styles.ts) onto
   *  the image's box, each side by its own ratio, as zoomAbout places it: each side's segments are rounded up to a whole pixel
   *  at each scale, so that one factor would leave a two-part window up to 2 px short at its foot */
  function setAt(el: HTMLElement, zm: Zoom, s2: number, left: number, top: number) {
    const to = zm.z.size(s2),
      from = zm.z.size(zm.drawn)
    zm.s = s2
    zm.kv.style.width = `${to.width}px`
    zm.kv.style.height = `${to.height}px`
    zm.crop.style.transform =
      Math.abs(s2 / zm.drawn - 1) < 1e-9 ? '' : `scale(${to.width / from.width}, ${to.height / from.height})`
    put(el, zm, left, top)
    mark(el, zm)
  }
  /** its percentage now, a Tab stop only away from the default */
  function mark(el: HTMLElement, zm: Zoom) {
    const z = zoomed(zm)
    zm.chip.textContent = pct(zm.s)
    zm.chip.tabIndex = z ? 0 : -1
    if (z) zm.chip.removeAttribute('aria-hidden')
    else zm.chip.setAttribute('aria-hidden', 'true')
    if (!z && document.activeElement === zm.chip) el.focus({ preventScroll: true })
    chipState(el, zm)
  }
  /** its image at scale `s2` about the window's point (x, y) */
  function apply(el: HTMLElement, zm: Zoom, s2: number, x: number, y: number) {
    const p = zoomAbout({ left: zm.left, top: zm.top, pointer: { x, y }, from: zm.z.size(zm.s), to: zm.z.size(s2) })
    setAt(el, zm, s2, p.left, p.top)
  }
  /** the crop drawn again at the scale it settled at; the drawing it replaces let go. Where it cannot be drawn now it keeps the
   *  scaled drawing, and the next settle asks again (nothing remembered) */
  function redraw(zm: Zoom) {
    zm.redraw?.abort()
    zm.redraw = null
    const s = zm.s
    if (Math.abs(s / zm.drawn - 1) < 1e-9) return
    const ac = new AbortController()
    zm.redraw = ac
    zm.z.draw(s, ac.signal).then(
      (crop) => {
        if (ac.signal.aborted || kept?.zoom !== zm || zm.s !== s || !crop) {
          release(crop)
          return
        }
        zm.redraw = null
        const old = zm.crop
        zm.kv.replaceChildren(crop)
        zm.crop = crop
        zm.drawn = s
        release(old)
      },
      () => {},
    )
  }
  function begin(el: HTMLElement, zm: Zoom) {
    if (!zm.zooming) {
      clock.cancel(zm.anim)
      zm.anim = 0
      zm.redraw?.abort()
      zm.redraw = null
    }
    clock.clear(zm.settleT)
    clock.clear(zm.chipT)
    zm.zooming = true
    zm.after = false
    chipState(el, zm)
  }
  function end(el: HTMLElement, zm: Zoom) {
    zm.zooming = false
    zm.after = true
    chipState(el, zm)
    clock.clear(zm.chipT)
    zm.chipT = clock.later(() => {
      zm.after = false
      chipState(el, zm)
    }, CHIP_AFTER_MS)
    redraw(zm)
  }
  const soft = (zm: Zoom, f: number) => softScale({ s: zm.s, f, lo: zm.min, hi: zm.max, reduced: reduced() })
  /** the script's motion to `target` in `ms` about `anchor()` (a point of the window), then drawn again */
  function animate(el: HTMLElement, zm: Zoom, target: number, ms: number, anchor: () => [number, number]) {
    clock.cancel(zm.anim)
    zm.anim = 0
    const from = zm.s
    const done = () => redraw(zm)
    if (Math.abs(target / from - 1) < 1e-9) return done()
    if (reduced() || !ms) {
      apply(el, zm, target, ...anchor())
      return done()
    }
    const t0 = clock.now()
    const tick = () => {
      if (kept?.zoom !== zm) return
      const p = Math.min(1, (clock.now() - t0) / ms)
      const s = p < 1 ? Math.exp(Math.log(from) + (Math.log(target) - Math.log(from)) * ease(p)) : target
      apply(el, zm, s, ...anchor())
      if (p < 1) zm.anim = clock.frame(tick)
      else {
        zm.anim = 0
        done()
      }
    }
    zm.anim = clock.frame(tick)
  }
  /** its image's box on the window: its centre (a key's step), its top-left corner (the chip's return shrinks towards it) */
  const centre = (zm: Zoom): [number, number] => {
    const i = zm.z.size(zm.s)
    return [zm.left + PANEL_PAD + i.width / 2, zm.top + PANEL_PAD + i.height / 2]
  }
  const corner = (zm: Zoom): [number, number] => [zm.left + PANEL_PAD, zm.top + PANEL_PAD]
  function step(el: HTMLElement, zm: Zoom, f: number) {
    if (inert(zm)) return
    const target = Math.min(zm.max, Math.max(zm.min, zm.s * f))
    // (a key's step is a zoom too: the chip live through its motion, then its while)
    begin(el, zm)
    zm.after = false
    clock.clear(zm.settleT)
    zm.settleT = clock.later(() => {
      zm.zooming = false
      zm.after = true
      chipState(el, zm)
      clock.clear(zm.chipT)
      zm.chipT = clock.later(() => {
        zm.after = false
        chipState(el, zm)
      }, CHIP_AFTER_MS)
    }, STEP_MS + 20)
    animate(el, zm, target, reduced() ? 0 : STEP_MS, () => centre(zm))
  }
  function reset(el: HTMLElement, zm: Zoom) {
    clock.clear(zm.chipT)
    zm.after = false
    animate(el, zm, home(zm), reduced() ? 0 : RESET_MS, () => corner(zm))
  }
  /** the reader's window resized: its most the new window's, down to its least (a window smaller than the panel brings it down
   *  to what fits), a size past it brought down to it at once (about its image's top-left corner, as the chip's return shrinks)
   *  and drawn again once the window has stood SETTLE_MS; its place through the one rule (the drag guide's re-clamp after a
   *  viewport change), its × inside. Never grown, never moved where it still fits */
  function refit(el: HTMLElement, zm: Zoom | null) {
    if (zm) {
      zm.max = mostScale({ floor: zm.min, extent: zm.z.extent, segs: zm.z.segs, area: area() })
      if (zm.s > zm.max) {
        clock.cancel(zm.anim)
        zm.anim = 0
        zm.redraw?.abort()
        zm.redraw = null
        apply(el, zm, zm.max, ...corner(zm))
        clock.clear(zm.fitT)
        zm.fitT = clock.later(() => {
          zm.fitT = 0
          if (kept?.zoom === zm && !zm.zooming) redraw(zm)
        }, SETTLE_MS)
        return
      }
    }
    const p = zm ? { left: zm.left, top: zm.top } : at(el)
    put(el, zm, p.left, p.top)
    // (its default as the new window allows it: the chip may now show, or no longer)
    if (zm) mark(el, zm)
  }

  /** a zone of its rim (`edge`: n, s, e, w, nw, ne, sw, se): a drag there resizes it, the pointer captured for the drag */
  function rimOf(el: HTMLElement, zm: Zoom, edge: string, signal: AbortSignal): HTMLElement {
    const rim = document.createElement('div')
    rim.className = 'axt-pv-rim'
    rim.dataset.axtEdge = edge
    rim.setAttribute('aria-hidden', 'true')
    rim.addEventListener(
      'pointerdown',
      (e) => {
        // (mouse and pen, the primary button: the rim is not a touch target in this pass, and a touch on it does nothing)
        if (e.pointerType === 'touch' || e.button !== 0 || zm.resizing) return
        e.preventDefault()
        e.stopPropagation()
        clock.cancel(zm.anim)
        zm.anim = 0
        const img = zm.z.size(zm.s)
        const from = { width: img.width + 2 * PANEL_PAD, height: img.height + 2 * PANEL_PAD }
        const o = { left: zm.left, top: zm.top, s: zm.s, x: e.clientX, y: e.clientY, id: e.pointerId }
        try {
          rim.setPointerCapture(e.pointerId)
        } catch {
          /* a pointer the browser no longer tracks */
        }
        const root = el.closest<HTMLElement>('.axt-reader') ?? document.documentElement
        root.dataset.axtResizing = RIM[edge]
        zm.resizing = true
        let moved = false
        const ac = new AbortController()
        const done = () => {
          ac.abort()
          zm.unrim = null
          zm.resizing = false
          delete root.dataset.axtResizing
        }
        rim.addEventListener(
          'pointermove',
          (ev) => {
            if (ev.pointerId !== o.id) return
            const dx = ev.clientX - o.x,
              dy = ev.clientY - o.y
            if (!moved && Math.hypot(dx, dy) < 1) return
            if (!moved) {
              moved = true
              begin(el, zm)
            }
            const s2 = Math.min(zm.max, Math.max(zm.min, rimScale({ edge, s: o.s, img, dx, dy })))
            const i2 = zm.z.size(s2)
            const to = { width: i2.width + 2 * PANEL_PAD, height: i2.height + 2 * PANEL_PAD }
            const p = resizeAbout({ edge, left: o.left, top: o.top, from, to })
            setAt(el, zm, s2, p.left, p.top)
          },
          { signal: ac.signal },
        )
        const up = (ev: PointerEvent) => {
          if (ev.pointerId !== o.id) return
          done()
          if (moved) end(el, zm)
        }
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
          rim.addEventListener(type, up, { signal: ac.signal })
        zm.unrim = done
      },
      { signal },
    )
    return rim
  }

  /** the zoom of a kept crop: its image in a box of its own size, the chip, the gestures, the keys */
  function zoomOf(el: HTMLElement, content: PreviewContent, signal: AbortSignal): Zoom | null {
    const z = content.zoom
    const crop = el.querySelector<HTMLElement>('.axt-pv-crop')
    if (!z || !crop) return null
    const kv = document.createElement('div')
    kv.className = 'axt-pv-kv'
    crop.replaceWith(kv)
    kv.append(crop)
    const i0 = z.size(z.scale)
    kv.style.width = `${i0.width}px`
    kv.style.height = `${i0.height}px`
    const chip = document.createElement('button')
    chip.type = 'button'
    chip.className = 'axt-pv-chip'
    chip.setAttribute('aria-label', o.words().reset)
    chip.tabIndex = -1
    chip.setAttribute('aria-hidden', 'true')
    chip.textContent = pct(z.scale)
    const p = at(el)
    const zm: Zoom = {
      z,
      s0: z.scale,
      min: leastScale({ s0: z.scale, extent: z.extent }),
      max: mostScale({ floor: z.scale, extent: z.extent, segs: z.segs, area: area() }),
      s: z.scale,
      drawn: z.scale,
      resizing: false,
      unrim: null,
      kv,
      crop,
      chip,
      left: p.left,
      top: p.top,
      zooming: false,
      after: false,
      hover: false,
      near: false,
      settleT: 0,
      chipT: 0,
      fitT: 0,
      anim: 0,
      wheel: { f: 1, x: 0, y: 0, frame: 0 },
      redraw: null,
    }
    try {
      zm.hover = el.matches(':hover')
    } catch {
      /* none */
    }
    const opt = { signal }
    chip.addEventListener('click', () => reset(el, zm), opt)
    chip.addEventListener('focus', () => chipState(el, zm), opt)
    chip.addEventListener('blur', () => chipState(el, zm), opt)
    el.addEventListener('focusin', () => chipState(el, zm), opt)
    el.addEventListener('focusout', () => clock.frame(() => chipState(el, zm)), opt)
    const hover = (on: boolean) => (e: PointerEvent) => {
      if (e.pointerType === 'touch' || zm.hover === on) return
      zm.hover = on
      if (!on) zm.after = false
      chipState(el, zm)
    }
    el.addEventListener('pointerenter', hover(true), opt)
    el.addEventListener('pointermove', hover(true), opt)
    el.addEventListener('pointerleave', hover(false), opt)
    // (the pointer's approach to the chip: within WAKE_PX of its box; on the rim, or while a drag there runs, the pointer is
    // resizing, not reaching for the chip)
    document.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType === 'touch' || kept?.zoom !== zm) return
        const r = chip.getBoundingClientRect()
        const dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right),
          dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom)
        const near =
          Math.hypot(dx, dy) <= WAKE_PX && !zm.resizing && !(e.target as Element | null)?.closest?.('.axt-pv-rim')
        if (near !== zm.near) {
          zm.near = near
          chipState(el, zm)
        }
      },
      { signal, passive: true },
    )
    // (a zoom wheel: one change a frame, its factors gathered; its end SETTLE_MS after its last event)
    el.addEventListener(
      'wheel',
      (e) => {
        if (!isZoomWheel(e)) return
        e.preventDefault()
        if (inert(zm)) return
        begin(el, zm)
        zm.settleT = clock.later(() => end(el, zm), SETTLE_MS)
        const w = zm.wheel
        w.f *= zoomFactor(e)
        w.x = e.clientX
        w.y = e.clientY
        w.frame ||= clock.frame(() => {
          w.frame = 0
          const f = w.f
          w.f = 1
          if (kept?.zoom === zm && Math.abs(f - 1) > 1e-4) apply(el, zm, soft(zm, f), w.x, w.y)
        })
      },
      { passive: false, signal },
    )
    readGestureZoom(
      el,
      {
        start: () => {
          if (!inert(zm)) begin(el, zm)
        },
        change: (f, x, y) => {
          if (!inert(zm)) apply(el, zm, soft(zm, f), x, y)
        },
        end: () => {
          if (!inert(zm)) end(el, zm)
        },
      },
      signal,
    )
    el.append(chip)
    for (const edge of Object.keys(RIM)) el.append(rimOf(el, zm, edge, signal))
    return zm
  }

  function drop(back: boolean) {
    if (!kept) return
    const { el, link, back: focusBack, off, zoom } = kept
    kept = null
    off.abort()
    if (zoom) stop(zoom)
    const hadFocus = el.contains(document.activeElement)
    el.setAttribute('data-axt-out', '')
    o.clock.later(() => {
      el.remove()
      release(el)
    }, OUT_MS)
    if (back && hadFocus && link.isConnected) focusBack(link)
  }
  function stop(zm: Zoom) {
    clock.cancel(zm.anim)
    clock.cancel(zm.wheel.frame)
    clock.clear(zm.settleT)
    clock.clear(zm.chipT)
    clock.clear(zm.fitT)
    zm.redraw?.abort()
    zm.unrim?.()
  }
  return {
    keep(pv, content: PreviewContent, link, byKey, back) {
      drop(false)
      const off = new AbortController()
      const signal = off.signal
      // (the crop out of its keep button: kept, it is the panel's own content)
      const button = pv.querySelector('.axt-pv-keep')
      if (button) button.replaceWith(...button.childNodes)
      pv.classList.add('axt-pv-kept')
      pv.removeAttribute('data-axt-quiet')
      pv.removeAttribute('data-axt-at')
      pv.setAttribute('role', 'dialog')
      pv.setAttribute('aria-label', content.label)
      pv.tabIndex = 0
      pv.dataset.axtChip = 'none'
      const zoom = zoomOf(pv, content, signal)
      const x = document.createElement('button')
      x.type = 'button'
      x.className = 'axt-pv-x'
      x.setAttribute('aria-label', o.words().close(content.label))
      x.append(xIcon())
      x.addEventListener('click', () => drop(true), { signal })
      pv.append(x)
      kept = { el: pv, link, back, off, zoom }
      // (a drag anywhere on it but its controls and its rim: grabbed, lifted in the hand, through the one rule; touch: one finger
      // moves it, two zoom its image by their spread about their midpoint, read as the panes read them: zoom-gesture.ts
      // readTouchZoom)
      let from: { x: number; y: number; left: number; top: number; id: number } | null = null
      let fingers = false
      const capture = (id: number) => {
        try {
          pv.setPointerCapture(id)
        } catch {
          /* a pointer the browser no longer tracks */
        }
      }
      pv.addEventListener(
        'pointerdown',
        (e) => {
          if ((e.target as Element).closest?.('.axt-pv-x, .axt-pv-chip, .axt-pv-rim')) return
          if (e.button !== 0 || fingers) return
          const p = at(pv)
          from = { x: e.clientX, y: e.clientY, left: p.left, top: p.top, id: e.pointerId }
          capture(e.pointerId)
          pv.setAttribute('data-axt-drag', '')
        },
        { signal },
      )
      pv.addEventListener(
        'pointermove',
        (e) => {
          if (from && e.pointerId === from.id)
            put(pv, zoom, from.left + e.clientX - from.x, from.top + e.clientY - from.y)
        },
        { signal },
      )
      // (two fingers: the drag the first began is let go, and the zoom read until either lifts; a control's own touch is none)
      readTouchZoom(
        pv,
        {
          start(_x, _y, target) {
            if ((target as Element | null)?.closest?.('.axt-pv-x, .axt-pv-chip, .axt-pv-rim')) return
            fingers = true
            from = null
            pv.removeAttribute('data-axt-drag')
            if (zoom && !inert(zoom)) begin(pv, zoom)
          },
          change(f, x, y) {
            if (fingers && zoom && !inert(zoom)) apply(pv, zoom, soft(zoom, f), x, y)
          },
          end() {
            if (!fingers) return
            fingers = false
            if (zoom?.zooming) end(pv, zoom)
          },
        },
        signal,
      )
      const endOf = (e: PointerEvent) => {
        if (!from || e.pointerId === from.id) {
          from = null
          pv.removeAttribute('data-axt-drag')
        }
      }
      pv.addEventListener('pointerup', endOf, { signal })
      pv.addEventListener('pointercancel', endOf, { signal })
      pv.addEventListener('lostpointercapture', endOf, { signal })
      pv.addEventListener(
        'keydown',
        (e) => {
          // (+ and - step its image as the toolbar steps the panes; 0 returns it to the size it opened at)
          if (zoom && !e.metaKey && !e.ctrlKey && !e.altKey) {
            const f = e.key === '+' || e.key === '=' ? KEPT_STEP : e.key === '-' || e.key === '_' ? 1 / KEPT_STEP : 0
            if (f) {
              e.preventDefault()
              step(pv, zoom, f)
              return
            }
            if (e.key === '0') {
              e.preventDefault()
              reset(pv, zoom)
              return
            }
          }
          const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
          if (!d || e.target !== pv) return
          e.preventDefault()
          const p = at(pv)
          put(pv, zoom, p.left + d[0]! * KEEP_STEP, p.top + d[1]! * KEEP_STEP)
        },
        { signal },
      )
      // (the reader's window resized: the one rule applied again, in the resize's own turn, before the frame it is drawn in)
      window.addEventListener('resize', () => refit(pv, zoom), { signal })
      if (byKey) pv.focus({ preventScroll: true })
    },
    esc() {
      if (!kept) return false
      drop(true)
      return true
    },
    dispose() {
      if (!kept) return
      const { el, off, zoom } = kept
      kept = null
      off.abort()
      if (zoom) stop(zoom)
      el.remove()
      release(el)
    },
  }
}
