// The composer's rules carried from today's layer side (docs/PDF-READER.md §11.8), on a stand-in of the page stack (no PDF.js, no
// drawing: a page "is put in place" when the test says so, as the stack's swap tells it) and a clock moved by hand: laying one page
// at a time (the hold), what stays the original's, the stall clock, failures asked again, another target and the toggles in
// place, the translating marks, the pages ahead, the faces' wave; and the faces' own rules (four at a time, asked once, a lasting
// answer never asked again); the served faces' tables that cannot be had under it (no lay, no table asked again and again), and
// a slice lost for now asked again at the session's pace while a page needs it, its pages laid again in place when it comes.
import { type OutPiece, type Part, type Placed, type Row, toggleKind } from '@readarxiv/format'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AHEAD_SETTLE_MS,
  type Composer,
  createComposer,
  HOLD_MS,
  PAGE_MS,
  type RowsSource,
} from '../src/compose/composer.ts'
import { createFaces, type Faces, WAVE_SLOTS } from '../src/compose/faces.ts'
import type { Groups } from '../src/compose/groups.ts'
import type { Lay, Laid, Page, Rows } from '../src/compose/page.ts'
import { cropsAway, detailBoxOf, holeOf } from '../src/compose/paint.ts'
import { createServed, type Served } from '../src/compose/served.ts'
import { ATTRIBUTE, decidedFor, PROBE_TEXT } from '../src/compose/text-rendering.ts'
import { BACKOFF_MS } from '../src/session/machine.ts'
import type { Kit } from '../src/pdfjs/kit.ts'
import type { Clock } from '../src/stack/clock.ts'
import { layPage, rulesFor } from '@readarxiv/typeset'
import { kindShown, leftKinds } from '../src/compose/classes.ts'
import type { DetailArea, Drawn, PageContent, Stack, StackEvents, ViewContent } from '../src/stack/stack.ts'

// ---------------------------------------------------------------- the stand-ins
function handClock() {
  let now = 0,
    id = 0
  const timers = new Map<number, { at: number; f: () => void }>()
  const clock: Clock & { advance(ms: number): void } = {
    now: () => now,
    later(f, ms) {
      timers.set(++id, { at: now + ms, f })
      return id
    },
    clear: (t) => void timers.delete(t),
    frame(f) {
      timers.set(++id, { at: now, f })
      return id
    },
    cancel: (t) => void timers.delete(t),
    advance(ms) {
      const end = now + ms
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!due) break
        timers.delete(due[0])
        now = Math.max(now, due[1].at)
        due[1].f()
      }
      now = end
    },
  }
  return clock
}
type FakeStack = Omit<Stack, 'ahead'> & {
  ahead: ReturnType<typeof vi.fn<(n: number, signal: AbortSignal) => Promise<boolean>>>
  setNear(ns: number[]): void
  put(n: number): void
  /** the slots whose drawing is left as it is (the stack's `stay`) */
  left: Set<number>
  refreshed: number[]
  /** each slot's drawing as the stack's read gives it (whole, in view or parked) */
  drawn: Map<number, Drawn>
}
function fakeStack(pages: number): FakeStack {
  const scroller = document.createElement('div')
  const element = document.createElement('div')
  scroller.append(element)
  document.body.append(scroller)
  const slots = Array.from({ length: pages }, (_, i) => {
    const d = document.createElement('div')
    d.dataset.pageNumber = String(i + 1)
    element.append(d)
    return d
  })
  const near = new Set<number>()
  const left = new Set<number>()
  const shown = new Map<number, string>()
  const listeners = new Map<string, Set<(e: unknown) => void>>()
  const tell = <K extends keyof StackEvents>(type: K, e: StackEvents[K]) => {
    for (const f of [...(listeners.get(type) ?? [])]) f(e)
  }
  let contentOf: (n: number) => PageContent | null = () => null
  const st = {
    element,
    pages,
    scale: 1,
    get contentOf() {
      return contentOf
    },
    set contentOf(f) {
      contentOf = f
    },
    refreshed: [] as number[],
    layout: async () => {},
    blank: () => {},
    setScale: () => tell('scale', { scale: 1 }),
    refresh(n?: number) {
      if (n) st.refreshed.push(n)
    },
    leftDrawn: () => {},
    dropKept: vi.fn(),
    ahead: vi.fn(async (_n: number, _s: AbortSignal) => true),
    drawn: new Map<number, Drawn>(),
    // (the stack's one answer: the drawing of the key asked, wherever it stands, read whole; none of another key)
    read: vi.fn(async <T>(n: number, key: string, _s: AbortSignal, f: (d: Drawn) => T) => {
      const d = st.drawn.get(n)
      return d && (shown.get(n) === key || contentOf(n)?.key === key) ? f(d) : null
    }),
    // (the scheduler's turn: at once here, none where the slot is to show another content or the signal gave it up)
    turn: vi.fn(async <T>(n: number, key: string, s: AbortSignal, f: () => Promise<T>) =>
      s.aborted || (shown.get(n) !== key && contentOf(n)?.key !== key) ? null : f(),
    ),
    page: (n: number) => slots[n - 1] ?? null,
    viewport: () => ({ viewBox: [0, 0, 600, 800], rotation: 0 }) as never,
    showing: (n: number) => shown.get(n) ?? null,
    near: (n: number) => near.has(n),
    inView: (n: number) => near.has(n),
    centre() {
      const ns = [...near].sort((a, b) => a - b)
      return ns.length ? (ns[Math.floor((ns.length - 1) / 2)] as number) : 0
    },
    drawing: () => false,
    focus: () => {},
    holdNear: () => {},
    hold: () => {},
    held: false,
    on(type: string, f: (e: unknown) => void) {
      const set = listeners.get(type) ?? new Set()
      listeners.set(type, set)
      set.add(f)
      return () => set.delete(f)
    },
    probe: () => ({}),
    dispose: () => scroller.remove(),
    setNear(ns: number[]) {
      for (const n of [...near])
        if (!ns.includes(n)) {
          near.delete(n)
          tell('near', { n, on: false })
        }
      for (const n of ns)
        if (!near.has(n)) {
          near.add(n)
          tell('near', { n, on: true })
        }
    },
    left,
    stays: (n: number) => left.has(n),
    /** the slot's content put in place, as the stack's swap tells it */
    put(n: number) {
      const c = contentOf(n)
      if (!c) return
      shown.set(n, c.key)
      tell('shown', { n, key: c.key, swapMs: 0, drawMs: 0 })
    },
  }
  return st as unknown as FakeStack
}
const box = (y: number): [number, number, number, number] => [50, y - 2, 300, y + 8]
/** a member on page `page` (one line at baseline 700 - 40·k), of `kind` */
const member = (ord: number, page: number, k: number, kind = 'para'): Placed =>
  ({
    ord,
    kind,
    text: `u${ord}`,
    lead: 12,
    style: { role: 'serif', size: 10 },
    align: 'j',
    lines: [[page, 0, 50, 300, 700 - 40 * k, 708 - 40 * k, 698 - 40 * k, 50, 300, 0]],
    room: { below: 0 },
  }) as unknown as Placed
const partOf = (page: number, members: Placed[]): Part =>
  ({ format: 1, page, paper: { faces: { fonts: [] } }, flows: [members] }) as unknown as Part
/** the stand-in of layPage: a member laid where its row is in and ok, waiting where it is missing and rows go on, else the
 *  original's; a face its kind names waited for until it is ready */
function standInLay(ready: Set<string> = new Set(['sans'])): Lay & { calls: number } {
  const lay = ((part: Part, rows: Rows) => {
    lay.calls++
    const ms = part.flows.flat()
    const missing = ms.filter((m) => !rows.get(m.text as string)).map((m) => m.text as string)
    const faces = ms
      .filter((m) => m.kind === 'needs-face' && !ready.has('cjk'))
      .map(() => ['cjk', 'x'] as [string, string])
    if ((missing.length && !rows.done) || faces.length)
      return {
        page: part.page,
        wait: { rows: rows.done ? [] : missing, faces },
        members: ms.map(
          (m) =>
            ({
              ord: m.ord,
              page: part.page,
              state: 'waiting',
              off: 0,
              lines: [],
              lit: { left: [[box(m.lines[0]?.[4] as number)]], right: [[box(m.lines[0]?.[4] as number)]], own: [] },
            }) as Laid,
        ),
        links: [],
      } satisfies Page
    return {
      page: part.page,
      wait: { rows: [], faces: [] },
      members: ms.map((m): Laid => {
        const r = rows.get(m.text as string)
        const y = m.lines[0]?.[4] as number
        return r?.ok
          ? {
              ord: m.ord,
              page: part.page,
              state: 'laid',
              off: 1,
              lines: [[y, 50, 300, [{ s: 'x', x: 50, face: 'sans', size: 10 }]]],
              lit: { left: [[box(y)]], right: [[box(y)]], own: [] },
            }
          : {
              ord: m.ord,
              page: part.page,
              state: r ? 'refused' : 'none',
              off: 0,
              lines: [],
              lit: { left: [[box(y)]], right: [[box(y)]], own: [] },
            }
      }),
      // (each of the part's links with its owner: one of a member laid moved over its drawing, 20 points left of A's box, as a
      // translation moves it; any other at A's box)
      links: (part.links ?? []).map((l) => {
        const ord = l.owner?.[0]
        const laid = ord !== undefined && !!rows.get(`u${ord}`)?.ok
        const [x0, y0, x1, y1] = l.box
        return [
          laid ? [x0 - 20, y0, x1 - 20, y1] : l.box,
          l.to,
          ...(ord !== undefined || l.border ? [ord] : []),
          ...(l.border ? [l.border] : []),
        ] as Page['links'][number]
      }),
    }
  }) as unknown as Lay & { calls: number }
  lay.calls = 0
  return lay
}
function rowsOf(target: string, ids: string[], done = false): RowsSource & { give(ids: string[]): void; end(): void } {
  const got = new Map<string, Row>(ids.map((id) => [id, { id, ok: true, content: [{ t: 'text', s: 'x' }], by: 't' }]))
  const ls = new Set<() => void>()
  const r = {
    target,
    done,
    get: (id: string) => got.get(id),
    on(f: () => void) {
      ls.add(f)
      return () => ls.delete(f)
    },
    give(more: string[]) {
      for (const id of more) got.set(id, { id, ok: true, content: [{ t: 'text', s: 'x' }], by: 't' })
      for (const f of [...ls]) f()
    },
    end() {
      r.done = true
      for (const f of [...ls]) f()
    },
  }
  return r
}
const groupsStub = (holds: (ord: number) => boolean = () => true): Groups =>
  ({
    allOn: Promise.resolve({}),
    laid: Promise.resolve({}),
    crops: Promise.resolve({}),
    ready: Promise.resolve(),
    has: () => true,
    holds,
    size: 10,
    set: vi.fn(() => []),
    clear: vi.fn(),
  }) as unknown as Groups
const facesStub = (loaded?: Set<string>): Faces & { waves: string[][]; probes: string[] } => {
  const waves: string[][] = []
  const probes: string[] = []
  return {
    waves,
    probes,
    classOf: () => 'f',
    familyOf: () => 'sans-serif',
    fontOf: () => '100px sans-serif',
    // (the text rendering's probe face, asked with the probe's text: none here, so the sheet's geometricPrecision)
    probeFace: async (text: string) => {
      probes.push(text)
      return null
    },
    // (a face asked with the texts the pages wait on it for: told here by the face, once a wave)
    ready: async (ids: Iterable<string | readonly [string, string]>) => {
      const list = [...new Set([...ids].map((x) => (typeof x === 'string' ? x : x[0])))]
      if (list.length) waves.push(list)
      for (const id of list) loaded?.add(id)
    },
    asked: 0,
    most: 0,
    dispose: () => {},
  }
}
const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0))
}

interface World {
  layer: { pages: number; part(n: number): Promise<Part | null> }
  stack: FakeStack
  clock: ReturnType<typeof handClock>
  composer: Composer
  lay: ReturnType<typeof standInLay>
  faces: ReturnType<typeof facesStub>
  warns: string[]
  aheadGo: ReturnType<typeof vi.fn>
  parts: Map<number, Part>
  failing: Set<number>
  settled: () => (n: number) => boolean
}
function world(
  o: {
    pages?: Map<number, Part>
    classes?: Record<'figures' | 'tables' | 'heads' | 'references' | 'names', boolean>
    original?: () => PageContent
    ahead?: number
    holds?: (ord: number) => boolean
    ready?: Set<string>
    lay?: ReturnType<typeof standInLay>
    faces?: ReturnType<typeof facesStub>
    root?: HTMLElement
    kit?: Kit
  } = {},
): World {
  const parts =
    o.pages ??
    new Map([1, 2, 3, 4, 5].map((n) => [n, partOf(n, [member(n * 10, n, 0), member(n * 10 + 1, n, 1)])] as const))
  const stack = fakeStack(Math.max(...parts.keys()))
  const clock = handClock()
  const lay = o.lay ?? standInLay(o.ready)
  const faces = o.faces ?? facesStub(o.ready)
  const warns: string[] = []
  const aheadGo = vi.fn()
  let settledFn: (n: number) => boolean = () => false
  const failing = new Set<number>()
  const composer = createComposer({
    stack: stack as unknown as Stack,
    kit: o.kit ?? ({} as never),
    faces,
    lay,
    unlaid: 'original',
    lang: () => 'de',
    links: { open: () => {}, follow: () => {}, unnamed: () => 'Link' },
    clock,
    original:
      o.original ?? ((_n, settled) => ({ key: settled ? 'own' : 'left', kind: 'skeleton' }) as unknown as PageContent),
    settle: (fn) => {
      settledFn = fn ?? (() => false)
    },
    aheadGo,
    ...(o.classes ? { classes: o.classes } : {}),
    ...(o.ahead !== undefined ? { ahead: o.ahead } : {}),
    ...(o.root ? { root: o.root } : {}),
    warn: (w) => warns.push(w),
  })
  composer.setDocuments({ original: {} as never, composed: {} as never, groups: groupsStub(o.holds) })
  const layer = {
    pages: parts.size,
    part: async (n: number) => {
      if (failing.has(n)) throw new Error('the network')
      return parts.get(n) ?? null
    },
  }
  return {
    layer,
    stack,
    clock,
    composer,
    lay,
    faces,
    warns,
    aheadGo,
    parts,
    failing,
    settled: () => settledFn,
  }
}
const open = (w: World, rows: RowsSource) => w.composer.setLayer(w.layer, rows)
const allIds = (w: World) => [...w.parts.values()].flatMap((p) => p.flows.flat().map((m) => m.text as string))

let saved: unknown
beforeEach(() => {
  saved = (globalThis as { scheduler?: unknown }).scheduler
  ;(globalThis as { scheduler?: unknown }).scheduler = undefined
})
afterEach(() => {
  ;(globalThis as { scheduler?: unknown }).scheduler = saved
  document.body.replaceChildren()
})

describe('every page laid for the PDF download (layAll, #685)', () => {
  it('lays every page over the rows as ended, and stops where its generation changes under it (another target, the toggles)', async () => {
    const w = world()
    open(w, rowsOf('de', allIds(w), true))
    const signal = new AbortController().signal
    const all = await w.composer.layAll({ signal, gen: w.composer.generation() })
    expect([...(all?.keys() ?? [])]).toEqual([1, 2, 3, 4, 5])
    const p = w.composer.layAll({ signal, gen: w.composer.generation() })
    w.composer.setClasses({ figures: false, tables: true, heads: true, references: true, names: true })
    await expect(p).rejects.toMatchObject({ name: 'GenerationChanged' })
    // (a generation asked of before: refused at once)
    await expect(w.composer.layAll({ signal, gen: w.composer.generation() - 1 })).rejects.toMatchObject({
      name: 'GenerationChanged',
    })
  })
})

