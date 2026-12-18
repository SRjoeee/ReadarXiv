// A reader that cannot start ends there (reader.ts `cannotStart`, PDF-READER §11.5): with no kit (PDF.js's library or its
// viewer refused, either build's) or no panes (a throw while they are made) it can do nothing, so it closes itself and its
// host is told once, of a crashed reader. From that moment nothing is asked, no translation is called for, no timer and no
// ask is left, whatever the host does next and however long it keeps the reader; a reader closed before is told nothing and
// marks nothing. A reader whose kit loads is as before. The close it ends by lets the objects' reads go too, an ordinary
// close's as well: a head under way is not asked once more after its bound, and one answered after the close is not taken.
//
// PDF.js's modules, the panes and the documents' open are stood in for; our server and arXiv's are the s1-columns bundle's
// objects over a fetch that keeps every ask with its signal.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PaperDoc as Doc, Row } from '@readarxiv/format'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULTS } from '../src/prefs.ts'
import type { Host, Reader } from '../src/reader.ts'
import { withParts } from './chrome/parts.ts'
import { layerOf, paperDoc, prepareOf, runOf } from './helpers/doc.ts'
import { rangedServer } from './helpers/ranged-server.ts'
import './render-hook.ts'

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
const calls = {
  pane: vi.fn(),
  zoom: vi.fn(),
  doc: vi.fn(),
  worker: vi.fn(),
  end: vi.fn(),
  write: vi.fn(async () => {}),
}
/** the modules asked, in order; the console's error lines; the rejections nothing handled */
const modules: string[] = []
const errors: unknown[][] = []
const unhandled: unknown[] = []
const onReject = (e: unknown) => void unhandled.push(e)
/** the module refused once `release` is called (none: each served at once); what throws while the panes are made; what an
 *  observer of the kit's own promise does in each of the three microtasks after it (`look(0)`, `look(1)`, `look(2)`) */
let refused = ''
let release: () => void
let wait: Promise<void>
let throws: 'sheets' | 'panes' | null = null
let look: ((turn: number) => void) | null = null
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
const rows = (JSON.parse(readFileSync(join(fixture, 'de.rows.json'), 'utf8')) as { rows: Row[] }).rows
const HEAD = `/api/v2/o/${catalog.path}`

/** our server and arXiv's, the paper's document `d`: every ask's path kept, and the signal of each that got no answer;
 *  `answers` false, none is ever answered (each ends at its abort). `hold` keeps back the answers of the paths that include `match` until `go`: one let go
 *  at its abort meanwhile, or, `deaf`, answered whatever was aborted (an answer already on its way) */
