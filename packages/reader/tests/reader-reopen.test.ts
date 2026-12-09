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

/** each proven source the reader made, with the options it was given and the heads' originals it was proven against */
const { made } = vi.hoisted(() => ({
  made: [] as { options: Record<string, unknown>; proved: { bytes: number; sha256: string }[] }[],
}))
vi.mock('../src/pdfjs/kit.ts', async (real) => ({
  ...(await real<object>()),
  loadKit: () =>
    Promise.resolve({
      sheet: '',
      lib: {},
      options: () => ({}),
      release: () => {},
      retire: () => {},
      opened: () => {},
      destroy: () => {},
      workers: 0,
    }),
}))
// (every document opens at once: two pages, no metadata, no outline)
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
    on: () => () => {},
    probe: () => ({ laidPages: 0 }),
    page: () => null,
    member: () => null,
    generation: () => 0,
    setDocuments: () => {},
    setLayer: () => {},
    setShown: () => {},
    setClasses: () => {},
    dispose: () => {},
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
  provenSource: (options: { origins: readonly Origin[]; facts?: { bytes: number } | null }) => {
    const proved: { bytes: number; sha256: string }[] = []
    made.push({ options, proved })
    return {
      read: () => new Promise<Uint8Array>(() => {}),
      bound: { total: options.facts?.bytes ?? 3233, etag: null },
      refusal: null,
      abort() {},
      prove: async (f: { bytes: number; sha256: string }) => {
        proved.push({ bytes: f.bytes, sha256: f.sha256 })
        return true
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
  it("a re-open whose document opens while a newer catalog's head is not read yet is proven against none at its open; that head, once read, proves it", async () => {
    const s = server()
    const r = await opened(s)
    expect(made[0]?.proved).toEqual([{ bytes: ORIGINAL.bytes, sha256: ORIGINAL.sha256 }])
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
    s.let(OTHER_CATALOG.path)
    await until(
      () => (made[1]?.proved.length ?? 0) > 0,
      () => JSON.stringify({ layer: r.state().layer, proved: made[1]?.proved }),
    )
    expect(made[1]?.proved).toEqual([{ bytes: 4321, sha256: 'f'.repeat(64) }])
  })
})