describe('laying, one page at a time (layer-side.mjs hold)', () => {
  it('lays the middle page first and holds the next until it is in place, HOLD_MS at most', async () => {
    const w = world()
    w.stack.setNear([1, 2, 3])
    open(w, rowsOf('de', allIds(w)))
    await settle()
    expect(w.stack.refreshed.filter((n) => w.composer.laid(n))).toEqual([2])
    expect(w.composer.laid(1)).toBeNull()
    expect(w.composer.laid(3)).toBeNull()
    // (page 2 in place: the page after it, at an equal distance, next)
    w.stack.put(2)
    await settle()
    expect(w.composer.laid(3)).not.toBeNull()
    expect(w.composer.laid(1)).toBeNull()
    // (page 3 not put in place: page 1 waits HOLD_MS, then is laid)
    w.clock.advance(HOLD_MS - 1)
    await settle()
    expect(w.composer.laid(1)).toBeNull()
    w.clock.advance(1)
    await settle()
    expect(w.composer.laid(1)).not.toBeNull()
    // (the first page in place lets the pages ahead go)
    expect(w.aheadGo).toHaveBeenCalled()
  })
})

describe("a page's translation told on its way (LeftContent.soon): the right shows no original before it", () => {
  const soon = (w: World, n: number) => (w.stack.contentOf(n) as { soon?: boolean } | null)?.soon ?? false
  const original = () => ({ key: 'left', kind: 'left' }) as unknown as PageContent
  it('of a page whose part and rows are in hand, once a page of the paper has been laid: never of the first', async () => {
    // (every lay asks first: what the paper's first page is told as)
    const told: boolean[] = []
    const inner = standInLay()
    const lay = ((part, rows) => {
      told.push(soon(w, 1), soon(w, 2), soon(w, 3))
      return inner(part, rows)
    }) as typeof inner
    const w = world({ original, lay })
    const late = Promise.withResolvers<void>()
    const part = w.layer.part
    w.layer.part = async (n) => (n === 3 ? late.promise.then(() => part(n)) : part(n))
    w.stack.setNear([1, 2, 3])
    open(w, rowsOf('de', allIds(w), true))
    await settle()
    expect(told.slice(0, 3)).toEqual([false, false, false])
    // (page 2 laid and being drawn: page 1 waits for its turn alone, page 3 for its part)
    expect([w.composer.laid(2) !== null, soon(w, 1), soon(w, 3)]).toEqual([true, true, false])
    late.resolve()
    await settle()
    expect(soon(w, 3)).toBe(true)
  })
  it('of no page while the rows are still being made, nor of a layer or a target not laid yet', async () => {
    const w = world({ original })
    w.stack.setNear([1, 2, 3])
    const rows = rowsOf('de', allIds(w))
    open(w, rows)
    await settle()
    expect([w.composer.laid(2) !== null, soon(w, 1)]).toEqual([true, false])
    rows.end()
    expect(soon(w, 1)).toBe(true)
    // (another layer: none until its own first page is laid, then only a page whose own part has come)
    w.composer.setLayer({ ...w.layer, part: (n) => (n === 2 ? w.layer.part(n) : new Promise(() => {})) }, rows)
    expect(soon(w, 1)).toBe(false)
    await settle()
    expect([w.composer.laid(2) !== null, soon(w, 1)]).toEqual([true, false])
  })
  it('of a page whose part came while the target changed: read once, in hand for the target shown now, its members with it', async () => {
    const w = world({ original })
    const late = Promise.withResolvers<void>()
    const part = w.layer.part
    w.layer.part = async (n) => (n === 1 ? late.promise.then(() => part(n)) : part(n))
    w.stack.setNear([1, 2, 3])
    open(w, rowsOf('de', allIds(w), true))
    await settle()
    // (the same parts in another object: reader.ts makes one for each target)
    w.composer.setLayer({ ...w.layer }, rowsOf('fr', allIds(w), true))
    late.resolve()
    await settle()
    expect([w.composer.laid(2) !== null, soon(w, 1), w.composer.member(10)?.ord]).toEqual([true, true, 10])
  })
  it("of no page whose part came for the layer before: nor are its members this layer's", async () => {
    const w = world({ original })
    const late = Promise.withResolvers<void>()
    const part = w.layer.part
    w.layer.part = async (n) => (n === 1 ? late.promise.then(() => part(n)) : part(n))
    w.stack.setNear([1, 2, 3])
    open(w, rowsOf('de', allIds(w), true))
    await settle()
    w.composer.setLayer(
      { ...w.layer, part: (n) => (n === 1 ? new Promise(() => {}) : part(n)) },
      rowsOf('de', allIds(w), true),
    )
    late.resolve()
    await settle()
    expect([w.composer.laid(2) !== null, soon(w, 1), w.composer.member(10)]).toEqual([true, false, null])
  })
  it('of no page while no composed document is open: there is none to lay it on', async () => {
    const w = world({ original })
    w.stack.setNear([1, 2, 3])
    open(w, rowsOf('de', allIds(w), true))
    await settle()
    expect(soon(w, 1)).toBe(true)
    w.composer.setDocuments({ original: {} as never, composed: null, groups: null })
    expect(soon(w, 1)).toBe(false)
  })
})

describe('a commit gone far before it is in place (its drawing gone with its nearness, stack.ts goFar)', () => {
  it('holds no lay: the page the reader came to is laid at once, not HOLD_MS later', async () => {
    const w = world()
    w.stack.setNear([1, 2, 3])
    open(w, rowsOf('de', allIds(w)))
    await settle()
    w.stack.put(2)
    await settle()
    expect(w.composer.laid(3)).not.toBeNull()
    expect(w.composer.laid(1)).toBeNull()
    // (page 3 committed, its drawing on its way: a scroll takes it out of the near pages)
    w.stack.setNear([1, 2])
    await settle()
    expect(w.composer.laid(1)).not.toBeNull()
  })
  it('a jump sends several far at once: the new middle page laid at once; none of them stalled or let go however long they stay far', async () => {
    const w = world()
    w.stack.setNear([1, 2, 3])
    open(w, rowsOf('de', allIds(w)))
    await settle()
    expect(w.composer.laid(2)).not.toBeNull()
    w.stack.setNear([4, 5])
    await settle()
    expect(w.composer.laid(4)).not.toBeNull()
    w.stack.put(4)
    await settle()
    expect(w.composer.laid(5)).not.toBeNull()
    w.stack.put(5)
    w.clock.advance(PAGE_MS * 2)
    await settle()
    expect(w.composer.laid(2)).not.toBeNull()
    expect(w.composer.probe()).toMatchObject({ stalls: 0, uncommits: 0 })
    expect(w.warns).toEqual([])
  })
  it('near again and still not in place: its stall clock runs again from its return, and a page truly stuck is a stall', async () => {
    const w = world()
    w.stack.setNear([1, 2, 3])
    open(w, rowsOf('de', allIds(w)))
    await settle()
    w.stack.setNear([4, 5])
    await settle()
    w.stack.put(4)
    await settle()
    w.stack.put(5)
    w.clock.advance(PAGE_MS / 2)
    w.stack.setNear([1, 2, 3])
    await settle()
    // (pages 3 and 1 laid now and put in place; page 2 laid before, never)
    w.stack.put(3)
    await settle()
    w.stack.put(1)
    w.clock.advance(PAGE_MS - 1)
    expect(w.composer.laid(2)).not.toBeNull()
    expect(w.composer.probe().stalls).toBe(0)
    w.clock.advance(1)
    expect(w.composer.laid(2)).toBeNull()
    expect(w.settled()(2)).toBe(true)
    expect(w.composer.probe().stalls).toBe(1)
    expect(w.warns).toEqual(['wait'])
  })
  it('its drawing put in place far all the same (one a read waits for) moves no hold and no stall clock, and leaves it laid', async () => {
    const w = world()
    w.stack.setNear([1, 2, 3])
    open(w, rowsOf('de', allIds(w)))
    await settle()
    w.stack.setNear([4, 5])
    await settle()
    expect(w.composer.laid(4)).not.toBeNull()
    // (page 4 holds the next lay; page 2's drawing comes in, far)
    w.stack.put(2)
    await settle()
    expect(w.composer.laid(5)).toBeNull()
    w.stack.put(4)
    await settle()
    expect(w.composer.laid(5)).not.toBeNull()
    w.stack.put(5)
    // (back near: in place, so no clock runs for it; pages 3 and 1 laid now and put in place)
    w.stack.setNear([1, 2, 3])
    await settle()
    w.stack.put(3)
    await settle()
    w.stack.put(1)
    w.clock.advance(PAGE_MS * 2)
    await settle()
    expect(w.composer.laid(2)).not.toBeNull()
    expect(w.composer.probe()).toMatchObject({ stalls: 0 })
    expect(w.warns).toEqual([])
  })
  // (the stack moves the view's pages first and then tells each page's nearness, one page at a time, in the pages' order
  // (stack.ts): the next lay is picked once the whole jump is told, not from the pages the jump is still sending far)
  it('a jump away from a page holding the lay, the next page of the old view slow to read: the page the reader came to is laid at once, the old one never', async () => {
    const w = world()
    const read = w.layer.part
    let release = () => {}
    const late = new Promise<void>((go) => {
      release = go
    })
    w.layer.part = async (n) => {
      if (n === 3) await late
      return read(n)
    }
    w.stack.setNear([1, 2, 3])
    open(w, rowsOf('de', allIds(w)))
    await settle()
    expect(w.composer.laid(2)).not.toBeNull()
    w.stack.centre = () => 4
    w.stack.setNear([4, 5])
    await settle()
    expect(w.composer.laid(4)).not.toBeNull()
    release()
    await settle()
    w.clock.advance(HOLD_MS)
    await settle()
    expect(w.composer.laid(3)).toBeNull()
  })
  it('a jump away from a page holding the lay, the next page of the old view read already: no page gone far is laid', async () => {
    const w = world()
    w.stack.setNear([1, 2, 3])
    open(w, rowsOf('de', allIds(w)))
    await settle()
    w.stack.centre = () => 4
    w.stack.setNear([4, 5])
    await settle()
    expect(w.composer.laid(4)).not.toBeNull()
    w.stack.put(4)
    await settle()
    w.clock.advance(HOLD_MS)
    await settle()
    expect(w.composer.laid(1)).toBeNull()
    expect(w.composer.laid(3)).toBeNull()
  })
  it('a page not holding the lay gone far: the page holding it holds it still, and the far one is never stalled', async () => {
    const w = world()
    w.stack.setNear([1, 2, 3])
    open(w, rowsOf('de', allIds(w)))
    await settle()
    // (page 2's hold run out: page 3 laid, holding the lay; page 2 committed, not in place)
    w.clock.advance(HOLD_MS)
    await settle()
    expect(w.composer.laid(3)).not.toBeNull()
    w.stack.setNear([3, 4])
    await settle()
    expect(w.composer.laid(4)).toBeNull()
    w.stack.put(3)
    await settle()
    expect(w.composer.laid(4)).not.toBeNull()
    w.stack.put(4)
    w.clock.advance(PAGE_MS * 2)
    await settle()
    expect(w.composer.laid(2)).not.toBeNull()
    expect(w.composer.probe()).toMatchObject({ stalls: 0, uncommits: 0 })
    expect(w.warns).toEqual([])
  })
})

describe("a muted commit's drawing put in place while its page waits for the faces of its next lay", () => {
  for (const far of [false, true])
    it(`lets no lay go before those faces are in${far ? ' (the page gone far and near again)' : ''}`, async () => {
      const loaded = new Set<string>()
      const faces = heldFaces(loaded)
      const pages = new Map([
        [2, partOf(2, [member(20, 2, 0), member(21, 2, 1, 'face:z')])],
        [3, partOf(3, [member(30, 3, 0)])],
      ])
      const w = world({ pages, lay: waitingLay(loaded), faces })
      w.stack.setNear([2])
      const rows = rowsOf('de', ['u20', 'u30'], true)
      open(w, rows)
      await settle()
      const key = w.stack.contentOf(2)?.key
      expect(w.composer.laid(2)).not.toBeNull()
      // (the row of page 2's second member in: its lay again needs a face not in, the commit before kept, muted)
      rows.give(['u21'])
      await settle()
      expect(w.composer.muted(2)).toBe(true)
      if (far) w.stack.setNear([])
      w.stack.setNear([2, 3])
      await settle()
      if (!faces.asked.length) {
        w.clock.advance(HOLD_MS)
        await settle()
      }
      expect(faces.asked).toEqual([['z']])
      expect(w.stack.contentOf(2)?.key).toBe(key)
      expect(w.composer.laid(3)).toBeNull()
      // (the muted commit's drawing put in place: page 2 waits for its faces still)
      w.stack.put(2)
      await settle()
      expect(w.composer.laid(3)).toBeNull()
    })
})

describe("the overlay's text rendering, decided once a reader (text-rendering.ts)", () => {
  it('is asked of the fixed probe when the pages are first to be laid, once, whatever the pages, targets and toggles', async () => {
    const root = document.createElement('div')
    document.body.append(root)
    const w = world({ root })
    w.stack.setNear([1, 2])
    expect(w.faces.probes).toEqual([])
    open(w, rowsOf('de', allIds(w)))
    await settle()
    expect(w.faces.probes).toEqual([PROBE_TEXT])
    // (another target, a toggle: the same decision)
    open(w, rowsOf('fr', allIds(w)))
    w.composer.setClasses({ figures: false, tables: true, heads: true, references: true, names: true })
    await settle()
    expect(w.faces.probes).toEqual([PROBE_TEXT])
    w.composer.dispose()
  })

  it('is the answer a glance had in the same faces before it: probed no second time, and left on the root as the code goes, the glance drawn by it standing still', async () => {
    const root = document.createElement('div')
    const w = world({ root })
    await decidedFor(root, w.faces)
    expect(w.faces.probes).toEqual([PROBE_TEXT])
    root.setAttribute(ATTRIBUTE, 'auto')
    w.stack.setNear([1])
    open(w, rowsOf('de', allIds(w)))
    await settle()
    expect(w.faces.probes).toEqual([PROBE_TEXT])
    w.composer.dispose()
    expect(root.getAttribute(ATTRIBUTE)).toBe('auto')
  })
})

