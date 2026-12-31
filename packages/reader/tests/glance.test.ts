// The glance as its slot's cover (glance/glance.ts): what it names when asked, and what it asks of the host. When a cover comes,
// stands, fades and goes is the stack's one rule (stack.ts `cover`, held by stack.test.ts and one-picture.test.ts); the pane here
// stands in for it at its simplest: over arXiv's page with its pixels (the contents `left`, the left pane's copy, and `original`, the
// page's own view) the cover named is made once and kept until another is whole, and it is taken off at once over anything else
// (`laid:<tick>`, a page of the layer) or where none is named. The page's read is a block of one line, its lay a line of text.
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Lay, Page } from '../src/compose/page.ts'
import { createServed } from '../src/compose/served.ts'
import { ATTRIBUTE, decidedFor } from '../src/compose/text-rendering.ts'
import { type GlanceDeps, glance as glanceOf } from '../src/glance/glance.ts'
import type { Prefs } from '../src/prefs.ts'
import type { Stack, ViewContent } from '../src/stack/stack.ts'
import { READER_CSS as SHEET } from '../src/styles.ts'
import { drawing } from './drawing.ts'
import { type Viewport, viewportAt } from './helpers/page-view.ts'

/** what the page's read gives: a block of one line, a unit of the page's own (`unit` and the page's number its id: another
 *  file's page is another unit); or, where the test says, a name alone (no unit); `more`: the baselines of its lines after the
 *  first; `formula`: with an element, whose ink this is; `first`: the colour of its letters; `second`: a second block under it, its letters in `colour`, its unit's name `secondUnit`, of `kinds`; `lacks`: what of the page's
 *  drawing was not there to read its letters' places off; `beside`: the baselines of lines of the page that are of no block.
 *  `blank`: the pages with no line at all; `long`: the first block's unit of many words;
 *  `figure`: the ink of a number of that element's, in the text's face; `displays`: the formulas on lines of their own the first
 *  block goes on past.
 *  Every line as wide as another, of 10 pt, its ink 2.2 under its baseline and 6.9 over it */
const read = vi.hoisted(() => ({
  name: false,
  more: [] as number[],
  formula: undefined as number[] | undefined,
  second: false,
  secondUnit: 'u2',
  first: '#000000',
  colour: '#000000',
  unit: 'u',
  lacks: undefined as 'list' | 'face' | undefined,
  beside: [] as number[],
  figure: undefined as number[] | undefined,
  of: [] as string[],
  kinds: [] as string[],
  displays: [] as string[],
  blank: [] as number[],
  long: false,
}))
const line = (base: number, fill = '#000000') => {
  const ink = [72, base - 2.2, 300, base + 6.9]
  return { runs: [{ s: 'A line of the page.', ink, at: [{ ink }], fill }], ink, x0: 72, x1: 300, base, size: 10 }
}
vi.mock('../src/glance/read.ts', async (real) => ({
  ...(await real<object>()),
  blocksOfPage: (page: { pageNumber?: number }) => {
    if (read.blank.includes(page.pageNumber ?? 1)) return { blocks: [], lines: [], gone: new Set() }
    const first = [700, ...read.more].map((base) => line(base, read.first))
    if (read.figure) first[0]?.runs.push({ s: '7', ink: read.figure, at: [{ ink: read.figure }], fill: read.first })
    const blocks = [
      {
        ...(read.name
          ? { name: 'abstract' }
          : {
              unit: {
                id: `${read.unit}${page.pageNumber ?? 1}`,
                kind: 'para',
                content: [{ t: 'text', s: 'A line of the page.'.repeat(read.long ? 9 : 1) }],
              },
            }),
        lines: first,
        of: read.of,
        els: [
          ...(read.formula ? [['e1', { kind: 'other', ink: [[1, ...read.formula, 700]] }]] : []),
          ...read.displays.map((id) => [id, { kind: 'display', ink: [], keep: 1 }]),
        ],
        math: new Map(read.figure ? first[0]?.runs.slice(1).map((r) => [r, null]) : []),
      },
      ...(read.second
        ? [
            {
              unit: { id: read.secondUnit, kind: 'para', content: [{ t: 'text', s: 'Another line of it.' }] },
              lines: [line(400, read.colour)],
              els: [],
              math: new Map(),
              of: read.kinds,
            },
          ]
        : []),
    ]
    return {
      blocks,
      lacks: read.lacks,
      lines: [...blocks.flatMap((b) => b.lines), ...read.beside.map((base) => line(base))],
    }
  },
  partOf: (page: number, blocks: { lines: ReturnType<typeof line>[] }[]) => ({
    page,
    base: blocks[0]?.lines[0]?.base,
    of: blocks.map((b) => [(b as { unit?: { id: string } }).unit?.id, b.lines[0]?.base]),
    flows: blocks.map((b) => [{ style: { fill: Number.parseInt(b.lines[0]?.runs[0]?.fill.slice(1) ?? '0', 16) } }]),
  }),
}))

const lay: Lay = (part) =>
  ({
    page: part.page,
    wait: { rows: [], faces: [] },
    members: [
      {
        ord: 0,
        state: 'laid',
        // (on its first block's first line, whichever the settings leave first)
        lines: [
          [(part as { base?: number }).base ?? 700, 72, 300, [{ s: 'texte', face: '400 100px f', size: 10, x: 72 }]],
        ],
      },
    ],
    links: [],
  }) as unknown as Page

/** a lay of the blocks the host has answered, each drawn as its unit's name: what is seen says which are in French */
const answered: Lay = (part, rows) => {
  const page = lay(part, rows)
  const of = (part as unknown as { of: [string, number][] }).of
  const members = of.flatMap(([id, base], ord) =>
    rows.get(id)
      ? [{ ord, state: 'laid', lines: [[base, 72, 300, [{ s: `${id} `, face: '400 100px f', size: 10, x: 72 }]]] }]
      : [],
  )
  return { ...page, members } as unknown as Page
}

/** the same lay, its line with these formulas of the page's: the box each is cut from, where it stands now, and its ink */
const laying =
  (...formulas: [box: number[], x: number, ink?: number[][]][]): Lay =>
  (part, rows) => {
    const page = lay(part, rows)
    for (const m of page.members)
      for (const [, , , items] of (m as { lines: [number, number, number, object[]][] }).lines)
        for (const [box, x, ink] of formulas) items.push({ src: [1, ...box, 700], x, k: 1, ink })
    return page
  }

/** what the pages have under their text: a colour from one height to another, from the page's top, on white, as far to the left
 *  as the page's edge or `right`; `wait`: painted when the test says (`painted`, one a painting), `fails`: never; the paintings
 *  begun, by page, those given up, and the canvases they were painted on */
const ground = {
  bands: [] as { of?: number; from: number; to: number; right?: number; is: string }[],
  wait: false,
  fails: false,
  painted: [] as (() => void)[],
  begun: [] as number[],
  ended: [] as number[],
  on: [] as HTMLCanvasElement[],
}
/** page n of a file as PDF.js has one that is drawn: its list held, and painted again when it is asked */
const drawnPage = (pageNumber: number, userUnit = 1) => ({
  pageNumber,
  userUnit,
  getViewport: ({ scale }: { scale: number }) => viewportAt(scale, userUnit),
  _intentStates: new Map([['0_', { displayReadyCapability: {}, operatorList: { lastChunk: true } }]]),
  render: ({
    canvas,
    viewport,
    transform,
  }: {
    canvas: HTMLCanvasElement
    viewport: Viewport
    transform?: [number, number, number, number, number, number]
  }) => {
    let cancel = () => {}
    const cancelled = new Promise<never>((_, no) => {
      cancel = () => {
        ground.ended.push(pageNumber)
        no(new Error('given up'))
      }
    })
    const painting = (async () => {
      ground.begun.push(pageNumber)
      ground.on.push(canvas)
      if (ground.wait) await new Promise<void>((f) => ground.painted.push(f))
      if (ground.fails) throw new Error('not painted')
      const cx = canvas.getContext('2d') as CanvasRenderingContext2D
      if (transform) cx.setTransform(...transform)
      const k = viewport.width / 612
      cx.fillStyle = '#fff'
      cx.fillRect(0, 0, viewport.width, viewport.height)
      for (const { of, from, to, right = 612, is } of ground.bands) {
        cx.fillStyle = is
        if (!of || of === pageNumber) cx.fillRect(0, from * k, right * k, (to - from) * k)
      }
    })()
    return { promise: Promise.race([painting, cancelled]), cancel }
  },
})
/** a pane of `pages` slots, each showing the content the test says, its cover the stack's rule at its simplest */
function pane(pages = 3, unit = 1) {
  const slots = Array.from({ length: pages }, () => document.createElement('div'))
  const keys = new Map<number, string>()
  const viewport = viewportAt(1, unit)
  /** whether the pixels of the page a slot shows are in it (a test takes them out: the page being drawn again) */
  let pixels = true
  /** page 1's canvas as the test has it drawn anew (`area`; null: on its way) */
  let anew: HTMLCanvasElement | null | undefined
  const canvasOf = (n: number) =>
    n === 1 && anew !== undefined
      ? anew
      : (slots[n - 1]?.querySelector<HTMLCanvasElement>('.axt-slot-view canvas') ?? null)
  const isOriginal = (n: number) => keys.get(n) === 'left' || keys.get(n) === 'original'
  const cover = (n: number) => {
    const next = isOriginal(n) ? (stack.contentOf(n) as ViewContent | null)?.cover : null
    if (!next) return off(n)
    if (coming.has(n) && coming.get(n)?.key !== next.key) coming.get(n)?.end()
    if (!stack.pixels(n) || coming.has(n) || has.get(n)?.key === next.key) return
    const ac = new AbortController()
    let el: HTMLElement | null = null
    const it = {
      key: next.key,
      end: () => {
        el?.remove()
        ac.abort()
        if (coming.get(n) === it) coming.delete(n)
      },
    }
    coming.set(n, it)
    void next.over({ signal: ac.signal, over: has.has(n) }).then((x) => {
      if (coming.get(n) !== it) return
      coming.delete(n)
      if (!x) return it.end()
      has.get(n)?.end()
      el = x
      slots[n - 1]?.prepend(x)
      has.set(n, it)
      tell('shown', { n, key: it.key })
      cover(n)
    })
  }
  /** each slot's cover, and the one being drawn to take its place */
  const has = new Map<number, { key: string; end(): void }>()
  const coming: typeof has = new Map()
  const off = (n: number) => {
    for (const of of [has, coming]) {
      of.get(n)?.end()
      of.delete(n)
    }
  }
  /** slot n shows the content `key`, in place of what it showed: the stack's swap */
  function show(n: number, key: string) {
    const slot = slots[n - 1] as HTMLElement
    const holder = document.createElement('div')
    holder.className = 'axt-slot-view'
    holder.dataset.key = key
    holder.append(Object.assign(document.createElement('canvas'), { width: 612, height: 792 }))
    const was = slot.querySelector('.axt-slot-view')
    if (was) was.replaceWith(holder)
    else slot.append(holder)
    keys.set(n, key)
    if (n === 1) anew = undefined
    coming.get(n)?.end()
    tell('shown', { n, key })
    tell('drawn', { n, key })
    cover(n)
  }
  /** slot n's drawing let go (its page far), its cover with it: the stack's release */
  function gone(n: number) {
    keys.delete(n)
    off(n)
    ;(slots[n - 1] as HTMLElement).replaceChildren()
  }
  /** the pages in view, the one the reader is at first (null: every page, a pane tall enough for them all, the reader
   *  at the first) */
  let view: number[] | null = null
  const inView = (n: number) => !view || view.includes(n)
  /** the page the reader is at where the pages in view are not told yet (a pane back on screen at another place) */
  let at: number | null = null
  /** each asking of the slots' contents again (`refresh`: the page, 0 for every page) */
  const judged: number[] = []
  /** who listens to the stack's events (the glance's record alone: none without it), told when the test says */
  const heard: [string, (e: object) => void][] = []
  const tell = (type: string, e: object) => {
    for (const [t, f] of [...heard]) if (t === type) f(e)
  }
  const stack: Stack = {
    pages,
    inView,
    main: () => at ?? (view ? (view[0] ?? 0) : 1),
    stands: (n: number) => (at === null ? inView(n) : n === at),
    page: (n: number) => slots[n - 1] ?? null,
    viewport: () => viewport,
    contentOf: () => null,
    refresh: (n?: number) => {
      judged.push(n ?? 0)
      for (let m = 1; m <= pages; m++) if (!n || m === n) cover(m)
    },
    pixels: (n: number) => (pixels && isOriginal(n) ? canvasOf(n) : null),
    covering: (n: number) => has.get(n)?.key ?? null,
    showing: (n: number) => keys.get(n) ?? null,
    turn: async (_n: number, _key: string, _signal: AbortSignal, f: () => unknown) => f(),
    on: (type: string, f: (e: object) => void) => {
      const one: [string, (e: object) => void] = [type, f]
      heard.push(one)
      return () => void heard.splice(heard.indexOf(one), 1)
    },
  } as unknown as Stack
  const over = (n: number) => [...(slots[n - 1] as HTMLElement).querySelectorAll<HTMLElement>('[data-axt-glance]')]
  return {
    stack,
    show,
    gone,
    over,
    viewport,
    judged,
    heard,
    tell,
    slot: (n: number) => slots[n - 1] as HTMLElement,
    /** the pages in view from now, each page that comes into it or goes from it told (the stack's `view`) */
    /** the reader at page n, the pages in view as they were told before */
    moved(n: number) {
      at = n
    },
    view(...ns: number[]) {
      at = null
      const was = slots.map((_, i) => inView(i + 1))
      view = ns
      for (let i = 0; i < slots.length; i++) if (was[i] !== inView(i + 1)) tell('view', { n: i + 1, on: inView(i + 1) })
    },
    pixels(on: boolean) {
      pixels = on
    },
    /** page 1 drawn on `canvas` by now, `seen` of it in view: told as the stack tells it */
    area(seen: readonly number[], canvas: HTMLCanvasElement | null) {
      anew = canvas
      tell('area', { n: 1, seen })
    },
  }
}

/** a document that hides no layer */
const ALL = async () => ({ isVisible: () => true })
/** the original open: a document of a file (PDF.js's fingerprint of it `id`), each page of it asked for told */
const fileOf = (id: string, userUnit = 1) => ({
  fingerprints: [id, null],
  getOptionalContentConfig: ALL,
  getPage: vi.fn(async (n: number) => drawnPage(n, userUnit)),
})
const FILE = fileOf('a')
const deps = (p: ReturnType<typeof pane>, o: Partial<GlanceDeps> = {}): GlanceDeps => ({
  root: document.createElement('div'),
  stack: p.stack,
  scrolledAt: () => 0,
  doc: () => FILE as never,
  ops: {} as never,
  kit: {} as never,
  paints: () => {},
  served: { faces: { ready: async () => {}, classOf: () => 'f' } } as never,
  lay: async () => lay,
  ask: async (units) => units.map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }) as never),
  lang: () => 'fr',
  classes: () => null,
  may: () => true,
  final: () => true,
  // (no stay asked of a page in view, but in the tests of the stay itself)
  stayMs: 0,
  ...o,
})
/** the glances a test has made, ended with it: a wait of one left would run out in another test, on that test's clock */
const made: ReturnType<typeof glanceOf>[] = []
/** a visit's glance, going on from its coming, as where its three conditions hold then (reader.ts `glanceMay`) */
const glance = (d: GlanceDeps) => {
  const g = glanceOf(d)
  made.push(g)
  d.stack.contentOf = (n) => ({ key: 'left', cover: g.cover(n) }) as never
  g.run(true)
  return g
}
/** every task queued so far run */
const settled = () => new Promise((f) => setTimeout(f))
/** the task run out, nothing of the next */
const taskDone = async () => {
  for (let i = 0; i < 12; i++) await null
}

let sees: ReturnType<typeof drawing>
/** the canvas a glance covers its originals with, and the one its formulas are cut onto */
const under = (el?: HTMLElement) => el?.querySelector(':scope > canvas') as HTMLCanvasElement
const crops = (el?: HTMLElement) => el?.querySelector(':scope > svg ~ canvas') as HTMLCanvasElement
/** the pixel of a glance's cover at a point of the page, from its top (its height 792): two pixels a point */
const cover = (el: HTMLElement | undefined, x: number, y: number) => sees.at(under(el), 2 * x, 2 * y)
const WHITE = [255, 255, 255, 255]
const NONE = [0, 0, 0, 0]

afterEach(() => {
  for (const g of made.splice(0)) g.dispose()
  sees.end()
})
beforeEach(() => {
  sees = drawing()
  Object.assign(ground, { bands: [], wait: false, fails: false, painted: [], begun: [], ended: [], on: [] })
  read.name = read.second = false
  read.first = read.colour = '#000000'
  read.formula = read.figure = undefined
  read.lacks = undefined
  read.beside = []
  read.more = []
  read.unit = 'u'
  read.displays = []
  FILE.getPage.mockClear()
})

/** what an answer leaves to be asked again: these units (by their ids), each `ms` from then */
const leaves = (units: readonly { id: string }[], ms: Record<string, number>) =>
  units.flatMap(({ id }, unit) => (id in ms ? [{ unit, afterMs: ms[id] as number }] : []))
/** each ask of the host, answered or refused when the test says; given up with its signal, as a host must */
function host() {
  const all: {
    page: number
    ids: string[]
    signal: AbortSignal
    answer(none?: string[], left?: Record<string, number>): void
    refuse(e?: unknown): void
  }[] = []
  const ask: GlanceDeps['ask'] = (units, page, _lang, signal) =>
    new Promise((f, r) => {
      signal.addEventListener('abort', () => r(signal.reason))
      all.push({
        page,
        ids: units.map((u) => u.id),
        signal,
        // (`none`: the units it has no answer for; `left`: those to be asked again, and how long from then)
        answer: (none = [], left) => {
          const rows = units
            .filter((u) => !none.includes(u.id) && !(left && u.id in left))
            .map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }) as never)
          f(left ? { rows, left: leaves(units, left) } : rows)
        },
        refuse: (e = new Error('glance: 503')) => r(e),
      })
    })
  return { all, ask, pages: () => all.map((a) => a.page) }
}
const busy = (afterMs: number) => Object.assign(new Error('glance: 503'), { afterMs })

