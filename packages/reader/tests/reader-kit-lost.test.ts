// A kit that cannot be loaded (reader.ts openReader: pdfjs/kit.ts `loadKit` refused, PDF.js's library or its viewer not served:
// the network, a 5xx, a blocker) is the session's crash, the one a throw of the machine's step is: `crashed` told to the host,
// which closes the reader and shows its own failure (the website's "could not open", with its retry). Before, the reader stayed
// opening for good and told nothing. The reader makes nothing of PDF.js then, asks nothing a reader whose kit is still loading
// would not ask, never asks the kit again by itself, and its close leaves nothing behind: no ask in flight, no stream read, no
// timer, nothing in the root. A kit that loads is as before.
//
// PDF.js's four modules stood in for (the modern build's and the legacy one's library and viewer: one of them refused, once
// the test lets it), the loaders the product's own (kit.ts `loadModern`, legacy.ts `loadLegacy`); the panes and the documents'
// open stood in for; our server and arXiv's stood in for, every ask kept with its signal.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { PaperDoc as Doc } from '@readarxiv/format'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULTS } from '../src/prefs.ts'
import type { Reader } from '../src/reader.ts'
import { layerOf, paperDoc, prepareOf, runOf } from './helpers/doc.ts'

const LIB = 'pdfjs-dist',
  VIEWER = 'pdfjs-dist/web/pdf_viewer.mjs',
  LEGACY_LIB = 'pdfjs-dist/legacy/build/pdf.mjs',
  LEGACY_VIEWER = 'pdfjs-dist/legacy/web/pdf_viewer.mjs'

const pdf = vi.hoisted(() => {
  class PDFWorker {
    destroyed = false
    name: string
    constructor(o: { name: string }) {
      this.name = o.name
    }
    destroy() {
      this.destroyed = true
    }
  }
  class TextLayerBuilder {
    cancel() {}
  }
  const s = {
    lib: { version: '6.3.289', PDFWorker },
    viewer: { TextLayerBuilder },
    /** the module whose import waits for `when` (none: each is served at once), and whether it is refused then or served */
    late: '',
    refused: false,
    when: Promise.resolve() as Promise<void>,
    /** the modules asked, in order; whether the library was the page's `pdfjsLib` when its viewer was asked */
    asked: [] as string[],
    libFirst: [] as boolean[],
    /** the panes made (the kit each was given, the calls each took) and the documents opened (what `openRanged` was given) */
    panes: [] as { kit: { lib: unknown }; calls: [string, unknown[]][] }[],
    documents: [] as { lib: unknown; options: Record<string, unknown> }[],
    /** `x` is the library's stand-in, as an import gives it (a module of its exports) */
    isLib: (x: unknown): boolean => (x as { PDFWorker?: unknown } | undefined)?.PDFWorker === PDFWorker,
    module:
      (name: string, exports: () => object, viewer = false) =>
      async () => {
        s.asked.push(name)
        if (viewer) s.libFirst.push(s.isLib((globalThis as { pdfjsLib?: unknown }).pdfjsLib))
        if (s.late === name) {
          await s.when
          if (s.refused) throw new Error(`${name}: 503`)
        }
        return exports()
      },
  }
  return s
})
// (every document opens at once: two pages, no metadata, no outline)
vi.mock('../src/bytes/ranged.ts', async (real) => ({
  ...(await real<object>()),
  openRanged: (lib: unknown, _source: unknown, o: { options: Record<string, unknown> }) => {
    pdf.documents.push({ lib, options: o.options })
    return {
      promise: Promise.resolve({
        numPages: 2,
        getMetadata: async () => null,
        getOutline: async () => null,
        getDestination: async () => null,
      }),
      opened: true,
      onProgress: null,
      destroy: async () => {},
    }
  },
}))
// (the panes and each side's stack: every call kept and answered, no page near the view, nothing drawn)
vi.mock('../src/panes/panes.ts', async (real) => ({
  ...(await real<object>()),
  createPanes: (o: { kit: { lib: unknown } }) => {
    const made = { kit: o.kit, calls: [] as [string, unknown[]][] }
    pdf.panes.push(made)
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
            return (...a: unknown[]) => {
              made.calls.push([String(name), a])
              return true
            }
          },
        },
      )
    return stub()
  },
}))