describe("what stays the original's", () => {
  it('a page with no part, one that hides nothing, and a member whose groups the document lacks', async () => {
    const pages = new Map([
      [1, partOf(1, [member(10, 1, 0)])],
      [3, partOf(3, [member(30, 3, 0), member(31, 3, 1)])],
    ])
    const w = world({ pages: new Map([...pages, [2, null as unknown as Part]]), holds: (ord) => ord !== 31 })
    w.stack.setNear([1, 2, 3])
    // (no row of page 1's unit: laid with nothing; page 2 has no part; page 3's second member's group missing)
    open(w, rowsOf('de', ['u30', 'u31'], true))
    await settle()
    w.stack.put(3)
    await settle()
    w.clock.advance(HOLD_MS)
    await settle()
    expect(w.composer.laid(1)).toBeNull()
    expect(w.composer.laid(2)).toBeNull()
    expect(w.settled()(1)).toBe(true)
    expect(w.settled()(2)).toBe(true)
    const p3 = w.composer.laid(3) as Page
    expect(p3.members.map((m) => m.state)).toEqual(['laid', 'unwrapped'])
    expect(w.settled()(3)).toBe(false)
  })
  it('a page whose every translated member is held as the original is told settled, its Page read by page(n) (Codex on #689)', async () => {
    // (both rows accepted, both members' groups missing from the composed document: each member unwrapped, the page hides
    // nothing and stays arXiv's; no commit, so no `laid`: what the reader counts as held reads it by `settled` and page(n))
    const w = world({ pages: new Map([[1, partOf(1, [member(10, 1, 0), member(11, 1, 1)])]]), holds: () => false })
    const told: { n: number }[] = []
    const laid: number[] = []
    w.composer.on('settled', (e) => told.push(e))
    w.composer.on('laid', (e) => laid.push(e.n))
    w.stack.setNear([1])
    open(w, rowsOf('de', ['u10', 'u11'], true))
    await settle()
    expect(w.composer.laid(1)).toBeNull()
    expect(w.settled()(1)).toBe(true)
    expect(laid).toEqual([])
    expect(told).toEqual([{ n: 1 }])
    expect(w.composer.page(1)?.members.map((m) => m.state)).toEqual(['unwrapped', 'unwrapped'])
  })
  it('a member left unwrapped keeps its links at A’s boxes, over the original’s text (Codex on #626)', async () => {
    // (Page.links held the unwrapped member's links where its translation, now not drawn, had moved them: over the original's
    // text, opening from words they are not on; the laid member's stay moved, a link of no member's at its box; each with its
    // own annotation's border)
    const links: NonNullable<Part['links']> = [
      { box: [100, 698, 140, 708], to: { url: 'https://example.org/a' }, owner: [30, ''] },
      { box: [100, 658, 140, 668], to: { url: 'https://example.org/b' }, owner: [31, ''], border: [1, 0x00ffff] },
      { box: [400, 600, 440, 610], to: { dest: 'sec.1' } },
    ]
    const part = { ...partOf(3, [member(30, 3, 0), member(31, 3, 1)]), links } as Part
    const w = world({ pages: new Map([[3, part]]), holds: (ord) => ord !== 31 })
    w.stack.setNear([3])
    open(w, rowsOf('de', ['u30', 'u31'], true))
    await settle()
    const p3 = w.composer.laid(3) as Page
    expect(p3.members.map((m) => m.state)).toEqual(['laid', 'unwrapped'])
    expect(p3.links.map(([b, to]) => [b, to])).toEqual([
      [[80, 698, 120, 708], { url: 'https://example.org/a' }],
      [[400, 600, 440, 610], { dest: 'sec.1' }],
      [[100, 658, 140, 668], { url: 'https://example.org/b' }],
    ])
    expect(p3.links[2]).toEqual([[100, 658, 140, 668], { url: 'https://example.org/b' }, 31, [1, 0x00ffff], ''])
  })
})

describe('the stall clock and failures', () => {
  it("a commit not in place PAGE_MS later is the original's, warned once, asked again on the next scroll", async () => {
    const w = world({ pages: new Map([[1, partOf(1, [member(10, 1, 0)])]]) })
    w.stack.setNear([1])
    // (rows not in: waiting is never a stall, whatever the time)
    const rows = rowsOf('de', [])
    open(w, rows)
    await settle()
    w.clock.advance(PAGE_MS * 2)
    expect(w.settled()(1)).toBe(false)
    expect(w.warns).toEqual([])
    // (the clock starts at the commit)
    rows.give(['u10'])
    await settle()
    expect(w.composer.laid(1)).not.toBeNull()
    w.clock.advance(PAGE_MS - 1)
    expect(w.settled()(1)).toBe(false)
    w.clock.advance(1)
    expect(w.settled()(1)).toBe(true)
    expect(w.composer.laid(1)).toBeNull()
    expect(w.warns).toEqual(['wait'])
    // (the next scroll asks it again)
    w.stack.element.parentElement?.dispatchEvent(new Event('scroll'))
    await settle()
    expect(w.settled()(1)).toBe(false)
    expect(w.composer.laid(1)).not.toBeNull()
    w.stack.put(1)
    w.clock.advance(PAGE_MS * 2)
    expect(w.composer.laid(1)).not.toBeNull()
    expect(w.warns).toEqual(['wait'])
  })
  it('a page whose part fails shows the original, asked again on coming near and on a zoom', async () => {
    const w = world({ pages: new Map([[1, partOf(1, [member(10, 1, 0)])]]) })
    w.failing.add(1)
    w.stack.setNear([1])
    open(w, rowsOf('de', ['u10'], true))
    await settle()
    expect(w.settled()(1)).toBe(true)
    expect(w.warns).toEqual(['a page of the layer'])
    w.failing.delete(1)
    w.stack.setNear([])
    w.stack.setNear([1])
    await settle()
    expect(w.composer.laid(1)).not.toBeNull()
    expect(w.settled()(1)).toBe(false)
    // (a zoom asks a failed page again too)
    const w2 = world({ pages: new Map([[1, partOf(1, [member(10, 1, 0)])]]) })
    w2.failing.add(1)
    w2.stack.setNear([1])
    open(w2, rowsOf('de', ['u10'], true))
    await settle()
    w2.failing.delete(1)
    w2.stack.setScale(2)
    await settle()
    expect(w2.composer.laid(1)).not.toBeNull()
  })
})

describe('another target, the toggles (a generation in place)', () => {
  it("keeps a page laid until the new target's commit, muted meanwhile; its kept drawings let go; the left untouched", async () => {
    const w = world()
    w.stack.setNear([1])
    open(w, rowsOf('de', allIds(w)))
    await settle()
    w.stack.put(1)
    const was = w.stack.showing(1)
    expect(was).toMatch(/^laid:/)
    // (another target, its rows not in yet: the page keeps the target before, muted)
    const fr = rowsOf('fr', [])
    open(w, fr)
    await settle()
    expect(w.stack.dropKept).toHaveBeenCalled()
    expect(w.composer.laid(1)).not.toBeNull()
    expect(w.composer.muted(1)).toBe(true)
    expect(w.stack.contentOf(1)?.key).toBe(was)
    // (its rows in: the new target's commit, not muted)
    fr.give(allIds(w))
    await settle()
    expect(w.stack.contentOf(1)?.key).not.toBe(was)
    expect(w.composer.muted(1)).toBe(false)
  })
  it('a page gone far with the drawing of the generation before lets it go where its own waits for its turn alone, laid or not: gone back to, it shows its own first', async () => {
    for (const [ids, done, laid] of [
      [[], false, false],
      [null, true, false],
      [null, true, true],
    ] as const) {
      const w = world()
      w.stack.setNear([1])
      open(w, rowsOf('de', allIds(w), true))
      await settle()
      w.stack.put(1)
      const was = w.stack.contentOf(1)?.key as string
      w.composer.setLayer({ ...w.layer }, rowsOf('fr', [...(ids ?? allIds(w))], done))
      // (a jump away in the task of the change, or once the page is laid anew and its drawing not in place)
      if (laid) await settle()
      vi.mocked(w.stack.dropKept).mockClear()
      w.stack.setNear([3])
      const drop = vi.mocked(w.stack.dropKept).mock.calls[0]?.[0]
      expect([drop?.(was, 1) ?? false, drop?.(was, 2) ?? false]).toEqual([done, false])
      expect(w.composer.laid(1) !== null).toBe(!done || laid)
      expect(w.stack.contentOf(1)?.key === was).toBe(!done)
      // (its own once in place is kept as any)
      if (!laid) continue
      w.stack.setNear([1])
      w.stack.put(1)
      vi.mocked(w.stack.dropKept).mockClear()
      w.stack.setNear([3])
      const own = w.stack.contentOf(1)?.key as string
      expect(vi.mocked(w.stack.dropKept).mock.calls.some(([f]) => f?.(own, 1) ?? true)).toBe(false)
    }
  })
  it("the document gone with a translation shown: counted and muted while the stack leaves it there, until the next document's commit", async () => {
    const w = world()
    w.stack.setNear([1])
    open(w, rowsOf('de', allIds(w)))
    await settle()
    w.stack.put(1)
    w.composer.setDocuments({ original: {} as never, composed: null, groups: null })
    w.stack.left.add(1)
    expect(w.composer.laid(1)).toBeNull()
    expect([w.composer.muted(1), w.composer.probe().laidPages]).toEqual([true, 1])
    w.composer.setDocuments({ original: {} as never, composed: {} as never, groups: groupsStub() })
    await settle()
    // (the next one's page committed, its drawing still to come: the page on screen is the one before)
    expect(w.composer.laid(1)).not.toBeNull()
    expect([w.composer.muted(1), w.composer.probe().laidPages]).toEqual([true, 1])
    w.stack.left.clear()
    w.stack.put(1)
    expect([w.composer.muted(1), w.composer.probe().laidPages]).toEqual([false, 1])
  })
  it('the original alone chosen and left again: the page asked for is the one shown, nothing drawn for it', async () => {
    const w = world()
    w.stack.setNear([1])
    open(w, rowsOf('de', allIds(w)))
    await settle()
    w.stack.put(1)
    const was = w.stack.showing(1)
    w.composer.setShown(false)
    expect(w.stack.contentOf(1)?.key).toBe(was)
    w.composer.setShown(true)
    expect(w.stack.contentOf(1)?.key).toBe(was)
  })
  it("a page the new target lays with nothing, or whose rows will not come, goes back to the original's", async () => {
    const w = world()
    w.stack.setNear([1, 2])
    open(w, rowsOf('de', allIds(w)))
    await settle()
    w.stack.put(1)
    await settle()
    w.stack.put(2)
    await settle()
    expect(w.composer.laid(1)).not.toBeNull()
    expect(w.composer.laid(2)).not.toBeNull()
    // (the new target's rows end with none: both pages the original's)
    const ja = rowsOf('ja', [])
    open(w, ja)
    await settle()
    expect(w.composer.muted(1)).toBe(true)
    ja.end()
    await settle()
    w.clock.advance(HOLD_MS)
    await settle()
    expect(w.composer.laid(1)).toBeNull()
    expect(w.composer.laid(2)).toBeNull()
    expect(w.stack.contentOf(1)?.key).toBe('own')
  })
  it("a toggle shows or hides in place: nothing fetched again, a kind it hides the original's", async () => {
    const pages = new Map([[1, partOf(1, [member(10, 1, 0, 'para'), member(11, 1, 1, 'author')])]])
    const w = world({ pages, classes: { figures: true, tables: true, heads: true, references: false, names: true } })
    w.stack.setNear([1])
    open(w, rowsOf('de', ['u10', 'u11'], true))
    await settle()
    w.stack.put(1)
    expect((w.composer.laid(1) as Page).members.map((m) => m.state)).toEqual(['laid', 'laid'])
    const spy = vi.spyOn(w.layer, 'part')
    // (the names toggle off: the author unit the original's, the page laid again in place from the same part)
    w.composer.setClasses({ figures: true, tables: true, heads: true, references: false, names: false })
    await settle()
    expect(spy).not.toHaveBeenCalled()
    expect((w.composer.page(1) as Page).members.map((m) => m.state)).toEqual(['laid', 'refused'])
    // (the same toggles again change nothing)
    const lays = w.lay.calls
    w.composer.setClasses({ figures: true, tables: true, heads: true, references: false, names: false })
    await settle()
    expect(w.lay.calls).toBe(lays)
  })
})

describe('a part’s frames (the units TeX set turned, Part.frames)', () => {
  it('the toggles hold a frame’s member as any member of its kind: a turned cell the original’s with the tables off', async () => {
    // (the stand-in lay over the page's flows and its frames' members, as layPage lays both)
    const base = standInLay()
    const lay = Object.assign(
      (part: Part, rows: Rows) =>
        base({ ...part, flows: [...part.flows, ...(part.frames ?? []).flatMap((f) => f.flows)] } as Part, rows),
      {
        get calls() {
          return base.calls
        },
      },
    ) as unknown as ReturnType<typeof standInLay>
    const part = {
      ...partOf(1, [member(10, 1, 0, 'para')]),
      frames: [{ dir: [0, 1], flows: [[member(11, 1, 1, 'cell')]] }],
    } as unknown as Part
    const w = world({
      pages: new Map([[1, part]]),
      lay,
      classes: { figures: true, tables: false, heads: true, references: false, names: false },
    })
    w.stack.setNear([1])
    open(w, rowsOf('de', ['u10', 'u11'], true))
    await settle()
    w.stack.put(1)
    expect((w.composer.laid(1) as Page).members.map((m) => [m.ord, m.state])).toEqual([
      [10, 'laid'],
      [11, 'refused'],
    ])
    expect(w.composer.member(11)).toMatchObject({ ord: 11, kind: 'cell' })
  })
  it('registers a frame’s member on the page, its lines turned onto it: what the text layer and the marks match it by', async () => {
    // (#673: its lines in the frame, x 50 to 300 along the turn (0, 1), its band 658 to 668 across it: on the page x -668 to
    // -658, y 50 to 300; registered as the frame states them, the text layer matched none of its runs, and set its translation
    // after all of the page's text)
    const part = {
      ...partOf(1, [member(10, 1, 0, 'para')]),
      frames: [{ dir: [0, 1], flows: [[member(11, 1, 1, 'cell')]] }],
    } as unknown as Part
    const w = world({ pages: new Map([[1, part]]) })
    w.stack.setNear([1])
    open(w, rowsOf('de', ['u10', 'u11'], true))
    await settle()
    const l = w.composer.member(11)!.lines[0]!
    expect([l[0], l[2], l[3], l[6], l[5]]).toEqual([1, -668, -658, 50, 300])
    expect(w.composer.member(10)!.lines[0]!.slice(2, 4)).toEqual([50, 300])
  })
})

describe('a generation let go', () => {
  it('a commit of the generation before not in place yet is let go, nothing of it put in place', async () => {
    const w = world()
    w.stack.setNear([1, 2])
    open(w, rowsOf('de', allIds(w)))
    await settle()
    w.stack.put(1)
    await settle()
    // (page 2 committed, its drawing not in place yet)
    expect(w.composer.laid(2)).not.toBeNull()
    const before = w.stack.contentOf(2)?.key
    open(w, rowsOf('fr', []))
    await settle()
    expect(w.composer.laid(2)).toBeNull()
    expect(w.stack.contentOf(2)?.key).not.toBe(before)
    // (page 1, in place, kept until its new commit)
    expect(w.composer.muted(1)).toBe(true)
  })
})

