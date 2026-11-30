// A zoom gesture, read once for the whole reader (the reader's design §6.8). A wheel is a zoom where Ctrl is held: a trackpad's
// pinch arrives as one in Chrome and Firefox (and a mouse's Ctrl-wheel is one); a wheel with ⌘ held is a scroll and never a zoom
// (macOS's screenshot keys hold ⌘ while a scroll runs: chrome/pinch.ts). Its factor: a trackpad's small deltas zoom continuously,
// a mouse notch a tenth. WebKit sends a trackpad's pinch as its own gesture events (`gesturestart`, `gesturechange`,
// `gestureend`), which zoom the page unless their default is prevented. Two fingers on a touch screen are read from their touch
// events (readTouchZoom). The panes zoom by these (the wheel through chrome/pinch.ts, two fingers over the pages read by the panes
// themselves, panes.ts); a kept panel by them zooms its own image (preview/keep.ts);
// over any other preview surface (a card, a hover's crop, the sheet) they zoom nothing, and never the browser's page. A double
// tap of one finger is read from touch events too (readDoubleTap): the panes fit the block under it (panes/fit.ts).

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
 *  it; false: not taken, nothing of it read or held), each change (a factor about a point of the window), its end */
export interface ZoomHandlers {
  start(x: number, y: number, target: EventTarget | null): false | undefined
  change(f: number, x: number, y: number): void
  end(): void
}
/** how a touch event reached a reading that follows touches (followTouches): a touch came down on its element (`start`), one
 *  it follows ended or was cancelled (`end`: the event's changedTouches), one it follows is no longer on the surface with no end
 *  heard (`lost`: some later touch event's list of the fingers left it out), or one it follows moved (`move`) */
export type TouchHow = 'start' | 'end' | 'lost' | 'move'
/** a reading of the touches that came down on an element, followed to their end: its touchmoves asked for while `signal` holds
 *  (blocking where `passive` is false), the touches named by `ids` */
export interface FollowedTouches {
  moves(ids: readonly number[], o: { passive: boolean; signal: AbortSignal }): void
}

/**
 * The touches that come down on `el` followed to their end, whatever becomes of the element each came down on (§6.8). A touch's
 * events go to its target, the element it came down on, for the touch's whole life, even once that element has left the
 * document (Touch Events, Touch.target: "even if the touch point has since moved outside the interactive area of that element
 * or even been removed from the document"), where no ancestor hears them: a page laid or drawn again under the fingers (the
 * translation's page over the original's) takes the rest of their gesture, its end included, from every reading on the pane or
 * the document (PDF-READER §6.8). So each touch's end,
 * its cancel and, where asked, its moves are listened for on its own target and on the document (which hears them while the
 * target is in it, and where an engine that will not dispatch to a node out of the document sends them), each event told
 * once; and a touch the platform's own list of the fingers on the surface (any later touch event's `touches`) no longer holds
 * has ended, its end heard or not. `told`: each touchstart that reaches `el` (`start`), and each event of a touch it follows
 * (`end`, `lost`, `move`). Every listener passive but the moves a reading asks blocking
 */
