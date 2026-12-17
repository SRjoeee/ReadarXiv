// The glance's life on its slot (glance/glance.ts): a page of the right pane only ever moves on, arXiv's page, then its
// glance, then its final page. What stands on the slot in each case a reader can make is stated here, over a stack that tells
// what the reader's does (stack.ts: `drawn` at each drawing of a slot, `shown` at each content put in place) under the keys the
// reader's contents have: `left` the left pane's copy (panes.ts), `original` the page's own view, `laid:<tick>` a page of the
// layer, its tick a number that grows with each commit (composer.ts keyOf); the page's read is a block of one line, its lay a
// line of text.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Lay, Page } from '../src/compose/page.ts'
import { type GlanceDeps, glance } from '../src/glance/glance.ts'
import type { Stack } from '../src/stack/stack.ts'
import { READER_CSS as SHEET } from '../src/styles.ts'

/** what the page's read gives: a block of one line, a unit; or, where the test says, a name alone (no unit) */
const read = vi.hoisted(() => ({ name: false }))
vi.mock('../src/glance/read.ts', () => ({
  blocksOfPage: async () => ({
    blocks: [
      {
        ...(read.name
          ? { name: 'abstract' }
          : { unit: { id: 'u1', kind: 'para', content: [{ t: 'text', s: 'A line of the page.' }] } }),
        lines: [{ runs: [], x0: 72, x1: 300, base: 700, size: 10 }],
        els: [],
      },
    ],
    lines: [],
  }),
  partOf: (page: number) => ({ page }),
}))

const lay: Lay = (part) =>
  ({
    page: part.page,
    wait: { rows: [], faces: [] },
    members: [
      { ord: 0, state: 'laid', lines: [[700, 72, 300, [{ s: 'texte', face: '400 100px f', size: 10, x: 72 }]]] },
    ],
    links: [],
  }) as unknown as Page

/** a pane of `pages` slots, each drawn when the test says, telling what the reader's stack tells */
function pane(pages = 3) {
  const on = { drawn: [] as ((e: { n: number }) => void)[], shown: [] as ((e: { n: number; key: string }) => void)[] }
  const slots = Array.from({ length: pages }, () => document.createElement('div'))
  /** slot n shows the content `key`, in place of what it showed: the stack's swap, then its telling */
  function show(n: number, key: string) {
    const slot = slots[n - 1] as HTMLElement
    const holder = document.createElement('div')
    holder.className = 'axt-slot-view'
    holder.dataset.key = key
    holder.append(document.createElement('canvas'))
    const was = slot.querySelector('.axt-slot-view')
    if (was) was.replaceWith(holder)
    else slot.append(holder)
    for (const f of [...on.shown]) f({ n, key })
    for (const f of [...on.drawn]) f({ n })
  }
  /** the page in view (0: none) */
  let view = 0
  const stack = {
    inView: (n: number) => n === view,
    page: (n: number) => slots[n - 1] ?? null,
    viewport: () => ({
      viewBox: [0, 0, 612, 792],
      rotation: 0,
      width: 612,
      convertToViewportPoint: (x: number, y: number) => [x, 792 - y],
    }),
    on: (k: 'drawn' | 'shown', f: never) => {
      on[k].push(f)
      return () => void on[k].splice(on[k].indexOf(f), 1)
    },
  } as unknown as Stack
  const over = (n: number) => [...(slots[n - 1] as HTMLElement).querySelectorAll<HTMLElement>('[data-axt-glance]')]
  const see = (n: number) => {
    view = n
  }
  return { stack, show, over, slot: (n: number) => slots[n - 1] as HTMLElement, view: see }
}

/** the fades of the test, each ended when the test says */
let fades: (() => void)[] = []
const deps = (p: ReturnType<typeof pane>, o: Partial<GlanceDeps> = {}): GlanceDeps => ({
  stack: p.stack,
  doc: () => ({ getPage: async () => ({}) }) as never,
  served: { faces: { ready: async () => {}, classOf: () => 'f' }, ahead: async () => {} } as never,
  lay: Promise.resolve(lay),
  cjk: ['400 100px "cjk"'],
  ask: async (units) => units.map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }) as never),
  lang: () => 'fr',
  wanted: () => true,
  ...o,
})
/** every task queued so far run */
const settled = () => new Promise((f) => setTimeout(f))

beforeEach(() => {
  read.name = false
  fades = []
  Element.prototype.animate = (() => ({ finished: new Promise<void>((f) => fades.push(f)) })) as never
})