describe('a row stated again otherwise (a run our server replaced mid-way)', () => {
  /** a rows source whose rows the test states, each once more where it says so: our server's attempt on the source's units
   *  (no sentences) replaced by one on the layer's units, the same ids stated again with their sentences (our server's
   *  units wanted and its recent run; format.ts fits) */
  function statedRows(target: string) {
    const got = new Map<string, Row>()
    const ls = new Set<() => void>()
    const r = {
      target,
      done: false,
      get: (id: string) => got.get(id),
      on(f: () => void) {
        ls.add(f)
        return () => ls.delete(f)
      },
      state(rows: Row[]) {
        for (const x of rows) got.set(x.id, x)
        for (const f of [...ls]) f()
      },
      end() {
        r.done = true
        for (const f of [...ls]) f()
      },
    }
    return r
  }
  const row = (id: string, sentences?: { src: number[]; tr: number[] }): Row =>
    ({ id, ok: true, content: [{ t: 'text', s: 'x. y.' }], by: 't', ...(sentences ? { sentences } : {}) }) as Row
  /** the stand-in lay, a member lit by sentence (two entries) where its row states its sentences, else whole (one) */
  function sentenceLay() {
    const inner = standInLay()
    const lay = ((part: Part, rows: Rows) => {
      lay.calls++
      const p = inner(part, rows)
      return {
        ...p,
        members: p.members.map((m) => {
          const r = rows.get(`u${m.ord}`)
          if (m.state !== 'laid' || !r?.ok || !r.sentences) return m
          const [b] = m.lit.left[0] as [[number, number, number, number]]
          return { ...m, lit: { left: [[b], [b]], right: [[b], [b]], own: [] } }
        }),
      }
    }) as unknown as Lay & { calls: number }
    lay.calls = 0
    return lay
  }
  const entries = (w: World, n: number) => (w.composer.page(n) as Page).members.map((m) => m.lit.left.length)
  /** the composer's generation and its lays and commits so far */
  const counted = (w: World) => {
    const p = w.composer.probe()
    return { gen: p.gen as number, lays: p.lays as number, commits: p.commits as number }
  }

  it('a page laid with the row before is laid again, alone, its drawing kept until its new commit', async () => {
    const pages = new Map([[1, partOf(1, [member(10, 1, 0), member(11, 1, 1)])]])
    const w = world({ pages, lay: sentenceLay() })
    w.stack.setNear([1])
    const rows = statedRows('zh')
    open(w, rows)
    // (the first attempt's rows: no sentences; the page commits, lit whole)
    rows.state([row('u10'), row('u11')])
    await settle()
    w.stack.put(1)
    await settle()
    expect(w.composer.laid(1)).not.toBeNull()
    expect(entries(w, 1)).toEqual([1, 1])
    const was = w.stack.contentOf(1)?.key
    // (the attempt that replaced it states u10 again, with its sentences, the rows going on)
    rows.state([row('u10', { src: [3], tr: [3] })])
    await settle()
    expect(w.stack.contentOf(1)?.key).not.toBe(was)
    expect(w.composer.muted(1)).toBe(false)
    expect(entries(w, 1)).toEqual([2, 1])
  })
  it("the same rows stated again (the run's whole, read anew) lay nothing again", async () => {
    const pages = new Map([[1, partOf(1, [member(10, 1, 0), member(11, 1, 1)])]])
    const lay = sentenceLay()
    const w = world({ pages, lay })
    w.stack.setNear([1])
    const rows = statedRows('zh')
    open(w, rows)
    rows.state([row('u10', { src: [3], tr: [3] }), row('u11')])
    await settle()
    w.stack.put(1)
    await settle()
    const calls = lay.calls
    const was = w.stack.contentOf(1)?.key
    rows.state([row('u10', { src: [3], tr: [3] }), row('u11')])
    rows.end()
    await settle()
    expect(lay.calls).toBe(calls)
    expect(w.stack.contentOf(1)?.key).toBe(was)
    expect(entries(w, 1)).toEqual([2, 1])
  })
  it("a row missing when the page was laid at the rows' end, come with a run started again (a retry), lays it again once, alone", async () => {
    // (the page laid at the end with u11 the original's, none to come; the reader takes the rows again for a run our server
    // started again, the rows going on (reader.ts: no generation of its own), and that run brings u11)
    const pages = new Map([[1, partOf(1, [member(10, 1, 0), member(11, 1, 1)])]])
    const lay = sentenceLay()
    const w = world({ pages, lay })
    w.stack.setNear([1])
    const rows = statedRows('zh')
    open(w, rows)
    rows.state([row('u10')])
    rows.end()
    await settle()
    w.stack.put(1)
    await settle()
    expect((w.composer.laid(1) as Page).members.map((m) => m.state)).toEqual(['laid', 'none'])
    const before = counted(w)
    rows.done = false
    rows.state([row('u11')])
    await settle()
    const after = counted(w)
    expect([after.gen - before.gen, after.lays - before.lays, after.commits - before.commits]).toEqual([0, 1, 1])
    expect((w.composer.page(1) as Page).members.map((m) => m.state)).toEqual(['laid', 'laid'])
    // (the rows ended again, the same: nothing more)
    rows.end()
    await settle()
    expect(counted(w)).toMatchObject({ gen: after.gen, lays: after.lays, commits: after.commits })
  })
  it("a page laid at the rows' end with nothing of its own, its rows brought by a run started again (a retry), is laid again; one whose rows never come is laid no more (Codex 4538550044)", async () => {
    // (a translation that failed whole for the page near: the rows end with none, the page the original's by the rule; the
    // reader takes the rows again for the retry, the rows going on, reader.ts: no generation of its own)
    const pages = new Map([[1, partOf(1, [member(10, 1, 0), member(11, 1, 1)])]])
    const lay = sentenceLay()
    const w = world({ pages, lay })
    w.stack.setNear([1])
    const rows = statedRows('zh')
    open(w, rows)
    rows.end()
    await settle()
    w.stack.put(1)
    await settle()
    expect(w.composer.laid(1)).toBeNull()
    expect(w.settled()(1)).toBe(true)
    const before = counted(w)
    // (the retry's run brings no row either, and ends: nothing laid again)
    rows.done = false
    rows.end()
    await settle()
    expect(counted(w)).toEqual(before)
    // (then a run that brings both: the page laid again, as its own, committed and put in place)
    rows.done = false
    rows.state([row('u10'), row('u11')])
    await settle()
    w.stack.put(1)
    await settle()
    rows.end()
    await settle()
    const after = counted(w)
    expect([after.lays - before.lays, after.commits - before.commits]).toEqual([1, 1])
    expect((w.composer.laid(1) as Page).members.map((m) => m.state)).toEqual(['laid', 'laid'])
    expect(w.settled()(1)).toBe(false)
  })
  it('the re-prepared paper (2610.21924v1, staging 2026-11-11): runs that restate the rows held lay nothing; the new layer is laid once, as its own', async () => {
    const pages = new Map([
      [1, partOf(1, [member(10, 1, 0), member(11, 1, 1)])],
      [2, partOf(2, [member(20, 2, 0), member(21, 2, 1)])],
    ])
    const lay = sentenceLay()
    const w = world({ pages, lay })
    w.stack.setNear([1, 2])
    const rows = statedRows('zh')
    open(w, rows)
    // (attempt 2's stored rows of the stale layer, read whole: the pages committed)
    rows.state([row('u10'), row('u11'), row('u20'), row('u21')])
    rows.end()
    await settle()
    w.stack.put(1)
    w.stack.put(2)
    await settle()
    const settled = counted(w)
    // (attempt 3 on the prepare's early units, the rows taken again: its rows the same, read anew from its own objects)
    rows.done = false
    rows.state([row('u10'), row('u11'), row('u20')])
    rows.end()
    await settle()
    expect(counted(w)).toMatchObject({ gen: settled.gen, lays: settled.lays, commits: settled.commits })
    // (the new layer lands: laid once, a generation of its own; attempt 4 then restates every row: nothing more)
    w.composer.setLayer({ pages: 2, part: async (n: number) => pages.get(n) ?? null }, rows)
    await settle()
    const landed = counted(w)
    // (each near page laid at most once for it, every lay committed)
    expect(landed.gen - settled.gen).toBe(1)
    expect(landed.lays - settled.lays).toBe(landed.commits - settled.commits)
    expect(landed.lays - settled.lays).toBeGreaterThan(0)
    expect(landed.lays - settled.lays).toBeLessThanOrEqual(2)
    rows.done = false
    rows.state([row('u10'), row('u11'), row('u20'), row('u21')])
    rows.end()
    await settle()
    expect(counted(w)).toMatchObject({ gen: landed.gen, lays: landed.lays, commits: landed.commits })
  })
  it('a row the lay read where it was missing, waited for by no page, lays the page again, once, when it comes', async () => {
    // (a stand-in lay that reads a row its page waits for not, as the typesetter's read the paper's own names before round B16
    // (it now waits for them where a member can draw one, wait.ts drawsName): the page commits before the row is in; once it
    // comes the page is a lay over the rows as they stand, the law over time, whatever lay reads it)
    const pages = new Map([[1, partOf(1, [member(10, 1, 0), member(11, 1, 1)])]])
    const inner = sentenceLay()
    const lay = ((part: Part, rows: Rows) => {
      rows.get('name')
      return inner(part, rows)
    }) as unknown as Lay & { calls: number }
    const w = world({ pages, lay })
    w.stack.setNear([1])
    const rows = statedRows('zh')
    open(w, rows)
    rows.state([row('u10'), row('u11')])
    await settle()
    w.stack.put(1)
    await settle()
    expect(w.composer.laid(1)).not.toBeNull()
    const before = w.composer.probe()
    rows.state([row('name')])
    await settle()
    w.stack.put(1)
    await settle()
    const after = w.composer.probe()
    expect([
      after.gen,
      Number(after.lays) - Number(before.lays),
      Number(after.commits) - Number(before.commits),
    ]).toEqual([before.gen, 1, 1])
    expect(w.composer.muted(1)).toBe(false)
    // (the same row stated again: nothing more)
    rows.state([row('name')])
    await settle()
    expect(w.composer.probe().lays).toBe(after.lays)
  })
})

describe('the translating marks', () => {
  it('mark the near pages not laid, go in the task the page is put in place, none for a hidden kind or a unit with no row', async () => {
    const pages = new Map([
      [1, partOf(1, [member(10, 1, 0), member(11, 1, 1, 'author'), member(12, 1, 2)])],
      [2, partOf(2, [member(20, 2, 0)])],
    ])
    const w = world({ pages })
    w.stack.setNear([1, 2])
    const rows = rowsOf('de', [])
    open(w, rows)
    await settle()
    const ids = (n: number) =>
      [...(w.stack.page(n)?.querySelectorAll<HTMLElement>('.axt-translating-mark') ?? [])].map((m) => m.dataset.axtU)
    // (the author unit's class is hidden by default: no mark)
    expect(ids(1)).toEqual(['10', '12'])
    expect(ids(2)).toEqual(['20'])
    // (page 1's rows in: laid, its marks still there until it is put in place)
    rows.give(['u10', 'u12'])
    await settle()
    expect(ids(1)).toEqual(['10', '12'])
    w.stack.put(1)
    expect(ids(1)).toEqual([])
    // (the rows end with no row of page 2's unit: it stays the original's, its mark goes)
    rows.end()
    await settle()
    expect(ids(2)).toEqual([])
  })
})

describe('the pages ahead', () => {
  it('once the rows have ended, the two past the near ones the way the reader moves, after the near pages settle', async () => {
    const w = world()
    w.stack.setNear([1, 2])
    open(w, rowsOf('de', allIds(w), true))
    await settle()
    w.stack.put(1)
    await settle()
    w.stack.put(2)
    await settle()
    expect(w.stack.ahead).not.toHaveBeenCalled()
    w.clock.advance(AHEAD_SETTLE_MS - 1)
    await settle()
    expect(w.stack.ahead).not.toHaveBeenCalled()
    for (let i = 0; i < 6; i++) {
      w.clock.advance(1)
      await settle()
    }
    expect(w.stack.ahead.mock.calls.map((c) => c[0])).toEqual([3, 4])
    expect(w.composer.laid(3)).not.toBeNull()
    expect(w.composer.laid(5)).toBeNull()
  })
  it('lays none with `ahead: 0`, nor before the rows end', async () => {
    const w = world({ ahead: 0 })
    w.stack.setNear([1])
    open(w, rowsOf('de', allIds(w), true))
    await settle()
    w.stack.put(1)
    w.clock.advance(AHEAD_SETTLE_MS * 4)
    await settle()
    expect(w.stack.ahead).not.toHaveBeenCalled()
    const w2 = world()
    w2.stack.setNear([1])
    open(w2, rowsOf('de', allIds(w2), false))
    await settle()
    w2.stack.put(1)
    w2.clock.advance(AHEAD_SETTLE_MS * 4)
    await settle()
    expect(w2.stack.ahead).not.toHaveBeenCalled()
  })
  it('a page ahead whose drawing is not kept is not laid ahead again', async () => {
    const w = world()
    w.stack.ahead.mockImplementation(async () => false)
    w.stack.setNear([1])
    open(w, rowsOf('de', allIds(w), true))
    await settle()
    w.stack.put(1)
    for (let i = 0; i < 4; i++) {
      w.clock.advance(AHEAD_SETTLE_MS + 1)
      await settle()
    }
    const asked = w.stack.ahead.mock.calls.map((c) => c[0])
    expect(asked.filter((n) => n === 2).length).toBe(1)
  })
})

/** layPage's waits as the typesetter has them (lay/wait.ts, entry.ts): the rows not in while more may come (a unit the paper
 *  keeps never waited for), and only once none is missing, the face of each member whose row is in (`face:<name>` its kind)
 *  not loaded; laid once neither */
function waitingLay(loaded: Set<string>): ReturnType<typeof standInLay> & { early: number } {
  const plain = standInLay(new Set(['cjk']))
  const lay = ((part: Part, rows: Rows) => {
    lay.calls++
    const ms = part.flows.flat()
    const ids = ms.map((m) => m.text as string)
    const missing = rows.done ? [] : ids.filter((id) => !rows.get(id) && !rows.kept?.(id))
    const waiting = (wait: Page['wait']): Page => ({
      page: part.page,
      wait,
      members: ms.map(
        (m) =>
          ({
            ord: m.ord,
            page: part.page,
            state: 'waiting',
            off: 0,
            lines: [],
            lit: { left: [], right: [], own: [] },
          }) as Laid,
      ),
      links: [],
    })
    if (missing.length) return waiting({ rows: missing, faces: [] })
    if (rows.done && ids.some((id) => !rows.get(id))) lay.early++
    const faces = ms
      .filter((m) => rows.get(m.text as string)?.ok && m.kind.startsWith('face:') && !loaded.has(m.kind.slice(5)))
      .map((m) => [m.kind.slice(5), m.text as string] as [string, string])
    if (faces.length) return waiting({ rows: [], faces })
    // (nothing waited for: laid as the rows are, a row not in the original's)
    return plain(part, { get: (id) => rows.get(id), done: true })
  }) as unknown as ReturnType<typeof standInLay> & { early: number }
  lay.calls = 0
  lay.early = 0
  return lay
}
/** faces each loaded when the test says so: what each `ready` asked, and the faces loaded */
function heldFaces(loaded: Set<string>) {
  const waits = new Map<string, () => void>()
  const gates = new Map<string, Promise<void>>()
  const gate = (id: string) => {
    let p = gates.get(id)
    if (!p) {
      p = new Promise<void>((go) => waits.set(id, go))
      gates.set(id, p)
    }
    return p
  }
  const stub = facesStub()
  const asked: string[][] = []
  /** each ready()'s demand, as the composer gives it (none: always) */
  const wants: (() => boolean)[] = []
  const faces = {
    ...stub,
    asked,
    wants,
    ready: async (ids: Iterable<string | readonly [string, string]>, wanted?: () => boolean) => {
      const list = [...new Set([...ids].map((x) => (typeof x === 'string' ? x : x[0])))]
      asked.push(list)
      wants.push(wanted ?? (() => true))
      await Promise.all(list.map(gate))
    },
    /** face `id` loaded */
    load(id: string) {
      loaded.add(id)
      gate(id)
      waits.get(id)?.()
    },
  }
  return faces as unknown as ReturnType<typeof facesStub> & {
    asked: string[][]
    wants: (() => boolean)[]
    load(id: string): void
  }
}