export function followTouches(
  el: HTMLElement,
  told: (e: TouchEvent, how: TouchHow) => void,
  signal: AbortSignal,
): FollowedTouches {
  const doc = el.ownerDocument
  /** the events told, so that one heard on a target and again on the document is told once */
  const seen = new WeakSet<Event>()
  /** each touch followed: the element it came down on */
  const held = new Map<number, EventTarget>()
  /** each element a followed touch came down on: how many it holds, and what takes its listeners away */
  const bound = new Map<EventTarget, { n: number; off: AbortController }>()
  const release = (id: number) => {
    const target = held.get(id)
    if (!target) return
    held.delete(id)
    const b = bound.get(target)
    if (b && --b.n <= 0) {
      b.off.abort()
      bound.delete(target)
    }
  }
  const idsOf = (list: TouchList) => {
    const out = new Set<number>()
    for (let i = 0; i < list.length; i++) out.add((list[i] as Touch).identifier)
    return out
  }
  /** a touch event heard on a target or on the document: told where it is of a touch followed, or where it shows one gone */
  const heard = (e: Event) => {
    if (seen.has(e)) return
    const te = e as TouchEvent
    const ended = e.type === 'touchend' || e.type === 'touchcancel'
    const changed = idsOf(te.changedTouches),
      down = idsOf(te.touches)
    const ours = [...changed].some((id) => held.has(id))
    const gone = [...held.keys()].filter((id) => !down.has(id) && !(ended && changed.has(id)))
    if (!(ours && ended) && !gone.length) return
    seen.add(e)
    if (ended) for (const id of changed) release(id)
    for (const id of gone) release(id)
    told(te, ours && ended ? 'end' : 'lost')
  }
  const hold = (id: number, target: EventTarget) => {
    release(id)
    held.set(id, target)
    let b = bound.get(target)
    if (!b) {
      const off = new AbortController()
      b = { n: 0, off }
      bound.set(target, b)
      for (const type of ['touchend', 'touchcancel'])
        target.addEventListener(type, heard, { passive: true, signal: off.signal })
    }
    b.n++
  }
  el.addEventListener(
    'touchstart',
    (e) => {
      const te = e as TouchEvent
      seen.add(e)
      const down = idsOf(te.touches)
      // (fingers the platform no longer lists, gone with no end heard)
      for (const id of [...held.keys()]) if (!down.has(id)) release(id)
      for (let i = 0; i < te.changedTouches.length; i++) {
        const t = te.changedTouches[i] as Touch
        if (down.has(t.identifier)) hold(t.identifier, t.target ?? e.target ?? el)
      }
      told(te, 'start')
    },
    { passive: true, signal },
  )
  // (the document: every touch's later events while its target is in it, and a start elsewhere that shows a finger gone)
  for (const type of ['touchstart', 'touchend', 'touchcancel'])
    doc.addEventListener(type, heard, { passive: true, signal })
  signal.addEventListener(
    'abort',
    () => {
      for (const b of bound.values()) b.off.abort()
      bound.clear()
      held.clear()
    },
    { once: true },
  )
  return {
    moves(ids, o) {
      const moved = new WeakSet<Event>()
      const on = (e: Event) => {
        if (moved.has(e)) return
        moved.add(e)
        told(e as TouchEvent, 'move')
      }
      const off = new AbortController()
      // (each taken away with the moves' end, so that a pinch ended leaves nothing on the reading's signal)
      o.signal.addEventListener('abort', () => off.abort(), { once: true, signal: off.signal })
      signal.addEventListener('abort', () => off.abort(), { once: true, signal: off.signal })
      const targets = new Set<EventTarget>([doc])
      for (const id of ids) {
        const t = held.get(id)
        if (t) targets.add(t)
      }
      for (const t of targets) t.addEventListener('touchmove', on, { passive: o.passive, signal: off.signal })
    },
  }
}

/** WebKit's gesture events over `el` read as a zoom about the point where the gesture began, their default prevented (the zoom
 *  wheel is read by its owner, which has its own frame and its own end: a wheel has none). A touch screen's WebKit (iOS) sends
 *  them as well for two fingers, which readTouchZoom reads: while a finger that came down on `el` is down they are prevented
 *  and not read, so that the fingers zoom once; a trackpad's come with no finger down */
