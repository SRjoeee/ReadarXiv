// The touch zoom's reading (zoom-gesture.ts readTouchZoom, the reader's design §6.8): two fingers that came down over an
// element read as a zoom, their spread's change a factor about their midpoint; any other number of fingers is no zoom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DOUBLE_TAP, readDoubleTap, readTouchZoom } from '../src/zoom-gesture.ts'

afterEach(() => {
  document.body.innerHTML = ''
})

/** an element read for a touch zoom and another beside it; `send` dispatches a touch event as a browser sends it: `down` the
 *  fingers on the surface after it (by id: [x, y, the element it came down on]), `changed` those the event is about */
function setUp() {
  const el = document.createElement('div'),
    other = document.createElement('div')
  document.body.append(el, other)
  const start = vi.fn(),
    change = vi.fn(),
    end = vi.fn()
  const ac = new AbortController()
  const add = vi.spyOn(el, 'addEventListener')
  readTouchZoom(el, { start, change, end }, ac.signal)
  const where = new Map<number, { x: number; y: number; on: HTMLElement }>()
  const touch = (id: number) => {
    const w = where.get(id) as { x: number; y: number; on: HTMLElement }
    return new Touch({ identifier: id, target: w.on, clientX: w.x, clientY: w.y })
  }
  const send = (type: string, changed: number[], on: HTMLElement) => {
    const e = new TouchEvent(type, {
      bubbles: true,
      cancelable: true,
      touches: [...where.keys()].map(touch),
      changedTouches: changed.map((id) => (where.has(id) ? touch(id) : new Touch({ identifier: id, target: on }))),
    })
    on.dispatchEvent(e)
    return e
  }
  const down = (id: number, x: number, y: number, on: HTMLElement = el) => {
    where.set(id, { x, y, on })
    return send('touchstart', [id], on)
  }
  const move = (moves: Record<number, [number, number]>) => {
    for (const [id, [x, y]] of Object.entries(moves)) Object.assign(where.get(Number(id)) ?? {}, { x, y })
    const first = where.get(Number(Object.keys(moves)[0]))
    return send('touchmove', Object.keys(moves).map(Number), first?.on ?? el)
  }
  const up = (id: number, type = 'touchend') => {
    const on = where.get(id)?.on ?? el
    where.delete(id)
    return send(type, [id], on)
  }
  return { el, other, start, change, end, down, move, up, add, ac, where }
}

