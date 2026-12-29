// A better translation of the paper read, taken without a reload (docs/PDF-READER.md §11.5): our server serves another whole
// translation than the one shown whole; the reader reads its rows with nothing of the page changed, and takes the whole paper's
// at the first break in the reading (a jump, the page out of sight, or a pane at rest a screen or more from where it stood as the
// rows were in), never while the eyes rest there, text of it is selected or a file is made of it. Over a stand-in of our server: the follow's streams the test writes, the fixture's
// layer (s1-columns: its head, its units), rows the test makes. PDF.js, the panes and the composer are stood in for, the
// composer's by what it is given: a generation is a call of its `setLayer`, what a page would show the rows of its source.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type PaperDoc as Doc, read, type Row, type Units } from '@readarxiv/format'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RowsSource } from '../src/compose/composer.ts'
import { DEFAULTS } from '../src/prefs.ts'
import type { Reader } from '../src/reader.ts'
import { layerOf, paperDoc, prepareOf, runOf } from './helpers/doc.ts'
import { pass } from './helpers/pass.ts'

const { seen } = vi.hoisted(() => ({
  seen: {
    on: [] as [string, (e: object) => void][],
    /** the rows of each generation of the composer's, in order, and how many each held as it was told */
    layers: [] as (RowsSource | null)[],
    held: [] as number[],
    /** where each pane stands, in views of its height, and the one last scrolled, the left until one is: the place read is its */
    y: { left: 0, right: 0 },
    driver: 'left' as 'left' | 'right',
    /** the one pane shown; null: both */
    only: null as 'left' | 'right' | null,
    /** the end of the file being made */
    file: null as (() => void) | null,
  },
}))
/** a stand-in every call of which is answered: `own` its own answers */
const stubOf = vi.hoisted(
  () =>
    (own: Record<string, unknown>): object =>
      new Proxy(
        {},
        { get: (_, name) => (name === 'then' ? undefined : name in own ? own[name as string] : () => () => null) },
      ),
)
vi.mock('../src/pdfjs/kit.ts', async (real) => ({
  ...(await real<object>()),
  loadKit: () => Promise.resolve(stubOf({ sheet: '', lib: {}, options: (role: string) => ({ role }), workers: 0 })),
}))
vi.mock('../src/bytes/ranged.ts', async (real) => ({
  ...(await real<object>()),
  openRanged: () => ({
    promise: Promise.resolve({
      numPages: 2,
      getMetadata: async () => null,
      getOutline: async () => null,
      getDestination: async () => null,
    }),
    opened: true,
    onProgress: null,
    destroy: async () => {},
  }),
}))
vi.mock('../src/panes/panes.ts', async (real) => ({
  ...(await real<object>()),
  createPanes: () =>
    stubOf({
      on: (k: string, f: (e: object) => void) => {
        seen.on.push([k, f])
        return () => {}
      },
      // (a pane not shown is read as the one that is)
      reading: (of = seen.driver, side = seen.only ?? of) => ({ page: 1, at: seen.y[side], side }),
      inView: (at: { at: number; side: 'left' | 'right' }, _: null, views: number) =>
        Math.abs(at.at - seen.y[seen.only ?? at.side]) < views,
      containerOf: () => document.createElement('div'),
      left: stubOf({ pages: 2, near: () => false }),
      right: stubOf({ pages: 2, near: () => false, inView: () => false }),
    }),
}))
vi.mock('../src/compose/composer.ts', async (real) => ({
  ...(await real<object>()),
  createComposer: () =>
    stubOf({
      setLayer(_: object | null, rows: RowsSource | null) {
        seen.layers.push(rows)
        seen.held.push(rows?.done ? IDS.filter((id) => rows.get(id)).length : 0)
      },
      generation: () => seen.layers.length,
      laid: () => null,
      page: () => null,
      member: () => null,
      settled: () => false,
      muted: () => false,
      probe: () => ({}),
    }),
}))
vi.mock('../src/compose/highlight.ts', () => ({ createHighlight: () => stubOf({}) }))
vi.mock('../src/preview/wire.ts', () => ({ wirePreviews: () => stubOf({}), citesFileOf: () => null }))
vi.mock('../src/compose/served.ts', () => ({ createServed: () => ({ faces: stubOf({}) }) }))
vi.mock('../src/compose/typeset.ts', () => ({
  warmTypeset: () => [],
  pastFootOf: () => undefined,
  typesetLay: async () => () => ({ page: 1, wait: { rows: [], faces: [] }, members: [], links: [] }),
}))
vi.mock('../src/compose/groups.ts', () => ({ groupsOf: () => ({ ready: Promise.resolve() }) }))
vi.mock('../src/export/run.ts', () => ({
  exportFromReader: () => new Promise<object>((go) => (seen.file = () => go({}))),
}))
const { openReader } = await import('../src/reader.ts')
// (the code stood in for that a reader asks for as it opens, there before one does: `pass` waits for no stand-in still being made)
await Promise.all([
  import('../src/compose/composer.ts'),
  import('../src/compose/highlight.ts'),
  import('../src/compose/served.ts'),
  import('../src/compose/typeset.ts'),
  import('../src/compose/groups.ts'),
  import('../src/preview/wire.ts'),
])

