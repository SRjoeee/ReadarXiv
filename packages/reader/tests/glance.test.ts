// The glance as its slot's cover (glance/glance.ts): what it offers the stack when asked, and what it asks of the host. When a
// cover comes, stands and goes is the stack's one rule (stack.ts `coverOf`, held by stack.test.ts: it gives way, fading, to its
// final page alone, comes back where that is taken back, goes with the page far); the pane here stands in for it at its
// simplest: over arXiv's page with its pixels (the contents `left`, the left pane's copy, and `original`, the page's own view)
// the cover its owner names is made once and kept, and it is taken off at once over anything else (`laid:<tick>`, a page of
// the layer) or where its owner names none. The page's read is a block of one line, its lay a line of text.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Lay, Page } from '../src/compose/page.ts'
import { createServed } from '../src/compose/served.ts'
import { ATTRIBUTE, decidedFor } from '../src/compose/text-rendering.ts'
import { type GlanceDeps, glance as glanceOf } from '../src/glance/glance.ts'
import type { Prefs } from '../src/prefs.ts'
import type { Stack } from '../src/stack/stack.ts'
import { READER_CSS as SHEET } from '../src/styles.ts'

/** what the page's read gives: a block of one line, a unit of the page's own (`unit` and the page's number its id: another
 *  file's page is another unit); or, where the test says, a name alone (no unit); `more`: the baselines of its lines after the
 *  first; `formula`: with an element, whose ink this is; `second`: a second block under it; `lacks`: what of the page's
 *  drawing was not there to read its letters' places off; `beside`: the baselines of lines of the page that are of no block.
 *  Every line as wide as another, of 10 pt, its ink 2.2 under its baseline and 6.9 over it */