describe('the units the paper keeps', () => {
  it('a unit the paper keeps as it is holds no page, and is never marked as translating', async () => {
    const pages = new Map([[1, partOf(1, [member(10, 1, 0), member(11, 1, 1, 'inkheads')])]])
    const lay = waitingLay(new Set())
    const w = world({ pages, lay })
    w.stack.setNear([1])
    const rows = rowsOf('de', [])
    const kept = Object.assign(rows, { kept: (id: string) => id === 'u11' })
    open(w, kept)
    await settle()
    const marks = () =>
      [...(w.stack.page(1)?.querySelectorAll<HTMLElement>('.axt-translating-mark') ?? [])].map((m) => m.dataset.axtU)
    expect(marks()).toEqual(['10'])
    // (u10's row in, the rows going on: page 1 laid, u11 the original's)
    rows.give(['u10'])
    await settle()
    expect(w.composer.laid(1)).not.toBeNull()
  })
})

describe('the faces, in one wave', () => {
  it("the middle page's faces asked at once and no other page laid while they come; the others' after it, in the view's order, each page laid once its own are in, never held by another's", async () => {
    const loaded = new Set<string>()
    const pages = new Map([
      [1, partOf(1, [member(10, 1, 0, 'face:b')])],
      [2, partOf(2, [member(20, 2, 0, 'face:a'), member(21, 2, 1, 'face:b')])],
      [3, partOf(3, [member(30, 3, 0, 'face:c')])],
    ])
    const faces = heldFaces(loaded)
    const lay = waitingLay(loaded)
    const w = world({ pages, lay, faces })
    w.stack.setNear([1, 2, 3])
    open(w, rowsOf('de', allIds(w), true))
    await settle()
    // (the middle page's faces asked at once, alone: pages 1 and 3 not laid while they come)
    expect(faces.asked).toEqual([['a', 'b']])
    expect(lay.calls).toBe(1)
    // (one of them in: still waiting, nothing else laid)
    faces.load('b')
    await settle()
    expect(lay.calls).toBe(1)
    faces.load('a')
    await settle()
    expect(w.composer.laid(2)).not.toBeNull()
    w.stack.put(2)
    await settle()
    // (then the page after it at an equal distance (its face asked once the round is laid), and the page before it, whose
    // face is in: page 1 laid while page 3 still waits for its own)
    expect(w.composer.laid(1)).not.toBeNull()
    expect(w.composer.laid(3)).toBeNull()
    w.stack.put(1)
    await settle()
    expect(faces.asked).toEqual([['a', 'b'], ['c']])
    faces.load('c')
    await settle()
    expect(w.composer.laid(3)).not.toBeNull()
  })
  it("the middle page's wait for its faces holds the next lay HOLD_MS at most; its faces in past it, it is laid next once the page laid meanwhile is in place", async () => {
    const loaded = new Set<string>()
    const pages = new Map([
      [1, partOf(1, [member(10, 1, 0)])],
      [2, partOf(2, [member(20, 2, 0, 'face:a')])],
      [3, partOf(3, [member(30, 3, 0)])],
    ])
    const faces = heldFaces(loaded)
    const lay = waitingLay(loaded)
    const w = world({ pages, lay, faces })
    w.stack.setNear([1, 2, 3])
    open(w, rowsOf('de', allIds(w), true))
    await settle()
    expect(faces.asked).toEqual([['a']])
    expect(lay.calls).toBe(1)
    // (its faces still out at HOLD_MS: the next page laid, committed, and holding the lay until it is in place)
    w.clock.advance(HOLD_MS)
    await settle()
    expect(w.composer.laid(3)).not.toBeNull()
    expect(w.composer.laid(1)).toBeNull()
    // (the middle page's faces in past its wait: page 3's hold kept until it is in place, then page 2 laid before page 1)
    faces.load('a')
    await settle()
    expect(w.composer.laid(2)).toBeNull()
    w.stack.put(3)
    await settle()
    expect(w.composer.laid(2)).not.toBeNull()
    expect(w.composer.laid(1)).toBeNull()
  })
  it("the middle page's wait for its faces holds HOLD_MS from its first lay, laid again meanwhile or not", async () => {
    const loaded = new Set<string>()
    const pages = new Map([
      [1, partOf(1, [member(10, 1, 0)])],
      [2, partOf(2, [member(20, 2, 0, 'face:a')])],
      [3, partOf(3, [member(30, 3, 0)])],
    ])
    const faces = heldFaces(loaded)
    const w = world({ pages, lay: waitingLay(loaded), faces })
    w.stack.setNear([1, 2, 3])
    const rows = rowsOf('de', ['u20', 'u30'])
    open(w, rows)
    await settle()
    expect(faces.asked).toEqual([['a']])
    // (a row in asks the near pages not laid again, the middle page among them: its hold keeps the deadline of its first lay)
    w.clock.advance(HOLD_MS / 2)
    rows.give(['u10'])
    await settle()
    w.clock.advance(HOLD_MS / 2)
    await settle()
    expect(w.composer.laid(1) ?? w.composer.laid(3)).not.toBeNull()
    expect(w.composer.laid(2)).toBeNull()
  })
  it("the middle page's wait for its faces holds for it only while it is the middle page: a jump away lays the new page at once", async () => {
    const loaded = new Set<string>()
    const pages = new Map([
      [1, partOf(1, [member(10, 1, 0)])],
      [2, partOf(2, [member(20, 2, 0, 'face:a')])],
      [3, partOf(3, [member(30, 3, 0)])],
      [6, partOf(6, [member(60, 6, 0)])],
      [7, partOf(7, [member(70, 7, 0)])],
      [8, partOf(8, [member(80, 8, 0)])],
    ])
    const faces = heldFaces(loaded)
    const w = world({ pages, lay: waitingLay(loaded), faces })
    w.stack.setNear([1, 2, 3])
    open(w, rowsOf('de', allIds(w), true))
    await settle()
    expect(faces.asked).toEqual([['a']])
    expect(w.composer.laid(3)).toBeNull()
    // (page 2's faces still out: the jump's middle page laid now, not HOLD_MS later)
    w.stack.setNear([6, 7, 8])
    await settle()
    expect(w.composer.laid(7)).not.toBeNull()
  })
  it("a page's faces are asked while the page is wanted: gone from the view, or in a generation before, its loads not begun are let go", async () => {
    const loaded = new Set<string>()
    const pages = new Map([
      [1, partOf(1, [member(10, 1, 0, 'face:a')])],
      [2, partOf(2, [member(20, 2, 0, 'face:b')])],
    ])
    const faces = heldFaces(loaded)
    const w = world({ pages, lay: waitingLay(loaded), faces })
    w.stack.setNear([1, 2])
    const rows = rowsOf('de', ['u10'])
    open(w, rows)
    await settle()
    // (page 1 laid as if its rows had ended, page 2 waiting for its own: page 1's faces asked early)
    expect(faces.asked).toEqual([['a']])
    expect(faces.wants[0]?.()).toBe(true)
    // (page 1 out of the view: its demand gone)
    w.stack.setNear([2])
    expect(faces.wants[0]?.()).toBe(false)
    w.stack.setNear([1, 2])
    expect(faces.wants[0]?.()).toBe(true)
    // (another generation, the toggles: the demand of the one before gone, whatever the view)
    w.composer.setClasses({ figures: false, tables: true, heads: true, references: true, names: false })
    expect(faces.wants[0]?.()).toBe(false)
  })
  it('a page waiting for rows asks the faces of the rows it has meanwhile, again only once more of its rows are in', async () => {
    const loaded = new Set<string>()
    const pages = new Map([[1, partOf(1, [member(10, 1, 0, 'face:a'), member(11, 1, 1, 'face:b'), member(12, 1, 2)])]])
    const faces = heldFaces(loaded)
    const lay = waitingLay(loaded)
    const w = world({ pages, lay, faces })
    w.stack.setNear([1])
    const rows = rowsOf('de', ['u10'])
    open(w, rows)
    await settle()
    // (u11 and u12 still to come: the face of u10, the row in, asked already)
    expect(faces.asked).toEqual([['a']])
    expect(lay.early).toBe(1)
    // (its face in: laid again, still waiting for rows, nothing asked again nor laid as ended again)
    faces.load('a')
    await settle()
    expect(faces.asked).toEqual([['a']])
    expect(lay.early).toBe(1)
    rows.give(['u11'])
    await settle()
    expect(faces.asked).toEqual([['a'], ['b']])
    expect(w.composer.laid(1)).toBeNull()
    faces.load('b')
    rows.give(['u12'])
    await settle()
    expect(w.composer.laid(1)).not.toBeNull()
  })
  it('reads WAVE_SLOTS at a time, each face once; a 404 never asked again, a 503 asked by the next wave', async () => {
    let inFlight = 0,
      most = 0
    const gates: (() => void)[] = []
    const answers: Record<string, number> = { a: 200, b: 200, c: 200, d: 200, e: 200, f: 200, gone: 404, busy: 503 }
    const asked: string[] = []
    const fetch = vi.fn(async (u: string) => {
      asked.push(u)
      inFlight++
      most = Math.max(most, inFlight)
      await new Promise<void>((go) => gates.push(go))
      inFlight--
      return new Response(new Uint8Array(4), { status: answers[u] ?? 200 })
    })
    const table = Object.fromEntries(Object.keys(answers).map((k) => [k, { src: k }]))
    const was = globalThis.FontFace
    ;(globalThis as { FontFace?: unknown }).FontFace = class {
      load = async () => this
    }
    const fonts = (document as { fonts?: unknown }).fonts
    Object.defineProperty(document, 'fonts', { value: { add() {}, delete() {} }, configurable: true })
    try {
      const faces = createFaces({ table, fetch: fetch as never, root: document.body })
      const one = faces.ready(['a', 'b', 'c', 'd', 'e', 'f'])
      const two = faces.ready(['a', 'b'])
      await settle()
      expect(inFlight).toBe(WAVE_SLOTS)
      while (gates.length) {
        gates.shift()?.()
        await settle()
      }
      await Promise.all([one, two])
      expect(most).toBe(WAVE_SLOTS)
      expect(asked.filter((u) => u === 'a').length).toBe(1)
      const three = faces.ready(['gone', 'busy'])
      await settle()
      while (gates.length) {
        gates.shift()?.()
        await settle()
      }
      await three
      const four = faces.ready(['gone', 'busy'])
      await settle()
      while (gates.length) {
        gates.shift()?.()
        await settle()
      }
      await four
      expect(asked.filter((u) => u === 'gone').length).toBe(1)
      expect(asked.filter((u) => u === 'busy').length).toBe(2)
    } finally {
      ;(globalThis as { FontFace?: unknown }).FontFace = was
      Object.defineProperty(document, 'fonts', { value: fonts, configurable: true })
    }
  })
  it("names the text rendering's probe face: the table's first face read from a file, once loaded; none of a system's", async () => {
    const answers: Record<string, number> = { sans: 200, gone: 404 }
    const fetch = vi.fn(async (u: string) => new Response(new Uint8Array(4), { status: answers[u] ?? 200 }))
    const was = globalThis.FontFace
    ;(globalThis as { FontFace?: unknown }).FontFace = class {
      load = async () => this
    }
    const fonts = (document as { fonts?: unknown }).fonts
    Object.defineProperty(document, 'fonts', { value: { add() {}, delete() {} }, configurable: true })
    try {
      const table = { cjk: { local: 'Songti SC' }, sans: { src: 'sans' }, serif: { src: 'serif' } }
      const faces = createFaces({ table, fetch: fetch as never, root: document.body })
      expect(await faces.probeFace('Sphinx')).toBe('sans')
      expect(fetch.mock.calls.map(([u]) => u)).toEqual(['sans'])
      // (a face of the system's alone: none, as one that cannot be read)
      expect(
        await createFaces({ table: { cjk: table.cjk }, fetch: fetch as never, root: document.body }).probeFace('x'),
      ).toBeNull()
      expect(
        await createFaces({ table: { gone: { src: 'gone' } }, fetch: fetch as never, root: document.body }).probeFace(
          'x',
        ),
      ).toBeNull()
    } finally {
      ;(globalThis as { FontFace?: unknown }).FontFace = was
      Object.defineProperty(document, 'fonts', { value: fonts, configurable: true })
    }
  })
  it('takes its faces out of the document when let go, and adds none whose read ends after', async () => {
    const gates: (() => void)[] = []
    const fetch = vi.fn(async () => {
      await new Promise<void>((go) => gates.push(go))
      return new Response(new Uint8Array(4), { status: 200 })
    })
    const was = globalThis.FontFace
    ;(globalThis as { FontFace?: unknown }).FontFace = class {
      load = async () => this
    }
    const fonts = (document as { fonts?: unknown }).fonts
    const held = new Set<unknown>()
    Object.defineProperty(document, 'fonts', {
      value: { add: (f: unknown) => held.add(f), delete: (f: unknown) => held.delete(f) },
      configurable: true,
    })
    try {
      const faces = createFaces({
        table: { a: { src: 'a' }, b: { src: 'b' } },
        fetch: fetch as never,
        root: document.body,
      })
      const a = faces.ready(['a'])
      await settle()
      gates.shift()?.()
      await a
      expect(held.size).toBe(1)
      // (b asked, then the reader let go while b is read)
      const b = faces.ready(['b'])
      await settle()
      faces.dispose()
      expect(held.size).toBe(0)
      gates.shift()?.()
      await b
      await settle()
      expect(held.size).toBe(0)
    } finally {
      ;(globalThis as { FontFace?: unknown }).FontFace = was
      Object.defineProperty(document, 'fonts', { value: fonts, configurable: true })
    }
  })
  it("tells a face lost, once: an answer no ask would mend at once, a failure that may pass when met again (L11's second round, gap 6)", async () => {
    const answers: Record<string, number[]> = { gone: [404], flaky: [503, 503], blip: [503, 200], ok: [200] }
    const fetch = vi.fn(
      async (src: string) => new Response(new Uint8Array(4), { status: answers[src]?.shift() ?? 200 }),
    )
    const was = globalThis.FontFace
    ;(globalThis as { FontFace?: unknown }).FontFace = class {
      load = async () => this
    }
    const fonts = (document as { fonts?: unknown }).fonts
    Object.defineProperty(document, 'fonts', { value: { add: () => {}, delete: () => {} }, configurable: true })
    try {
      const lost: string[] = []
      const faces = createFaces({
        table: { gone: { src: 'gone' }, flaky: { src: 'flaky' }, blip: { src: 'blip' }, ok: { src: 'ok' } },
        fetch: fetch as never,
        root: document.body,
        lost: (id) => lost.push(id),
      })
      await faces.ready(['gone', 'flaky', 'blip', 'ok'])
      expect(lost).toEqual(['gone'])
      // (the next wave asks the passing failures again: the one that fails again is lost, the one that comes is not)
      await faces.ready(['gone', 'flaky', 'blip', 'ok'])
      await faces.ready(['flaky'])
      expect(lost).toEqual(['gone', 'flaky'])
      faces.dispose()
    } finally {
      ;(globalThis as { FontFace?: unknown }).FontFace = was
      Object.defineProperty(document, 'fonts', { value: fonts, configurable: true })
    }
  })
})