const SEG = '2600_00001v1',
  TARGET = 'de',
  FAST = 'fa57fa57fa57',
  BETTER = 'be77e4be77e4'
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const BUNDLE = join(dirname(fileURLToPath(import.meta.url)), '../e2e/fixtures/s1-columns/bundle')
const fileOf = (end: string) =>
  new Uint8Array(readFileSync(join(BUNDLE, readdirSync(BUNDLE).find((f) => f.endsWith(end)) as string)))
const at = (dir: string, b: Uint8Array) => ({ path: `${dir}/${sha(b)}`, sha256: sha(b), bytes: b.length })
const HEAD = fileOf('.head'),
  UNITS = fileOf('.units')
const CATALOG = at(`p/${SEG}/x`, HEAD),
  UNIT_REFS = [at(`p/${SEG}/x`, UNITS)]
/** the units translated, by id */
const IDS = (read('units', UNITS) as Units).units.filter((u) => !u.kept).map((u) => u.id)
const HALF = Math.ceil(IDS.length / 2)
/** a rows object of translation `by` over these units */
function rowsObject(by: string, ids: readonly string[]) {
  const rows: Row[] = ids.map((id) => ({ id, ok: true, content: [{ t: 'text', s: `${by} ${id.slice(0, 6)}` }], by }))
  const bytes = new TextEncoder().encode(JSON.stringify({ format: 1, rows }))
  return { bytes, ref: at(`r/${SEG}/${TARGET}/${by}`, bytes) }
}
type Rows = ReturnType<typeof rowsObject>
/** the paper's document: its layer, and the target's run by `translator`, ended with these rows (or as `run` states it) */
const docOf = (rev: number, translator: string, rows: Rows[], run: Partial<Doc['targets'][string]> = {}) =>
  paperDoc({
    rev,
    prepare: prepareOf({ state: 'done', units: UNIT_REFS }),
    layer: layerOf({ catalog: CATALOG, units: UNIT_REFS }),
    targets: {
      [TARGET]: runOf({
        state: 'done',
        translator,
        units: UNIT_REFS,
        rows: rows.map((r) => r.ref),
        done: IDS.length,
        total: IDS.length,
        ...run,
      }),
    },
  })

/** our server, stood in for: each ask of the paper's document a stream the test writes, the objects by path, one refused by the
 *  network until it is served again */
function server() {
  const objects = new Map<string, Uint8Array>([
    [CATALOG.path, HEAD],
    [UNIT_REFS[0]?.path as string, UNITS],
  ])
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const followed: string[] = [],
    asked: string[] = []
  const refused = new Set<string>(),
    waiting = new Map<string, () => void>()
  return {
    followed,
    refused,
    asks: (o: Rows) => asked.filter((p) => p === o.ref.path).length,
    serve(...os: Rows[]) {
      for (const o of os) {
        objects.set(o.ref.path, o.bytes)
        waiting.get(o.ref.path)?.()
      }
    },
    async fetch(url: string): Promise<Response> {
      if (url.startsWith('/api/v2/papers/')) {
        followed.push(url)
        return new Response(new ReadableStream<Uint8Array>({ start: (c) => void streams.push(c) }), {
          headers: { 'content-type': 'text/event-stream' },
        })
      }
      const path = url.slice('/api/v2/o/'.length)
      asked.push(path)
      if (refused.has(path)) throw new TypeError('network')
      // (one not there yet is answered once it is)
      if (!objects.has(path)) await new Promise<void>((go) => waiting.set(path, go))
      return new Response(objects.get(path)?.slice())
    },
    /** the last ask's one document, in which nothing runs: `again` when our server says to ask next, in the same frame */
    tell(d: Doc, again?: number) {
      const c = streams.pop()
      if (!c) throw new Error('our server is not asked')
      c.enqueue(new TextEncoder().encode(`${again ? `retry: ${again}\n` : ''}data: ${JSON.stringify(d)}\n\n`))
      c.close()
    },
  }
}