describe('a page’s glance on its slot', () => {
  it('comes over arXiv’s page once the pane has drawn it, and is told once its fade is over', async () => {
    const p = pane()
    const told: number[] = []
    glance(deps(p, { told: (n) => told.push(n) }))
    await settled()
    expect(p.over(1)).toHaveLength(0)
    p.show(1, 'left')
    await settled()
    expect(p.over(1)).toHaveLength(1)
    expect(p.over(1)[0]?.textContent).toBe('texte')
    expect(told).toEqual([])
    fades[0]?.()
    await settled()
    expect(told).toEqual([1])
  })

  it('cuts its formulas onto the canvas the final page’s are cut onto: the sheet’s blend and its dimmed pages’, none of its own', async () => {
    const p = pane()
    glance(deps(p))
    p.show(1, 'left')
    await settled()
    const crops = p.over(1)[0]?.querySelector<HTMLCanvasElement>(':scope > canvas')
    expect(crops?.className).toBe('axt-crops')
    expect(crops?.getAttribute('style')).toBeNull()
    // (and the sheet's rules for it, light and dimmed: styles.ts)
    expect(SHEET).toMatch(/\.axt-over > canvas\.axt-crops \{[^}]*mix-blend-mode: darken/)
    expect(SHEET).toMatch(/\[data-axt-dim\][^{]*\.axt-over > canvas\.axt-crops[^{]*\{ filter: invert/)
    expect(SHEET).toMatch(/\[data-axt-dim\][^{]*\.axt-over > canvas\.axt-crops[^{]*\{ mix-blend-mode: lighten/)
  })

  it('stays whatever its slot draws under it: the page’s own view where its rows never come or its prepare failed, the page again after the reader went away and came back, at another zoom', async () => {
    const p = pane()
    glance(deps(p))
    p.show(1, 'left')
    await settled()
    const el = p.over(1)[0]
    for (const key of ['original', 'left', 'original']) {
      p.show(1, key)
      // (and every fade begun so far over: nothing of it was on its way out)
      for (const f of fades.splice(0)) f()
      await settled()
      expect(p.over(1)).toEqual([el])
    }
    // (its frame is the slot's at any zoom: stated in the slot's own scale, never in pixels)
    expect(el?.style.getPropertyValue('--axt-frame-w')).toBe('calc(var(--total-scale-factor) * 612px)')
  })

  it('gives way to its final page alone: in the task the slot shows it, the glance still whole over it, gone once it has faded, and never again', async () => {
    const p = pane()
    glance(deps(p))
    p.show(1, 'left')
    await settled()
    fades[0]?.()
    const el = p.over(1)[0]
    p.show(1, 'laid:7')
    // (the final page under it, the glance over it: a whole page in every frame of the change)
    expect(p.slot(1).querySelector<HTMLElement>('.axt-slot-view')?.dataset.key).toBe('laid:7')
    expect(p.over(1)).toEqual([el])
    fades[1]?.()
    await settled()
    expect(p.over(1)).toHaveLength(0)
    p.show(1, 'left')
    await settled()
    expect(p.over(1)).toHaveLength(0)
  })

  it('gives way page by page, each to its own final page whatever commit it is of and in whatever order they come; the other pages’ stand meanwhile', async () => {
    const p = pane()
    glance(deps(p))
    for (const n of [1, 2, 3]) p.show(n, 'left')
    await settled()
    for (const f of fades.splice(0)) f()
    const standing = () => [1, 2, 3].map((n) => p.over(n).length)
    expect(standing()).toEqual([1, 1, 1])
    // (the pages of the layer come as they are laid: page 3's of one commit, page 1's of a later one, page 2 last)
    for (const [n, key, left] of [
      [3, 'laid:7', [1, 1, 0]],
      [1, 'laid:12', [0, 1, 0]],
      [2, 'laid:12', [0, 0, 0]],
    ] as const) {
      p.show(n, key)
      expect(standing()).toEqual([1, 2, 3].map((m) => (m === n ? 1 : left[m - 1])))
      for (const f of fades.splice(0)) f()
      await settled()
      expect(standing()).toEqual(left)
    }
  })

  it('is never drawn over a final page that came before its answer', async () => {
    const p = pane()
    let answer: () => void = () => {}
    const asked = new Promise<void>((f) => {
      answer = f
    })
    glance(
      deps(p, {
        ask: async () => {
          await asked
          return []
        },
      }),
    )
    p.show(1, 'left')
    await settled()
    p.show(1, 'laid:3')
    answer()
    await settled()
    expect(p.over(1)).toHaveLength(0)
  })

  it('goes at once, every page’s, where the reader asks another language or hides the translation (dispose)', async () => {
    const p = pane()
    const g = glance(deps(p))
    p.show(1, 'left')
    p.show(2, 'left')
    await settled()
    expect([p.over(1).length, p.over(2).length]).toEqual([1, 1])
    g.dispose()
    expect([p.over(1).length, p.over(2).length]).toEqual([0, 0])
    p.show(1, 'left')
    await settled()
    expect(p.over(1)).toHaveLength(0)
  })

  it('is drawn only once its lay waits for no face, and asks none from then on: no frame of it stands in a face that is not its own', async () => {
    const p = pane(2)
    /** the pages whose face is in the document; each ask of a face, ended when the test says */
    const inn = new Set<number>()
    const asks: (() => void)[] = []
    const waiting: Lay = (part, rows) =>
      inn.has(part.page)
        ? lay(part, rows)
        : { ...lay(part, rows), wait: { rows: [], faces: [['400 100px f', 'texte']] } }
    const faces = { classOf: () => 'f', ready: () => new Promise<void>((f) => asks.push(f)) }
    glance(deps(p, { lay: Promise.resolve(waiting), served: { faces, ahead: async () => {} } as never }))
    p.show(1, 'left')
    p.show(2, 'left')
    await settled()
    expect([p.over(1).length, p.over(2).length]).toEqual([0, 0])
    // (page 1's face comes; page 2's ask ends without it, a slice that failed: its lay waits still)
    const asked = asks.length
    inn.add(1)
    for (const end of asks) end()
    await settled()
    expect([p.over(1).length, p.over(2).length]).toEqual([1, 0])
    fades[0]?.()
    p.show(1, 'original')
    p.show(2, 'original')
    await settled()
    expect([p.over(1).length, p.over(2).length]).toEqual([1, 0])
    expect(asks).toHaveLength(asked)
  })

  it('is drawn for the first pages alone, and for none once it is no longer wanted', async () => {
    const p = pane(4)
    let wanted = true
    glance(deps(p, { wanted: () => wanted }))
    p.show(4, 'left')
    await settled()
    expect(p.over(4)).toHaveLength(0)
    wanted = false
    p.show(1, 'left')
    await settled()
    expect(p.over(1)).toHaveLength(0)
  })
})

describe('a glance’s asks of the host', () => {
  /** each ask of the host, answered or refused when the test says; given up with its signal, as a host must */
  function host() {
    const all: { page: number; signal: AbortSignal; answer(): void; refuse(e?: unknown): void }[] = []
    const ask: GlanceDeps['ask'] = (units, page, signal) =>
      new Promise((f, r) => {
        signal.addEventListener('abort', () => r(signal.reason))
        all.push({
          page,
          signal,
          answer: () => f(units.map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }) as never)),
          refuse: (e = new Error('glance: 503')) => r(e),
        })
      })
    return { all, ask, pages: () => all.map((a) => a.page) }
  }
  const busy = (afterMs: number) => Object.assign(new Error('glance: 503'), { afterMs })

  it('has one on its way at a time: the page in view’s first, then the pages in their order', async () => {
    const p = pane()
    const h = host()
    p.show(1, 'left')
    p.show(2, 'left')
    p.show(3, 'left')
    p.view(2)
    glance(deps(p, { ask: h.ask }))
    await settled()
    expect(h.pages()).toEqual([2])
    // (the reader goes on to page 3 while page 2's answer comes: its ask is the next, ahead of page 1's)
    p.view(3)
    h.all[0]?.answer()
    await settled()
    expect(h.pages()).toEqual([2, 3])
    h.all[1]?.answer()
    await settled()
    expect(h.pages()).toEqual([2, 3, 1])
    h.all[2]?.answer()
    await settled()
    expect([p.over(1).length, p.over(2).length, p.over(3).length]).toEqual([1, 1, 1])
    expect(h.pages()).toHaveLength(3)
  })

  /** the served faces, each head asked of them kept: its fonts, how many slices, and whether it is still wanted */
  function heads() {
    const all: { fonts: readonly string[]; k: number; wanted(): boolean }[] = []
    const served = {
      faces: { ready: async () => {}, classOf: () => 'f' },
      ahead: async (fonts: readonly string[], k: number, wanted: () => boolean) => void all.push({ fonts, k, wanted }),
    } as never
    return { all, served }
  }

  it('reads the head of the target’s CJK text face while its first answer comes: asked with the first ask, once a glance, the text face alone, and let go when an answer has come', async () => {
    const p = pane()
    const h = host()
    const f = heads()
    glance(deps(p, { ask: h.ask, served: f.served }))
    await settled()
    // (nothing asked of the host yet: no head read ahead of an ask)
    expect(f.all).toEqual([])
    p.show(1, 'left')
    p.show(2, 'left')
    await settled()
    expect(h.pages()).toEqual([1])
    expect(f.all.map((a) => [a.fonts, a.k])).toEqual([[['400 100px "cjk"'], 12]])
    expect(f.all[0]?.wanted()).toBe(true)
    // (the answer in: a slice of the head not sent yet gives way to those its text needs; the next page's ask reads no head)
    h.all[0]?.answer()
    await settled()
    expect(f.all[0]?.wanted()).toBe(false)
    expect(h.pages()).toEqual([1, 2])
    h.all[1]?.answer()
    await settled()
    expect(f.all).toHaveLength(1)
  })

  it('keeps the head wanted while a page refused waits to be asked again, and lets it go with the glance (dispose) or once the glance is no longer wanted', async () => {
    vi.useFakeTimers()
    try {
      const p = pane()
      const h = host()
      const f = heads()
      let wanted = true
      const g = glance(deps(p, { ask: h.ask, served: f.served, wanted: () => wanted }))
      p.show(1, 'left')
      await vi.advanceTimersByTimeAsync(0)
      h.all[0]?.refuse(busy(1500))
      await vi.advanceTimersByTimeAsync(1000)
      // (no answer yet: the page is asked once more in half a second)
      expect(f.all[0]?.wanted()).toBe(true)
      wanted = false
      expect(f.all[0]?.wanted()).toBe(false)
      wanted = true
      g.dispose()
      expect(f.all[0]?.wanted()).toBe(false)
      expect(f.all).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads no head where nothing is asked: a page whose blocks are names alone', async () => {
    read.name = true
    const p = pane()
    const h = host()
    const f = heads()
    glance(deps(p, { ask: h.ask, served: f.served }))
    p.show(1, 'left')
    await settled()
    expect(p.over(1)).toHaveLength(1)
    expect(f.all).toEqual([])
  })

  it('asks nothing of a page whose blocks are names alone, and draws it: the typesetter has their words', async () => {
    read.name = true
    const p = pane()
    const h = host()
    glance(deps(p, { ask: h.ask }))
    p.show(1, 'left')
    await settled()
    expect(h.pages()).toEqual([])
    expect(p.over(1)).toHaveLength(1)
  })

  it('asks a page refused once more, at the time the host says and not before, no other page’s ask ahead of it; a page refused twice is given up, arXiv’s page left, and never asked again', async () => {
    vi.useFakeTimers()
    try {
      const p = pane()
      const h = host()
      glance(deps(p, { ask: h.ask }))
      p.show(1, 'left')
      p.show(2, 'left')
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([1])
      h.all[0]?.refuse(busy(1500))
      await vi.advanceTimersByTimeAsync(1499)
      expect(h.pages()).toEqual([1])
      await vi.advanceTimersByTimeAsync(1)
      expect(h.pages()).toEqual([1, 1])
      h.all[1]?.refuse(busy(1500))
      await vi.advanceTimersByTimeAsync(5_000)
      expect(h.pages()).toEqual([1, 1, 2])
      h.all[2]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect([p.over(1).length, p.over(2).length]).toEqual([0, 1])
      p.show(1, 'original')
      await vi.advanceTimersByTimeAsync(60_000)
      expect(h.pages()).toEqual([1, 1, 2])
      expect(p.over(1)).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not ask again a page refused for good (no time said: afterMs null), nor one told to wait longer than an answer is waited for', async () => {
    vi.useFakeTimers()
    try {
      const p = pane()
      const h = host()
      glance(deps(p, { ask: h.ask }))
      p.show(1, 'left')
      p.show(2, 'left')
      await vi.advanceTimersByTimeAsync(0)
      h.all[0]?.refuse(Object.assign(new Error('glance: 413'), { afterMs: null }))
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([1, 2])
      h.all[1]?.refuse(busy(3_600_000))
      await vi.advanceTimersByTimeAsync(3_700_000)
      expect(h.pages()).toEqual([1, 2])
      expect([p.over(1).length, p.over(2).length]).toEqual([0, 0])
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives an ask 20 s, then asks the page once more, a second later, as one whose ask the network failed', async () => {
    vi.useFakeTimers()
    try {
      const p = pane()
      const h = host()
      glance(deps(p, { ask: h.ask }))
      p.show(1, 'left')
      await vi.advanceTimersByTimeAsync(19_999)
      expect(h.all[0]?.signal.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(h.all[0]?.signal.aborted).toBe(true)
      await vi.advanceTimersByTimeAsync(999)
      expect(h.pages()).toEqual([1])
      await vi.advanceTimersByTimeAsync(1)
      expect(h.pages()).toEqual([1, 1])
      h.all[1]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect(p.over(1)).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('ends with its glance (dispose): the ask on its way given up, and nothing asked, laid or drawn from then on, whatever of it comes back later', async () => {
    const p = pane()
    const h = host()
    let lays = 0
    const counted: Lay = (part, rows) => {
      lays++
      return lay(part, rows)
    }
    /** page 2's read, ended when the test says */
    let read: () => void = () => {}
    const doc = {
      getPage: (n: number) => (n === 2 ? new Promise((f) => (read = () => f({}))) : Promise.resolve({})),
    }
    const g = glance(deps(p, { ask: h.ask, lay: Promise.resolve(counted), doc: () => doc as never }))
    p.show(1, 'left')
    p.show(2, 'left')
    await settled()
    expect(h.pages()).toEqual([1])
    const before = lays
    g.dispose()
    expect(h.all[0]?.signal.aborted).toBe(true)
    // (page 2's read comes back, and a host that answers page 1 all the same)
    read()
    h.all[0]?.answer()
    await settled()
    expect(h.pages()).toEqual([1])
    expect(lays).toBe(before)
    expect([p.over(1).length, p.over(2).length]).toEqual([0, 0])
  })

  it('draws nothing where it ended in the very task its page was laid', async () => {
    const p = pane()
    let laid = 0
    const g = glance(
      deps(p, {
        lay: Promise.resolve(((part, rows) => {
          // (the answer's rows laid twice: for the faces they wait for, then for the drawing; the glance ends in the second)
          if ((rows.get('u1') as { by?: string } | undefined)?.by === 'mt' && ++laid === 2) g.dispose()
          return lay(part, rows)
        }) as Lay),
      }),
    )
    p.show(1, 'left')
    await settled()
    expect(laid).toBe(2)
    expect(p.over(1)).toHaveLength(0)
  })

  it('asks nothing more once the glance is no longer wanted (the layer in): not the page refused then, not the page waiting its turn, not a page drawn after', async () => {
    vi.useFakeTimers()
    try {
      const p = pane()
      const h = host()
      let wanted = true
      glance(deps(p, { ask: h.ask, wanted: () => wanted }))
      p.show(1, 'left')
      p.show(2, 'left')
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([1])
      wanted = false
      p.show(3, 'left')
      h.all[0]?.refuse(busy(1000))
      await vi.advanceTimersByTimeAsync(60_000)
      expect(h.pages()).toEqual([1])
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves no timer behind once it is disposed: neither the ask’s limit nor a wait to ask again', async () => {
    vi.useFakeTimers()
    try {
      const p = pane()
      const h = host()
      const g = glance(deps(p, { ask: h.ask }))
      p.show(1, 'left')
      await vi.advanceTimersByTimeAsync(0)
      expect(vi.getTimerCount()).toBe(1)
      g.dispose()
      await vi.advanceTimersByTimeAsync(0)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('takes a refusal that comes before the typesetter is in as the page’s: no rejection left unhandled', async () => {
    const p = pane()
    const h = host()
    const unhandled: unknown[] = []
    const seen = (e: unknown) => unhandled.push(e)
    process.on('unhandledRejection', seen)
    try {
      let typesetter: (l: Lay) => void = () => {}
      glance(deps(p, { ask: h.ask, lay: new Promise((f) => (typesetter = f)) }))
      p.show(1, 'left')
      await settled()
      h.all[0]?.refuse(busy(0))
      await settled()
      await settled()
      expect(h.pages()).toEqual([1, 1])
      h.all[1]?.refuse()
      await settled()
      typesetter(lay)
      await settled()
      expect(p.over(1)).toHaveLength(0)
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', seen)
    }
  })
})