describe('a page’s glance, its slot’s cover', () => {
  it('comes over arXiv’s page once the pane has drawn it, and is told a turn after the stack is given it: nothing of its own is asked from within the stack’s task', async () => {
    const p = pane()
    const told: number[] = []
    /** what was told by the end of the task the stack put each cover in place */
    const within: number[][] = []
    p.stack.on('shown', () => within.push([...told]))
    glance(deps(p, { told: (n) => told.push(n) }))
    await settled()
    expect(p.over(1)).toHaveLength(0)
    p.show(1, 'left')
    expect(told).toEqual([])
    await settled()
    expect(p.over(1)).toHaveLength(1)
    expect(p.over(1)[0]?.textContent).toBe('texte')
    expect(told).toEqual([1])
    expect(within.every((t) => !t.length)).toBe(true)
    // (an overlay of its slot as the final page's is, over the page's own layers; its frame the slot's at any zoom: stated in
    // the slot's own scale, never in pixels)
    const el = p.over(1)[0] as HTMLElement
    expect([el.className, el.style.zIndex]).toEqual(['axt-over', '1'])
    expect(SHEET).toMatch(/\.axt-over \{[^}]*position: absolute/)
    expect(el.style.getPropertyValue('--axt-frame-w')).toBe('calc(var(--total-scale-factor) * 612px)')
    // (its box that frame, which PDF.js floors the page's by: what lies in it by its shares lies where its text does)
    expect([el.style.width, el.style.height]).toEqual(['var(--axt-frame-w)', 'var(--axt-frame-h)'])
  })

  /** the first page's glance, and where its cover stands down the page at `x` and across it at `y` (each a stretch, in
   *  points from the page's top or its left) */
  const covered = async () => {
    const p = pane()
    glance(deps(p))
    p.show(1, 'left')
    await settled()
    const el = p.over(1)[0]
    const stretches = (n: number, at: (i: number) => number[]) => {
      const out: number[][] = []
      let from = -1
      for (let i = 0; i <= 2 * n; i++) {
        const is = i < 2 * n && (at(i / 2)[3] as number) > 127
        if (is && from < 0) from = i
        if (!is && from >= 0) {
          out.push([from / 2, i / 2])
          from = -1
        }
      }
      return out
    }
    return {
      el,
      down: (x: number) => stretches(792, (y) => cover(el, x, y)),
      across: (y: number) => stretches(612, (x) => cover(el, x, y)),
    }
  }
  /** (to the half pixel a side falls in) */
  const near = (...at: number[]) => at.map((v) => expect.closeTo(v, 0))

  it('covers the blocks’ originals in white under every translation: one canvas, first in the glance, of their lines’ ink, each down to the next, and their formulas’, a hair wider', async () => {
    read.more = [680]
    read.formula = [320, 690, 350, 712]
    const { el, down, across } = await covered()
    expect([...(el?.children ?? [])].map((x) => x.tagName.toLowerCase())).toEqual(['canvas', 'svg'])
    expect(el?.querySelectorAll('svg path')).toHaveLength(0)
    // (72..300 across; its ink from 706.9 down to the next line's foot, at 677.8, the leading between the two with it)
    expect(down(100)).toEqual([near(792 - 706.9 - 1.5, 792 - 677.8 + 1.5)])
    expect(across(90)).toEqual([near(72 - 1.5, 300 + 1.5), near(320 - 1.5, 350 + 1.5)])
    expect(down(330)).toEqual([near(792 - 712 - 1.5, 792 - 690 + 1.5)])
    expect(cover(el, 100, 90)).toEqual(WHITE)
    // (it lies on the page as the crops do, at any zoom, and in the page's place: no blend of the crops')
    expect([under(el).className, under(el).style.mixBlendMode]).toEqual(['axt-crops', 'normal'])
    expect(under(el).style.getPropertyValue('--axt-crops-w')).toBe('calc(var(--total-scale-factor) * 612px)')
    expect([under(el).width, under(el).height]).toEqual([1224, 1584])
  })

  it('covers them where they stand on a page whose own unit is no point (/UserUnit): the canvas as large as the page’s frame, which counts the unit already', async () => {
    const p = pane(1, 1.5)
    const file = fileOf('a', 1.5)
    glance(deps(p, { doc: () => file as never }))
    p.show(1, 'left')
    await settled()
    const [el] = p.over(1)
    expect(el?.style.getPropertyValue('--axt-frame-w')).toBe('calc(var(--total-scale-factor) * 612px)')
    expect(under(el).style.getPropertyValue('--axt-crops-w')).toBe('calc(var(--total-scale-factor) * 612px)')
    expect(under(el).style.getPropertyValue('--axt-crops-h')).toBe('calc(var(--total-scale-factor) * 792px)')
    // (three pixels a unit of the page's: its first line's ink, 72..300 across at 699 up)
    const at = (x: number) => sees.at(under(el), 3 * x, 3 * (792 - 702))
    expect([at(60), at(100), at(290), at(320)]).toEqual([NONE, WHITE, WHITE, NONE])
  })

  it('covers no ink of a line that stays the original’s: wider half way to it at the most, and never less than its own ink', async () => {
    const at = async (...beside: number[]) => {
      read.beside = beside
      return (await covered()).down(100)
    }
    const [top, foot] = [792 - 706.9, 792 - 697.8]
    // (a line apart from it on either side binds nothing)
    expect(await at(714, 686)).toEqual([near(top - 1.5, foot + 1.5)])
    // (lines set close: 0.9 of a point free on either side)
    expect(await at(710, 690)).toEqual([near(top - 0.45, foot + 0.45)])
  })

  describe('what its originals’ places show', () => {
    /** page 1 with a band of colour under its first line, its second block on white; a glance of it, shown */
    const shown = async (o: Partial<GlanceDeps> = {}, p = pane()) => {
      read.second = true
      ground.bands = [
        { from: 60, to: 130, is: '#0a64c8' },
        { from: 60, to: 130, right: 90, is: '#28b43c' },
      ]
      const steps: string[] = []
      const both: Lay = (part, rows) => {
        const { members, ...page } = lay(part, rows)
        const second = [[400, 72, 300, [{ s: 'suite', face: '400 100px f', size: 10, x: 72 }]]]
        return { ...page, members: [members[0], { ...members[0], ord: 1, lines: second }] } as unknown as Page
      }
      glance(deps(p, { lay: async () => both, note: (x) => steps.push(x), ...o }))
      p.show(1, 'left')
      await settled()
      return { p, steps, el: p.over(1)[0] as HTMLElement }
    }
    const COLOUR = [10, 100, 200, 255]
    const OTHER = [40, 180, 60, 255]

    it('is the page without its text: a block on a colour is translated on it, and nothing of the page is read back', async () => {
      const { el } = await shown()
      expect(el.textContent).toBe('textesuite')
      expect(cover(el, 100, 90)).toEqual(COLOUR)
      expect(cover(el, 100, 390)).toEqual(WHITE)
      // (each colour ends in it where it ends in the page, to the pixel)
      expect([cover(el, 89.5, 90), cover(el, 90, 90)]).toEqual([OTHER, COLOUR])
      // (nor is a point beside the covers touched, on the colour as it is)
      expect(cover(el, 400, 90)).toEqual(NONE)
      expect(sees.counted.reads).toBe(0)
    })

    it('is white until that page is painted, the translation never kept waiting; painted, the colours come and no pixel of what stands on white changes', async () => {
      ground.wait = true
      const { el, steps } = await shown()
      expect(el.textContent).toBe('textesuite')
      expect(steps.at(-1)).toBe('p1.shown.b2')
      expect([cover(el, 100, 90), cover(el, 100, 390)]).toEqual([WHITE, WHITE])
      /** the second block's cover and the page round it, its edges with it */
      const patch = () =>
        Array.from({ length: 900 }, (_, i) => cover(el, 60 + (i % 30), 380 + Math.floor(i / 30) / 1.5))
      const was = patch()
      ground.painted[0]?.()
      await settled()
      expect(cover(el, 100, 90)).toEqual(COLOUR)
      expect(patch()).toEqual(was)
      expect(new Set(was.map((x) => x[3])).size).toBeGreaterThan(1)
      expect(steps.at(-1)).toBe('p1.ground')
    })

    it('is painted from its translation’s drawing on: nothing of it is begun while the page is asked, its original just drawn', async () => {
      let answer = () => {}
      const { p } = await shown({
        ask: (units) =>
          new Promise((f) => {
            answer = () => f(units.map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }) as never))
          }),
      })
      expect(ground.begun).toEqual([])
      answer()
      await settled()
      expect(ground.begun).toEqual([1])
      expect(cover(p.over(1)[0], 100, 90)).toEqual(COLOUR)
    })

    it('stays white where that page cannot be painted, and says so: the translation stands, nothing is read or asked again', async () => {
      ground.fails = true
      const ask = vi.fn(deps(pane()).ask)
      const { p, el, steps } = await shown({ ask })
      expect(p.over(1)).toEqual([el])
      expect([cover(el, 100, 90), cover(el, 100, 390)]).toEqual([WHITE, WHITE])
      expect(steps.at(-1)).toBe('p1.noground')
      expect([ask.mock.calls.length, FILE.getPage.mock.calls.length, ground.begun.length]).toEqual([1, 1, 1])
    })

    it('leaves the original of a text white does not show until that page is painted: the page whole takes its place then, on its ground; the other blocks are never kept waiting, at the page come back to either', async () => {
      read.colour = '#ffffff'
      ground.wait = true
      const { p, el, steps } = await shown()
      expect([el.textContent, cover(el, 100, 90), cover(el, 100, 390)]).toEqual(['texte', WHITE, NONE])
      ground.painted[0]?.()
      await settled()
      const [whole] = p.over(1)
      expect([whole?.textContent, cover(whole, 100, 90), cover(whole, 100, 390)]).toEqual(['textesuite', COLOUR, WHITE])
      expect(steps.slice(-3)).toEqual(['p1.shown.b2', 'p1.ground', 'p1.shown.b2'])
      p.gone(1)
      p.show(1, 'left')
      await taskDone()
      expect(p.over(1)[0]?.textContent).toBe('texte')
      ground.painted[1]?.()
      await settled()
      expect([p.over(1).length, p.over(1)[0]?.textContent]).toEqual([1, 'textesuite'])
    })

    it.each(['the page', 'a canvas of it'])(
      'leaves that original for good where %s cannot be painted, the other blocks’ translations standing on white',
      async (what) => {
        read.colour = '#ffe099'
        ground.wait = true
        ground.fails = what === 'the page'
        const context = vi.mocked(HTMLCanvasElement.prototype.getContext)
        const real = context.getMockImplementation() as () => CanvasRenderingContext2D
        context.mockImplementation(function (this: HTMLCanvasElement) {
          const cx = real.call(this)
          const full = () => {
            throw new Error('no room')
          }
          return this.style.mixBlendMode && !ground.fails ? Object.assign(cx, { drawImage: full }) : cx
        } as never)
        const { p, el, steps } = await shown()
        ground.painted[0]?.()
        await settled()
        expect(p.over(1)).toEqual([el])
        expect([el.textContent, cover(el, 100, 90), cover(el, 100, 390)]).toEqual(['texte', WHITE, NONE])
        expect([steps.at(-1), ground.on.map((c) => c.width)]).toEqual(['p1.noground', [0]])
      },
    )

    it('leaves nothing drawn behind where the page is gone: what is kept of it is where its words stand, and it is drawn from that as it comes back', async () => {
      setFlagsFromString('--expose_gc')
      const gc = runInNewContext('gc') as () => void
      const p = pane()
      /** what is drawn over page 1, held by nothing here */
      const drawn = () => p.over(1).flatMap((el) => [el, ...el.querySelectorAll('canvas')].map((x) => new WeakRef(x)))
      const { steps } = await shown({}, p)
      const had = drawn()
      expect(had).toHaveLength(2)
      p.gone(1)
      // (what the stand-ins of this file hold of what they were called on)
      vi.clearAllMocks()
      Object.assign(ground, { painted: [], begun: [], on: [] })
      await settled()
      gc()
      expect(had.map((x) => x.deref())).toEqual([undefined, undefined])
      p.show(1, 'left')
      await settled()
      expect([p.over(1)[0]?.textContent, drawn().length]).toEqual(['textesuite', 2])
      expect(steps.filter((x) => x.includes('ask') || x.includes('laid'))).toHaveLength(2)
    })

    it('is waited for by every text of a page that white shows none of: nothing is in its slot, and the page is told read, before they stand on it, and it is told once', async () => {
      read.first = read.colour = '#ffffff'
      ground.wait = true
      const told = vi.fn()
      const { p, steps } = await shown({ told })
      expect([p.over(1), told.mock.calls, steps.at(-1)]).toEqual([[], [], 'p1.laid.m2.x0'])
      ground.painted[0]?.()
      await settled()
      expect([p.over(1)[0]?.textContent, told.mock.calls]).toEqual(['textesuite', [[1]]])
      // (gone far and back: its reader has had it)
      p.gone(1)
      p.show(1, 'left')
      await settled()
      ground.painted[1]?.()
      await settled()
      expect([p.over(1)[0]?.textContent, told.mock.calls.length]).toEqual(['textesuite', 1])
    })

    it('leaves such a page the original’s, and never told read, where it cannot be painted, or not before the page is gone', async () => {
      read.first = read.colour = '#ffffff'
      ground.wait = ground.fails = true
      const told = vi.fn()
      const { p, steps } = await shown({ told })
      ground.painted[0]?.()
      await settled()
      expect([p.over(1), told.mock.calls, steps.at(-1)]).toEqual([[], [], 'p1.noground'])
      // (drawn once out of its reader's sight, on the page now; what is told of is the drawing that stands, not one before it)
      ground.fails = false
      const second = { told: vi.fn(), p: pane() }
      second.p.view(2, 1)
      await shown({ told: second.told }, second.p)
      ground.painted[1]?.()
      await settled()
      expect([second.p.over(1)[0]?.textContent, second.told.mock.calls]).toEqual(['textesuite', []])
      second.p.gone(1)
      second.p.view(1)
      second.p.show(1, 'left')
      await settled()
      expect([second.p.over(1).length, second.told.mock.calls]).toEqual([0, []])
      ground.painted[2]?.()
      await settled()
      expect(second.told.mock.calls).toEqual([[1]])
      expect(p.over(1)).toEqual([])
    })

    it('is the drawing’s own: given up where its cover goes before it is painted, whatever took the cover off, and emptied; none is begun but at a drawing', async () => {
      const takes: [string, (x: { p: ReturnType<typeof pane>; end: () => void }) => void][] = [
        ['far', ({ p }) => p.gone(1)],
        ['final', ({ p }) => p.show(1, 'laid:1')],
        ['closed', ({ end }) => end()],
      ]
      for (const [why, take] of takes) {
        Object.assign(ground, { wait: true, painted: [], begun: [], ended: [], on: [] })
        const p = pane()
        const g = glance(deps(p))
        p.show(1, 'left')
        await settled()
        expect([why, ground.begun, ground.ended]).toEqual([why, [1], []])
        expect(ground.on[0]?.width).toBe(1224)
        take({ p, end: g.dispose })
        await settled()
        expect([why, p.over(1).length, ground.ended, ground.on.map((c) => c.width)]).toEqual([why, 0, [1], [0]])
        // (painted late, it is drawn nowhere and holds nothing)
        ground.painted[0]?.()
        await settled()
        expect([why, ground.begun]).toEqual([why, [1]])
        g.dispose()
      }
    })

    it('comes back with the page: gone far and back, the translation is there in the task its page is, on white, and its colours once they are painted anew; nothing read or asked again', async () => {
      const ask = vi.fn(deps(pane()).ask)
      const { p, el } = await shown({ ask })
      ground.wait = true
      p.gone(1)
      expect(p.over(1)).toHaveLength(0)
      p.show(1, 'left')
      await taskDone()
      const back = p.over(1)[0]
      expect(back).not.toBe(el)
      expect(back?.textContent).toBe('textesuite')
      expect([cover(back, 100, 90), cover(back, 100, 390)]).toEqual([WHITE, WHITE])
      ground.painted[0]?.()
      await settled()
      expect(cover(back, 100, 90)).toEqual(COLOUR)
      expect([ask.mock.calls.length, FILE.getPage.mock.calls.length, ground.begun]).toEqual([1, 1, [1, 1]])
    })

    it('is each page’s own', async () => {
      const p = pane()
      await shown({}, p)
      ground.bands = [{ of: 2, from: 60, to: 130, is: '#c80a0a' }]
      for (const n of [2, 3]) p.show(n, 'left')
      await settled()
      expect([1, 2, 3].map((n) => cover(p.over(n)[0], 100, 90))).toEqual([COLOUR, [200, 10, 10, 255], WHITE])
    })
  })

  it('is not drawn over a canvas of no pixels: drawn whole once the page’s pixels are there', async () => {
    const p = pane(2)
    glance(deps(p))
    // (page 2's canvas let go under it while it is read)
    p.show(2, 'left')
    const canvas = p.slot(2).querySelector('.axt-slot-view canvas') as HTMLCanvasElement
    canvas.width = 0
    await settled()
    expect(p.over(2)).toHaveLength(0)
    canvas.width = 612
    p.stack.refresh(2)
    await taskDone()
    expect(p.over(2)[0]?.textContent).toBe('texte')
  })

  it.each(['covers', 'formulas'])(
    'leaves arXiv’s page where the device gives no canvas for its %s, and says so: nothing of it fails in the stack’s task; drawn as the page comes back to where it has them',
    async (what) => {
      const p = pane()
      const steps: string[] = []
      const lays = Promise.resolve(laying([[310, 690, 340, 710], 310]))
      glance(deps(p, { lay: () => lays, note: (x) => steps.push(x) }))
      const context = vi.mocked(HTMLCanvasElement.prototype.getContext)
      const real = context.getMockImplementation() as () => unknown
      context.mockImplementation(function (this: HTMLCanvasElement) {
        return (this.style.mixBlendMode ? 'covers' : 'formulas') === what ? null : real.call(this)
      } as never)
      p.show(1, 'left')
      await settled()
      expect([p.over(1).length, steps.includes('p1.draw.failed')]).toEqual([0, true])
      context.mockImplementation(real as never)
      p.gone(1)
      p.show(1, 'left')
      await settled()
      expect(p.over(1)[0]?.textContent).toBe('texte')
    },
  )

  describe('its formulas', () => {
    const [RED, BLUE, GREEN] = [
      [255, 0, 0, 255],
      [0, 0, 255, 255],
      [0, 128, 0, 255],
    ]
    const [A, B] = [
      [100, 690, 130, 710],
      [200, 690, 240, 710],
    ]
    let last: HTMLCanvasElement
    /** arXiv's page drawn at `k` pixels a point, a band of colour where each formula stands */
    const drawnAt = (k: number, a = 'red', b = 'blue', canvas = document.createElement('canvas')) => {
      canvas.width = 612 * k
      canvas.height = 792 * k
      const cx = canvas.getContext('2d') as CanvasRenderingContext2D
      cx.fillStyle = 'white'
      cx.fillRect(0, 0, 612 * k, 792 * k)
      for (const [[x0, , x1], is] of [
        [A, a],
        [B, b],
      ] as [number[], string][]) {
        cx.fillStyle = is
        cx.fillRect((x0 as number) * k, 82 * k, ((x1 as number) - (x0 as number)) * k, 20 * k)
      }
      last = canvas
      return canvas
    }
    /** page 1's glance, its two formulas in the other order than arXiv's: B at 80, A at 300 */
    const moved = async (lays = laying([B, 80], [A, 300])) => {
      const p = pane()
      glance(deps(p, { lay: async () => lays }))
      p.show(1, 'left')
      drawnAt(1, 'red', 'blue', p.slot(1).querySelector('.axt-slot-view canvas') as HTMLCanvasElement)
      await settled()
      return { p, el: p.over(1)[0] as HTMLElement }
    }

    it('are arXiv’s own pixels, each where the translation says it, whatever their order there', async () => {
      const { el } = await moved()
      const is = (x: number) => sees.at(crops(el), x, 92)
      expect([is(100), is(315)]).toEqual([BLUE, RED])
      // (nothing where they stood, and nothing of the page beside them)
      expect([is(135)[3], is(220)[3], is(340)[3]]).toEqual([0, 0, 0])
    })

    it('bring no ink of the lines above and below along, and lose none of their own that is set in the text’s face', async () => {
      // (a line whose descenders come down to the formula's top, and a figure of the formula itself, in the text's own letters)
      read.formula = A
      read.beside = [712.2]
      read.figure = [100, 695, 110, 710]
      const { p, el } = await moved(laying([A, 300, [[...A]]]))
      const page = drawnAt(4)
      const cx = page.getContext('2d') as CanvasRenderingContext2D
      cx.fillStyle = 'green'
      cx.fillRect(0, 81 * 4, 612 * 4, 4)
      p.stack.viewport = () => viewportAt(4) as never
      p.area([0, 0, 600, 800], page)
      await settled()
      // (the row over the formula, where the device pixel round it is; the formula's own first and last)
      expect([327, 328, 407].map((y) => sees.at(crops(el), 1220, y))).toEqual([NONE, RED, RED])
      read.beside = []
      const { el: alone } = await moved(laying([A, 300, [[...A]]]))
      // (at one pixel a point: the pixel over its figure is its own edge)
      expect(sees.at(crops(alone), 305, 81)).toEqual(WHITE)
    })

    it('lie on the page as the final page’s do, light and dimmed: the sheet’s one rule for both', async () => {
      const cut = crops((await moved()).el)
      expect([cut.className, cut.style.mixBlendMode]).toEqual(['axt-crops', ''])
      expect(SHEET).toMatch(/\.axt-over > canvas\.axt-crops \{[^}]*mix-blend-mode: darken/)
      expect(SHEET).toMatch(/\[data-axt-dim\][^{]*\.axt-over > canvas\.axt-crops[^{]*\{ filter: invert/)
      expect(SHEET).toMatch(/\[data-axt-dim\][^{]*\.axt-over > canvas\.axt-crops[^{]*\{ mix-blend-mode: lighten/)
    })

    it('are as sharp as arXiv’s page beside them after a zoom: cut again once that is drawn, the ones before standing until then', async () => {
      const { p, el } = await moved()
      p.stack.viewport = () => viewportAt(2) as never
      const seen = [0, 0, 612, 792] as const
      p.area(seen, null)
      await settled()
      expect(crops(el).width).toBe(612)
      p.area(seen, drawnAt(2))
      await settled()
      expect(el.querySelectorAll('svg ~ canvas')).toHaveLength(1)
      expect([crops(el).width, sees.at(crops(el), 200, 184), sees.at(crops(el), 630, 184)]).toEqual([1224, BLUE, RED])
    })

    it('are drawn at the screen’s own pixels where they are in view and arXiv’s page is past what one canvas may hold; and again as the reader moves on', async () => {
      const { p, el } = await moved()
      ground.bands = [{ from: 82, to: 102, is: '#008000' }]
      p.stack.viewport = () => viewportAt(4) as never
      // (four times the size, on a canvas of two: the top left of the page in view)
      const pixels = drawnAt(2)
      p.area([0, 0, 600, 800], pixels)
      await settled()
      const fine = () => el.querySelector('.axt-crops-detail') as HTMLCanvasElement
      // (the one formula in view, 40 points wide, at four pixels a point)
      expect([fine().width, fine().height, sees.at(fine(), 80, 40)]).toEqual([160, 80, GREEN])
      // (the coarse ones not under it)
      expect(crops(el).style.clipPath).toContain('polygon')
      const first = fine()
      p.area([0, 100, 600, 900], pixels)
      await settled()
      expect(fine()).toBe(first)
      p.area([900, 0, 1500, 800], pixels)
      await settled()
      expect(el.querySelectorAll('.axt-crops-detail')).toHaveLength(1)
      // (the other, 30 wide)
      expect([fine().width, sees.at(fine(), 60, 40)]).toEqual([120, GREEN])
    })

    /** the one drawing of them at the screen's own pixels that stands */
    const fineOf = (el: HTMLElement) => {
      const all = el.querySelectorAll<HTMLCanvasElement>('.axt-crops-detail')
      expect(all.length).toBeLessThan(2)
      return all[0]
    }

    it('are drawn at the screen’s own pixels again after a zoom that leaves arXiv’s page on the canvas it had', async () => {
      const { p, el } = await moved()
      const pixels = drawnAt(2)
      for (const k of [4, 5]) {
        p.stack.viewport = () => viewportAt(k) as never
        p.area([0, 0, 150 * k, 200 * k], pixels)
        await settled()
        expect([k, fineOf(el)?.dataset.axtScale, fineOf(el)?.width]).toEqual([k, String(k), 40 * k])
      }
      expect(crops(el).width).toBe(1224)
    })

    it('are as sharp from the start in what takes the place of a part of the page: a text that waited for its ground', async () => {
      read.second = true
      read.colour = '#ffffff'
      ground.wait = true
      const { p, el } = await moved((part, rows) => {
        const page = laying([B, 80])(part, rows)
        const [m] = laying([A, 300])({ ...part, base: 400 } as never, rows).members
        return { ...page, members: [page.members[0], { ...m, ord: 1 }] } as never
      })
      const [ready] = ground.painted.splice(0)
      ground.wait = false
      p.stack.viewport = () => viewportAt(4) as never
      p.area([0, 0, 1600, 2000], drawnAt(2))
      await settled()
      expect([fineOf(el)?.width, el.querySelectorAll('svg').length]).toEqual([160, 1])
      ready?.()
      await settled()
      const [whole] = p.over(1) as [HTMLElement]
      // (from the first's left edge, at 80, to the second's right, at 330)
      expect([whole !== el, fineOf(whole)?.width]).toEqual([true, 1000])
      expect(crops(whole).style.clipPath).toContain('polygon')
    })

    it('are left as they stand once arXiv’s page is let go under them: the cover fades as it was', async () => {
      const { p, el } = await moved()
      p.stack.viewport = () => viewportAt(4) as never
      p.area([0, 0, 600, 800], drawnAt(2))
      await settled()
      const [was, fine] = [crops(el), fineOf(el)]
      // (its final page put in place: the canvas they were cut from emptied)
      p.area([0, 0, 600, 800], null)
      last.width = 0
      el.inert = true
      await settled()
      expect([crops(el), fineOf(el), was.width, fine?.width]).toEqual([was, fine, 1224, 160])
    })

    it('are drawn once for a part told past the page’s edge: what is on the page of it', async () => {
      const { p, el } = await moved()
      p.stack.viewport = () => viewportAt(4) as never
      const begun = ground.begun.length
      p.area([-1, -1, 2449, 3169], drawnAt(2))
      await settled()
      expect([ground.begun.length - begun, fineOf(el)?.width]).toEqual([1, 1000])
    })

    it('stand as they were where they cannot be cut from the page drawn anew, and are cut from it as the page is next looked at', async () => {
      const { p, el } = await moved()
      const pixels = drawnAt(2)
      const context = vi.mocked(HTMLCanvasElement.prototype.getContext)
      const real = context.getMockImplementation() as () => unknown
      context.mockImplementation((() => null) as never)
      p.area([0, 0, 600, 700], pixels)
      await settled()
      context.mockImplementation(real as never)
      expect([p.over(1).length, crops(el).width]).toEqual([1, 612])
      p.area([0, 0, 600, 700], pixels)
      await settled()
      expect([p.over(1).length, crops(el).width]).toEqual([1, 1224])
    })

    it('are drawn for the scale told while a drawing that then failed was waited for, with no scroll', async () => {
      const { p, el } = await moved()
      const [pixels, turn] = [drawnAt(2), p.stack.turn]
      let fail = () => {}
      p.stack.turn = async (...a) => {
        p.stack.turn = turn
        await a[3]()
        return new Promise((_, no) => {
          fail = () => no(new Error('the page let go'))
        })
      }
      p.stack.viewport = () => viewportAt(4) as never
      p.area([0, 0, 600, 800], pixels)
      await settled()
      p.stack.viewport = () => viewportAt(5) as never
      p.area([0, 0, 750, 1000], pixels)
      await settled()
      fail()
      await settled()
      // (its formula, 40 points wide, as sharp as the page is now)
      expect(fineOf(el)?.width).toBe(200)
    })

    it('are drawn for where the reader is, and no more: once as they move on while it is drawn, whatever they pass by', async () => {
      const { p, el } = await moved()
      ground.wait = true
      p.stack.viewport = () => viewportAt(4) as never
      const pixels = drawnAt(2)
      const begun = ground.begun.length
      for (let x = 0; x <= 25; x++) {
        p.area([x, 0, 600 + x, 800], pixels)
        await settled()
      }
      expect([ground.begun.length - begun, fineOf(el)]).toEqual([1, undefined])
      ground.painted[0]?.()
      await settled()
      // (the first, of a part they have left: let go, and emptied; the one drawing after it is of the last)
      expect([ground.begun.length - begun, ground.on.at(-2)?.width, fineOf(el)]).toEqual([2, 0, undefined])
      ground.painted[1]?.()
      await settled()
      expect([ground.begun.length - begun, fineOf(el)?.width]).toEqual([2, 160])
    })

    it('are asked for at the screen’s own pixels again where they could not be drawn so', async () => {
      const { p, el } = await moved()
      p.stack.viewport = () => viewportAt(4) as never
      const [pixels, turn] = [drawnAt(2), p.stack.turn]
      p.stack.turn = async () => null
      p.area([0, 0, 600, 800], pixels)
      await settled()
      expect([crops(el).width, crops(el).style.clipPath, el.querySelector('.axt-crops-detail')]).toEqual([
        1224,
        '',
        null,
      ])
      p.stack.turn = turn
      p.area([0, 0, 600, 800], pixels)
      await settled()
      expect(el.querySelectorAll('.axt-crops-detail')).toHaveLength(1)
    })

    it('are cut no more once the page is gone', async () => {
      const { p } = await moved()
      expect(p.heard.some(([t]) => t === 'area')).toBe(true)
      p.gone(1)
      expect(p.heard.some(([t]) => t === 'area')).toBe(false)
    })
  })

  it('reads nothing of a page before its pixels are in its slot, and names no cover before the page is laid', async () => {
    const p = pane()
    const ask = vi.fn(deps(p).ask)
    p.pixels(false)
    p.show(1, 'left')
    glance(deps(p, { ask }))
    await settled()
    expect(ask).not.toHaveBeenCalled()
    const named = () => (p.stack.contentOf(1) as { cover?: object | null }).cover
    expect(named()).toBeNull()
    p.pixels(true)
    p.show(1, 'left')
    expect(named()).toBeNull()
    await settled()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(p.over(1)).toHaveLength(1)
  })

  it('names the same page at each asking after: drawn again as it was first drawn, nothing told again', async () => {
    const p = pane()
    const told: number[] = []
    /** the pages asked of the host, the lays run */
    const asks: number[] = []
    let lays = 0
    glance(
      deps(p, {
        told: (n) => told.push(n),
        ask: async (units, n) => {
          asks.push(n)
          return units.map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }) as never)
        },
        lay: async () =>
          ((part, rows) => {
            lays++
            return lay(part, rows)
          }) as Lay,
      }),
    )
    p.show(1, 'left')
    await settled()
    const first = p.over(1)[0]
    const once = [[...asks], lays, FILE.getPage.mock.calls.length]
    expect(once[0]).toEqual([1])
    // (its slot's drawing gone with the page far, back with it: the page it laid, over the pixels of then, in the task the stack
    // asks. Nothing read of the file, asked of the host or laid again, at that asking or after it)
    p.gone(1)
    expect(p.over(1)).toHaveLength(0)
    p.show(1, 'left')
    await taskDone()
    expect(p.over(1)).toHaveLength(1)
    expect(p.over(1)[0]).not.toBe(first)
    expect(p.over(1)[0]?.textContent).toBe('texte')
    await settled()
    expect(told).toEqual([1])
    expect([[...asks], lays, FILE.getPage.mock.calls.length]).toEqual(once)
    // (its final page in place: its picture is no more, and the original again there, asked for, has another laid of the answers held)
    p.show(1, 'laid:7')
    expect(p.over(1)).toHaveLength(0)
    p.show(1, 'original')
    await settled()
    expect(p.over(1)[0]?.textContent).toBe('texte')
    expect([[...asks], FILE.getPage.mock.calls.length]).toEqual([once[0], once[2]])
  })

  /** the first block's translation laid a hundred points under its own line, where a line of the page may stand (`beside`); a
   *  second block's (where the page has one) on its own line */
  const low: Lay = (part, rows) => {
    const page = lay(part, rows)
    const [m] = page.members
    return {
      ...page,
      members: [
        { ...m, lines: m?.lines.map((l) => [600, l[1], l[2], l[3]]) },
        ...(read.second
          ? [{ ord: 1, state: 'laid', lines: [[400, 72, 300, [{ s: 'suite', face: '400 100px f', size: 10, x: 72 }]]] }]
          : []),
      ],
    } as Page
  }

  it('leaves out a block its check takes out (its translation would stand on a line that stays the original’s), at its first drawing and at each one after: the blocks that stand are drawn, and its own original is not covered', async () => {
    Object.assign(read, { second: true, beside: [600] })
    const p = pane()
    const told: number[] = []
    glance(deps(p, { lay: async () => low, told: (n) => told.push(n) }))
    p.show(1, 'left')
    await settled()
    for (const again of [false, true]) {
      if (again) {
        p.gone(1)
        p.show(1, 'left')
        await taskDone()
      }
      const el = p.over(1)[0]
      expect(el?.textContent).toBe('suite')
      expect([cover(el, 100, 90), cover(el, 100, 390)]).toEqual([NONE, WHITE])
      expect(told).toEqual([1])
    }
  })

  it('draws the longer alone of two blocks whose translations share a character’s place on one line, however long the lines; both where the two hardly touch', async () => {
    const drawn = async (from: number) => {
      read.second = true
      const p = pane()
      const two: Lay = (part, rows) => {
        const page = answered(part, rows)
        const [a, b] = page.members as unknown as { lines: [number, number, number, { s: string }[]][] }[]
        a?.lines.splice(0, 1, [700, 72, 300, [{ s: 'the longer of the two' }]])
        b?.lines.splice(0, 1, [700, from, 540, [{ s: 'the shorter' }]])
        return page
      }
      glance(deps(p, { lay: async () => two }))
      p.show(1, 'left')
      await settled()
      return p.over(1)[0]?.textContent
    }
    expect(await drawn(290)).toBe('the longer of the two')
    expect(await drawn(298)).toBe('the longer of the twothe shorter')
  })

  it('leaves the original where the ink of a line that stays the original’s stands in a line’s own box: no white could cover the one and leave the other whole', async () => {
    const drawn = async (...beside: number[]) => {
      read.beside = beside
      const p = pane()
      glance(deps(p))
      p.show(1, 'left')
      await settled()
      return p.over(1).length
    }
    expect(await drawn(710, 690)).toBe(1)
    expect(await drawn(708)).toBe(0)
    expect(await drawn(692)).toBe(0)
  })

  it('leaves the original where a translation has two formulas of lines of their own the other way about: they stay where they are, and each would be said to be the other', async () => {
    read.displays = ['1', '2']
    const el = (id: string) => ({ t: 'el', id })
    const drawn = async (...content: object[]) => {
      const p = pane(1)
      const ask = async (units: readonly { id: string }[]) =>
        units.map((u) => ({ id: u.id, ok: true, content, by: 'mt' }) as never)
      glance(deps(p, { ask, lay: async () => answered }))
      p.show(1, 'left')
      await settled()
      return p.over(1).length
    }
    expect(await drawn({ t: 'text', s: 'de ' }, el('1'), { t: 'text', s: ' à ' }, el('2'))).toBe(1)
    expect(await drawn({ t: 'text', s: 'de ' }, { t: 'span', id: '3', content: [el('2')] }, el('1'))).toBe(0)
  })

  it('is no cover at all where its check takes every block out: nothing put over the page, no canvas made, nothing told of a translation to read; and none at any asking after', async () => {
    read.beside = [600]
    const p = pane()
    const told: number[] = []
    const made = vi.spyOn(document, 'createElement')
    glance(deps(p, { lay: async () => low, told: (n) => told.push(n) }))
    p.show(1, 'left')
    await settled()
    p.stack.refresh(1)
    p.show(1, 'original')
    await settled()
    expect(p.over(1)).toHaveLength(0)
    expect(p.slot(1).querySelector('.axt-over, .axt-crops')).toBeNull()
    // (nothing of a glance made at any asking: no overlay, no canvas of its covers or its crops)
    expect(made.mock.results.filter((r) => /axt-(over|crops)/.test((r.value as Element).className))).toEqual([])
    expect(told).toEqual([])
    made.mockRestore()
  })

  it('is of one opening of the original: a page is read anew from each document opened, and none read from one is put over another, whatever PDF.js says of the two files; blocks read again are not asked again, and each opening’s first drawing of a page is told as a first one (the session takes the word back with the original: nothing of that is the glance’s to say)', async () => {
    const p = pane()
    let file = FILE
    const ask = vi.fn(deps(p).ask)
    const told: number[] = []
    glance(deps(p, { ask, doc: () => file as never, told: (n) => told.push(n) }))
    p.show(1, 'left')
    await settled()
    expect([ask.mock.calls.length, told]).toEqual([1, [1]])
    // (the same file opened again, another document of it, PDF.js's fingerprint the same: the slots made anew, and nothing
    // of the opening before put over its page, which is read from this document first)
    file = fileOf('a')
    p.show(1, 'skeleton')
    p.show(1, 'left')
    expect(p.over(1)).toHaveLength(0)
    await settled()
    expect(file.getPage).toHaveBeenCalledTimes(1)
    expect(p.over(1)[0]?.textContent).toBe('texte')
    // (the same blocks: the host's answers kept, nothing asked again; told as the first page of an opening is)
    expect([ask.mock.calls.length, told]).toEqual([1, [1, 1]])
    // (another file under the same fingerprint, its first ID kept, its page another: its own blocks, asked)
    file = fileOf('a')
    read.unit = 'v'
    p.show(1, 'left')
    expect(p.over(1)).toHaveLength(0)
    await settled()
    expect(ask.mock.calls.map(([units]) => units.map((u) => u.id))).toEqual([['u1'], ['v1']])
    expect(p.over(1)).toHaveLength(1)
    expect(told).toEqual([1, 1, 1])
  })

  it('names no page of an original let go, whichever page is asked for first: the second page alone drawn, its cover goes at the next asking with no original open and nothing is read; the original opened again, that page is read anew and its blocks, the same, are not asked again', async () => {
    const p = pane()
    let file: typeof FILE | null = FILE
    const ask = vi.fn(deps(p).ask)
    const told: number[] = []
    p.view(2)
    glance(deps(p, { ask, doc: () => file as never, told: (n) => told.push(n) }))
    p.show(2, 'left')
    await settled()
    expect([p.over(2).length, told]).toEqual([1, [2]])
    file = null
    p.stack.refresh(2)
    expect(p.over(2)).toHaveLength(0)
    p.show(2, 'left')
    await settled()
    expect([p.over(2).length, FILE.getPage.mock.calls.length, told]).toEqual([0, 1, [2]])
    file = fileOf('a')
    p.show(2, 'left')
    expect(p.over(2)).toHaveLength(0)
    await settled()
    expect([p.over(2).length, file.getPage.mock.calls, ask.mock.calls.length, told]).toEqual([1, [[2]], 1, [2, 2]])
  })

  it.each([
    ['let go, none open', () => null],
    ['opened again already, the same file by PDF.js’s fingerprint', () => fileOf('a')],
  ])(
    'tells nothing of a page first drawn over an original that is gone by the turn it would be told in (its file proved another within that task; %s): the word of a translation to read is of the opening its page stands over, never of one let go',
    async (_, next) => {
      const p = pane()
      let file: typeof FILE | null = FILE
      const told: unknown[] = []
      glance(deps(p, { doc: () => file as never, told: () => told.push(file) }))
      // (the page laid while its slot's canvas is let go: nothing drawn yet)
      p.show(1, 'left')
      const canvas = p.slot(1).querySelector('.axt-slot-view canvas') as HTMLCanvasElement
      canvas.width = 0
      await settled()
      expect([p.over(1).length, told]).toEqual([0, []])
      canvas.width = 612
      // (drawn, and the original gone before the turn after)
      p.show(1, 'left')
      const off = p.stack.on('shown', () => {
        off()
        file = next()
      })
      await settled()
      // (another opening's page is told as its own)
      expect(told).toEqual(file ? [file] : [])
      expect(told).not.toContain(FILE)
    },
  )

  it('is gone from a document opened in place of the one it was read from once the layer is in (its head proved the original another file: our copy opened, PDF.js’s fingerprint the same): no page of the opening before over it, none read or begun, nothing told', async () => {
    const p = pane()
    let file = FILE
    const told: number[] = []
    const g = glance(deps(p, { doc: () => file as never, told: (n) => told.push(n) }))
    p.show(1, 'left')
    p.show(2, 'left')
    await settled()
    expect([p.over(1).length, p.over(2).length, told]).toEqual([1, 1, [1]])
    g.run(false)
    file = fileOf('a')
    p.show(1, 'left')
    p.show(2, 'left')
    expect([p.over(1).length, p.over(2).length]).toEqual([0, 0])
    await settled()
    expect([p.over(1).length, p.over(2).length]).toEqual([0, 0])
    expect(file.getPage).not.toHaveBeenCalled()
    expect(told).toEqual([1])
  })

  it('cuts a formula from where the page’s own drawing has it to where its item is laid, in the canvas’s pixels and at the item’s scale, onto a canvas of the slot’s own size; an item cut from another page is left out', async () => {
    const p = pane()
    // (the line at 700: a word, a formula of this page set at half its size, one cut from page 2)
    const formulas: Lay = (part, rows) => {
      const page = lay(part, rows)
      const [m] = page.members
      const items = [
        { s: 'texte', face: '400 100px f', size: 10, x: 72 },
        { src: [1, 100, 640, 200, 660, 645], x: 150, k: 0.5 },
        { src: [2, 100, 640, 200, 660, 645], x: 250, k: 1 },
      ]
      return { ...page, members: [{ ...m, lines: [[700, 72, 300, items]] }] } as unknown as Page
    }
    glance(deps(p, { lay: async () => formulas }))
    p.show(1, 'left')
    // (the slot's canvas at two pixels a point, taller than wide)
    const page = Object.assign(p.slot(1).querySelector('canvas') as HTMLCanvasElement, { width: 1224, height: 1584 })
    const ink = page.getContext('2d') as CanvasRenderingContext2D
    // (the box 100..200 by 640..660 of the page, y up: 200 by 40 pixels at (200, 264))
    ink.fillStyle = '#c80a0a'
    ink.fillRect(200, 264, 200, 40)
    await settled()
    const cut = crops(p.over(1)[0])
    expect([cut.width, cut.height]).toEqual([1224, 1584])
    // (to x 72 → 150 and the line's baseline less the formula's own rise at half size: 100 by 20 pixels at (300, 169); none at
    // 250, where the other page's would be)
    const INK = [200, 10, 10, 255]
    for (const [x, y] of [
      [301, 170],
      [398, 170],
      [301, 187],
      [398, 187],
    ] as const)
      expect(sees.at(cut, x, y)).toEqual(INK)
    for (const [x, y] of [
      [298, 178],
      [401, 178],
      [350, 167],
      [350, 190],
      [510, 178],
    ] as const)
      expect(sees.at(cut, x, y)).toEqual(NONE)
  })

  it('lays one formula’s picture on another’s and neither’s white wipes the other’s ink, where two lines set close have one each', async () => {
    const p = pane()
    const two: Lay = (part, rows) => {
      const page = lay(part, rows)
      const item = { src: [1, 100, 640, 200, 660, 645], x: 150, k: 1 }
      const lines = [700, 690].map((y) => [y, 72, 300, [item]])
      return { ...page, members: [{ ...page.members[0], lines }] } as unknown as Page
    }
    glance(deps(p, { lay: async () => two }))
    p.show(1, 'left')
    // (the picture 132..152 from the page's top: ink in its first five rows and in its last five)
    const ink = p.slot(1).querySelector('canvas')?.getContext('2d') as CanvasRenderingContext2D
    ink.fillStyle = '#fff'
    ink.fillRect(100, 132, 100, 20)
    ink.fillStyle = '#000'
    ink.fillRect(100, 132, 100, 5)
    ink.fillRect(100, 147, 100, 5)
    await settled()
    const cut = crops(p.over(1)[0])
    // (the two laid ten apart, from 77 and from 87: the first one's last rows lie on the second's white, the second's first
    // rows on the first one's)
    expect([79, 84, 89, 94, 99, 104].map((y) => sees.at(cut, 200, y)[0])).toEqual([0, 255, 0, 0, 255, 0])
  })

  it('takes nothing from a page of the opening before whose read ends late, after the document open now has its own page drawn: no ask for the other file’s blocks, the page drawn left as it is', async () => {
    const p = pane()
    /** the first file's page 1, read when the test says */
    let late: () => void = () => {}
    const first = {
      fingerprints: ['a', null],
      getOptionalContentConfig: ALL,
      getPage: (n: number) => new Promise((f) => (late = () => f(drawnPage(n)))),
    }
    let file: object = first
    const ask = vi.fn(deps(p).ask)
    const told: number[] = []
    glance(deps(p, { ask, doc: () => file as never, told: (n) => told.push(n) }))
    p.show(1, 'left')
    await settled()
    expect(ask).not.toHaveBeenCalled()
    file = fileOf('a')
    read.unit = 'v'
    p.show(1, 'left')
    await settled()
    const el = p.over(1)[0]
    expect([ask.mock.calls.map(([units]) => units.map((u) => u.id)), told]).toEqual([[['v1']], [1]])
    read.unit = 'u'
    late()
    await settled()
    expect(ask).toHaveBeenCalledTimes(1)
    expect([p.over(1).length, p.over(1)[0], told]).toEqual([1, el, [1]])
  })

  it('takes nothing either from a page of the opening before whose blocks are answered already (the same file opened again, its first read ending late): the page of the document open now is its own, its glance there at the next asking, nothing asked again', async () => {
    const p = pane()
    let late: () => void = () => {}
    const first = {
      fingerprints: ['a', null],
      getOptionalContentConfig: ALL,
      getPage: (n: number) => new Promise((f) => (late = () => f(drawnPage(n)))),
    }
    let file: object = first
    const ask = vi.fn(deps(p).ask)
    glance(deps(p, { ask, doc: () => file as never }))
    p.show(1, 'left')
    await settled()
    file = fileOf('a')
    p.show(1, 'left')
    await settled()
    const el = p.over(1)[0]
    expect(el?.textContent).toBe('texte')
    late()
    await settled()
    p.stack.refresh(1)
    await settled()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(p.over(1)).toEqual([el])
  })

  it('is not drawn over a final page put in place while its pane was out of sight, its answer come before that page or after it, nor begun for one at the return', async () => {
    const p = pane()
    let answer = () => {}
    const asked: number[] = []
    const g = glance(
      deps(p, {
        ask: (units, n) => {
          asked.push(n)
          const rows = units.map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }) as never)
          return n === 1 ? Promise.resolve(rows) : new Promise((f) => (answer = () => f(rows)))
        },
      }),
    )
    for (const n of [1, 2, 3]) p.show(n, 'left')
    await settled()
    expect([p.over(1).length, p.over(2).length, asked]).toEqual([1, 0, [1, 2]])
    g.run(false)
    for (const n of [1, 2, 3]) p.show(n, `laid:${n}`)
    answer()
    await settled()
    // (the layer withdrawn, say: the glance goes on)
    g.run(true)
    await settled()
    expect([1, 2, 3].map((n) => p.over(n).length)).toEqual([0, 0, 0])
    expect(asked).toEqual([1, 2])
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

  it('goes at once, every page’s, where the reader asks another language or closes (dispose): none named from then on, nothing told', async () => {
    const p = pane()
    const told: number[] = []
    const g = glance(deps(p, { told: (n) => told.push(n) }))
    p.show(1, 'left')
    await settled()
    // (page 2 read, its answer on its way)
    p.show(2, 'left')
    expect([p.over(1).length, p.over(2).length]).toEqual([1, 0])
    g.dispose()
    expect([p.over(1).length, p.over(2).length]).toEqual([0, 0])
    await settled()
    p.show(1, 'left')
    p.show(2, 'left')
    await settled()
    expect([p.over(1).length, p.over(2).length]).toEqual([0, 0])
    expect(told).toEqual([1])
  })

  it('takes every page’s cover off at its going, not the first page’s alone: the second page’s, the only one drawn, goes with it', async () => {
    const p = pane()
    const g = glance(deps(p))
    p.show(2, 'left')
    await settled()
    expect([p.over(1).length, p.over(2).length]).toEqual([0, 1])
    g.dispose()
    expect([p.over(1).length, p.over(2).length]).toEqual([0, 0])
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
    glance(deps(p, { lay: async () => waiting, served: { faces } as never }))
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
    p.show(1, 'original')
    p.show(2, 'original')
    await settled()
    expect([p.over(1).length, p.over(2).length]).toEqual([1, 0])
    expect(asks).toHaveLength(asked)
  })

  /** a reader's root, its served faces, the probe's own held until `face`, in a document that lays the probe out alike under
   *  both renderings, its advances fractional: Chromium's on macOS */
  const probing = () => {
    const root = document.createElement('div')
    const made = document.createElementNS.bind(document)
    const laidOut = vi.spyOn(document, 'createElementNS').mockImplementation(((ns: string, name: string) =>
      Object.assign(made(ns, name), {
        getNumberOfChars(this: Element) {
          return (this.textContent ?? '').length
        },
        getStartPositionOfChar: (i: number) => ({ x: i * 4.3, y: 0 }),
      })) as never)
    let face = () => {}
    const held = new Promise<void>((f) => {
      face = f
    })
    const served = createServed({
      root,
      fetch: async (u: string) => {
        if (u === '/static-fonts/index.json')
          return Response.json({ schema: 1, fonts: '6', faces: { 'cmun-serif-regular': { group: 'cmun-serif' } } })
        if (u.startsWith('/static-fonts/cmun-serif.json'))
          return Response.json({
            schema: 1,
            group: 'cmun-serif',
            slices: [[0x20, 0x7e]],
            faces: { 'cmun-serif-regular': [{ path: 'static-fonts/0000000000000001.woff2' }] },
          })
        await held
        return new Response(new Uint8Array([1]))
      },
      platform: {
        measure: (_f, t) => ({ width: t.length * 50, ascent: 70, descent: 20, right: t.length * 50 }),
        face: async () => ({ add() {}, remove() {} }),
      },
    })
    return { root, served, laidOut, face: () => face() }
  }

  it('asks for the reader’s way of rendering its text while the answer comes, the one probe the layer’s code has too, and never waits for it: drawn while the probe’s face is still on its way', async () => {
    const { root, served, laidOut, face } = probing()
    try {
      const p = pane()
      const g = glance(deps(p, { root, served }))
      p.show(1, 'left')
      await vi.waitFor(() => expect(p.over(1)).toHaveLength(1))
      expect(root.getAttribute(ATTRIBUTE)).toBeNull()
      const probed = vi.spyOn(served.faces, 'probeFace')
      face()
      await decidedFor(root, served.faces)
      expect([root.getAttribute(ATTRIBUTE), probed.mock.calls]).toEqual(['auto', []])
      g.dispose()
    } finally {
      laidOut.mockRestore()
    }
  })

  it('writes nothing of the way its text is drawn on a reader closed while the probe’s face is on its way, hangs nothing there, and leaves a next reader’s word on the same root', async () => {
    const { root, served, laidOut, face } = probing()
    try {
      const p = pane()
      const g = glance(deps(p, { root, served }))
      p.show(1, 'left')
      await vi.waitFor(() => expect(p.over(1)).toHaveLength(1))
      // (as the reader closes: the glance, its hold of the faces, then what the reader put on the root; and another opened there)
      g.dispose()
      served.faces.dispose()
      root.replaceChildren()
      root.setAttribute(ATTRIBUTE, 'auto')
      const hung = vi.spyOn(root, 'append')
      face()
      await decidedFor(root, served.faces)
      expect([root.getAttribute(ATTRIBUTE), root.innerHTML, hung.mock.calls]).toEqual(['auto', '', []])
    } finally {
      laidOut.mockRestore()
    }
  })

  it('asks the stack for a page as it is laid, and for every page at its going', async () => {
    const p = pane(4)
    p.view(1)
    const g = glance(deps(p))
    p.show(2, 'left')
    p.show(1, 'left')
    expect(p.judged).toEqual([])
    await settled()
    expect([p.judged, p.over(1).length, p.over(2).length]).toEqual([[1], 1, 0])
    g.run(true)
    expect(p.judged).toEqual([1])
    g.dispose()
    expect([p.judged, p.over(1).length]).toEqual([[1, 0], 0])
  })

  it('has no word for the stack of a page with nothing to draw: one whose ask is refused for good, one no block of is laid', async () => {
    const p = pane()
    p.view(1)
    const none: Lay = (part) => ({ page: part.page, wait: { rows: [], faces: [] }, members: [], links: [] }) as never
    const refuse = async () => {
      throw Object.assign(new Error('glance: 413'), { afterMs: null })
    }
    for (const o of [{ ask: refuse }, { lay: async () => none }]) {
      const g = glance(deps(p, o))
      p.judged.length = 0
      p.show(1, 'left')
      await settled()
      expect([p.judged, p.over(1).length]).toEqual([[], 0])
      g.dispose()
    }
  })

  it('is drawn for whichever page of the paper the reader has in view, the fifty-seventh as the first; for no page out of view, and for none once it is stopped', async () => {
    const p = pane(60)
    p.view(57)
    const g = glance(deps(p))
    p.show(57, 'left')
    p.show(58, 'left')
    await settled()
    expect([p.over(57).length, p.over(58).length]).toEqual([1, 0])
    expect(FILE.getPage.mock.calls).toEqual([[57]])
    g.run(false)
    p.view(1)
    p.show(1, 'left')
    await settled()
    expect(p.over(1)).toHaveLength(0)
    // (and nothing read of the page out of view, nor of the page drawn once it is stopped: no work of the
    // glance's ahead of the reader, nor ahead of the final page's)
    expect(FILE.getPage.mock.calls).toEqual([[57]])
  })
})