const read = vi.hoisted(() => ({
  name: false,
  more: [] as number[],
  formula: undefined as number[] | undefined,
  second: false,
  unit: 'u',
  lacks: undefined as 'list' | 'face' | undefined,
  beside: [] as number[],
  of: [] as string[],
}))
const line = (base: number) => {
  const ink = [72, base - 2.2, 300, base + 6.9]
  return { runs: [{ ink, at: [{ ink }] }], ink, x0: 72, x1: 300, base, size: 10 }
}
vi.mock('../src/glance/read.ts', async (real) => ({
  ...(await real<object>()),
  blocksOfPage: (page: { pageNumber?: number }) => ({
    blocks: [
      {
        ...(read.name
          ? { name: 'abstract' }
          : {
              unit: {
                id: `${read.unit}${page.pageNumber ?? 1}`,
                kind: 'para',
                content: [{ t: 'text', s: 'A line of the page.' }],
              },
            }),
        lines: [700, ...read.more].map(line),
        of: read.of,
        els: read.formula ? [['e1', { kind: 'other', ink: [[1, ...read.formula, 700]] }]] : [],
      },
      ...(read.second
        ? [
            {
              unit: { id: 'u2', kind: 'para', content: [{ t: 'text', s: 'Another line of it.' }] },
              lines: [line(400)],
              els: [],
              of: [],
            },
          ]
        : []),
    ],
    lacks: read.lacks,
    lines: read.beside.map(line),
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

/** a pane of `pages` slots, each showing the content the test says, its cover the stack's rule at its simplest */
function pane(pages = 3) {
  const slots = Array.from({ length: pages }, () => document.createElement('div'))
  const keys = new Map<number, string>()
  const viewport = {
    viewBox: [0, 0, 612, 792],
    rotation: 0,
    width: 612,
    convertToViewportPoint: (x: number, y: number) => [x, 792 - y],
  }
  /** whether the pixels of the page a slot shows are in it (a test takes them out: the page being drawn again) */
  let pixels = true
  function cover(n: number) {
    const slot = slots[n - 1] as HTMLElement
    const key = keys.get(n)
    const make = key === 'left' || key === 'original' ? stack.coverOf?.(n, pixels) : null
    const has = slot.querySelector('[data-axt-glance]')
    if (has && !make) has.remove()
    const canvas = slot.querySelector<HTMLCanvasElement>('.axt-slot-view canvas')
    const el = !has && pixels && canvas && make ? make(canvas, viewport as never) : null
    if (el) slot.prepend(el)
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
    cover(n)
  }
  /** slot n's drawing let go (its page far), its cover with it: the stack's release */
  function gone(n: number) {
    keys.delete(n)
    ;(slots[n - 1] as HTMLElement).replaceChildren()
  }
  /** the pages in view, the one the reader is at first (null: every page, a pane tall enough for them all, the reader
   *  at the first) */
  let view: number[] | null = null
  const inView = (n: number) => !view || view.includes(n)
  /** the page the reader is at where the pages in view are not told yet (a pane back on screen at another place) */
  let at: number | null = null
  /** each asking of the covers alone (`covers`: the page, 0 for every page), and how often a slot's content was asked
   *  again (`refresh`, which may give up a drawing on its way: no asking of the glance's) */
  const judged: number[] = []
  let refreshed = 0
  /** who listens to the stack's events (the glance's record alone: none without it), told when the test says */
  const heard: [string, (e: object) => void][] = []
  const tell = (type: string, e: object) => {
    for (const [t, f] of [...heard]) if (t === type) f(e)
  }
  const stack = {
    pages,
    inView,
    main: () => at ?? (view ? (view[0] ?? 0) : 1),
    stands: (n: number) => (at === null ? inView(n) : n === at),
    page: (n: number) => slots[n - 1] ?? null,
    viewport: () => viewport,
    coverOf: null,
    covers: (n?: number) => {
      judged.push(n ?? 0)
      for (let m = 1; m <= pages; m++) if (!n || m === n) cover(m)
    },
    refresh: () => void refreshed++,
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
    refreshed: () => refreshed,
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
  }
}

/** the original open: a document of a file (PDF.js's fingerprint of it `id`), each page of it asked for told */
const fileOf = (id: string) => ({ fingerprints: [id, null], getPage: vi.fn(async (n: number) => ({ pageNumber: n })) })
const FILE = fileOf('a')
/** the fades of the test, each ended when the test says */
let fades: (() => void)[] = []
const deps = (p: ReturnType<typeof pane>, o: Partial<GlanceDeps> = {}): GlanceDeps => ({
  root: document.createElement('div'),
  stack: p.stack,
  doc: () => FILE as never,
  ops: {} as never,
  served: { faces: { ready: async () => {}, classOf: () => 'f' } } as never,
  lay: Promise.resolve(lay),
  ask: async (units) => units.map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }) as never),
  lang: () => 'fr',
  classes: () => null,
  // (no stay asked of a page in view, but in the tests of the stay itself)
  stayMs: 0,
  ...o,
})
/** a visit's glance, going on from its coming, as where its three conditions hold then (reader.ts `glanceMay`) */
const glance = (d: GlanceDeps) => {
  const g = glanceOf(d)
  g.run(true)
  return g
}
/** every task queued so far run */
const settled = () => new Promise((f) => setTimeout(f))

beforeEach(() => {
  read.name = read.second = false
  read.formula = undefined
  read.lacks = undefined
  read.beside = []
  read.more = []
  read.unit = 'u'
  FILE.getPage.mockClear()
  fades = []
  Element.prototype.animate = (() => ({ finished: new Promise<void>((f) => fades.push(f)) })) as never
})

describe('a page’s glance, its slot’s cover', () => {
  it('comes over arXiv’s page once the pane has drawn it, in one fade, and is told a turn after the stack is given it: nothing of its own is asked from within the stack’s task', async () => {
    const p = pane()
    const told: number[] = []
    /** what was told by the end of the task the stack put each cover in place */
    const within: number[][] = []
    const covers = p.stack.covers
    p.stack.covers = (n) => {
      covers(n)
      within.push([...told])
    }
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
    expect(fades).toHaveLength(1)
    // (an overlay of its slot as the final page's is, over the page's own layers; its frame the slot's at any zoom: stated in
    // the slot's own scale, never in pixels)
    const el = p.over(1)[0] as HTMLElement
    expect([el.className, el.style.zIndex]).toEqual(['axt-over', '1'])
    expect(SHEET).toMatch(/\.axt-over \{[^}]*position: absolute/)
    expect(el.style.getPropertyValue('--axt-frame-w')).toBe('calc(var(--total-scale-factor) * 612px)')
  })

  /** the white boxes of the first page's glance, from the page's top (its height 792) */
  const covers = async () => {
    const p = pane()
    glance(deps(p))
    p.show(1, 'left')
    await settled()
    const svg = p.over(1)[0]?.querySelector('svg')
    const white = svg?.firstElementChild
    expect([white?.tagName.toLowerCase(), white?.getAttribute('fill')]).toEqual(['path', '#fff'])
    expect(svg?.querySelectorAll('path')).toHaveLength(1)
    const boxes = (white?.getAttribute('d') ?? '').split('Z').slice(0, -1)
    return boxes.map((d) => (d.match(/-?[\d.]+/g) ?? []).slice(0, 4).map(Number))
  }
  const close = (...box: number[]) => box.map((v) => expect.closeTo(v))

  it('covers the blocks’ originals in white under every translation: one path, first in the drawing, of their lines’ ink, each down to the next, and their formulas’, a hair wider', async () => {
    read.more = [688]
    read.formula = [100, 690, 150, 712]
    expect(await covers()).toEqual([
      // (72..300 across; its ink from 706.9 down to the next line's, at 694.9)
      close(71.3, 792 - 706.9 - 0.7, 300.7, 792 - 694.9 + 0.7),
      close(71.3, 792 - 694.9 - 0.7, 300.7, 792 - 685.8 + 0.7),
      close(99.3, 792 - 712 - 0.7, 150.7, 792 - 690 + 0.7),
    ])
  })

  it('covers no ink of a line that stays the original’s: wider half way to it at the most, and never less than its own ink', async () => {
    const cover = async (...beside: number[]) => {
      read.beside = beside
      return (await covers())[0]
    }
    const [top, foot] = [792 - 706.9, 792 - 697.8]
    // (a line apart from it on either side binds nothing)
    expect(await cover(712, 688)).toEqual(close(71.3, top - 0.7, 300.7, foot + 0.7))
    // (lines set close: 0.9 of a point free on either side)
    expect(await cover(710, 690)).toEqual(close(71.3, top - 0.45, 300.7, foot + 0.45))
    expect(await cover(708, 692)).toEqual(close(71.3, top, 300.7, foot))
  })

  it('is not drawn over a page turned, nor over a canvas of no pixels, and its check reads nothing of either: drawn whole, in its one fade, once the page’s pixels are there', async () => {
    const p = pane(2)
    glance(deps(p))
    p.viewport.rotation = 90
    p.show(1, 'left')
    await settled()
    expect(p.over(1)).toHaveLength(0)
    p.viewport.rotation = 0
    p.stack.covers(1)
    expect(p.over(1)).toHaveLength(1)
    // (page 2's canvas let go under it while it is read)
    p.show(2, 'left')
    const canvas = p.slot(2).querySelector('.axt-slot-view canvas') as HTMLCanvasElement
    canvas.width = 0
    await settled()
    expect(p.over(2)).toHaveLength(0)
    canvas.width = 612
    p.stack.covers(2)
    expect(p.over(2)[0]?.textContent).toBe('texte')
    expect(fades).toHaveLength(2)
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

  it('reads nothing of a page before its pixels are in its slot, and names no cover before the page is laid', async () => {
    const p = pane()
    const ask = vi.fn(deps(p).ask)
    p.pixels(false)
    p.show(1, 'left')
    glance(deps(p, { ask }))
    await settled()
    expect(ask).not.toHaveBeenCalled()
    expect(p.stack.coverOf?.(1, false)).toBeNull()
    p.pixels(true)
    p.show(1, 'left')
    expect(p.stack.coverOf?.(1, true)).toBeNull()
    await settled()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(p.over(1)).toHaveLength(1)
  })

  it('names the same page at each asking after: drawn again as it was first drawn, the blocks its check took out then left out, with no fade and nothing told again; named still while its page is drawn again', async () => {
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
        lay: Promise.resolve(((part, rows) => {
          lays++
          return lay(part, rows)
        }) as Lay),
      }),
    )
    p.show(1, 'left')
    await settled()
    const first = p.over(1)[0]
    const once = [[...asks], lays, FILE.getPage.mock.calls.length]
    expect(once[0]).toEqual([1])
    // (its final page in place, then taken back: the stack asks for it again, over the pixels of then)
    p.show(1, 'laid:7')
    expect(p.over(1)).toHaveLength(0)
    // (the self-check reads the page's pixels through a context of its own: asked once a page, at its first drawing)
    const contexts = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    p.show(1, 'original')
    expect(p.over(1)).toHaveLength(1)
    expect(p.over(1)[0]).not.toBe(first)
    expect(p.over(1)[0]?.textContent).toBe('texte')
    expect(
      contexts.mock.calls.filter(([, o]) => (o as { willReadFrequently?: boolean } | undefined)?.willReadFrequently),
    ).toEqual([])
    contexts.mockRestore()
    expect([told, fades.length]).toEqual([[1], 1])
    expect(p.stack.coverOf?.(1, false)).not.toBeNull()
    // (and where its slot's drawing went with the page far, back with it: the page it laid, in the task the stack asks. Nothing
    // read of the file, asked of the host or laid again, at that asking or after it)
    p.gone(1)
    expect(p.over(1)).toHaveLength(0)
    p.show(1, 'left')
    expect(p.over(1)[0]?.textContent).toBe('texte')
    await settled()
    expect([[...asks], lays, FILE.getPage.mock.calls.length]).toEqual(once)
  })

  /** the page dark from 150 to 300 from its top while `dark` (under the translation `low` lays, and under no line of the
   *  page's own), or of the grey `ground` tells for a height; the reads of its own canvas counted, a copy's aside */
  function inked(ground?: (y: number) => number) {
    const page = { dark: true, reads: 0, restore: () => spy.mockRestore() }
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return {
        drawImage() {},
        getImageData: (_x: number, y: number, w: number, h: number) => {
          if (this.parentElement) page.reads++
          const grey = (row: number) => (ground ? ground(row) : page.dark && row > 150 && row < 300 ? 0 : 255)
          return { data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => grey(y + Math.floor(i / 4 / w))) }
        },
      } as never
    })
    return page
  }
  /** the first block's translation laid a hundred points under its own line: over ink no cover of the block stands on; a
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

  it('leaves out a block its check takes out (its translation would stand over ink of the page that still shows), at its first drawing and at each one after, whatever the pixels then: the blocks that stand are drawn, read once', async () => {
    read.second = true
    const p = pane()
    const page = inked()
    const told: number[] = []
    glance(deps(p, { lay: Promise.resolve(low), told: (n) => told.push(n) }))
    p.show(1, 'left')
    await settled()
    expect(p.over(1)).toHaveLength(1)
    expect(p.over(1)[0]?.textContent).toBe('suite')
    expect([told, fades.length]).toEqual([[1], 1])
    const reads = page.reads
    page.dark = false
    p.show(1, 'laid:1')
    p.show(1, 'original')
    expect(p.over(1)).toHaveLength(1)
    expect(p.over(1)[0]?.textContent).toBe('suite')
    expect(page.reads).toBe(reads)
    page.restore()
  })

  it("reads the canvas of a page once, however many words and lines its check looks at: it may be the GPU's, which each read waits for", async () => {
    Object.assign(read, { second: true, more: [688, 676] })
    const p = pane()
    const page = inked(() => 255)
    glance(deps(p, { lay: Promise.resolve(lay) }))
    p.show(1, 'left')
    await settled()
    page.restore()
    expect(p.over(1)).toHaveLength(1)
    expect(page.reads).toBe(1)
  })

  it('leaves the original where it stands on a ground that is not white, which its cover would show as a white patch: the whole block, though one line of it alone does', async () => {
    Object.assign(read, { second: true, more: [688, 676] })
    /** what stands of the page's two blocks, the page of this grey at each height, from its top */
    const drawn = async (grey: number | ((row: number) => number), from = 0, to = 0) => {
      const page = inked((y) => (typeof grey === 'function' ? grey(y) : y > from && y < to ? grey : 255))
      const p = pane()
      const both: Lay = (part, rows) => {
        const { members, ...page } = lay(part, rows)
        const [m] = members
        const second = [[400, 72, 300, [{ s: 'suite', face: '400 100px f', size: 10, x: 72 }]]]
        return { ...page, members: [m, { ...m, ord: 1, lines: second }] } as unknown as Page
      }
      glance(deps(p, { lay: Promise.resolve(both) }))
      p.show(1, 'left')
      await settled()
      page.restore()
      return p.over(1)[0]?.textContent
    }
    expect(await drawn(255, 0, 0)).toBe('textesuite')
    expect(await drawn(240, 60, 130)).toBe('suite')
    // (the last of the first block's three lines, its ink from 109.1 down)
    expect(await drawn(240, 104, 130)).toBe('suite')
    expect(await drawn(240, 300, 500)).toBe('texte')
    // (white letters on a colour, a bar of white through the line's middle: a column is its ground at both its ends)
    expect(await drawn((row) => (row > 80 && row < 96 && Math.abs(row - 90) > 3 ? 60 : 255))).toBe('suite')
    // (a table's rule over its letters, or under them, is no ground; nor is white as a scan or a picture's edge has it)
    expect(await drawn(0, 83, 86)).toBe('textesuite')
    expect(await drawn(0, 92, 96)).toBe('textesuite')
    expect(await drawn(250, 60, 130)).toBe('textesuite')
  })

  it('covers a line on white whose ink ends partway through a pixel at its head and at its foot, on a screen of one pixel a point: the grey of the letters’ own edges is no ground', async () => {
    // (the block's second line: its ink from 97.6 to 106.7 from the page's top, the pixels 97 and 106 part ink, part paper)
    read.more = [687.5]
    const page = inked((row) => (row === 97 || row === 106 ? 200 : row > 97 && row < 106 ? 90 : 255))
    const p = pane()
    glance(deps(p))
    p.show(1, 'left')
    await settled()
    page.restore()
    expect(p.over(1)[0]?.textContent).toBe('texte')
  })

  it('leaves the original where the ink of a line that stays the original’s stands in a line’s own box: no white could cover the one and leave the other whole', async () => {
    const page = inked(() => 255)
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
    page.restore()
  })

  it('is no cover at all where its check takes every block out: nothing put over the page, no fade, no canvas made, nothing told of a translation to read; and none at any asking after, its check not run again', async () => {
    const p = pane()
    const page = inked()
    const told: number[] = []
    const made = vi.spyOn(document, 'createElement')
    glance(deps(p, { lay: Promise.resolve(low), told: (n) => told.push(n) }))
    p.show(1, 'left')
    await settled()
    expect(p.over(1)).toHaveLength(0)
    expect(p.slot(1).querySelector('.axt-over, .axt-crops')).toBeNull()
    expect([told, fades.length]).toEqual([[], 0])
    expect(page.reads).toBeGreaterThan(0)
    // (asked again, over other pixels: the check's word of the page kept, nothing made)
    const reads = page.reads
    page.dark = false
    p.stack.covers(1)
    p.show(1, 'original')
    await settled()
    expect(p.over(1)).toHaveLength(0)
    expect(page.reads).toBe(reads)
    // (nothing of a glance made at either asking: no overlay, no canvas for its crops)
    expect(made.mock.results.filter((r) => /axt-(over|crops)/.test((r.value as Element).className))).toEqual([])
    expect([told, fades.length]).toEqual([[], 0])
    made.mockRestore()
    page.restore()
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
    p.stack.covers(2)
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
      glance(deps(p, { doc: () => file as never, told: (n) => told.push(n) }))
      // (the page laid while its slot's page is turned: nothing drawn yet)
      p.viewport.rotation = 90
      p.show(1, 'left')
      await settled()
      expect([p.over(1).length, told]).toEqual([0, []])
      p.viewport.rotation = 0
      // (drawn, and the original gone before the turn after)
      p.show(1, 'left')
      expect(p.over(1)).toHaveLength(1)
      file = next()
      await settled()
      expect(told).toEqual([])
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

  it('checks each of its three pages by that page’s own pixels: a page all ink has no glance, the pages beside it theirs', async () => {
    const p = pane()
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      const fill = this.dataset.ink ? 0 : 255
      return {
        drawImage() {},
        getImageData: (_x: number, _y: number, w: number, h: number) => ({
          data: new Uint8ClampedArray(w * h * 4).fill(fill),
        }),
      } as never
    })
    const told: number[] = []
    const g = glance(deps(p, { lay: Promise.resolve(low), told: (n) => told.push(n) }))
    for (const n of [1, 2, 3]) p.show(n, 'left')
    ;(p.slot(2).querySelector('canvas') as HTMLCanvasElement).dataset.ink = '1'
    await settled()
    expect([1, 2, 3].map((n) => p.over(n).length)).toEqual([1, 0, 1])
    for (const n of [2, 3]) {
      p.moved(n)
      g.run(true)
    }
    await settled()
    expect(told).toEqual([1, 3])
    spy.mockRestore()
  })

  it('cuts a formula from where the page’s own drawing has it to where its item is laid, in the canvas’s pixels and at the item’s scale, onto a canvas of the slot’s own size; an item cut from another page is left out', async () => {
    const p = pane()
    const drawn: number[][] = []
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () =>
        ({
          drawImage: (_src: unknown, ...at: number[]) => void drawn.push(at),
          getImageData: (_x: number, _y: number, w: number, h: number) => ({
            data: new Uint8ClampedArray(w * h * 4).fill(255),
          }),
        }) as never,
    )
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
    glance(deps(p, { lay: Promise.resolve(formulas) }))
    p.show(1, 'left')
    // (the slot's canvas at two pixels a point, taller than wide)
    Object.assign(p.slot(1).querySelector('canvas') as HTMLCanvasElement, { width: 1224, height: 1584 })
    await settled()
    const crops = p.over(1)[0]?.querySelector<HTMLCanvasElement>('canvas.axt-crops')
    expect([crops?.width, crops?.height]).toEqual([1224, 1584])
    // (from the box 100..200 by 640..660 of the page, y up: 200 by 40 pixels at (200, 264); to x 72 → 150 and the line's
    // baseline less the formula's own rise at half size: 100 by 20 pixels at (300, 169))
    expect(drawn).toEqual([[200, 264, 200, 40, 300, 169, 100, 20]])
    spy.mockRestore()
  })

  it('lays one formula’s picture on another’s and neither’s white wipes the other’s ink, where two lines set close have one each', async () => {
    const p = pane()
    /** how each picture is laid on what is there */
    const laid: unknown[] = []
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      const cx = {
        globalCompositeOperation: 'source-over',
        drawImage: () => void laid.push(cx.globalCompositeOperation),
        getImageData: (_x: number, _y: number, w: number, h: number) => ({
          data: new Uint8ClampedArray(w * h * 4).fill(255),
        }),
      }
      return cx as never
    })
    const two: Lay = (part, rows) => {
      const page = lay(part, rows)
      const item = { src: [1, 100, 640, 200, 660, 645], x: 150, k: 1 }
      const lines = [700, 690].map((y) => [y, 72, 300, [item]])
      return { ...page, members: [{ ...page.members[0], lines }] } as unknown as Page
    }
    glance(deps(p, { lay: Promise.resolve(two) }))
    p.show(1, 'left')
    await settled()
    // (the darker of the two at each point)
    expect(laid).toEqual(['darken', 'darken'])
    spy.mockRestore()
  })

  it('takes nothing from a page of the opening before whose read ends late, after the document open now has its own page drawn: no ask for the other file’s blocks, the page drawn left as it is', async () => {
    const p = pane()
    /** the first file's page 1, read when the test says */
    let late: () => void = () => {}
    const first = {
      fingerprints: ['a', null],
      getPage: (n: number) => new Promise((f) => (late = () => f({ pageNumber: n }))),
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
      getPage: (n: number) => new Promise((f) => (late = () => f({ pageNumber: n }))),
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
    p.stack.covers(1)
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
    expect(p.stack.coverOf).toBeNull()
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
    glance(deps(p, { lay: Promise.resolve(waiting), served: { faces } as never }))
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

  it('is drawn once the reader’s way of rendering its text is decided, by the one probe, asked while the answer comes: no cover stands in one weight and turns to another when the layer’s code decides (Chromium on macOS: 82 % of the final page’s ink, until the final came)', async () => {
    const { root, served, laidOut, face } = probing()
    try {
      const p = pane()
      const g = glance(deps(p, { root, served }))
      p.show(1, 'left')
      await vi.waitFor(() => expect(p.judged.length).toBeGreaterThan(0))
      await settled()
      expect([p.over(1).length, root.getAttribute(ATTRIBUTE)]).toEqual([0, null])
      face()
      await vi.waitFor(() => expect(p.over(1)).toHaveLength(1))
      expect(root.getAttribute(ATTRIBUTE)).toBe('auto')
      // (the layer's code has the same answer, probing nothing anew)
      const probed = vi.spyOn(served.faces, 'probeFace')
      expect(await decidedFor(root, served.faces)).toBe('auto')
      expect(probed).not.toHaveBeenCalled()
      g.dispose()
    } finally {
      laidOut.mockRestore()
    }
  })

  it('writes nothing of the way its text is drawn on a reader closed while the probe’s face is on its way, and hangs nothing there', async () => {
    const { root, served, laidOut, face } = probing()
    try {
      const p = pane()
      const g = glance(deps(p, { root, served }))
      p.show(1, 'left')
      await vi.waitFor(() => expect(p.judged.length).toBeGreaterThan(0))
      await settled()
      // (as the reader closes: the glance, its hold of the faces, then what the reader put on the root)
      g.dispose()
      served.faces.dispose()
      root.removeAttribute(ATTRIBUTE)
      const hung = vi.spyOn(root, 'append')
      face()
      expect(await decidedFor(root, served.faces)).toBeNull()
      expect([root.outerHTML, hung.mock.calls]).toEqual(['<div></div>', []])
    } finally {
      laidOut.mockRestore()
    }
  })

  it('asks the stack for its covers alone, never for what a slot shows: the pages in view not begun, a page laid, and at its going every page', async () => {
    const p = pane(4)
    p.view(2)
    const g = glance(deps(p))
    expect([...new Set(p.judged)]).toEqual([2])
    // (a page drawn out of view is not the glance's yet: nothing asked of the stack for it until the reader has it in view)
    p.show(1, 'left')
    expect([...new Set(p.judged)]).toEqual([2])
    p.view(1)
    expect([...new Set(p.judged)]).toEqual([2, 1])
    await settled()
    // (while it is ready and not begun, at each judging; once it is laid, no more)
    expect([[...new Set(p.judged)], p.over(1).length]).toEqual([[2, 1], 1])
    p.judged.length = 0
    g.run(true)
    expect(p.judged).toEqual([])
    g.dispose()
    expect([p.judged, p.over(1).length]).toEqual([[0], 0])
    // (a `refresh` chooses the slot's content anew, and gives up the page's own view on its way where it names the left's
    // copy again: stack.test.ts)
    expect(p.refreshed()).toBe(0)
  })

  it('has no word for the stack of a page with nothing to draw: one whose ask is refused for good, one no block of is laid', async () => {
    const p = pane()
    p.view(1)
    const none: Lay = (part) => ({ page: part.page, wait: { rows: [], faces: [] }, members: [], links: [] }) as never
    const refuse = async () => {
      throw Object.assign(new Error('glance: 413'), { afterMs: null })
    }
    for (const o of [{ ask: refuse }, { lay: Promise.resolve(none) }]) {
      const g = glance(deps(p, o))
      p.judged.length = 0
      p.show(1, 'left')
      await settled()
      expect([p.judged, p.over(1).length]).toEqual([[], 0])
      g.dispose()
    }
    expect(p.refreshed()).toBe(0)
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

describe('a glance’s asks of the host', () => {
  /** each ask of the host, answered or refused when the test says; given up with its signal, as a host must */
  function host() {
    const all: { page: number; ids: string[]; signal: AbortSignal; answer(): void; refuse(e?: unknown): void }[] = []
    const ask: GlanceDeps['ask'] = (units, page, signal) =>
      new Promise((f, r) => {
        signal.addEventListener('abort', () => r(signal.reason))
        all.push({
          page,
          ids: units.map((u) => u.id),
          signal,
          answer: () => f(units.map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }) as never)),
          refuse: (e = new Error('glance: 503')) => r(e),
        })
      })
    return { all, ask, pages: () => all.map((a) => a.page) }
  }
  const busy = (afterMs: number) => Object.assign(new Error('glance: 503'), { afterMs })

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
      expect(h.pages()).toEqual([2, 4, 3, 1])
      expect(FILE.getPage.mock.calls.filter(([n]) => n === 1)).toHaveLength(2)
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
      const steps: string[] = []
      /** the first file's page 2, read once the test says */
      let late = () => {}
      let file: object = {
        ...fileOf('a'),
        getPage: (n: number) =>
          new Promise((f) => {
            if (n === 2) late = () => f({ pageNumber: n })
            else f({ pageNumber: n })
          }),
      }
      glance(deps(p, { ask: h.ask, doc: () => file as never, told: (n) => told.push(n), note: (x) => steps.push(x) }))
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
      // (the late page's own task ended, not left waiting)
      expect(steps.filter((x) => x === 'p2.ask.gone')).toHaveLength(1)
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

  it('asks a block two pages share once: what a page lacks is read again at its turn, the block the page before it was answered for left out; a page that lacks nothing by then asks nothing, takes no ask of its six and is drawn', async () => {
    const p = pane(3)
    const h = host()
    const steps: string[] = []
    read.second = true
    // (pages 1 and 2 have a block of their own and one they share, page 3 is page 1 again)
    const file = { ...fileOf('a'), getPage: async (n: number) => ({ pageNumber: n === 2 ? 4 : 3 }) }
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
    expect(steps.filter((x) => x.startsWith('p3.')).slice(-4)).toEqual([
      'p3.ask.held',
      'p3.faces',
      'p3.laid.m1',
      'p3.shown.b1.x0',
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
    expect(steps).toContain('p1.ask.held')
  })

  it('holds nothing of the opening before against the one open now: its page refused for a while keeps no page of the new one waiting, nor does its clock wake one; its page that waited its turn is told let go; the page’s asks are counted on over both, and a refusal of every page, though to an ask of the opening before, holds for both', async () => {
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
      // (opened a third time while that ask is on its way: every page refused by its answer is every page of the visit)
      reopen('w')
      await vi.advanceTimersByTimeAsync(300)
      h.all[4]?.refuse(Object.assign(new Error('glance: 429'), { afterMs: 20_000, scope: 'all' }))
      await vi.advanceTimersByTimeAsync(19_999)
      expect(h.pages()).toEqual([1, 2, 1, 2, 1])
      await vi.advanceTimersByTimeAsync(1)
      await vi.advanceTimersByTimeAsync(0)
      expect(h.all.slice(5).map((a) => a.ids)).toEqual([['w1']])
    } finally {
      vi.useRealTimers()
    }
  })

  it('ends the task of a page that waited its turn when the original is opened again: let go at once, told, its place no one’s', async () => {
    const p = pane(2)
    const h = host()
    let file = FILE
    const steps: string[] = []
    glance(deps(p, { ask: h.ask, doc: () => file as never, note: (x) => steps.push(x) }))
    p.show(1, 'left')
    p.show(2, 'left')
    await settled()
    file = fileOf('b')
    p.show(1, 'left')
    expect(steps).toContain('p2.ask.gone')
    h.all[0]?.refuse()
    await settled()
    // (the first file's page 2 takes no turn: the one ask is this opening's page 1's)
    expect(h.all.slice(1).map((a) => a.page)).toEqual([1])
  })

  it('leaves no timer once it is stopped (the layer in), whatever waited: a stay, a page’s time however long, every page’s, but the ask’s on its way, its own limit, until it is answered; what is drawn stands, and nothing is asked or begun after', async () => {
    vi.useFakeTimers()
    try {
      const HOURS = 16 * 3_600_000
      for (const refusal of [null, busy(HOURS), Object.assign(busy(HOURS), { scope: 'all' })]) {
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
    expect(await asked(['reference'], { references: true })).toEqual(['u1', 'u2'])
    expect(await asked(['cell', 'figure'], null)).toEqual(['u1', 'u2'])
    for (const off of [{ tables: false }, { figures: false }])
      expect(await asked(['cell', 'figure'], off)).toEqual(['u2'])
  })

  it('follows the reader’s settings as they change: a page shown is made again and put in the place of the one before at once, with no fade; what is answered is asked no more, and what was on its way under the settings before writes nothing', async () => {
    const p = pane()
    Object.assign(read, { of: ['reference'], second: true })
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
        g.setClasses()
      }
      p.show(1, 'left')
      await settled()
      asks[0]?.answer()
      await settled()
      const [first] = p.over(1)
      expect([asks.map((a) => a.ids), !!first, fades.length]).toEqual([[['u2']], true, 1])
      // (the bibliography translated too: its block alone is asked, the page before it before the reader meanwhile, drawn
      // again with its page and all)
      set({ references: true })
      await settled()
      expect([asks.map((a) => a.ids), p.over(1)[0] === first]).toEqual([[['u2'], ['u1']], true])
      p.gone(1)
      p.show(1, 'left')
      expect([p.over(1).length, asks.length]).toEqual([1, 2])
      const [held] = p.over(1)
      // (changed back before the answer: made of what is held; the answer then writes nothing over it)
      set(null)
      await settled()
      const [back] = p.over(1)
      expect([!!back && back !== held, asks.length, fades.length]).toEqual([true, 2, 1])
      asks[1]?.answer()
      await settled()
      expect(p.over(1)[0]).toBe(back)
      // (and again: both are held, and none is asked; a page the settings leave whole is arXiv's)
      set({ references: true })
      await settled()
      expect([p.over(1).length, p.over(1)[0] !== back, asks.length, fades.length]).toEqual([1, true, 2, 1])
      read.second = false
      set(null)
      await settled()
      expect([p.over(1).length, asks.length]).toEqual([0, 2])
      // (settings whose blocks the host refuses for good leave the page as it was)
      Object.assign(read, { second: true, unit: 'v' })
      set({ tables: false })
      await settled()
      const [stands] = p.over(1)
      set({ references: true })
      await settled()
      asks[2]?.refuse()
      await settled()
      expect([asks.map((a) => a.ids), !!stands && p.over(1)[0] === stands]).toEqual([[['u2'], ['u1'], ['v1']], true])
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
      getPage: async (n: number) => {
        if (++reads > 1) throw new Error('the page read twice')
        return { pageNumber: n }
      },
    }
    const once: GlanceDeps['ask'] = async (units, n, signal) => {
      // (a second ask refused for good: nothing is asked after it)
      if (++asks > 1) throw Object.assign(new Error('glance: asked twice'), { afterMs: null })
      return deps(p).ask(units, n, signal)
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

  it('asks a page refused for a while again at the time the host says and not before, with no act of the reader’s, the page in view: the one place is another page’s meanwhile; six asks of a page in a visit, then arXiv’s page is left and the page never asked again, whatever the reader does', async () => {
    vi.useFakeTimers()
    try {
      const p = pane()
      const h = host()
      let doc = FILE
      const steps: string[] = []
      glance(deps(p, { ask: h.ask, doc: () => doc as never, note: (step) => void steps.push(step) }))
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
      // (refused again and again: asked at each time said, six times in all)
      for (let i = 2; i < 6; i++) {
        h.all[i]?.refuse(busy(1000 * i))
        await vi.advanceTimersByTimeAsync(1000 * i - 1)
        expect(h.pages()).toHaveLength(i + 1)
        await vi.advanceTimersByTimeAsync(1)
        expect(h.pages()).toHaveLength(i + 2)
      }
      expect(h.pages()).toEqual([1, 2, 1, 1, 1, 1, 1])
      h.all[6]?.refuse(busy(1000))
      await vi.advanceTimersByTimeAsync(60_000)
      // (given up: not when its time comes, not scrolled away from and back to, not drawn again, not in the original opened again)
      p.view(3)
      p.view(1)
      p.show(1, 'original')
      await vi.advanceTimersByTimeAsync(60_000)
      doc = fileOf('b')
      p.gone(1)
      p.show(1, 'left')
      await vi.advanceTimersByTimeAsync(60_000)
      expect(h.pages()).toHaveLength(7)
      expect(p.over(1)).toHaveLength(0)
      // (the record's word of the page drawn in the new opening: its asks of the visit spent)
      expect(steps.at(-1)).toBe('p1.ask.spent')
    } finally {
      vi.useRealTimers()
    }
  })

  it('counts a page’s asks of the visit through every stop: refused three times, stopped, gone on and refused three times more, it is asked no seventh time', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(1)
      const h = host()
      const g = glance(deps(p, { ask: h.ask }))
      p.show(1, 'left')
      await vi.advanceTimersByTimeAsync(0)
      for (let i = 1; i <= 6; i++) {
        expect(h.pages()).toHaveLength(i)
        h.all.at(-1)?.refuse(busy(1000))
        if (i === 3) {
          await vi.advanceTimersByTimeAsync(400)
          g.run(false)
          await vi.advanceTimersByTimeAsync(2000)
          g.run(true)
        }
        await vi.advanceTimersByTimeAsync(1000)
      }
      g.run(false)
      g.run(true)
      await vi.advanceTimersByTimeAsync(60_000)
      expect([h.pages().length, p.over(1).length]).toEqual([6, 0])
    } finally {
      vi.useRealTimers()
    }
  })

  it('draws a page its sixth ask answers, the last it has, though the glance was stopped as the answer came: laid from what is held once the glance goes on, no seventh sent; of another file opened in its place, whose blocks are others, it asks nothing and draws nothing', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(1)
      const h = host()
      let doc = FILE
      const steps: string[] = []
      const g = glance(deps(p, { ask: h.ask, doc: () => doc as never, note: (x) => void steps.push(x) }))
      p.show(1, 'left')
      await vi.advanceTimersByTimeAsync(0)
      for (let i = 1; i <= 5; i++) {
        h.all.at(-1)?.refuse(busy(1000))
        await vi.advanceTimersByTimeAsync(1000)
      }
      g.run(false)
      h.all.at(-1)?.answer()
      await vi.advanceTimersByTimeAsync(1000)
      expect([h.pages().length, p.over(1).length]).toEqual([6, 0])
      g.run(true)
      await vi.advanceTimersByTimeAsync(0)
      expect([h.pages().length, p.over(1).length]).toEqual([6, 1])
      doc = fileOf('b')
      read.unit = 'v'
      p.gone(1)
      p.show(1, 'left')
      await vi.advanceTimersByTimeAsync(60_000)
      expect([h.pages().length, p.over(1).length]).toEqual([6, 0])
      expect(steps.at(-1)).toBe('p1.ask.spent')
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks the page the reader is at first among the pages refused for a while: another page in view, though its own time comes first, is asked nothing until the reader’s page has been asked again, then takes its turn', async () => {
    vi.useFakeTimers()
    try {
      const p = pane(4)
      const h = host()
      for (const n of [3, 4]) p.show(n, 'left')
      p.view(3, 4)
      glance(deps(p, { ask: h.ask }))
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([3])
      // (one engine busy for both: each told the same moment, the page asked second from a little later)
      h.all[0]?.refuse(busy(4_000))
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([3, 4])
      h.all[1]?.refuse(busy(3_990))
      await vi.advanceTimersByTimeAsync(3_990)
      expect(h.pages()).toEqual([3, 4])
      await vi.advanceTimersByTimeAsync(10)
      expect(h.pages()).toEqual([3, 4, 3])
      h.all[2]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect(h.pages()).toEqual([3, 4, 3, 4])
      h.all[3]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect([p.over(3).length, p.over(4).length]).toEqual([1, 1])
    } finally {
      vi.useRealTimers()
    }
  })

  it('lets a page refused go unasked where it is out of view when its time comes, the one place the page in view’s; back in view it is read and asked again, its asks of the visit counted on: going away and coming back gives it no more of them', async () => {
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
      await vi.advanceTimersByTimeAsync(60_000)
      expect([h.pages(), p.over(2).length, FILE.getPage.mock.calls.length]).toEqual([[1, 2], 1, 2])
      // (back on the first page: read again and asked, with nothing else done)
      p.view(1)
      await vi.advanceTimersByTimeAsync(0)
      expect([h.pages(), FILE.getPage.mock.calls.length]).toEqual([[1, 2, 1], 3])
      const first = () => h.pages().filter((n) => n === 1).length
      for (let i = 3; i <= 6; i++) {
        h.all.at(-1)?.refuse(busy(1_000))
        p.view(2)
        await vi.advanceTimersByTimeAsync(1_000)
        expect(first()).toBe(i - 1)
        p.view(1)
        await vi.advanceTimersByTimeAsync(0)
        expect(first()).toBe(i)
      }
      // (its sixth refused: the page is given up, and coming back to it asks nothing)
      h.all.at(-1)?.refuse(busy(1_000))
      p.view(2)
      await vi.advanceTimersByTimeAsync(1_000)
      p.view(1)
      await vi.advanceTimersByTimeAsync(60_000)
      expect([first(), p.over(1).length, p.over(2).length]).toEqual([6, 0, 1])
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops every page where the host refuses them all (the visitor’s allowance spent): the pages that wait are let go unasked and none is begun until the time said, the pages drawn stand; then the pages are begun again, one at a time. Refused for the visit (no time said), nothing is asked again', async () => {
    vi.useFakeTimers()
    try {
      const p = pane()
      const h = host()
      const all = (status: number, afterMs: number | null) =>
        Object.assign(new Error(`glance: ${status}`), { afterMs, scope: 'all', status })
      glance(deps(p, { ask: h.ask }))
      p.show(1, 'left')
      p.show(2, 'left')
      p.show(3, 'left')
      await vi.advanceTimersByTimeAsync(0)
      h.all[0]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect([h.pages(), p.over(1).length]).toEqual([[1, 2], 1])
      h.all[1]?.refuse(all(429, 30_000))
      await vi.advanceTimersByTimeAsync(29_999)
      // (the third page, which waited, is not asked; nor the second again; a page drawn again meanwhile is not begun)
      p.show(2, 'original')
      await vi.advanceTimersByTimeAsync(0)
      expect([h.pages(), p.over(1).length]).toEqual([[1, 2], 1])
      await vi.advanceTimersByTimeAsync(1)
      expect(h.pages()).toEqual([1, 2, 2])
      h.all[2]?.answer()
      await vi.advanceTimersByTimeAsync(0)
      expect([h.pages(), p.over(2).length]).toEqual([[1, 2, 2, 3], 1])
      h.all[3]?.refuse(all(403, null))
      await vi.advanceTimersByTimeAsync(3_700_000)
      p.show(3, 'original')
      p.view(3)
      await vi.advanceTimersByTimeAsync(3_700_000)
      expect(h.pages()).toHaveLength(4)
      expect([p.over(1).length, p.over(2).length, p.over(3).length]).toEqual([1, 1, 0])
      expect(vi.getTimerCount()).toBe(0)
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
        getPage: vi.fn((n: number) =>
          n === 5 ? new Promise((f) => (read5 = () => f({ pageNumber: 5 }))) : Promise.resolve({ pageNumber: n }),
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

  it.each([
    ['the page', busy(2700)],
    ['every page', Object.assign(busy(2700), { scope: 'all' })],
  ])(
    'waits out the time the host said for %s whatever stops it and goes on meanwhile, and asks once then: never sooner, not at each going on, and at once where the time ran out while it was stopped',
    async (_, refusal) => {
      vi.useFakeTimers()
      try {
        for (const late of [false, true]) {
          const p = pane(2)
          const h = host()
          p.show(1, 'left')
          p.view(1)
          const g = glance(deps(p, { ask: h.ask, stayMs: 300 }))
          await vi.advanceTimersByTimeAsync(0)
          h.all[0]?.refuse(refusal)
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
    },
  )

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
      const g = glance(deps(p, { ask: h.ask, doc: () => file as never, lay: Promise.resolve(waits), served }))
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
      'p1.laid.m1',
      'p1.shown.b1.x0',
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
      'p2.laid.m1',
      'p2.shown.b1.x0',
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
    expect(r.steps).toEqual(['p2.skip.nodoc', 'p3.skip.nodoc'])
    expect(FILE.getPage).not.toHaveBeenCalled()
    // (and nothing said of a page whose pixels are not in its slot yet)
    p.pixels(false)
    p.show(1, 'left')
    expect(r.of(1)).toEqual([])
  })

  it('tells a refusal by the status the host gives it and when it is asked again, an answer that leaves rows out by its count, and a page whose blocks are all answered already as asked nothing', async () => {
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
      expect([r.of(2).includes('p2.wait'), r.of(3).includes('p3.wait'), r.of(1).includes('p1.wait')]).toEqual([
        true,
        true,
        false,
      ])
      // (the first page refused for a while: the second is asked meanwhile, and the third. The first page's time comes, and
      // it is refused again: the third, asked before, waits behind it until it has been asked a third time)
      asks[0]?.[1]?.(refusal(503, 1000))
      await vi.advanceTimersByTimeAsync(0)
      asks[1]?.[1]?.(refusal(413, null))
      await vi.advanceTimersByTimeAsync(0)
      asks[2]?.[1]?.(new Error('failed to fetch'))
      await vi.advanceTimersByTimeAsync(1000)
      asks[3]?.[1]?.(refusal(503, 1000))
      await vi.advanceTimersByTimeAsync(0)
      expect(asks).toHaveLength(4)
      await vi.advanceTimersByTimeAsync(1000)
      asks[4]?.[0]?.()
      await vi.advanceTimersByTimeAsync(0)
      asks[5]?.[0]?.()
      await vi.advanceTimersByTimeAsync(0)
      expect(r.of(1).slice(0, 9)).toEqual([
        'p1.px.view',
        'p1.read.b1.u1',
        'p1.ask1.u1',
        'p1.err1.s503.after1000',
        'p1.wait',
        'p1.ask2.u1',
        'p1.err2.s503.after1000',
        'p1.ask3.u1',
        'p1.ans3.ok0of1',
      ])
      // (page 2: refused for good; page 3: the network's failure, then a row that is no translation)
      expect(r.of(2).slice(-2)).toEqual(['p2.ask1.u1', 'p2.err1.s413.never'])
      expect(r.of(3).slice(3, 7)).toEqual(['p3.ask1.u1', 'p3.err1.net.after1000', 'p3.ask2.u1', 'p3.ans2.ok0of1'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('tells an ask no answer came to in time as a timeout, and a page read again whose blocks are answered already as held', async () => {
    vi.useFakeTimers()
    try {
      const p = pane()
      const r = record()
      let calls = 0
      const ask: GlanceDeps['ask'] = (units, _n, signal) =>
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
      expect(r.of(1).slice(4)).toEqual(['p1.ask2.u1', 'p1.ans2.ok1of1', 'p1.faces', 'p1.laid.m1', 'p1.shown.b1.x0'])
      // (the same file opened again: its page read anew, its one unit answered already)
      r.steps.length = 0
      doc = other
      p.gone(1)
      p.show(1, 'left')
      await vi.advanceTimersByTimeAsync(0)
      expect(r.steps).toEqual([
        'p1.px.view',
        'p1.read.b1.u1',
        'p1.ask.held',
        'p1.faces',
        'p1.laid.m1',
        'p1.shown.b1.x0',
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it('says what kept a page read from being drawn: nothing read of it, the glance stopped as its answer came, its faces not all in, no block laid, every block taken out by its check, its page turned', async () => {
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
    expect((await steps({ lay: Promise.resolve(waits) })).slice(-2)).toEqual(['p1.faces', 'p1.nolay.faces1'])
    expect((await steps({ lay: Promise.resolve(none) })).slice(-2)).toEqual(['p1.faces', 'p1.nolay.none'])
    const late: GlanceDeps['ask'] = async (units) => {
      stop()
      return units.map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }) as never)
    }
    expect((await steps({ ask: late })).slice(-2)).toEqual(['p1.faces', 'p1.nolay.stopped'])
    const turned = await steps({}, (p) => {
      p.viewport.rotation = 90
    })
    expect(turned.slice(-2)).toEqual(['p1.laid.m1', 'p1.draw.turned'])
    read.name = true
    expect(await steps({})).toEqual(['p1.read.b1.u0', 'p1.ask.held', 'p1.faces', 'p1.laid.m1', 'p1.shown.b1.x0'])
  })

  it('tells a page whose check takes every block out as drawn with none, by how many it took out', async () => {
    const p = pane()
    const r = record()
    // (the page all ink, its one block's translation laid a hundred points under its own line: over ink no cover stands on)
    const ink = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () =>
        ({
          drawImage() {},
          getImageData: (_x: number, _y: number, w: number, h: number) => ({
            data: new Uint8ClampedArray(w * h * 4),
          }),
        }) as never,
    )
    const low: Lay = (part, rows) => {
      const page = lay(part, rows)
      return {
        ...page,
        members: page.members.map((m) => ({ ...m, lines: m.lines.map((l) => [600, l[1], l[2], l[3]]) })),
      } as Page
    }
    try {
      glance(deps(p, { note: r.note, lay: Promise.resolve(low) }))
      p.show(1, 'left')
      await settled()
      expect([r.steps.slice(-2), p.over(1).length]).toEqual([['p1.laid.m1', 'p1.draw.none.x1'], 0])
    } finally {
      ink.mockRestore()
    }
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

  it('tells a page let go unasked at its turn, by why: out of view when its time came, or every page refused; and the refusal of every page', async () => {
    vi.useFakeTimers()
    try {
      const p = pane()
      const r = record()
      const asks: ((e?: unknown) => void)[] = []
      const ask: GlanceDeps['ask'] = () => new Promise((_, no) => asks.push(no))
      glance(deps(p, { note: r.note, ask }))
      p.view(1)
      p.show(1, 'left')
      await vi.advanceTimersByTimeAsync(0)
      asks[0]?.(refusal(503, 1_000))
      await vi.advanceTimersByTimeAsync(0)
      p.view(2)
      await vi.advanceTimersByTimeAsync(1_000)
      expect(r.of(1).slice(-2)).toEqual(['p1.err1.s503.after1000', 'p1.ask.away'])
      // (the second page asked; the first, back in view, read again and waiting behind it when every page is refused)
      p.show(2, 'left')
      await vi.advanceTimersByTimeAsync(0)
      p.view(1, 2)
      await vi.advanceTimersByTimeAsync(0)
      asks[1]?.(Object.assign(refusal(429, 60_000), { scope: 'all' }))
      await vi.advanceTimersByTimeAsync(0)
      expect([r.of(2).at(-1), r.of(1).slice(-2)]).toEqual([
        'p2.err1.s429.after60000.all',
        ['p1.wait', 'p1.ask.stopped'],
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps nothing where the reader gives no note: the stack’s `view` alone listened to, for the pages to begin; with a note, the pages shown too; both let go with the glance', async () => {
    const p = pane()
    const g = glance(deps(p))
    p.show(1, 'left')
    await settled()
    expect(p.heard.map(([t]) => t)).toEqual(['view'])
    g.dispose()
    expect(p.heard).toEqual([])
    const r = record()
    const noted = glance(deps(p, { note: r.note }))
    expect(p.heard.map(([t]) => t)).toEqual(['shown', 'view'])
    noted.dispose()
    expect(p.heard).toEqual([])
  })
})
