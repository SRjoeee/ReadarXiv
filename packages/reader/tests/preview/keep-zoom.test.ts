// A kept panel's own zoom, its rim and its percentage (preview/keep.ts; the approved prototype's ninth pass): a zoom gesture on a
// kept panel (Ctrl and the wheel, a trackpad's pinch in Chrome; WebKit's gesture events; two fingers) zooms its image
// about the pointer, never the browser's page, both ways about the size it opened at (its default) between its least and its
// most (preview/panel.ts), its image always whole; a drag on its rim (mouse and pen) resizes it, one scale, the opposite corner or
// the opposite edge's midpoint held; the bitmap scaled while the gesture runs, the crop drawn again at the settled scale; the keys
// +, - and 0; the percentage chip at the top-left: live while a zoom runs, then glass (ghost) for 1.2 s and while the size is not
// the default and the pointer is on the panel, awake within 28 px of it (never from the rim) or on the keyboard's focus; a press
// returns the panel to its default. Where the least is the most, a gesture does nothing and no chip shows. Over stand-ins, the
// clock run by hand.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createKeep } from '../../src/preview/keep.ts'
import { KEEP_EDGE, KEEP_TOP, mostScale, PANEL_PAD, SETTLE_MS } from '../../src/preview/panel.ts'
import type { PreviewContent } from '../../src/preview/previews.ts'
import type { Clock } from '../../src/stack/clock.ts'
import { READER_CSS } from '../../src/styles.ts'

/** fingers on `on` as a browser sends them: each touch's pointer events first, then its touch event */
function fingers(on: Element) {
  const at = new Map<number, { x: number; y: number }>()
  const touch = (id: number) => {
    const w = at.get(id) ?? { x: 0, y: 0 }
    return new Touch({ identifier: id, target: on, clientX: w.x, clientY: w.y })
  }
  const send = (pointer: string, type: string, id: number) => {
    const w = at.get(id) ?? { x: 0, y: 0 }
    on.dispatchEvent(
      new PointerEvent(pointer, {
        pointerId: id,
        pointerType: 'touch',
        clientX: w.x,
        clientY: w.y,
        bubbles: true,
        button: 0,
      }),
    )
    const changed = [touch(id)]
    if (type !== 'touchmove' && type !== 'touchstart') at.delete(id)
    on.dispatchEvent(
      new TouchEvent(type, { bubbles: true, touches: [...at.keys()].map(touch), changedTouches: changed }),
    )
  }
  return {
    down: (id: number, x: number, y: number) => {
      at.set(id, { x, y })
      send('pointerdown', 'touchstart', id)
    },
    move: (id: number, x: number, y: number) => {
      at.set(id, { x, y })
      send('pointermove', 'touchmove', id)
    },
    up: (id: number) => send('pointerup', 'touchend', id),
  }
}

function testClock() {
  let now = 0,
    next = 1
  const due = new Map<number, { at: number; f: () => void }>()
  const clock: Clock = {
    now: () => now,
    later: (f, ms) => {
      const id = next++
      due.set(id, { at: now + ms, f })
      return id
    },
    clear: (id) => void due.delete(id),
    frame: (f) => {
      const id = next++
      due.set(id, { at: now + 16, f })
      return id
    },
    cancel: (id) => void due.delete(id),
  }
  /** time passed in 16 ms frames, each due timer and frame run in its turn */
  const pass = async (ms: number) => {
    const end = now + ms
    for (;;) {
      for (let i = 0; i < 4; i++) await Promise.resolve()
      const first = [...due].sort((a, b) => a[1].at - b[1].at)[0]
      if (!first || first[1].at > end) break
      now = Math.max(now, first[1].at)
      due.delete(first[0])
      first[1].f()
    }
    now = end
    for (let i = 0; i < 4; i++) await Promise.resolve()
  }
  return { clock, pass }
}

/** a plain focus given back to a kept panel's link (the previews give their quiet one) */
const focusBack = (el: HTMLElement) => el.focus()
const words = {
  keep: (l: string) => `${l}: keep`,
  close: (l: string) => `Close ${l}`,
  reset: 'Reset size',
  go: 'Go to',
  search: 'S',
  read: 'R',
}
const AREA = { width: 1400, height: 900 }

/** a crop drawn at scale s: its image `w` x `h` CSS px at 100 % */
function cropAt(s: number, w: number, h: number) {
  const crop = document.createElement('div')
  crop.className = 'axt-pv-crop'
  crop.setAttribute('role', 'img')
  crop.dataset.scale = String(s)
  const seg = document.createElement('div')
  seg.className = 'axt-pv-seg'
  seg.style.width = `${Math.ceil(w * s - 1e-9)}px`
  seg.style.height = `${Math.ceil(h * s - 1e-9)}px`
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(w * s - 1e-9)
  canvas.height = Math.ceil(h * s - 1e-9)
  seg.append(canvas)
  crop.append(seg)
  return crop
}