describe("the served faces' tables that cannot be had, under the composer", () => {
  const FONT = '400 100px "axt-nimbus-roman", "axt-shs-sc"'
  const INDEX = '/static-fonts/index.json',
    CJK = '/static-fonts/shs-sc.json?fonts=6'
  const TABLES: Record<string, unknown> = {
    [INDEX]: {
      schema: 1,
      fonts: '6',
      faces: { 'nimbus-roman-regular': { group: 'nimbus-roman' }, 'shs-sc-regular': { group: 'shs-sc' } },
    },
    '/static-fonts/nimbus-roman.json?fonts=6': {
      schema: 1,
      group: 'nimbus-roman',
      slices: [[0x20, 0x7e]],
      faces: { 'nimbus-roman-regular': [{ path: 'static-fonts/0000000000000001.woff2' }] },
    },
    [CJK]: {
      schema: 1,
      group: 'shs-sc',
      slices: [[0x4e00, 0x9fff]],
      faces: { 'shs-sc-regular': [{ path: 'static-fonts/0000000000000002.woff2' }] },
    },
  }
  /** a lay over the served Metrics as the typesetter's cover reads them (typeset breaker/cover.ts): a member of kind 'cjk' set
   *  in FONT's CJK text, any other in its Latin; a face not ready waited for, a character no face serves leaving the member the
   *  original's */
  function metricsLay(metrics: Served['metrics']): Lay & { calls: number } {
    const lay = ((part: Part) => {
      lay.calls++
      const ms = part.flows.flat()
      const textOf = (m: Placed) => (m.kind === 'cjk' ? '\u4e2d\u6587' : 'Satz')
      const ready = ms.map((m) => metrics.ready(FONT, textOf(m)))
      const box1 = (m: Placed) => box(m.lines[0]?.[4] as number)
      if (ready.some((r) => r === false))
        return {
          page: part.page,
          wait: { rows: [], faces: ms.filter((_, k) => ready[k] === false).map((m) => [FONT, textOf(m)]) },
          members: ms.map(
            (m): Laid => ({
              ord: m.ord,
              page: part.page,
              state: 'waiting',
              off: 0,
              lines: [],
              lit: { left: [[box1(m)]], right: [[box1(m)]], own: [] },
            }),
          ),
          links: [],
        } satisfies Page
      return {
        page: part.page,
        wait: { rows: [], faces: [] },
        members: ms.map((m, k): Laid => {
          const y = m.lines[0]?.[4] as number
          return ready[k] === true
            ? {
                ord: m.ord,
                page: part.page,
                state: 'laid',
                off: 1,
                lines: [[y, 50, 300, [{ s: 'x', x: 50, face: FONT, size: 10 }]]],
                lit: { left: [[box(y)]], right: [[box(y)]], own: [] },
              }
            : {
                ord: m.ord,
                page: part.page,
                state: 'face',
                off: 0,
                lines: [],
                lit: { left: [[box(y)]], right: [[box(y)]], own: [] },
              }
        }),
        links: [],
      }
    }) as unknown as Lay & { calls: number }
    lay.calls = 0
    return lay
  }
  it.each([
    [INDEX, 'not there'],
    [INDEX, 'of another shape'],
    [INDEX, 'the network'],
    [CJK, 'not there'],
    [CJK, 'of another shape'],
    [CJK, 'the network'],
  ] as const)(
    '%s %s: its faces lost, the page laid with what it has, nothing asked or laid again over two minutes',
    async (url, how) => {
      const clock = handClock()
      const asked: string[] = []
      const fetch = async (u: string) => {
        asked.push(u)
        // (a loop of asks stopped here, for the count to say so)
        if (asked.length > 40) return new Promise<Response>(() => {})
        if (u === url) {
          if (how === 'not there') return new Response('', { status: 404 })
          if (how === 'of another shape') return new Response('{"schema":1,', { status: 200 })
          throw new TypeError('Failed to fetch')
        }
        if (u in TABLES) return new Response(JSON.stringify(TABLES[u]), { status: 200 })
        return new Response(new Uint8Array([1]), { status: 200 })
      }
      const lost: string[] = []
      const served = createServed({
        fetch,
        root: document.body,
        platform: {
          measure: (_f, t) => ({ width: t.length * 50, ascent: 70, descent: 20, right: t.length * 50 }),
          face: async () => ({ add() {}, remove() {} }),
        },
        timers: clock,
        lost: (id) => lost.push(id),
      })
      const part = partOf(1, [member(10, 1, 0), member(11, 1, 1, 'cjk')])
      const stack = fakeStack(1)
      const lay = metricsLay(served.metrics)
      const composer = createComposer({
        stack: stack as unknown as Stack,
        kit: {} as never,
        faces: served.faces,
        lay,
        unlaid: 'original',
        lang: () => 'de',
        links: { open: () => {}, follow: () => {}, unnamed: () => 'Link' },
        clock,
        original: (_n, settled) => ({ key: settled ? 'own' : 'left', kind: 'skeleton' }) as unknown as PageContent,
      })
      composer.setDocuments({ original: {} as never, composed: {} as never, groups: groupsStub() })
      stack.setNear([1])
      composer.setLayer({ pages: 1, part: async () => part }, rowsOf('de', ['u10', 'u11'], true))
      for (let t = 0; t < 120_000; t += 5000) {
        await settle()
        if (composer.laid(1) && !stack.showing(1)) stack.put(1)
        clock.advance(5000)
      }
      await settle()
      expect(asked.filter((u) => u === url)).toHaveLength(how === 'the network' ? 2 : 1)
      expect(asked.length).toBeLessThan(8)
      // (the page laid twice: waiting for the faces, then with what it has once they are lost)
      expect(lay.calls).toBe(2)
      expect(lost).toEqual(url === INDEX ? ['nimbus-roman-regular', 'shs-sc-regular'] : ['shs-sc-regular'])
      if (url === INDEX) {
        // (nothing the served faces hold: arXiv's page)
        expect([composer.laid(1), composer.settled(1)]).toEqual([null, true])
      } else expect(composer.laid(1)?.members.map((m) => m.state)).toEqual(['laid', 'face'])
      composer.dispose()
      served.faces.dispose()
    },
  )

  describe('a slice lost for now (a failure that may pass, met twice): its pages laid with the rest, the slice asked again at the session pace while a page that needs it is near, its pages laid again in place when it comes', () => {
    const SLICE = '/static-fonts/0000000000000002.woff2'
    /** pages 1 (a Latin member and a CJK one), 2 (a CJK one alone) and 3 (a Latin one alone), near, their rows in; the CJK slice
     *  answered `answers` first ('network': the fetch rejected), then served */
    function healWorld(answers: (number | 'network')[]) {
      const clock = handClock()
      const asked: [string, number][] = []
      const fetch = async (u: string) => {
        asked.push([u, clock.now()])
        if (u === SLICE && answers.length) {
          const a = answers.shift()
          if (a === 'network') throw new TypeError('Failed to fetch')
          return new Response('', { status: a as number })
        }
        if (u in TABLES) return new Response(JSON.stringify(TABLES[u]), { status: 200 })
        return new Response(new Uint8Array([1]), { status: 200 })
      }
      const lost: string[] = []
      const served = createServed({
        fetch,
        root: document.body,
        platform: {
          measure: (_f, t) => ({ width: t.length * 50, ascent: 70, descent: 20, right: t.length * 50 }),
          face: async () => ({ add() {}, remove() {} }),
        },
        timers: clock,
        lost: (id) => lost.push(id),
      })
      const parts = new Map([
        [1, partOf(1, [member(10, 1, 0), member(11, 1, 1, 'cjk')])],
        [2, partOf(2, [member(20, 2, 0, 'cjk')])],
        [3, partOf(3, [member(30, 3, 0)])],
      ])
      const stack = fakeStack(3)
      const inner = metricsLay(served.metrics)
      /** each page's lays */
      const lays = new Map<number, number>()
      const lay: Lay = (part, rows) => {
        lays.set(part.page, (lays.get(part.page) ?? 0) + 1)
        return inner(part, rows)
      }
      const composer = createComposer({
        stack: stack as unknown as Stack,
        kit: {} as never,
        faces: served.faces,
        lay,
        unlaid: 'original',
        lang: () => 'de',
        links: { open: () => {}, follow: () => {}, unnamed: () => 'Link' },
        clock,
        original: (_n, settled) => ({ key: settled ? 'own' : 'left', kind: 'skeleton' }) as unknown as PageContent,
      })
      composer.setDocuments({ original: {} as never, composed: {} as never, groups: groupsStub() })
      stack.setNear([1, 2, 3])
      composer.setLayer(
        { pages: 3, part: async (n) => parts.get(n) ?? null },
        rowsOf('de', ['u10', 'u11', 'u20', 'u30'], true),
      )
      return {
        composer,
        served,
        stack,
        clock,
        lays,
        lost,
        /** the clock moved `ms`, half a second a step, each near page's commit put in place as the stack's swap tells it */
        async run(ms: number) {
          for (let t = 0; t < ms; t += 500) {
            await settle()
            for (let n = 1; n <= 3; n++) {
              const k = stack.contentOf(n)?.key
              if (k?.startsWith('laid:') && stack.near(n) && stack.showing(n) !== k) stack.put(n)
            }
            clock.advance(500)
          }
          await settle()
        },
        states: (n: number) => composer.laid(n)?.members.map((m) => m.state) ?? null,
        slices: () => asked.filter(([u]) => u === SLICE).map(([, t]) => t),
        dispose() {
          composer.dispose()
          served.faces.dispose()
        },
      }
    }
    it("failing twice, then served: the CJK units the original's after the second failure, told once; then laid again in place, no reload; a page that does not need it not laid again", async () => {
      const w = healWorld([503, 503, 503, 503])
      await w.run(2500)
      expect(w.slices()).toEqual([0, 1000, 1000, 2000])
      // (page 1 laid with its Latin member, page 2 laid with nothing of its own the original's, page 3 laid)
      expect([w.states(1), w.states(2), w.composer.settled(2), w.states(3), w.lost]).toEqual([
        ['laid', 'face'],
        null,
        true,
        ['laid'],
        ['shs-sc-regular'],
      ])
      const lays3 = w.lays.get(3)
      await w.run(2000)
      expect(w.slices()).toEqual([0, 1000, 1000, 2000, 2000 + BACKOFF_MS])
      expect([w.states(1), w.states(2), w.composer.settled(2), w.states(3), w.lost]).toEqual([
        ['laid', 'laid'],
        ['laid'],
        false,
        ['laid'],
        ['shs-sc-regular'],
      ])
      expect([w.lays.get(3), w.stack.showing(1) === w.stack.contentOf(1)?.key, w.composer.muted(1)]).toEqual([
        lays3,
        true,
        false,
      ])
      await w.run(120_000)
      expect(w.slices()).toHaveLength(5)
      w.dispose()
    })
    it('the network failing for ever: the pages laid with the rest, the slice asked again at 3, 6, 11, 20, 37, 68, 99 s and no faster, no page laid again for an ask that failed', async () => {
      const w = healWorld(Array.from({ length: 200 }, () => 'network' as const))
      await w.run(2500)
      const lays = [...w.lays.values()].reduce((a, b) => a + b, 0)
      await w.run(120_000)
      // (each ask asked once more within it after RETRY_MS: two fetches an ask)
      expect(w.slices().filter((_, k) => k >= 4 && k % 2 === 0)).toEqual(
        [3, 6, 11, 20, 37, 68, 99].map((s) => s * 1000),
      )
      expect(w.slices()).toHaveLength(4 + 2 * 7)
      expect([[...w.lays.values()].reduce((a, b) => a + b, 0), w.states(1), w.states(3), w.lost]).toEqual([
        lays,
        ['laid', 'face'],
        ['laid'],
        ['shs-sc-regular'],
      ])
      w.dispose()
    })
    it('asked only while a page that needs it is near: gone from the view, never asked; near again, asked after BACKOFF_MS and its pages laid', async () => {
      const w = healWorld([503, 503, 503, 503])
      await w.run(2500)
      w.stack.setNear([3])
      await w.run(120_000)
      expect(w.slices()).toEqual([0, 1000, 1000, 2000])
      const back = w.clock.now()
      w.stack.setNear([1, 2, 3])
      await w.run(2000)
      expect(w.slices()).toEqual([0, 1000, 1000, 2000, back + BACKOFF_MS])
      expect([w.states(1), w.states(2)]).toEqual([['laid', 'laid'], ['laid']])
      w.dispose()
    })
    it("a slice not there (404): its units the original's for the visit, asked no more", async () => {
      const w = healWorld([404])
      await w.run(122_500)
      expect(w.slices()).toEqual([0])
      expect([w.states(1), w.composer.settled(2), w.states(3), w.lost]).toEqual([
        ['laid', 'face'],
        true,
        ['laid'],
        ['shs-sc-regular'],
      ])
      w.dispose()
    })
  })
})

