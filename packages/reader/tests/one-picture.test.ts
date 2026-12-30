// A page's one picture (docs/PDF-READER.md §11.8): what a reader sees of a page while its translation changes, on the real page
// stack with the real glance and the real composer over it. Only PDF.js, the glance's reading of a page, the lays and the
// observers are stand-ins, each driven by hand. A picture is read as a reader sees it: what stands in the slot and is on no way
// out, in the languages and the blocks it is drawn of.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createComposer } from '../src/compose/composer.ts'
import type { Lay } from '../src/compose/page.ts'
import { type GlanceDeps, glance } from '../src/glance/glance.ts'
// (the glance asks for its words' code itself: in already here, so that it comes in the turn it is asked)
import '../src/glance/words.ts'
import { createScheduler } from '../src/stack/scheduler.ts'
import { type CoverContent, createStack, type PageContent, SETTLE_MS, type Stack } from '../src/stack/stack.ts'
import { READER_CSS } from '../src/styles.ts'
import { drawing } from './drawing.ts'
import { handClock, kit, Observer, PageView, viewportAt } from './helpers/page-view.ts'
import { TextLayerBuilder } from './helpers/text-layer.ts'

/** the blocks a page is read as: a unit's name, where its line stands, its letters' colour, and the kinds it is of */
type B = { id: string; base: number; fill?: string; of?: string[] }
const read = vi.hoisted(() => ({ blocks: [] as { id: string; base: number; fill?: string; of?: string[] }[] }))
vi.mock('../src/glance/read.ts', async (real) => ({
  ...(await real<object>()),
  blocksOfPage: () => {
    const blocks = read.blocks.map(({ id, base, fill = '#000000', of = [] }) => {
      const ink = [72, base - 2, 300, base + 7]
      const line = { runs: [{ s: 'A line.', ink, at: [{ ink }], fill }], ink, x0: 72, x1: 300, base, size: 10 }
      return {
        unit: { id, kind: 'para', content: [{ t: 'text', s: 'A line.' }] },
        lines: [line],
        els: [],
        math: new Map(),
        of,
      }
    })
    return { blocks, lines: blocks.flatMap((b) => b.lines) }
  },
  partOf: (page: number, blocks: { unit: { id: string }; lines: { base: number; runs: { fill: string }[] }[] }[]) => ({
    page,
    of: blocks.map((b) => [b.unit.id, b.lines[0]?.base]),
    flows: blocks.map((b) => [{ style: { fill: Number.parseInt(b.lines[0]?.runs[0]?.fill.slice(1) ?? '0', 16) } }]),
  }),
}))
/** a lay of the blocks answered, each drawn as its language and its unit's name */
const layOf =
  (lang: string): Lay =>
  (part, rows) =>
    ({
      page: part.page,
      wait: { rows: [], faces: [] },
      links: [],
      members: (part as unknown as { of: [string, number][] }).of.flatMap(([id, base], ord) =>
        rows.get(id)?.ok
          ? [{ ord, state: 'laid', lines: [[base, 72, 300, [{ s: `${lang}:${id};`, face: 'f', size: 10, x: 72 }]]] }]
          : [],
      ),
    }) as never

/** the original's page as the glance paints it without its text: at once, when the test says, or never */
const ground = { waits: [] as (() => void)[], wait: false, fails: false }
const original = {
  numPages: 2,
  getOptionalContentConfig: async () => ({ isVisible: () => true }),
  getPage: async (pageNumber: number) => ({
    pageNumber,
    userUnit: 1,
    getViewport: ({ scale }: { scale: number }) => viewportAt(scale),
    cleanup: () => false,
    getTextContent: async () => ({ items: [], styles: {}, lang: null }),
    _intentStates: new Map([['0_', { displayReadyCapability: {}, operatorList: { lastChunk: true } }]]),
    render: () => ({
      promise: (async () => {
        if (ground.wait) await new Promise<void>((f) => ground.waits.push(f))
        if (ground.fails) throw new Error('not painted')
      })(),
      cancel: () => {},
    }),
  }),
}
const own: PageContent = { key: 'original', doc: original as never, config: null, own: true, over: null }
/** a laid page: its words, and a link of it, or none */
const laid = (lang: string, link = true): PageContent => ({
  key: `laid:${lang}`,
  doc: original as never,
  config: null,
  own: false,
  over: () => {
    const el = Object.assign(document.createElement('div'), { className: 'axt-over', textContent: `${lang}:laid` })
    const a = Object.assign(document.createElement('a'), { href: '#x', textContent: '' })
    a.dataset.axtLink = '1'
    if (link) el.append(a)
    return el
  },
})

// (the glance keeps a clock of its own, the browser's: a test of its waits runs it by hand)
const task = () => (vi.isFakeTimers() ? vi.advanceTimersByTimeAsync(0) : new Promise<void>((r) => setTimeout(r, 0)))
/** every task queued run, the pages asked for drawn (but where the test holds them) */
let holdDraws = false
const settle = async () => {
  for (let i = 0; i < 12; i++) {
    await task()
    if (!holdDraws) for (const v of PageView.all) v.task?.done(true)
  }
}

let stack: Stack
let clock: ReturnType<typeof handClock>
/** the fades begun, ended by hand */
let fades: { el: Element; end(): void; live: boolean }[]
let sees: ReturnType<typeof drawing>
let now: number
let disposers: (() => void)[]

/** what a reader sees of page n: each translation in its slot, said by its words, one going out left aside; `original` where none */
const pageOf = (n = 1) => stack.page(n) as HTMLElement
const seen = (n = 1) => {
  const over = [...pageOf(n).querySelectorAll<HTMLElement>('.axt-over')].filter((x) => !x.closest('[inert]'))
  return over.map(words).join(' ') || 'original'
}
const words = (el: Element) => ((el.textContent ?? '').match(/[a-z]+:\w+/g) ?? []).sort().join(' ')
/** what goes out over it */
const going = (n = 1) => [...pageOf(n).querySelectorAll<HTMLElement>(':scope > [inert]')]
const near = (...ns: number[]) =>
  Observer.all[0]?.cb([1, 2].map((n) => ({ target: pageOf(n), isIntersecting: ns.includes(n) })))
const view = (...ns: number[]) => {
  for (const n of [1, 2]) {
    const top = ns.includes(n) ? 0 : 5000
    pageOf(n).getBoundingClientRect = () =>
      ({ top, bottom: top + 100, left: 0, right: 100, width: 100, height: 100 }) as DOMRect
  }
  Observer.all[1]?.cb([1, 2].map((n) => ({ target: pageOf(n), isIntersecting: ns.includes(n) })))
}
/** a page far, and back where the reader reads it */
const awayAndBack = async () => {
  view()
  near()
  await settle()
  near(1)
  await settle()
  view(1)
  await settle()
}
/** the fades under way gone through */
const fadesEnd = async () => {
  for (const f of fades.splice(0)) f.end()
  clock.tick(0)
  await settle()
}