function setUp(
  o: {
    w?: number
    h?: number
    s0?: number
    left?: number
    top?: number
    reduced?: boolean
    /** the reader's window, which a test may resize (default AREA) */
    area?: { width: number; height: number }
  } = {},
) {
  const w = o.w ?? 200,
    h = o.h ?? 100,
    s0 = o.s0 ?? 1
  const area = o.area ?? AREA
  const { clock, pass } = testClock()
  const draw = vi.fn(async (s: number, _signal: AbortSignal) => cropAt(s, w, h))
  const pv = document.createElement('div')
  pv.className = 'axt-pv'
  pv.style.left = `${o.left ?? 100}px`
  pv.style.top = `${o.top ?? 200}px`
  const button = document.createElement('button')
  button.className = 'axt-pv-keep'
  const crop = cropAt(s0, w, h)
  button.append(crop)
  pv.append(button)
  // (the reader's root, which holds the previews' layer)
  const root = document.createElement('div')
  root.className = 'axt-reader'
  root.append(pv)
  document.body.append(root)
  const content: PreviewContent = {
    el: button,
    kind: 'crop',
    label: 'Figure 1',
    described: crop,
    zoom: {
      scale: s0,
      extent: { width: w, height: h },
      segs: 1,
      size: (s) => ({ width: Math.ceil(w * s - 1e-9), height: Math.ceil(h * s - 1e-9) }),
      draw,
    },
  }
  const link = document.createElement('a')
  link.href = '#x'
  document.body.append(link)
  const k = createKeep({ clock, words: () => words, area: () => area, reduced: () => !!o.reduced })
  k.keep(pv, content, link, false, focusBack)
  const kv = () => pv.querySelector<HTMLElement>('.axt-pv-kv')!
  const chip = () => pv.querySelector<HTMLButtonElement>('button.axt-pv-chip')!
  const size = () => ({ width: Number.parseFloat(kv().style.width), height: Number.parseFloat(kv().style.height) })
  const at = () => ({ left: Number.parseFloat(pv.style.left), top: Number.parseFloat(pv.style.top) })
  const wheel = (x: number, y: number, dy = -40, ctrl = true) => {
    const e = new WheelEvent('wheel', { deltaY: dy, clientX: x, clientY: y, bubbles: true, cancelable: true })
    // (happy-dom's WheelEvent has no ctrlKey, clientX or clientY of its own)
    for (const [k2, v] of [
      ['ctrlKey', ctrl],
      ['clientX', x],
      ['clientY', y],
    ] as const)
      Object.defineProperty(e, k2, { value: v })
    kv().dispatchEvent(e)
    return e
  }
  const key = (k2: string, on: Element = pv) =>
    on.dispatchEvent(new KeyboardEvent('keydown', { key: k2, bubbles: true, cancelable: true }))
  const rim = (edge: string) => pv.querySelector<HTMLElement>(`.axt-pv-rim[data-axt-edge="${edge}"]`)!
  /** a pointer's event of `type` (`kind`: mouse, pen, touch) at (x, y) on `on` */
  const point = (on: Element, type: string, x: number, y: number, kind = 'mouse', id = 7) => {
    const e = new PointerEvent(type, {
      pointerId: id,
      pointerType: kind,
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
      button: 0,
    })
    on.dispatchEvent(e)
    return e
  }
  /** a drag on `on` from (500, 500) by (dx, dy), in `steps` moves; `up` false leaves it held */
  const drag = (on: Element, dx: number, dy: number, o: { kind?: string; steps?: number; up?: boolean } = {}) => {
    const steps = o.steps ?? 3
    const down = point(on, 'pointerdown', 500, 500, o.kind)
    for (let i = 1; i <= steps; i++) point(on, 'pointermove', 500 + (dx * i) / steps, 500 + (dy * i) / steps, o.kind)
    if (o.up !== false) point(on, 'pointerup', 500 + dx, 500 + dy, o.kind)
    return down
  }
  /** the panel's box: its place and its image with its padding */
  const box = () => {
    const p = at(),
      s = size()
    return {
      left: p.left,
      top: p.top,
      right: p.left + s.width + 2 * PANEL_PAD,
      bottom: p.top + s.height + 2 * PANEL_PAD,
    }
  }
  return { k, pv, root, kv, chip, size, at, wheel, key, pass, draw, link, rim, point, drag, box }
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('a kept panel’s own zoom', () => {
  it('a Ctrl-wheel on it zooms its image about the pointer, its page kept from the browser, the chip live', async () => {
    const t = setUp()
    // (the image at 110, 210; the pointer 100 px into it across, 50 down)
    const e = t.wheel(210, 260)
    expect(e.defaultPrevented).toBe(true)
    await t.pass(16)
    const f = Math.exp(0.1)
    expect(t.size()).toEqual({ width: Math.ceil(200 * f), height: Math.ceil(100 * f) })
    const s = t.size()
    // (the place rounded to a whole pixel)
    expect(Math.abs(t.at().left - (210 - PANEL_PAD - 100 * (s.width / 200)))).toBeLessThanOrEqual(0.5)
    expect(Math.abs(t.at().top - (260 - PANEL_PAD - 50 * (s.height / 100)))).toBeLessThanOrEqual(0.5)
    expect(t.pv.dataset.axtChip).toBe('live')
    expect(t.chip().textContent).toBe('111%')
    // (the bitmap scaled while the gesture runs, from its drawing's box, 200 x 100, onto the image's; nothing drawn yet)
    expect(t.pv.querySelector<HTMLElement>('.axt-pv-crop')!.style.transform).toBe(
      `scale(${s.width / 200}, ${s.height / 100})`,
    )
    expect(t.draw).not.toHaveBeenCalled()
  })
  it('settled (150 ms with no event), it is drawn again at the settled scale; the chip glass for 1.2 s, then gone', async () => {
    const t = setUp()
    t.wheel(210, 260)
    await t.pass(16)
    await t.pass(150)
    expect(t.draw).toHaveBeenCalledTimes(1)
    expect(t.draw.mock.calls[0]![0]).toBeCloseTo(Math.exp(0.1), 6)
    const crop = t.pv.querySelector<HTMLElement>('.axt-pv-crop')!
    expect(Number(crop.dataset.scale)).toBeCloseTo(Math.exp(0.1), 6)
    expect(crop.style.transform).toBe('')
    expect(t.pv.dataset.axtChip).toBe('ghost')
    await t.pass(1200)
    expect(t.pv.dataset.axtChip).toBe('none')
  })
  it('while a zoom runs, larger or smaller, its drawing is scaled from its own box onto its image’s box, each side by its own ratio, and the crop’s box is its drawing’s whatever holds it (the owner’s look at staging, 2026-12-01: made smaller, its picture over the left part of its box, white beside it)', async () => {
    // (an image whose sides round up to a whole pixel differently at each scale: 201.3 x 97.7 CSS px at 100 %, drawn at 202 x 98)
    const t = setUp({ w: 201.3, h: 97.7 })
    const drawn = { width: 202, height: 98 }
    const factors = () => {
      const m = /^scale\(([\d.]+)(?:, ([\d.]+))?\)$/.exec(
        t.pv.querySelector<HTMLElement>('.axt-pv-crop')!.style.transform,
      )
      return m ? ([Number(m[1]), Number(m[2] ?? m[1])] as const) : null
    }
    // (a trackpad's small deltas: up, then down past the size it opened at, never back on it)
    for (const dy of [-7, 13, 13, 13]) {
      t.wheel(210, 260, dy)
      await t.pass(16)
      const f = factors()
      const to = t.size()
      expect(f, `${dy}: ${t.pv.querySelector<HTMLElement>('.axt-pv-crop')!.style.transform}`).not.toBeNull()
      expect(drawn.width * f![0]).toBeCloseTo(to.width, 6)
      expect(drawn.height * f![1]).toBeCloseTo(to.height, 6)
    }
    // (its box its segments', never the width of the image's box it stands in, which a zoom's transform would scale again)
    expect(READER_CSS).toMatch(/\.axt-reader \.axt-pv-crop \{[^}]*\bwidth: max-content;/)
  })
  it('the drawing it replaced is let go (its canvases emptied)', async () => {
    const t = setUp()
    const old = t.pv.querySelector('canvas')!
    t.wheel(210, 260)
    await t.pass(200)
    expect(old.width).toBe(0)
    expect(t.pv.querySelectorAll('canvas')).toHaveLength(1)
  })
  it('a small crop (its panel under 96 px tall): from the size it opened at, its least, to 300 % (a large room): it stops at each end', async () => {
    const t = setUp({ w: 100, h: 50 })
    for (let i = 0; i < 80; i++) {
      t.wheel(200, 260)
      await t.pass(16)
    }
    expect(t.chip().textContent).toBe('300%')
    expect(t.size()).toEqual({ width: 300, height: 150 })
    for (let i = 0; i < 80; i++) {
      t.wheel(200, 260, 40)
      await t.pass(16)
    }
    expect(t.chip().textContent).toBe('100%')
    expect(t.size()).toEqual({ width: 100, height: 50 })
  })
  it('its most by the window: the panel whole inside the rule, from near each edge', async () => {
    for (const [left, top, x, y] of [
      [10, 60, 30, 80],
      [900, 60, 1300, 80],
      [10, 500, 30, 880],
      [900, 500, 1300, 880],
    ] as const) {
      const t = setUp({ w: 400, h: 300, left, top })
      for (let i = 0; i < 80; i++) {
        t.wheel(x, y)
        await t.pass(16)
      }
      const s = t.size(),
        p = t.at()
      expect(s.height).toBeLessThanOrEqual(AREA.height - KEEP_TOP - KEEP_EDGE - 2 * PANEL_PAD)
      expect(s.height).toBeGreaterThan(AREA.height - KEEP_TOP - KEEP_EDGE - 2 * PANEL_PAD - 3)
      expect(p.left).toBeGreaterThanOrEqual(KEEP_EDGE)
      expect(p.top).toBeGreaterThanOrEqual(KEEP_TOP)
      expect(p.left + s.width + 2 * PANEL_PAD).toBeLessThanOrEqual(AREA.width - KEEP_EDGE)
      expect(p.top + s.height + 2 * PANEL_PAD).toBeLessThanOrEqual(AREA.height - KEEP_EDGE)
      document.body.innerHTML = ''
    }
  })
  it('where the size it opened at is already the most, it grows no more and still goes down', async () => {
    // (its image as wide as the room across: 1400 - 16 - 20, less a pixel; its panel 120 px tall, over the least's 96)
    const t = setUp({ w: 1363, h: 100 })
    const before = t.size()
    const e = t.wheel(300, 260)
    await t.pass(400)
    expect(e.defaultPrevented).toBe(true)
    expect(t.size()).toEqual(before)
    t.key('+')
    await t.pass(400)
    expect(t.size()).toEqual(before)
    t.wheel(300, 260, 40)
    await t.pass(400)
    expect(t.size().width).toBeLessThan(before.width)
  })
  it('where its least is its most (a strip under 96 px that opened at its most), a gesture does nothing, is still kept from the page, and no chip shows', async () => {
    // (its image as wide as the room across, its panel 50 px tall)
    const t = setUp({ w: 1363, h: 30 })
    const before = t.size()
    for (const dy of [-40, 40]) {
      const e = t.wheel(300, 260, dy)
      await t.pass(400)
      expect(e.defaultPrevented).toBe(true)
      expect(t.size()).toEqual(before)
      expect(t.pv.dataset.axtChip).toBe('none')
    }
    for (const k of ['+', '-']) {
      t.key(k)
      await t.pass(400)
      expect(t.size()).toEqual(before)
    }
    expect(t.draw).not.toHaveBeenCalled()
  })
  it('a wheel without Ctrl is no zoom', async () => {
    const t = setUp()
    t.wheel(210, 260, -40, false)
    await t.pass(400)
    expect(t.size()).toEqual({ width: 200, height: 100 })
  })
  it('WebKit’s gesture events zoom it too, their default prevented', async () => {
    const t = setUp()
    const ev = (type: string, scale: number) => {
      const e = new Event(type, { bubbles: true, cancelable: true })
      Object.assign(e, { scale, clientX: 210, clientY: 260 })
      t.kv().dispatchEvent(e)
      return e
    }
    expect(ev('gesturestart', 1).defaultPrevented).toBe(true)
    expect(ev('gesturechange', 1.5).defaultPrevented).toBe(true)
    expect(t.pv.dataset.axtChip).toBe('live')
    expect(t.size().width).toBe(300)
    ev('gestureend', 1.5)
    await t.pass(16)
    expect(t.pv.dataset.axtChip).toBe('ghost')
    expect(t.draw).toHaveBeenCalledTimes(1)
  })
  it('two fingers zoom it, by their spread, about their midpoint (the reader’s one touch reading, zoom-gesture.ts); its drag is let go', async () => {
    const t = setUp()
    const f = fingers(t.kv())
    f.down(1, 150, 250)
    f.down(2, 250, 250)
    expect(t.pv.hasAttribute('data-axt-drag')).toBe(false)
    f.move(2, 300, 250)
    expect(t.size().width).toBe(300)
    expect(t.pv.dataset.axtChip).toBe('live')
    f.up(2)
    await t.pass(16)
    expect(t.pv.dataset.axtChip).toBe('ghost')
  })
  it('a touch device’s gesture events, which mirror its two fingers (iOS sends both), are not read again: the zoom is the fingers’ alone', async () => {
    const t = setUp()
    const f = fingers(t.kv())
    const ev = (type: string, scale: number) => {
      const e = new Event(type, { bubbles: true, cancelable: true })
      Object.assign(e, { scale, clientX: 200, clientY: 250 })
      t.kv().dispatchEvent(e)
      return e.defaultPrevented
    }
    f.down(1, 150, 250)
    f.down(2, 250, 250)
    const prevented = [ev('gesturestart', 1)]
    f.move(2, 300, 250)
    prevented.push(ev('gesturechange', 1.5))
    expect(t.size().width).toBe(300)
    prevented.push(ev('gestureend', 1.5))
    f.up(2)
    f.up(1)
    expect(prevented).toEqual([true, true, true])
  })
})

describe('the keys and the chip', () => {
  it('+ and - step it by the panes’ tenth in 120 ms, 0 returns it to the size it opened at', async () => {
    const t = setUp()
    t.key('+')
    await t.pass(200)
    expect(t.size().width).toBe(220)
    t.key('+')
    await t.pass(200)
    expect(t.size().width).toBe(242)
    t.key('-')
    await t.pass(200)
    expect(t.size().width).toBe(220)
    t.key('0')
    await t.pass(300)
    expect(t.size().width).toBe(200)
  })
  it('the chip: at the top-left, named to reset the size; a Tab stop only while the size is not the opening one', async () => {
    const t = setUp()
    expect(t.chip().getAttribute('aria-label')).toBe('Reset size')
    expect(t.chip().tabIndex).toBe(-1)
    expect(t.chip().getAttribute('aria-hidden')).toBe('true')
    // (before the close, in the panel's order: the chip at the top-left, the × at the top-right)
    const kids = [...t.pv.children]
    expect(kids.indexOf(t.chip())).toBeLessThan(kids.indexOf(t.pv.querySelector('.axt-pv-x')!))
    t.key('+')
    await t.pass(200)
    expect(t.chip().tabIndex).toBe(0)
    expect(t.chip().hasAttribute('aria-hidden')).toBe(false)
  })
  it('on the panel, zoomed: glass; within 28 px of the chip: awake; the pointer gone: none', async () => {
    const t = setUp()
    t.key('+')
    await t.pass(2000)
    expect(t.pv.dataset.axtChip).toBe('none')
    t.pv.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
    expect(t.pv.dataset.axtChip).toBe('ghost')
    vi.spyOn(t.chip(), 'getBoundingClientRect').mockReturnValue({
      left: 106,
      top: 206,
      right: 152,
      bottom: 230,
      width: 46,
      height: 24,
      x: 106,
      y: 206,
      toJSON: () => ({}),
    } as DOMRect)
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 152 + 28, clientY: 218, pointerType: 'mouse' }))
    expect(t.pv.dataset.axtChip).toBe('awake')
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 152 + 29, clientY: 218, pointerType: 'mouse' }))
    expect(t.pv.dataset.axtChip).toBe('ghost')
    t.pv.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }))
    expect(t.pv.dataset.axtChip).toBe('none')
  })
  it('a press on the chip returns it to the size it opened at in 240 ms, then no chip; drawn again at that size', async () => {
    const t = setUp()
    t.key('+')
    await t.pass(400)
    t.pv.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
    t.draw.mockClear()
    t.chip().click()
    await t.pass(120)
    expect(t.size().width).toBeGreaterThan(200)
    expect(t.size().width).toBeLessThan(220)
    await t.pass(200)
    expect(t.size().width).toBe(200)
    expect(t.pv.dataset.axtChip).toBe('none')
    expect(t.draw).toHaveBeenCalledTimes(1)
    expect(t.draw.mock.calls[0]![0]).toBe(1)
  })
  it('under reduced motion the steps and the reset are at once', async () => {
    const t = setUp({ reduced: true })
    t.key('+')
    expect(t.size().width).toBe(220)
    t.key('0')
    expect(t.size().width).toBe(200)
  })
  it('the arrows and a drag move it through the same rule, by its own size', async () => {
    const t = setUp({ w: 400, h: 300, left: 900, top: 300 })
    for (let i = 0; i < 40; i++) t.key('ArrowRight')
    expect(t.at().left).toBe(AREA.width - KEEP_EDGE - 400 - 2 * PANEL_PAD)
  })
})