let reader: Reader | null = null
let hidden = false
beforeEach(() => {
  seen.on.length = seen.layers.length = seen.held.length = 0
  seen.y = { left: 0, right: 0 }
  seen.driver = 'left'
  seen.only = null
  seen.file = null
  hidden = false
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (hidden ? 'hidden' : 'visible'))
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
})
afterEach(async () => {
  reader?.close()
  reader = null
  await pass()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.useRealTimers()
})
const AGAIN = 20_000
/** the translations whose rows the pages are laid over now, and how many units have one */
const shown = () => {
  const by = IDS.map((id) => {
    const r = seen.layers.at(-1)?.get(id)
    return r?.ok ? r.by : undefined
  })
  return { by: [...new Set(by)], units: by.filter(Boolean).length }
}
const ALL = (by: string) => ({ by: [by], units: IDS.length })
const told = (k: string, side: 'left' | 'right' = 'right') => {
  for (const [on, f] of seen.on) if (on === k) f({ side })
  return pass()
}
/** a pane scrolled by so many views, and at rest after it (`rest`), as the panes tell it: before the other is levelled with it,
 *  which it never is where the two scroll apart */
const scroll = async (views = 1, rest = true, side: 'left' | 'right' = 'right') => {
  seen.y[side] += views
  seen.driver = side
  await told('scrolled', side)
  if (rest) await told('rested', side)
}
/** the display chosen, as the panes tell it changed */
const display = async (r: Reader, d: 'original' | 'bilingual') => {
  r.do({ do: 'set', prefs: { display: d } })
  await pass()
  await told('display')
}
/** the right pane alone shown, or both again, as the panes tell it: at once, while they stand as they did, and once they are laid,
 *  a pane shown again where the other stands. `rest`: a pane whose scroll ended before the change rests between the two */
const alone = async (r: Reader, on: boolean, rest?: 'left' | 'right') => {
  r.do({ do: 'set', prefs: { display: on ? 'translation' : 'bilingual' } })
  await pass()
  seen.only = on ? 'right' : null
  await told('display')
  await told('relaid')
  if (rest) await told('rested', rest)
  if (!on) seen.y.left = seen.y.right
  await told('relaid')
}
const jump = (r: Reader) => {
  r.do({ do: 'page', side: 'right', page: 2, jump: true })
  return pass()
}
const sight = (on: boolean) => {
  hidden = !on
  document.dispatchEvent(new Event('visibilitychange'))
  return pass()
}
/** a reader whose paper is translated whole by the fast translator, a better one on its way: our server names when to ask next */
async function opened(s: ReturnType<typeof server>, fast: Rows[], run: Partial<Doc['targets'][string]> = {}) {
  const root = document.createElement('div')
  document.body.append(root)
  reader = openReader(root, {
    host: {
      fetch: (u) => s.fetch(u),
      original: (ref) => `https://arxiv.org/pdf/${ref}`,
      origins: () => [{ name: 'one', url: 'https://one.test/pdf/2600.00001v1' }],
      unproven: async () => 'same',
      prefs: {
        read: async () => ({ ...DEFAULTS, display: 'bilingual', target: TARGET }),
        write: async () => {},
        watch: () => () => {},
      },
    },
    paper: '2600.00001v1',
    visit: { display: 'bilingual', target: TARGET },
    pdfLib: async () => ({}),
  } as Parameters<typeof openReader>[1])
  await pass()
  s.serve(...fast)
  s.tell(docOf(7, FAST, fast, run), run.state === 'running' ? undefined : AGAIN)
  await pass(2000)
  expect(reader.state().rows).toMatchObject({
    s: run.state === 'running' ? 'arriving' : 'complete',
    got: IDS.length,
    lost: 0,
  })
  expect(shown().units).toBe(IDS.length)
  return reader
}
/** opened, and the better translation told in answer to the next ask, its rows read */
async function waiting(s: ReturnType<typeof server>, better: Rows[], fast = [rowsObject(FAST, IDS)]) {
  const r = await opened(s, fast)
  s.serve(...better)
  await pass(AGAIN)
  s.tell(docOf(8, BETTER, better))
  await pass(1000)
  return r
}
const whole = [rowsObject(BETTER, IDS)]