function openStack(make = createStack, keepPixels = 1e9) {
  const scroller = document.createElement('div')
  scroller.getBoundingClientRect = () =>
    ({ top: 0, bottom: 200, left: 0, right: 100, width: 100, height: 200 }) as DOMRect
  document.body.append(scroller)
  stack = make({
    scroller,
    kit,
    scheduler: createScheduler(),
    clock,
    name: (n) => `page ${n}`,
    frame: () => viewportAt(1) as never,
    links: null,
    keepPixels,
  })
  disposers.push(() => stack.dispose())
}

beforeEach(async () => {
  PageView.all = []
  Observer.all = []
  vi.stubGlobal('IntersectionObserver', Observer)
  now = 1000
  Object.defineProperty(document, 'timeline', { configurable: true, get: () => ({ currentTime: now }) })
  sees = drawing()
  Object.assign(ground, { waits: [], wait: false, fails: false })
  read.blocks = [{ id: 'one', base: 700 }]
  holdDraws = false
  fades = []
  disposers = []
  Element.prototype.checkVisibility = () => true
  Element.prototype.animate = function (this: Element) {
    const a = {
      el: this,
      live: true,
      onfinish: null as null | (() => void),
      oncancel: null as null | (() => void),
      end() {
        if (a.live) a.live = false
        else return
        a.onfinish?.()
      },
      cancel() {
        if (a.live) a.live = false
        else return
        a.oncancel?.()
      },
    }
    fades.push(a)
    return a
  } as never
  clock = handClock()
  openStack()
})
afterEach(() => {
  for (const f of disposers.splice(0)) f()
  document.getSelection()?.removeAllRanges()
  sees.end()
  Reflect.deleteProperty(document, 'timeline')
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

/** a visit's glance over page 1: each ask the host was sent, answered by the test; the language and the settings the reader chose */
type Ask = { ids: string[]; page: number; lang: string; ok(...ids: string[]): void; no(e?: unknown): void }
async function visit(o: Partial<GlanceDeps> = {}) {
  const v = {
    lang: 'zh',
    classes: null as Record<string, boolean> | null,
    may: true,
    asks: [] as Ask[],
    told: [] as string[],
    /** the reader's choice, told as the reader tells it */
    async choose(x: { lang?: string; classes?: Record<string, boolean> }) {
      Object.assign(v, x)
      g.asked()
      await settle()
    },
    get last() {
      return v.asks.at(-1) as Ask
    },
  }
  const g = glance({
    root: document.createElement('div'),
    stack,
    scrolledAt: () => 0,
    doc: () => original as never,
    ops: {} as never,
    kit: {} as never,
    paints: () => {},
    served: { faces: { ready: async () => {}, classOf: () => 'f' } } as never,
    lay: async (lang) => layOf(lang),
    ask: (units, page, lang) =>
      new Promise((ok, no) => {
        v.asks.push({
          ids: units.map((u) => u.id),
          page,
          lang,
          ok: (...ids) => ok(ids.map((id) => ({ id, ok: true, content: [], by: 'mt' }) as never)),
          no: (e = new TypeError('Failed to fetch')) => no(e),
        })
      }),
    lang: () => v.lang,
    classes: () => v.classes as never,
    may: () => v.may,
    final: () => true,
    stayMs: 0,
    told: () => v.told.push(v.lang),
    ...o,
  })
  disposers.push(() => g.dispose())
  // (as the panes name it: the original, and what is to lie over it)
  stack.contentOf = (n) => ({ ...own, cover: g.cover(n) }) as PageContent
  await stack.layout(original as never, 1)
  near(1)
  view(1)
  g.run(true)
  await settle()
  return Object.assign(v, { g })
}
/** the same, its first language read */
async function read1(...ids: string[]) {
  const v = await visit()
  v.last.ok(...(ids.length ? ids : read.blocks.map((b) => b.id)))
  await settle()
  await fadesEnd()
  return v
}

describe('a language asked over a glance that is read', () => {
  it('leaves the one read until the next has something to read, and gives way to it in one fade: the next whole under it and in reach from the start', async () => {
    const v = await read1()
    expect(seen()).toBe('zh:one')
    await v.choose({ lang: 'ja' })
    expect([seen(), going(), v.last.lang]).toEqual(['zh:one', [], 'ja'])
    v.last.ok('one')
    await settle()
    expect([seen(), going().map(words)]).toEqual(['ja:one', ['zh:one']])
    expect(v.told).toEqual(['zh', 'ja'])
    await fadesEnd()
    expect([seen(), going()]).toEqual(['ja:one', []])
  })

  it('is told before its reader by its own words alone: never while all of it waits for its ground, whose failure leaves the one read', async () => {
    read.blocks = [{ id: 'one', base: 700, fill: '#ffffff' }]
    const v = await read1()
    ground.wait = true
    await v.choose({ lang: 'ja' })
    v.last.ok('one')
    await settle()
    // (judged again meanwhile, as at any event)
    stack.refresh(1)
    v.g.run(true)
    await settle()
    expect([seen(), going(), v.told]).toEqual(['zh:one', [], ['zh']])
    ground.fails = true
    for (const f of ground.waits.splice(0)) f()
    await fadesEnd()
    expect([seen(), going(), v.told]).toEqual(['zh:one', [], ['zh']])
    // (its ground had at the next drawing of the page: it takes its place then, asked nothing more)
    ground.wait = ground.fails = false
    stack.setScale(1.3)
    await settle()
    expect([seen(), v.asks.length]).toEqual(['ja:one', 2])
  })

  it('while the page is drawn again at another scale: drawn once its pixels are there, with nothing asked again', async () => {
    const v = await read1()
    await v.choose({ lang: 'ja' })
    holdDraws = true
    stack.setScale(1.3)
    v.last.ok('one')
    await settle()
    expect(seen()).toBe('zh:one')
    holdDraws = false
    await settle()
    expect([seen(), v.asks.length]).toEqual(['ja:one', 2])
  })

  it('asks no face more for a language its reader has gone on from', async () => {
    const wanted: string[] = []
    const comes: (() => void)[] = []
    const v = await visit({
      lay: async (lang) => (part, rows) => ({
        ...layOf(lang)(part, rows),
        wait: { rows: [], faces: [[`${lang} ${wanted.length}`, 'x']] },
      }),
      served: {
        faces: {
          classOf: () => 'f',
          ready: ([[face]]: [[string]]) => {
            wanted.push(face.slice(0, 2))
            return new Promise<void>((f) => comes.push(f))
          },
        },
      } as never,
    })
    await v.choose({ lang: 'ja' })
    const { length } = wanted
    for (const f of comes.splice(0)) f()
    await settle()
    expect([new Set(wanted.slice(0, length)), new Set(wanted.slice(length))]).toEqual([
      new Set(['zh', 'ja']),
      new Set(['ja']),
    ])
  })

  it('another before the first has gone: one goes out at a time, and what comes next is the last asked for alone', async () => {
    const v = await read1()
    await v.choose({ lang: 'ja' })
    v.last.ok('one')
    await settle()
    expect([seen(), going().map(words)]).toEqual(['ja:one', ['zh:one']])
    await v.choose({ lang: 'ko' })
    v.last.ok('one')
    await settle()
    await v.choose({ lang: 'fr' })
    v.last.ok('one')
    await settle()
    expect([seen(), going().map(words)]).toEqual(['ja:one', ['zh:one']])
    await fadesEnd()
    expect([seen(), going().map(words)]).toEqual(['fr:one', ['ja:one']])
    await fadesEnd()
    expect([seen(), going()]).toEqual(['fr:one', []])
  })

  it('and the first one again before the second is there: it stands as it is, asked nothing and faded nowhere', async () => {
    const v = await read1()
    await v.choose({ lang: 'ja' })
    await v.choose({ lang: 'zh' })
    expect([seen(), going(), v.asks.map((a) => a.lang)]).toEqual(['zh:one', [], ['zh', 'ja']])
    // (the second's answer, late: none of it on the page, and kept for its own language)
    v.asks[1]?.ok('one')
    await settle()
    expect([seen(), going()]).toEqual(['zh:one', []])
    await v.choose({ lang: 'ja' })
    expect([seen(), v.asks.length]).toEqual(['ja:one', 2])
  })

  /** each picture a slot has taken, as it does */
  const taken = () => {
    const out: string[] = []
    stack.on('shown', () => out.push(seen()))
    return out
  }
  it('lets go of the one nobody has seen yet as the next is asked for: never on the page, though that next comes to nothing', async () => {
    const v = await read1()
    ground.wait = true
    await v.choose({ lang: 'ja' })
    v.last.ok('one')
    await settle()
    const on = taken()
    await v.choose({ lang: 'ko' })
    ground.wait = false
    for (const f of ground.waits.splice(0)) f()
    await settle()
    v.last.ok()
    await settle()
    await fadesEnd()
    expect([seen(), on, v.told]).toEqual(['original', [], ['zh']])
  })

  it('takes nothing of it into the next either', async () => {
    read.blocks = [
      { id: 'one', base: 700 },
      { id: 'two', base: 400 },
    ]
    const v = await read1()
    ground.wait = true
    await v.choose({ lang: 'ja' })
    v.last.ok('one')
    await settle()
    await v.choose({ lang: 'ko' })
    v.last.ok('two')
    const on = taken()
    ground.wait = false
    for (const f of ground.waits.splice(0)) f()
    await settle()
    await fadesEnd()
    expect([seen(), on]).toEqual(['ko:two', ['ko:two']])
  })

  it('nor where it waited for the one before it to have gone: what is there stays until the last asked for is answered', async () => {
    const v = await read1()
    for (const lang of ['ja', 'ko']) {
      await v.choose({ lang })
      v.last.ok('one')
      await settle()
    }
    expect([seen(), going().map(words)]).toEqual(['ja:one', ['zh:one']])
    await v.choose({ lang: 'fr' })
    await fadesEnd()
    expect([seen(), going()]).toEqual(['ja:one', []])
    v.last.ok('one')
    await settle()
    expect([seen(), going().map(words)]).toEqual(['fr:one', ['ja:one']])
  })

  it('waits for nothing of the one before: its ask goes while the other is still on its way', async () => {
    const v = await visit()
    await v.choose({ lang: 'ja' })
    expect(v.asks.map((a) => a.lang)).toEqual(['zh', 'ja'])
    v.asks[0]?.ok('one')
    await settle()
    expect(seen()).toBe('original')
    v.asks[1]?.ok('one')
    await settle()
    expect(seen()).toBe('ja:one')
  })

  for (const [what, answer] of [
    ['refused for good', (a: Ask) => a.no({ afterMs: null, status: 403 })],
    ['answered with nothing', (a: Ask) => a.ok()],
  ] as const)
    it(`${what}: the one read is there until then, and the page is arXiv’s from then on, far and back too`, async () => {
      const v = await read1()
      await v.choose({ lang: 'ja', classes: { references: true } })
      expect(seen()).toBe('zh:one')
      answer(v.last)
      await settle()
      await fadesEnd()
      expect([seen(), going()]).toEqual(['original', []])
      await awayAndBack()
      expect(seen()).toBe('original')
    })

  it('refused for a while: the one read stays until there is an answer, the page far and back too', async () => {
    const v = await read1()
    await v.choose({ lang: 'ja' })
    v.last.no({ afterMs: 3_600_000, status: 429 })
    await settle()
    await awayAndBack()
    expect([seen(), going(), v.asks.length]).toEqual(['zh:one', [], 2])
  })

  it('answered for a part of the page: the page is the next language’s whole, what it has no translation for the original’s, as where it is read first', async () => {
    read.blocks = [
      { id: 'one', base: 700 },
      { id: 'two', base: 400 },
    ]
    const v = await read1()
    await v.choose({ lang: 'ja' })
    v.last.ok('one')
    await settle()
    await fadesEnd()
    expect(seen()).toBe('ja:one')
  })
})

describe('what to translate, chosen over a glance that is read', () => {
  const blocks: B[] = [
    { id: 'one', base: 700 },
    { id: 'ref', base: 400, of: ['reference'] },
  ]
  it('a kind put back to the original goes back to it alone, whatever becomes of a language asked with it', async () => {
    read.blocks = blocks
    const v = await visit()
    await v.choose({ classes: { references: true } })
    for (const a of v.asks) a.ok('one', 'ref')
    await settle()
    for (const a of v.asks) a.ok('one', 'ref')
    await settle()
    await fadesEnd()
    expect(seen()).toBe('zh:one zh:ref')
    await v.choose({ lang: 'ja', classes: { references: false } })
    v.last.no({ afterMs: 3_600_000 })
    await settle()
    await fadesEnd()
    expect(seen()).toBe('zh:one')
  })
})

describe('a language answered already, chosen again', () => {
  /** page 1 read in Chinese, then in Japanese */
  const both = async () => {
    const v = await read1()
    await v.choose({ lang: 'ja' })
    v.last.ok('one')
    await settle()
    await fadesEnd()
    expect(seen()).toBe('ja:one')
    return v
  }
  it('is there with nothing asked, though the visit’s allowance is spent', async () => {
    const v = await both()
    await v.choose({ lang: 'ko' })
    v.last.no({ afterMs: 3_600_000, status: 429 })
    await settle()
    await v.choose({ lang: 'zh' })
    expect([seen(), v.asks.length]).toEqual(['zh:one', 3])
  })

  it('and though the browser is offline', async () => {
    const v = await both()
    v.may = false
    v.g.run(false)
    await v.choose({ lang: 'zh' })
    expect([seen(), v.asks.length]).toEqual(['zh:one', 2])
  })
})

describe('a refusal of the host', () => {
  it('is of the language it was asked in: another chosen is asked at once; and it stands as that one is chosen again', async () => {
    const v = await read1()
    await v.choose({ lang: 'ja' })
    v.last.no({ afterMs: 3_600_000, status: 429 })
    await settle()
    await v.choose({ lang: 'ko' })
    v.last.ok('one')
    await settle()
    await fadesEnd()
    await v.choose({ lang: 'ja' })
    expect([seen(), v.asks.map((a) => a.lang)]).toEqual(['ko:one', ['zh', 'ja', 'ko']])
  })

  it('and one that comes late, of a language left meanwhile, holds nothing of the one asked for', async () => {
    const v = await read1()
    await v.choose({ lang: 'ja' })
    await v.choose({ lang: 'ko' })
    v.asks[1]?.no({ afterMs: null, status: 403 })
    await settle()
    v.last.ok('one')
    await settle()
    await fadesEnd()
    expect([seen(), v.asks.length]).toEqual(['ko:one', 3])
  })
})

describe('the network gone while a language is awaited', () => {
  const tick = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms)
    await settle()
  }
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  it('an ask that no answer comes to is sent again, however often, each time after twice as long, half a minute at most, the session’s own pace', async () => {
    const v = await read1()
    await v.choose({ lang: 'ja' })
    for (const s of [1, 2, 4, 8, 16, 30, 30, 30]) {
      const sent = v.asks.length
      v.last.no()
      await settle()
      await tick(s * 1000 - 1)
      expect(v.asks.length).toBe(sent)
      await tick(1)
      expect(v.asks.length).toBe(sent + 1)
    }
    v.last.ok('one')
    await settle()
    expect(seen()).toBe('ja:one')
  })

  it('stopped as the browser is offline, it asks nothing, however long: asked as it is back', async () => {
    const v = await read1()
    v.g.run(false)
    await v.choose({ lang: 'ja' })
    await tick(3_600_000)
    expect(v.asks.length).toBe(1)
    v.g.run(true)
    await settle()
    v.last.ok('one')
    await settle()
    expect([seen(), v.asks.length]).toEqual(['ja:one', 2])
  })

  it('back while the wait is long: asked at once as the glance goes on', async () => {
    const v = await read1()
    await v.choose({ lang: 'ja' })
    for (let i = 0; i < 4; i++) {
      v.last.no()
      await settle()
      await tick(9000)
    }
    const sent = v.asks.length
    v.last.no()
    await settle()
    v.g.run(false)
    v.g.run(true)
    await settle()
    expect(v.asks.length).toBe(sent + 1)
  })
})

