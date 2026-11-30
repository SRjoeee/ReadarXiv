// A zoom gesture, read once for the whole reader (the reader's design §6.8). A wheel is a zoom where Ctrl is held: a trackpad's
// pinch arrives as one in Chrome and Firefox (and a mouse's Ctrl-wheel is one); a wheel with ⌘ held is a scroll and never a zoom
// (macOS's screenshot keys hold ⌘ while a scroll runs: chrome/pinch.ts). Its factor: a trackpad's small deltas zoom continuously,
// a mouse notch a tenth. WebKit sends a trackpad's pinch as its own gesture events (`gesturestart`, `gesturechange`,
// `gestureend`), which zoom the page unless their default is prevented. Two fingers on a touch screen are read from their touch
// events (readTouchZoom). The panes zoom by these (chrome/pinch.ts); a kept panel by them zooms its own image (preview/keep.ts);
// over any other preview surface (a card, a hover's crop, the sheet) they zoom nothing, and never the browser's page.

/** whether a wheel event is a zoom */
export const isZoomWheel = (e: WheelEvent): boolean => e.ctrlKey
/** a zoom wheel's step in log scale: a trackpad's small deltas continuously, a mouse notch (40 px or more) a tenth */
export const wheelStep = (deltaY: number) => (Math.abs(deltaY) >= 40 ? Math.sign(deltaY) * 0.1 : deltaY * 0.01)
/** the factor a zoom wheel asks for (up the wheel, larger) */
export const zoomFactor = (e: WheelEvent): number => Math.exp(-wheelStep(e.deltaY))

/** a zoom gesture over `el` kept from the browser's page: a zoom wheel's default and WebKit's gesture events' prevented, nothing
 *  else of them done (a touch's pinch is kept by the reader's own `touch-action`, styles.ts) */
export function keepZoomFromPage(el: HTMLElement, signal?: AbortSignal): void {
  el.addEventListener(
    'wheel',
    (e) => {
      if (isZoomWheel(e)) e.preventDefault()
    },
    { passive: false, ...(signal ? { signal } : {}) },
  )
  for (const type of ['gesturestart', 'gesturechange'])
    el.addEventListener(type, (e) => e.preventDefault(), signal ? { signal } : {})
}

/** what a zoom gesture over an element asks of it: its start (the point of the window it began about, and the element under
 *  it), each change (a factor about a point of the window), its end */
export interface ZoomHandlers {
  start(x: number, y: number, target: EventTarget | null): void
  change(f: number, x: number, y: number): void
  end(): void
}
/** WebKit's gesture events over `el` read as a zoom about the point where the gesture began, their default prevented (the zoom
 *  wheel is read by its owner, which has its own frame and its own end: a wheel has none). A touch screen's WebKit (iOS) sends
 *  them as well for two fingers, which readTouchZoom reads: while a finger that came down on `el` is down they are prevented
 *  and not read, so that the fingers zoom once; a trackpad's come with no finger down */
export function readGestureZoom(el: HTMLElement, h: ZoomHandlers, signal: AbortSignal): void {
  let g: { last: number; x: number; y: number } | null = null
  let fingers = 0
  for (const type of ['touchstart', 'touchend', 'touchcancel'])
    el.addEventListener(type, (e) => (fingers = (e as TouchEvent).touches.length), { passive: true, signal })
  type Gesture = Event & { scale?: number; clientX?: number; clientY?: number }
  el.addEventListener(
    'gesturestart',
    (e: Gesture) => {
      e.preventDefault()
      if (fingers) return
      g = { last: 1, x: e.clientX ?? 0, y: e.clientY ?? 0 }
      h.start(g.x, g.y, e.target)
    },
    { signal },
  )
  el.addEventListener(
    'gesturechange',
    (e: Gesture) => {
      e.preventDefault()
      if (!g || !(e.scale && e.scale > 0)) return
      const f = e.scale / g.last
      g.last = e.scale
      h.change(f, g.x, g.y)
    },
    { signal },
  )
  el.addEventListener(
    'gestureend',
    (e: Gesture) => {
      e.preventDefault()
      if (!g) return
      g = null
      h.end()
    },
    { signal },
  )
}