function server(answers: boolean, d: Doc = doc) {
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
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(d)}\n\n`))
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
  throws = null
  look = null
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
  vi.doMock('../src/pdfjs/kit.ts', async (real) => {
    const kit = await real<typeof import('../src/pdfjs/kit.ts')>()
    return {
      ...kit,
      loadKit: (o: Parameters<typeof kit.loadKit>[0]) => {
        const loaded = kit.loadKit(o)
        const next = (turn: number) =>
          queueMicrotask(() => {
            look?.(turn)
            if (turn < 2) next(turn + 1)
          })
        void loaded.then(
          () => next(0),
          () => {},
        )
        return loaded
      },
    }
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
    createPanes: (o: { kit: object }) => {
      if (throws === 'panes') throw new Error('no panes')
      calls.pane(o.kit)
      // (what the session calls on its panes and on the right one's stack, each doing nothing: no page is laid here)
      const idle = (names: string) => Object.fromEntries(names.split(' ').map((name) => [name, () => null]))
      const stack = { pages: 0, element: document.createElement('div'), ...idle('near centre refresh dropKept') }
      return {
        ...idle('setDisplay setSync setSwapped noLayer open drop dispose settle letAheadGo leftDrawing'),
        ...idle('pageElement reading originalOf'),
        on: () => () => {},
        containerOf: () => stack.element,
        zoomBy: calls.zoom,
        zoomTo: calls.zoom,
        pageOf: () => 0,
        right: { ...stack, on: () => () => {} },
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
  prefs: { read: async () => prefs, write: calls.write, watch: () => () => {} },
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
/** nothing is left of a reader that ended: no ask under way, no stream read, no timer, no command or listener held, nothing made of
 *  PDF.js, its root as the host gave it, and a command does nothing */
function nothingLeft(r: Reader, root: HTMLElement, s: Server) {
  r.do({ do: 'zoomBy', factor: 2 })
  r.do({ do: 'retry' })
  expect(s.unanswered.every((signal) => signal?.aborted)).toBe(true)
  expect(s.streams.every((stream) => stream.cancelled)).toBe(true)
  for (const f of [calls.pane, calls.doc, calls.worker, calls.zoom]) expect(f).not.toHaveBeenCalled()
  expect(r.probe()).toMatchObject({ live: 0, workers: 0, clockDue: 0, held: 0, listening: 0 })
  expect(vi.getTimerCount()).toBe(0)
  expect([root.childElementCount, root.className]).toEqual([0, ''])
}

describe.each(builds.flatMap((pair) => pair.map((name) => [name, pair] as const)))('%s refused', (name, pair) => {
  // (before any answer; before the session's gate (1.5 s), at a host that translates here; past the gate, the head read)
  it.each([
    ['our server silent', false, 10, false],
    ["before the gate, the extension's host", true, 10, true],
    ['the head read', true, 3000, false],
  ])('%s: the reader ends, its host told once, and nothing more is asked', async (_, answers, at, here) => {
    refused = name
    const s = server(answers)
    const translate = vi.fn(async function* (): AsyncGenerator<Row> {})
    const { r, root, told } = await open(pair, s, here ? translate : undefined)
    await tick(at)
    if (at > 1500) await vi.waitFor(() => expect(r.probe()['at.head']).toBeDefined())
    await tick()
    expect([r.state().original.s, r.state().crashed]).toEqual(['opening', false])
    expect(s.paths).toContain(ORIGINAL)
    expect(s.paths.includes(HEAD)).toBe(at > 1500)
    // (the kit asked once: its library, and its viewer where the library came)
    const [asked, asks, tellings] = [[...modules], s.paths.length, told.length]
    expect(asked).toHaveLength(name === pair[0] ? 1 : 2)
    release()
    await turns()
    // (told at the failure, before any timer: of a crashed reader, already closed, with nothing asked since)
    expect(told.slice(tellings)).toEqual([{ crashed: true, asks }])
    expect(errors).toHaveLength(1)
    nothingLeft(r, root, s)
    await tick(125_000)
    expect(told.slice(tellings)).toEqual([{ crashed: true, asks }])
    expect([s.paths.length, modules, errors.length]).toEqual([asks, asked, 1])
    expect(translate).not.toHaveBeenCalled()
    expect([r.state().crashed, r.probe().crashed]).toEqual([true, true])
    nothingLeft(r, root, s)
  })

  it('refused after the close: nothing told, nothing marked, no line, the root as it was given back', async () => {
    refused = name
    const s = server(false)
    const { r, root, told } = await open(pair, s)
    await tick(10)
    const tellings = told.length
    r.close()
    release()
    await tick(65_000)
    expect(told).toHaveLength(tellings)
    expect([r.state().crashed, r.probe().crashed, errors]).toEqual([false, false, []])
    nothingLeft(r, root, s)
  })
})

it("the extension's host keeps its reader (the chrome's session and controller): the failure card stays, nothing translated", async () => {
  const { openSession } = await import('../src/chrome/open.ts')
  const { createController } = await import('../src/chrome/model.ts')
  const { cardOf } = await import('../src/chrome/status.ts')
  refused = modern[1]
  const s = server(true)
  const translate = vi.fn(async function* (us: readonly { id: string }[]): AsyncGenerator<Row> {
    for (const u of us) yield rows.find((x) => x.id === u.id) as Row
  })
  const crashes: boolean[] = []
  const controller = createController({
    paper: PAPER,
    defaults: DEFAULTS,
    open: openSession({
      paper: PAPER,
      visit: { display: 'bilingual', target: 'de' },
      engine: {},
      host: hostOf(s, translate),
      // (the extension's telling of a crash, src/pdf-reader/host/v2.ts `crashTold`: the chrome's failure, once)
      tell: (events, state, before) =>
        state.crashed && !before?.crashed ? [...events, { type: 'fail', event: 'crashed', text: '' }] : [...events],
      watch: (r, state) => {
        reader = r
        if (state.crashed) crashes.push(true)
      },
    }),
  })
  await controller.attach({ left: document.createElement('div'), right: document.createElement('div') })
  await tick(10)
  const shown = () => {
    const c = controller.getState()
    return { phase: c.phase, action: cardOf(c, (kind) => kind)?.action, pages: c.sides.left.pages + c.layer.laid }
  }
  expect([shown(), crashes]).toEqual([{ phase: 'loading', action: undefined, pages: 0 }, []])
  release()
  await tick(50)
  const asks = s.paths.length
  expect([shown(), crashes]).toEqual([{ phase: 'failed', action: 'retry', pages: 0 }, [true]])
  // (past the gate, the head's bound and the retries: the session before went on to translate, and its events took the card)
  await tick(125_000)
  expect(translate.mock.calls.map(([us]) => us.length)).toEqual([])
  expect(s.paths.slice(asks)).toEqual([])
  expect([shown(), crashes]).toEqual([{ phase: 'failed', action: 'retry', pages: 0 }, [true]])
  expect((reader as Reader | null)?.probe()).toMatchObject({ live: 0, workers: 0, clockDue: 0, crashed: true })
  dispatchEvent(Object.assign(new Event('pagehide'), { persisted: false }))
})

it('what its host does on hearing finds a closed reader: a command given in the telling writes nothing, asks nothing', async () => {
  refused = modern[1]
  const s = server(true)
  const { r } = await open(modern, s)
  r.subscribe(() => {
    if (r.state().crashed) r.do({ do: 'set', prefs: { target: 'fr' } })
  })
  await tick(10)
  const asks = s.paths.length
  release()
  await tick(125_000)
  expect(calls.write).not.toHaveBeenCalled()
  expect(s.paths).toHaveLength(asks)
})

it("a host's listener that throws while told: its own error, once; each of the others told once all the same, nothing held", async () => {
  refused = modern[1]
  const s = server(true)
  const { r, root, told } = await open(modern, s)
  r.subscribe(() => {
    if (r.state().crashed) throw new Error('the host threw')
  })
  // (one listening before the one that throws, `told`, and one after it, which looks at the commands held as it is told)
  const after: unknown[] = []
  r.subscribe(() => r.state().crashed && after.push(r.probe().held))
  await tick(2000)
  const [asks, tellings] = [s.paths.length, told.length]
  release()
  await tick(125_000)
  // (the kit's promise came to its waiters: none of them was left a rejection, the host's error is the one thing unheard)
  expect(unhandled.splice(0).map(String)).toEqual(['Error: the host threw'])
  expect([told.slice(tellings), after]).toEqual([[{ crashed: true, asks }], [0]])
  expect(s.paths).toHaveLength(asks)
  expect(r.probe()).toMatchObject({ live: 0, clockDue: 0, held: 0, crashed: true })
  expect([vi.getTimerCount(), root.childElementCount, root.className]).toEqual([0, 0, ''])
})

it("our server's answer between the failure and its telling: nothing is asked of it, the hosts told as of a closed reader", async () => {
  refused = modern[1]
  const s = server(true)
  // (the document's answer already on its way: it comes whatever was aborted)
  const follow = s.hold('/api/v2/papers/', true)
  const { r, told } = await open(modern, s)
  // (the gate open, the document asked and not answered yet)
  await tick(2000)
  expect(follow.signals).toHaveLength(1)
  const [asks, tellings] = [s.paths.length, told.length]
  // (let go in the turn of the failure's console line: the reader marked and closed, its hosts not told yet)
  const before: unknown[] = []
  vi.mocked(console.error).mockImplementationOnce(() =>
    queueMicrotask(() => {
      before.push([r.state().crashed, told.length - tellings])
      follow.go()
    }),
  )
  release()
  await tick(50)
  expect(before).toEqual([[true, 0]])
  expect(told.slice(tellings)).toEqual([{ crashed: true, asks }])
  expect(s.paths).toHaveLength(asks)
  expect(r.probe().live).toBe(0)
})

it.each(['sheets', 'panes'] as const)(
  'a throw while the %s are made ends the reader as a kit refused does',
  async (stage) => {
    throws = stage
    const s = server(true)
    const { r, root, told } = await open(modern, s)
    await turns()
    expect(told).toEqual([{ crashed: true, asks: s.paths.length }])
    expect(errors).toHaveLength(1)
    const asks = s.paths.length
    await tick(125_000)
    expect([told.length, s.paths.length, r.state().crashed]).toEqual([1, asks, true])
    expect([calls.pane, calls.doc, calls.zoom].map((f) => f.mock.calls.length)).toEqual([0, 0, 0])
    expect(r.probe()).toMatchObject({ live: 0, workers: 0, clockDue: 0 })
    expect([vi.getTimerCount(), root.childElementCount, root.className]).toEqual([0, 0, ''])
  },
)

// (the reader's end is its close: what a close leaves of the objects' reads, a reader that ended leaves too)
describe.each(['closed by its host', 'closed by its host, its panes made', 'ended by a kit refused'])(
  'a reader %s',
  (how) => {
    const end = (r: Reader) => (how.startsWith('closed') ? r.close() : release())
    // (its viewer kept back, so no panes; or its kit come and the original open over its panes)
    beforeEach(() => {
      refused = how.endsWith('made') ? '' : modern[1]
    })

    it("a head's read under way is let go: not asked once more after its bound", async () => {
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

    // (a run of our server's still under way, the first object of its rows being read: the rows read no document after the
    // reader's end. They took the read let go for a read that failed, and waited on for the next document: listening for
    // the abort of a signal already aborted, and to a session that tells no more)
    it("the rows of a run under way: their object's read is let go, and they wait for nothing after it", async () => {
      const sha256 = 'a'.repeat(64)
      const object = { path: `r/2600_00001v1/de/t/${sha256}`, sha256, bytes: 10 }
      const s = server(true, {
        ...doc,
        targets: { de: runOf({ state: 'running', units, rows: [object], total: 15, done: 1 }) },
      })
      const read = s.hold(sha256)
      const { r } = await open(modern, s)
      await tick(200)
      expect(read.signals).toHaveLength(1)
      const listens = vi.spyOn(AbortSignal.prototype, 'addEventListener')
      end(r)
      await tick(65_000)
      expect([read.signals.map((signal) => signal?.aborted), s.paths.filter((p) => p.endsWith(sha256)).length]).toEqual(
        [[true], 1],
      )
      expect(listens.mock.calls.filter(([type]) => type === 'abort')).toEqual([])
      expect(r.probe()).toMatchObject({ live: 0, clockDue: 0 })
    })
  },
)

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
      expect([calls.zoom.mock.calls, r.probe().held]).toEqual([[[2]], 0])
      expect(root.classList.contains('axt-reader')).toBe(true)
      expect(r.probe().workers).toBeGreaterThan(0)
      expect(told.some((t) => t.crashed)).toBe(false)
      const last = r.state()
      r.close()
      await tick()
      expect(calls.end).toHaveBeenCalledTimes(calls.worker.mock.calls.length)
      expect(r.probe()).toMatchObject({ live: 0, workers: 0, clockDue: 0, crashed: false, listening: 0 })
      // (and its state is the one last told, nothing having come since: the close is no change it looks at. Rows that
      // come late with their digest right still change what is read after a close, PDF-READER §11.5)
      expect([root.childElementCount, root.className, errors, r.state() === last]).toEqual([0, '', [], true])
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

  // (an observer of the kit's own promise, in the three microtasks after it: the panes made, the original's document opened,
  // the commands the panes got; a command given in the second comes after the one held since before the kit)
  it("the kit's own turn makes the panes, the next opens the original and applies the commands held, in their order", async () => {
    const seen: number[][] = []
    const s = server(true)
    const { r } = await open(modern, s)
    look = (turn) => {
      seen.push([calls.pane, calls.doc, calls.zoom].map((f) => f.mock.calls.length))
      if (turn === 1) r.do({ do: 'zoom', to: 1.5 })
    }
    await tick(20)
    expect(seen).toEqual([
      [1, 0, 0],
      [1, 1, 1],
      [1, 1, 2],
    ])
    expect(calls.zoom.mock.calls).toEqual([[2], [1.5]])
  })
})

// The chrome's failure card over a reader that could not start, told as a crash with no page to read (chrome/model.ts
// `retry`): nothing of a reader that ended can be asked again, so its Retry loads the page again, as for a session
// that could not open. (A session's own crash gets the same Retry and may still go on by itself: PDF-READER §11.3)
describe("the failure card's Retry", () => {
  /** the chrome's controller over a real session whose host tells a crash as the extension's does, its card drawn */
  async function chrome(host: Host) {
    const { openSession } = await import('../src/chrome/open.ts')
    const { createController } = await import('../src/chrome/model.ts')
    const { FailureCard } = await import('../src/chrome/FailureCard.tsx')
    const controller = createController({
      paper: PAPER,
      defaults: DEFAULTS,
      open: openSession({
        paper: PAPER,
        visit: { display: 'bilingual', target: 'de' },
        engine: {},
        host,
        tell: (events, state, before) =>
          state.crashed && !before?.crashed ? [...events, { type: 'fail', event: 'crashed', text: '' }] : [...events],
        watch: (r) => {
          reader = r
        },
      }),
    })
    await controller.attach({ left: document.createElement('div'), right: document.createElement('div') })
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => root.render(withParts(createElement(FailureCard, { controller }))))
    const press = async () => {
      await act(async () => container.querySelector<HTMLElement>('.card button')?.click())
      await tick(50)
    }
    return {
      controller,
      press,
      button: () => container.querySelector('.card button'),
      unmount: () => act(async () => root.unmount()),
    }
  }
  const reloads = () => vi.spyOn(location, 'reload').mockImplementation(() => undefined)

  // (the original read; or lost before the kit, refused by the network or answered 503: the session had promised to ask it
  // again by itself, so the card had no button, and a reader that has ended asks nothing again)
  it.each([
    ['its original read', null],
    ['its original lost to the network before', () => Promise.reject(new TypeError('offline'))],
    ['its original answered 503 before', async () => new Response('', { status: 503 })],
  ])('a reader that could not start, %s: the card has its Retry, and the page is loaded again', async (_, lost) => {
    const reload = reloads()
    refused = modern[1]
    const s = server(true)
    const fetch: Host['fetch'] = (url, init) => (lost && url === ORIGINAL ? lost() : s.fetch(url, init))
    const c = await chrome({ ...hostOf(s), fetch })
    await act(async () => tick(lost ? 1300 : 10))
    expect([c.controller.getState().failures.pdf !== null, c.button() !== null]).toEqual([lost !== null, false])
    await act(async () => {
      release()
      await tick(125_000)
    })
    expect([c.controller.getState().phase, c.button() !== null, reload.mock.calls]).toEqual(['failed', true, []])
    await c.press()
    expect(reload).toHaveBeenCalledOnce()
    await c.unmount()
    dispatchEvent(Object.assign(new Event('pagehide'), { persisted: false }))
  })

  it("a crash of the session's own with no page read: the page is loaded again (its retry asked nothing again)", async () => {
    const reload = reloads()
    // (kept from its panes: a kit that never comes; the session's handler of the original throws at its start; our server
    // silent, so that nothing told since takes the card away)
    refused = modern[1]
    const s = server(false)
    const c = await chrome(
      hostOf(s, undefined, () => {
        throw new Error('no address')
      }),
    )
    await act(async () => tick(10))
    expect([c.controller.getState().phase, c.button() !== null, reader?.state().crashed]).toEqual([
      'failed',
      true,
      true,
    ])
    await c.press()
    expect(reload).toHaveBeenCalledOnce()
    await c.unmount()
    dispatchEvent(Object.assign(new Event('pagehide'), { persisted: false }))
  })
})
