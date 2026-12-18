// What a reader's close leaves of its objects' reads (the head, the parts, the units: session/client.ts `objectStore`), beside
// a reader whose kit loads, as it was: the first rows of the file that holds a reader that cannot start (PDF-READER §11.5).
//
// PDF.js's modules, the panes and the documents' open are stood in for; our server and arXiv's are the s1-columns bundle's
// objects over a fetch that keeps every ask with its signal.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PaperDoc as Doc } from '@readarxiv/format'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULTS } from '../src/prefs.ts'
import type { Host, Reader } from '../src/reader.ts'
import { layerOf, paperDoc, prepareOf, runOf } from './helpers/doc.ts'
import { rangedServer } from './helpers/ranged-server.ts'

const modern = ['pdfjs-dist', 'pdfjs-dist/web/pdf_viewer.mjs'] as const
const legacy = ['pdfjs-dist/legacy/build/pdf.mjs', 'pdfjs-dist/legacy/web/pdf_viewer.mjs'] as const
const builds = [modern, legacy]
type Build = (typeof builds)[number]
class PDFWorker {
  destroy() {}
}
class TextLayerBuilder {
  cancel() {}
}
const calls = { pane: vi.fn(), zoom: vi.fn(), doc: vi.fn(), worker: vi.fn(), end: vi.fn() }
/** the modules asked, in order; the console's error lines; the rejections nothing handled */
const modules: string[] = []
const errors: unknown[][] = []
const unhandled: unknown[] = []
const onReject = (e: unknown) => void unhandled.push(e)
/** the module refused once `release` is called (none: each served at once) */
let refused = ''
let release: () => void
let wait: Promise<void>
let reader: Reader | null = null

const fixture = join(import.meta.dirname, '../e2e/fixtures/s1-columns')
const bundle = join(fixture, 'bundle')
const PAPER = '2600.00001v1'
const ORIGINAL = 'https://arxiv.org/pdf/2600.00001v1'
const pdf = new Uint8Array(readFileSync(join(fixture, 'arxiv.pdf')))
const files = readdirSync(bundle).filter((x) => /^[0-9a-f]{64}\./.test(x))
const bytes = (name: string) => new Uint8Array(readFileSync(join(bundle, name)))
const ref = (ext: string) => {
  const value = bytes(files.find((name) => name.endsWith(ext)) as string)
  const sha256 = createHash('sha256').update(value).digest('hex')
  return { path: `p/2600_00001v1/x/${sha256}`, sha256, bytes: value.length }
}
const catalog = ref('.head')
const units = [ref('.units')]
const doc: Doc = paperDoc({
  prepare: prepareOf({ state: 'done', units }),
  layer: layerOf({ catalog, units, stale: false }),
  targets: { de: runOf({ state: 'done', units }) },
})
const HEAD = `/api/v2/o/${catalog.path}`

/** our server and arXiv's: every ask's path kept, and the signal of each that got no answer; `answers` false, none is ever
 *  answered (each ends at its abort). `hold` keeps back the answers of the paths that include `match` until `go`: one let go
 *  at its abort meanwhile, or, `deaf`, answered whatever was aborted (an answer already on its way) */
