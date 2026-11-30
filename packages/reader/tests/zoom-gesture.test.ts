// The touch zoom's reading (zoom-gesture.ts readTouchZoom, the reader's design §6.8): two fingers that came down over an
// element read as a zoom, their spread's change a factor about their midpoint; any other number of fingers is no zoom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readTouchZoom } from '../src/zoom-gesture.ts'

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
  return { el, other, start, change, end, down, move, up, add, ac }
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

  it("every listener is passive, and no touchmove is listened for but while two fingers are down: a finger's scroll meets nothing that may block it", () => {
    const t = setUp()
    const moves = () => t.add.mock.calls.filter((c) => c[0] === 'touchmove').length
    expect(moves()).toBe(0)
    t.down(1, 100, 100)
    t.move({ 1: [100, 60] })
    expect(moves()).toBe(0)
    t.down(2, 200, 100)
    expect(moves()).toBe(1)
    for (const [, , o] of t.add.mock.calls) expect((o as AddEventListenerOptions).passive).toBe(true)
    // (lifted: its touchmove's listener is gone, a finger's move after it reaches no reading)
    t.up(2)
    t.move({ 1: [100, 20] })
    expect(t.change).not.toHaveBeenCalled()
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
