import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReaderController } from '../../src/chrome/model.ts'
import { usePinch, wheelStep } from '../../src/chrome/pinch.ts'
import { mountHook } from '../render-hook.ts'

describe("a pinch (the reader's design, §6.8)", () => {
  it("zooms continuously on a trackpad's small deltas, a tenth for a mouse notch", () => {
    expect(wheelStep(-3)).toBeCloseTo(-0.03)
    expect(wheelStep(100)).toBe(0.1)
    expect(wheelStep(-120)).toBe(-0.1)
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

type Keys = { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }

/** the document area with one pane, the frames the hook asks for run by hand */
async function pinching() {
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  const doc = document.createElement('div')
  const pane = Object.assign(document.createElement('section'), { className: 'pane' })
  pane.dataset.side = 'left'
  doc.append(pane)
  document.body.append(doc)
  const pinch = vi.fn(),
    zoomBy = vi.fn()
  const controller = { pinch, zoomBy } as unknown as ReaderController
  const hook = await mountHook(() => usePinch(controller, { current: doc }))
  // a trackpad's pinch is a wheel with Ctrl held (the keys by default here); happy-dom's WheelEvent leaves the modifier keys
  // out of its init. The event sent, to read whether the hook took it
  const wheel = (deltaY: number, keys: Keys = { ctrlKey: true }) => {
    const e = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })
    for (const k of ['ctrlKey', 'metaKey', 'shiftKey'] as const)
      Object.defineProperty(e, k, { value: keys[k] ?? false })
    pane.dispatchEvent(e)
    return e
  }
  const key = (k: string, keys: Keys) =>
    document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...keys }))
  const frame = () => {
    for (const cb of frames.splice(0)) cb(0)
  }
  return { pinch, zoomBy, wheel, key, frame, hook }
}

describe('usePinch: one call a frame', () => {
  it("sends a frame's steps however small: the view carries what PDF.js's rounding to a hundredth leaves of them (reader-view.mjs pinch)", async () => {
    const { pinch, wheel, frame, hook } = await pinching()
    // 0.2 % a frame: each frame sends its own, none held back (a hold of 0.5 % here still lost a slow pinch at a quarter's
    // scale, where PDF.js rounds any step under 1.9 % to no change)
    for (let i = 0; i < 3; i++) {
      wheel(-0.2)
      frame()
    }
    expect(pinch.mock.calls.map((c) => c[1])).toEqual([0, 1, 2].map(() => expect.closeTo(Math.exp(0.002), 6)))
    await hook.unmount()
  })

  it("a frame's wheels are sent as one step in its frame, and the next frame starts afresh", async () => {
    const { pinch, wheel, frame, hook } = await pinching()
    wheel(-1)
    wheel(-1)
    frame()
    wheel(-1)
    frame()
    expect(pinch.mock.calls.map((c) => c[1])).toEqual([
      expect.closeTo(Math.exp(0.02), 6),
      expect.closeTo(Math.exp(0.01), 6),
    ])
    await hook.unmount()
  })
})

describe('usePinch: only a wheel with Ctrl zooms', () => {
  it("a wheel with ⌘ held scrolls and never zooms: macOS's screenshot keys (⌘⇧4, ⌘⇧5) hold ⌘ while a scroll or its momentum runs (the owner's report, 2026-11-10)", async () => {
    const { pinch, wheel, frame, hook } = await pinching()
    const taken = [{ metaKey: true }, { metaKey: true, shiftKey: true }].map((keys) => wheel(40, keys).defaultPrevented)
    frame()
    expect(taken).toEqual([false, false])
    expect(pinch).not.toHaveBeenCalled()
    await hook.unmount()
  })

  it("a wheel with Ctrl zooms: a trackpad's pinch as Chrome sends it, and a mouse's zoom; ⌘ held beside Ctrl changes nothing", async () => {
    const { pinch, wheel, frame, hook } = await pinching()
    const taken = [{ ctrlKey: true }, { ctrlKey: true, metaKey: true }].map((keys) => {
      const e = wheel(40, keys)
      frame()
      return e.defaultPrevented
    })
    expect(taken).toEqual([true, true])
    expect(pinch.mock.calls.map((c) => c[1])).toEqual([0, 1].map(() => expect.closeTo(Math.exp(-0.1), 6)))
    await hook.unmount()
  })

  it('the keys still zoom: ⌘ or Ctrl with = or + in by a tenth, with − out', async () => {
    const { zoomBy, key, hook } = await pinching()
    key('=', { metaKey: true })
    key('+', { ctrlKey: true })
    key('-', { metaKey: true })
    expect(zoomBy.mock.calls.map((c) => c[0])).toEqual([1.1, 1.1, expect.closeTo(1 / 1.1, 9)])
    await hook.unmount()
  })
})