describe('a glance’s words, to select, copy and find', () => {
  /** PDF.js's builder: each layer it has made, and those it was told to let go */
  const layers = { made: [] as HTMLElement[], gone: [] as HTMLElement[] }
  class TextLayerBuilder {
    div = Object.assign(document.createElement('div'), { className: 'textLayer' })
    async render() {
      layers.made.push(this.div)
    }
    cancel() {
      layers.gone.push(this.div)
    }
  }
  const kit = { viewer: { TextLayerBuilder } } as never
  const faces = { ready: async () => {}, classOf: () => 'f', familyOf: () => 'serif', fontOf: () => '100px serif' }
  const o = {
    kit,
    served: { faces } as never,
    lay: async (): Promise<Lay> => (part, rows) => {
      const page = lay(part, rows)
      return { ...page, members: page.members.map((m) => ({ ...m, off: 1 })) }
    },
  }
  const words = (el?: HTMLElement) => [...(el?.querySelectorAll(':scope > .textLayer') ?? [])]
  const seen = (p: ReturnType<typeof pane>, n: number) => p.tell('area', { n, seen: [0, 0, 612, 792] })
  /** (their code asked for and there, as at a reader's second page) */
  const come = async () => {
    await import('../src/glance/words.ts')
    for (let i = 0; i < 5; i++) await settled()
  }
  beforeEach(() => Object.assign(layers, { made: [], gone: [] }))

  it('come once it is before its reader, never on its way there: none as it is drawn, nor for a page out of view, and one layer however often it is looked at', async () => {
    const p = pane()
    p.show(1, 'left')
    p.show(2, 'left')
    glance(deps(p, o))
    await come()
    expect([p.over(1), p.over(2), layers.made].map((x) => x.length)).toEqual([1, 1, 0])
    seen(p, 1)
    // (in a turn of its own: nothing of them in the stack's frame)
    expect(layers.made).toEqual([])
    seen(p, 1)
    await come()
    seen(p, 1)
    await come()
    expect(words(p.over(1)[0])).toEqual(layers.made)
    expect([layers.made, words(p.over(2)[0]), layers.gone].map((x) => x.length)).toEqual([1, 0, 0])
  })

  it('go with it, out of PDF.js’s registry too: as its final page comes, and as its page goes far', async () => {
    const p = pane()
    p.show(1, 'left')
    p.show(2, 'left')
    glance(deps(p, o))
    await come()
    seen(p, 1)
    seen(p, 2)
    await come()
    expect(layers.made).toHaveLength(2)
    p.show(1, 'laid:1')
    expect(layers.gone).toEqual([layers.made[0]])
    p.gone(2)
    expect(layers.gone).toEqual(layers.made)
  })

  it('are not made for one that went before their turn, and no listener is left of it', async () => {
    const p = pane()
    p.show(1, 'left')
    glance(deps(p, o))
    await come()
    const heard = p.heard.length
    seen(p, 1)
    p.gone(1)
    await come()
    expect([layers.made, p.heard.length < heard]).toEqual([[], true])
    p.show(1, 'left')
    await come()
    p.gone(1)
    seen(p, 1)
    await come()
    expect(layers.made).toEqual([])
  })

  it('are all a reader selects there, and the page’s links stand over them as over the final page’s: the original’s own text under it is out of the page', () => {
    expect(SHEET).toMatch(/\.axt-over\[data-axt-glance\] \{ pointer-events: none/)
    expect(SHEET).toMatch(/\.axt-over\[data-axt-glance\] > \.textLayer \{ pointer-events: auto/)
    // (from when they are there, and no sooner: one-picture.test.ts asks this rule of a page)
    expect(SHEET).toMatch(
      /\[data-axt-glance="words"\]:not\(\[inert\]\) ~ \.axt-slot-view > \.page > \.textLayer \{ display: none/,
    )
    expect(SHEET).toMatch(/\[data-axt-glance\] ~ \.axt-slot-view \.annotationLayer \{ z-index: 2/)
  })
})

describe('a glance’s asks of the host', () => {
  it('has one on its way at a time, of the pages in view: the page the reader is at first, then the others in their order; a page read and out of view at its turn is let go unasked, and begun again once the reader has it in view again; an ask on its way is kept, its page laid, though the reader has left the page', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(4)
      const h = host()
      for (const n of [1, 2, 3, 4]) p.show(n, 'left')
      p.view(2, 1, 3)
      glance(deps(p, { ask: h.ask, stayMs: 300 }))
      await vi.advanceTimersByTimeAsync(300)
      expect(h.pages()).toEqual([2])
      // (the reader goes on while page 2's answer comes: page 1, read and out of view at its turn, is let go unasked; of
      // pages 3 and 4, in view then, the one the reader is at is asked first)
      p.view(4, 3)
      await vi.advanceTimersByTimeAsync(300)
      h.all[0]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([2, 4])
      h.all[1]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([2, 4, 3])
      h.all[2]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      // (page 2's answer came after the reader had left it: kept, its page laid, its glance there when they come back)
      expect([1, 2, 3, 4].map((n) => p.over(n).length)).toEqual([0, 1, 1, 1])
      expect(FILE.getPage.mock.calls.filter(([n]) => n === 1)).toHaveLength(1)
      p.view(1)
      await vi.advanceTimersByTimeAsync(299)
      expect(h.pages()).toEqual([2, 4, 3])
      await vi.advanceTimersByTimeAsync(1)
      await vi.advanceTimersByTimeAsync(0)
      // (read once: a page of an opening is what it was read as)
      expect(h.pages()).toEqual([2, 4, 3, 1])
      expect(FILE.getPage.mock.calls.filter(([n]) => n === 1)).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks nothing while its pane is out of sight (the reader looks at the original; the stack says its pages in view still, since a browser tells nothing of a pane with no box), whatever waits as it goes, a turn, a stay or a refusal’s time; the answer that was on its way is kept, and every page is begun again at the return, nothing answered asked twice', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(4)
      const h = host()
      for (const n of [1, 2, 3, 4]) p.show(n, 'left')
      p.view(1, 2)
      const g = glance(deps(p, { ask: h.ask, stayMs: 300 }))
      await vi.advanceTimersByTimeAsync(0)
      h.all[0]?.refuse(busy(1500))
      await vi.advanceTimersByTimeAsync(300)
      expect(h.pages()).toEqual([1, 2])
      // (page 3 in view 100 ms: page 1 waits for its time, page 2's answer is on its way, page 3 stays)
      p.view(1, 2, 3)
      await vi.advanceTimersByTimeAsync(100)
      g.run(false)
      h.all[1]?.answer()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(h.pages()).toEqual([1, 2])
      expect([1, 2, 3].map((n) => p.over(n).length)).toEqual([0, 0, 0])
      // (back: the page the reader is at at once, any other once it has stayed)
      g.run(true)
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([1, 2, 1])
      h.all[2]?.answer()
      await vi.advanceTimersByTimeAsync(299)
      expect(h.pages()).toEqual([1, 2, 1])
      await vi.advanceTimersByTimeAsync(1)
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([1, 2, 1, 3])
      h.all[3]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect([1, 2, 3].map((n) => p.over(n).length)).toEqual([1, 1, 1])
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks of a page by the reader’s word of it alone: once the layer is in, one it has no part for is asked and drawn as any was; one it has a part for is not begun, nor asked what it waited to ask; what is drawn stands', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(4)
      const h = host()
      for (const n of [1, 2, 3, 4]) p.show(n, 'left')
      p.view(1, 2)
      let parts: (object | null)[] | null = null
      const g = glance(deps(p, { ask: h.ask, stayMs: 300, may: (n) => !parts || parts[n - 1] === null }))
      await vi.advanceTimersByTimeAsync(0)
      h.all[0]?.answer()
      await vi.advanceTimersByTimeAsync(300)
      expect([h.pages(), p.over(1).length]).toEqual([[1, 2], 1])
      // (page 3 waits its turn as the layer comes, page 2's answer is on its way)
      p.view(1, 2, 3)
      await vi.advanceTimersByTimeAsync(300)
      parts = [{}, {}, {}, null]
      g.run(true)
      h.all[1]?.answer()
      p.view(2, 3, 4)
      await vi.advanceTimersByTimeAsync(1000)
      expect(h.pages()).toEqual([1, 2, 4])
      h.all[2]?.answer()
      await vi.advanceTimersByTimeAsync(5000)
      expect([h.pages(), [1, 2, 3, 4].map((n) => p.over(n).length)]).toEqual([
        [1, 2, 4],
        [1, 0, 0, 1],
      ])
      // (another catalog, prepared anew, that lacks page 3 and has page 4)
      parts = [{}, {}, null, {}]
      g.run(true)
      await vi.advanceTimersByTimeAsync(5000)
      expect(h.pages()).toEqual([1, 2, 4, 3])
      expect(p.over(4)).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('names a page’s prose first and what may be a table’s, a figure’s or another part’s after it, each in the page’s order: a host that takes so much of a page and no more leaves labels out, no paragraph', async () => {
    Object.assign(read, { second: true, of: ['cell'] })
    try {
      const p = pane(1)
      const h = host()
      glance(deps(p, { ask: h.ask, lay: async () => answered }))
      p.show(1, 'left')
      await vi.waitFor(() => expect(h.all).toHaveLength(1))
      expect(h.all[0]?.ids).toEqual(['u2', 'u1'])
    } finally {
      Object.assign(read, { second: false, of: [] })
    }
  })

  /** a visit whose page 1 has a paragraph (P1, as page 2 has P2) and, where the reader asks for the references, one of them (R): what it has asked,
   *  what is seen of the page, and whether it may be asked */
  const settings = async (
    f: (v: {
      p: ReturnType<typeof pane>
      h: ReturnType<typeof host>
      g: ReturnType<typeof glance>
      may(on: boolean): void
      set(references: boolean): void
      asked(): string[][]
      text(n?: number): string | undefined
    }) => Promise<void>,
    pages = 1,
  ) => {
    vi.useFakeTimers()
    Object.assign(read, { second: true, secondUnit: 'R', unit: 'P', kinds: ['reference'] })
    try {
      const p = pane(pages)
      const h = host()
      let [may, references] = [true, false]
      const classes = () => (references ? { references } : null)
      const g = glance(deps(p, { ask: h.ask, classes, may: () => may, lay: async () => answered }))
      await f({
        p,
        h,
        g,
        may(on) {
          may = on
          g.run(true)
        },
        set(on) {
          references = on
          g.asked()
        },
        asked: () => h.all.map((a) => a.ids),
        text: (n = 1) => p.over(n).at(-1)?.textContent?.trim(),
      })
    } finally {
      Object.assign(read, { second: false, secondUnit: 'u2', unit: 'u', kinds: [] })
      vi.useRealTimers()
    }
  }
  const turn = () => vi.advanceTimersByTimeAsync(0)

  it('lays a page not to be asked by the settings as they change, of what the host has answered; what it has not is asked once the page may be, what is drawn standing meanwhile, and nothing twice', () =>
    settings(async ({ p, h, may, set, asked, text }) => {
      p.show(1, 'left')
      await turn()
      h.all[0]?.answer()
      await turn()
      expect([asked(), text()]).toEqual([[['P1']], 'P1'])
      may(false)
      set(true)
      await turn()
      expect([asked(), text()]).toEqual([[['P1']], 'P1'])
      // (far and back, and told again: not to be asked yet)
      p.gone(1)
      p.show(1, 'left')
      may(false)
      await turn()
      expect([asked(), text()]).toEqual([[['P1']], 'P1'])
      may(true)
      await turn()
      expect([asked(), text()]).toEqual([[['P1'], ['R']], 'P1'])
      h.all[1]?.answer()
      await turn()
      expect([p.over(1).length, text()]).toEqual([1, 'P1 R'])
      // (done: by no word of it asked again, and by the settings before drawn as it was)
      may(false)
      set(false)
      await turn()
      expect(text()).toBe('P1')
      may(true)
      set(true)
      await turn()
      expect([asked().length, text()]).toEqual([2, 'P1 R'])
    }))

  it('counts a unit the host answered none for as answered: its block stays the original’s, and it is not asked again', () =>
    settings(async ({ p, h, may, set, asked, text }) => {
      p.show(1, 'left')
      await turn()
      h.all[0]?.answer()
      set(true)
      await turn()
      h.all[1]?.answer(['R'])
      await turn()
      expect([asked(), text()]).toEqual([[['P1'], ['R']], 'P1'])
      may(false)
      may(true)
      await turn()
      expect([asked().length, text()]).toEqual([2, 'P1'])
    }))

  it('asks what a page lacks once it may, where the page was not to be asked any more while it waited its turn behind another', () =>
    settings(async ({ p, h, may, set, asked, text }) => {
      p.show(1, 'left')
      p.show(2, 'left')
      await turn()
      h.all[0]?.answer()
      await turn()
      // (page 2's ask on its way, page 1 behind it with one more to ask)
      set(true)
      await turn()
      expect(asked()).toEqual([['P1'], ['P2']])
      may(false)
      h.all[1]?.answer()
      await turn()
      expect([asked().length, text(1)]).toEqual([2, 'P1'])
      may(true)
      await turn()
      expect(asked().slice(2)).toEqual([['R']])
      h.all[2]?.answer()
      await turn()
      expect([text(1), text(2), asked().length]).toEqual(['P1 R', 'P2 R', 3])
    }, 2))

  it('lays a page with what another was answered while it was out of view, its own ask not needed: a header both have, asked once and drawn on both (2608.01465, pages 11 and 13)', () =>
    settings(async ({ p, h, may, set, asked, text }) => {
      p.show(1, 'left')
      p.show(2, 'left')
      await turn()
      h.all[0]?.answer()
      await turn()
      h.all[1]?.answer()
      await turn()
      may(false)
      set(true)
      await turn()
      expect([text(1), text(2)]).toEqual(['P1', 'P2'])
      p.view(2)
      p.gone(1)
      may(true)
      await turn()
      h.all[2]?.answer()
      await turn()
      expect([asked(), text(2)]).toEqual([[['P1'], ['P2'], ['R']], 'P2 R'])
      p.view(1)
      p.show(1, 'left')
      await turn()
      expect([asked().length, text(1)]).toEqual([3, 'P1 R'])
    }, 2))

  it('asks what a page lacks once it may, where the page was not to be asked any more while it was refused for a while', () =>
    settings(async ({ p, h, may, set, asked, text }) => {
      p.show(1, 'left')
      await turn()
      h.all[0]?.answer()
      await turn()
      set(true)
      await turn()
      h.all[1]?.refuse(busy(5000))
      await turn()
      may(false)
      await vi.advanceTimersByTimeAsync(6000)
      expect([asked().length, text()]).toEqual([2, 'P1'])
      may(true)
      await turn()
      expect(asked().slice(2)).toEqual([['R']])
      h.all[2]?.answer()
      await turn()
      expect([text(), asked().length]).toEqual(['P1 R', 3])
    }))

  it('begins the visit’s first page at the reader’s at once, and any other only once it has stayed in view for its time without a break: twenty pages scrolled past are read and asked nothing, the page the reader stops at is begun when its time is up, counted from its coming into view, and a page gone before its time and come back stays anew', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(30)
      const h = host()
      for (let n = 1; n <= 30; n++) p.show(n, 'left')
      p.view(1, 2)
      glance(deps(p, { ask: h.ask, stayMs: 300 }))
      await vi.advanceTimersByTimeAsync(0)
      // (page 1, where the reader is: asked with no stay; page 2, in view beside it: not before its 300 ms)
      expect(h.pages()).toEqual([1])
      h.all[0]?.answer()
      await vi.advanceTimersByTimeAsync(299)
      expect(h.pages()).toEqual([1])
      await vi.advanceTimersByTimeAsync(1)
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([1, 2])
      h.all[1]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      FILE.getPage.mockClear()
      // (a scroll through twenty pages, each in view 200 ms: none read, none asked)
      for (let n = 3; n <= 22; n++) {
        p.view(n, n + 1)
        await vi.advanceTimersByTimeAsync(100)
      }
      expect([h.pages(), FILE.getPage.mock.calls]).toEqual([[1, 2], []])
      // (the reader stops: page 22 has been in view 200 ms and page 23 100 ms; each is begun when its own 300 ms are up)
      await vi.advanceTimersByTimeAsync(99)
      expect(FILE.getPage.mock.calls).toEqual([])
      await vi.advanceTimersByTimeAsync(1)
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([1, 2, 22])
      h.all[2]?.answer()
      await vi.advanceTimersByTimeAsync(99)
      expect(h.pages()).toEqual([1, 2, 22])
      await vi.advanceTimersByTimeAsync(1)
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([1, 2, 22, 23])
      h.all[3]?.answer()
      // (page 24 in view 200 ms, gone 50 ms, back: its 300 ms begin again)
      p.view(24)
      await vi.advanceTimersByTimeAsync(200)
      p.view(25)
      await vi.advanceTimersByTimeAsync(50)
      p.view(24)
      await vi.advanceTimersByTimeAsync(299)
      expect(h.pages()).toHaveLength(4)
      await vi.advanceTimersByTimeAsync(1)
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([1, 2, 22, 23, 24])
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves what the opening before asked behind it: its answer that comes late writes no page and tells nothing, a page of it still waiting its turn is never asked, and the opening’s own pages are asked for their own blocks, one at a time as ever', async () => {
    const p = pane()
    const h = host()
    let file = FILE
    const told: number[] = []
    glance(deps(p, { ask: h.ask, doc: () => file as never, told: (n) => told.push(n) }))
    p.show(1, 'left')
    p.show(2, 'left')
    await settled()
    expect(h.pages()).toEqual([1])
    // (another file opened while page 1's ask is on its way and page 2 waits its turn: its first page drawn)
    file = fileOf('b')
    read.unit = 'v'
    p.gone(2)
    p.show(1, 'left')
    await settled()
    expect(h.pages()).toEqual([1])
    h.all[0]?.answer()
    await settled()
    expect([p.over(1).length, p.over(2).length, told]).toEqual([0, 0, []])
    // (the next ask is this opening's page 1, for its own block: the page 2 that waited was the other file's)
    expect(h.all.map((a) => [a.page, a.ids])).toEqual([
      [1, ['u1']],
      [1, ['v1']],
    ])
    h.all[1]?.answer()
    await settled()
    expect([p.over(1).length, told, h.all.length]).toEqual([1, [1], 2])
    p.show(2, 'left')
    await settled()
    expect(h.all.slice(2).map((a) => [a.page, a.ids])).toEqual([[2, ['v2']]])
    h.all[2]?.answer()
    await settled()
    expect([p.over(2).length, told]).toEqual([1, [1]])
  })

  it.each([
    ['before', false],
    ['after', true],
  ])(
    'keeps a page’s turn its own: a page of the opening before whose read ends late, %s this opening’s page of the same number has begun to wait, takes no place among the pages waiting, and that page is asked at its turn, for its own blocks, and drawn',
    async (_, oldLast) => {
      const p = pane()
      const h = host()
      const told: number[] = []
      /** the first file's page 2, read once the test says */
      let late = () => {}
      let file: object = {
        ...fileOf('a'),
        getPage: (n: number) =>
          new Promise((f) => {
            if (n === 2) late = () => f(drawnPage(n))
            else f(drawnPage(n))
          }),
      }
      glance(deps(p, { ask: h.ask, doc: () => file as never, told: (n) => told.push(n) }))
      p.show(1, 'left')
      p.show(2, 'left')
      await settled()
      expect(h.pages()).toEqual([1])
      // (the original opened again while page 1's ask is on its way and page 2 is still read: its page 2 drawn, read at once)
      p.gone(1)
      p.gone(2)
      file = fileOf('a')
      read.unit = 'u'
      if (!oldLast) late()
      await settled()
      read.unit = 'v'
      p.show(2, 'left')
      await settled()
      read.unit = 'u'
      if (oldLast) late()
      await settled()
      h.all[0]?.answer()
      await settled()
      expect(h.all.map((a) => [a.page, a.ids])).toEqual([
        [1, ['u1']],
        [2, ['v2']],
      ])
      h.all[1]?.answer()
      await settled()
      expect(p.over(2)).toHaveLength(1)
    },
  )

  it.each([
    ['its turn', null],
    ['a refusal’s time', 5000],
  ])(
    'counts a page’s stay anew when it comes back into view: gone a second while it waited for %s and back a millisecond before it, it is not asked then, and is once it has stayed its time again; an ask on its way is never given up for a page gone',
    async (_, afterMs) => {
      vi.useFakeTimers()
      try {
        const p = pane(3)
        const h = host()
        for (const n of [1, 2, 3]) p.show(n, 'left')
        p.view(1, 2)
        glance(deps(p, { ask: h.ask, stayMs: 300 }))
        await vi.advanceTimersByTimeAsync(350)
        expect(h.pages()).toEqual([1])
        if (afterMs !== null) {
          h.all[0]?.answer()
          await vi.advanceTimersByTimeAsync(0)
          h.all[1]?.refuse(busy(afterMs))
          await vi.advanceTimersByTimeAsync(afterMs - 1001)
        }
        const before = h.pages()
        p.view(1)
        await vi.advanceTimersByTimeAsync(1000)
        p.view(1, 2)
        await vi.advanceTimersByTimeAsync(1)
        if (afterMs === null) {
          expect(h.all[0]?.signal.aborted).toBe(false)
          h.all[0]?.answer()
        }
        await vi.advanceTimersByTimeAsync(298)
        expect(h.pages()).toEqual(before)
        await vi.advanceTimersByTimeAsync(1)
        await vi.advanceTimersByTimeAsync(0)
        expect(h.pages()).toEqual([...before, 2])
        h.all.at(-1)?.answer()
        await vi.advanceTimersByTimeAsync(0)
        expect([p.over(1).length, p.over(2).length]).toEqual([1, 1])
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it('leaves a page that waits its first turn unasked while its pane is out of sight, though the ask before it is answered there: nothing charged for it until its reader is back, and it is drawn then', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(2)
      const h = host()
      p.show(1, 'left')
      p.show(2, 'left')
      const g = glance(deps(p, { ask: h.ask, stayMs: 300 }))
      await vi.advanceTimersByTimeAsync(300)
      expect(h.pages()).toEqual([1])
      g.run(false)
      h.all[0]?.answer()
      await vi.advanceTimersByTimeAsync(5000)
      expect(h.pages()).toEqual([1])
      g.run(true)
      await vi.advanceTimersByTimeAsync(300)
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([1, 2])
      h.all[1]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect([p.over(1).length, p.over(2).length]).toEqual([1, 1])
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks first, as its pane is back on screen, for the page its reader is at then: where they went on meanwhile the pages of the place they left are asked nothing, though the stack says those in view still; the page they are at is asked at once, the one beside it when it has stayed', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(8)
      const h = host()
      for (const n of [1, 2, 7, 8]) p.show(n, 'left')
      p.view(1, 2)
      const g = glance(deps(p, { ask: h.ask, stayMs: 300 }))
      await vi.advanceTimersByTimeAsync(300)
      g.run(false)
      h.all[0]?.answer()
      await vi.advanceTimersByTimeAsync(2000)
      p.moved(7)
      g.run(true)
      await vi.advanceTimersByTimeAsync(20)
      expect(h.pages()).toEqual([1, 7])
      p.view(7, 8)
      h.all[1]?.answer()
      await vi.advanceTimersByTimeAsync(299)
      expect(h.pages()).toEqual([1, 7])
      await vi.advanceTimersByTimeAsync(1)
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([1, 7, 8])
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks nothing for a page the stack tells in view still and that stands there no more, however long the stack takes to tell it: its reader gone on to a page not drawn yet, that page is the first asked, as soon as it is drawn, with no stay asked of it', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(8)
      const h = host()
      for (const n of [1, 2]) p.show(n, 'left')
      p.view(1, 2)
      const g = glance(deps(p, { ask: h.ask, stayMs: 300 }))
      await vi.advanceTimersByTimeAsync(300)
      g.run(false)
      h.all[0]?.answer()
      await vi.advanceTimersByTimeAsync(2000)
      p.moved(7)
      g.run(true)
      // (page 2 has stayed its time by the stack's word, and more)
      await vi.advanceTimersByTimeAsync(1250)
      expect(h.pages()).toEqual([1])
      p.show(7, 'left')
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([1, 7])
      h.all[1]?.answer()
      await vi.advanceTimersByTimeAsync(1000)
      expect(h.pages()).toEqual([1, 7])
      p.view(7)
      await vi.advanceTimersByTimeAsync(1000)
      expect([h.pages(), p.over(7).length]).toEqual([[1, 7], 1])
      // (back where they were: page 2 as any page come into view)
      p.view(2)
      await vi.advanceTimersByTimeAsync(300)
      expect(h.pages()).toEqual([1, 7, 2])
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks nothing for the pages scrolled past, though the glance is told again to go on while they pass (the reader’s word of the page they are at): their stay is counted from their coming into view alone', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(6)
      const h = host()
      for (let n = 1; n <= 6; n++) p.show(n, 'left')
      p.view(1)
      const g = glance(deps(p, { ask: h.ask, stayMs: 300 }))
      await vi.advanceTimersByTimeAsync(0)
      h.all[0]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      for (const n of [2, 3, 4, 5]) {
        p.view(n)
        await vi.advanceTimersByTimeAsync(47)
        g.run(true)
        await vi.advanceTimersByTimeAsync(171)
      }
      p.view(6)
      await vi.advanceTimersByTimeAsync(299)
      expect(h.pages()).toEqual([1])
      await vi.advanceTimersByTimeAsync(1)
      expect(h.pages()).toEqual([1, 6])
    } finally {
      vi.useRealTimers()
    }
  })

  it('tells of a page once its reader has it before them, not where it was drawn out of their sight: at the return to the pane, and at the scroll to a page drawn while they were elsewhere', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(3)
      const h = host()
      const told: number[] = []
      for (const n of [1, 2, 3]) p.show(n, 'left')
      p.view(1)
      const g = glance(deps(p, { ask: h.ask, stayMs: 300, told: (n) => told.push(n) }))
      await vi.advanceTimersByTimeAsync(0)
      g.run(false)
      h.all[0]?.answer()
      await vi.advanceTimersByTimeAsync(1000)
      expect([p.over(1).length, told]).toEqual([0, []])
      g.run(true)
      await vi.advanceTimersByTimeAsync(0)
      expect([p.over(1).length, told]).toEqual([1, [1]])
      p.view(2)
      await vi.advanceTimersByTimeAsync(300)
      p.view(3)
      h.all[1]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect([p.over(2).length, told]).toEqual([1, [1]])
      p.view(2)
      await vi.advanceTimersByTimeAsync(300)
      expect(told).toEqual([1, 2])
      expect(p.over(2)).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks for the changed block alone where the file opened in place of the one read differs in one: the ask on its way brings the others, none sent twice; and nothing of the file before stands over the one open', async () => {
    const p = pane(1)
    const h = host()
    read.second = true
    let file = fileOf('a')
    glance(deps(p, { ask: h.ask, doc: () => file as never }))
    p.show(1, 'left')
    await settled()
    file = fileOf('b')
    read.unit = 'w'
    p.show(1, 'left')
    await settled()
    expect(h.all.map((a) => a.ids)).toEqual([['u1', 'u2']])
    h.all[0]?.answer()
    await settled()
    expect(p.over(1)).toHaveLength(0)
    expect(h.all.map((a) => a.ids)).toEqual([['u1', 'u2'], ['w1']])
    h.all[1]?.answer()
    await settled()
    expect(p.over(1)).toHaveLength(1)
  })

  it('asks a block two pages share once: what a page lacks is read again at its turn, the block the page before it was answered for left out; a page that lacks nothing by then asks nothing and is drawn', async () => {
    const p = pane(3)
    const h = host()
    const steps: string[] = []
    read.second = true
    // (pages 1 and 2 have a block of their own and one they share, page 3 is page 1 again)
    const file = { ...fileOf('a'), getPage: async (n: number) => drawnPage(n === 2 ? 4 : 3) }
    glance(deps(p, { ask: h.ask, note: (x) => steps.push(x), doc: () => file as never }))
    for (const n of [1, 2, 3]) p.show(n, 'left')
    await settled()
    expect(h.all.map((a) => a.ids)).toEqual([['u3', 'u2']])
    h.all[0]?.answer()
    await settled()
    expect(h.all.map((a) => a.ids)).toEqual([['u3', 'u2'], ['u4']])
    h.all[1]?.answer()
    await settled()
    expect(h.pages()).toEqual([1, 2])
    expect(steps.filter((x) => x.startsWith('p3.')).slice(-5)).toEqual([
      'p3.read.b2.u2',
      'p3.faces',
      'p3.laid.m1.x0',
      'p3.shown.b1',
      'p3.ground',
    ])
  })

  it('asks once for the same content opened again while its ask is on its way: the page of the new opening waits its turn, has the rows that ask brought, and is drawn; the page of the opening before is not', async () => {
    const p = pane(2)
    const h = host()
    let file = FILE
    const steps: string[] = []
    const told: number[] = []
    glance(
      deps(p, {
        ask: h.ask,
        doc: () => file as never,
        note: (x) => steps.push(x),
        told: (n) => told.push(n),
      }),
    )
    p.show(1, 'left')
    await settled()
    file = fileOf('b')
    p.show(1, 'left')
    await settled()
    h.all[0]?.answer()
    await settled()
    expect(h.all.map((a) => a.ids)).toEqual([['u1']])
    expect([p.over(1).length, told]).toEqual([1, [1]])
    expect(steps.filter((x) => x.startsWith('p1.ask'))).toEqual(['p1.ask1.u1'])
  })

  it('holds nothing of the opening before against the one open now: its page refused for a while keeps no page of the new one waiting, nor does its clock wake one; its page that waited its turn is told let go; the page’s asks are counted on over both, and what refuses an ask of the opening before holds nothing of the one open', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(2)
      const h = host()
      let file = FILE
      const steps: string[] = []
      glance(deps(p, { ask: h.ask, stayMs: 300, doc: () => file as never, note: (x) => steps.push(x) }))
      p.show(1, 'left')
      p.show(2, 'left')
      await vi.advanceTimersByTimeAsync(0)
      h.all[0]?.refuse(busy(7000))
      await vi.advanceTimersByTimeAsync(300)
      expect(h.pages()).toEqual([1, 2])
      const reopen = (id: string) => {
        p.view()
        p.gone(1)
        p.gone(2)
        file = fileOf(id)
        read.unit = id
        p.view(1, 2)
        p.show(1, 'left')
        p.show(2, 'left')
      }
      h.all[1]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      reopen('v')
      await vi.advanceTimersByTimeAsync(299)
      expect(h.pages()).toEqual([1, 2])
      await vi.advanceTimersByTimeAsync(1)
      await vi.advanceTimersByTimeAsync(0)
      // (asked by its own state, its second ask of the visit; 7 s of the page before stand for nothing)
      expect(h.all.slice(2).map((a) => [a.page, a.ids])).toEqual([[1, ['v1']]])
      expect(steps).toContain('p1.ask2.u1')
      // (refused itself for 9 s: the clock of the page before, due after 6.7 s more, does not wake it)
      h.all[2]?.refuse(busy(9000))
      await vi.advanceTimersByTimeAsync(0)
      h.all[3]?.answer()
      await vi.advanceTimersByTimeAsync(8999)
      expect(h.pages()).toEqual([1, 2, 1, 2])
      await vi.advanceTimersByTimeAsync(1)
      expect(h.pages()).toEqual([1, 2, 1, 2, 1])
      // (opened a third time while that ask is on its way: its refusal frees the one place, and says nothing of this one's page)
      reopen('w')
      await vi.advanceTimersByTimeAsync(300)
      h.all[4]?.refuse(busy(20_000))
      await vi.advanceTimersByTimeAsync(0)
      expect(h.all.slice(5).map((a) => a.ids)).toEqual([['w1']])
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves no timer once it is stopped (the layer in), whatever waited: a stay, a page’s time however long, but the ask’s on its way, its own limit, until it is answered; what is drawn stands, and nothing is asked or begun after', async () => {
    vi.useFakeTimers()
    try {
      const HOURS = 16 * 3_600_000
      for (const refusal of [null, busy(HOURS)]) {
        const p = pane(4)
        const h = host()
        const g = glance(deps(p, { ask: h.ask, stayMs: 300 }))
        for (const n of [1, 2, 3]) p.show(n, 'left')
        p.view(1, 2)
        await vi.advanceTimersByTimeAsync(0)
        h.all[0]?.answer()
        await vi.advanceTimersByTimeAsync(300)
        if (refusal) h.all[1]?.refuse(refusal)
        await vi.advanceTimersByTimeAsync(0)
        p.view(1, 2, 3)
        await vi.advanceTimersByTimeAsync(100)
        expect(vi.getTimerCount()).toBeGreaterThan(0)
        const asked = h.pages()
        g.run(false)
        await vi.advanceTimersByTimeAsync(0)
        expect(vi.getTimerCount()).toBe(h.all.length - (refusal ? 2 : 1))
        expect(h.all.some((a) => a.signal.aborted)).toBe(false)
        p.view(1, 2, 3, 4)
        p.show(4, 'left')
        h.all.at(-1)?.answer()
        await vi.advanceTimersByTimeAsync(HOURS + 1000)
        expect([h.pages(), vi.getTimerCount(), p.over(1).length]).toEqual([asked, 0, 1])
        g.dispose()
        await vi.advanceTimersByTimeAsync(0)
        expect([vi.getTimerCount(), p.over(1).length]).toEqual([0, 0])
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks nothing of a block the reader’s settings leave the original’s on the final page, by the settings as they are when the page is read: a bibliography’s by default, a table’s where its toggle is off', async () => {
    const asked = async (of: string[], classes: Partial<Prefs['classes']> | null) => {
      const p = pane()
      const ask = vi.fn(async (_: readonly { id: string }[]) => [])
      Object.assign(read, { of, second: true })
      try {
        const g = glance(deps(p, { ask, classes: () => classes }))
        g.run(true)
        p.show(1, 'left')
        await vi.waitFor(() => expect(ask).toHaveBeenCalled())
        g.dispose()
        return ask.mock.calls[0]?.[0].map((u) => u.id)
      } finally {
        Object.assign(read, { of: [], second: false })
      }
    }
    expect(await asked([], null)).toEqual(['u1', 'u2'])
    expect(await asked(['reference'], null)).toEqual(['u2'])
    expect(await asked(['reference'], { references: true })).toEqual(['u2', 'u1'])
    expect(await asked(['cell', 'figure'], null)).toEqual(['u2', 'u1'])
    for (const off of [{ tables: false }, { figures: false }])
      expect(await asked(['cell', 'figure'], off)).toEqual(['u2'])
  })

  it('follows the reader’s settings as they change: a page shown stands until it is made again, and as it is where that comes out the same; what is answered is asked no more, and what was on its way under the settings before writes nothing', async () => {
    const p = pane()
    Object.assign(read, { of: ['reference'], kinds: ['cell'], second: true })
    let classes: Partial<Prefs['classes']> | null = null
    const asks: { ids: string[]; answer(): void; refuse(): void }[] = []
    const ask = (units: readonly { id: string; content: unknown }[]) =>
      new Promise<never>((go, stop) => {
        const rows = units.map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }))
        asks.push({
          ids: units.map((u) => u.id),
          answer: () => go(rows as never),
          refuse: () => stop({ afterMs: null }),
        })
      })
    try {
      const g = glance(deps(p, { ask, classes: () => classes }))
      const set = (to: typeof classes) => {
        classes = to
        g.asked()
      }
      p.show(1, 'left')
      await settled()
      asks[0]?.answer()
      await settled()
      const [first] = p.over(1)
      expect([asks.map((a) => a.ids), !!first]).toEqual([[['u2']], true])
      // (the bibliography translated too: its block alone is asked, the page before it before the reader meanwhile, gone far and
      // back too)
      set({ references: true })
      await settled()
      expect([asks.map((a) => a.ids), p.over(1)[0] === first]).toEqual([[['u2'], ['u1']], true])
      p.gone(1)
      p.show(1, 'left')
      await taskDone()
      const [back] = p.over(1)
      expect([!!back, back !== first, asks.length]).toEqual([true, true, 2])
      // (changed back before the answer: what stands is all there is to it; the answer then writes nothing over it)
      set(null)
      await settled()
      expect([p.over(1)[0] === back, asks.length]).toEqual([true, 2])
      asks[1]?.answer()
      await settled()
      expect(p.over(1)[0]).toBe(back)
      // (and again: both are held, and none is asked; a page the settings leave whole is arXiv's)
      set({ references: true })
      await settled()
      expect([p.over(1).length, p.over(1)[0] !== back, asks.length]).toEqual([1, true, 2])
      set({ tables: false })
      await settled()
      expect([p.over(1).length, asks.length]).toEqual([0, 2])
    } finally {
      Object.assign(read, { of: [], kinds: [], second: false })
    }
  })

  it('leaves the small print a first page ends with in English while its final version may come, which leaves some of it so: asked for once none is to come, and not taken back where one may again', async () => {
    const p = pane()
    Object.assign(read, { of: ['author'], second: true })
    try {
      let final = true
      const ask = vi.fn(async (units: readonly { id: string; content: unknown }[]) =>
        units.map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }) as never),
      )
      const g = glance(deps(p, { ask: ask as never, lay: async () => answered, final: () => final }))
      const asked = () => ask.mock.calls.map(([units]) => units.map((u) => u.id))
      const words = () => p.over(1)[0]?.querySelector('svg')?.textContent
      p.show(1, 'left')
      await settled()
      expect([asked(), words()?.includes('u1'), words()?.includes('u2')]).toEqual([[['u2']], false, true])
      final = false
      g.run(true)
      await settled()
      expect([asked(), words()?.includes('u1'), words()?.includes('u2')]).toEqual([[['u2'], ['u1']], true, true])
      const [stands] = p.over(1)
      final = true
      g.run(true)
      await settled()
      expect([asked().length, p.over(1)[0] === stands, words()?.includes('u1')]).toEqual([2, true, true])
    } finally {
      Object.assign(read, { of: [], second: false })
    }
  })

  it('asks a unit once whatever the host answers for it: one it answers none for stays the original’s and is not asked again', async () => {
    const p = pane()
    read.second = true
    /** the host answers for the first block alone at the first ask (and for every block at any after: none is to come) */
    const ask = vi.fn(async (units: readonly { id: string; content: unknown }[]) =>
      units
        .filter((u) => u.id !== 'u2' || ask.mock.calls.length > 1)
        .map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }) as never),
    )
    glance(deps(p, { ask: ask as never }))
    p.show(1, 'left')
    await settled()
    expect(ask.mock.calls.map(([units]) => units.map((u) => u.id))).toEqual([['u1', 'u2']])
    expect(p.over(1)).toHaveLength(1)
  })

  it('reads a page once, asks its blocks once and draws it: a document that gives a page once and a host that answers once are enough for its glance, a second read or a second ask never made', async () => {
    const p = pane()
    let reads = 0
    let asks = 0
    const file = {
      getOptionalContentConfig: ALL,
      getPage: async (n: number) => {
        if (++reads > 1) throw new Error('the page read twice')
        return drawnPage(n)
      },
    }
    const once: GlanceDeps['ask'] = async (units, n, lang, signal) => {
      // (a second ask refused for good: nothing is asked after it)
      if (++asks > 1) throw Object.assign(new Error('glance: asked twice'), { afterMs: null })
      return deps(p).ask(units, n, lang, signal)
    }
    const g = glance(deps(p, { doc: () => file as never, ask: once }))
    p.show(1, 'left')
    await settled()
    expect([reads, asks, p.over(1).length]).toEqual([1, 1, 1])
    g.dispose()
  })

  it('does not wait its turn for a page the host has answered all of already: the original opened again while another page’s ask is on its way, the page read again is drawn at once, nothing asked for it', async () => {
    const p = pane()
    const h = host()
    let file = FILE
    glance(deps(p, { ask: h.ask, doc: () => file as never }))
    p.show(2, 'left')
    await settled()
    h.all[0]?.answer()
    await settled()
    expect(p.over(2)).toHaveLength(1)
    p.gone(2)
    p.show(1, 'left')
    await settled()
    expect(h.pages()).toEqual([2, 1])
    file = fileOf('a')
    p.show(2, 'left')
    await settled()
    expect([p.over(2).length, h.pages()]).toEqual([1, [2, 1]])
  })

  it('draws the page whose ask is answered where another’s is refused for good: the second page alone has its glance, and is the one told of', async () => {
    const p = pane()
    const h = host()
    const told: number[] = []
    const g = glance(deps(p, { ask: h.ask, told: (n) => told.push(n) }))
    p.show(1, 'left')
    p.show(2, 'left')
    await settled()
    h.all[0]?.refuse(Object.assign(new Error('glance: 413'), { afterMs: null }))
    await settled()
    expect(h.pages()).toEqual([1, 2])
    h.all[1]?.answer()
    await settled()
    expect([p.over(1).length, p.over(2).length, told]).toEqual([0, 1, []])
    p.moved(2)
    g.run(true)
    await settled()
    expect(told).toEqual([2])
    expect(h.pages()).toEqual([1, 2])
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

  it('asks a page refused for a while again at the time the host says and not before, with no act of the reader’s, the page in view: the one place is another page’s meanwhile; however often it is refused, and drawn once it is answered', async () => {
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
      await vi.advanceTimersByTimeAsync(0)
      // (the page waits out of the one place: the second page's ask goes at once, and is answered)
      expect(h.pages()).toEqual([1, 2])
      h.all[1]?.answer()
      await vi.advanceTimersByTimeAsync(1499)
      expect([h.pages(), p.over(2).length]).toEqual([[1, 2], 1])
      await vi.advanceTimersByTimeAsync(1)
      expect(h.pages()).toEqual([1, 2, 1])
      for (let i = 2; i < 10; i++) {
        h.all[i]?.refuse(busy(300_000 + i))
        await vi.advanceTimersByTimeAsync(300_000 + i - 1)
        expect(h.pages()).toHaveLength(i + 1)
        await vi.advanceTimersByTimeAsync(1)
        expect(h.pages()).toHaveLength(i + 2)
      }
      h.all[10]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect([
        h
          .pages()
          .slice(2)
          .every((n) => n === 1),
        p.over(1).length,
      ]).toEqual([true, 1])
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks a page again no sooner than a second after an ask that brought nothing, and twice as long after each in a row, half a minute at most, the session’s own pace, whatever shorter time is said; one that brought something begins the count anew', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(1)
      const h = host()
      glance(deps(p, { ask: h.ask }))
      p.show(1, 'left')
      await vi.advanceTimersByTimeAsync(0)
      const S = [1, 2, 4, 8, 16, 30, 30, 30]
      for (const [i, s] of S.entries()) {
        // (the network's failure, a time said shorter, an answer that has nothing yet: all one)
        if (i % 3 === 0) h.all[i]?.refuse()
        else if (i % 3 === 1) h.all[i]?.refuse(busy(500))
        else h.all[i]?.answer([], { u1: 0 })
        await vi.advanceTimersByTimeAsync(s * 1000 - 1)
        expect([s, h.all.length]).toEqual([s, i + 1])
        await vi.advanceTimersByTimeAsync(1)
        expect([s, h.all.length]).toEqual([s, i + 2])
      }
      h.all.at(-1)?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect(p.over(1)).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('draws at once what an answer in part has, and asks for the units it says are left, those alone, when it says; one it has neither a row for nor a word of is answered, and not asked again', () =>
    settings(async ({ p, h, set, asked, text }) => {
      set(true)
      read.displays = []
      p.show(1, 'left')
      await turn()
      expect(asked()).toEqual([['P1', 'R']])
      h.all[0]?.answer([], { R: 5000 })
      await turn()
      expect(text()).toBe('P1')
      await vi.advanceTimersByTimeAsync(4999)
      expect(asked()).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(asked().slice(1)).toEqual([['R']])
      h.all[1]?.answer(['R'])
      await vi.advanceTimersByTimeAsync(600_000)
      expect([asked().length, text()]).toEqual([2, 'P1'])
    }))

  it('goes on at once with what an answer left for no time said, where it brought something: a page of more than an ask holds is asked to its end', () =>
    settings(async ({ p, h, set, asked, text }) => {
      set(true)
      p.show(1, 'left')
      await turn()
      h.all[0]?.answer([], { R: 0 })
      await turn()
      expect([asked(), text()]).toEqual([[['P1', 'R'], ['R']], 'P1'])
      h.all[1]?.answer()
      await turn()
      expect(text()).toBe('P1 R')
    }))

  it('keeps each block its own time: what one is told holds no other back, on its page or on another; those it may ask are asked at once, those told to wait not before', () =>
    settings(async ({ p, h, set, asked, text }) => {
      set(true)
      p.show(1, 'left')
      await turn()
      // (page 1's paragraph told an hour; the block it shares with page 2 past what its ask could hold)
      h.all[0]?.answer([], { P1: 3_600_000, R: 0 })
      await turn()
      expect(asked()).toEqual([['P1', 'R'], ['R']])
      h.all[1]?.answer([], { R: 7_200_000 })
      await turn()
      p.show(2, 'left')
      await turn()
      expect(asked().slice(2)).toEqual([['P2', 'R']])
      h.all[2]?.answer([], { R: 7_200_000 })
      await turn()
      expect([text(1), text(2)]).toEqual([undefined, 'P2'])
      await vi.advanceTimersByTimeAsync(3_599_999)
      expect(asked()).toHaveLength(3)
      await vi.advanceTimersByTimeAsync(1)
      expect(asked().slice(3)).toEqual([['P1']])
      h.all[3]?.answer()
      await turn()
      expect([text(1), text(2)]).toEqual(['P1', 'P2'])
      await vi.advanceTimersByTimeAsync(3_600_000)
      expect(asked().slice(4)).toEqual([['R']])
      h.all[4]?.answer()
      await turn()
      expect([text(1), text(2), asked().length]).toEqual(['P1 R', 'P2 R', 5])
    }, 2))

  it('tells a block’s wait to the page that asked for it alone: a host may hold the same words of another page, which asks for them once as it is first read, and what comes of it is both pages’', () =>
    settings(async ({ p, h, set, asked, text }) => {
      set(true)
      p.show(1, 'left')
      await turn()
      h.all[0]?.answer([], { P1: 86_400_000, R: 86_400_000 })
      await vi.advanceTimersByTimeAsync(60_000)
      expect(asked()).toEqual([['P1', 'R']])
      p.show(2, 'left')
      await turn()
      expect(asked().slice(1)).toEqual([['P2', 'R']])
      h.all[1]?.answer([], { P2: 86_400_000 })
      await vi.advanceTimersByTimeAsync(60_000)
      expect([text(1), text(2), asked().length]).toEqual(['R', 'R', 2])
      // (far and back: its time is the page’s still)
      p.gone(2)
      p.show(2, 'left')
      await vi.advanceTimersByTimeAsync(60_000)
      expect(asked()).toHaveLength(2)
    }, 2))

  it('keeps each page its own time: of two refused for a while each is asked again at its own, the reader’s first where both are due', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(4)
      const h = host()
      for (const n of [3, 4]) p.show(n, 'left')
      p.view(3, 4)
      const g = glance(deps(p, { ask: h.ask }))
      await vi.advanceTimersByTimeAsync(0)
      h.all[0]?.refuse(busy(4_000))
      await vi.advanceTimersByTimeAsync(0)
      h.all[1]?.refuse(busy(3_990))
      await vi.advanceTimersByTimeAsync(3_990)
      expect(h.pages()).toEqual([3, 4, 4])
      h.all[2]?.refuse(busy(5_000))
      await vi.advanceTimersByTimeAsync(10)
      expect(h.pages()).toEqual([3, 4, 4, 3])
      h.all[3]?.refuse(busy(5_000))
      // (both due as the glance goes on again)
      g.run(false)
      await vi.advanceTimersByTimeAsync(10_000)
      g.run(true)
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([3, 4, 4, 3, 3])
      h.all[4]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([3, 4, 4, 3, 3, 4])
      h.all[5]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect([p.over(3).length, p.over(4).length]).toEqual([1, 1])
    } finally {
      vi.useRealTimers()
    }
  })

  it('lets a page refused go unasked where it is out of view when its time comes, the one place the page in view’s; back in view it is asked again, its time come', async () => {
    vi.useFakeTimers()
    try {
      const p = pane()
      const h = host()
      glance(deps(p, { ask: h.ask }))
      p.view(1)
      p.show(1, 'left')
      await vi.advanceTimersByTimeAsync(0)
      h.all[0]?.refuse(busy(2_000))
      await vi.advanceTimersByTimeAsync(500)
      // (the reader goes on to the second page, which is asked and answered)
      p.view(2)
      p.show(2, 'left')
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([1, 2])
      h.all[1]?.answer()
      // (back before its time: not asked, and so nothing gained by going away)
      p.view(1)
      await vi.advanceTimersByTimeAsync(1_000)
      expect(h.pages()).toEqual([1, 2])
      p.view(2)
      await vi.advanceTimersByTimeAsync(60_000)
      expect([h.pages(), p.over(2).length, FILE.getPage.mock.calls.length]).toEqual([[1, 2], 1, 2])
      // (back on the first page: asked again, with nothing else done)
      p.view(1)
      await vi.advanceTimersByTimeAsync(0)
      expect([h.pages(), FILE.getPage.mock.calls.length]).toEqual([[1, 2, 1], 2])
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks each page the reader comes to, whatever another was told: what is kept of it is had with a limit reached; the page told its time, and one refused for the visit, are not asked before', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(4)
      const h = host()
      const no = (status: number, afterMs: number | null) =>
        Object.assign(new Error(`glance: ${status}`), { afterMs, status })
      glance(deps(p, { ask: h.ask }))
      for (const n of [1, 2, 3, 4]) p.show(n, 'left')
      p.view(1)
      await vi.advanceTimersByTimeAsync(0)
      h.all[0]?.refuse(no(429, 3_600_000))
      await vi.advanceTimersByTimeAsync(0)
      p.view(2)
      await vi.advanceTimersByTimeAsync(0)
      h.all[1]?.refuse(no(403, null))
      await vi.advanceTimersByTimeAsync(0)
      p.view(3)
      await vi.advanceTimersByTimeAsync(0)
      // (every unit of it left, and no more: nothing to draw)
      h.all[2]?.answer([], { u3: 3_600_000 })
      await vi.advanceTimersByTimeAsync(0)
      p.view(4)
      await vi.advanceTimersByTimeAsync(0)
      h.all[3]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect([h.pages(), [1, 2, 3, 4].map((n) => p.over(n).length)]).toEqual([
        [1, 2, 3, 4],
        [0, 0, 0, 1],
      ])
      p.view(1, 2, 3, 4)
      await vi.advanceTimersByTimeAsync(3_599_000)
      expect(h.pages()).toHaveLength(4)
      await vi.advanceTimersByTimeAsync(1_000)
      expect(h.pages()).toEqual([1, 2, 3, 4, 1])
      h.all[4]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([1, 2, 3, 4, 1, 3])
      h.all[5]?.answer()
      await vi.advanceTimersByTimeAsync(4_000_000)
      expect([h.pages().length, [1, 2, 3, 4].map((n) => p.over(n).length)]).toEqual([6, [1, 0, 1, 1]])
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks at once, as the glance goes on again (the browser online, the tab shown), a page that waits by no word of the host’s; the time it said is kept', async () => {
    vi.useFakeTimers()
    try {
      for (const [no, waits] of [
        [undefined, 0],
        [busy(3_000), 2_000],
      ] as const) {
        const p = pane(1)
        const h = host()
        const g = glance(deps(p, { ask: h.ask }))
        p.show(1, 'left')
        await vi.advanceTimersByTimeAsync(0)
        for (const ms of [3_000, 3_000]) {
          h.all.at(-1)?.refuse(no)
          await vi.advanceTimersByTimeAsync(ms)
        }
        expect(h.pages()).toHaveLength(3)
        // (the third in a row: four seconds by ours)
        h.all.at(-1)?.refuse(no)
        await vi.advanceTimersByTimeAsync(1_000)
        g.run(false)
        g.run(true)
        await vi.advanceTimersByTimeAsync(0)
        expect(h.pages()).toHaveLength(waits ? 3 : 4)
        await vi.advanceTimersByTimeAsync(waits)
        expect(h.pages()).toHaveLength(4)
        g.dispose()
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not ask again a page refused for good (no time said: afterMs null); one told a long wait is asked at that time and not before, the reader still on it', async () => {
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
      await vi.advanceTimersByTimeAsync(3_599_999)
      expect(h.pages()).toEqual([1, 2])
      await vi.advanceTimersByTimeAsync(1)
      expect(h.pages()).toEqual([1, 2, 2])
      h.all[2]?.answer()
      await vi.advanceTimersByTimeAsync(3_700_000)
      expect(h.pages()).toEqual([1, 2, 2])
      expect([p.over(1).length, p.over(2).length]).toEqual([0, 1])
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
      fingerprints: ['a', null],
      getOptionalContentConfig: ALL,
      getPage: async (n: number) => {
        if (n === 2) await new Promise<void>((f) => (read = f))
        return drawnPage(n)
      },
    }
    const g = glance(deps(p, { ask: h.ask, lay: async () => counted, doc: () => doc as never }))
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
        lay: async () =>
          ((part, rows) => {
            // (the answer's rows laid twice: for the faces they wait for, then for the drawing; the glance ends in the second)
            if ((rows.get('u1') as { by?: string } | undefined)?.by === 'mt' && ++laid === 2) g.dispose()
            return lay(part, rows)
          }) as Lay,
      }),
    )
    p.show(1, 'left')
    await settled()
    expect(laid).toBe(2)
    expect(p.over(1)).toHaveLength(0)
  })

  it('asks nothing more once the glance is stopped (the layer in): not the page refused then, not the page waiting its turn, not a page drawn after', async () => {
    vi.useFakeTimers()
    try {
      const p = pane()
      const h = host()
      const g = glance(deps(p, { ask: h.ask }))
      p.show(1, 'left')
      p.show(2, 'left')
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([1])
      g.run(false)
      p.show(3, 'left')
      h.all[0]?.refuse(busy(1000))
      await vi.advanceTimersByTimeAsync(60_000)
      expect(h.pages()).toEqual([1])
    } finally {
      vi.useRealTimers()
    }
  })

  it('begins and asks nothing once the layer is in, whatever each page was at then: one in its stay is not read, one being read is not asked, one waiting its turn is not, one waiting to be asked again is not, and the page whose ask was on its way is not laid; the page drawn before stands', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(6)
      const h = host()
      let read5: () => void = () => {}
      const doc = {
        fingerprints: ['a', null],
        getOptionalContentConfig: ALL,
        getPage: vi.fn((n: number) =>
          n === 5 ? new Promise((f) => (read5 = () => f(drawnPage(5)))) : Promise.resolve(drawnPage(n)),
        ),
      }
      for (let n = 1; n <= 6; n++) p.show(n, 'left')
      p.view(1, 2, 3, 4, 5)
      const g = glance(deps(p, { ask: h.ask, stayMs: 300, doc: () => doc as never }))
      await vi.advanceTimersByTimeAsync(0)
      h.all[0]?.answer()
      await vi.advanceTimersByTimeAsync(300)
      expect([h.pages(), p.over(1).length]).toEqual([[1, 2], 1])
      h.all[1]?.refuse(busy(5000))
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([1, 2, 3])
      p.view(1, 2, 3, 4, 5, 6)
      await vi.advanceTimersByTimeAsync(100)
      // (the layer in: page 2 waits to be asked again, page 3's ask is on its way, page 4 waits its turn, page 5 is being
      // read, page 6 is in its stay)
      g.run(false)
      read5()
      h.all[2]?.answer()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(h.pages()).toEqual([1, 2, 3])
      expect(doc.getPage.mock.calls.map(([n]) => n)).toEqual([1, 2, 3, 4, 5])
      expect([1, 2, 3, 4, 5, 6].map((n) => p.over(n).length)).toEqual([1, 0, 0, 0, 0, 0])
    } finally {
      vi.useRealTimers()
    }
  })

  it('begins again each page the layer’s coming stopped, once the layer is withdrawn: one whose ask was on its way, its answer kept and not asked for twice, and one not begun then, once it has stayed its time', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(4)
      const h = host()
      for (const n of [1, 2, 3, 4]) p.show(n, 'left')
      p.view(1)
      const g = glance(deps(p, { ask: h.ask, stayMs: 300 }))
      await vi.advanceTimersByTimeAsync(0)
      g.run(false)
      h.all[0]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      // (another page come to the reader's meanwhile: what comes into view then is no more forgotten)
      p.view(1, 2)
      await vi.advanceTimersByTimeAsync(5000)
      expect([h.pages(), p.over(1).length]).toEqual([[1], 0])
      g.run(true)
      await vi.advanceTimersByTimeAsync(0)
      expect([h.pages(), p.over(1).length]).toEqual([[1], 1])
      await vi.advanceTimersByTimeAsync(299)
      expect(h.pages()).toEqual([1])
      await vi.advanceTimersByTimeAsync(1)
      expect(h.pages()).toEqual([1, 2])
      p.view(3)
      h.all[1]?.answer()
      await vi.advanceTimersByTimeAsync(300)
      expect(h.pages()).toEqual([1, 2, 3])
    } finally {
      vi.useRealTimers()
    }
  })

  it('waits out the time the host said for the page whatever stops it and goes on meanwhile, and asks once then: never sooner, not at each going on, and at once where the time ran out while it was stopped', async () => {
    vi.useFakeTimers()
    try {
      for (const late of [false, true]) {
        const p = pane(2)
        const h = host()
        p.show(1, 'left')
        p.view(1)
        const g = glance(deps(p, { ask: h.ask, stayMs: 300 }))
        await vi.advanceTimersByTimeAsync(0)
        h.all[0]?.refuse(busy(2700))
        for (let i = 0; i < 5; i++) {
          await vi.advanceTimersByTimeAsync(250)
          g.run(false)
          await vi.advanceTimersByTimeAsync(250)
          expect(vi.getTimerCount()).toBe(0)
          if (!late || i < 4) g.run(true)
        }
        await vi.advanceTimersByTimeAsync(199)
        expect(h.pages()).toEqual([1])
        await vi.advanceTimersByTimeAsync(1)
        if (late) {
          await vi.advanceTimersByTimeAsync(5000)
          expect(h.pages()).toEqual([1])
          g.run(true)
          await vi.advanceTimersByTimeAsync(0)
        }
        expect(h.pages()).toEqual([1, 1])
        h.all[1]?.answer()
        await vi.advanceTimersByTimeAsync(0)
        expect(p.over(1)).toHaveLength(1)
        g.dispose()
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the time said for a page refused while it is stopped, its ask on its way as it stopped', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(1)
      const h = host()
      p.show(1, 'left')
      const g = glance(deps(p, { ask: h.ask }))
      await vi.advanceTimersByTimeAsync(0)
      g.run(false)
      h.all[0]?.refuse(busy(2700))
      await vi.advanceTimersByTimeAsync(700)
      g.run(true)
      await vi.advanceTimersByTimeAsync(1999)
      expect(h.pages()).toEqual([1])
      await vi.advanceTimersByTimeAsync(1)
      expect(h.pages()).toEqual([1, 1])
    } finally {
      vi.useRealTimers()
    }
  })

  it('tells of the page the reader is at alone: one drawn whose foot shows at the view’s edge is not told, and is once the reader is at it, with nothing else happened', async () => {
    const p = pane(2)
    const told: number[] = []
    p.view(2, 1)
    p.show(1, 'left')
    const g = glance(deps(p, { told: (n) => told.push(n) }))
    await settled()
    expect([p.over(1).length, told]).toEqual([1, []])
    p.moved(1)
    g.run(true)
    await settled()
    expect(told).toEqual([1])
    g.run(true)
    await settled()
    expect(told).toEqual([1])
  })

  it('begins the page the reader is at as soon as it is drawn once the glance goes on, though the stack tells it in view only after', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(8)
      const h = host()
      p.view(1)
      p.moved(7)
      glance(deps(p, { ask: h.ask, stayMs: 300 }))
      p.view(7)
      await vi.advanceTimersByTimeAsync(50)
      p.show(7, 'left')
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([7])
    } finally {
      vi.useRealTimers()
    }
  })

  it('is drawn where every block of it is answered already, its faces still to come: the ask of them ahead, for its own words, gives up none the lay then waits for (each face read once for all who ask it meanwhile, and let go where none wants it as its turn comes, however soon: served.ts `loadSlice`)', async () => {
    const ticks = async (n: number) => {
      for (let i = 0; i < n; i++) await null
    }
    for (let turn = 0; turn < 12; turn++) {
      const p = pane(1)
      const h = host()
      let faces = new Set<string>()
      const loading = new Map<string, { wants: (() => boolean)[]; done: Promise<void> }>()
      const ready = async (items: Iterable<string | readonly [string, string]>, wanted = () => true) => {
        await Promise.all(
          [...items].map(([face]) => {
            const under = loading.get(face as string)
            under?.wants.push(wanted)
            if (under) return under.done
            const mine = { wants: [wanted], done: Promise.resolve() }
            mine.done = ticks(turn).then(async () => {
              const want = mine.wants
              mine.wants = []
              if (want.some((w) => w())) faces.add(face as string)
              await ticks(4)
              loading.delete(face as string)
            })
            loading.set(face as string, mine)
            return mine.done
          }),
        )
      }
      const waits: Lay = (part, rows) => ({
        ...lay(part, rows),
        wait: { rows: [], faces: faces.has('400 100px f') ? [] : [['400 100px f', 'texte']] },
      })
      let file = FILE
      p.show(1, 'left')
      const served = { faces: { ready, classOf: () => 'f' } } as never
      const g = glance(deps(p, { ask: h.ask, doc: () => file as never, lay: async () => waits, served }))
      await settled()
      h.all[0]?.answer()
      await settled()
      expect(p.over(1)).toHaveLength(1)
      // (the same file opened again: read anew, nothing to ask, its faces asked again)
      faces = new Set()
      file = fileOf('a')
      p.gone(1)
      p.show(1, 'left')
      await settled()
      expect([turn, h.pages(), p.over(1).length]).toEqual([turn, [1], 1])
      g.dispose()
    }
  })

  it('goes on with a page being read as it is stopped and goes on again: read once, asked once and drawn', async () => {
    const p = pane(1)
    const h = host()
    p.show(1, 'left')
    const g = glance(deps(p, { ask: h.ask }))
    g.run(false)
    g.run(true)
    await settled()
    expect([h.pages(), FILE.getPage.mock.calls.length]).toEqual([[1], 1])
    h.all[0]?.answer()
    await settled()
    expect(p.over(1)).toHaveLength(1)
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

  it('has one clock at most, and none once it is disposed while it waits to ask a page again: the refused ask’s limit is stopped before the wait, the wait with the glance, and the page is not asked when its time comes', async () => {
    vi.useFakeTimers()
    try {
      const p = pane()
      const h = host()
      const g = glance(deps(p, { ask: h.ask }))
      p.show(1, 'left')
      await vi.advanceTimersByTimeAsync(0)
      h.all[0]?.refuse(busy(19_000))
      await vi.advanceTimersByTimeAsync(1000)
      // (the wait alone: the limit of the ask refused went with it)
      expect(vi.getTimerCount()).toBe(1)
      g.dispose()
      await vi.advanceTimersByTimeAsync(0)
      expect(vi.getTimerCount()).toBe(0)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(h.pages()).toEqual([1])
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
      glance(deps(p, { ask: h.ask, lay: () => new Promise((f) => (typesetter = f)) }))
      p.show(1, 'left')
      await settled()
      h.all[0]?.refuse()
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

describe('what a page has to read as it stands (has)', () => {
  const seeing = async (
    ask: GlanceDeps['ask'],
    f: (v: {
      p: ReturnType<typeof pane>
      g: ReturnType<typeof glance>
      told: () => unknown[]
      after(ms: number): Promise<unknown>
    }) => Promise<void>,
    o: Partial<GlanceDeps> = {},
  ) => {
    vi.useFakeTimers()
    try {
      const p = pane()
      p.view(1)
      const told: unknown[] = []
      let on: ReturnType<typeof glance> | null = null
      const g = glance(deps(p, { ask, lay: async () => answered, changed: () => told.push(on?.has(1)), ...o }))
      on = g
      await f({ p, g, told: () => told.splice(0), after: (ms) => vi.advanceTimersByTimeAsync(ms) })
    } finally {
      vi.useRealTimers()
    }
  }
  const rowsOf: GlanceDeps['ask'] = async (units) =>
    units.map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }) as never)

  it('says a page’s translation comes until it is drawn, then that it is there, and tells each as it is so', () =>
    seeing(rowsOf, async ({ p, g, told, after }) => {
      expect(g.has(1)).toBe('soon')
      p.show(1, 'left')
      expect(g.has(1)).toBe('soon')
      told()
      await after(0)
      expect([g.has(1), told()]).toEqual(['quick', ['quick']])
      // (a page not come to yet)
      expect(g.has(2)).toBe('soon')
    }))

  it('says when a page is asked again where that is a minute on or more, by the clock on the wall; a shorter wait, one of a refusal or of the network, is one that comes; one refused for the visit has nothing to come', async () => {
    const from = Date.now()
    for (const [no, said] of [
      [{ afterMs: 3_600_000 }, 3_600_000],
      [{ afterMs: 60_000 }, 'soon'],
      [{}, 'soon'],
      [{ afterMs: null }, 'none'],
    ] as const)
      await seeing(
        async () => {
          throw Object.assign(new Error('no'), no)
        },
        async ({ p, g, told, after }) => {
          p.show(1, 'left')
          await after(0)
          const has = g.has(1)
          expect(typeof said === 'number' ? Math.abs((has as number) - from - said) < 5_000 : has).toBe(
            typeof said === 'number' ? true : said,
          )
          // (the same word each time it is asked: a moment, no distance)
          if (typeof said === 'number') {
            await after(1_000)
            expect(g.has(1)).toBe(has)
            expect(told().at(-1)).toBe(has)
          }
        },
      )
  })

  it('says the moment the host’s server names, where it names one: its own instant, whatever the way there and this clock make of the wait', async () => {
    const at = Date.UTC(2027, 0, 2)
    for (const ask of [
      async (units: readonly { id: string }[]) => ({
        rows: [],
        left: units.map((_, unit) => ({ unit, afterMs: 3_600_000, at })),
      }),
      async () => {
        throw Object.assign(new Error('no'), { afterMs: 3_600_000, at })
      },
    ])
      await seeing(ask as never, async ({ p, g, after }) => {
        p.show(1, 'left')
        await after(0)
        expect(g.has(1)).toBe(at)
      })
  })

  it('says a page has its translation where the most of its words have, whatever becomes of the rest; not where a line it shares with another page is all of it', async () => {
    Object.assign(read, { second: true })
    try {
      for (const [not, ms, said] of [
        ['u2', 3_600_000, 'quick'],
        ['u2', null, 'quick'],
        ['u1', 3_600_000, 'time'],
        ['u1', null, 'none'],
      ] as const)
        await seeing(
          async (units) => ({
            rows: units
              .filter((u) => u.id !== not)
              .map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }) as never),
            left: ms === null ? [] : leaves(units, { [not]: ms }),
          }),
          async ({ p, g, after }) => {
            read.long = true
            p.show(1, 'left')
            await after(0)
            expect(p.over(1)).toHaveLength(1)
            const has = g.has(1)
            expect(typeof has === 'number' ? 'time' : has).toBe(said)
          },
        )
    } finally {
      Object.assign(read, { second: false, long: false })
    }
  })

  it('says of a page with nothing to translate that it is what it is to be: its lines what the reader leaves the original’s, or none beside a page that has some; a paper read so far with no line at all is a scan', async () => {
    Object.assign(read, { of: ['reference'] })
    try {
      await seeing(
        rowsOf,
        async ({ p, g, after }) => {
          p.show(1, 'left')
          await after(0)
          expect(g.has(1)).toBe('kept')
        },
        { classes: () => ({ references: false }) as never },
      )
      read.of = []
      read.blank = [1, 2]
      await seeing(rowsOf, async ({ p, g, after }) => {
        p.show(1, 'left')
        await after(0)
        expect(g.has(1)).toBe('scan')
        p.view(3)
        p.show(3, 'left')
        await after(0)
        expect([g.has(1), g.has(3)]).toEqual(['kept', 'quick'])
      })
    } finally {
      Object.assign(read, { of: [], blank: [] })
    }
  })

  it('says a page has nothing to come where its answer has no translation, where it cannot be read, and while its glance cannot be drawn', async () => {
    await seeing(
      async () => [],
      async ({ p, g, after }) => {
        p.show(1, 'left')
        await after(0)
        expect(g.has(1)).toBe('none')
      },
    )
    read.lacks = 'face'
    await seeing(rowsOf, async ({ p, g, after }) => {
      p.show(1, 'left')
      await after(0)
      expect(g.has(1)).toBe('none')
      read.lacks = undefined
      p.show(1, 'left')
      await after(0)
      expect(g.has(1)).toBe('quick')
    })
    await seeing(rowsOf, async ({ p, g, after }) => {
      const drawn = document.createElement.bind(document)
      const spy = vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
        if (tag === 'canvas' && p.over(1).length === 0 && full) throw new Error('no room for a canvas')
        return drawn(tag)
      }) as never)
      let full = false
      p.show(1, 'left')
      full = true
      await after(0)
      expect([p.over(1).length, g.has(1)]).toEqual([0, 'none'])
      full = false
      p.show(1, 'original')
      await after(0)
      expect([p.over(1).length, g.has(1)]).toEqual([1, 'quick'])
      spy.mockRestore()
    })
  })

  it('lays a page again whose face did not come, a second on, then two, nothing asked again; and one with a face lost for now, once that comes', () => {
    let [late, lost, asks] = [2, true, 0]
    let come = () => {}
    const off = vi.fn()
    const wanted: (() => boolean)[] = []
    const faces = {
      ready: async () => {},
      classOf: () => 'f',
      lostIn: (f: () => unknown) => [f(), lost ? ['slice'] : []],
      heal: (_: string[], w: () => boolean) => void wanted.push(w),
      healed: (f: () => void) => {
        come = f
        return off
      },
    }
    /** the page's second block drawn once its face is there */
    const lays: Lay = (part, rows) => {
      const page = answered(part, rows)
      const faces = late > 0 ? [['f', 'x']] : []
      return { ...page, wait: { rows: [], faces }, members: page.members.slice(0, lost ? 1 : 2) } as unknown as Page
    }
    Object.assign(read, { second: true })
    return seeing(
      async (units, ...o) => {
        asks++
        return rowsOf(units, ...o)
      },
      async ({ p, g, after }) => {
        const text = () => p.over(1).at(-1)?.textContent?.trim()
        p.show(1, 'left')
        await after(0)
        expect([p.over(1).length, g.has(1)]).toEqual([0, 'soon'])
        late--
        await after(999)
        expect(late).toBe(1)
        await after(1)
        late--
        await after(1_999)
        expect(p.over(1)).toHaveLength(0)
        await after(1)
        expect([text(), g.has(1), asks]).toEqual(['u1', 'quick', 1])
        expect(wanted.at(-1)?.()).toBe(true)
        lost = false
        come()
        await after(0)
        expect([text(), g.has(1), asks]).toEqual(['u1 u2', 'quick', 1])
        g.dispose()
        expect(off).toHaveBeenCalledTimes(1)
      },
      { lay: async () => lays, served: { faces } as never },
    ).finally(() => Object.assign(read, { second: false }))
  })

  it('says a page made before in another language has none in this one until it has', () => {
    let lang = 'fr'
    return seeing(
      rowsOf,
      async ({ p, g, after }) => {
        p.show(1, 'left')
        await after(0)
        expect(g.has(1)).toBe('quick')
        lang = 'de'
        g.asked()
        expect([g.has(1), p.over(1).length]).toEqual(['soon', 1])
        await after(0)
        expect(g.has(1)).toBe('quick')
      },
      { lang: () => lang },
    )
  })
})

