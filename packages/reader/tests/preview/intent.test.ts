// The preview layer's intent (preview/previews.ts; link previews' §3.8, the approved prototype's Popover): a preview shows after
// the 280 ms dwell, at once (no motion) within 400 ms of another, leaves 200 ms after the pointer left both its link and it, the
// 10 px bridge keeping it on the way; Esc closes it and gives the focus back to its link without opening it again; a link with
// no target shows nothing and still jumps; it rides with its link as the pane scrolls and goes when its link leaves the pane;
// one at a time; tied to its link for assistive technology (role tooltip, aria-describedby, no aria-expanded, no focus moved).
// Over stand-ins: two panes with one page each, the reader's clock run by hand, the content a plain element.
import type { Target } from '@readarxiv/format'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Clock } from '../../src/stack/clock.ts'
import { createPreviews, type PreviewContent, type PreviewDeps } from '../../src/preview/previews.ts'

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
      due.set(id, { at: now, f })
      return id
    },
    cancel: (id) => void due.delete(id),
  }
  const pass = async (ms: number) => {
    for (let i = 0; i < 4; i++) await Promise.resolve()
    now += ms
    for (const [id, t] of [...due].sort((a, b) => a[1].at - b[1].at))
      if (t.at <= now && due.has(id)) {
        due.delete(id)
        t.f()
      }
    for (let i = 0; i < 4; i++) await Promise.resolve()
  }
  return { clock, pass }
}

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  }) as DOMRect

const FIG: Target = ['"figure.1"', 'float', 1, 3, [72, 400, 540, 700]]
const SEC: Target = ['"section.2"', 'heading', 1, 5, [72, 100, 540, 260]]

