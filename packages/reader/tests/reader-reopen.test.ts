// The original opened again (reader.ts, the original's handler): the head its source is given and the head its document is
// proven against at its open are the session's layer's, never the reader's last head read, which a newer catalog, a retry or a
// refusal leaves behind (PDF-READER §11.5). PDF.js stood in for (every document opens at once, a page count and nothing else),
// the panes, the composer and the highlight too; the proven source stood in for (each one's options and every head it is
// proven against recorded, its refusal told when the test says), over a stand-in of our server whose documents name
// s1-columns' layer, or one made over another original.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type PaperDoc as Doc, type Head, read, write } from '@readarxiv/format'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Origin } from '../src/bytes/proven.ts'
import { RangeRefusal } from '../src/bytes/source.ts'
import { DEFAULTS } from '../src/prefs.ts'
import type { Host, Reader } from '../src/reader.ts'
import { backoff } from '../src/session/machine.ts'
import { layerOf, paperDoc, prepareOf, runOf } from './helpers/doc.ts'

/** each proven source the reader made, with the options it was given and the heads' originals it was proven against; the
 *  sources (by their order) whose proof refuses at once, as a source's does whose held chunk is not the head's */
const { made, refusing, seen } = vi.hoisted(() => ({
  made: [] as { options: Record<string, unknown>; proved: { bytes: number; sha256: string }[] }[],
  refusing: new Set<number>(),
  /** what the reader did with its composed documents: each one opened (its role's, with its destroy's calls), each word to the
   *  composer, the workers left to a destroy, and the composer's side: the documents it holds, its `free` listeners */
  seen: {
    opened: [] as { role: string; doc: object; destroyed: number }[],
    told: [] as { composed: object | null; next: boolean }[],
    retired: [] as string[],
    holds: new Set<object>(),
    free: new Set<(e: { doc: object }) => void>(),
  },
}))
vi.mock('../src/pdfjs/kit.ts', async (real) => ({
  ...(await real<object>()),
  loadKit: () =>
    Promise.resolve({
      sheet: '',
      lib: {},
      options: (role: string) => ({ role }),
      release: () => {},
      retire: (role: string) => void seen.retired.push(role),
      opened: () => {},
      destroy: () => {},
      workers: 0,
    }),
}))
// (every document opens at once: two pages, no metadata, no outline)
vi.mock('../src/bytes/ranged.ts', async (real) => ({
  ...(await real<object>()),
  openRanged: (_lib: unknown, _src: unknown, o: { options: { role: string } }) => {
    const doc = {
      numPages: 2,
      getMetadata: async () => null,
      getOutline: async () => null,
      getDestination: async () => null,
    }
    const mine = { role: o.options.role, doc, destroyed: 0 }
    seen.opened.push(mine)
    return {
      promise: Promise.resolve(doc),
      opened: true,
      onProgress: null,
      destroy: async () => void mine.destroyed++,
    }
  },
}))
vi.mock('../src/compose/groups.ts', () => ({ groupsOf: () => ({ ready: Promise.resolve() }) }))
// (the panes and each side's stack: every call answered, no page near the view, nothing drawn)
vi.mock('../src/panes/panes.ts', async (real) => {
  const stub = (): object =>
    new Proxy(
      {},
      {
        get: (_, name) => {
          if (name === 'then') return undefined
          if (name === 'on') return () => () => {}
          if (name === 'reading') return () => null
          if (name === 'near') return () => false
          if (name === 'pages') return 0
          if (name === 'left' || name === 'right') return stub()
          return () => true
        },
      },
    )
  return { ...(await real<object>()), createPanes: stub }
})
vi.mock('../src/compose/composer.ts', () => ({
  createComposer: () => ({
    on: (type: string, f: (e: { doc: object }) => void) => {
      if (type === 'free') seen.free.add(f)
      return () => {}
    },
    probe: () => ({ laidPages: 0 }),
    details: () => [],
    page: () => null,
    member: () => null,
    generation: () => 0,
    // (the composer's rule stood in for: none given and none to come, every document it held is let go at once)
    setDocuments: (d: { composed: object | null; next?: boolean }) => {
      seen.told.push({ composed: d.composed, next: !!d.next })
      if (d.composed || d.next) return
      for (const doc of [...seen.holds]) {
        seen.holds.delete(doc)
        for (const f of seen.free) f({ doc })
      }
    },
    holds: (doc: object) => seen.holds.has(doc),
    setLayer: () => {},
    setShown: () => {},
    setClasses: () => {},
    // (its end lets every document it held go, as the composer's does)
    dispose: () => {
      for (const doc of [...seen.holds]) {
        seen.holds.delete(doc)
        for (const f of seen.free) f({ doc })
      }
    },
  }),
}))
vi.mock('../src/compose/highlight.ts', () => ({
  createHighlight: () => ({
    on: () => () => {},
    lit: () => null,
    setOn: () => {},
    land: () => {},
    litAt: () => null,
    quiet: () => {},
    dispose: () => {},
  }),
}))
vi.mock('../src/bytes/proven.ts', async (real) => ({
  ...(await real<object>()),
  provenSource: (options: {
    origins: readonly Origin[]
    facts?: { bytes: number } | null
    refused: (e: RangeRefusal) => void
  }) => {
    const proved: { bytes: number; sha256: string }[] = []
    const n = made.length
    made.push({ options, proved })
    return {
      read: () => new Promise<Uint8Array>(() => {}),
      bound: { total: options.facts?.bytes ?? 3233, etag: null },
      refusal: null,
      abort() {},
      // (a refusal told within the call, as the sources' own: every chunk held is compared before the proof's first await)
      prove: async (f: { bytes: number; sha256: string }) => {
        proved.push({ bytes: f.bytes, sha256: f.sha256 })
        if (!refusing.has(n)) return true
        options.refused(new RangeRefusal('digest', 'a chunk not the head names', 0))
        return false
      },
      digested: { chunks: 0, proven: 0 },
      counts: { asks: 0, bytes: 0, retries: 0 },
      proven: { origins: {} },
      whole: () => new Promise<Uint8Array>(() => {}),
    }
  },
}))
const { openReader } = await import('../src/reader.ts')