describe('a kept panel when the reader’s window is resized (the one rule applied again: the drag guide’s re-clamp)', () => {
  const resize = () => window.dispatchEvent(new Event('resize'))
  /** whether the panel at (left, top) with its image `s` stands whole inside the rule in `area` */
  const whole = (p: { left: number; top: number }, s: { width: number; height: number }, area: typeof AREA) =>
    p.left >= KEEP_EDGE &&
    p.top >= KEEP_TOP &&
    p.left + s.width + 2 * PANEL_PAD <= area.width - KEEP_EDGE &&
    p.top + s.height + 2 * PANEL_PAD <= area.height - KEEP_EDGE

  it('the window shrunk: the panel back inside the rule at once, at its size where that still fits', async () => {
    const area = { ...AREA }
    // (its box 220 x 120 at 1,100, 600: whole in 1,400 x 900, past the right and the foot of 1,000 x 700)
    const t = setUp({ area, left: 1100, top: 600 })
    expect(t.at()).toEqual({ left: 1100, top: 600 })
    area.width = 1000
    area.height = 700
    resize()
    expect(t.at()).toEqual({ left: 1000 - KEEP_EDGE - 220, top: 700 - KEEP_EDGE - 120 })
    expect(t.size()).toEqual({ width: 200, height: 100 })
    expect(t.draw).not.toHaveBeenCalled()
  })
  it('zoomed past the smaller window’s most: brought down to it at once (its percentage too), drawn again at it once the window stands, the drawing it replaced let go; a gesture then stops there', async () => {
    const area = { ...AREA }
    const t = setUp({ area })
    for (let i = 0; i < 40; i++) {
      t.wheel(210, 260)
      await t.pass(16)
    }
    await t.pass(400)
    expect(t.size()).toEqual({ width: 600, height: 300 })
    const was = t.kv().querySelector('canvas')!
    expect(was.width).toBeGreaterThan(0)
    t.draw.mockClear()
    // (two steps of a window's drag, 50 ms apart: placed at each, drawn once, SETTLE_MS after the last)
    area.width = 700
    area.height = 600
    resize()
    await t.pass(50)
    area.width = 500
    area.height = 400
    resize()
    const most = mostScale({ floor: 0.76, extent: { width: 200, height: 100 }, segs: 1, area })
    expect(most).toBeLessThan(3)
    const s = { width: Math.ceil(200 * most - 1e-9), height: Math.ceil(100 * most - 1e-9) }
    expect(t.size()).toEqual(s)
    expect(whole(t.at(), s, area)).toBe(true)
    expect(t.chip().textContent).toBe(`${Math.round(most * 100)}%`)
    await t.pass(SETTLE_MS - 20)
    expect(t.draw).not.toHaveBeenCalled()
    await t.pass(60)
    expect(t.draw).toHaveBeenCalledTimes(1)
    expect(t.draw.mock.calls[0]![0]).toBe(most)
    expect(was.width).toBe(0)
    // (its most is the new window's: a gesture past it stops there)
    t.wheel(210, 260)
    await t.pass(400)
    expect(t.size()).toEqual(s)
  })
  it('the window grown back: nothing moves and nothing grows', async () => {
    const area = { ...AREA }
    const t = setUp({ area, left: 1100, top: 600 })
    area.width = 1000
    area.height = 700
    resize()
    const p = t.at(),
      s = t.size()
    area.width = 1400
    area.height = 900
    resize()
    await t.pass(400)
    expect(t.at()).toEqual(p)
    expect(t.size()).toEqual(s)
    expect(t.draw).not.toHaveBeenCalled()
  })
  it('a window smaller than its default: brought down to what fits, under the default, to its least at the lowest, its × always inside the window; grown back, nothing grows, and the chip and 0 offer the default again', async () => {
    const area = { ...AREA }
    // (its image 400 x 300 at 100 %, its box 420 x 320 at 100, 200; its least 76 / 300, where its panel is 96 px tall)
    const t = setUp({ area, w: 400, h: 300 })
    t.pv.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
    area.width = 400
    area.height = 360
    resize()
    const s1 = { width: 363, height: Math.ceil((300 * 363) / 400 - 1e-9) }
    expect(t.size()).toEqual(s1)
    expect(whole(t.at(), s1, area)).toBe(true)
    // (its default as this window allows it: no chip, and 0 has nowhere to go)
    expect(t.pv.dataset.axtChip).toBe('none')
    t.key('0')
    await t.pass(400)
    expect(t.size()).toEqual(s1)
    // (a window under its least: the least, its top-right corner, the ×'s, inside, its top under the toolbar)
    area.width = 120
    area.height = 150
    resize()
    expect(t.size()).toEqual({ width: 102, height: 76 })
    const p = t.at()
    expect(p.left + 102 + 2 * PANEL_PAD - 6).toBeLessThanOrEqual(area.width)
    expect(p.left + 102 + 2 * PANEL_PAD - 6 - 24).toBeGreaterThanOrEqual(0)
    expect(p.top).toBe(KEEP_TOP)
    // (grown back: nothing grows; the chip shows under the default, 0 returns it)
    area.width = 1400
    area.height = 900
    resize()
    await t.pass(400)
    expect(t.size()).toEqual({ width: 102, height: 76 })
    expect(t.pv.dataset.axtChip).toBe('ghost')
    t.key('0')
    await t.pass(400)
    expect(t.size()).toEqual({ width: 400, height: 300 })
  })
  it('closed, it hears no resize: its listener goes with it', async () => {
    const add = vi.spyOn(window, 'addEventListener')
    const t = setUp()
    const call = add.mock.calls.find((c) => c[0] === 'resize')
    const signal = (call?.[2] as AddEventListenerOptions | undefined)?.signal
    expect(signal?.aborted).toBe(false)
    expect(t.k.esc()).toBe(true)
    expect(signal?.aborted).toBe(true)
  })
})