function setUp(o: { narrow?: boolean; contentOf?: (dest: string) => Promise<PreviewContent | null> | undefined } = {}) {
  const root = document.createElement('div')
  document.body.append(root)
  const panes = { left: document.createElement('div'), right: document.createElement('div') }
  const pages: Record<string, HTMLElement> = {}
  for (const side of ['left', 'right'] as const) {
    const page = document.createElement('div')
    page.className = 'page'
    page.dataset.pageNumber = '1'
    pages[side] = page
    panes[side].append(page)
    root.append(panes[side])
    vi.spyOn(panes[side], 'getBoundingClientRect').mockReturnValue(rect(side === 'left' ? 0 : 640, 44, 640, 856))
    vi.spyOn(page, 'getBoundingClientRect').mockReturnValue(rect(side === 'left' ? 20 : 660, 60, 600, 800))
  }
  // (a laid link on the right to the figure, another to the section beside it, one to a theorem the head states nothing of)
  const link = (dest: string, left: number, top: number) => {
    const a = document.createElement('a')
    a.className = 'axt-link'
    a.setAttribute('href', `#${encodeURIComponent(dest)}`)
    a.tabIndex = 0
    pages.right!.append(a)
    vi.spyOn(a, 'getBoundingClientRect').mockReturnValue(rect(left, top, 20, 12))
    return a
  }
  const fig = link('"figure.1"', 700, 200)
  const sec = link('"section.2"', 740, 200)
  const thm = link('"theorem.1"', 780, 200)
  const scrolled = new Set<(e: { side: 'left' | 'right' }) => void>()
  const { clock, pass } = testClock()
  const jumps: unknown[] = []
  const built: string[] = []
  const maxes: { width: number; height: number }[] = []
  const deps: PreviewDeps = {
    root,
    panes: {
      containerOf: (side) => panes[side],
      pageElement: (side) => pages[side] ?? null,
      boxOf: () => null,
      on: (_t, f) => {
        scrolled.add(f)
        return () => scrolled.delete(f)
      },
    },
    targets: () => new Map([FIG, SEC].map((t) => [t[0], t] as const)),
    bracket: async () => ({ key: null, boxes: [], foot: null }),
    content: async ({ target, max }) => {
      built.push(target[0])
      maxes.push(max)
      const own = o.contentOf?.(target[0])
      if (own) return own
      const el = document.createElement('div')
      el.className = 'content'
      el.textContent = target[0]
      return { el, kind: 'crop', label: target[0], described: el }
    },
    clock,
    words: () => ({
      keep: (l) => `${l}: keep`,
      close: (l) => `Close ${l}`,
      reset: 'Reset size',
      go: 'Go to',
      search: 'Search',
      read: 'Read the paper',
    }),
    jump: (j) => jumps.push(j),
    open: () => {},
    narrow: () => !!o.narrow,
  }
  const previews = createPreviews(deps)
  const shown = () => root.querySelector<HTMLElement>('.axt-pv:not([data-axt-out])')
  const over = (a: Element) => a.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
  const out = (a: Element, to: Element | null = document.body) =>
    a.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: to }))
  const scroll = (side: 'left' | 'right') => {
    for (const f of [...scrolled]) f({ side })
  }
  return { root, previews, shown, over, out, pass, fig, sec, thm, jumps, built, maxes, scroll, panes }
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('the preview’s intent', () => {
  it('no preview before 280 ms; one at 280', async () => {
    const t = setUp()
    t.over(t.fig)
    await t.pass(279)
    expect(t.shown()).toBeNull()
    await t.pass(1)
    expect(t.shown()?.textContent).toBe('"figure.1"')
    // (its content asked at the pointer's entry: the dwell is its head start)
    expect(t.built).toEqual(['"figure.1"'])
  })
  it('a crop at most the pane less its margins across, and the smaller of 70 % of the pane’s height and the room beside its link', async () => {
    const t = setUp()
    // (the pane 640 x 856 from 44; the link's line 200 to 212: 628 px below it to the reader's foot, 138 above)
    t.over(t.fig)
    await t.pass(0)
    expect(t.maxes[0]!.width).toBe(640 - 24)
    expect(t.maxes[0]!.height).toBeCloseTo(0.7 * 856, 6)
  })
  it('at once, with no motion, within 400 ms of another', async () => {
    const t = setUp()
    t.over(t.fig)
    await t.pass(280)
    t.out(t.fig)
    await t.pass(200)
    expect(t.shown()).toBeNull()
    await t.pass(300)
    t.over(t.sec)
    await t.pass(0)
    const pv = t.shown()
    expect(pv?.textContent).toBe('"section.2"')
    expect(pv?.hasAttribute('data-axt-quiet')).toBe(true)
  })
  it('leaving for 199 ms keeps it, 200 ms closes it', async () => {
    const t = setUp()
    t.over(t.fig)
    await t.pass(280)
    t.out(t.fig)
    await t.pass(199)
    expect(t.shown()).not.toBeNull()
    await t.pass(1)
    expect(t.shown()).toBeNull()
  })
  it('the bridge keeps it: the pointer in the preview within the linger', async () => {
    const t = setUp()
    t.over(t.fig)
    await t.pass(280)
    const pv = t.shown()!
    t.out(t.fig, pv)
    pv.dispatchEvent(new PointerEvent('pointerenter'))
    await t.pass(1000)
    expect(t.shown()).toBe(pv)
    pv.dispatchEvent(new PointerEvent('pointerleave'))
    await t.pass(200)
    expect(t.shown()).toBeNull()
  })
  it('Esc closes it and returns the focus to its link without reopening it', async () => {
    const t = setUp()
    t.fig.focus()
    t.over(t.fig)
    await t.pass(280)
    expect(t.shown()).not.toBeNull()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await t.pass(100)
    expect(t.shown()).toBeNull()
    expect(document.activeElement).toBe(t.fig)
    await t.pass(1000)
    expect(t.shown()).toBeNull()
  })
  it('a zoom gesture over a preview never zooms the page, nor the preview, nor scrolls the pane: a Ctrl-wheel and WebKit’s gesture taken from it; a plain wheel scrolls the pane as before', async () => {
    const t = setUp()
    t.over(t.fig)
    await t.pass(280)
    const pv = t.shown()!
    const inner = pv.firstElementChild ?? pv
    const scrolled: unknown[] = []
    t.panes.right.scrollBy = ((o: unknown) => void scrolled.push(o)) as never
    const wheel = (ctrlKey: boolean) => {
      const e = new WheelEvent('wheel', { deltaY: -10, bubbles: true, cancelable: true })
      // (happy-dom's WheelEvent is a UIEvent: no modifier keys of its own)
      Object.defineProperty(e, 'ctrlKey', { value: ctrlKey })
      inner.dispatchEvent(e)
      return e.defaultPrevented
    }
    expect(wheel(true)).toBe(true)
    expect(scrolled).toEqual([])
    expect(wheel(false)).toBe(true)
    expect(scrolled).toHaveLength(1)
    for (const type of ['gesturestart', 'gesturechange']) {
      const g = new Event(type, { bubbles: true, cancelable: true })
      inner.dispatchEvent(g)
      expect(g.defaultPrevented).toBe(true)
    }
    // (the preview stays as it was: nothing of it zoomed)
    expect(t.shown()).toBe(pv)
    expect(pv.style.transform).toBe('')
  })
  it('a touch’s pinch over a preview or a kept panel is not the page’s: every preview surface pans at most', async () => {
    const { READER_CSS } = await import('../../src/styles.ts')
    expect(READER_CSS).toMatch(/\.axt-reader \.axt-pv \{[^}]*touch-action: pan-x pan-y;/)
    expect(READER_CSS).toMatch(/\.axt-reader \.axt-pv\.axt-pv-kept \{[^}]*touch-action: none;/)
  })
  it('a link of no target shows nothing and still jumps (its click is the page’s)', async () => {
    const t = setUp()
    t.over(t.thm)
    await t.pass(1000)
    expect(t.shown()).toBeNull()
    expect(t.built).toEqual([])
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    t.thm.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(false)
  })
  it('a scroll moves it with its link; its link out of the pane closes it', async () => {
    const t = setUp()
    t.over(t.fig)
    await t.pass(280)
    const pv = t.shown()!
    const top0 = Number.parseFloat(pv.style.top)
    vi.spyOn(t.fig, 'getBoundingClientRect').mockReturnValue(rect(700, 150, 20, 12))
    t.scroll('right')
    await t.pass(16)
    expect(Number.parseFloat(pv.style.top)).toBe(top0 - 50)
    vi.spyOn(t.fig, 'getBoundingClientRect').mockReturnValue(rect(700, -40, 20, 12))
    t.scroll('right')
    await t.pass(100)
    expect(t.shown()).toBeNull()
  })
  it('is a tooltip of its link: role tooltip, the link described by it, no aria-expanded, the focus not moved', async () => {
    const t = setUp()
    t.fig.focus()
    t.over(t.fig)
    await t.pass(280)
    const pv = t.shown()!
    expect(pv.getAttribute('role')).toBe('tooltip')
    const id = t.fig.getAttribute('aria-describedby')!
    expect(id).toBeTruthy()
    expect(document.getElementById(id)?.textContent).toBe('"figure.1"')
    expect(t.fig.hasAttribute('aria-expanded')).toBe(false)
    expect(document.activeElement).toBe(t.fig)
    expect(t.fig.hasAttribute('data-axt-held')).toBe(true)
    t.out(t.fig)
    await t.pass(300)
    expect(t.fig.hasAttribute('aria-describedby')).toBe(false)
    expect(t.fig.hasAttribute('data-axt-held')).toBe(false)
  })
  // (a preview never shows a target other than the link under the pointer: the pointer on a second link whose own preview does
  // not follow, the first goes as leaving its link set it)
  for (const [why, refuse] of [
    ['refused (none can be shown)', () => Promise.resolve(null)],
    ['failed (its drawing threw)', () => Promise.reject(new Error('no drawing'))],
  ] as const)
    it(`another link’s preview goes beside a link whose content is ${why}: 200 ms after its own link was left`, async () => {
      const t = setUp({ contentOf: (dest) => (dest === '"section.2"' ? refuse() : undefined) })
      t.over(t.fig)
      await t.pass(280)
      expect(t.shown()?.textContent).toBe('"figure.1"')
      t.out(t.fig, t.sec)
      t.over(t.sec)
      await t.pass(199)
      expect(t.shown()?.textContent).toBe('"figure.1"')
      await t.pass(1)
      expect(t.shown()).toBeNull()
      await t.pass(1000)
      expect(t.shown()).toBeNull()
      expect(t.previews.probe()).toMatchObject({ refused: 1, open: 0 })
    })
  it('another link’s preview goes beside a link whose content is still coming; that link’s own shows once drawn, at once', async () => {
    let give: (c: PreviewContent | null) => void = () => {}
    const t = setUp({
      contentOf: (dest) => (dest === '"section.2"' ? new Promise((r) => (give = r)) : undefined),
    })
    t.over(t.fig)
    await t.pass(280)
    t.out(t.fig, t.sec)
    t.over(t.sec)
    await t.pass(200)
    expect(t.shown()).toBeNull()
    const el = document.createElement('div')
    el.textContent = '"section.2"'
    give({ el, kind: 'crop', label: 'Section 2', described: el })
    await t.pass(0)
    expect(t.shown()?.textContent).toBe('"section.2"')
    expect(t.shown()?.hasAttribute('data-axt-quiet')).toBe(true)
  })
  it('one at a time: another link’s preview replaces it', async () => {
    const t = setUp()
    t.over(t.fig)
    await t.pass(280)
    t.out(t.fig, t.sec)
    t.over(t.sec)
    await t.pass(0)
    expect(t.root.querySelectorAll('.axt-pv:not([data-axt-out])')).toHaveLength(1)
    expect(t.shown()?.textContent).toBe('"section.2"')
  })
})