describe('the toggles turned and turned back: the drawing a function of the part, the rows and the toggles', () => {
  // (the law, docs/PDF-READER.md §15: every reading option turned on and off again returns the first drawing, member by member,
  // and on again the second. Laid by the reader's own typesetter (layPage under the rules the toggles leave, as typeset.ts
  // makes them), over a part of our own: a paragraph, a block name, and a footnote that names the block's person elsewhere
  // (§19.15: its variant, the name an element). Its rows come as a run brings them: the paragraph's, the block's and the
  // footnote's own first, the footnote's variant after the page is laid: staging, round B14, 2611.03953v2-zh p1)
  const E = 'e'.repeat(64) // the footnote
  const V = 'f'.repeat(64) // its variant
  const B = 'b'.repeat(64) // the block's name
  const P = 'a'.repeat(64) // a paragraph
  const metrics = {
    ready: () => true,
    advance: (_f: string, size: number, t: string) => (size * [...t].length) / 2,
    ink: () => [0.7, 0.2, 0] as [number, number, number],
  }
  const at = (ord: number, kind: string, text: string, y: number): Placed =>
    ({
      ord,
      kind,
      text,
      lead: 12,
      style: { role: 'serif', size: 10, design: 'NimbusRomNo9L-Regu' },
      align: 'l',
      lines: [[1, 0, 72, 400, y, y + 7, y - 2, 72, 400, 0, 10]],
      room: { below: 20, next: 24 },
    }) as unknown as Placed
  const part = {
    format: 1,
    page: 1,
    paper: {
      faces: { fonts: [['NimbusRomNo9L-Regu', 100]] },
      named: [[E, V, [['n0', 0, 12, 22]]]],
      persons: [[B, 'author', 0]],
      splits: [[B, [], [], [0]]],
    },
    flows: [[at(1, 'author', B, 740)], [at(2, 'para', P, 600)], [at(3, 'inknotes', E, 120)]],
  } as unknown as Part
  const T = (s: string) => ({ t: 'text' as const, s })
  const row = (id: string, content: OutPiece[]): Row => ({ id, ok: true, by: 'microsoft:test', content }) as Row
  const ROWS: Record<string, Row> = {
    [P]: row(P, [T('Ein Absatz.')]),
    [B]: row(B, [T('Wenyong Zhou')]),
    [E]: row(E, [T('Korrespondenz: W. Zhou.')]),
    [V]: row(V, [T('Korrespondenz: '), { t: 'el', id: 'n0' }, T('.')]),
  }
  const OPTIONS = ['figures', 'tables', 'heads', 'references', 'names'] as const
  const DEFAULTS = { figures: true, tables: true, heads: true, references: false, names: false }
  /** what page 1 draws: each member's state and its lines' text */
  const drawn = (w: World) =>
    (w.composer.laid(1) as Page | null)?.members.map((m) => [
      m.ord,
      m.state,
      m.lines.map((l) => l[3].map((i) => i.s).join('')).join('|'),
    ])
  it.each(OPTIONS)('%s: off, on, off, on again draw the first and the second drawings', async (option) => {
    let classes: Record<(typeof OPTIONS)[number], boolean> = { ...DEFAULTS }
    const lay = ((p: Part, rows: Rows) => {
      lay.calls++
      return layPage(p, rows as never, rulesFor('de', { leave: leftKinds(classes) }), metrics) as unknown as Page
    }) as unknown as ReturnType<typeof standInLay>
    lay.calls = 0
    const w = world({ pages: new Map([[1, part]]), classes, lay })
    w.stack.setNear([1])
    const rows = statedOnce('de')
    open(w, rows)
    rows.state([ROWS[P]!, ROWS[B]!, ROWS[E]!])
    await settle()
    w.stack.put(1)
    const first = drawn(w)
    expect(first).toBeTruthy()
    // (the variant's row comes once the page is laid; the run goes on)
    rows.state([ROWS[V]!])
    await settle()
    const turn = async (on: boolean) => {
      classes = { ...classes, [option]: on }
      w.composer.setClasses(classes)
      await settle()
      w.clock.advance(HOLD_MS)
      await settle()
      w.stack.put(1)
      await settle()
      return drawn(w)
    }
    const flip = !DEFAULTS[option]
    const second = await turn(flip)
    expect(await turn(!flip)).toEqual(first)
    expect(await turn(flip)).toEqual(second)
  })
  it("a page whose head the paper names waits for the paper's names: a late name row lays it once, never twice (§19.14)", async () => {
    // (a heading whose head name, "Hypothesis", no package names in German: the paper's own name unit's word. Its own row and
    // the paragraph's come first, the name's after: the page waits for it, then commits once, the head drawn in its word; it
    // committed the English head and was laid again when the name came)
    const N = '9'.repeat(64)
    const H = '8'.repeat(64)
    const head = {
      ...at(5, 'heading', H, 700),
      label: {
        ink: [1, 72, 698, 120, 707, 700],
        name: ['Hypothesis', [1, 72, 698, 120, 707, 700]],
        style: { role: 'serif', size: 10 },
      },
    } as unknown as Placed
    const named = {
      ...part,
      paper: { faces: part.paper.faces, names: [['Hypothesis', N]] },
      flows: [[head], [at(2, 'para', P, 600)]],
    } as unknown as Part
    const lay = ((q: Part, rows: Rows) => {
      lay.calls++
      return layPage(q, rows as never, rulesFor('de', { leave: leftKinds(DEFAULTS) }), metrics) as unknown as Page
    }) as unknown as ReturnType<typeof standInLay>
    lay.calls = 0
    const w = world({ pages: new Map([[1, named]]), classes: { ...DEFAULTS }, lay })
    w.stack.setNear([1])
    const rows = statedOnce('de')
    open(w, rows)
    rows.state([row(H, [T('Eine Annahme')]), ROWS[P]!])
    await settle()
    w.stack.put(1)
    await settle()
    expect(Number(w.composer.probe().laidPages)).toBe(0)
    rows.state([row(N, [T('Hypothese')])])
    await settle()
    w.stack.put(1)
    await settle()
    expect(Number(w.composer.probe().commits)).toBe(1)
    expect(drawn(w)?.find(([ord]) => ord === 5)?.[2]).toMatch(/^Hypothese/)
  })
  // (the law over time: after any sequence of row landings, the run's end and toggle changes, page 1 as drawn equals a fresh lay
  // over the rows and toggles as they now stand; a fresh lay that still waits is not judged, the composer keeps the drawing
  // before it then. Each sequence run once with each option turned after every landing)
  const Q = 'd'.repeat(64) // a paragraph whose translator refuses it first
  const refused = (id: string): Row => ({ id, ok: false, why: { kind: 'refused' } }) as Row
  const ROWS_Q = row(Q, [T('Ein zweiter Absatz.')])
  const withQ = {
    ...part,
    flows: [...(part.flows as Placed[][]), [at(4, 'para', Q, 500)]],
  } as unknown as Part
  const onlyQ = { ...part, paper: { faces: part.paper.faces }, flows: [[at(4, 'para', Q, 500)]] } as unknown as Part
  type Step = Row[] | 'end'
  const SEQUENCES: [string, Part, Step[]][] = [
    ["a variant's row after the page is laid", part, [[ROWS[P]!, ROWS[B]!, ROWS[E]!], [ROWS[V]!]]],
    [
      'a refusal before the run ends, the same unit translated later',
      withQ,
      [[ROWS[P]!, ROWS[B]!, ROWS[E]!, ROWS[V]!, refused(Q)], [ROWS_Q]],
    ],
    ['every unit of the page refused, then translated', onlyQ, [[refused(Q)], [ROWS_Q]]],
    ['every unit of the page refused, the run ended, then translated', onlyQ, [[refused(Q)], 'end', [ROWS_Q]]],
    [
      'a refusal, the run ended, then the unit translated',
      withQ,
      [[ROWS[P]!, ROWS[B]!, ROWS[E]!, ROWS[V]!, refused(Q)], 'end', [ROWS_Q]],
    ],
    [
      'a row stated again with its sentences',
      part,
      [[ROWS[P]!, ROWS[B]!, ROWS[E]!, ROWS[V]!], [{ ...ROWS[P]!, sentences: { src: [0], tr: [0] } } as Row]],
    ],
  ]
  /** page 1 as a fresh lay over `rows` and `classes` draws it: undefined where it still waits, null where it lays nothing */
  const freshOf = (p: Part, rows: Rows, classes: Record<(typeof OPTIONS)[number], boolean>) => {
    const page = layPage(p, rows as never, rulesFor('de', { leave: leftKinds(classes) }), metrics) as unknown as Page
    if (page.wait.rows.length || page.wait.faces.length) return undefined
    if (!page.members.some((m) => m.state === 'laid' && m.off)) return null
    return page.members.map((m) => [m.ord, m.state, m.lines.map((l) => l[3].map((i) => i.s).join('')).join('|')])
  }
  const TURNED: readonly ((typeof OPTIONS)[number] | 'none')[] = [...OPTIONS, 'none']
  const cases = SEQUENCES.flatMap(([name, p, steps]) => TURNED.map((o) => [name, o, p, steps] as const))
  it.each(cases)(
    '%s; the option turned after each landing: %s; each drawing a fresh lay',
    async (_name, option, p, steps) => {
      let classes: Record<(typeof OPTIONS)[number], boolean> = { ...DEFAULTS }
      const lay = ((q: Part, rows: Rows) => {
        lay.calls++
        return layPage(q, rows as never, rulesFor('de', { leave: leftKinds(classes) }), metrics) as unknown as Page
      }) as unknown as ReturnType<typeof standInLay>
      lay.calls = 0
      const w = world({ pages: new Map([[1, p]]), classes, lay })
      w.stack.setNear([1])
      const rows = statedOnce('de')
      open(w, rows)
      const settled = async () => {
        await settle()
        w.clock.advance(HOLD_MS)
        await settle()
        w.stack.put(1)
        await settle()
      }
      const judge = (when: string) => {
        const want = freshOf(p, { get: rows.get, done: rows.done }, classes)
        if (want === undefined) return
        const c = w.composer.laid(1)
        const got = !c ? null : w.composer.muted(1) ? 'muted' : drawn(w)
        expect([when, got]).toEqual([when, want])
      }
      let flip = option === 'none' || !DEFAULTS[option]
      for (const [k, step] of steps.entries()) {
        if (step === 'end') rows.end()
        else rows.state(step)
        await settled()
        judge(`step ${k + 1}`)
        if (option === 'none') continue
        classes = { ...classes, [option]: flip }
        flip = !flip
        w.composer.setClasses(classes)
        await settled()
        judge(`step ${k + 1}, ${option} turned`)
      }
    },
  )
  it("a page whose every unit was refused, its run ended, stands as arXiv's for now and never as the page's last word: another try may mend it, and what is laid over it meanwhile is not to go", async () => {
    const lay = ((q: Part, rows: Rows) =>
      layPage(
        q,
        rows as never,
        rulesFor('de', { leave: leftKinds(DEFAULTS) }),
        metrics,
      ) as unknown as Page) as unknown as ReturnType<typeof standInLay>
    lay.calls = 0
    const w = world({ pages: new Map([[1, onlyQ]]), classes: { ...DEFAULTS }, lay })
    w.stack.setNear([1])
    const rows = statedOnce('de')
    open(w, rows)
    rows.state([refused(Q)])
    rows.end()
    await settle()
    w.clock.advance(HOLD_MS)
    await settle()
    expect(w.composer.laid(1)).toBeNull()
    expect(w.settled()(1)).toBe(true)
    expect(w.composer.page(1)?.members.map((m) => m.state)).toEqual(['refused'])
    // (translated after all: its page is laid)
    rows.state([ROWS_Q])
    await settle()
    w.clock.advance(HOLD_MS)
    await settle()
    w.stack.put(1)
    await settle()
    expect(w.composer.laid(1)).not.toBeNull()
  })
  /** a rows source whose rows the test states as a run brings them, a row stated again replacing the one before (a refusal
   *  by a translation another service or a retry brings), and its end */
  function statedOnce(target: string) {
    const got = new Map<string, Row>()
    const ls = new Set<() => void>()
    const r = {
      target,
      done: false,
      get: (id: string) => got.get(id),
      on(f: () => void) {
        ls.add(f)
        return () => ls.delete(f)
      },
      state(list: Row[]) {
        for (const x of list) got.set(x.id, x)
        for (const f of [...ls]) f()
      },
      end() {
        r.done = true
        for (const f of [...ls]) f()
      },
    }
    return r
  }

  // (a note of the author block follows the block's option, both ways (the owner's ruling of 2026-11-13): a \thanks written in
  // \author{…} (`of: 'author'`, its kind a footnote's) and ICML's footnote of the places its class stores (kind `inknames`), each
  // naming the block's person, so with a variant (§19.15). Names off: the member is left, its original drawn, neither its row
  // nor its variant's read; on: the variant drawn, the block's name in it, never the note's own row; off, on, off, on: two
  // drawings, the original and the variant. 2611.03953v2-zh p1 drew the note's own row off and its variant on: two translations
  // of one sentence across the switch)
  const NOTES: [string, Placed][] = [
    ['a \\thanks inside \\author', { ...at(3, 'footnote', E, 120), of: 'author' } as unknown as Placed],
    ['ICML’s footnote of the stored places', at(3, 'inknames', E, 120)],
  ]
  it.each(NOTES)(
    '%s: off the original and no row read, on the variant, never the note’s own row',
    async (_name, note) => {
      const p = { ...part, flows: [[at(1, 'author', B, 740)], [at(2, 'para', P, 600)], [note]] } as unknown as Part
      let classes: Record<(typeof OPTIONS)[number], boolean> = { ...DEFAULTS }
      const read = new Set<string>()
      const lay = ((q: Part, rows: Rows) => {
        lay.calls++
        const seen: Rows = {
          get: (id: string) => {
            read.add(id)
            return rows.get(id)
          },
          done: rows.done,
          ...(rows.kept ? { kept: rows.kept } : {}),
        }
        return layPage(q, seen as never, rulesFor('de', { leave: leftKinds(classes) }), metrics) as unknown as Page
      }) as unknown as ReturnType<typeof standInLay>
      lay.calls = 0
      const w = world({ pages: new Map([[1, p]]), classes, lay })
      w.stack.setNear([1])
      const rows = statedOnce('de')
      open(w, rows)
      rows.state([ROWS[P]!, ROWS[B]!, ROWS[E]!, ROWS[V]!])
      await settle()
      w.stack.put(1)
      await settle()
      const noteOf = () => drawn(w)?.find(([ord]) => ord === 3)
      const off = noteOf()
      expect(off?.[1]).toBe('left')
      expect(read.has(E) || read.has(V)).toBe(false)
      const turn = async (on: boolean) => {
        classes = { ...classes, names: on }
        w.composer.setClasses(classes)
        await settle()
        w.clock.advance(HOLD_MS)
        await settle()
        w.stack.put(1)
        await settle()
        return noteOf()
      }
      const on = await turn(true)
      expect(on?.[1]).toBe('laid')
      expect(String(on?.[2]).trim()).toBe('Korrespondenz: Wenyong Zhou.')
      const drawings = new Set([JSON.stringify(off), JSON.stringify(on)])
      for (const state of [false, true, false, true]) drawings.add(JSON.stringify(await turn(state)))
      expect(drawings.size).toBe(2)
      // (and the count of what the view shows translated follows it: the note counted with the names on, not off)
      expect(kindShown(toggleKind(note), DEFAULTS)).toBe(false)
      expect(kindShown(toggleKind(note), { ...DEFAULTS, names: true })).toBe(true)
    },
  )
})

describe("the base's crops past PDF.js's canvas cap, cut away under the detail's whole area (docs/PDF-READER.md §11.8)", () => {
  afterEach(() => vi.restoreAllMocks())
  /** a page 792 points high at 600 %: 6 CSS px a point, upright */
  const vp = {
    width: 3600,
    height: 4752,
    scale: 6,
    rotation: 0,
    viewBox: [0, 0, 600, 792],
    convertToViewportPoint: (x: number, y: number) => [x * 6, (792 - y) * 6],
  }
  /** a formula's crop on member 10's line: 100 to 120 pt across, 700 to 710 up, so 600 to 720 CSS px across and 492 to 552
   *  down */
  const cropLay = () => {
    const lay = standInLay()
    const withCrop = ((part: Part, rows: Rows) => {
      const p = lay(part, rows)
      for (const m of p.members)
        if (m.state === 'laid' && m.ord === 10)
          m.lines = [[702, 72, 300, [{ s: 'x', x: 100, src: [1, 100, 700, 120, 710, 702], k: 1, piece: '1' }]]] as never
      return p
    }) as unknown as ReturnType<typeof standInLay>
    withCrop.calls = 0
    return withCrop
  }
  /** page 1 laid with its crop, and its overlay with the base crops canvas the page view's resolution drew */
  async function laidWithCrop() {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => ({ drawImage() {}, save() {}, restore() {}, beginPath() {}, rect() {}, clip() {} }) as never,
    )
    const pdfPage = {
      getViewport: () => vp,
      render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
    }
    const w = world({ lay: cropLay() })
    w.composer.setDocuments({
      original: {} as never,
      composed: { getPage: async () => pdfPage } as never,
      groups: groupsStub(),
    })
    w.stack.setNear([1])
    open(w, rowsOf('de', allIds(w)))
    await settle()
    const content = w.stack.contentOf(1) as ViewContent
    expect(content.detail).toBeTypeOf('function')
    const over = document.createElement('div')
    const base = Object.assign(document.createElement('canvas'), { className: 'axt-crops' })
    over.append(base)
    const at = (outputScale = { sx: 0.355, sy: 0.355 }) => ({
      n: 1,
      view: { viewport: vp, outputScale } as never,
      viewport: vp as never,
      signal: new AbortController().signal,
    })
    return { content, over, base, at }
  }
  const detailIn = (over: HTMLElement) => over.querySelector<HTMLCanvasElement>(':scope > canvas.axt-crops-detail')

  it("cuts the base away under the whole area, not the box of the crops' places, the detail canvas that box alone", async () => {
    const { content, over, base, at } = await laidWithCrop()
    const area: DetailArea = { left: 500, top: 400, width: 800, height: 600, px: [1600, 1200] }
    expect(await content.detail!(over, at(), area)).toBe(true)
    const det = detailIn(over)!
    expect(det).not.toBeNull()
    // (the detail canvas the box of the crop's place, well inside the area: its memory)
    const box = detailBoxOf(det)!
    expect(box.width * box.height).toBeLessThan((area.width * area.height) / 20)
    // (the base's own copy of the crop, on its coarser grid, spreads past that box: within the area it draws nothing)
    expect(base.style.clipPath).toBe(holeOf(area, vp))
  })
  it("a crop across the area's edge: the detail draws it up to the edge, the base from the edge on", async () => {
    const { content, over, base, at } = await laidWithCrop()
    // (the area's right edge at 660 CSS px, through the crop's place of 600 to 720)
    const area: DetailArea = { left: 500, top: 400, width: 160, height: 600, px: [320, 1200] }
    expect(await content.detail!(over, at(), area)).toBe(true)
    const box = detailBoxOf(detailIn(over)!)!
    expect(box.left + box.width).toBe(area.left + area.width)
    expect(box.left).toBeLessThanOrEqual(600)
    expect(base.style.clipPath).toBe(holeOf(area, vp))
  })
  it('carries the hole to the base drawn again at the scale, moves it with the area, lets it go with the detail', async () => {
    const { content, over, at } = await laidWithCrop()
    const area: DetailArea = { left: 500, top: 400, width: 800, height: 600, px: [1600, 1200] }
    await content.detail!(over, at(), area)
    // (the base drawn again on another grid at the same scale: the detail of this scale stays, the new base cut as the old)
    await content.again!(over, at({ sx: 0.5, sy: 0.5 }))
    const again = over.querySelector<HTMLCanvasElement>(':scope > canvas.axt-crops')!
    expect(again.style.clipPath).toBe(holeOf(area, vp))
    expect(detailIn(over)).not.toBeNull()
    // (a detail of another area that holds the crop: the hole that area)
    const other: DetailArea = { left: 300, top: 200, width: 900, height: 700, px: [1800, 1400] }
    expect(await content.detail!(over, at(), other)).toBe(true)
    expect(again.style.clipPath).toBe(holeOf(other, vp))
    // (an area no crop meets: no detail crops, the base whole)
    const far: DetailArea = { left: 2000, top: 3000, width: 800, height: 600, px: [1600, 1200] }
    expect(await content.detail!(over, at(), far)).toBe(true)
    expect(detailIn(over)).toBeNull()
    expect(again.style.clipPath).toBe('')
    // (a detail again, then none drawn: let go, the base whole)
    await content.detail!(over, at(), area)
    expect(again.style.clipPath).toBe(holeOf(area, vp))
    expect(await content.detail!(over, at(), null)).toBe(false)
    expect(detailIn(over)).toBeNull()
    expect(again.style.clipPath).toBe('')
  })
})