const SEG = '2600_00001v1'
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), '../e2e/fixtures/s1-columns')
/** the layer's objects, each under the digest its file is named by: the head, the units, the parts, the add-on */
const BUNDLE = readdirSync(join(FIXTURE, 'bundle'))
  .filter((f) => /^[0-9a-f]{64}\./.test(f))
  .map((f) => ({ name: f, bytes: new Uint8Array(readFileSync(join(FIXTURE, 'bundle', f))) }))
const fileOf = (end: string) => (BUNDLE.find((f) => f.name.endsWith(end)) as { bytes: Uint8Array }).bytes
const HEAD = fileOf('.head'),
  UNITS = fileOf('.units'),
  PDF = new Uint8Array(readFileSync(join(FIXTURE, 'arxiv.pdf')))
const at = (b: Uint8Array) => ({ path: `p/${SEG}/x/${sha(b)}`, sha256: sha(b), bytes: b.length })
const CATALOG = at(HEAD),
  UNIT_REFS = [at(UNITS)]
const DOC: Doc = paperDoc({
  prepare: prepareOf({ state: 'done', units: UNIT_REFS }),
  layer: layerOf({ catalog: CATALOG, units: UNIT_REFS, stale: false }),
  targets: { de: runOf({ state: 'done', units: UNIT_REFS }) },
})
const ORIGINAL = `https://arxiv.org/pdf/2600.00001v1`

interface Ask {
  path: string
  signal: AbortSignal | null
  /** answered, its body read by whoever asked or let go by them */
  answered: boolean
}
/**
 * Our server and arXiv's stood in for. `answers`: the paper's document (a stream that stays open, as a follow's does), every
 * object of the layer and the original's ranges are answered; without it no ask is ever answered, each refused once its signal
 * aborts, as the browser's are. Every ask is kept with its signal, every stream with whether its reader let it go
 */
