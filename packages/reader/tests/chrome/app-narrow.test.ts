// The reader's page (the chrome's App.tsx): whether the window is too narrow for the two panes side by side (PDF-READER §5),
// from the document area's width and the primary pointer: under a fine pointer under 840 px, under a finger (the primary pointer
// coarse) under 720 px, two panes of 360 px, the narrowest the design serves one pane at. A pointer that changes while the
// reader is open (a tablet given a mouse) is followed, at its media query's change, with the width last laid out
import { act, createElement } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '@readarxiv/ui'
import { App } from '../../src/chrome/App.tsx'
import { mountChrome } from '../../src/chrome/mount.tsx'
import { stubPopovers } from '../popover-stub.ts'
import { mountElement } from '../render-hook.ts'
import { fakeController } from './fake-controller.ts'
import { TEST_PARTS } from './parts.ts'

/** the primary pointer as the row sets it, and the listeners of its media query's change */
let coarse = false
const changes = new Set<() => void>()
const POINTER = '(pointer: coarse)'
const fakeMatchMedia = (query: string) => ({
  get matches() {
    return query === POINTER && coarse
  },
  media: query,
  onchange: null,
  addEventListener: (type: string, f: () => void) => {
    if (query === POINTER && type === 'change') changes.add(f)
  },
  removeEventListener: (_type: string, f: () => void) => {
    changes.delete(f)
  },
})
/** the pointer changed, as the browser tells it: the query's change, to every listener */
const pointerBecomes = async (next: boolean) => {
  coarse = next
  await act(async () => {
    for (const f of [...changes]) f()
  })
}

/** every ResizeObserver the page makes, with what it observes: the document area's is told a width as the browser lays it out */
const observers: { cb: ResizeObserverCallback; targets: Element[] }[] = []
class FakeResizeObserver {
  private readonly o: { cb: ResizeObserverCallback; targets: Element[] }
  constructor(cb: ResizeObserverCallback) {
    this.o = { cb, targets: [] }
    observers.push(this.o)
  }
  observe(el: Element) {
    this.o.targets.push(el)
  }
  unobserve(el: Element) {
    this.o.targets = this.o.targets.filter((t) => t !== el)
  }
  disconnect() {
    this.o.targets = []
  }
}
/** the document area laid out `width` px wide: its observers told, as the browser tells them after its layout */
const areaIs = async (area: Element, width: number) => {
  await act(async () => {
    for (const o of observers)
      if (o.targets.includes(area))
        o.cb(
          [{ target: area, contentRect: { width, height: 300 } } as unknown as ResizeObserverEntry],
          {} as ResizeObserver,
        )
  })
}

beforeAll(() => setLocale('zh-CN'))
let restore = () => {}
beforeEach(() => {
  coarse = false
  changes.clear()
  observers.length = 0
  restore = stubPopovers()
  vi.stubGlobal('matchMedia', fakeMatchMedia)
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
})
afterEach(() => {
  restore()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

/** the chrome over a fake session, and its document area */
async function mounted(o: { fingers?: false } = {}) {
  const { controller } = fakeController()
  // (a reader that reads no finger: the controller's `fingers`, the way back's)
  if (o.fingers === false) Object.assign(controller, { fingers: false })
  const m = await mountElement(createElement(App, { controller, parts: TEST_PARTS }))
  const area = m.container.querySelector('main.doc')
  if (!area) throw new Error('no document area')
  /** what the page told the session last: the window narrow or not */
  const told = () => controller.setNarrow.mock.calls.at(-1)?.[0]
  return { m, area, told, controller }
}

describe('the narrow window: one rule, from the document area and the pointer (PDF-READER §5)', () => {
  it('is told before anything of the page is drawn, by the width it is mounted in and the pointer: no first frame, and no glance begun, on another display', async () => {
    // (by the pointer's rule too: a phone held sideways shows both panes where a mouse's window of its width shows one)
    for (const [w, finger, narrow] of [
      [390, true, true],
      [800, true, false],
      [800, false, true],
      [1280, false, false],
    ] as const) {
      coarse = finger
      const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(w)
      const { controller } = fakeController()
      const root = document.createElement('div')
      controller.setNarrow.mockImplementation(() => void drawn.push(root.childElementCount))
      const drawn: number[] = []
      let leave = () => {}
      await act(async () => {
        leave = mountChrome(root, { controller, parts: TEST_PARTS })
      })
      width.mockRestore()
      expect([controller.setNarrow.mock.calls[0]?.[0], drawn[0]]).toEqual([narrow, 0])
      await act(async () => leave())
    }
  })

  it('under a fine pointer the document area is narrow under 840 px, as before (734 and 839 narrow, 840 not)', async () => {
    const { m, area, told } = await mounted()
    const seen: Record<number, unknown> = {}
    for (const w of [734, 839, 840, 1400, 719]) {
      await areaIs(area, w)
      seen[w] = told()
    }
    expect(seen).toEqual({ 734: true, 839: true, 840: false, 1400: false, 719: true })
    await m.unmount()
  })

  it('under a finger the document area is narrow under 720 px: a phone held sideways (734, 720) shows both panes, 719 one', async () => {
    coarse = true
    const { m, area, told } = await mounted()
    const seen: Record<number, unknown> = {}
    for (const w of [734, 839, 720, 719, 393, 852]) {
      await areaIs(area, w)
      seen[w] = told()
    }
    expect(seen).toEqual({ 734: false, 839: false, 720: false, 719: true, 393: true, 852: false })
    await m.unmount()
  })

  it("over a reader that reads no finger (the way back) the document area is narrow under 840 px under a finger too, a mouse's rule", async () => {
    coarse = true
    const { m, area, told } = await mounted({ fingers: false })
    const seen: Record<number, unknown> = {}
    for (const w of [734, 839, 840, 720, 719]) {
      await areaIs(area, w)
      seen[w] = told()
    }
    expect(seen).toEqual({ 734: true, 839: true, 840: false, 720: true, 719: true })
    await m.unmount()
  })

  it('a pointer that changes while the reader is open is followed at the width last laid out, and told only as the rule changes', async () => {
    const { m, area, told, controller } = await mounted()
    await areaIs(area, 734)
    const mouse = told()
    await pointerBecomes(true)
    const finger = told()
    await pointerBecomes(false)
    const back = told()
    expect([mouse, finger, back]).toEqual([true, false, true])
    // (at 1400 px both rules say wide: a change of the pointer tells the same again, which the controller drops as no change)
    await areaIs(area, 1400)
    const calls = controller.setNarrow.mock.calls.length
    await pointerBecomes(true)
    expect(controller.setNarrow.mock.calls.slice(calls).every(([on]) => on === false)).toBe(true)
    await m.unmount()
    // (unmounted: the page's listener of the pointer's change is gone with it)
    const after = controller.setNarrow.mock.calls.length
    await pointerBecomes(false)
    expect(controller.setNarrow.mock.calls.length).toBe(after)
  })
})