describe('a page laid and cut for a preview (link previews: lay, region)', () => {
  it('a far right page is laid; a page with no part is not', async () => {
    const w = world()
    w.stack.setNear([1])
    open(w, rowsOf('de', allIds(w), true))
    await settle()
    w.stack.put(1)
    await settle()
    expect(w.composer.laid(4)).toBeNull()
    const signal = new AbortController().signal
    expect(await w.composer.lay(4, signal)).not.toBeNull()
    expect(w.composer.laid(4)).not.toBeNull()
    expect(await w.composer.lay(9, signal)).toBeNull()
  })
  /** pages 1 (near) and 4 (far), page 4's member drawn in a face of its own (`z`) no page near asked */
  const farFace = () => {
    const loaded = new Set<string>()
    const pages = new Map([
      [1, partOf(1, [member(10, 1, 0)])],
      [4, partOf(4, [member(40, 4, 0, 'face:z')])],
    ])
    const faces = heldFaces(loaded)
    const lay = waitingLay(loaded)
    const w = world({ pages, lay, faces, ahead: 0 })
    w.stack.setNear([1])
    return { w, faces, lay }
  }
  it('a far page laid by the composer’s lay (a kept panel’s redraw) whose lay met a slice lost for now: when it comes near, the slice is asked again while it is near, as for a page laid there', async () => {
    const pages = new Map([
      [1, partOf(1, [member(10, 1, 0)])],
      [4, partOf(4, [member(40, 4, 0)])],
    ])
    const heal = vi.fn((_keys: readonly string[], _wanted: () => boolean) => {})
    const faces = { ...facesStub(), lostIn: <T>(f: () => T): [T, string[]] => [f(), ['k']], heal }
    const w = world({ pages, faces, ahead: 0 })
    w.stack.setNear([1])
    open(w, rowsOf('de', allIds(w), true))
    await settle()
    expect(await w.composer.lay(4, new AbortController().signal)).not.toBeNull()
    const asked = heal.mock.calls.length
    w.stack.setNear([1, 4])
    await settle()
    const mine = heal.mock.calls.slice(asked)
    expect(mine.map(([keys]) => keys)).toEqual([['k']])
    expect(mine[0]?.[1]()).toBe(true)
    w.stack.setNear([1])
    expect(mine[0]?.[1]()).toBe(false)
  })
  it('a far page still waiting for rows answers none at once: no face asked for it (its translation has not arrived)', async () => {
    const { w, faces } = farFace()
    open(w, rowsOf('de', ['u10']))
    await settle()
    const asked = faces.asked.length
    expect(await w.composer.lay(4, new AbortController().signal)).toBeNull()
    expect(faces.asked.length).toBe(asked)
    expect(w.composer.laid(4)).toBeNull()
  })
  it('a region copies what the right draws of a page inside a box, read through the stack: its pixels, its crops (from their copy while the page is parked), its translation; none of a page not laid', async () => {
    const w = world()
    w.stack.setNear([2])
    open(w, rowsOf('de', allIds(w), true))
    await settle()
    w.stack.put(2)
    await settle()
    const slot = w.stack.page(2)!
    const holder = document.createElement('div')
    holder.className = 'axt-slot-view'
    const view = document.createElement('div')
    view.className = 'page'
    const wrap = document.createElement('div')
    wrap.className = 'canvasWrapper'
    const canvas = document.createElement('canvas')
    canvas.width = 1600
    canvas.height = Math.round(1600 * (800 / 600))
    wrap.append(canvas)
    const over = document.createElement('div')
    over.className = 'axt-over'
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('aria-hidden', 'true')
    // (a line inside the box (SVG y 300: the page's 500) and one far under it (the page's 100): the copy holds the first alone)
    const textAt = (x: number, y: number, s: string) => {
      const t = document.createElementNS('http://www.w3.org/2000/svg', 'text')
      const span = document.createElementNS('http://www.w3.org/2000/svg', 'tspan')
      span.setAttribute('x', String(x))
      span.setAttribute('y', String(y))
      span.setAttribute('font-size', '9')
      span.textContent = s
      t.append(span)
      return t
    }
    svg.append(textAt(80, 300, 'inside'), textAt(80, 700, 'the paragraph under the figure'))
    const crops = document.createElement('canvas')
    crops.className = 'axt-crops'
    crops.width = canvas.width
    crops.height = canvas.height
    over.append(svg, crops)
    // (the overlay is the holder's, beside the page view: stack.ts puts it there once the page view has drawn)
    view.append(wrap)
    holder.append(view, over)
    slot.append(holder)
    w.stack.drawn.set(2, { view: { div: view } as never, over })
    const signal = new AbortController().signal
    const r = await w.composer.region(2, [60, 400, 360, 700], 1, signal)
    expect(w.stack.read).toHaveBeenCalledWith(2, w.stack.showing(2), signal, expect.any(Function))
    expect(r).not.toBeNull()
    expect(r!.classList.contains('axt-pv-region')).toBe(true)
    expect(r!.querySelectorAll('canvas')).toHaveLength(2)
    const copy = r!.querySelector('svg')!
    expect(copy).not.toBe(svg)
    expect([...copy.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['inside'])
    expect(copy.getAttribute('aria-hidden')).toBe('true')
    expect(r!.textContent).toBe('inside')
    // (the page's top-left at the box's: the box 300 x 300 PDF units at 4/3 CSS px a unit)
    expect(Number.parseFloat(copy.style.left)).toBeCloseTo(-60 * (4 / 3), 3)
    expect(Number.parseFloat(copy.style.top)).toBeCloseTo(-(800 - 700) * (4 / 3), 3)
    expect(await w.composer.region(3, [60, 400, 360, 700], 1, signal)).toBeNull()
    // (parked off the view: its crops' canvas let go to the copy of their box, read from that copy; the page view's as it is)
    const draws: { to: HTMLCanvasElement; from: unknown }[] = []
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      const to = this
      return { imageSmoothingEnabled: true, drawImage: (from: unknown) => draws.push({ to, from }) } as never
    })
    try {
      expect(cropsAway(over)).toBeGreaterThan(0)
      expect(crops.width).toBe(0)
      const copy = draws[0]?.to
      const parked = await w.composer.region(2, [60, 400, 360, 700], 1, signal)
      expect([...parked!.querySelectorAll('canvas')].map((c) => c.className)).toEqual(['axt-pv-page', 'axt-pv-crops'])
      expect(draws.find((d) => d.to.className === 'axt-pv-crops')?.from).toBe(copy)
    } finally {
      spy.mockRestore()
    }
  })
})

describe("a region at a scale past what its page's drawing holds, drawn anew at the device's pixels (a kept panel zoomed past its pane)", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
  const BOX: [number, number, number, number] = [60, 400, 360, 700]
  /** page 2 (600 x 800 pt) laid and drawn at the stack's scale 1 on a screen of 2 device px a CSS px (its page view's canvas 1,600
   *  px across its 800 CSS px), drawn under a canvas cap of `cap` pixels; the composed document's page a stand-in of PDF.js's whose
   *  renders are recorded (failing where `fail`); a crop of the original (20 x 20 pt) on member 20's line where `crop` */
  async function drawn(o: { cap?: number; fail?: boolean; crop?: boolean } = {}) {
    vi.stubGlobal('devicePixelRatio', 2)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => ({ drawImage() {}, save() {}, restore() {}, beginPath() {}, rect() {}, clip() {} }) as never,
    )
    const renders: { scale: number; transform: number[] | undefined; config: unknown; px: [number, number] }[] = []
    const vpAt = (s: number) => ({
      width: 600 * s,
      height: 800 * s,
      scale: s,
      rotation: 0,
      viewBox: [0, 0, 600, 800],
      convertToViewportPoint: (x: number, y: number) => [x * s, (800 - y) * s],
    })
    const pdfPage = {
      getViewport: ({ scale }: { scale: number }) => vpAt(scale),
      render: (p: {
        canvas: HTMLCanvasElement
        viewport: { scale: number }
        transform?: number[]
        optionalContentConfigPromise?: unknown
      }) => {
        renders.push({
          scale: p.viewport.scale,
          transform: p.transform,
          config: p.optionalContentConfigPromise,
          px: [p.canvas.width, p.canvas.height],
        })
        return { promise: o.fail ? Promise.reject(new Error('the worker')) : Promise.resolve(), cancel() {} }
      },
    }
    const lay = standInLay()
    const withCrop = ((part: Part, rows: Rows) => {
      const p = lay(part, rows)
      if (o.crop)
        for (const m of p.members)
          if (m.state === 'laid' && m.ord === 20)
            m.lines = [
              [600, 72, 300, [{ s: 'x', x: 100, src: [2, 100, 590, 120, 610, 600], k: 1, piece: '1' }]],
            ] as never
      return p
    }) as unknown as ReturnType<typeof standInLay>
    withCrop.calls = 0
    const g = groupsStub()
    const w = world({
      lay: withCrop,
      kit: { lib: { OutputScale: { capPixels: (max: number) => max } } } as unknown as Kit,
    })
    w.composer.setDocuments({ original: {} as never, composed: { getPage: async () => pdfPage } as never, groups: g })
    w.stack.setNear([2])
    open(w, rowsOf('de', allIds(w), true))
    await settle()
    w.stack.put(2)
    await settle()
    const view = document.createElement('div')
    view.className = 'page'
    const wrap = document.createElement('div')
    wrap.className = 'canvasWrapper'
    const canvas = document.createElement('canvas')
    canvas.width = 1600
    canvas.height = Math.round((1600 * 800) / 600)
    wrap.append(canvas)
    view.append(wrap)
    const over = document.createElement('div')
    over.className = 'axt-over'
    over.append(document.createElementNS('http://www.w3.org/2000/svg', 'svg'))
    w.stack.drawn.set(2, {
      view: { div: view, maxCanvasPixels: o.cap ?? 2 ** 25, capCanvasAreaFactor: -1 } as never,
      over,
    })
    return { w, g, renders }
  }
  const canvases = (r: HTMLElement | null) =>
    [...(r?.querySelectorAll('canvas') ?? [])].map((c) => [c.className, c.width, c.height])

  it("drawn anew where its drawing holds fewer pixels than the scale asks: the composed page with its laid groups off on the box alone, at the device's pixels, in the scheduler's turn; its translation copied", async () => {
    const { w, g, renders } = await drawn()
    const signal = new AbortController().signal
    // (the box 300 x 300 pt at 300 %: 1,200 CSS px, 2,400 device px; the drawing holds 2 a CSS px of the stack's, 6 asked)
    const r = await w.composer.region(2, BOX, 3, signal)
    expect(w.stack.turn).toHaveBeenCalledWith(2, w.stack.showing(2), signal, expect.any(Function))
    expect(renders).toHaveLength(1)
    const k = 3 * (96 / 72) * 2
    expect(renders[0]!.scale).toBeCloseTo(k, 9)
    expect(renders[0]!.transform?.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([
      1,
      0,
      0,
      1,
      -60 * 8,
      -(800 - 700) * 8,
    ])
    expect(renders[0]!.config).toBe(g.laid)
    expect(renders[0]!.px).toEqual([2400, 2400])
    expect(canvases(r)).toEqual([['axt-pv-page', 2400, 2400]])
    expect(Number.parseFloat(r!.style.width)).toBeCloseTo(1200, 6)
    expect(r!.querySelector('svg')).not.toBeNull()
  })
  it("its crops cut at that resolution on the box's own grid, from the crop configuration's render (the page's detail crops' means)", async () => {
    const { w, g, renders } = await drawn({ crop: true })
    const r = await w.composer.region(2, BOX, 3, new AbortController().signal)
    expect(renders.map((x) => x.config)).toEqual([g.laid, g.crops])
    expect(canvases(r)).toEqual([
      ['axt-pv-page', 2400, 2400],
      ['axt-pv-crops', 2400, 2400],
    ])
  })
  it('where its drawing holds the pixels the scale asks: its copy, as before, nothing drawn', async () => {
    const { w, renders } = await drawn()
    const r = await w.composer.region(2, BOX, 1, new AbortController().signal)
    expect(renders).toHaveLength(0)
    expect(w.stack.turn).not.toHaveBeenCalled()
    expect(canvases(r)).toEqual([['axt-pv-page', 800, 800]])
  })
  it('within the canvas cap its page view is drawn under: past it, the best it can; where the cap gives no more than the copy, the copy', async () => {
    const a = await drawn({ cap: 1_000_000 })
    const r = await a.w.composer.region(2, BOX, 3, new AbortController().signal)
    // (sqrt(1,000,000 / 1,200²) = 0.83 device px a CSS px: 1,000 px across, over the copy's 800)
    expect(canvases(r)).toEqual([['axt-pv-page', 1000, 1000]])
    expect(a.renders[0]!.scale).toBeCloseTo(3 * (96 / 72) * (1000 / 1200), 9)
    vi.restoreAllMocks()
    document.body.replaceChildren()
    const b = await drawn({ cap: 400_000 })
    expect(canvases(await b.w.composer.region(2, BOX, 3, new AbortController().signal))).toEqual([
      ['axt-pv-page', 800, 800],
    ])
    expect(b.renders).toHaveLength(0)
  })
  it('a drawing that fails keeps the copy (never nothing); one given up answers nothing', async () => {
    const a = await drawn({ fail: true })
    expect(canvases(await a.w.composer.region(2, BOX, 3, new AbortController().signal))).toEqual([
      ['axt-pv-page', 800, 800],
    ])
    const ac = new AbortController()
    const p = a.w.composer.region(2, BOX, 3, ac.signal)
    ac.abort()
    expect(await p).toBeNull()
  })
})