describe('a final page over what was read', () => {
  /** page 1's content as the reader's composer names it */
  let content: PageContent
  const shows = async (c: PageContent) => {
    content = c
    now += 16
    stack.refresh(1)
    await settle()
  }
  beforeEach(async () => {
    content = own
    stack.contentOf = () => content
    await stack.layout(original as never, 1)
    near(1)
    view(1)
    await settle()
  })

  it('of another language goes over the one before in one fade, in reach from the start: its link takes the focus of the same link there', async () => {
    await shows(laid('zh'))
    await fadesEnd()
    pageOf().querySelector<HTMLElement>('a')?.focus()
    await shows(laid('ja'))
    expect([seen(), going().length]).toEqual(['ja:laid', 1])
    const at = document.activeElement
    expect([at?.closest('[inert]'), at?.closest('.axt-over')?.textContent]).toEqual([null, 'ja:laid'])
    const out = going()[0] as HTMLElement
    await fadesEnd()
    expect([seen(), going(), out.isConnected]).toEqual(['ja:laid', [], false])
  })

  it('has the page itself take the focus of a link it has none of, never the one going out', async () => {
    await shows(laid('zh'))
    await fadesEnd()
    pageOf().querySelector<HTMLElement>('a')?.focus()
    await shows(laid('ja', false))
    expect([going().length, document.activeElement === pageOf()]).toEqual([1, true])
  })

  it('is put in place once the one before it has gone: never two on their way out', async () => {
    await shows(laid('zh'))
    await fadesEnd()
    await shows(laid('ja'))
    await shows(laid('ko'))
    expect([seen(), going().length]).toEqual(['ja:laid', 1])
    await fadesEnd()
    expect([seen(), going().length]).toEqual(['ko:laid', 1])
  })

  it('waits while its reader has hold of the page, and comes as they let go of it', async () => {
    await shows(laid('zh'))
    await fadesEnd()
    const words = pageOf().querySelector('.axt-over')?.firstChild as Text
    document.getSelection()?.setBaseAndExtent(words, 0, words, 2)
    await shows(laid('ja'))
    expect(seen()).toBe('zh:laid')
    document.getSelection()?.removeAllRanges()
    document.dispatchEvent(new Event('selectionchange'))
    clock.tick(0)
    await settle()
    expect(seen()).toBe('ja:laid')
  })

  it('takes one drawn at the scale it stands at alone: a zoom while the next waits has it drawn again first', async () => {
    await shows(laid('zh'))
    await fadesEnd()
    const words = pageOf().querySelector('.axt-over')?.firstChild as Text
    document.getSelection()?.setBaseAndExtent(words, 0, words, 2)
    await shows(laid('ja'))
    holdDraws = true
    stack.setScale(2)
    document.getSelection()?.removeAllRanges()
    document.dispatchEvent(new Event('selectionchange'))
    clock.tick(0)
    await settle()
    expect(seen()).toBe('zh:laid')
    holdDraws = false
    await settle()
    expect(seen()).toBe('ja:laid')
  })

  it('out of view changes at once, and one going out as its page leaves the view goes with it', async () => {
    await shows(laid('zh'))
    await fadesEnd()
    await shows(laid('ja'))
    expect(going().length).toBe(1)
    view()
    expect(going()).toEqual([])
    await shows(laid('ko'))
    expect([seen(), going()]).toEqual(['ko:laid', []])
  })
})