function server(answers: boolean) {
  const paths: string[] = []
  const unanswered: (AbortSignal | null | undefined)[] = []
  const streams: { cancelled: boolean }[] = []
  const holds: { match: string; deaf: boolean; gate: Promise<void>; signals: (AbortSignal | null | undefined)[] }[] = []
  const ranges = rangedServer(new Map([[ORIGINAL, { bytes: pdf, etag: '"s1"' }]]))
  const aborted = (signal: AbortSignal | null | undefined) =>
    new Promise<never>((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)))
  const fetch: Host['fetch'] = async (url, init) => {
    const path = url.split('?')[0] as string
    paths.push(path)
    const signal = init?.signal
    if (!answers) {
      unanswered.push(signal)
      return aborted(signal)
    }
    const h = holds.find((x) => path.includes(x.match))
    if (h) {
      h.signals.push(signal)
      await (h.deaf ? h.gate : Promise.race([h.gate, aborted(signal)]))
      if (!h.deaf && signal?.aborted) throw signal.reason
    }
    if (path === ORIGINAL) return ranges.fetch(url, init)
    if (path.startsWith('/api/v2/papers/')) {
      const state = { cancelled: false }
      const cancelled = () => {
        state.cancelled = true
      }
      streams.push(state)
      signal?.addEventListener('abort', cancelled)
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(doc)}\n\n`))
        },
        cancel: cancelled,
      })
      return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
    }
    const file = files.find((name) => path.endsWith(`/${name.slice(0, 64)}`))
    return file ? new Response(bytes(file)) : new Response(null, { status: 404 })
  }
  const hold = (match: string, deaf = false) => {
    let go = () => {}
    const h = { match, deaf, gate: new Promise<void>((resolve) => (go = resolve)), signals: [] }
    holds.push(h)
    return { signals: h.signals as (AbortSignal | null | undefined)[], go }
  }
  return { paths, unanswered, streams, fetch, hold }
}
type Server = ReturnType<typeof server>

/** the clock moved on by `ms`, then the promises and the fixture's answers settled */
async function tick(ms = 0) {
  await vi.advanceTimersByTimeAsync(ms)
  for (let i = 0; i < 20; i++) {
    await new Promise<void>((resolve) => setImmediate(resolve))
    await vi.advanceTimersByTimeAsync(0)
  }
}
/** the promises and the fixture's answers settled, the clock not moved: no timer of the reader's runs */
async function turns() {
  for (let i = 0; i < 30; i++) await new Promise<void>((resolve) => setImmediate(resolve))
}
const sheets = (window as unknown as { happyDOM: { settings: Record<string, boolean> } }).happyDOM.settings
const { disableCSSFileLoading, handleDisabledFileLoadingAsSuccess } = sheets
beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  for (const a of [modules, errors, unhandled]) a.length = 0
  refused = ''
  wait = new Promise<void>((resolve) => (release = resolve))
  for (const pair of builds)
    for (const name of pair)
      vi.doMock(name, async () => {
        modules.push(name)
        if (name === refused) {
          await wait
          if (refused) throw new Error('503')
        }
        return name === pair[0] ? { version: '6.3.289', PDFWorker } : { TextLayerBuilder }
      })
  vi.doMock('../src/panes/panes.ts', () => ({
    createPanes: (o: { kit: object }) => {
      calls.pane(o.kit)
      const noop = () => {}
      return {
        on: noop,
        setDisplay: noop,
        setSync: noop,
        setSwapped: noop,
        noLayer: noop,
        open: noop,
        drop: noop,
        dispose: noop,
        zoomBy: calls.zoom,
        pageOf: () => 0,
        right: { pages: 0 },
      }
    },
  }))
  vi.doMock('../src/bytes/ranged.ts', async (real) => ({
    ...(await real<object>()),
    openRanged: (lib: object) => {
      calls.doc(lib)
      const promise = Promise.resolve({ numPages: 2, getMetadata: async () => null, getOutline: async () => null })
      return { promise, destroy: async () => {}, opened: true }
    },
  }))
  vi.stubGlobal(
    'Worker',
    class {
      constructor() {
        calls.worker()
      }
      terminate() {
        calls.end()
      }
    },
  )
  vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a))
  process.on('unhandledRejection', onReject)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  Object.assign(sheets, { disableCSSFileLoading: true, handleDisabledFileLoadingAsSuccess: true })
})
afterEach(async () => {
  reader?.close()
  reader = null
  // (a module still kept back is served: nothing of a test waits past it)
  refused = ''
  release()
  await tick()
  process.off('unhandledRejection', onReject)
  Object.assign(sheets, { disableCSSFileLoading, handleDisabledFileLoadingAsSuccess })
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  expect(unhandled).toEqual([])
})

const prefs = { ...DEFAULTS, display: 'bilingual' as const, target: 'de' }
/** a host over `s`; `translate`: the extension's, whose rows are made here */
const hostOf = (s: Server, translate?: Host['translate'], original: Host['original'] = () => ORIGINAL): Host => ({
  fetch: s.fetch,
  original,
  prefs: { read: async () => prefs, write: async () => {}, watch: () => () => {} },
  ...(translate ? { translate } : {}),
})
/** a reader opened over `s`, a command given at once (the panes' own: held until they are there) */
async function open(pair: Build, s: Server, translate?: Host['translate']) {
  const { openReader } = await import('../src/reader.ts')
  const { LEGACY } = await import('../src/pdfjs/legacy.ts')
  const root = document.createElement('div')
  document.body.append(root)
  const r = openReader(root, {
    host: hostOf(s, translate),
    paper: PAPER,
    visit: { display: 'bilingual', target: 'de' },
    engine: {},
    ...(pair === legacy ? { pdfjs: LEGACY } : {}),
  })
  reader = r
  r.do({ do: 'zoomBy', factor: 2 })
  /** each telling the host got: whether the reader said it had crashed, and the asks made by then */
  const told: { crashed: boolean; asks: number }[] = []
  r.subscribe(() => void told.push({ crashed: r.state().crashed, asks: s.paths.length }))
  return { root, r, told }
}
describe('a reader closed by its host', () => {
  const end = (r: Reader) => r.close()

  it("a head's read under way is let go: not asked once more after its bound", async () => {
    refused = modern[1]
    const s = server(true)
    const head = s.hold(HEAD)
    const { r } = await open(modern, s)
    await tick(2000)
    expect(head.signals).toHaveLength(1)
    end(r)
    await turns()
    const atOnce = [head.signals.map((signal) => signal?.aborted), vi.getTimerCount()]
    // (its bound of silence, 30 s, and the second on: the ask made once more)
    await tick(65_000)
    expect(s.paths.filter((p) => p === HEAD)).toHaveLength(1)
    expect(atOnce).toEqual([[true], 0])
    expect(r.probe()).toMatchObject({ live: 0, clockDue: 0 })
  })

  it('a head answered after it is not taken: no head held, its first page not asked', async () => {
    refused = modern[1]
    const s = server(true)
    const head = s.hold(HEAD, true)
    const { r } = await open(modern, s)
    await tick(2000)
    expect(head.signals).toHaveLength(1)
    end(r)
    await turns()
    const asks = s.paths.length
    head.go()
    await tick(2000)
    expect(s.paths).toHaveLength(asks)
    expect(r.probe()['at.head']).toBeUndefined()
    expect(r.probe().live).toBe(0)
  })
})

describe('a kit that loads: as before', () => {
  it.each(builds.map((pair) => [pair[0], pair] as const))(
    '%s: the panes over its kit, the original opened with it, the command held applied, the close lets all go',
    async (_, pair) => {
      const s = server(true)
      const { r, root, told } = await open(pair, s)
      await tick(500)
      expect([r.state().original.s, r.state().crashed]).toEqual(['open', false])
      expect(modules).toEqual(pair)
      expect(calls.pane).toHaveBeenCalledTimes(1)
      expect(calls.pane.mock.calls[0]?.[0].lib.PDFWorker).toBe(PDFWorker)
      expect(calls.doc.mock.calls[0]?.[0].PDFWorker).toBe(PDFWorker)
      expect(calls.zoom.mock.calls).toEqual([[2]])
      expect(root.classList.contains('axt-reader')).toBe(true)
      expect(r.probe().workers).toBeGreaterThan(0)
      expect(told.some((t) => t.crashed)).toBe(false)
      r.close()
      await tick()
      expect(calls.end).toHaveBeenCalledTimes(calls.worker.mock.calls.length)
      expect(r.probe()).toMatchObject({ live: 0, workers: 0, clockDue: 0, crashed: false })
      expect([root.childElementCount, root.className, errors]).toEqual([0, '', []])
    },
  )

  it('closed while its viewer loads: nothing made of the kit that comes, nothing marked', async () => {
    refused = modern[1]
    const s = server(true)
    const { r, root } = await open(modern, s)
    await tick(100)
    r.close()
    refused = ''
    release()
    await tick(3000)
    expect(modules).toEqual(modern)
    expect([root.childElementCount, root.className, errors]).toEqual([0, '', []])
    expect(r.probe()).toMatchObject({ live: 0, workers: 0, clockDue: 0, crashed: false })
    expect([calls.pane, calls.doc].map((f) => f.mock.calls.length)).toEqual([0, 0])
  })
})