const SEG = '2600_00001v1'
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), '../e2e/fixtures/s1-columns')
const fileOf = (end: string) =>
  new Uint8Array(
    readFileSync(join(FIXTURE, 'bundle', readdirSync(join(FIXTURE, 'bundle')).find((f) => f.endsWith(end)) as string)),
  )
const HEAD = fileOf('.head'),
  UNITS = fileOf('.units')
const at = (b: Uint8Array) => ({ path: `p/${SEG}/x/${sha(b)}`, sha256: sha(b), bytes: b.length })
const CATALOG = at(HEAD),
  UNIT_REFS = [at(UNITS)]
const ORIGINAL = (read('head', HEAD, CATALOG.sha256) as Head).original
/** a head over another original (a layer made over a file since remade), under a catalog of its own */
const OTHER = write('head', {
  ...(read('head', HEAD, CATALOG.sha256) as Head),
  original: { ...ORIGINAL, bytes: 4321, sha256: 'f'.repeat(64) },
}).bytes
const OTHER_CATALOG = at(OTHER)
/** the same layer made again over the same original (a build moved): another head, another catalog */
const NEWER = write('head', { ...(read('head', HEAD, CATALOG.sha256) as Head), made: '1'.repeat(64) }).bytes
const NEWER_CATALOG = at(NEWER)
/** the same layer made again with nothing to compose: every page arXiv's, no add-on */
const BARE = write('head', {
  ...(read('head', HEAD, CATALOG.sha256) as Head),
  made: '2'.repeat(64),
  addOn: null,
  parts: (read('head', HEAD, CATALOG.sha256) as Head).parts.map(() => null),
}).bytes
const BARE_CATALOG = at(BARE)
const ONE: Origin = { name: 'one', url: 'https://one.test/pdf/2600.00001v1' }
const TWO: Origin = { name: 'two', url: '/two/2600.00001v1.pdf' }
const docOf = (rev: number, catalog = CATALOG): Doc =>
  paperDoc({
    rev,
    prepare: prepareOf({ state: 'done', units: UNIT_REFS }),
    layer: layerOf({ catalog, units: UNIT_REFS, stale: false }),
    targets: { de: runOf({ state: 'done', units: UNIT_REFS }) },
  })

/** our server stood in for: the follow's streams (each document a frame the test writes), the layer's objects, one held until
 *  the test lets it go; anything else never answered */
