// One jump for every jump (session/one-jump.ts; PDF-READER §11.9 "Followed"): a link from each of the three link sources (a
// laid link on the right, PDF.js's links on the left and on a right page not laid), Enter on a link, a page typed in the pill and
// a contents entry each push one entry, land, and leave a way back; the pill's arrows, a link out of the paper and a destination
// that resolves to nothing do none of it. Over the panes and the highlight stood in for (they record what they are asked) and a
// host's history over an array.
import type { Target } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { linkLayer } from '../src/compose/links.ts'
import type { Page } from '../src/compose/page.ts'
import { routeInPaper } from '../src/panes/panes.ts'
import { createJumps, type Entry, type HostHistory, type Light, type Place } from '../src/session/jumps.ts'
import { createOneJump, type JumpLights, type JumpPanes, ROOM_NARROW, ROOM_WIDE } from '../src/session/one-jump.ts'

function fakeHistory() {
  const entries: (Entry | null)[] = [null]
  let at = 0
  const listeners = new Set<(e: Entry | null) => void>()
  const go = (d: number) => {
    if (at + d < 0 || at + d >= entries.length) return
    at += d
    for (const f of [...listeners]) f(entries[at] ?? null)
  }
  const h: HostHistory & { entries: (Entry | null)[]; forward(): void; readonly at: number } = {
    entries,
    get at() {
      return at
    },
    mark(e) {
      entries[at] = e
    },
    push(e) {
      entries.length = at + 1
      entries.push(e)
      at++
    },
    back: () => go(-1),
    forward: () => go(1),
    listen(f) {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    current: () => entries[at] ?? null,
  }
  return h
}

/** the panes stood in for: a reading place that a move changes, what each move was asked */
function standIn(o: { pages?: Record<string, number>; targets?: Record<string, Target> } = {}) {
  const asked: { name: string; args: unknown[] }[] = []
  let here: Place = { page: 1, at: 0.25, side: 'right' }
  const pages = o.pages ?? { 'cite.a': 9, 'section.2': 4 }
  /** the pages whose own box is not known yet, and the moves into them that wait */
  const unread = new Map<number, (() => void)[]>()
  const panes: JumpPanes = {
    ready(n, go) {
      const waits = unread.get(n)
      if (waits) waits.push(go)
      else go()
    },
    async resolve(dest) {
      if (Array.isArray(dest)) return { page: (dest[0] as number) + 1, dest }
      const page = pages[dest]
      return page ? { page, dest: [page - 1, { name: 'XYZ' }, 72, 700, null] } : null
    },
    goTo(t, x) {
      asked.push({ name: 'goTo', args: [t, x] })
      here = { page: t.page, at: 0.1, side: x.side }
    },
    goToPage(side, n) {
      asked.push({ name: 'goToPage', args: [side, n] })
      here = { page: n, at: 0, side }
    },
    goToRect(r) {
      asked.push({ name: 'goToRect', args: [r] })
      here = { page: r[0], at: 0.2, side: 'right' }
    },
    reading: () => here,
    goToPlace(p) {
      asked.push({ name: 'goToPlace', args: [p] })
      here = p
    },
    inView: (p) => p.page === here.page && Math.abs(p.at - here.at) < 0.1,
    focusPage(side, n) {
      asked.push({ name: 'focusPage', args: [side, n] })
      return true
    },
  }
  const landed: NonNullable<Light>[] = []
  const lights: JumpLights = {
    // (a sentence lit under a point of page 1's band 0..100 high, the unit whole on page 9 at its point)
    litAt: (_side, page, _x, y, below = 0) =>
      page === 1 && y >= 0 && y <= 100 ? { id: 3, s: 1 } : page === 9 && y - below <= 700 ? { id: 7, s: 0 } : null,
    land: (l) => landed.push(l),
  }
  const h = fakeHistory()
  const jumps = createJumps({ history: h })
  let narrow = false
  const targets = o.targets ?? {}
  const one = createOneJump({
    panes: () => panes,
    lights: () => lights,
    jumps,
    narrow: () => narrow,
    target: (dest) => {
      const t = targets[typeof dest === 'string' ? dest : JSON.stringify(dest)]
      return t ? { kind: t[1], page: t[2], ord: t[3], box: [...t[4]] as [number, number, number, number] } : null
    },
  })
  return { asked, panes, landed, unread, h, jumps, one, setNarrow: (on: boolean) => (narrow = on), here: () => here }
}
const settle = () => new Promise<void>((r) => setTimeout(r, 0))

/** a laid page of one link inside the paper and one out of it, over a viewport of its frame at scale 1 */
function laidPage(): Page {
  return {
    page: 1,
    wait: { rows: [], faces: [] },
    members: [],
    links: [
      [[100, 40, 120, 52], { dest: 'cite.a' }, 3],
      [[200, 40, 260, 52], { url: 'https://example.org/x' }, 3],
    ],
  }
}
const viewport = {
  width: 612,
  height: 792,
  convertToViewportPoint: (x: number, y: number) => [x, 792 - y],
} as never

describe('one jump for every source', () => {
  it('a laid link on the right pushes one entry, lands, and leaves a way back', async () => {
    const t = standIn()
    const layer = linkLayer(laidPage(), viewport, {
      open: () => {},
      follow: (dest, how) => void t.one.link({ side: 'right', dest, keyboard: how.keyboard, origin: how.origin }),
      unnamed: () => '',
    }) as HTMLElement
    document.body.append(layer)
    ;(layer.querySelector('a[href^="#"]') as HTMLElement).dispatchEvent(
      new MouseEvent('click', { bubbles: true, detail: 1 }),
    )
    await settle()
    expect(t.h.entries).toHaveLength(2)
    expect(t.jumps.depth).toBe(1)
    expect(t.asked[0]).toMatchObject({
      name: 'goTo',
      args: [{ page: 9 }, { side: 'right', keyboard: false, room: ROOM_WIDE }],
    })
    // (a destination the head states no target for: nothing lit on arrival; the place left: the sentence under the link)
    expect(t.landed).toEqual([])
    expect(t.h.entries[0]?.left?.light).toEqual({ lit: { id: 3, s: 1 } })
    layer.remove()
  })

  it('Enter on a laid link jumps by the keyboard (the focus to the place jumped to)', async () => {
    const t = standIn()
    const layer = linkLayer(laidPage(), viewport, {
      open: () => {},
      follow: (dest, how) => void t.one.link({ side: 'right', dest, keyboard: how.keyboard, origin: how.origin }),
      unnamed: () => '',
    }) as HTMLElement
    document.body.append(layer)
    ;(layer.querySelector('a[href^="#"]') as HTMLElement).dispatchEvent(
      new MouseEvent('click', { bubbles: true, detail: 0 }),
    )
    await settle()
    expect(t.asked[0]).toMatchObject({ name: 'goTo', args: [{ page: 9 }, { keyboard: true }] })
    expect(t.jumps.depth).toBe(1)
    layer.remove()
  })

  // (the click Enter on a link fires is a PointerEvent of no pointer, its pointerType "", in every engine; Firefox counts it a
  // click, detail 1, where Chromium and WebKit give 0: measured 2026-12-01, Firefox 155, Chromium 153, WebKit 26.6. A mouse's,
  // a finger's and a pen's name their pointer)
  it('Enter on a laid link jumps by the keyboard whatever its click counts (Firefox’s detail 1); a pointer’s click by the pointer', async () => {
    const got: Record<string, unknown> = {}
    for (const [name, init] of [
      ['Firefox’s Enter', { detail: 1, pointerType: '' }],
      ['Chromium’s Enter', { detail: 0, pointerType: '' }],
      ['a mouse', { detail: 1, pointerType: 'mouse' }],
      ['a finger', { detail: 1, pointerType: 'touch' }],
      ['a pen', { detail: 1, pointerType: 'pen' }],
    ] as const) {
      const t = standIn()
      const layer = linkLayer(laidPage(), viewport, {
        open: () => {},
        follow: (dest, how) => void t.one.link({ side: 'right', dest, keyboard: how.keyboard, origin: how.origin }),
        unnamed: () => '',
      }) as HTMLElement
      document.body.append(layer)
      ;(layer.querySelector('a[href^="#"]') as HTMLElement).dispatchEvent(
        new PointerEvent('click', { bubbles: true, cancelable: true, ...init }),
      )
      await settle()
      got[name] = (t.asked[0]?.args as [unknown, { keyboard: boolean }] | undefined)?.[1].keyboard
      layer.remove()
    }
    expect(got).toEqual({
      'Firefox’s Enter': true,
      'Chromium’s Enter': true,
      'a mouse': false,
      'a finger': false,
      'a pen': false,
    })
  })

  it('a PDF.js link on the left (its service’s goToDestination) is the one jump', async () => {
    const t = standIn()
    const moved: unknown[] = []
    const service = {
      goToDestination: async (d: unknown) => void moved.push(d),
      goToPage: (n: unknown) => void moved.push(n),
    }
    routeInPaper(
      service,
      'left',
      (j) => void t.one.link(j),
      () => ({ keyboard: false, origin: { side: 'left', page: 2, box: [10, 10, 30, 30] } }),
    )
    await service.goToDestination('cite.a')
    await settle()
    expect(moved).toEqual([])
    expect(t.asked[0]).toMatchObject({ name: 'goTo', args: [{ page: 9 }, { side: 'left' }] })
    expect(t.jumps.depth).toBe(1)
    // (the link left lights its own box where no sentence is known under it: open item 7)
    expect(t.h.entries[0]?.left?.light).toEqual({ page: 2, box: [10, 10, 30, 30], side: 'left' })
  })

  it('a PDF.js link on a right page not laid (the right’s service) is the one jump, a page link too', async () => {
    const t = standIn()
    const service = { goToDestination: async (_d: unknown) => {}, goToPage: (_n: unknown) => {} }
    routeInPaper(
      service,
      'right',
      (j) => void t.one.link(j),
      () => null,
    )
    service.goToPage(5)
    await settle()
    expect(t.asked[0]).toMatchObject({ name: 'goTo', args: [{ page: 5 }, { side: 'right' }] })
    expect(t.jumps.depth).toBe(1)
  })

  it('a page typed in the pill pushes one entry and lands with nothing', () => {
    const t = standIn()
    t.one.page('left', 6)
    expect(t.asked).toEqual([{ name: 'goToPage', args: ['left', 6] }])
    expect(t.jumps.depth).toBe(1)
    expect(t.landed).toEqual([])
  })

  it('a contents entry pushes one entry and lights the heading’s first rectangle', () => {
    const t = standIn()
    const from = t.one.begin()
    t.one.heading(from, [4, 72, 600, 300, 612], 4)
    expect(t.asked[0]).toEqual({ name: 'goToRect', args: [[4, 72, 600, 300, 612]] })
    expect(t.landed).toEqual([{ page: 4, box: [72, 600, 300, 612] }])
    expect(t.jumps.depth).toBe(1)
  })

  it('a contents entry whose heading is a member of the page lights that member whole, on both panes', () => {
    const t = standIn()
    t.one.heading(t.one.begin(), [4, 72, 600, 300, 612], 4, 12)
    expect(t.landed).toEqual([{ lit: { id: 12, s: -1 } }])
  })

  it('a contents entry with no rectangle goes to its page, a jump all the same', () => {
    const t = standIn()
    t.one.heading(t.one.begin(), null, 3)
    expect(t.asked[0]).toEqual({ name: 'goToPage', args: ['right', 3] })
    expect(t.jumps.depth).toBe(1)
  })

  it('a link out of the paper is no jump', () => {
    const t = standIn()
    const opened: string[] = []
    const layer = linkLayer(laidPage(), viewport, {
      open: (u) => opened.push(u),
      follow: (dest, how) => void t.one.link({ side: 'right', dest, keyboard: how.keyboard, origin: how.origin }),
      unnamed: () => '',
    }) as HTMLElement
    ;(layer.querySelector('a[href^="https"]') as HTMLElement).dispatchEvent(
      new MouseEvent('click', { bubbles: true, detail: 1 }),
    )
    expect(opened).toEqual(['https://example.org/x'])
    expect(t.jumps.depth).toBe(0)
    expect(t.h.entries).toHaveLength(1)
  })

  it('waits for the box of the page gone to: no move, no entry and no light until it is known, and none at all where the wait is called off', async () => {
    const t = standIn({ targets: { 'cite.a': ['"cite.a"', 'reference', 9, 13, [72, 600, 300, 640]] } })
    for (const n of [9, 4]) t.unread.set(n, [])
    await t.one.link({ side: 'right', dest: 'cite.a', keyboard: true, origin: null })
    // (the second's wait called off by the panes: it is never run)
    await t.one.link({ side: 'right', dest: 'section.2', keyboard: true, origin: null })
    expect([t.asked, t.landed, t.jumps.depth]).toEqual([[], [], 0])
    for (const go of t.unread.get(9) ?? []) go()
    expect(t.asked.map((a) => a.name)).toEqual(['goTo', 'focusPage'])
    expect(t.landed).toEqual([{ lit: { id: 13, s: -1 } }])
    expect(t.jumps.depth).toBe(1)
    // (and the way back into a page of a paper read again)
    t.unread.set(1, [])
    t.one.back()
    expect(t.asked).toHaveLength(2)
    for (const go of t.unread.get(1) ?? []) go()
    expect(t.asked.at(-1)?.name).toBe('goToPlace')
  })

  it('a destination that resolves to nothing does nothing', async () => {
    const t = standIn()
    await t.one.link({ side: 'right', dest: 'nowhere', keyboard: false, origin: null })
    expect(t.asked).toEqual([])
    expect(t.jumps.depth).toBe(0)
    expect(t.h.entries).toHaveLength(1)
  })

  it('leaves less room above the target in a narrow window', async () => {
    const t = standIn()
    t.setNarrow(true)
    await t.one.link({ side: 'right', dest: 'section.2', keyboard: false, origin: null })
    expect(t.asked[0]).toMatchObject({ name: 'goTo', args: [{ page: 4 }, { room: ROOM_NARROW }] })
  })
})

describe('the way back', () => {
  it('Back lands the place left on the pane that went, lit; Forward lands the target, lit', async () => {
    const t = standIn({ targets: { 'cite.a': ['"cite.a"', 'reference', 9, 13, [72, 600, 300, 640]] } })
    await t.one.link({
      side: 'left',
      dest: 'cite.a',
      keyboard: false,
      origin: { side: 'left', page: 1, box: [10, 50, 30, 60] },
    })
    t.one.back()
    expect(t.asked.at(-1)).toEqual({ name: 'goToPlace', args: [{ page: 1, at: 0.25, side: 'right' }] })
    expect(t.landed.at(-1)).toEqual({ lit: { id: 3, s: 1 } })
    expect(t.jumps.depth).toBe(0)
    t.h.forward()
    expect(t.asked.at(-1)).toEqual({ name: 'goToPlace', args: [{ page: 9, at: 0.1, side: 'left' }] })
    expect(t.landed.at(-1)).toEqual({ lit: { id: 13, s: -1 } })
    expect(t.jumps.depth).toBe(1)
  })

  it('scrolling back to the place left spends the entry: nothing moves, nothing lights', async () => {
    const t = standIn()
    await t.one.link({ side: 'right', dest: 'cite.a', keyboard: false, origin: null })
    const moves = t.asked.length,
      lands = t.landed.length
    t.one.scrolled()
    // (the reader scrolls back to the place left by itself)
    t.panes.goToPlace({ page: 1, at: 0.25, side: 'right' })
    t.asked.pop()
    t.one.scrolled()
    expect(t.jumps.depth).toBe(0)
    expect(t.h.at).toBe(0)
    expect(t.asked.length).toBe(moves)
    expect(t.landed.length).toBe(lands)
  })
  it('with the panes apart, a page typed in one pane’s pill is gone back from in that pane, the other left as it stands', () => {
    // (each pane its own place, the right the one read last: the pill typed is the left's)
    const at: Record<'left' | 'right', Place> = {
      left: { page: 2, at: 0.3, side: 'left' },
      right: { page: 4, at: 0.3, side: 'right' },
    }
    const panes: JumpPanes = {
      resolve: async () => null,
      ready: (_, go) => go(),
      goTo: () => {},
      goToPage(side, n) {
        at[side] = { page: n, at: 0, side }
      },
      goToRect: () => {},
      reading: (side?: 'left' | 'right') => at[side ?? 'right'],
      goToPlace(p) {
        at[p.side] = p
      },
      inView: () => false,
      focusPage: () => false,
    }
    const one = createOneJump({ panes: () => panes, lights: () => null, jumps: createJumps({}), narrow: () => false })
    one.page('left', 6)
    expect(at.left.page).toBe(6)
    one.back()
    expect(at).toEqual({ left: { page: 2, at: 0.3, side: 'left' }, right: { page: 4, at: 0.3, side: 'right' } })
  })
})

describe('the light on arrival is the head’s stated target, never a rule of the reader’s (the lead’s ruling of 2026-11-28)', () => {
  // (a reference list whose entries' anchors stand where a geometric rule picks the entry below: raised by about a line over
  // entry [13]'s first baseline, and set unraised on its own label. The highlight stood in for answers, for a point with room
  // below, the entry under it (14), as the reader's old LAND_BELOW rule read it; the head states entry 13)
  const lightsBelow = (landed: NonNullable<Light>[]): JumpLights => ({
    litAt: (_side, _page, _x, _y, below = 0) => (below > 0 ? { id: 14, s: 0 } : null),
    land: (l) => landed.push(l),
  })
  const entry: Target = ['"cite.k13"', 'reference', 9, 13, [72, 600, 300, 640]]
  for (const [anchor, dest] of [
    ['raised by a line over its first baseline', [8, { name: 'XYZ' }, 72, 652, null]],
    ['unraised on its own label', [8, { name: 'XYZ' }, 72, 638, null]],
  ] as const)
    it(`a citation lands on the entry it cites, the anchor ${anchor}: the unit the head names, never the entry below`, async () => {
      const t = standIn({ targets: { 'cite.k13': entry } })
      const landed: NonNullable<Light>[] = []
      const panes = { ...t.panes, resolve: async () => ({ page: 9, dest: [...dest] }) }
      const one = createOneJump({
        panes: () => panes,
        lights: () => lightsBelow(landed),
        jumps: t.jumps,
        narrow: () => false,
        target: (d) =>
          d === 'cite.k13'
            ? { kind: entry[1], page: entry[2], ord: entry[3], box: [...entry[4]] as [number, number, number, number] }
            : null,
      })
      await one.link({ side: 'right', dest: 'cite.k13', keyboard: false, origin: null })
      expect(landed).toEqual([{ lit: { id: 13, s: -1 } }])
    })
  it('a float or a display lands with its box; a destination the head states nothing of lights nothing', async () => {
    const t = standIn({
      pages: { 'figure.1': 9, 'theorem.1': 9 },
      targets: { 'figure.1': ['"figure.1"', 'float', 9, 4, [72, 400, 540, 700]] },
    })
    const landed: NonNullable<Light>[] = []
    const one = createOneJump({
      panes: () => t.panes,
      lights: () => lightsBelow(landed),
      jumps: t.jumps,
      narrow: () => false,
      target: (d) => (d === 'figure.1' ? { kind: 'float', page: 9, ord: 4, box: [72, 400, 540, 700] } : null),
    })
    await one.link({ side: 'left', dest: 'figure.1', keyboard: false, origin: null })
    expect(landed).toEqual([{ page: 9, box: [72, 400, 540, 700] }])
    await one.link({ side: 'left', dest: 'theorem.1', keyboard: false, origin: null })
    expect(landed).toHaveLength(1)
    expect(t.jumps.depth).toBe(2)
  })
})

describe('a move the reader makes quiets the hover under a still pointer (the lead’s look at staging, 2026-11-28)', () => {
  it('a jump, the capsule’s return and a history traversal each tell the highlight before the panes move', async () => {
    const t = standIn()
    const said: string[] = []
    const lights: JumpLights = {
      litAt: () => null,
      land: () => said.push('land'),
      quiet: () => said.push('quiet'),
    }
    const panes = {
      ...t.panes,
      goTo: (...a: Parameters<JumpPanes['goTo']>) => {
        said.push('goTo')
        t.panes.goTo(...a)
      },
    }
    const one = createOneJump({ panes: () => panes, lights: () => lights, jumps: t.jumps, narrow: () => false })
    await one.link({ side: 'left', dest: 'cite.a', keyboard: false, origin: null })
    expect(said.slice(0, 2)).toEqual(['quiet', 'goTo'])
    said.length = 0
    one.back()
    expect(said[0]).toBe('quiet')
    said.length = 0
    t.h.forward()
    expect(said[0]).toBe('quiet')
  })
})