describe('a glance whose page goes far as it is drawn', () => {
  it('leaves nothing that listens: none of it once the page is gone, its formulas and its words once it is back, none once the glance ends', async () => {
    let listening = 0
    const on = stack.on.bind(stack)
    stack.on = ((k: 'area', f: () => void) => {
      const off = on(k, f)
      if (k !== 'area') return off
      listening++
      return () => {
        listening--
        off()
      }
    }) as typeof stack.on
    const v = await visit()
    const refresh = stack.refresh.bind(stack)
    // (gone in the turn after its drawing is begun)
    stack.refresh = (n) => {
      refresh(n)
      stack.refresh = refresh
      queueMicrotask(() => {
        view()
        near()
      })
    }
    v.last.ok('one')
    await settle()
    expect([seen(), listening]).toEqual(['original', 0])
    near(1)
    await settle()
    view(1)
    await settle()
    expect([seen(), listening]).toEqual(['zh:one', 2])
    v.g.dispose()
    await settle()
    expect(listening).toBe(0)
  })
})

describe('the words of a glance, its text layer', () => {
  /** each picture in the slot: what is drawn of it, whether it is on its way out, and the text layers over it */
  const pictures = () =>
    [...pageOf().querySelectorAll<HTMLElement>('.axt-over')].map((x) =>
      [
        words(x.querySelector('svg') ?? x),
        x.closest('[inert]') ? 'out' : 'in',
        x.querySelectorAll('.textLayer').length,
      ].join(' '),
    )
  let notes: string[]
  const laidWords = () => notes.filter((x) => x.includes('.words'))
  const wording = (o: Partial<GlanceDeps> = {}) => {
    notes = []
    // (the frame the stack tells a picture's area in comes with the clock)
    Object.assign(clock, { frame: (f: () => void) => clock.later(f, 0), cancel: clock.clear })
    return visit({
      kit: { viewer: { TextLayerBuilder } } as never,
      served: {
        faces: { ready: async () => {}, classOf: () => 'f', familyOf: () => 'serif', fontOf: () => '100px serif' },
      } as never,
      note: (x) => void notes.push(x),
      ...o,
    })
  }

  it('are of the picture its reader has alone: none are made of one that goes out before it was looked at, nor is a turn asked for them', async () => {
    const turns = vi.fn(async (f: () => void) => f())
    vi.stubGlobal('scheduler', { postTask: turns })
    const v = await wording()
    v.last.ok('one')
    await settle()
    await v.choose({ lang: 'ja' })
    v.last.ok('one')
    await settle()
    clock.tick(0)
    await settle()
    expect([pictures(), laidWords()]).toEqual([['ja:one in 1', 'zh:one out 0'], ['p1.words']])
    expect(turns).toHaveBeenCalledTimes(1)
  })

  it('go with their picture where it goes as they are made: let go of, and told of nowhere', async () => {
    let [made, letGo] = [() => {}, 0]
    class Slow extends TextLayerBuilder {
      override async render() {
        await new Promise<void>((ok) => {
          made = ok
        })
        await super.render()
      }
      override cancel() {
        letGo++
      }
    }
    const v = await wording({ kit: { viewer: { TextLayerBuilder: Slow } } as never })
    v.last.ok('one')
    await settle()
    clock.tick(0)
    await settle()
    stack.contentOf = () => laid('zh')
    stack.refresh(1)
    await settle()
    await fadesEnd()
    made()
    await settle()
    expect([seen(), letGo, laidWords()]).toEqual(['zh:laid', 1, []])
  })

  describe('over the original’s own', () => {
    /** arXiv's text layer, as PDF.js lays it over the page the glance lies on; and whether the sheet has it out of the page, by the
     *  selector of its one rule */
    const original = () => {
      const page = Object.assign(document.createElement('div'), { className: 'page' })
      const layer = Object.assign(document.createElement('div'), { className: 'textLayer', tabIndex: 0 })
      layer.append('Its own words.')
      page.append(layer)
      pageOf().querySelector('.axt-slot-view')?.append(page)
      return layer
    }
    const rule = /^([^{}\n]*\.page > \.textLayer) \{ display: none; \}$/m.exec(READER_CSS)?.[1] ?? 'none'
    const hidden = () => !!document.querySelector(rule)
    const turn = async () => {
      clock.tick(0)
      await settle()
    }
    beforeEach(() => document.body.classList.add('axt-reader'))
    afterEach(() => document.body.classList.remove('axt-reader'))

    it('take its place as they are there and no sooner, each picture’s its own: until then it is there to find and to read', async () => {
      const v = await wording()
      original()
      v.last.ok('one')
      await settle()
      expect([pictures(), hidden()]).toEqual([['zh:one in 0'], false])
      await turn()
      expect([pictures(), hidden()]).toEqual([['zh:one in 1'], true])
      await v.choose({ lang: 'ja' })
      v.last.ok('one')
      await settle()
      expect([pictures(), hidden()]).toEqual([['ja:one in 0', 'zh:one out 1'], false])
      await turn()
      expect([pictures(), hidden()]).toEqual([['ja:one in 1', 'zh:one out 1'], true])
    })

    it('leave it for good where they cannot be laid', async () => {
      class Fails extends TextLayerBuilder {
        override async render() {
          throw new Error('no layer')
        }
      }
      const v = await wording({ kit: { viewer: { TextLayerBuilder: Fails } } as never })
      original()
      v.last.ok('one')
      await settle()
      await turn()
      expect([pictures(), hidden(), laidWords()]).toEqual([['zh:one in 0'], false, ['p1.words.failed']])
    })

    it('hand the focus it had to the page, never to none', async () => {
      const v = await wording()
      original().focus()
      v.last.ok('one')
      await settle()
      expect(document.activeElement?.className).toBe('textLayer')
      await turn()
      expect([hidden(), document.activeElement === pageOf()]).toEqual([true, true])
    })

    it('leave the focus they have to the page as another picture takes their place', async () => {
      const v = await wording()
      v.last.ok('one')
      await settle()
      await turn()
      const layer = Object.assign(pageOf().querySelector('.textLayer') as HTMLElement, { tabIndex: 0 })
      layer.focus()
      expect(document.activeElement === layer).toBe(true)
      await v.choose({ lang: 'ja' })
      v.last.ok('one')
      await settle()
      expect([pictures()[0], document.activeElement === pageOf()]).toEqual(['ja:one in 0', true])
    })

    it('wait while its reader has it in hand, and come once they let go', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
      try {
        const v = await wording()
        const pass = async (ms: number) => {
          await vi.advanceTimersByTimeAsync(ms)
          await turn()
        }
        const layer = original()
        await pass(1000)
        v.last.ok('one')
        await settle()
        document.getSelection()?.selectAllChildren(layer)
        for (let i = 0; i < 4; i++) await pass(SETTLE_MS)
        expect([pictures(), hidden(), String(document.getSelection())]).toEqual([
          ['zh:one in 0'],
          false,
          'Its own words.',
        ])
        document.getSelection()?.removeAllRanges()
        await pass(SETTLE_MS)
        await pass(SETTLE_MS)
        expect([pictures(), hidden()]).toEqual([['zh:one in 1'], true])
      } finally {
        vi.useRealTimers()
      }
    })

    it('come under a selection that goes on into a page with none of the original’s on it, a copy of the left’s: it finds them there', async () => {
      const v = await wording()
      v.last.ok('one')
      await settle()
      document.getSelection()?.selectAllChildren(pageOf().parentElement as Element)
      await turn()
      expect([pictures(), laidWords()]).toEqual([['zh:one in 1'], ['p1.words']])
    })
  })

  it('are made in a turn of their own, and not at all where the final page comes before it is given, or the page goes as it is', async () => {
    for (const [what, meanwhile, then, layers, noted] of [
      ['nothing', () => {}, () => {}, 1, ['p1.words']],
      [
        'the final page',
        () => {
          stack.contentOf = () => laid('zh')
          stack.refresh(1)
        },
        () => {},
        0,
        [],
      ],
      ['the end', () => {}, () => stack.dispose(), 0, []],
    ] as const) {
      const turns: (() => void)[] = []
      vi.stubGlobal('scheduler', { postTask: (f: () => void) => new Promise<void>((ok) => turns.push(() => ok(f()))) })
      let made = 0
      class Counted extends TextLayerBuilder {
        constructor(o: TextLayerBuilder['told']) {
          super(o)
          made++
        }
      }
      const v = await wording({ kit: { viewer: { TextLayerBuilder: Counted } } as never })
      v.last.ok('one')
      await settle()
      clock.tick(0)
      await settle()
      expect([what, pictures(), turns.length]).toEqual([what, ['zh:one in 0'], 1])
      meanwhile()
      await settle()
      turns[0]?.()
      // (in the task its turn is given in, before it is taken)
      then()
      await settle()
      expect([what, made, laidWords()]).toEqual([what, layers, noted])
      v.g.dispose()
      if (what !== 'the end') await fadesEnd()
    }
  })

  describe('wait for the scroll to end', () => {
    // (the stack's clock and the glance's are one, the browser's: both run by hand)
    const pass = async (ms: number) => {
      clock.tick(ms)
      await vi.advanceTimersByTimeAsync(ms)
      await settle()
    }
    /** a glance there, a pane scrolled as it came: `scrolls`, scrolled again now */
    const scrolling = async () => {
      let at = 0
      const v = await wording({ scrolledAt: () => at })
      await pass(1000)
      const scrolls = () => {
        at = performance.now()
      }
      scrolls()
      v.last.ok('one')
      await settle()
      return scrolls
    }
    beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }))
    afterEach(() => void vi.useRealTimers())

    it('however slow: none are made while a pane moves, the pages near it the same all the while', async () => {
      const scrolls = await scrolling()
      for (let i = 0; i < 20; i++) {
        await pass(50)
        scrolls()
      }
      expect([pictures(), laidWords()]).toEqual([['zh:one in 0'], []])
      await pass(SETTLE_MS - 1)
      expect(laidWords()).toEqual([])
      // (and the turn after)
      await pass(2)
      expect([pictures(), laidWords()]).toEqual([['zh:one in 1'], ['p1.words']])
    })

    it('and are of the pages in view then: one scrolled past has its own as it comes back', async () => {
      const scrolls = await scrolling()
      await pass(50)
      view()
      scrolls()
      await pass(3 * SETTLE_MS)
      expect([pictures(), laidWords()]).toEqual([['zh:one in 0'], []])
      view(1)
      scrolls()
      await pass(SETTLE_MS - 1)
      expect(laidWords()).toEqual([])
      await pass(2)
      expect([pictures(), laidWords()]).toEqual([['zh:one in 1'], ['p1.words']])
    })

    it('and for nothing else: made once the panes have stood, though pages go on coming near and none of them is drawn', async () => {
      await scrolling()
      holdDraws = true
      for (let i = 0; i < 4; i++) {
        near(1, ...(i % 2 ? [] : [2]))
        await pass(50)
      }
      expect([pictures(), laidWords()]).toEqual([['zh:one in 1'], ['p1.words']])
    })
  })

  it('stay on the picture they were selected in, the view scrolled, pages coming near and another picture ready for its place', async () => {
    const v = await wording()
    v.last.ok('one')
    await settle()
    clock.tick(0)
    await settle()
    const layer = pageOf().querySelector('.textLayer') as HTMLElement
    document.getSelection()?.selectAllChildren(layer)
    const picked = String(document.getSelection())
    expect(picked).toContain('zh:one')
    const stays = async () => {
      await settle()
      return [layer.isConnected && !layer.closest('[inert]'), String(document.getSelection()) === picked]
    }
    pageOf().parentElement?.parentElement?.dispatchEvent(new Event('scroll'))
    near(1, 2)
    near(1)
    expect(await stays()).toEqual([true, true])
    await v.choose({ lang: 'ja' })
    v.last.ok('one')
    expect(await stays()).toEqual([true, true])
    expect(pictures()).toEqual(['zh:one in 1'])
    // (let go of, the other is there, whole: it had been ready, and waited for the hand alone)
    document.getSelection()?.removeAllRanges()
    document.dispatchEvent(new Event('selectionchange'))
    clock.tick(0)
    await settle()
    expect([pictures()[0], !!layer.closest('[inert]')]).toEqual(['ja:one in 0', true])
  })
})