describe('both ways about its default (the approved ninth prototype)', () => {
  // (its image 200 x 100 at 100 %, its default: its least 76 / 100, where its panel is 96 px tall)
  it('a zoom out goes under the size it opened at, down to its least, where its panel’s shorter side is 96 px, and stops there', async () => {
    const t = setUp()
    for (let i = 0; i < 40; i++) {
      t.wheel(210, 260, 40)
      await t.pass(16)
    }
    expect(t.size()).toEqual({ width: 152, height: 76 })
    expect(t.chip().textContent).toBe('76%')
    const b = t.box()
    expect(Math.min(b.right - b.left, b.bottom - b.top)).toBe(96)
  })
  it('settled under its default, drawn again at its smaller size: no more pixels held than shown, the drawing it replaced let go', async () => {
    const t = setUp()
    const old = t.pv.querySelector('canvas')!
    t.wheel(210, 260, 40)
    await t.pass(16)
    await t.pass(200)
    expect(t.draw).toHaveBeenCalledTimes(1)
    expect(t.draw.mock.calls[0]![0]).toBeCloseTo(Math.exp(-0.1), 6)
    const now = [...t.pv.querySelectorAll('canvas')]
    expect(now).toHaveLength(1)
    expect([now[0]!.width, now[0]!.height]).toEqual([t.size().width, t.size().height])
    expect(old.width).toBe(0)
  })
  it('- steps under the default; there the chip shows (glass on the panel, a Tab stop); its press and 0 return the default', async () => {
    const t = setUp()
    t.key('-')
    await t.pass(2000)
    expect(t.size().width).toBe(182)
    expect(t.pv.dataset.axtChip).toBe('none')
    t.pv.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
    expect(t.pv.dataset.axtChip).toBe('ghost')
    expect(t.chip().tabIndex).toBe(0)
    t.chip().click()
    await t.pass(400)
    expect(t.size()).toEqual({ width: 200, height: 100 })
    expect(t.pv.dataset.axtChip).toBe('none')
    t.key('-')
    await t.pass(200)
    t.key('-')
    await t.pass(200)
    expect(t.size().width).toBe(Math.ceil(200 / 1.21 - 1e-9))
    t.key('0')
    await t.pass(400)
    expect(t.size()).toEqual({ width: 200, height: 100 })
  })
  it('WebKit’s gesture and two fingers go under the default too', async () => {
    const t = setUp()
    const ev = (type: string, scale: number) => {
      const e = new Event(type, { bubbles: true, cancelable: true })
      Object.assign(e, { scale, clientX: 210, clientY: 260 })
      t.kv().dispatchEvent(e)
    }
    ev('gesturestart', 1)
    ev('gesturechange', 0.9)
    expect(t.size().width).toBe(180)
    ev('gestureend', 0.9)
    await t.pass(400)
    const f = fingers(t.kv())
    f.down(1, 150, 250)
    f.down(2, 250, 250)
    f.move(2, 240, 250)
    expect(t.size().width).toBe(162)
    f.up(2)
    f.up(1)
  })
  it('the soft stop at the least too: slowed over its last stretch; under reduced motion a plain stop', async () => {
    for (const reduced of [false, true]) {
      const t = setUp({ reduced })
      // (three notches out from 100 %, e^-0.3 = 74 % asked, past the least's 76 %: the third slowed to 77.6 %, or stopped at 76 %)
      for (let i = 0; i < 3; i++) {
        t.wheel(210, 260, 40)
        await t.pass(16)
      }
      expect(t.size().width).toBe(reduced ? 152 : 156)
      document.body.innerHTML = ''
    }
  })
})