describe('a better translation of the paper read (docs/PDF-READER.md §11.5)', () => {
  it('is asked for at the time our server names, and its rows read with nothing of the page changed however long the eyes rest, or move by a few lines at a time', async () => {
    const s = server()
    const r = await waiting(s, whole)
    // (the follow names the translation held, as ever: which one is served is our server's to say)
    const url = `/api/v2/papers/${SEG}?f=1&t=${TARGET}`
    expect(s.followed).toEqual([url, `${url}&c=${FAST}`])
    expect(s.asks(whole[0] as Rows)).toBe(1)
    const layers = seen.layers.length
    await pass(30 * 60_000)
    for (const by of [0.1, 0.1, 0.3, 0.4]) await scroll(by)
    // (a zoom: the panes scroll and come to rest, the place read where it was)
    await scroll(0)
    // (a screen on, and still moving)
    await scroll(0.4, false)
    expect([shown(), seen.layers.length, s.followed.length]).toEqual([ALL(FAST), layers, 2])
    // (nothing told of a translation under way or stopped)
    expect(r.state().rows).toMatchObject({ s: 'arriving', waits: false, got: IDS.length, lost: 0 })
  })
  it.each([
    ['a scroll over, a screen on', () => scroll()],
    ['a scroll over, a screen back', () => scroll(-1)],
    ['the last of several, a screen on together', async () => (await scroll(0.4), await scroll(0.4), scroll(0.3))],
    ['a jump', jump],
    ['the page put out of sight', () => sight(false)],
    ['the original shown alone', (r) => display(r, 'original')],
  ] as [string, (r: Reader) => Promise<unknown>][])(
    'is taken at a break in the reading, the whole paper at once, in one generation, whole as it is told: %s',
    async (_, pause) => {
      const s = server()
      const r = await waiting(s, whole)
      const layers = seen.layers.length
      await pause(r)
      expect([shown(), seen.layers.length, seen.held.at(-1)]).toEqual([ALL(BETTER), layers + 1, IDS.length])
      expect(r.state().rows).toMatchObject({ s: 'complete', got: IDS.length, total: IDS.length, lost: 0 })
      // (each object read once, and the next breaks change nothing)
      expect(s.asks(whole[0] as Rows)).toBe(1)
      await scroll()
      await jump(r)
      expect(seen.layers.length).toBe(layers + 1)
    },
  )
  it.each([
    ['left', 'right'],
    ['right', 'left'],
    ['left', 'left'],
    ['right', 'right'],
  ] as const)(
    'is taken as a pane rests a screen from where that pane stood, whichever was scrolled last before: %s, then %s',
    async (before, then) => {
      const s = server()
      await opened(s, [rowsObject(FAST, IDS)])
      await scroll(0.1, true, before)
      s.serve(...whole)
      await pass(AGAIN)
      s.tell(docOf(8, BETTER, whole))
      await pass(1000)
      await scroll(0.1, true, then)
      expect(shown()).toEqual(ALL(FAST))
      await scroll(1, true, then)
      expect(shown()).toEqual(ALL(BETTER))
    },
  )
  describe('waits on from where the panes stand as what is shown changes, the two scrolling apart', () => {
    /** the left scrolled so far, then the right a few lines or not at all, the better translation's rows in after it */
    const apart = async (left: number, right: number) => {
      const s = server()
      const r = await opened(s, [rowsObject(FAST, IDS)])
      await scroll(left, true, 'left')
      if (right) await scroll(right)
      s.serve(...whole)
      await pass(AGAIN)
      s.tell(docOf(8, BETTER, whole))
      await pass(1000)
      return r
    }
    it.each(['before', 'after'] as const)(
      'the pane read put out of sight, its rest told %s the other is laid: no break, nor as it is shown again, until a screen is read',
      async (when) => {
        const r = await apart(5, 0)
        await alone(r, true, when === 'before' ? 'left' : undefined)
        if (when === 'after') await told('rested', 'left')
        expect(shown()).toEqual(ALL(FAST))
        await alone(r, false)
        expect(shown()).toEqual(ALL(FAST))
        await scroll(0.1, true, 'left')
        expect(shown()).toEqual(ALL(FAST))
        await scroll(1, true, 'left')
        expect(shown()).toEqual(ALL(BETTER))
      },
    )
    it('a pane shown again where the other stands: a few lines of it are no break', async () => {
      const r = await apart(5, 0.1)
      await alone(r, true)
      await alone(r, false)
      await scroll(0.1, true, 'left')
      expect(shown()).toEqual(ALL(FAST))
    })
    it('a pane shown again where the other stands: a screen of it is one, back to where it stood before too', async () => {
      const r = await apart(1.5, 0.1)
      await alone(r, true)
      await alone(r, false)
      await scroll(1.4, true, 'left')
      expect(shown()).toEqual(ALL(BETTER))
    })
  })
  it('is taken as its rows are in where the page is out of sight then', async () => {
    const s = server()
    const r = await opened(s, [rowsObject(FAST, IDS)])
    await pass(AGAIN)
    s.tell(docOf(8, BETTER, whole))
    await pass()
    await sight(false)
    expect(shown()).toEqual(ALL(FAST))
    s.serve(...whole)
    await pass()
    expect([shown(), r.state().rows.s]).toEqual([ALL(BETTER), 'complete'])
  })
  it('whose rows cannot be read leaves the page as it is, nothing told, and they are read again by themselves', async () => {
    const s = server()
    const r = await opened(s, [rowsObject(FAST, IDS)])
    s.serve(...whole)
    s.refused.add(whole[0]?.ref.path as string)
    await pass(AGAIN)
    s.tell(docOf(8, BETTER, whole))
    await pass(2000)
    await scroll()
    expect(shown()).toEqual(ALL(FAST))
    expect(r.state()).toMatchObject({
      rows: { s: 'arriving', waits: false, lost: 0 },
      network: false,
      reconnecting: false,
    })
    s.refused.clear()
    await pass(10_000)
    expect(shown()).toEqual(ALL(FAST))
    await scroll()
    expect(shown()).toEqual(ALL(BETTER))
    expect(r.state().rows.s).toBe('complete')
  })
  it.each([
    ['one object of it the fast one names too', (own: Rows, b: Rows) => [own, b], (own: Rows, a: Rows) => [own, a]],
    ['no object of it but some of the fast one', (own: Rows) => [own], (own: Rows, a: Rows) => [own, a]],
  ])('holds every row of its own and none of the one before: %s', async (_, better, fast) => {
    // (our server names an object by its bytes: two translations can share one. The rows of the units the better one leaves out
    // are the ones a page opened now would lack too)
    const s = server()
    const own = rowsObject('both', IDS.slice(0, HALF))
    const b = better(own, rowsObject(BETTER, IDS.slice(HALF)))
    const r = await waiting(s, [...b, rowsObject('0123456789ab', [])], fast(own, rowsObject(FAST, IDS.slice(HALF))))
    await jump(r)
    expect(shown()).toEqual(
      b.length === 2 ? { by: ['both', BETTER], units: IDS.length } : { by: ['both', undefined], units: HALF },
    )
  })
  it('is not taken while text of the translation is selected, nor while a file is made of it: the next break takes it', async () => {
    const s = server()
    const r = await waiting(s, whole)
    // (a selection that spans both panes, begun on the original)
    const [left, right] = ['left', 'right'].map((k) => document.querySelector(`.axt-pane.${k}`) as HTMLElement)
    left?.append('a word')
    right?.append('ein Wort')
    getSelection()?.setBaseAndExtent(left as HTMLElement, 0, right as HTMLElement, 1)
    await scroll()
    await jump(r)
    await sight(false)
    await sight(true)
    expect(shown()).toEqual(ALL(FAST))
    getSelection()?.removeAllRanges()
    await pass(60_000)
    expect(shown()).toEqual(ALL(FAST))
    const file = r.export('translation', { progress: () => {}, signal: new AbortController().signal })
    await pass()
    expect(seen.file).not.toBeNull()
    await scroll()
    await jump(r)
    expect(shown()).toEqual(ALL(FAST))
    seen.file?.()
    await file
    await pass()
    expect(shown()).toEqual(ALL(FAST))
    await scroll()
    expect(shown()).toEqual(ALL(BETTER))
  })
  it.each([
    ['of the revision held', 8],
    ['of a later one', 9],
  ])(
    'that our server takes back before a break, in a document %s, is never shown; served again, it is',
    async (_, rev) => {
      const s = server()
      const r = await waiting(s, whole)
      // (the document heard is the last ask's: the page seen again asks)
      const ask = async () => {
        getSelection()?.selectAllChildren(document.body)
        await sight(false)
        await sight(true)
        getSelection()?.removeAllRanges()
      }
      await ask()
      s.tell(docOf(rev, FAST, [rowsObject(FAST, IDS)]))
      await pass(2000)
      expect(r.state().rows.s).toBe('complete')
      for (const f of [scroll, () => jump(r), () => sight(false), () => sight(true)]) await f()
      expect(shown()).toEqual(ALL(FAST))
      expect(s.followed.at(-1)).toContain(`&c=${FAST}`)
      s.tell(docOf(rev, BETTER, whole))
      await pass(2000)
      await scroll()
      expect(shown()).toEqual(ALL(BETTER))
    },
  )
  it('that another takes the place of is let go, the other read at once, whether its own rows are still read or wait; the translation shown is the one asked for by name', async () => {
    for (const read of [false, true]) {
      const s = server()
      await opened(s, [rowsObject(FAST, IDS)])
      if (read) s.serve(...whole)
      await pass(AGAIN)
      s.tell(docOf(8, BETTER, whole), 1000)
      await pass(1000)
      expect(s.followed.at(-1)).toContain(`&c=${FAST}`)
      const last = [rowsObject('1a57e41a57e4', IDS)]
      s.tell(docOf(9, '1a57e41a57e4', last))
      await pass()
      expect(s.asks(last[0] as Rows)).toBe(1)
      // (a break while it is read takes neither)
      await scroll()
      expect(shown()).toEqual(ALL(FAST))
      s.serve(...last)
      await pass()
      if (!read) s.serve(...whole)
      await pass()
      await scroll()
      expect(shown()).toEqual(ALL('1a57e41a57e4'))
      reader?.close()
      document.body.replaceChildren()
      seen.on.length = seen.layers.length = 0
    }
  })
  it('one still made is read behind the whole one, and takes its place once whole, at a break', async () => {
    const s = server()
    const r = await opened(s, [rowsObject(FAST, IDS)])
    const half = rowsObject(BETTER, IDS.slice(0, HALF))
    s.serve(half, ...whole)
    await pass(AGAIN)
    s.tell(docOf(8, BETTER, [half], { state: 'running' }), 1000)
    await pass()
    await scroll()
    expect(shown()).toEqual(ALL(FAST))
    expect(r.state().rows).toMatchObject({ s: 'arriving', waits: false, got: IDS.length })
    await pass(1000)
    s.tell(docOf(9, BETTER, whole))
    await pass()
    expect(shown()).toEqual(ALL(FAST))
    await scroll()
    expect(shown()).toEqual(ALL(BETTER))
  })
  it('takes the place at once of one not whole yet, no row of the one beside its own', async () => {
    const s = server()
    const r = await opened(s, [rowsObject(FAST, IDS)], { state: 'running' })
    const half = rowsObject(BETTER, IDS.slice(0, HALF))
    s.serve(half, ...whole)
    await pass(1000)
    s.tell(docOf(8, BETTER, [half], { state: 'running' }))
    await pass()
    expect(shown()).toEqual({ by: [BETTER, undefined], units: HALF })
    await pass(1000)
    s.tell(docOf(9, BETTER, whole))
    await pass()
    expect([shown(), r.state().rows.s]).toEqual([ALL(BETTER), 'complete'])
  })
  it('is let go with the language it is of', async () => {
    const s = server()
    const r = await waiting(s, whole)
    r.do({ do: 'set', prefs: { target: 'ja' } })
    await pass()
    await scroll()
    await jump(r)
    expect(shown()).toEqual({ by: [undefined], units: 0 })
  })
  it('is not asked for while the page is out of sight, and at once when it is seen again', async () => {
    const s = server()
    await opened(s, [rowsObject(FAST, IDS)])
    await sight(false)
    await pass(60 * 60_000)
    expect(s.followed).toHaveLength(1)
    await sight(true)
    expect(s.followed).toHaveLength(2)
  })
})
