// A reader that cannot start ends there (reader.ts `cannotStart`, PDF-READER §11.5): PDF.js's viewer refused, a throw while the
// panes are made, or the original's first worker lost before its first message (an error first, a throw of its constructor).
// Ended, it asks nothing, calls for no translation and keeps no timer and no worker, whatever its host does next and however
// long it keeps the reader; each host listening then is told once, of a state that says so (`ended`, with `crashed`), whatever
// another listener does; a reader closed before is told nothing. A reader that starts goes on as before: its original opens
// and its units are translated, a worker's error after its first message ending nothing, and an original's worker made again
// once one has spoken failing before its own is the original's failure, read again, never the end. The commands given before
// the panes reach them in the order given. A close lets the objects' reads go: a head under way is not asked again after its
// bound nor taken when it comes, and rows that come after the close are not waited on; rows of a target changed from are not
// the new one's.
//
// PDF.js's modules, its worker, the panes and the documents' open are stood in for; our server and arXiv's are the s1-columns
// bundle's objects over a fetch that keeps every ask with its signal.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chunkDigests, type PaperDoc as Doc, type Row, write } from '@readarxiv/format'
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
/** a Worker of the page's: its role's name, its events (`message`, `error`) dispatched to its listeners and to its handler
 *  properties, as a Worker's are */
class Port extends EventTarget {
  name: string
  onerror: ((e: Event) => void) | null = null
  onmessage: ((e: MessageEvent) => void) | null = null
  constructor(_url: string, o: { name: string }) {
    super()
    if (o.name === refusedWorker) throw new Error('no worker')
    this.name = o.name
    ports.push(this)
  }
  override dispatchEvent(e: Event) {
    const heard = super.dispatchEvent(e)
    if (e.type === 'error') this.onerror?.(e)
    else if (e.type === 'message') this.onmessage?.(e as MessageEvent)
    return heard
  }
  terminate() {
    terminated.push(this)
  }
}
const ports: Port[] = []
const terminated: Port[] = []
const calls = { zoom: vi.fn(), write: vi.fn(async () => {}), open: vi.fn() }
const unhandled: unknown[] = []
const onReject = (e: unknown) => void unhandled.push(e)
/** the viewer refused once `release` is called; what throws while the panes are made; the worker whose making throws; whether
 *  the documents open (a worker that never starts opens none), or each is held until `settle`; what the panes do as their
 *  first listener is put on */
let refused = false
let release: () => void
let wait: Promise<void>
let throws: 'sheets' | 'panes' | null = null
let refusedWorker = ''
let opens: boolean | 'held' = true
let settle: (() => void) | null = null
let onPanes: (() => void) | null = null
let reader: Reader | null = null
/** the original's workers, in the order made; the first */
const originals = () => ports.filter((p) => p.name === 'axt-original')
const original = () => originals()[0] as Port
/** a worker's first message (PDF.js's `ready`), or its error before any */
const speak = (p: Port) => p.dispatchEvent(new MessageEvent('message'))
const fail = (p: Port) => p.dispatchEvent(new Event('error'))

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
/** the paper's layer made again over another file (its version's digit changed: the file reads), served as our copy by its
 *  digest: its head, and the newer document that names it */
const remade = (() => {
  const file = new Uint8Array(pdf)
  const at = Buffer.from(pdf).indexOf('%PDF-') + 7
  file[at] = file[at] === 0x35 ? 0x36 : 0x35
  const sha256 = createHash('sha256').update(file).digest('hex')
  const was = JSON.parse(new TextDecoder().decode(bytes(files.find((x) => x.endsWith('.head')) as string)))
  const head = write('head', {
    ...was,
    original: { bytes: file.length, sha256, chunk: 65536, chunks: chunkDigests(file) },
  })
  const catalog = { path: `p/2600_00001v1/x/${head.digest}`, sha256: head.digest, bytes: head.bytes.length }
  const d: Doc = { ...doc, rev: 2, layer: layerOf({ catalog, units, stale: false }) }
  return { file, head, doc: d, copy: `/api/v2/o/arxiv/2600_00001v1/${sha256}.pdf` }
})()