describe('a page asked for in another language', () => {
  /** page 1's two blocks (the first of many words) drawn in French, then German asked for: what its slot shows, its language and the blocks translated; what is said of
   *  it; and its asks */
  const german = async (
    f: (v: {
      h: ReturnType<typeof host>
      g: ReturnType<typeof glance>
      p: ReturnType<typeof pane>
      shown(): string
      asks(): string[]
      to(lang: string): Promise<unknown>
      after(ms: number): Promise<unknown>
    }) => Promise<void>,
  ) => {
    vi.useFakeTimers()
    Object.assign(read, { second: true, long: true })
    try {
      const p = pane(2)
      p.view(1)
      const h = host()
      const asks: string[] = []
      let lang = 'fr'
      const ask: GlanceDeps['ask'] = (units, n, to, signal) => {
        asks.push(`${to} ${units.map((u) => u.id).join(' ')}`)
        return h.ask(units, n, to, signal)
      }
      const g = glance(deps(p, { ask, lang: () => lang, lay: async () => answered }))
      const after = (ms: number) => vi.advanceTimersByTimeAsync(ms)
      const to = (next: string) => {
        lang = next
        g.asked()
        return after(0)
      }
      const shown = () =>
        p
          .over(1)
          .map((el) => `${el.querySelector('svg')?.getAttribute('lang')} ${el.textContent?.trim()}`)
          .join()
      p.show(1, 'left')
      await after(0)
      h.all[0]?.answer()
      await after(0)
      expect([shown(), g.has(1)]).toEqual(['fr u1 u2', 'quick'])
      await to('de')
      // (what stands stands until the first answer in the language asked for, and is no translation in it)
      expect([shown(), g.has(1), asks]).toEqual(['fr u1 u2', 'soon', ['fr u1 u2', 'de u1 u2']])
      await f({ h, g, p, shown, asks: () => asks.slice(2), to, after })
    } finally {
      Object.assign(read, { second: false, long: false })
      vi.useRealTimers()
    }
  }

  it.each([
    ['its answer has none', (h: ReturnType<typeof host>) => h.all[1]?.answer(['u1', 'u2'])],
    ['it is refused for the visit', (h: ReturnType<typeof host>) => h.all[1]?.refuse({ afterMs: null })],
  ])(
    'is arXiv’s again where no translation is to come (%s): the language before stands there no more, and it is said to have none, gone far and back too',
    (_, no) =>
      german(async ({ h, g, p, shown, asks, to, after }) => {
        no(h)
        await after(0)
        expect([shown(), g.has(1)]).toEqual(['', 'none'])
        p.view(2)
        p.gone(1)
        await after(100)
        p.view(1)
        p.show(1, 'left')
        await after(600_000)
        expect([shown(), g.has(1), asks()]).toEqual(['', 'none', []])
        // (back in the language it has: at once, nothing asked)
        await to('fr')
        expect([shown(), g.has(1), asks()]).toEqual(['fr u1 u2', 'quick', []])
      }),
  )

  it('shows what there is in it at once, and arXiv’s page where there is nothing yet: a part answered takes the place of a whole page in the language before', () =>
    german(async ({ h, g, shown, asks, after }) => {
      h.all[1]?.answer([], { u1: 7_200_000 })
      await after(0)
      expect([shown(), typeof g.has(1)]).toEqual(['de u2', 'number'])
      await after(7_199_999)
      expect(asks()).toEqual([])
      await after(1)
      expect(asks()).toEqual(['de u1'])
      h.all[2]?.answer()
      await after(0)
      expect([shown(), g.has(1)]).toEqual(['de u1 u2', 'quick'])
    }))

  it.each([
    ['an answer', (h: ReturnType<typeof host>) => h.all[1]?.answer([], { u1: 7_200_000, u2: 7_200_000 })],
    ['a refusal', (h: ReturnType<typeof host>) => h.all[1]?.refuse(busy(7_200_000))],
  ])(
    'keeps the language before while %s has nothing and names a time, which is what is said of it; it goes once nothing is to come',
    (_, later) =>
      german(async ({ h, g, shown, asks, to, after }) => {
        later(h)
        await after(0)
        const at = g.has(1)
        expect([shown(), typeof at]).toEqual(['fr u1 u2', 'number'])
        // (another language and back: told the same time, and not asked before it)
        await to('fr')
        expect([shown(), g.has(1)]).toEqual(['fr u1 u2', 'quick'])
        await to('de')
        expect([shown(), g.has(1), asks()]).toEqual(['fr u1 u2', at, []])
        await after(7_200_000)
        expect(asks()).toEqual(['de u1 u2'])
        h.all[2]?.answer(['u1', 'u2'])
        await after(0)
        expect([shown(), g.has(1)]).toEqual(['', 'none'])
      }),
  )
})