describe('readTouchZoom: two fingers, their spread and their midpoint', () => {
  it('reads the factor of the spread and the point between the fingers, from the point they came down about', () => {
    const t = setUp()
    t.down(1, 100, 100)
    expect(t.start).not.toHaveBeenCalled()
    t.down(2, 200, 100)
    // (begun where the two came down: their midpoint, and the element the first came down on)
    expect(t.start).toHaveBeenCalledTimes(1)
    expect(t.start.mock.calls[0]?.slice(0, 2)).toEqual([150, 100])
    expect(t.start.mock.calls[0]?.[2]).toBe(t.el)
    // (100 px apart to 140: a factor of 1.4, about their midpoint now)
    t.move({ 1: [90, 110], 2: [230, 110] })
    expect(t.change).toHaveBeenCalledTimes(1)
    const [f, x, y] = t.change.mock.calls[0] as [number, number, number]
    expect(f).toBeCloseTo(1.4, 9)
    expect([x, y]).toEqual([160, 110])
  })

  it("each move's factor is its own step: their product is the fingers' ratio from where they came down", () => {
    const t = setUp()
    t.down(1, 100, 300)
    t.down(2, 160, 300)
    for (const half of [40, 55, 70, 90, 120]) t.move({ 1: [130 - half, 300], 2: [130 + half, 300] })
    const product = t.change.mock.calls.reduce((a, c) => a * (c[0] as number), 1)
    expect(product).toBeCloseTo(240 / 60, 9)
    // (a pinch in: under one)
    t.move({ 1: [120, 300], 2: [140, 300] })
    expect(t.change.mock.calls.at(-1)?.[0]).toBeCloseTo(20 / 240, 9)
  })

  it('a finger lifted ends it, once; the one left on reads nothing; two down again begin another', () => {
    const t = setUp()
    t.down(1, 100, 100)
    t.down(2, 200, 100)
    t.move({ 2: [220, 100] })
    t.up(2)
    expect(t.end).toHaveBeenCalledTimes(1)
    t.move({ 1: [80, 140] })
    t.move({ 1: [60, 180] })
    expect(t.change).toHaveBeenCalledTimes(1)
    expect(t.end).toHaveBeenCalledTimes(1)
    t.down(3, 160, 180)
    expect(t.start).toHaveBeenCalledTimes(2)
    expect(t.start.mock.calls[1]?.slice(0, 2)).toEqual([110, 180])
  })

  it('a third finger ends it: three fingers are no zoom, and the two left after it lifts begin another', () => {
    const t = setUp()
    t.down(1, 100, 100)
    t.down(2, 200, 100)
    t.move({ 2: [210, 100] })
    t.down(3, 150, 200)
    expect(t.end).toHaveBeenCalledTimes(1)
    t.move({ 1: [50, 100], 2: [260, 100] })
    expect(t.change).toHaveBeenCalledTimes(1)
    t.up(3)
    expect(t.start).toHaveBeenCalledTimes(2)
    t.move({ 2: [310, 100] })
    expect(t.change).toHaveBeenCalledTimes(2)
    expect(t.change.mock.calls[1]?.[0]).toBeCloseTo(260 / 210, 9)
  })

  it('a touch cancelled ends it', () => {
    const t = setUp()
    t.down(1, 100, 100)
    t.down(2, 200, 100)
    t.up(1, 'touchcancel')
    expect(t.end).toHaveBeenCalledTimes(1)
  })

  it("a finger that came down elsewhere is not the element's: one there and one here are no zoom", () => {
    const t = setUp()
    t.down(1, 100, 100, t.other)
    t.down(2, 200, 100)
    t.move({ 1: [50, 100], 2: [260, 100] })
    expect(t.start).not.toHaveBeenCalled()
    expect(t.change).not.toHaveBeenCalled()
  })

  it("from the second finger down until they lift the gesture is the reader's alone: its touchmove blocking and its default prevented, added at the second finger and gone at the lift; every other listener passive, so that a finger's scroll meets nothing that may block it", () => {
    const t = setUp()
    const moves = () => t.add.mock.calls.filter((c) => c[0] === 'touchmove')
    expect(moves().length).toBe(0)
    t.down(1, 100, 100)
    // (one finger: the browser's, nothing listened for its moves)
    expect(t.move({ 1: [100, 60] }).defaultPrevented).toBe(false)
    expect(moves().length).toBe(0)
    t.down(2, 200, 100)
    expect(moves().length).toBe(1)
    expect((moves()[0]?.[2] as AddEventListenerOptions | undefined)?.passive).toBe(false)
    for (const [type, , o] of t.add.mock.calls)
      if (type !== 'touchmove') expect((o as AddEventListenerOptions).passive).toBe(true)
    // (two fingers: each move the reader's, the browser scrolls and zooms nothing meanwhile)
    expect(t.move({ 2: [220, 100] }).defaultPrevented).toBe(true)
    // (lifted: its touchmove's listener is gone, a finger's move after it reaches no reading and is the browser's again)
    t.up(2)
    expect(t.move({ 1: [100, 20] }).defaultPrevented).toBe(false)
    expect(t.change).toHaveBeenCalledTimes(1)
  })

  it('two fingers its start does not take (false) are not read: no listener for their moves, nothing prevented, no end', () => {
    const t = setUp()
    t.start.mockReturnValue(false)
    t.down(1, 100, 100)
    t.down(2, 200, 100)
    expect(t.start).toHaveBeenCalledTimes(1)
    expect(t.add.mock.calls.filter((c) => c[0] === 'touchmove').length).toBe(0)
    expect(t.move({ 2: [260, 100] }).defaultPrevented).toBe(false)
    t.up(2)
    expect(t.change).not.toHaveBeenCalled()
    expect(t.end).not.toHaveBeenCalled()
    // (two down again: asked again)
    t.start.mockReturnValue(undefined)
    t.down(3, 150, 100)
    expect(t.start).toHaveBeenCalledTimes(2)
  })

  it("the element the fingers came down on taken out of the document while they zoom: its moves, the blocking one's prevented default and its end still read, from the element itself (Touch.target holds it for the touch's life)", () => {
    const t = setUp()
    const page = document.createElement('span')
    t.el.append(page)
    t.down(1, 100, 100, page)
    t.down(2, 200, 100, page)
    expect(t.start).toHaveBeenCalledTimes(1)
    // (the page laid again under the fingers: the element they came down on gone, its events no longer reaching any ancestor)
    page.remove()
    expect(t.move({ 1: [80, 100], 2: [240, 100] }).defaultPrevented).toBe(true)
    expect(t.change).toHaveBeenCalledTimes(1)
    expect(t.change.mock.calls[0]?.[0]).toBeCloseTo(160 / 100, 9)
    t.up(2)
    expect(t.end).toHaveBeenCalledTimes(1)
  })

  it("a finger the platform no longer lists has lifted, its end heard or not: a touch coming down elsewhere with the fingers' list ends the zoom", () => {
    const t = setUp()
    t.down(1, 100, 100)
    t.down(2, 200, 100)
    t.move({ 2: [220, 100] })
    // (both lifted with no end heard; a new finger down on another element, the platform's list holding it alone)
    t.where.clear()
    t.down(7, 50, 50, t.other)
    expect(t.end).toHaveBeenCalledTimes(1)
    expect(t.start).toHaveBeenCalledTimes(1)
  })

  it("a pinch ended leaves nothing on the reading's own signal: what it added there goes with its end", () => {
    const t = setUp()
    const add = vi.spyOn(t.ac.signal, 'addEventListener')
    for (let k = 0; k < 3; k++) {
      t.down(1, 100, 100)
      t.down(2, 200, 100)
      t.move({ 2: [220, 100] })
      t.up(2)
      t.up(1)
    }
    expect(t.end).toHaveBeenCalledTimes(3)
    const kept = add.mock.calls.filter(
      ([type, , o]) => type === 'abort' && !(typeof o === 'object' && o?.signal?.aborted),
    )
    expect(kept).toEqual([])
  })

  it('its signal takes every listener away', () => {
    const t = setUp()
    t.ac.abort()
    t.down(1, 100, 100)
    t.down(2, 200, 100)
    t.move({ 2: [260, 100] })
    expect(t.start).not.toHaveBeenCalled()
    expect(t.change).not.toHaveBeenCalled()
  })
})

