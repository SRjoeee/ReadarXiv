// What is made before a reader needs it waits for the view's rest (stack.ts `atRest`, clock.ts `pause`): the pages laid ahead, the words of
// a glance.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pause } from '../src/stack/clock.ts'
import { atRest, SETTLE_MS, type Stack } from '../src/stack/stack.ts'
import { handClock } from './helpers/page-view.ts'

const settle = () => new Promise((f) => setTimeout(f, 0))
afterEach(() => vi.unstubAllGlobals())

/** a view whose near pages last changed at `at`, the background turns asked given by the test */
function view() {
  const clock = handClock()
  const v = { at: 0, turns: [] as (() => void)[], done: 'waits' }
  const postTask = (f: () => void) => new Promise<void>((ok) => v.turns.push(() => (f(), ok())))
  vi.stubGlobal('scheduler', { postTask })
  const ac = new AbortController()
  const stack = { nearAt: () => v.at } as Stack
  void atRest(stack, clock, ac.signal).then(
    () => (v.done = 'rests'),
    () => (v.done = 'given up'),
  )
  return Object.assign(v, {
    ac,
    async pass(ms: number) {
      clock.tick(ms)
      await settle()
    },
    async turn() {
      v.turns.shift()?.()
      await settle()
    },
  })
}

describe('the rest of the view', () => {
  it('is a turn in the background once its near pages have been the same for a while, and another where they changed as that turn was waited for', async () => {
    const v = view()
    await v.pass(SETTLE_MS - 10)
    expect([v.turns.length, v.done]).toEqual([0, 'waits'])
    v.at = SETTLE_MS - 10
    await v.pass(10)
    expect(v.turns).toHaveLength(0)
    await v.pass(SETTLE_MS)
    expect(v.turns).toHaveLength(1)
    v.at = 2 * SETTLE_MS
    await v.turn()
    expect([v.turns.length, v.done]).toEqual([0, 'waits'])
    await v.pass(SETTLE_MS)
    await v.turn()
    expect(v.done).toBe('rests')
  })

  it('is waited for no more once it is given up', async () => {
    const v = view()
    v.ac.abort()
    await v.pass(SETTLE_MS)
    expect([v.turns.length, v.done]).toEqual([0, 'given up'])
  })
})

describe('a pause', () => {
  it('leaves nothing on its signal, passed or given up', async () => {
    const clock = handClock()
    const ac = new AbortController()
    const on = new Set<unknown>()
    vi.spyOn(ac.signal, 'addEventListener').mockImplementation((_, f) => void on.add(f))
    vi.spyOn(ac.signal, 'removeEventListener').mockImplementation((_, f) => void on.delete(f))
    for (let i = 0; i < 20; i++) {
      const passed = pause(clock, 10, ac.signal)
      expect(on.size).toBe(1)
      clock.tick(10)
      await passed
    }
    expect(on.size).toBe(0)
  })
})