function server() {
  const objects = new Map<string, Uint8Array>([
    [CATALOG.path, HEAD],
    [OTHER_CATALOG.path, OTHER],
    [NEWER_CATALOG.path, NEWER],
    [BARE_CATALOG.path, BARE],
    [(UNIT_REFS[0] as { path: string }).path, UNITS],
  ])
  const held = new Map<string, (() => void) | null>()
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const fetch = async (url: string): Promise<Response> => {
    const path = url.split('?')[0] as string
    if (path.startsWith('/api/v2/papers/'))
      return new Response(new ReadableStream<Uint8Array>({ start: (c) => void streams.push(c) }), {
        headers: { 'content-type': 'text/event-stream' },
      })
    const key = path.startsWith('/api/v2/o/') ? path.slice('/api/v2/o/'.length) : ''
    const bytes = objects.get(key)
    if (!bytes) return new Promise(() => {})
    if (held.has(key)) await new Promise<void>((go) => held.set(key, go))
    return new Response(bytes.slice(), { status: 200 })
  }
  return {
    fetch,
    hold: (path: string) => held.set(path, null),
    let(path: string) {
      const go = held.get(path)
      held.delete(path)
      go?.()
    },
    tell(d: Doc) {
      streams.at(-1)?.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(d)}\n\n`))
    },
  }
}

let reader: Reader | null = null
async function pass(ms = 0) {
  await vi.advanceTimersByTimeAsync(ms)
  for (let i = 0; i < 200; i++) {
    await vi.advanceTimersByTimeAsync(0)
    await new Promise<void>((r) => setImmediate(r))
  }
}
/** turns passed until `ok`, bounded by 3 s of real time (an object is held to its digest off the main thread); `said` the state
 *  in the failure's message */
async function until(ok: () => boolean, said: () => string) {
  const end = performance.now() + 3_000
  while (!ok()) {
    if (performance.now() > end) throw new Error(`not so after 3 s: ${said()}`)
    await pass()
  }
}
beforeEach(() => {
  made.length = 0
  refusing.clear()
  seen.opened.length = seen.told.length = seen.retired.length = 0
  seen.holds.clear()
  seen.free.clear()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
})
afterEach(async () => {
  reader?.close()
  reader = null
  await pass()
  document.body.replaceChildren()
  vi.useRealTimers()
})

/** a reader over the two origins, its original open, its layer's head read and its original proven against it */
async function opened(s: ReturnType<typeof server>, more: Partial<Host> = {}) {
  const root = document.createElement('div')
  document.body.append(root)
  const r = openReader(root, {
    host: {
      fetch: s.fetch,
      original: (ref) => `https://arxiv.org/pdf/${ref}`,
      origins: () => [ONE, TWO],
      unproven: async () => 'same',
      prefs: {
        read: async () => ({ ...DEFAULTS, display: 'bilingual', target: 'de' }),
        write: async () => {},
        watch: () => () => {},
      },
      ...more,
    },
    paper: '2600.00001v1',
    visit: { display: 'bilingual', target: 'de' },
    // (no typesetter: nothing is laid, every page stays arXiv's)
    engine: {},
  })
  reader = r
  await pass()
  s.tell(docOf(1))
  await pass(2000)
  await until(
    () => r.state().original.s === 'open' && (made[0]?.proved.length ?? 0) > 0,
    () => JSON.stringify({ original: r.state().original, layer: r.state().layer, made: made.length }),
  )
  return r
}
/** the n-th source made told a refusal of `kind` (a chunk `chunk` not the head's, for `digest`) */
function refuse(n: number, kind: 'digest' | 'network', chunk = 0) {
  const told = made[n]?.options.refused as ((e: RangeRefusal) => void) | undefined
  if (!told) throw new Error(`no source ${n} made`)
  told(new RangeRefusal(kind, kind === 'digest' ? 'a chunk not the head names' : 'the network failed', chunk))
}

