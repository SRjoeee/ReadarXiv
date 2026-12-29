// The follower's word that a scroll is over and the pane at rest (stack/sync.ts `rested`), which a break in the reading waits for
// (docs/PDF-READER.md §11.5): with both panes scrolling together or one shown alone, never between two steps the browser ends one
// by one (WebKit tells `scrollend` in the middle of two PageDowns), nor while a finger or a button is down.
import { describe, expect, it } from 'vitest'
import { createFollower, type FollowPane } from '../src/stack/sync.ts'

function world(active: boolean, level: number | null = null) {
  let now = 0,
    next = 1
  const due = new Map<number, { at: number; f: () => void }>()
  const pane = (): FollowPane => {
    const container = document.createElement('div')
    Object.defineProperties(container, { scrollHeight: { value: 10_000 }, clientHeight: { value: 800 } })
    return { container, stack: document.createElement('div'), redraw() {}, lend() {} }
  }
  const panes = { left: pane(), right: pane() }
  const later = (f: () => void, ms: number) => {
    due.set(next, { at: now + ms, f })
    return next++
  }
  const rested: string[] = []
  const f = createFollower({
    panes,
    active: () => active,
    target: () => level,
    rested: (s) => rested.push(`${s === panes.left ? 'left' : 'right'}@${now}`),
    clock: {
      now: () => now,
      frame: (g) => later(g, 16),
      cancel: (id) => due.delete(id),
      later,
      clear: (id) => due.delete(id),
    },
    timer: false,
    compositor: null,
    reduced: () => level === null,
    laidOut: async () => {},
    window,
    signal: new AbortController().signal,
  })
  const run = (ms: number) => {
    for (const end = now + ms; ; ) {
      const [id, d] = [...due].sort((a, b) => a[1].at - b[1].at)[0] ?? []
      if (id === undefined || !d || d.at > end) {
        now = end
        return
      }
      due.delete(id)
      now = Math.max(now, d.at)
      d.f()
    }
  }
  const step = (by: number) => {
    panes.right.container.scrollTop += by
    f.scrolled(panes.right)
  }
  return { f, ...panes, rested, run, step }
}

describe.each([
  ['both panes scrolling together', true],
  ['one pane shown', false],
])('a scroll over, and the pane at rest: %s', (_, active) => {
  it('is told once, 150 ms after the scroll’s end, of two scrolls the second of which begins before', () => {
    const w = world(active)
    w.f.input(w.right, 'keydown')
    w.step(400)
    w.f.ended(w.right)
    w.run(100)
    w.step(400)
    w.run(16)
    w.step(400)
    w.f.ended(w.right)
    expect(w.rested).toEqual([])
    w.run(2000)
    expect(w.rested).toEqual(['right@266'])
  })
  it('is told where no scrollend comes, and not while a finger is down', () => {
    const w = world(active)
    w.f.input(w.right, 'touchstart')
    w.f.touches(1)
    w.step(900)
    w.f.ended(w.right)
    w.run(5000)
    expect(w.rested).toEqual([])
    w.f.touches(0)
    w.run(5000)
    expect(w.rested).toEqual(['right@5550'])
  })
  it('is put off by a press, until its release', () => {
    const w = world(active)
    w.f.input(w.right, 'wheel')
    w.step(900)
    w.f.ended(w.right)
    w.run(50)
    w.f.input(w.right, 'pointerdown')
    w.run(5000)
    expect(w.rested).toEqual([])
    window.dispatchEvent(new Event('pointerup'))
    w.run(1000)
    expect(w.rested).toEqual(['right@5200'])
  })
})

// (Firefox has no ScrollTimeline: there the pane not read is brought level by script, step by step)
describe('the other pane on its way to the level by script', () => {
  const onItsWay = () => {
    const w = world(true, 3000)
    w.f.input(w.right, 'wheel')
    w.step(900)
    w.f.ended(w.right)
    w.run(300)
    const there = w.left.container.scrollTop
    expect([w.f.motion(), there > 900 && there < 3000]).toEqual(['spring', true])
    return { ...w, there }
  }
  it('ends where it stands as the layout changes, and does not leave the place it is then put at', () => {
    const w = onItsWay()
    w.f.invalidate()
    expect([w.f.motion(), w.left.container.scrollTop]).toEqual([null, w.there])
    w.f.put(w.left.container, 5000)
    w.run(1000)
    expect(w.left.container.scrollTop).toBe(5000)
  })
  it('ends where it stands as the reader scrolls on, and goes on by the steps from there', () => {
    const w = onItsWay()
    w.f.input(w.right, 'wheel')
    w.step(40)
    w.run(16)
    expect([w.f.motion(), w.left.container.scrollTop]).toEqual([null, w.there + 40])
  })
  it('goes on by the first step too where a zoom had it on its way', async () => {
    const w = world(true, 3000)
    w.f.input(w.right, 'wheel')
    w.f.put(w.right.container, 900)
    w.f.scrolled(w.right)
    w.f.zooming(w.right)
    w.f.zoomed()
    w.run(150)
    for (let i = 0; i < 5; i++) await Promise.resolve()
    w.run(150)
    expect(w.f.motion()).toBe('spring')
    const there = w.left.container.scrollTop
    w.f.input(w.right, 'wheel')
    w.step(40)
    w.run(16)
    expect([w.f.motion(), w.left.container.scrollTop]).toEqual([null, there + 40])
  })
})