describe('a build without the glance', () => {
  it('has the same one picture of a page, and leaves nothing of one going out as the reader closes', async () => {
    vi.stubGlobal('__AXT_GLANCE__', false)
    vi.resetModules()
    stack.dispose()
    PageView.all = []
    Observer.all = []
    openStack((await import('../src/stack/stack.ts')).createStack)
    let content = laid('zh')
    stack.contentOf = () => content
    await stack.layout(original as never, 1)
    near(1)
    view(1)
    await settle()
    content = laid('ja')
    now += 16
    stack.refresh(1)
    await settle()
    expect([seen(), going().map((x) => x.textContent)]).toEqual(['ja:laid', ['zh:laid']])
    const slot = pageOf()
    stack.dispose()
    expect([slot.querySelectorAll('.axt-over').length, slot.querySelectorAll('[inert]').length]).toEqual([0, 0])
  })
})

describe('the composer over the real stack', () => {
  /** page 1 has a figure's words under its paragraph, page 2 a paragraph alone */
  const part = (page: number) => {
    const units = [
      { ord: page, kind: 'para', text: `u${page}` },
      ...(page === 1 ? [{ ord: 9, kind: 'figure', text: 'f1' }] : []),
    ]
    return {
      format: 1,
      page,
      paper: { faces: { fonts: [] } },
      flows: units.map((u) => [{ ...u, lines: [[page, 0, 50, 300, 700, 708, 698, 50, 300, 0]] }]),
    } as never
  }
  /** a target's rows: every page's, none, or those of the units named, given and ended by the test; `as`: a row stated anew, by its unit */
  const rowsOf = (target: string, ok: boolean | string[]) => {
    const on = new Set<() => void>()
    const as: Record<string, string> = {}
    const has = Array.isArray(ok) ? ok : null
    const r = {
      target,
      done: ok === true,
      get: (id: string) =>
        (has ? has.includes(id) : ok) ? ({ id, ok: true, content: [], by: 't', as: as[id] ?? '' } as never) : undefined,
      on: (f: () => void) => {
        on.add(f)
        return () => on.delete(f)
      },
      come(...ids: string[]) {
        has?.push(...ids)
        for (const f of [...on]) f()
      },
      again(id: string, words: string) {
        as[id] = words
        for (const f of [...on]) f()
      },
      end() {
        r.done = true
        for (const f of [...on]) f()
      },
    }
    return r
  }
  /** a paper of two pages, page 1 in view: the target and the rows its reader goes on with; `cover`, what lies over a page's
   *  original */
  async function paperOf(cover: (n: number) => CoverContent | null = () => null) {
    let target = 'de'
    const lay: Lay = (p, rows) => {
      const units = (p as unknown as { flows: { ord: number; text: string }[][] }).flows.flat()
      const lacks = rows.done ? [] : units.filter((u) => !rows.get(u.text)).map((u) => u.text)
      return {
        page: p.page,
        wait: { rows: lacks, faces: [] },
        members: units.map(({ ord, text }) => {
          const ok = rows.get(text)?.ok
          const as = (rows.get(text) as { as?: string } | undefined)?.as ?? ''
          const line = [700, 50, 300, [{ s: `${target}:${text}${as};`, x: 50, face: 'sans', size: 10 }]]
          return {
            ord,
            page: p.page,
            state: ok ? 'laid' : 'none',
            off: ok ? 1 : 0,
            lines: ok ? [line] : [],
            lit: { left: [], right: [], own: [] },
          }
        }),
        links: [],
      } as never
    }
    const composer = createComposer({
      stack,
      kit,
      faces: {
        classOf: () => 'f',
        familyOf: () => 'sans-serif',
        fontOf: () => '1px x',
        probeFace: async () => null,
        ready: async () => {},
        dispose: () => {},
      },
      lay,
      unlaid: 'original',
      lang: () => target,
      links: { open: () => {}, follow: () => {}, unnamed: () => 'Link' },
      clock,
      original: (n: number) => ({ ...own, cover: cover(n) }),
    } as never)
    disposers.unshift(() => composer.dispose())
    const groups = {
      allOn: Promise.resolve({}),
      laid: Promise.resolve({}),
      crops: Promise.resolve({}),
      ready: Promise.resolve(),
      has: () => true,
      holds: () => true,
      size: 10,
      set: () => [],
      clear: () => {},
    }
    composer.setDocuments({ original: original as never, composed: original as never, groups: groups as never })
    await stack.layout(original as never, 1)
    near(1)
    view(1)
    const layer = { pages: 2, part: async (n: number) => part(n) }
    const to = async (lang: string, ok: boolean | string[]) => {
      target = lang
      const rows = rowsOf(lang, ok)
      composer.setLayer(layer, rows as never)
      now += 16
      await settle()
      return rows
    }
    return { composer, to }
  }
  /** the same, read in German */
  async function read1() {
    const paper = await paperOf()
    const rows = await paper.to('de', true)
    await fadesEnd()
    expect(seen()).toBe('de:f1 de:u1')
    return { ...paper, rows }
  }
  const FIGURES_OFF = { figures: false, tables: true, heads: true, references: false, names: false }
  const TABLES_OFF = { ...FIGURES_OFF, figures: true, tables: false }
  it('a target that ends with nothing for a page leaves the translation read there, the page far and back too', async () => {
    const { composer, to } = await read1()
    const ja = await to('ja', false)
    ja.end()
    await settle()
    clock.tick(10_000)
    await settle()
    expect([seen(), composer.muted(1)]).toEqual(['de:f1 de:u1', true])
    await awayAndBack()
    expect(seen()).toBe('de:f1 de:u1')
  })

  it('and where nothing of it was kept off the view: the page is drawn again as it was read', async () => {
    stack.dispose()
    PageView.all = []
    Observer.all = []
    openStack(createStack, 0)
    const { to } = await read1()
    ;(await to('ja', false)).end()
    await awayAndBack()
    expect(seen()).toBe('de:f1 de:u1')
  })

  it('a kind put back to the original goes from the page that has it, at once and by itself, though the target asked has nothing of the page: a page with none of it is not drawn again', async () => {
    const { composer, to } = await read1()
    ;(await to('ja', false)).end()
    await settle()
    const made = PageView.all.length
    composer.setClasses(TABLES_OFF)
    await settle()
    expect([seen(), going(), PageView.all.length]).toEqual(['de:f1 de:u1', [], made])
    composer.setClasses({ ...TABLES_OFF, figures: false })
    now += 16
    await settle()
    expect([seen(), going().map(words)]).toEqual(['de:u1', ['de:f1 de:u1']])
    await fadesEnd()
    await awayAndBack()
    expect(seen()).toBe('de:u1')
  })

  it('and in the language it is read in, the page laid once: the original itself where nothing else of it was translated', async () => {
    const { composer } = await read1()
    composer.setClasses(FIGURES_OFF)
    now += 16
    await settle()
    expect(seen()).toBe('de:u1')
    await fadesEnd()
    expect([seen(), composer.muted(1)]).toEqual(['de:u1', false])
  })

  it('a page whose rows are not in is given its glance though the paper’s layer is, and gives way to its final one in place; one whose rows are in is asked nothing', async () => {
    let waits = (_n: number) => true
    const v = await visit({ may: (n) => waits(n) })
    v.last.ok('one')
    await settle()
    await fadesEnd()
    const { composer, to } = await paperOf((n) => v.g.cover(n))
    waits = composer.waits
    composer.on('waits', () => v.g.run(true))
    const rows = await to('zh', ['u1', 'f1'])
    await fadesEnd()
    expect([seen(1), v.asks.map((a) => a.page)]).toEqual(['zh:f1 zh:u1', [1]])
    // (turned to page 2, its row not in: its glance, over arXiv's page)
    read.blocks = [{ id: 'two', base: 600 }]
    view(2)
    near(1, 2)
    now += 16
    await settle()
    expect([seen(2), v.asks.map((a) => a.page)]).toEqual(['original', [1, 2]])
    v.last.ok('two')
    await settle()
    await fadesEnd()
    expect(seen(2)).toBe('zh:two')
    // (its row in: the final page over it, in one fade)
    now += 16
    rows.come('u2')
    await settle()
    expect([seen(2), going(2).map(words)]).toEqual(['zh:u2', ['zh:two']])
    await fadesEnd()
    expect([seen(1), seen(2), v.asks.length]).toEqual(['zh:f1 zh:u1', 'zh:u2', 2])
  })

  it('a page whose rows are in as it is turned to is asked nothing while it is drawn, nor one that keeps another language’s final page', async () => {
    let waits = (_n: number) => false
    const v = await visit({ may: (n) => waits(n) })
    const { composer, to } = await paperOf((n) => v.g.cover(n))
    waits = composer.waits
    composer.on('waits', () => v.g.run(true))
    await to('zh', true)
    await fadesEnd()
    holdDraws = true
    view(2)
    near(1, 2)
    await settle()
    expect([seen(2), composer.waits(2), v.asks]).toEqual(['original', false, []])
    holdDraws = false
    view(1)
    await settle()
    await to('ja', [])
    expect([seen(1), composer.waits(1), v.asks]).toEqual(['zh:f1 zh:u1', false, []])
  })

  it('a page is the final one’s alone once that is on screen: a kind put back then leaves the original there, not the glance read before in another language', async () => {
    read.blocks = [
      { id: 'one', base: 700 },
      { id: 'figure', base: 410, of: ['figure'] },
    ]
    let waits = (_n: number) => true
    const v = await visit({ may: (n) => waits(n) })
    v.last.ok('one', 'figure')
    await settle()
    await fadesEnd()
    const { composer, to } = await paperOf((n) => v.g.cover(n))
    waits = composer.waits
    composer.on('waits', () => v.g.run(true))
    await to('zh', [])
    expect(seen()).toBe('zh:figure zh:one')
    // (the next language: its glance refused, and of its final page the figure's words alone)
    const ja = await to('ja', ['f1'])
    await v.choose({ lang: 'ja' })
    v.last.no({ afterMs: 3_600_000, status: 429 })
    now += 16
    ja.end()
    await settle()
    await fadesEnd()
    expect([seen(), v.g.cover(1)]).toEqual(['ja:f1', null])
    const saw: string[] = []
    disposers.push(stack.on('shown', () => saw.push(seen())))
    composer.setClasses(FIGURES_OFF)
    await v.choose({ classes: FIGURES_OFF })
    now += 16
    await settle()
    await fadesEnd()
    expect([seen(), saw]).toEqual(['original', ['original']])
  })

  it('a page waits by the rows in now, not by those there were as it was laid: none, before it is laid again', async () => {
    const { composer, to } = await paperOf()
    const rows = await to('de', [])
    expect(composer.waits(1)).toBe(true)
    rows.come('u1')
    expect(composer.waits(1)).toBe(true)
    rows.come('f1')
    expect(composer.waits(1)).toBe(false)
    await settle()
    expect(seen()).toBe('de:f1 de:u1')
  })

  it('a paragraph’s row stated anew, of the language and the translator read: the page alone is laid again, over the one read in one fade, never by way of the original', async () => {
    const { rows } = await read1()
    const saw: string[] = []
    const off = stack.on('shown', ({ key }) => saw.push(key.split(':')[0] as string))
    now += 16
    holdDraws = true
    rows.again('u1', 'x')
    await settle()
    expect([seen(), going()]).toEqual(['de:f1 de:u1', []])
    holdDraws = false
    await settle()
    expect([seen(), going().map(words)]).toEqual(['de:f1 de:u1x', ['de:f1 de:u1']])
    await fadesEnd()
    expect([seen(), going(), saw]).toEqual(['de:f1 de:u1x', [], ['laid']])
    off()
  })

  it('a page drawn waits for its reader’s hand as long as that takes, and is there as they let go, with no scroll', async () => {
    const { to } = await read1()
    const held = pageOf().querySelector('.axt-over text') as Element
    document.getSelection()?.setBaseAndExtent(held, 0, held, 1)
    await to('ja', true)
    clock.tick(120_000)
    await settle()
    expect(seen()).toBe('de:f1 de:u1')
    document.getSelection()?.removeAllRanges()
    document.dispatchEvent(new Event('selectionchange'))
    clock.tick(0)
    await settle()
    expect(seen()).toBe('ja:f1 ja:u1')
  })

  it('a page far as another target is asked comes back in the one it was read in, and gives way to its own once that is there', async () => {
    const { to } = await read1()
    view()
    near()
    holdDraws = true
    await to('ja', true)
    near(1)
    view(1)
    await settle()
    expect([seen(), going()]).toEqual(['de:f1 de:u1', []])
    holdDraws = false
    now += 16
    await settle()
    expect([seen(), going().map(words)]).toEqual(['ja:f1 ja:u1', ['de:f1 de:u1']])
  })
})

describe('a reader closed while a page changes, and opened again', () => {
  it('leaves nothing of the one before: no picture, no pixels, no clock, and no answer of it on a page', async () => {
    const v = await read1()
    await v.choose({ lang: 'ja' })
    v.last.ok('one')
    await settle()
    await v.choose({ lang: 'ko' })
    const slot = pageOf()
    const canvases = [...slot.querySelectorAll<HTMLCanvasElement>('.axt-over canvas')]
    expect(going().length).toBe(1)
    for (const f of disposers.splice(0)) f()
    expect([slot.querySelectorAll('.axt-over').length, slot.querySelectorAll('[inert]').length]).toEqual([0, 0])
    expect([canvases.length > 1, canvases.filter((c) => c.width).length]).toEqual([true, 0])
    PageView.all = []
    Observer.all = []
    openStack()
    const again = await visit()
    v.last.ok('one')
    await settle()
    expect(seen()).toBe('original')
    again.last.ok('one')
    await settle()
    expect(seen()).toBe('zh:one')
  })
})