describe('the record of a page’s glance (note)', () => {
  /** the steps told, in their order; a page's comings into view and goings from it among them where `views` */
  const record = (views = false) => {
    const steps: string[] = []
    return {
      steps,
      note: (step: string) => void ((views || !/\.(in|out)\d$/.test(step)) && steps.push(step)),
      of: (n: number) => steps.filter((x) => x.startsWith(`p${n}.`)),
    }
  }
  it.each(['list', 'face'] as const)(
    'begins a page again that was let go as it was begun, its %s gone with it: it has its glance once it is drawn and has stayed again',
    async (lacks) => {
      const p = pane()
      const r = record()
      p.view(1)
      glance(deps(p, { note: r.note }))
      // (the reader's jump: the page is begun and gone far in one task, and is read after)
      read.lacks = lacks
      p.show(1, 'left')
      p.gone(1)
      await settled()
      expect(r.steps).toEqual(['p1.px.view', `p1.read.no${lacks}`])
      read.lacks = undefined
      p.show(1, 'left')
      await settled()
      expect(p.over(1)).toHaveLength(1)
    },
  )
  it.each(['list', 'face'] as const)(
    'reads a page whose %s is never there once a drawing and once a coming of its reader’s, never by itself, and says so in the record',
    async (lacks) => {
      const p = pane(2)
      const r = record()
      const reads = () => r.of(1).filter((x) => x === `p1.read.no${lacks}`).length
      read.lacks = lacks
      p.view(1)
      glance(deps(p, { note: r.note }))
      p.show(1, 'left')
      await settled()
      expect(reads()).toBe(1)
      // (the page stays, and time goes by)
      await new Promise((f) => setTimeout(f, 60))
      expect(reads()).toBe(1)
      p.show(1, 'left')
      await settled()
      expect(reads()).toBe(2)
      p.view(2)
      p.view(1)
      await settled()
      await new Promise((f) => setTimeout(f, 60))
      expect(reads()).toBe(3)
      expect(p.over(1)).toHaveLength(0)
    },
  )
  const refusal = (status: number, afterMs: number | null) =>
    Object.assign(new Error(`glance: ${status}`), { afterMs, status })
  it('tells each step of a page as it comes, with its counts and no word of the page: its pixels in the slot, its read, its ask and the rows answered, its faces, its lay, its first drawing', async () => {
    const p = pane()
    const r = record()
    p.view(1)
    glance(deps(p, { note: r.note }))
    expect(r.steps).toEqual([])
    p.show(1, 'left')
    expect(r.steps).toEqual(['p1.px.view'])
    await settled()
    expect(r.steps).toEqual([
      'p1.px.view',
      'p1.read.b1.u1',
      'p1.ask1.u1',
      'p1.ans1.ok1of1',
      'p1.faces',
      'p1.laid.m1.x0',
      'p1.shown.b1',
      'p1.ground',
    ])
    // (a page out of view when its pixels come is not begun, and nothing is said of it; come into view, with no drawing of
    // it then, it is; drawn again, it tells nothing again but what its drawing is)
    p.show(2, 'left')
    await settled()
    expect(r.of(2)).toEqual([])
    p.view(2)
    await settled()
    expect(r.of(2)).toEqual([
      'p2.px.view',
      'p2.read.b1.u1',
      'p2.ask1.u1',
      'p2.ans1.ok1of1',
      'p2.faces',
      'p2.laid.m1.x0',
      'p2.shown.b1',
      'p2.ground',
    ])
    const told = r.steps.length
    p.show(2, 'original')
    expect(r.steps).toHaveLength(told)
    expect(r.steps.join(' ')).not.toMatch(/line|page\.|texte/i)
  })

  it('says why a page drawn and in view is not begun: one with no original open; and nothing of a page drawn out of view, nor of one drawn while the glance is stopped', async () => {
    const p = pane(4)
    const r = record()
    let doc: object | null = FILE
    p.view(2, 3, 1)
    const g = glance(deps(p, { note: r.note, doc: () => doc as never }))
    p.show(4, 'left')
    g.run(false)
    p.show(2, 'left')
    doc = null
    g.run(true)
    p.show(3, 'left')
    await settled()
    expect([...new Set(r.steps)]).toEqual(['p2.skip.nodoc', 'p3.skip.nodoc'])
    expect(FILE.getPage).not.toHaveBeenCalled()
    // (and nothing said of a page whose pixels are not in its slot yet)
    p.pixels(false)
    p.show(1, 'left')
    expect(r.of(1)).toEqual([])
  })

  it('tells a refusal by the status the host gives it and when it is asked again, an answer that leaves rows out by its count, and when nothing more is asked of a page', async () => {
    vi.useFakeTimers()
    try {
      const p = pane()
      const r = record()
      const asks: ((e?: unknown) => void)[][] = []
      const ask: GlanceDeps['ask'] = (units) =>
        new Promise((f, no) => asks.push([() => f([{ id: units[0]?.id, ok: false, by: 'mt' } as never]), no]))
      glance(deps(p, { note: r.note, ask }))
      p.show(1, 'left')
      p.show(2, 'left')
      p.show(3, 'left')
      await vi.advanceTimersByTimeAsync(0)
      // (the first page refused for a while: the second is asked meanwhile, and the third. The first page's time comes, and
      // the third's, its own)
      asks[0]?.[1]?.(refusal(503, 1000))
      await vi.advanceTimersByTimeAsync(0)
      asks[1]?.[1]?.(refusal(413, null))
      await vi.advanceTimersByTimeAsync(0)
      asks[2]?.[1]?.(new Error('failed to fetch'))
      await vi.advanceTimersByTimeAsync(1000)
      asks[3]?.[1]?.(refusal(503, 1000))
      await vi.advanceTimersByTimeAsync(0)
      expect(asks).toHaveLength(5)
      asks[4]?.[0]?.()
      await vi.advanceTimersByTimeAsync(2000)
      asks[5]?.[0]?.()
      await vi.advanceTimersByTimeAsync(0)
      // (refused twice in a row: two seconds, whatever less is said)
      expect(r.of(1).filter((x) => /ask|err|ans/.test(x))).toEqual([
        'p1.ask1.u1',
        'p1.err1.s503.after1000',
        'p1.ask2.u1',
        'p1.err2.s503.after2000',
        'p1.ask3.u1',
        'p1.ans3.ok0of1',
      ])
      // (page 2: refused for good; page 3: the network's failure, then a row that is no translation)
      expect(r.of(2).filter((x) => /ask|err|ans/.test(x))).toEqual(['p2.ask1.u1', 'p2.err1.s413.never'])
      const asked = r.of(3).filter((x) => /ask|err|ans/.test(x))
      expect(asked).toEqual(['p3.ask1.u1', 'p3.err1.net.after1000', 'p3.ask2.u1', 'p3.ans2.ok0of1'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('tells an ask no answer came to in time as a timeout, and no ask of a page read again whose blocks are answered already', async () => {
    vi.useFakeTimers()
    try {
      const p = pane()
      const r = record()
      let calls = 0
      const ask: GlanceDeps['ask'] = (units, _n, _lang, signal) =>
        new Promise((f, no) => {
          if (++calls > 1) return f(units.map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }) as never))
          signal.addEventListener('abort', () => no(signal.reason))
        })
      const other = fileOf('b')
      let doc = FILE
      glance(deps(p, { note: r.note, ask, doc: () => doc as never }))
      p.show(1, 'left')
      await vi.advanceTimersByTimeAsync(20_000)
      expect(r.of(1).slice(2)).toEqual(['p1.ask1.u1', 'p1.err1.timeout.after1000'])
      await vi.advanceTimersByTimeAsync(1_000)
      // (read once: nothing of it is begun again but its ask)
      expect(r.of(1).slice(4)).toEqual([
        'p1.ask2.u1',
        'p1.ans2.ok1of1',
        'p1.faces',
        'p1.laid.m1.x0',
        'p1.shown.b1',
        'p1.ground',
      ])
      // (the same file opened again: its page read anew, its one unit answered already)
      r.steps.length = 0
      doc = other
      p.gone(1)
      p.show(1, 'left')
      await vi.advanceTimersByTimeAsync(0)
      expect(r.steps).toEqual(['p1.px.view', 'p1.read.b1.u1', 'p1.faces', 'p1.laid.m1.x0', 'p1.shown.b1', 'p1.ground'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('says what kept a page read from being drawn: nothing read of it, the glance stopped as it was laid, its faces not all in, no block laid, every block taken out by its check, its page’s canvas of no pixels', async () => {
    let stop = () => {}
    const steps = async (o: Partial<GlanceDeps>, before = (_p: ReturnType<typeof pane>) => {}) => {
      const p = pane()
      const r = record()
      before(p)
      const g = glance(deps(p, { note: r.note, ...o }))
      stop = () => g.run(false)
      p.show(1, 'left')
      await settled()
      return r.steps.slice(1)
    }
    const waits: Lay = (part, rows) => ({ ...lay(part, rows), wait: { rows: [], faces: [['400 100px f', 'texte']] } })
    const none: Lay = (part) => ({ page: part.page, wait: { rows: [], faces: [] }, members: [], links: [] }) as never
    expect((await steps({ lay: async () => waits })).slice(-2)).toEqual(['p1.faces', 'p1.nolay.faces1'])
    expect((await steps({ lay: async () => none })).slice(-2)).toEqual(['p1.faces', 'p1.nolay.none.x0'])
    const late: Lay = (part, rows) => {
      if ((rows.get('u1') as { by?: string } | undefined)?.by === 'mt') stop()
      return lay(part, rows)
    }
    expect((await steps({ lay: async () => late })).slice(-2)).toEqual(['p1.faces', 'p1.nolay.stopped'])
    const bare = await steps({}, (p) => {
      const { pixels } = p.stack
      p.stack.pixels = (n) => pixels(n) && Object.assign(document.createElement('canvas'), { width: 0 })
    })
    expect(bare.slice(-2)).toEqual(['p1.laid.m1.x0', 'p1.draw.nopixels'])
    read.name = true
    expect(await steps({})).toEqual(['p1.read.b1.u0', 'p1.faces', 'p1.laid.m1.x0', 'p1.shown.b1', 'p1.ground'])
  })

  it('tells a page whose check takes every block out as laid with none, by how many it took out', async () => {
    const p = pane()
    const r = record()
    // (its one block's translation laid a hundred points under its own line, on a line of the page of no block)
    read.beside = [600]
    const low: Lay = (part, rows) => {
      const page = lay(part, rows)
      return {
        ...page,
        members: page.members.map((m) => ({ ...m, lines: m.lines.map((l) => [600, l[1], l[2], l[3]]) })),
      } as Page
    }
    glance(deps(p, { note: r.note, lay: async () => low }))
    p.show(1, 'left')
    await settled()
    expect([r.steps.slice(-2), p.over(1).length]).toEqual([['p1.faces', 'p1.nolay.none.x1'], 0])
  })

  it('tells the page of the layer shown in a slot, glanced or not, and no other content shown there', async () => {
    const p = pane()
    const r = record()
    glance(deps(p, { note: r.note }))
    p.tell('shown', { n: 2, key: 'left' })
    p.tell('shown', { n: 2, key: 'original' })
    expect(r.steps).toEqual([])
    p.tell('shown', { n: 2, key: 'laid:7' })
    p.tell('drawn', { n: 3, key: 'laid:8' })
    expect(r.steps).toEqual(['p2.final'])
  })

  it('tells a page’s slot in view as the glance begins, then come into view and gone from it, the first three times: a page past the first ones too, and no going before a coming', async () => {
    const p = pane(4)
    const r = record(true)
    p.view(1)
    glance(deps(p, { note: r.note }))
    expect(r.steps).toEqual(['p1.in1'])
    r.steps.length = 0
    p.view(1, 3)
    p.view(1)
    expect(r.steps).toEqual(['p3.in1', 'p3.out1'])
    r.steps.length = 0
    for (let i = 0; i < 4; i++) {
      p.view(2)
      p.view()
    }
    expect(r.steps.filter((x) => !x.startsWith('p1.'))).toEqual([
      'p2.in1',
      'p2.out1',
      'p2.in2',
      'p2.out2',
      'p2.in3',
      'p2.out3',
    ])
    // (a going with no coming before it: nothing)
    r.steps.length = 0
    p.tell('view', { n: 4, on: false })
    expect(r.steps).toEqual([])
    p.view(4)
    expect(r.steps).toEqual(['p4.in1'])
  })

  it('tells an answer in part by what it left, and for how long: the first of them', async () => {
    vi.useFakeTimers()
    read.second = true
    try {
      const p = pane()
      const r = record()
      const h = host()
      glance(deps(p, { note: r.note, ask: h.ask }))
      p.view(1)
      p.show(1, 'left')
      await vi.advanceTimersByTimeAsync(0)
      h.all[0]?.answer([], { u1: 90_000, u2: 60_000 })
      await vi.advanceTimersByTimeAsync(0)
      expect(r.of(1).filter((x) => /ask|err|ans/.test(x))).toEqual(['p1.ask1.u2', 'p1.ans1.ok0of2.left2.after60000'])
    } finally {
      read.second = false
      vi.useRealTimers()
    }
  })

  it('lets go of all it listens to with its end, a note given or none', async () => {
    for (const o of [{}, { note: record().note }]) {
      const p = pane()
      const g = glance(deps(p, o))
      p.show(1, 'left')
      await settled()
      expect(p.heard).not.toEqual([])
      g.dispose()
      expect(p.heard).toEqual([])
    }
  })
})