describe("the original opened again: the head of the layer the session holds, never the reader's last one", () => {
  it("a re-open whose document opens while a newer catalog's head is not read yet is proven against none at its open; that head, once read, opens the left again with its facts", async () => {
    const s = server()
    const r = await opened(s)
    expect(made[0]?.proved).toEqual([{ bytes: ORIGINAL.bytes, sha256: ORIGINAL.sha256 }])
    // (the composed document open over it: the left taken to show that head's original)
    await until(
      () => r.probe()['at.composedOpen'] !== undefined,
      () => JSON.stringify(r.probe()),
    )
    // (a newer document names a layer made over another original, its head's answer held)
    s.hold(OTHER_CATALOG.path)
    s.tell(docOf(2, OTHER_CATALOG))
    await pass()
    expect(r.state().layer).toMatchObject({ s: 'ready', total: 0 })
    // (the original's source failed by the network: opened again by itself a second on, its document open at once)
    refuse(0, 'network')
    await pass(backoff(1) + 100)
    await until(
      () => made.length === 2 && r.state().original.s === 'open',
      () => JSON.stringify({ original: r.state().original, made: made.length }),
    )
    // proven against no head at its open: the reader's last one is a layer's the session let go
    expect(made[1]?.proved).toEqual([])
    // (that head read: the left, taken to show the old head's original, opened again on the origins after the first with the
    // new head's facts, and proven against that head at its open)
    s.let(OTHER_CATALOG.path)
    await until(
      () => (made[2]?.proved.length ?? 0) > 0,
      () => JSON.stringify({ layer: r.state().layer, made: made.length }),
    )
    expect(made[1]?.proved).toEqual([])
    expect(made[2]?.options).toMatchObject({ origins: [TWO], facts: { bytes: 4321 } })
    expect(made[2]?.proved).toEqual([{ bytes: 4321, sha256: 'f'.repeat(64) }])
  })

  it('no origin proves, our copy either: the original read again from every origin and shown as served, proven against no head at its open (the layer refused), nothing of ours over it', async () => {
    const r = await opened(server())
    refuse(0, 'digest', 2)
    await until(
      () => made.length === 2 && r.state().original.s === 'open',
      () => JSON.stringify({ original: r.state().original, made: made.length }),
    )
    expect(made[1]?.options).toMatchObject({ origins: [TWO], facts: { bytes: ORIGINAL.bytes } })
    expect(r.state().original).toMatchObject({ s: 'open', ours: true })
    refuse(1, 'digest', 2)
    await until(
      () => made.length === 3 && r.state().original.s === 'open',
      () => JSON.stringify({ original: r.state().original, layer: r.state().layer, made: made.length }),
    )
    expect(r.state().layer).toMatchObject({ s: 'refused', why: 'mismatch' })
    expect(made[2]?.options).toMatchObject({ origins: [ONE, TWO], facts: null })
    expect(made[2]?.proved).toEqual([])
    expect(r.state().original).toMatchObject({ s: 'open', ours: false })
  })

  it("a mismatch the head's read finds at once: the re-open takes that head's facts, the session holding it before the proof", async () => {
    // (the first source's proof refuses as soon as it is given the head, its held chunks compared within the call)
    refusing.add(0)
    await opened(server())
    await until(
      () => made.length === 2,
      () => JSON.stringify({ made: made.length }),
    )
    expect(made[0]?.proved).toEqual([{ bytes: ORIGINAL.bytes, sha256: ORIGINAL.sha256 }])
    expect(made[1]?.options).toMatchObject({
      origins: [TWO],
      facts: { bytes: ORIGINAL.bytes, chunks: ORIGINAL.chunks },
    })
  })
})