describe('its rim: a drag on its border resizes it (the approved ninth prototype)', () => {
  it('eight zones (four edges, four corners), hidden from assistive technology', () => {
    const t = setUp()
    const rims = [...t.pv.querySelectorAll<HTMLElement>('.axt-pv-rim')]
    expect(rims.map((r) => r.dataset.axtEdge).sort()).toEqual(['e', 'n', 'ne', 'nw', 's', 'se', 'sw', 'w'])
    for (const r of rims) expect(r.getAttribute('aria-hidden')).toBe('true')
  })
  // (the panel at 100, 200: its box 220 x 120, 320 x 320 its bottom-right; its image 200 x 100 at 100 %. A corner dragged by 44
  // across and 10 down asks 1.22 and 1.1: the larger, 1.22, an image of 244 x 122, a box of 264 x 142)
  type B = ReturnType<ReturnType<typeof setUp>['box']>
  const CORNERS: [string, number, number, (b: B) => [number, number]][] = [
    ['se', 44, 10, (b) => [b.left, b.top]],
    ['nw', -44, -10, (b) => [b.right, b.bottom]],
    ['ne', 44, -10, (b) => [b.left, b.bottom]],
    ['sw', -44, 10, (b) => [b.right, b.top]],
  ]
  for (const [edge, dx, dy, fixed] of CORNERS)
    it(`a drag on the ${edge} corner: the larger of its two proportional changes, the opposite corner held to a pixel, the proportions kept`, () => {
      const t = setUp()
      const before = fixed(t.box())
      const down = t.drag(t.rim(edge), dx, dy)
      expect(down.defaultPrevented).toBe(true)
      expect(t.size()).toEqual({ width: 244, height: 122 })
      const after = fixed(t.box())
      expect(Math.abs(after[0] - before[0])).toBeLessThanOrEqual(1)
      expect(Math.abs(after[1] - before[1])).toBeLessThanOrEqual(1)
    })
  // (an edge: the size follows the pointer along its axis; across 44 asks 1.22, down 50 asks 1.5: 300 x 150, a box of 320 x 170)
  const EDGES: [string, number, number, { width: number; height: number }, (b: B) => [number, number]][] = [
    ['e', 44, 30, { width: 244, height: 122 }, (b) => [b.left, (b.top + b.bottom) / 2]],
    ['w', -44, 30, { width: 244, height: 122 }, (b) => [b.right, (b.top + b.bottom) / 2]],
    ['n', 30, -50, { width: 300, height: 150 }, (b) => [(b.left + b.right) / 2, b.bottom]],
    ['s', 30, 50, { width: 300, height: 150 }, (b) => [(b.left + b.right) / 2, b.top]],
  ]
  for (const [edge, dx, dy, to, fixed] of EDGES)
    it(`a drag on the ${edge} edge: its size follows the pointer along its axis, the opposite edge’s midpoint held to a pixel`, () => {
      const t = setUp()
      const b0 = t.box(),
        before = fixed(b0)
      t.drag(t.rim(edge), dx, dy)
      expect(t.size()).toEqual(to)
      const b1 = t.box(),
        after = fixed(b1)
      expect(Math.abs(after[0] - before[0])).toBeLessThanOrEqual(1)
      expect(Math.abs(after[1] - before[1])).toBeLessThanOrEqual(1)
      if (edge === 'e' || edge === 'w') expect(b1.right - b1.left - (b0.right - b0.left)).toBe(Math.abs(dx))
      else expect(b1.bottom - b1.top - (b0.bottom - b0.top)).toBe(Math.abs(dy))
    })
  it('clamped to its most and to its least by a drag, the opposite corner held', () => {
    const t = setUp()
    t.drag(t.rim('se'), 3000, 3000)
    expect(t.size()).toEqual({ width: 600, height: 300 })
    expect(t.chip().textContent).toBe('300%')
    expect(t.at()).toEqual({ left: 100, top: 200 })
    t.drag(t.rim('se'), -3000, -3000)
    expect(t.size()).toEqual({ width: 152, height: 76 })
    expect(t.chip().textContent).toBe('76%')
    expect(t.at()).toEqual({ left: 100, top: 200 })
  })
  it('a drag in a band never moves it (across an edge’s axis: nothing); a drag inside it moves it, never resizes it', () => {
    const t = setUp()
    t.drag(t.rim('e'), 0, 80)
    expect(t.at()).toEqual({ left: 100, top: 200 })
    expect(t.size()).toEqual({ width: 200, height: 100 })
    t.drag(t.kv(), 30, 40)
    expect(t.at()).toEqual({ left: 130, top: 240 })
    expect(t.size()).toEqual({ width: 200, height: 100 })
  })
  it('a resize is a zoom: the chip live and the bitmap scaled while it runs; released, drawn again at its size, the chip glass', async () => {
    const t = setUp()
    t.drag(t.rim('se'), 44, 0, { up: false })
    expect(t.pv.dataset.axtChip).toBe('live')
    expect(t.pv.querySelector<HTMLElement>('.axt-pv-crop')!.style.transform).toMatch(/^scale\(1\.22/)
    expect(t.draw).not.toHaveBeenCalled()
    t.point(t.rim('se'), 'pointerup', 544, 500)
    await t.pass(16)
    expect(t.draw).toHaveBeenCalledTimes(1)
    expect(t.draw.mock.calls[0]![0]).toBeCloseTo(1.22, 9)
    expect(t.pv.dataset.axtChip).toBe('ghost')
  })
  it('its cursor held on the reader’s root while it runs; let go on release, and on a lost capture, after which it resizes no more', () => {
    const t = setUp()
    t.drag(t.rim('ne'), 10, -10, { up: false })
    expect(t.root.dataset.axtResizing).toBe('nesw-resize')
    t.point(t.rim('ne'), 'lostpointercapture', 510, 490)
    expect(t.root.dataset.axtResizing).toBeUndefined()
    const s = t.size()
    t.point(t.rim('ne'), 'pointermove', 600, 400)
    expect(t.size()).toEqual(s)
    for (const [edge, cursor] of [
      ['n', 'ns-resize'],
      ['s', 'ns-resize'],
      ['e', 'ew-resize'],
      ['w', 'ew-resize'],
      ['nw', 'nwse-resize'],
      ['se', 'nwse-resize'],
      ['ne', 'nesw-resize'],
      ['sw', 'nesw-resize'],
    ]) {
      t.drag(t.rim(edge!), 4, 4, { up: false })
      expect(t.root.dataset.axtResizing).toBe(cursor)
      t.point(t.rim(edge!), 'pointerup', 504, 504)
      expect(t.root.dataset.axtResizing).toBeUndefined()
    }
  })
  it('not a touch target in this pass: a touch on the rim neither resizes nor moves it, nor does a secondary button; a pen resizes as a mouse does', () => {
    const t = setUp()
    t.drag(t.rim('se'), 44, 10, { kind: 'touch' })
    expect(t.size()).toEqual({ width: 200, height: 100 })
    expect(t.at()).toEqual({ left: 100, top: 200 })
    t.rim('se').dispatchEvent(
      new PointerEvent('pointerdown', {
        pointerId: 3,
        pointerType: 'mouse',
        clientX: 500,
        clientY: 500,
        button: 2,
        bubbles: true,
      }),
    )
    t.point(t.rim('se'), 'pointermove', 544, 510, 'mouse', 3)
    expect(t.size()).toEqual({ width: 200, height: 100 })
    t.point(t.rim('se'), 'pointerup', 544, 510, 'mouse', 3)
    t.drag(t.rim('se'), 44, 10, { kind: 'pen' })
    expect(t.size()).toEqual({ width: 244, height: 122 })
  })
  it('the chip does not wake while the pointer is on the rim beside it', async () => {
    const t = setUp()
    t.key('-')
    await t.pass(2000)
    t.pv.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
    expect(t.pv.dataset.axtChip).toBe('ghost')
    vi.spyOn(t.chip(), 'getBoundingClientRect').mockReturnValue({
      left: 106,
      top: 206,
      right: 152,
      bottom: 230,
      width: 46,
      height: 24,
      x: 106,
      y: 206,
      toJSON: () => ({}),
    } as DOMRect)
    t.point(t.rim('nw'), 'pointermove', 100, 200)
    expect(t.pv.dataset.axtChip).toBe('ghost')
    t.point(t.kv(), 'pointermove', 112, 212)
    expect(t.pv.dataset.axtChip).toBe('awake')
  })
})

describe('the rim’s zones and the controls’ hit areas (the prototype’s values)', () => {
  it('each edge a band 8 px outside and 4 px inside, each corner a 14 px square 10 px outside and 4 px inside, the system’s cursors', () => {
    const rule = (edge: string) =>
      new RegExp(`\\.axt-pv-rim\\[data-axt-edge="${edge}"\\] \\{([^}]*)\\}`).exec(READER_CSS)?.[1] ?? ''
    expect(rule('n')).toBe(' top: -8px; left: 4px; right: 4px; height: 12px; cursor: ns-resize; ')
    expect(rule('s')).toBe(' bottom: -8px; left: 4px; right: 4px; height: 12px; cursor: ns-resize; ')
    expect(rule('e')).toBe(' right: -8px; top: 4px; bottom: 4px; width: 12px; cursor: ew-resize; ')
    expect(rule('w')).toBe(' left: -8px; top: 4px; bottom: 4px; width: 12px; cursor: ew-resize; ')
    expect(rule('nw')).toBe(' top: -10px; left: -10px; width: 14px; height: 14px; cursor: nwse-resize; ')
    expect(rule('se')).toBe(' bottom: -10px; right: -10px; width: 14px; height: 14px; cursor: nwse-resize; ')
    expect(rule('ne')).toBe(' top: -10px; right: -10px; width: 14px; height: 14px; cursor: nesw-resize; ')
    expect(rule('sw')).toBe(' bottom: -10px; left: -10px; width: 14px; height: 14px; cursor: nesw-resize; ')
  })
  it('the close’s and the chip’s hit areas reach 2 px towards the panel’s edges (8 towards its middle), over the rim', () => {
    expect(READER_CSS).toContain('.axt-reader .axt-pv-kept .axt-pv-x::before { inset: -2px -2px -8px -8px; }')
    expect(READER_CSS).toContain('.axt-reader .axt-pv-kept .axt-pv-chip::before { inset: -2px -8px -8px -2px; }')
    expect(READER_CSS).toMatch(/\.axt-pv-rim \{ position: absolute; z-index: 1; \}/)
    expect(READER_CSS).toContain(
      '.axt-reader .axt-pv-kept .axt-pv-x, .axt-reader .axt-pv-kept .axt-pv-chip { z-index: 2; }',
    )
  })
  it('while a resize runs, its cursor over the whole reader', () => {
    for (const c of ['ns-resize', 'ew-resize', 'nwse-resize', 'nesw-resize'])
      expect(READER_CSS).toContain(
        `.axt-reader[data-axt-resizing="${c}"], .axt-reader[data-axt-resizing="${c}"] * { cursor: ${c} !important; }`,
      )
  })
})

describe('the chip’s dress (the prototype’s values, as tokens)', () => {
  it('glass: the surface at 40 % over a 0.5 px blur, digits at 70 % of the ink; awake: the close’s own dress', () => {
    expect(READER_CSS).toMatch(/--axt-pv-glass: 40%;/)
    expect(READER_CSS).toMatch(/--axt-pv-glass-blur: 0\.5px;/)
    expect(READER_CSS).toMatch(/--axt-pv-ghost-ink: 70%;/)
    expect(READER_CSS).toMatch(/--axt-pv-wake: 120ms;/)
    expect(READER_CSS).toMatch(/\.axt-pv-chip \{[^}]*top: 6px; inset-inline-start: 6px;/)
    expect(READER_CSS).toMatch(/\[data-axt-chip="awake"\] \.axt-pv-chip \{[^}]*background: var\(--axt-pv-surface\)/)
    expect(READER_CSS).toMatch(/prefers-reduced-motion: reduce\)[^@]*--axt-pv-wake: 0ms/)
  })
  it('the close is not restyled', () => {
    expect(READER_CSS).toContain(
      '.axt-reader .axt-pv-x { position: absolute; top: 6px; inset-inline-end: 6px; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; margin: 0; padding: 0; border: 0; border-radius: 999px; background: var(--axt-pv-surface); box-shadow: var(--axt-pv-shadow); color: var(--axt-pv-ink-2); opacity: 0; transition: opacity 120ms ease-out, color 120ms ease-out; cursor: pointer; }',
    )
  })
})
