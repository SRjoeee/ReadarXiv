// A reader that cannot start ends there (reader.ts `cannotStart`, PDF-READER §11.5): PDF.js's viewer refused, a throw while the
// panes are made, or the original's worker lost before its first message (an error first, a throw of its constructor). Ended,
// it asks nothing, calls for no translation and keeps no timer and no worker, whatever its host does next and however long it
// keeps the reader; each host listening then is told once, of a state that says so (`ended`, with `crashed`), whatever another
// listener does; a reader closed before is told nothing. A reader that starts goes on as before: its original opens and its
// units are translated, a worker's error after its first message ending nothing. The commands given before the panes reach
// them in the order given. A close lets the objects' reads go: a head under way is not asked again after its bound nor taken
// when it comes, and rows that come after the close are not waited on.
//
// PDF.js's modules, its worker, the panes and the documents' open are stood in for; our server and arXiv's are the s1-columns
// bundle's objects over a fetch that keeps every ask with its signal.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PaperDoc as Doc, Row } from '@readarxiv/format'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DEFAULTS } from '../src/prefs.ts'
import type { Host, Reader } from '../src/reader.ts'
import { layerOf, paperDoc, prepareOf, runOf } from './helpers/doc.ts'
import { rangedServer } from './helpers/ranged-server.ts'

class PDFWorker {
  destroy() {}
}
class TextLayerBuilder {
  cancel() {}
}
/** a Worker of the page's: its role's name, its handlers as the kit sets them */
class Port {
  name: string
  onerror: ((e: Event) => void) | null = null
  onmessage: ((e: MessageEvent) => void) | null = null
  constructor(_url: string, o: { name: string }) {
    if (o.name === refusedWorker) throw new Error('no worker')
    this.name = o.name
    ports.push(this)
  }
  terminate() {
    terminated.push(this)
  }
}
const ports: Port[] = []
const terminated: Port[] = []
const calls = { zoom: vi.fn(), write: vi.fn(async () => {}) }
const unhandled: unknown[] = []
const onReject = (e: unknown) => void unhandled.push(e)
/** the viewer refused once `release` is called; what throws while the panes are made; the worker whose making throws; whether
 *  the documents open (a worker that never starts opens none); what the panes do as their first listener is put on */
let refused = false
let release: () => void
let wait: Promise<void>
let throws: 'sheets' | 'panes' | null = null
let refusedWorker = ''
let opens = true
let onPanes: (() => void) | null = null
let reader: Reader | null = null
const original = () => ports.find((p) => p.name === 'axt-original') as Port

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
const rows = (JSON.parse(readFileSync(join(fixture, 'de.rows.json'), 'utf8')) as { rows: Row[] }).rows
const HEAD = `/api/v2/o/${catalog.path}`

/** our server and arXiv's over the paper's document `d`, every ask's path kept. `hold(match)` keeps back the answers of the
 *  paths that include `match` until `go`, each let go at its abort meanwhile, or, `deaf`, answered whatever was aborted (an
 *  answer already on its way); the signals they were asked with kept */