function server(answers: boolean) {
  const objects = new Map<string, Uint8Array>(BUNDLE.map((f) => [at(f.bytes).path, f.bytes]))
  const asks: Ask[] = []
  const streams: { cancelled: boolean }[] = []
  const never = (signal: AbortSignal | null) =>
    new Promise<Response>((_, refuse) => signal?.addEventListener('abort', () => refuse(signal.reason), { once: true }))
  const fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const path = url.split('?')[0] as string
    const ask: Ask = { path, signal: init?.signal ?? null, answered: false }
    asks.push(ask)
    if (!answers) return never(ask.signal)
    if (path.startsWith('/api/v2/papers/')) {
      const stream = { cancelled: false }
      streams.push(stream)
      ask.answered = true
      return new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(DOC)}\n\n`))
            ask.signal?.addEventListener('abort', () => (stream.cancelled = true), { once: true })
          },
          cancel() {
            stream.cancelled = true
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      )
    }
    if (path === ORIGINAL) {
      const m = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get('range') ?? '')
      const begin = m ? Number(m[1]) : 0,
        end = Math.min(m ? Number(m[2]) + 1 : PDF.length, PDF.length)
      ask.answered = true
      return new Response(PDF.slice(begin, end), {
        status: 206,
        headers: { 'content-range': `bytes ${begin}-${end - 1}/${PDF.length}`, etag: '"s1"' },
      })
    }
    const bytes = objects.get(path.startsWith('/api/v2/o/') ? path.slice('/api/v2/o/'.length) : '')
    if (!bytes) return never(ask.signal)
    ask.answered = true
    return new Response(bytes.slice(), { status: 200 })
  }
  return { fetch, asks, streams, paths: () => asks.map((a) => a.path) }
}

const sheets = (
  window as unknown as {
    happyDOM: { settings: { disableCSSFileLoading: boolean; handleDisabledFileLoadingAsSuccess: boolean } }
  }
).happyDOM.settings
const sheetsBefore = {
  disableCSSFileLoading: sheets.disableCSSFileLoading,
  handleDisabledFileLoadingAsSuccess: sheets.handleDisabledFileLoadingAsSuccess,
}
let reader: Reader | null = null
let errors: unknown[][] = []
let unhandled: unknown[] = []
const onUnhandled = (e: unknown) => void unhandled.push(e)
async function pass(ms = 0) {
  await vi.advanceTimersByTimeAsync(ms)
  for (let i = 0; i < 100; i++) {
    await vi.advanceTimersByTimeAsync(0)
    await new Promise<void>((r) => setImmediate(r))
  }
}
/** turns passed until `ok`, bounded by 3 s of real time (an object is held to its digest off the main thread) */
async function until(ok: () => boolean, said: () => string) {
  const end = performance.now() + 3_000
  while (!ok()) {
    if (performance.now() > end) throw new Error(`not so after 3 s: ${said()}`)
    await pass()
  }
}
beforeEach(() => {
  // (the modules' stand-ins made anew with the registry: an import of one test is never answered from another's)
  vi.resetModules()
  vi.doMock(
    LIB,
    pdf.module(LIB, () => pdf.lib),
  )
  vi.doMock(
    VIEWER,
    pdf.module(VIEWER, () => pdf.viewer, true),
  )
  vi.doMock(
    LEGACY_LIB,
    pdf.module(LEGACY_LIB, () => pdf.lib),
  )
  vi.doMock(
    LEGACY_VIEWER,
    pdf.module(LEGACY_VIEWER, () => pdf.viewer, true),
  )
  pdf.late = ''
  pdf.refused = false
  pdf.when = Promise.resolve()
  pdf.asked = []
  pdf.libFirst = []
  pdf.panes = []
  pdf.documents = []
  delete (globalThis as { pdfjsLib?: unknown }).pdfjsLib
  errors = []
  unhandled = []
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void errors.push(a))
  process.on('unhandledRejection', onUnhandled)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  // (the viewer's sheet is linked by its address and never read here: the test's document asks no network for it)
  sheets.disableCSSFileLoading = true
  sheets.handleDisabledFileLoadingAsSuccess = true
})
afterEach(async () => {
  reader?.close()
  reader = null
  await pass()
  process.off('unhandledRejection', onUnhandled)
  Object.assign(sheets, sheetsBefore)
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

type Build = 'modern' | 'legacy'
/** a reader of the paper over `s`, its kit the build's own loader's; `told`, called at each state the reader tells */
async function open(s: ReturnType<typeof server>, build: Build, told: (r: Reader) => void = () => {}) {
  const { openReader } = await import('../src/reader.ts')
  const { LEGACY } = await import('../src/pdfjs/legacy.ts')
  const root = document.createElement('div')
  document.body.append(root)
  const r = openReader(root, {
    host: {
      fetch: s.fetch,
      original: () => ORIGINAL,
      prefs: {
        read: async () => ({ ...DEFAULTS, display: 'bilingual', target: 'de' }),
        write: async () => {},
        watch: () => () => {},
      },
    },
    paper: '2600.00001v1',
    visit: { display: 'bilingual', target: 'de' },
    // (no typesetter: nothing is laid)
    engine: {},
    ...(build === 'legacy' ? { pdfjs: LEGACY } : {}),
  })
  reader = r
  r.subscribe(() => told(r))
  return { r, root }
}
/** the refusal's own words, under what the test runner wraps a module's refusal in */
const wordsOf = (e: unknown): string => {
  const said: string[] = []
  for (let x = e as { message?: string; cause?: unknown } | undefined; x; x = x.cause as typeof x)
    said.push(String(x.message))
  return said.join(' <- ')
}
const MODULES: Record<Build, { library: string; viewer: string }> = {
  modern: { library: LIB, viewer: VIEWER },
  legacy: { library: LEGACY_LIB, viewer: LEGACY_VIEWER },
}

describe('a kit that cannot be loaded is the session’s crash', () => {
  const cases = (['modern', 'legacy'] as const).flatMap((build) =>
    (['library', 'viewer'] as const).flatMap((part) =>
      ([false, true] as const).map((answered) => ({
        build,
        part,
        answered,
        when: answered
          ? 'after the document, the head and the original’s first range are in'
          : 'before any ask is answered',
      })),
    ),
  )
  it.each(cases)(
    'the $build build’s $part refused, $when: crashed told once, nothing made of PDF.js, nothing more asked, and the host’s close leaves nothing behind',
    async ({ build, part, answered }) => {
      const s = server(answered)
      let refuse = () => {}
      pdf.late = MODULES[build][part]
      pdf.refused = true
      pdf.when = new Promise<void>((go) => (refuse = go))
      // (the host's part, as the website's: a crash with nothing on screen closes the reader; what was asked by then kept)
      const tells: boolean[] = []
      let askedAtCrash: string[] | null = null
      const { r, root } = await open(s, build, (x) => {
        const crashed = x.state().crashed
        tells.push(crashed)
        if (!crashed) return
        askedAtCrash = s.paths()
        x.close()
      })
      // (past the session's gate, 1.5 s: the layer's code asked where the layer is ready)
      await pass(3_000)
      if (answered)
        await until(
          () => r.state().layer.s === 'ready' && r.probe()['at.head'] !== undefined,
          () => JSON.stringify({ layer: r.state().layer, asked: s.paths() }),
        )
      expect(r.state().crashed).toBe(false)
      expect(r.state().original.s).toBe('opening')
      const askedBefore = s.paths()
      expect(askedBefore).toContain(ORIGINAL)
      if (answered) expect(askedBefore).toContain(`/api/v2/o/${CATALOG.path}`)
      // (the kit's modules asked so far, the refused one among them, each once)
      const asked = [...pdf.asked]
      expect(asked).toContain(MODULES[build][part])
      expect(new Set(asked).size).toBe(asked.length)

      refuse()
      await pass()
      expect(r.state().crashed).toBe(true)
      // told to the host, once: the tell that closed the reader
      expect(tells.filter(Boolean)).toEqual([true])
      expect(errors.map((e) => [e[0], wordsOf(e[1])])).toEqual([
        ['[reader] the session crashed:', expect.stringContaining(`${pdf.late}: 503`)],
      ])
      expect(unhandled.map(wordsOf)).toEqual([])
      // nothing asked between the refusal and its telling
      expect(askedAtCrash).toEqual(askedBefore)
      // nothing made of PDF.js: no pane, no document, no worker
      expect(pdf.panes).toEqual([])
      expect(pdf.documents).toEqual([])

      // the close the host made: a minute on, nothing asked since (our server, arXiv, the kit again), nothing left
      await pass(60_000)
      expect(s.paths()).toEqual(askedBefore)
      expect(pdf.asked).toEqual(asked)
      expect(
        s.asks.filter((a) => !a.answered && !a.signal?.aborted).map((a) => a.path),
        'asks still in flight',
      ).toEqual([])
      expect(s.streams.map((x) => x.cancelled)).toEqual(s.streams.map(() => true))
      expect(r.probe()).toMatchObject({ live: 0, clockDue: 0, workers: 0, crashed: true })
      expect(vi.getTimerCount()).toBe(0)
      expect([root.childElementCount, root.className]).toEqual([0, ''])
      expect(errors.length).toBe(1)
      expect(unhandled.map(wordsOf)).toEqual([])
    },
  )

  it('a host that keeps the crashed reader open is asked what a reader whose kit is still loading asks, and no more', async () => {
    const asked: string[][] = []
    for (const lost of [true, false]) {
      vi.resetModules()
      const s = server(true)
      let refuse = () => {}
      pdf.late = VIEWER
      pdf.refused = true
      pdf.when = new Promise<void>((go) => (refuse = go))
      const { r } = await open(s, 'modern')
      await pass(3_000)
      await until(
        () => r.probe()['at.head'] !== undefined,
        () => JSON.stringify(r.state().layer),
      )
      if (lost) refuse()
      await pass(120_000)
      expect(r.state().crashed).toBe(lost)
      asked.push(s.paths())
      r.close()
      await pass()
      // (the kit that never came: its import let go with the test, a refusal nobody waits for)
      if (!lost) refuse()
    }
    expect(asked[0]).toEqual(asked[1])
    expect(unhandled.map(wordsOf)).toEqual([])
  })
})

describe('a kit that loads is as before', () => {
  it.each(['modern', 'legacy'] as const)(
    'the %s build: the library the page’s before its viewer is asked, the panes made over the kit, the original opened on a worker of its own, a command given before the panes run once they are; no crash',
    async (build) => {
      const workers: { url: string; name: string; ended: boolean }[] = []
      vi.stubGlobal(
        'Worker',
        class {
          url: string
          name: string
          ended = false
          constructor(url: string, o: { name: string }) {
            this.url = url
            this.name = o.name
            workers.push(this)
          }
          terminate() {
            this.ended = true
          }
        },
      )
      const s = server(true)
      const { r, root } = await open(s, build)
      r.do({ do: 'zoomBy', factor: 2 })
      // (short of the session's gate, 1.5 s: the layer's code, which composes over real panes, is not asked)
      await pass(1_000)
      await until(
        () => r.state().original.s === 'open',
        () => JSON.stringify({ original: r.state().original, asked: pdf.asked }),
      )
      expect([...pdf.asked].sort()).toEqual([MODULES[build].library, MODULES[build].viewer].sort())
      expect(pdf.libFirst).toEqual([true])
      expect(r.state().crashed).toBe(false)
      expect(errors).toEqual([])
      expect(pdf.panes.length).toBe(1)
      expect(pdf.isLib(pdf.panes[0]?.kit.lib)).toBe(true)
      expect(root.querySelector('link[rel="stylesheet"]')?.getAttribute('href')).toBe('/pdfjs/6.3.289/pdf_viewer.css')
      expect(pdf.panes[0]?.calls.filter(([name]) => name === 'zoomBy')).toEqual([['zoomBy', [2]]])
      expect(pdf.isLib(pdf.documents[0]?.lib)).toBe(true)
      expect(pdf.documents[0]?.options.worker).toBeInstanceOf(pdf.lib.PDFWorker)
      const script = build === 'legacy' ? 'legacy/pdf.worker.min.mjs' : 'pdf.worker.min.mjs'
      expect(workers[0]).toMatchObject({ url: `/pdfjs/6.3.289/${script}`, name: 'axt-original', ended: false })
      expect(r.probe().workers).toBeGreaterThan(0)
      r.close()
      await pass()
      expect(workers.map((w) => w.ended)).toEqual(workers.map(() => true))
      expect(r.probe()).toMatchObject({ live: 0, clockDue: 0, workers: 0, crashed: false })
      expect(unhandled.map(wordsOf)).toEqual([])
    },
  )

  it('a reader closed while its kit loads: the kit, once in, is let go and makes nothing', async () => {
    const s = server(true)
    let serve = () => {}
    pdf.late = VIEWER
    pdf.when = new Promise<void>((go) => (serve = go))
    const { r, root } = await open(s, 'modern')
    await pass(100)
    r.close()
    serve()
    await pass(3_000)
    expect([...pdf.asked].sort()).toEqual([LIB, VIEWER].sort())
    expect(pdf.panes).toEqual([])
    expect(pdf.documents).toEqual([])
    expect([root.childElementCount, root.className]).toEqual([0, ''])
    expect(r.probe()).toMatchObject({ live: 0, clockDue: 0, workers: 0, crashed: false })
    expect(errors).toEqual([])
    expect(unhandled.map(wordsOf)).toEqual([])
  })
})