/** an element read for a double tap; `tap` sends one finger down at (x, y) at time `at` and lifted `held` ms later at (x + dx,
 *  y + dy), each touch event with the time a browser stamps on it */
function tapSetUp() {
  const el = document.createElement('div'),
    link = document.createElement('a')
  el.append(link)
  document.body.append(el)
  const tapped = vi.fn()
  const ac = new AbortController()
  const add = vi.spyOn(el, 'addEventListener')
  readDoubleTap(el, tapped, ac.signal)
  let id = 0
  const send = (type: string, t: Touch, touches: Touch[], at: number, on: Element) => {
    const e = new TouchEvent(type, { bubbles: true, cancelable: true, touches, changedTouches: [t] })
    Object.defineProperty(e, 'timeStamp', { value: at })
    on.dispatchEvent(e)
  }
  const tap = (x: number, y: number, at: number, o: { held?: number; dx?: number; on?: Element } = {}) => {
    const on = o.on ?? el
    const i = ++id
    const a = new Touch({ identifier: i, target: on, clientX: x, clientY: y })
    send('touchstart', a, [a], at, on)
    const b = new Touch({ identifier: i, target: on, clientX: x + (o.dx ?? 0), clientY: y })
    send('touchend', b, [], at + (o.held ?? 40), on)
  }
  return { el, link, tapped, ac, add, send, tap }
}