function server(d: Doc = doc) {
  const paths: string[] = []
  const holds: { match: string; deaf: boolean; gate: Promise<void>; signals: (AbortSignal | null | undefined)[] }[] = []
  const ranges = rangedServer(new Map([[ORIGINAL, { bytes: pdf, etag: '"s1"' }]]))
  const aborted = (signal: AbortSignal | null | undefined) =>
    new Promise<never>((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)))
  const fetch: Host['fetch'] = async (url, init) => {
    const path = url.split('?')[0] as string
    paths.push(path)
    const signal = init?.signal
    const h = holds.find((x) => path.includes(x.match))
    if (h) {
      h.signals.push(signal)
      await (h.deaf ? h.gate : Promise.race([h.gate, aborted(signal)]))
      if (!h.deaf && signal?.aborted) throw signal.reason
    }
    if (path === ORIGINAL) return ranges.fetch(url, init)
    // (the follow: the document, the stream left open as our server's is)
    if (path.startsWith('/api/v2/papers/')) {
      const event = new TextEncoder().encode(`data: ${JSON.stringify(d)}\n\n`)
      const body = new ReadableStream({ start: (c) => c.enqueue(event) })
      return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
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
  return { paths, fetch, hold }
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
const sheets = (window as unknown as { happyDOM: { settings: Record<string, boolean> } }).happyDOM.settings
const { disableCSSFileLoading, handleDisabledFileLoadingAsSuccess } = sheets
beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  ports.length = terminated.length = unhandled.length = 0
  refused = false
  throws = onPanes = null
  refusedWorker = ''
  opens = true
  wait = new Promise<void>((resolve) => (release = resolve))
  vi.doMock('pdfjs-dist', () => ({ version: '6.3.289', PDFWorker }))
  vi.doMock('pdfjs-dist/web/pdf_viewer.mjs', async () => {
    if (refused) {
      await wait
      if (refused) throw new Error('503')
    }
    return { TextLayerBuilder }
  })
  vi.doMock('../src/styles.ts', async (real) => {
    const styles = await real<typeof import('../src/styles.ts')>()
    const addSheets: typeof styles.addSheets = (root, sheet) => {
      if (throws === 'sheets') throw new Error('no sheet')
      styles.addSheets(root, sheet)
    }
    return { ...styles, addSheets }
  })
  vi.doMock('../src/panes/panes.ts', () => ({
    createPanes: () => {
      if (throws === 'panes') throw new Error('no panes')
      // (what the session calls on its panes and on the right one's stack, each doing nothing: no page is laid here)
      const idle = (names: string) => Object.fromEntries(names.split(' ').map((name) => [name, () => null]))
      const stack = { pages: 0, element: document.createElement('div'), ...idle('near centre refresh dropKept') }
      return {
        ...idle('setDisplay setSync setSwapped noLayer open drop dispose settle letAheadGo leftDrawing'),
        ...idle('pageElement reading originalOf'),
        on: () => {
          const f = onPanes
          onPanes = null
          f?.()
          return () => {}
        },
        containerOf: () => stack.element,
        zoomBy: calls.zoom,
        zoomTo: calls.zoom,
        pageOf: () => 0,
        right: { ...stack, on: () => () => {} },
      }
    },
  }))
  vi.doMock('../src/compose/groups.ts', () => ({ groupsOf: () => ({ ready: Promise.resolve() }) }))
  vi.doMock('../src/bytes/ranged.ts', async (real) => ({
    ...(await real<object>()),
    openRanged: () => ({
      promise: opens
        ? Promise.resolve({ numPages: 2, getMetadata: async () => null, getOutline: async () => null })
        : new Promise(() => {}),
      destroy: async () => {},
      opened: true,
    }),
  }))
  vi.stubGlobal('Worker', Port)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  process.on('unhandledRejection', onReject)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  Object.assign(sheets, { disableCSSFileLoading: true, handleDisabledFileLoadingAsSuccess: true })
})
afterEach(async () => {
  reader?.close()
  reader = null
  // (a module still kept back is served: nothing of a test waits past it)
  refused = false
  release()
  await tick()
  process.off('unhandledRejection', onReject)
  Object.assign(sheets, { disableCSSFileLoading, handleDisabledFileLoadingAsSuccess })
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  // (a host's own throw is its own; nothing of the reader's is left rejected unheard)
  expect(unhandled.filter((e) => String(e) !== 'Error: a host')).toEqual([])
})

const prefs = { ...DEFAULTS, display: 'bilingual' as const, target: 'de' }
/** a reader over `s` (the extension's where `translate` is given: its rows made here), a command given at once (the panes':
 *  held until they are made). Its hosts listening: one that, told of the end, gives a command and throws (`first`), and one after it, which
 *  keeps each telling: whether the state said the reader had ended */
async function open(s: Server, translate?: Host['translate']) {
  const { openReader } = await import('../src/reader.ts')
  const root = document.body.appendChild(document.createElement('div'))
  const r = openReader(root, {
    host: {
      fetch: s.fetch,
      original: () => ORIGINAL,
      prefs: { read: async () => prefs, write: calls.write, watch: () => () => {} },
      ...(translate ? { translate } : {}),
    },
    paper: PAPER,
    visit: { display: 'bilingual', target: 'de' },
    engine: {},
  })
  reader = r
  r.do({ do: 'zoomBy', factor: 2 })
  const first = vi.fn()
  r.subscribe(() => {
    if (!r.state().ended) return
    first()
    r.do({ do: 'set', prefs: { target: 'fr' } })
    throw Error('a host')
  })
  const told: boolean[] = []
  r.subscribe(() => void told.push(!!r.state().ended))
  return { root, r, first, told }
}
/** a translate that keeps the ids of the units it is handed and translates none */
const translator = () => {
  const ids: string[] = []
  const translate = vi.fn(async function* (u: readonly { id: string }[]): AsyncGenerator<Row> {
    ids.push(...u.map((x) => x.id))
  })
  return { ids, translate }
}