/** our server and arXiv's over the paper's document `d`, every ask's path kept. `hold(match)` keeps back the answers of the
 *  paths that include `match` until `go`, each let go at its abort meanwhile, or, `deaf`, answered whatever was aborted (an
 *  answer already on its way); the signals they were asked with kept. `tell(newer)`: a newer document, on the follows open and
 *  every one after */
function server(d: Doc = doc) {
  const paths: string[] = []
  const holds: { match: string; deaf: boolean; gate: Promise<void>; signals: (AbortSignal | null | undefined)[] }[] = []
  const ranges = rangedServer(
    new Map([
      [ORIGINAL, { bytes: pdf, etag: '"s1"' }],
      [remade.copy, { bytes: remade.file, etag: '"s2"' }],
    ]),
  )
  const follows: ReadableStreamDefaultController<Uint8Array>[] = []
  const say = (c: ReadableStreamDefaultController<Uint8Array>) => {
    try {
      c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(d)}\n\n`))
    } catch {
      /* a follow let go */
    }
  }
  const tell = (newer: Doc) => {
    d = newer
    for (const c of follows) say(c)
  }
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
    if (path === ORIGINAL || path === remade.copy) return ranges.fetch(url, init)
    // (the follow: the document, the stream left open as our server's is)
    if (path.startsWith('/api/v2/papers/')) {
      const body = new ReadableStream<Uint8Array>({
        start: (c) => {
          follows.push(c)
          say(c)
        },
      })
      return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
    }
    if (path.endsWith(`/${remade.head.digest}`)) return new Response(new Uint8Array(remade.head.bytes))
    const file = files.find((name) => path.endsWith(`/${name.slice(0, 64)}`))
    return file ? new Response(bytes(file)) : new Response(null, { status: 404 })
  }
  const hold = (match: string, deaf = false) => {
    let go = () => {}
    const h = { match, deaf, gate: new Promise<void>((resolve) => (go = resolve)), signals: [] }
    holds.push(h)
    return { signals: h.signals as (AbortSignal | null | undefined)[], go }
  }
  return { paths, fetch, hold, tell }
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
/** settled until `ok`, the clock still, bounded by 3 s of real time (a head is held to its digest off the main thread, which no
 *  count of turns waits for); `said` the state in the failure's message */
async function until(ok: () => boolean, said: () => string) {
  const end = performance.now() + 3_000
  while (!ok()) {
    if (performance.now() > end) throw new Error(`not so after 3 s: ${said()}`)
    await tick()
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
  settle = null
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
      const stack = { pages: 0, element: document.createElement('div'), ...idle('near centre refresh asked dropKept') }
      return {
        ...idle('setDisplay setSync setSwapped noLayer drop dispose settle letAheadGo leftDrawing'),
        open: calls.open,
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
    // (each a document of its own; let go, one not settled is refused, as openRanged's own is)
    openRanged: () => {
      const doc = { numPages: 2, getMetadata: async () => null, getOutline: async () => null }
      let refuse = (_: unknown) => {}
      const promise =
        opens === true
          ? Promise.resolve(doc)
          : new Promise((resolve, reject) => {
              refuse = reject
              if (opens === 'held') settle = () => resolve(doc)
            })
      return { promise, destroy: async () => refuse(new Error('the document was let go')), opened: true }
    },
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
 *  held until they are made), no host listening: its state read by none until a test reads it */
async function unheard(s: Server, translate?: Host['translate']) {
  const { openReader } = await import('../src/reader.ts')
  const root = document.body.appendChild(document.createElement('div'))
  const r = openReader(root, {
    host: {
      fetch: s.fetch,
      original: () => ORIGINAL,
      copy: (ref, sha256) => `/api/v2/o/arxiv/${ref.replace(/[./]/g, '_')}/${sha256}.pdf`,
      prefs: { read: async () => prefs, write: calls.write, watch: () => () => {} },
      ...(translate ? { translate } : {}),
    },
    paper: PAPER,
    visit: { display: 'bilingual', target: 'de' },
    engine: {},
  })
  reader = r
  r.do({ do: 'zoomBy', factor: 2 })
  return { r, root }
}
/** that reader, its hosts listening: one that, told of the end, gives a command and throws (`first`), and one after it, which
 *  keeps each telling: whether the state said the reader had ended, and what it was called with (`args`: nothing, by contract) */
async function open(s: Server, translate?: Host['translate']) {
  const { r, root } = await unheard(s, translate)
  const first = vi.fn()
  r.subscribe(() => {
    if (!r.state().ended) return
    first()
    r.do({ do: 'set', prefs: { target: 'fr' } })
    throw Error('a host')
  })
  const told: boolean[] = []
  const args: unknown[][] = []
  r.subscribe((...a: unknown[]) => {
    told.push(!!r.state().ended)
    args.push(a)
  })
  return { root, r, first, told, args }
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
    const { r, root, first, told, args } = await open(s, translate)
    await tick(stage === 'late' ? 2000 : 10)
    expect(head.signals).toHaveLength(stage === 'late' ? 1 : 0)
    if (stage === 'closed') r.close()
    const asked = s.paths.length
    release()
    if (stage === 'worker') fail(original())
    await tick(65_000)
    head.go()
    await tick(60_000)
    const ends = stage === 'closed' ? 0 : 1
    expect([first.mock.calls.length, told.filter((x) => x).length, told.at(-1) === true]).toEqual([ends, ends, !!ends])
    expect(args.filter((a) => a.length)).toEqual([])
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
      speak(original())
      fail(original())
    }
    await tick(5000)
    // (the units read and held to their digests: handed over)
    await until(
      () => new Set(ids).size === 15,
      () => JSON.stringify({ original: r.state().original, handed: new Set(ids).size }),
    )
    expect([r.state().original.s, r.state().crashed, told.some((x) => x)]).toEqual(['open', false, false])
    r.close()
    await tick()
    expect(new Set(terminated)).toEqual(new Set(ports))
  },
)

// The layer made again over another file once the reader has read (session/machine.ts `head`: the original opened again, our
// copy of the new file by its digest), the new original's worker lost before its first message: once (its error, a throw of
// its making) or in a row. The session's original worker has spoken, so this is no start that failed: the original failed as
// the network fails it, read again a second on, the worker let go at once (none kept by failures in a row), and the original
// opens once a worker starts; the reader never ends, and its hosts are told of no end
it.each([
  ['its error', 1],
  ['a throw of its making', 1],
  ['its error', 4],
] as const)(
  'the original made again once the reader has read, its worker lost (%s, %i in a row): read again, never the end',
  async (how, times) => {
    const s = server()
    const { r, first, told } = await open(s)
    const said = () => JSON.stringify({ original: r.state().original, made: originals().length })
    await tick(10)
    speak(original())
    await tick(3000)
    await until(() => r.state().original.s === 'open', said)
    const before = r.state()
    opens = false
    if (how === 'a throw of its making') refusedWorker = 'axt-original'
    s.tell(remade.doc)
    const workers: number[] = []
    for (let n = 0; n < times; n++) {
      await tick(n ? 1000 : 50)
      // (the newer head read and held to its digest, then the original opened again: its next worker made, or its making thrown)
      await until(() => (how === 'its error' ? originals().length === n + 2 : r.state().original.s === 'failed'), said)
      if (how === 'its error') fail(originals().at(-1) as Port)
      await tick()
      expect({ ended: !!r.state().ended, ...r.state().original }).toMatchObject({
        ended: false,
        s: 'failed',
        why: 'network',
      })
      workers.push(Number(r.probe().workers))
    }
    opens = true
    refusedWorker = ''
    await tick(1000)
    await until(() => r.state().original.s === 'open', said)
    expect([before.original.s, r.state().original.s]).toEqual(['open', 'open'])
    expect([first.mock.calls.length, told.some((x) => x), !!r.state().ended, r.state().crashed]).toEqual([
      0,
      false,
      false,
      false,
    ])
    // (the workers made between the first and the one that opens: those that failed, each ended)
    const failed = originals().slice(1, -1)
    expect([failed.length, failed.filter((p) => terminated.includes(p)).length]).toEqual([
      how === 'its error' ? times : 0,
      failed.length,
    ])
    expect(Math.max(...workers)).toBeLessThanOrEqual(1)
  },
)

// The original's document settling in the very turn its ticket is let go: by the reader's close, or by its worker lost once
// the reader has read (the original made again over a newer file, as above). The loss is told to its ticket at once, which
// lets the ticket go, so a document settling beside it, before or after in that turn, is taken by none: never handed to the
// panes; the original failed as the network fails it, read again a second on, and the next document is the one shown
it.each([
  ['the reader closed', 'before'],
  ['its worker lost', 'before'],
  ['its worker lost', 'after'],
] as const)(
  'a document that settles in the turn its ticket is let go is taken by none: %s, the document %s',
  async (how, when) => {
    const s = server()
    const lost = how === 'its worker lost'
    if (!lost) opens = 'held'
    const { r, told } = await open(s)
    const said = () => JSON.stringify({ original: r.state().original, made: originals().length, held: !!settle })
    await tick(10)
    speak(original())
    if (lost) {
      await tick(3000)
      await until(() => r.state().original.s === 'open', said)
      opens = 'held'
      s.tell(remade.doc)
    }
    await until(() => !!settle && originals().length === (lost ? 2 : 1), said)
    const taken = calls.open.mock.calls.length
    const end = () => (lost ? fail(originals().at(-1) as Port) : r.close())
    if (when === 'after') end()
    settle?.()
    if (when === 'before') end()
    await tick()
    expect(calls.open.mock.calls.length).toBe(taken)
    if (!lost) return
    expect({ ended: !!r.state().ended, ...r.state().original }).toMatchObject({
      ended: false,
      s: 'failed',
      why: 'network',
    })
    opens = true
    await tick(1000)
    await until(() => r.state().original.s === 'open', said)
    expect([calls.open.mock.calls.length, told.some((x) => x)]).toEqual([taken + 1, false])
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

// (the last held being given, none is held: one given inside it is given at once, before it ends)
it('a command given while the last held is being given is given inside it', async () => {
  const { r } = await open(server())
  const order: unknown[] = []
  calls.zoom.mockImplementation((x) => void order.push(x))
  calls.zoom.mockImplementationOnce(() => {
    order.push('start')
    r.do({ do: 'zoom', to: 3 })
    order.push('end')
  })
  await tick(500)
  expect(order).toEqual(['start', 3, 'end'])
})

// (one held that throws as it is given: those held after it are given still, in order, with none given since)
it('the commands held after one that threw are given still', async () => {
  const { r } = await open(server())
  r.do({ do: 'zoom', to: 1.5 })
  r.do({ do: 'zoom', to: 3 })
  calls.zoom.mockImplementationOnce(() => {
    throw Error('a host')
  })
  await tick(500)
  expect(calls.zoom.mock.calls).toEqual([[2], [1.5], [3]])
})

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

// A host that reads the state for the first time once a close is past sees what the reader held at the close: a head that comes
// after it is not taken (its layer counts no unit)
it('a head that comes after the close is not taken, the state first read after it', async () => {
  const s = server()
  const head = s.hold(HEAD, true)
  const { r } = await unheard(s)
  await tick(2000)
  expect(head.signals).toHaveLength(1)
  r.close()
  head.go()
  await tick(65_000)
  expect(r.state().layer).toMatchObject({ s: 'ready', total: 0 })
})

// The target changed while the old target's rows are read: those rows, answered after it, are not the new target's (its count
// stays at none, still waited on)
it("the old target's rows answered after the target changed count nothing for the new one", async () => {
  const data = new TextEncoder().encode(JSON.stringify({ format: 1, rows }))
  const sha256 = createHash('sha256').update(data).digest('hex')
  const at = { path: `r/2600_00001v1/de/t/${sha256}`, sha256, bytes: data.length }
  const targets = {
    de: runOf({ state: 'running', units, rows: [at], done: 15, total: 16 }),
    fr: runOf({ state: 'running', units, rows: [], done: 0, total: 15 }),
  }
  const s = server({ ...doc, targets })
  const response = Promise.withResolvers<Response>()
  const fetch = s.fetch
  let asked = false
  s.fetch = async (url, i) => {
    if (!url.includes(sha256)) return fetch(url, i)
    asked = true
    return response.promise
  }
  const { r } = await open(s)
  await tick(2100)
  expect(asked).toBe(true)
  r.do({ do: 'set', prefs: { target: 'fr' } })
  await tick(50)
  const before = r.state().rows
  response.resolve(new Response(data))
  await tick(50)
  expect([before, r.state().rows]).toMatchObject([
    { target: 'fr', got: 0 },
    { target: 'fr', got: 0, waits: true },
  ])
})