/** the document area with one pane (its scroller, a page in it, and its pill) and a bar beside it, two fingers sent as a
 *  browser sends them (zoom-gesture.ts reads them) */
async function touching() {
  const t = await pinching()
  const doc = document.querySelector('.pane')?.parentElement as HTMLElement
  const pane = doc.querySelector('.pane') as HTMLElement
  const scroller = Object.assign(document.createElement('div'), { className: 'viewerContainer' })
  const page = document.createElement('div')
  scroller.append(page)
  const pill = Object.assign(document.createElement('div'), { className: 'pill' })
  pane.append(scroller, pill)
  const bar = document.createElement('div')
  doc.append(bar)
  const at = new Map<number, { x: number; y: number; on: HTMLElement }>()
  const send = (type: string, ids: number[], on: HTMLElement) => {
    const touch = (id: number) => {
      const w = at.get(id) ?? { x: 0, y: 0, on }
      return new Touch({ identifier: id, target: w.on, clientX: w.x, clientY: w.y })
    }
    on.dispatchEvent(
      new TouchEvent(type, { bubbles: true, touches: [...at.keys()].map(touch), changedTouches: ids.map(touch) }),
    )
  }
  const down = (id: number, x: number, y: number, on: HTMLElement = page) => {
    at.set(id, { x, y, on })
    send('touchstart', [id], on)
  }
  const move = (id: number, x: number, y: number) => {
    const w = at.get(id) as { x: number; y: number; on: HTMLElement }
    Object.assign(w, { x, y })
    send('touchmove', [id], w.on)
  }
  const up = (id: number) => {
    const on = at.get(id)?.on ?? page
    at.delete(id)
    send('touchend', [id], on)
  }
  return { ...t, down, move, up, bar, pill }
}

describe('usePinch: two fingers over the pages are the reader’s zoom (§6.8)', () => {
  it('one call a frame through the trackpad’s path: the fingers’ ratio, the point between them now, and the point they were over carried there', async () => {
    const { pinch, frame, down, move, hook } = await touching()
    down(1, 100, 200)
    down(2, 200, 200)
    // (two moves in one frame: one call, their product; the point they came down about carried to where they are)
    move(2, 250, 210)
    move(1, 90, 210)
    frame()
    expect(pinch).toHaveBeenCalledTimes(1)
    const [side, f, origin, o] = pinch.mock.calls[0] as [string, number, [number, number], { from: [number, number] }]
    expect(side).toBe('left')
    expect(f).toBeCloseTo(160 / 100, 9)
    expect(origin).toEqual([170, 210])
    expect(o.from).toEqual([150, 200])
    // (the next frame's: from where the last left them)
    move(2, 290, 230)
    frame()
    const [, f2, origin2, o2] = pinch.mock.calls[1] as [string, number, [number, number], { from: [number, number] }]
    expect(f2).toBeCloseTo(Math.hypot(200, 20) / 160, 9)
    expect(origin2).toEqual([190, 220])
    expect(o2.from).toEqual([170, 210])
    await hook.unmount()
  })

  it('two fingers moving together carry the page and zoom nothing: a call of factor 1, the point moved', async () => {
    const { pinch, frame, down, move, hook } = await touching()
    down(1, 100, 200)
    down(2, 200, 200)
    move(1, 100, 150)
    move(2, 200, 150)
    frame()
    expect(pinch).toHaveBeenCalledTimes(1)
    expect(pinch.mock.calls[0]?.[1]).toBeCloseTo(1, 12)
    expect(pinch.mock.calls[0]?.[2]).toEqual([150, 150])
    expect(pinch.mock.calls[0]?.[3]).toEqual({ from: [150, 200] })
    await hook.unmount()
  })

  it('a finger lifted sends what its frame still held, at once', async () => {
    const { pinch, frame, down, move, up, hook } = await touching()
    down(1, 100, 200)
    down(2, 200, 200)
    move(2, 300, 200)
    up(2)
    expect(pinch).toHaveBeenCalledTimes(1)
    expect(pinch.mock.calls[0]?.[1]).toBeCloseTo(2, 9)
    frame()
    expect(pinch).toHaveBeenCalledTimes(1)
    await hook.unmount()
  })

  it('two fingers over a pane’s own interface (its pill) zoom nothing: the pages alone are the pinch’s', async () => {
    const { pinch, frame, down, move, pill, hook } = await touching()
    down(1, 150, 700, pill)
    down(2, 210, 700, pill)
    move(2, 300, 700)
    frame()
    expect(pinch).not.toHaveBeenCalled()
    await hook.unmount()
  })

  it('two fingers over the document area outside a pane zoom nothing', async () => {
    const { pinch, frame, down, move, bar, hook } = await touching()
    down(1, 100, 10, bar)
    down(2, 200, 10, bar)
    move(2, 300, 10)
    frame()
    expect(pinch).not.toHaveBeenCalled()
    await hook.unmount()
  })
})