/**
 * Two fingers that came down on `el` read as a zoom (§6.8): begun where they came down (their midpoint, and the element the first
 * came down on), each move a factor, the ratio of their spread to its last, about their midpoint now; ended as either lifts or a
 * third comes down (three fingers are no zoom), begun again as two are down again. Read from touch events, which iOS Safari,
 * Chrome and Firefox for Android all send and none cancels as it pans (a pointer is cancelled once the browser has begun
 * anything: Chromium's own touches, a finger that scrolled before the second came down); every listener passive, and none for
 * touchmove but while two fingers are down, so that a finger's scroll meets nothing that may hold it. What the browser does with
 * the fingers is the element's `touch-action`'s (the reader's: styles.ts): reading them takes nothing from it
 */
export function readTouchZoom(el: HTMLElement, h: ZoomHandlers, signal: AbortSignal): void {
  /** the fingers down that came down on the element, in the order they did, with the element each came down on */
  const mine = new Map<number, EventTarget | null>()
  /** the zoom read: its two fingers, their spread at its last move, and what takes its touchmove's listener away */
  let g: { a: number; b: number; d: number; off: AbortController } | null = null
  const pair = (list: TouchList, a: number, b: number) => {
    let ta: Touch | null = null,
      tb: Touch | null = null
    for (let i = 0; i < list.length; i++) {
      const t = list[i] as Touch
      if (t.identifier === a) ta = t
      else if (t.identifier === b) tb = t
    }
    return ta && tb ? ([ta, tb] as const) : null
  }
  const stop = () => {
    if (!g) return
    g.off.abort()
    g = null
    h.end()
  }
  const move = (e: Event) => {
    const t = g && pair((e as TouchEvent).touches, g.a, g.b)
    if (!g || !t) return
    const [ta, tb] = t
    const d = Math.hypot(tb.clientX - ta.clientX, tb.clientY - ta.clientY)
    if (!(d > 0)) return
    const f = g.d > 0 ? d / g.d : 1
    g.d = d
    h.change(f, (ta.clientX + tb.clientX) / 2, (ta.clientY + tb.clientY) / 2)
  }
  const fingers = (e: Event) => {
    const te = e as TouchEvent
    const down = new Set<number>()
    for (let i = 0; i < te.touches.length; i++) down.add((te.touches[i] as Touch).identifier)
    for (const id of [...mine.keys()]) if (!down.has(id)) mine.delete(id)
    // (a touchstart that reaches the element is of fingers that came down on it)
    if (e.type === 'touchstart')
      for (let i = 0; i < te.changedTouches.length; i++) {
        const t = te.changedTouches[i] as Touch
        if (down.has(t.identifier)) mine.set(t.identifier, t.target)
      }
    if (g && !(mine.size === 2 && mine.has(g.a) && mine.has(g.b))) stop()
    if (g || mine.size !== 2) return
    const [a, b] = [...mine.keys()] as [number, number]
    const t = pair(te.touches, a, b)
    if (!t) return
    const [ta, tb] = t
    const off = new AbortController()
    g = { a, b, d: Math.hypot(tb.clientX - ta.clientX, tb.clientY - ta.clientY), off }
    el.addEventListener('touchmove', move, { passive: true, signal: off.signal })
    h.start((ta.clientX + tb.clientX) / 2, (ta.clientY + tb.clientY) / 2, mine.get(a) ?? null)
  }
  for (const type of ['touchstart', 'touchend', 'touchcancel'])
    el.addEventListener(type, fingers, { passive: true, signal })
  signal.addEventListener(
    'abort',
    () => {
      g?.off.abort()
      g = null
      mine.clear()
    },
    { once: true },
  )
}