describe('a newer catalog over the same original: the composed document before lives while a page shown was laid over it', () => {
  const composedOf = () => seen.opened.filter((x) => x.role === 'composed')
  /** a reader whose composed document is open, then a newer catalog's document told, its head held */
  async function newer(holds: boolean, catalog = NEWER_CATALOG) {
    const s = server()
    const r = await opened(s)
    await until(
      () => r.probe()['at.composedOpen'] !== undefined,
      () => JSON.stringify(r.probe()),
    )
    const [a] = composedOf()
    if (!a) throw new Error('no composed document opened')
    if (holds) seen.holds.add(a.doc)
    seen.told.length = 0
    s.hold(catalog.path)
    s.tell(docOf(2, catalog))
    await pass()
    return { s, r, a }
  }
  it('tells the composer that another is to come, and ends the one before only once the composer lets it go: its worker shared with the next, never left to its destroy under it', async () => {
    const { s, r, a } = await newer(true)
    expect(seen.told).toEqual([{ composed: null, next: true }])
    expect([a.destroyed, seen.retired]).toEqual([0, []])
    // (the newer head read: its composed document opened beside the one before)
    s.let(NEWER_CATALOG.path)
    await until(
      () => composedOf().length === 2 && seen.told.some((x) => x.composed === composedOf()[1]?.doc),
      () => JSON.stringify({ layer: r.state().layer, opened: seen.opened.length, told: seen.told.length }),
    )
    expect([a.destroyed, seen.retired]).toEqual([0, []])
    // (the last page laid over it replaced: the composer's word; destroyed, the worker kept for the document that lives on it)
    seen.holds.delete(a.doc)
    for (const f of seen.free) f({ doc: a.doc })
    expect([a.destroyed, seen.retired]).toEqual([1, []])
    // (the reader closed: the worker left to the last document's destroy)
    r.close()
    await pass()
    expect([composedOf()[1]?.destroyed, seen.retired.filter((x) => x === 'composed')]).toEqual([1, ['composed']])
    expect(a.destroyed).toBe(1)
  })
  it('ends it at once where no page stands over it, its worker left to its destroy as before', async () => {
    const { a } = await newer(false)
    expect(seen.told).toEqual([{ composed: null, next: true }])
    expect([a.destroyed, seen.retired]).toEqual([1, ['composed']])
  })
  it('takes its word back where the original is opened again before the next document came: the pages go, the one before ends', async () => {
    const { r, a } = await newer(true)
    expect(seen.told).toEqual([{ composed: null, next: true }])
    // (states that leave the promise standing say nothing more)
    r.do({ do: 'set', prefs: { classes: { ...DEFAULTS.classes, references: true } } })
    await pass()
    expect(seen.told).toEqual([{ composed: null, next: true }])
    refuse(0, 'network')
    await pass()
    expect(seen.told.slice(0, 2)).toEqual([
      { composed: null, next: true },
      { composed: null, next: false },
    ])
    expect(a.destroyed).toBe(1)
  })
  it('ends the one before where the newer head, once read, has nothing to compose: the layer refused, the composer at its end', async () => {
    const { s, r, a } = await newer(true, BARE_CATALOG)
    expect(seen.told).toEqual([{ composed: null, next: true }])
    expect(a.destroyed).toBe(0)
    s.let(BARE_CATALOG.path)
    await until(
      () => r.state().layer.s !== 'ready',
      () => JSON.stringify({ layer: r.state().layer, told: seen.told }),
    )
    await pass()
    expect(a.destroyed).toBe(1)
    expect(composedOf().length).toBe(1)
  })
  it('says no document is to come where the layer shown is refused over the original still open (our server names none any more, its prepare failed): the pages shown go at that word, before the composer ends', async () => {
    const s = server()
    const r = await opened(s)
    await until(
      () => r.probe()['at.composedOpen'] !== undefined,
      () => JSON.stringify(r.probe()),
    )
    seen.told.length = 0
    s.tell(paperDoc({ rev: 2, prepare: prepareOf({ state: 'failed', units: UNIT_REFS }) }))
    await until(
      () => r.state().layer.s !== 'ready',
      () => JSON.stringify({ layer: r.state().layer, told: seen.told }),
    )
    await pass()
    expect(r.state().layer.s).toBe('refused')
    expect(seen.told).toEqual([{ composed: null, next: false }])
  })
  it('says no document is to come where the original is opened again, or the reader closes', async () => {
    const s = server()
    const r = await opened(s)
    await until(
      () => r.probe()['at.composedOpen'] !== undefined,
      () => JSON.stringify(r.probe()),
    )
    seen.told.length = 0
    // (the original's source failed by the network: the composed document over it let go with it)
    refuse(0, 'network')
    await pass()
    expect(seen.told.filter((x) => x.composed === null)).toEqual([{ composed: null, next: false }])
    await pass(backoff(1) + 100)
    await until(
      () => r.probe()['at.composedOpen'] !== undefined && composedOf().length === 2,
      () => JSON.stringify({ opened: seen.opened.length }),
    )
    seen.told.length = 0
    r.close()
    await pass()
    expect(seen.told.filter((x) => x.composed === null)).toEqual([{ composed: null, next: false }])
  })
})