export function readGestureZoom(el: HTMLElement, h: ZoomHandlers, signal: AbortSignal): void {
  let g: { last: number; x: number; y: number } | null = null
  let fingers = 0
  // (the fingers counted to their end, whatever becomes of the element they came down on: followTouches)
  followTouches(el, (e) => (fingers = e.touches.length), signal)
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
 * anything: Chromium's own touches, a finger that scrolled before the second came down). From the second finger down until they
 * lift the gesture is the reader's alone: its touchmove is listened for blocking from that touchstart on, and each move's
 * default prevented, so that the browser scrolls and zooms nothing meanwhile (the reference viewer's pinch, the open-source
 * EmbedPDF's, holds its fingers so); every other listener is passive and none listens for a touchmove while one finger is down,
 * so that a finger's scroll, momentum and all, meets nothing that may hold it (a blocking touchmove from the first finger made
 * a drag's first move wait on the page: §6.8). The fingers are followed to their end, and their moves heard, on the elements
 * they came down on and on the document, whatever becomes of those elements (followTouches). Fingers `start` does not take
 * (false) are read no further: nothing listened for, nothing prevented. What the browser does with one finger is the element's
 * `touch-action`'s (the reader's: styles.ts)
 */
export function readTouchZoom(el: HTMLElement, h: ZoomHandlers, signal: AbortSignal): void {
  /** the fingers down that came down on the element, in the order they did, with the element each came down on */
  const mine = new Map<number, EventTarget | null>()
  // (the fingers followed to their end, and the gesture's moves heard, whatever becomes of the element they came down on)
  const touches = followTouches(el, (e, how) => (how === 'move' ? move(e) : fingers(e, how)), signal)
  /** the zoom read: its two fingers, their spread at its last move, what takes its touchmove's listener away, whether `start`
   *  took it */
  let g: { a: number; b: number; d: number; off: AbortController; taken: boolean } | null = null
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
    const taken = g.taken
    g.off.abort()
    g = null
    if (taken) h.end()
  }
  const move = (e: TouchEvent) => {
    const t = g && pair(e.touches, g.a, g.b)
    if (!g || !t) return
    if (e.cancelable) e.preventDefault()
    const [ta, tb] = t
    const d = Math.hypot(tb.clientX - ta.clientX, tb.clientY - ta.clientY)
    if (!(d > 0)) return
    const f = g.d > 0 ? d / g.d : 1
    g.d = d
    h.change(f, (ta.clientX + tb.clientX) / 2, (ta.clientY + tb.clientY) / 2)
  }
  const fingers = (te: TouchEvent, how: TouchHow) => {
    const down = new Set<number>()
    for (let i = 0; i < te.touches.length; i++) down.add((te.touches[i] as Touch).identifier)
    for (const id of [...mine.keys()]) if (!down.has(id)) mine.delete(id)
    // (a touchstart that reaches the element is of fingers that came down on it)
    if (how === 'start')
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
    const d = Math.hypot(tb.clientX - ta.clientX, tb.clientY - ta.clientY)
    const taken = h.start((ta.clientX + tb.clientX) / 2, (ta.clientY + tb.clientY) / 2, mine.get(a) ?? null) !== false
    g = { a, b, d, off, taken }
    if (taken) touches.moves([a, b], { passive: false, signal: off.signal })
  }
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

/** a double tap as the platform reads one, Android's values (AOSP frameworks/base/core/java/android/view/ViewConfiguration.java,
 *  in dp, a CSS px of Chrome's): `timeout` DOUBLE_TAP_TIMEOUT, ms from a tap's finger lifted to the next coming down; `slop`
 *  DOUBLE_TAP_SLOP, px between where the two came down; `touchSlop` TOUCH_SLOP, px a tap's finger travels at most */
export const DOUBLE_TAP = { timeout: 300, slop: 100, touchSlop: 8 } as const

/**
 * A double tap of one finger on `el` (§6.8): two taps, each a finger that came down alone and lifted within DOUBLE_TAP.touchSlop of
 * where it came down, the second down within DOUBLE_TAP.timeout of the first lifted and within DOUBLE_TAP.slop of where the first
 * came down (Android's GestureDetector, isConsideredDoubleTap). Told as the second lifts, with where it came down and the element
 * each tap came down on; a third tap begins another. Read from touch events, as the pinch is (readTouchZoom): a `dblclick` comes
 * after two taps in Chromium under the reader's touch-action, and the suites' WebKit and Firefox send none to show that iOS
 * Safari and Firefox for Android do (the reader's design §6.8). Its listeners passive, and none for touchmove: a finger's scroll
 * meets nothing of it. A second finger down ends both taps
 */
export function readDoubleTap(
  el: HTMLElement,
  tapped: (x: number, y: number, on: readonly [EventTarget | null, EventTarget | null]) => void,
  signal: AbortSignal,
): void {
  /** the finger down now, where it came down alone; the last tap, where it came down and when it lifted */
  let down: { id: number; x: number; y: number; at: number; on: EventTarget | null } | null = null,
    last: { x: number; y: number; up: number; on: EventTarget | null } | null = null
  const start = (e: Event) => {
    const te = e as TouchEvent
    const t = te.changedTouches[0]
    if (te.touches.length !== 1 || !t) {
      down = null
      last = null
      return
    }
    down = { id: t.identifier, x: t.clientX, y: t.clientY, at: e.timeStamp, on: t.target }
  }
  const end = (e: Event) => {
    const te = e as TouchEvent
    const d = down
    down = null
    let t: Touch | null = null
    for (let i = 0; i < te.changedTouches.length; i++)
      if ((te.changedTouches[i] as Touch).identifier === d?.id) t = te.changedTouches[i] as Touch
    if (!d || !t || e.type !== 'touchend' || te.touches.length) {
      last = null
      return
    }
    if (Math.hypot(t.clientX - d.x, t.clientY - d.y) > DOUBLE_TAP.touchSlop) {
      last = null
      return
    }
    const l = last
    if (l && d.at - l.up <= DOUBLE_TAP.timeout && Math.hypot(d.x - l.x, d.y - l.y) <= DOUBLE_TAP.slop) {
      last = null
      tapped(d.x, d.y, [l.on, d.on])
      return
    }
    last = { x: d.x, y: d.y, up: e.timeStamp, on: d.on }
  }
  // (each tap's finger followed to its lift, whatever becomes of the element it came down on: followTouches)
  followTouches(el, (e, how) => (how === 'start' ? start(e) : end(e)), signal)
}