// early: the viewer refused before the session's gate (1.5 s); late: after it, the head asked and answered once the reader has
// ended, past its bound (30 s); sheets, panes: a throw while the panes are made; worker: the original's worker's error before
// any message of it; constructor: its making throws; closed: the viewer refused once the host has closed the reader
it.each(['early', 'late', 'sheets', 'panes', 'worker', 'constructor', 'closed'] as const)(
  'a reader that cannot start ends, its hosts told once, nothing asked or translated since: %s',
  async (stage) => {
    const s = server()
    const head = s.hold(HEAD, true)
    const { ids, translate } = translator()
    refused = stage === 'early' || stage === 'late' || stage === 'closed'
    if (stage === 'sheets' || stage === 'panes') throws = stage
    if (stage === 'constructor') refusedWorker = 'axt-original'
    opens = stage !== 'worker'
    const { r, root, first, told } = await open(s, translate)
    await tick(stage === 'late' ? 2000 : 10)
    expect(head.signals).toHaveLength(stage === 'late' ? 1 : 0)
    if (stage === 'closed') r.close()
    const asked = s.paths.length
    release()
    if (stage === 'worker') original().onerror?.(new Event('error'))
    await tick(65_000)
    head.go()
    await tick(60_000)
    const ends = stage === 'closed' ? 0 : 1
    expect([first.mock.calls.length, told.filter((x) => x).length, told.at(-1) === true]).toEqual([ends, ends, !!ends])
    expect([r.state().crashed, !!r.state().ended]).toEqual([!!ends, !!ends])
    expect(s.paths.slice(asked)).toEqual([])
    if (stage === 'late') expect(head.signals.map((x) => x?.aborted)).toEqual([true])
    expect([ids, calls.write.mock.calls]).toEqual([[], []])
    expect([root.childElementCount, vi.getTimerCount(), new Set(terminated)]).toEqual([0, 0, new Set(ports)])
  },
)

// (the control of the above: the same server and translate, its units handed over)
it.each(['opens', 'its worker fails after its first message'] as const)(
  'a reader that starts goes on: %s',
  async (how) => {
    const { ids, translate } = translator()
    const { r, told } = await open(server(), translate)
    await tick(10)
    if (how !== 'opens') {
      original().onmessage?.(new MessageEvent('message'))
      original().onerror?.(new Event('error'))
    }
    await tick(5000)
    expect([r.state().original.s, r.state().crashed, told.some((x) => x)]).toEqual(['open', false, false])
    expect(new Set(ids).size).toBe(15)
    r.close()
    await tick()
    expect(new Set(terminated)).toEqual(new Set(ports))
  },
)

it.each(['while the panes are made', 'while the commands held are given'] as const)(
  'a command given %s comes after those given before it',
  async (when) => {
    const { r } = await open(server())
    r.do({ do: 'zoom', to: 1.5 })
    const third = () => r.do({ do: 'zoom', to: 3 })
    if (when === 'while the panes are made') onPanes = third
    else calls.zoom.mockImplementationOnce(third)
    await tick(500)
    expect(calls.zoom.mock.calls).toEqual([[2], [1.5], [3]])
  },
)

it('a close while the commands held are given stops them: none is given after it', async () => {
  const { r } = await open(server())
  r.do({ do: 'zoom', to: 1.5 })
  calls.zoom.mockImplementationOnce(() => r.close())
  await tick(500)
  expect(calls.zoom.mock.calls).toEqual([[2]])
})

it.each(['made', 'not made'] as const)(
  'a close with the head under way, the panes %s: nothing asked or taken since',
  async (panes) => {
    const s = server()
    const head = s.hold(HEAD, true)
    refused = panes === 'not made'
    const { r } = await open(s)
    await tick(2000)
    expect(head.signals).toHaveLength(1)
    r.close()
    const asked = s.paths.length
    await tick(65_000)
    head.go()
    await tick(60_000)
    expect(head.signals.map((x) => x?.aborted)).toEqual([true])
    expect(s.paths.slice(asked)).toEqual([])
  },
)

// abort: the rows' read ended by the close; late: answered after it; ended: the reader could not start while they were read.
// The session's runtime is watched for a subscription after its close (one waiting for the next document)
it.each(['abort', 'late', 'ended'] as const)('rows read across a close are not waited on: %s', async (mode) => {
  const data = new TextEncoder().encode(JSON.stringify({ format: 1, rows }))
  const sha256 = createHash('sha256').update(data).digest('hex')
  const at = { path: `r/2600_00001v1/de/t/${sha256}`, sha256, bytes: data.length }
  const s = server({ ...doc, targets: { de: runOf({ state: 'running', units, rows: [at], done: 15, total: 16 }) } })
  const response = Promise.withResolvers<Response>()
  const fetch = s.fetch
  let signal: AbortSignal | undefined
  s.fetch = async (url, i) => {
    if (!url.includes(sha256)) return fetch(url, i)
    signal = i?.signal ?? undefined
    if (mode === 'abort') signal?.addEventListener('abort', () => response.reject(Error('cancelled')))
    return response.promise
  }
  const runtime = await import('../src/session/runtime.ts')
  const make = runtime.createRuntime
  const late = vi.fn()
  vi.spyOn(runtime, 'createRuntime').mockImplementation((o) => {
    const rt = make(o)
    const subscribe = rt.subscribe
    rt.subscribe = (f) => {
      if (rt.state.closed) late()
      return subscribe(f)
    }
    return rt
  })
  refused = mode === 'ended'
  const { r, told } = await open(s)
  await tick(2100)
  if (mode === 'ended') release()
  else r.close()
  await tick()
  expect(signal?.aborted).toBe(true)
  const before = [r.state().rows, s.paths.length, told.length]
  response.resolve(new Response(data))
  await tick(65_000)
  expect([r.state().rows, s.paths.length, told.length]).toEqual(before)
  expect(late).not.toHaveBeenCalled()
})