describe("readDoubleTap: two taps of one finger, Android's interval and slops", () => {
  it('two taps near each other within the interval: told once, as the second lifts, where it came down, with both taps’ elements', () => {
    const t = tapSetUp()
    t.tap(100, 200, 0)
    expect(t.tapped).not.toHaveBeenCalled()
    t.tap(104, 203, 40 + 150)
    expect(t.tapped).toHaveBeenCalledTimes(1)
    expect(t.tapped.mock.calls[0]?.slice(0, 2)).toEqual([104, 203])
    expect(t.tapped.mock.calls[0]?.[2]).toEqual([t.el, t.el])
    // (a third tap begins another: it is no double tap with the second)
    t.tap(104, 203, 400)
    expect(t.tapped).toHaveBeenCalledTimes(1)
    t.tap(104, 203, 500)
    expect(t.tapped).toHaveBeenCalledTimes(2)
    // (the element each came down on: a link's, as the panes read whether a tap acted)
    t.tap(100, 200, 1000, { on: t.link })
    t.tap(100, 200, 1100)
    expect(t.tapped.mock.calls[2]?.[2]).toEqual([t.link, t.el])
  })

  it('the second coming down later than DOUBLE_TAP.timeout after the first lifted is no double tap', () => {
    const t = tapSetUp()
    t.tap(100, 200, 0)
    t.tap(100, 200, 40 + DOUBLE_TAP.timeout + 1)
    expect(t.tapped).not.toHaveBeenCalled()
    t.tap(100, 200, 40 + DOUBLE_TAP.timeout + 1 + 40 + DOUBLE_TAP.timeout)
    expect(t.tapped).toHaveBeenCalledTimes(1)
  })

  it('the second farther than DOUBLE_TAP.slop from the first is no double tap', () => {
    const t = tapSetUp()
    t.tap(100, 200, 0)
    t.tap(100 + DOUBLE_TAP.slop + 1, 200, 100)
    expect(t.tapped).not.toHaveBeenCalled()
  })

  it('a finger that travelled more than DOUBLE_TAP.touchSlop is no tap (a scroll), first or second', () => {
    const t = tapSetUp()
    t.tap(100, 200, 0, { dx: DOUBLE_TAP.touchSlop + 1 })
    t.tap(100, 200, 100)
    expect(t.tapped).not.toHaveBeenCalled()
    t.tap(100, 200, 200, { dx: DOUBLE_TAP.touchSlop + 1 })
    expect(t.tapped).not.toHaveBeenCalled()
  })

  it('a second finger down, or a touch cancelled, ends both taps', () => {
    const t = tapSetUp()
    t.tap(100, 200, 0)
    const a = new Touch({ identifier: 50, target: t.el, clientX: 100, clientY: 200 }),
      b = new Touch({ identifier: 51, target: t.el, clientX: 160, clientY: 200 })
    t.send('touchstart', a, [a], 100, t.el)
    t.send('touchstart', b, [a, b], 110, t.el)
    t.send('touchend', b, [a], 140, t.el)
    t.send('touchend', a, [], 150, t.el)
    expect(t.tapped).not.toHaveBeenCalled()
    t.tap(100, 200, 400)
    const c = new Touch({ identifier: 52, target: t.el, clientX: 100, clientY: 200 })
    t.send('touchstart', c, [c], 500, t.el)
    t.send('touchcancel', c, [], 520, t.el)
    expect(t.tapped).not.toHaveBeenCalled()
  })

  it("a tap whose element is taken out of the document between its finger's down and up still counts: its lift read on the element itself", () => {
    const t = tapSetUp()
    const word = document.createElement('span')
    t.el.append(word)
    const a = new Touch({ identifier: 41, target: word, clientX: 100, clientY: 100 })
    t.send('touchstart', a, [a], 1000, word)
    word.remove()
    t.send('touchend', a, [], 1040, word)
    t.tap(102, 101, 1150)
    expect(t.tapped).toHaveBeenCalledTimes(1)
  })

  it('every listener passive, none for touchmove; its signal takes them away', () => {
    const t = tapSetUp()
    expect(t.add.mock.calls.some((c) => c[0] === 'touchmove')).toBe(false)
    for (const [, , o] of t.add.mock.calls) expect((o as AddEventListenerOptions).passive).toBe(true)
    t.ac.abort()
    t.tap(100, 200, 0)
    t.tap(100, 200, 100)
    expect(t.tapped).not.toHaveBeenCalled()
  })
})
