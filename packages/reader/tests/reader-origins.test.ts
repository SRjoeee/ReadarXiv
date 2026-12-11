// A host that names origins for the original (reader.ts, the original's handler; Host.origins, Host.unproven): the original
// read through the proven source, every origin and no facts; its re-open after a mismatch on the origins after the first, with
// the head's facts; a chunk that proved on no origin told to the host once a visit, with the catalog it was read under, and the
// host's verdict on it; the probe's counts of each origin. A host that names none (the extension's) reads the original by
// ranges, as before. PDF.js never loads, and the two sources are stood in (each one's options recorded, its refusal told when
// the test says), over a stand-in of our server whose document names s1-columns' layer.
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

/** each source the reader made, by its factory, with the options it was given; each head the reader read of an object, by
 *  the catalog's digest */
const { made, heads } = vi.hoisted(() => ({
  made: [] as { kind: 'proven' | 'ranged'; options: Record<string, unknown>; reads?: [number, number][] }[],
  heads: [] as string[],
}))
vi.mock('@readarxiv/format', async (real) => {
  const format = await real<typeof import('@readarxiv/format')>()
  return {
    ...format,
    read: ((kind: string, bytes: Uint8Array, digest: string) => {
      if (kind === 'head') heads.push(digest)
      return format.read(kind as never, bytes, digest)
    }) as typeof format.read,
  }
})
vi.mock('../src/pdfjs/kit.ts', async (real) => ({
  ...(await real<object>()),
  loadKit: () => new Promise(() => {}),
}))
/** a source that answers no read (each one recorded in `reads`): its refusal the test's to tell; its length the facts it was
 *  given, as the proven source's is; its counts one ask of each origin it was given */
const standIn = (
  origins: readonly Origin[] = [],
  facts: { bytes: number } | null = null,
  reads: [number, number][] = [],
) => ({
  read: (begin: number, end: number) => {
    reads.push([begin, end])
    return new Promise<Uint8Array>(() => {})
  },
  bound: facts ? { total: facts.bytes, etag: null } : null,
  refusal: null,
  abort() {},
  prove: async () => true,
  digested: { chunks: 0, proven: 0 },
  counts: { asks: 0, bytes: 0, retries: 0 },
  proven: {
    origins: Object.fromEntries(
      origins.map((x) => [x.name, { asks: 1, bytes: 10, proven: 1, left: x.name === 'one' ? 'stall' : null }]),
    ),
  },
  whole: () => new Promise<Uint8Array>(() => {}),
})
vi.mock('../src/bytes/proven.ts', async (real) => ({
  ...(await real<object>()),
  provenSource: (options: { origins: readonly Origin[]; facts?: { bytes: number } | null }) => {
    const reads: [number, number][] = []
    made.push({ kind: 'proven', options, reads })
    return standIn(options.origins, options.facts ?? null, reads)
  },
}))
vi.mock('../src/bytes/source.ts', async (real) => ({
  ...(await real<object>()),
  rangeSource: (options: Record<string, unknown>) => {
    made.push({ kind: 'ranged', options })
    return standIn()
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
const ONE: Origin = { name: 'one', url: 'https://one.test/pdf/2600.00001v1' }
const TWO: Origin = { name: 'two', url: '/two/2600.00001v1.pdf' }
/** the same head under another catalog: its bytes and a newline (a layer made again) */
const TWIN = new Uint8Array([...HEAD, 10])
const TWIN_CATALOG = at(TWIN)
/** a head over another original (a layer made over a file since remade), under a catalog of its own */
const OTHER = write('head', {
  ...(read('head', HEAD, CATALOG.sha256) as Head),
  original: { ...(read('head', HEAD, CATALOG.sha256) as Head).original, bytes: 4321, sha256: 'f'.repeat(64) },
}).bytes
const OTHER_CATALOG = at(OTHER)
/** an object held to its digest that is no head (format's read refuses it) */
const NOT_HEAD = new TextEncoder().encode('{"format":1,"no":"head"}')
const NOT_HEAD_CATALOG = at(NOT_HEAD)
const docOf = (rev: number, catalog = CATALOG): Doc =>
  paperDoc({
    rev,
    prepare: prepareOf({ state: 'done', units: UNIT_REFS }),
    layer: layerOf({ catalog, units: UNIT_REFS, stale: false }),
    targets: { de: runOf({ state: 'done', units: UNIT_REFS }) },
  })

/** our server stood in for: the follow's streams (each document a frame the test writes), the layer's objects */
function server() {
  const objects = new Map<string, Uint8Array>([
    [CATALOG.path, HEAD],
    [TWIN_CATALOG.path, TWIN],
    [OTHER_CATALOG.path, OTHER],
    [NOT_HEAD_CATALOG.path, NOT_HEAD],
    [(UNIT_REFS[0] as { path: string }).path, UNITS],
  ])
  /** objects whose answer is held until `let` */
  const held = new Map<string, (() => void) | null>()
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const fetch = async (url: string): Promise<Response> => {
    const path = url.split('?')[0] as string
    if (path.startsWith('/api/v2/papers/'))
      return new Response(new ReadableStream<Uint8Array>({ start: (c) => void streams.push(c) }), {
        headers: { 'content-type': 'text/event-stream' },
      })
    const key = path.slice('/api/v2/o/'.length)
    const bytes = objects.get(key)
    if (bytes && held.has(key)) await new Promise<void>((go) => held.set(key, go))
    return bytes ? new Response(bytes.slice(), { status: 200 }) : new Response('', { status: 404 })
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
    get follows() {
      return streams.length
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
/** the digests under way: an object is held to its digest, crypto.subtle's, off the main thread */
let digesting = 0
let digest: { mockRestore(): void } | null = null
beforeEach(() => {
  // (a digest of a test before still under way, its teardown past its bound: its head would be read in this test, counted
  // first in its `heads`; this test refused instead, the cause named)
  if (digesting !== 0) throw new Error(`${digesting} digests of a test before still under way`)
  made.length = 0
  heads.length = 0
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  const real = crypto.subtle.digest.bind(crypto.subtle)
  digest = vi.spyOn(crypto.subtle, 'digest').mockImplementation(((a: AlgorithmIdentifier, d: BufferSource) => {
    digesting++
    return real(a, d).finally(() => digesting--)
  }) as typeof crypto.subtle.digest)
})
/** the reader closed, then every digest it started answered (turns until none is under way, ten in a row, bounded by real
 *  time): a head it was still reading is read in its own test, never in the next one, whose `heads` it would begin (on the
 *  line's CI, 2026-11-30, the test before's late head was the first of the two this file's retry test found) */
afterEach(async () => {
  reader?.close()
  reader = null
  try {
    const end = performance.now() + 3_000
    for (let quiet = 0; quiet < 10; ) {
      if (performance.now() > end) throw new Error(`${digesting} digests still under way 3 s after the test`)
      await new Promise<void>((r) => setImmediate(r))
      quiet = digesting === 0 ? quiet + 1 : 0
    }
  } finally {
    digest?.mockRestore()
    vi.useRealTimers()
  }
})
/** whether the reader has read its layer's head (the layer's pages known) */
const headRead = (r: Reader) => {
  const l = r.state().layer
  return l.s === 'ready' && l.total > 0
}
/** a reader over `host`'s origins (none: the extension's host), its layer's head read (the gate's 1.5 s past). Waited on, not
 *  counted in turns: the head's object is held to its digest, crypto.subtle's, whose answer no number of turns brings back (on a
 *  loaded runner a mismatch told before it found no head, and the re-open no facts) */
async function opened(s: ReturnType<typeof server>, more: Partial<Host> = {}, paper = '2600.00001v1') {
  const r = openReader(document.createElement('div'), {
    host: {
      fetch: s.fetch,
      original: (ref) => `https://arxiv.org/pdf/${ref}`,
      prefs: {
        read: async () => ({ ...DEFAULTS, display: 'bilingual', target: 'de' }),
        write: async () => {},
        watch: () => () => {},
      },
      ...more,
    },
    paper,
    visit: { display: 'bilingual', target: 'de' },
  })
  reader = r
  await pass()
  s.tell(docOf(1))
  await pass(2000)
  const until = performance.now() + 20_000
  while (!headRead(r)) {
    if (performance.now() > until) throw new Error(`the layer's head not read: ${JSON.stringify(r.state().layer)}`)
    await pass()
  }
  return r
}
/** turns passed until `ok`, bounded by 3 s of real time (an object is held to its digest off the main thread: no number of
 *  turns bounds it); `said` the state in the failure's message */
async function until(ok: () => boolean, said: () => string) {
  const end = performance.now() + 3_000
  while (!ok()) {
    if (performance.now() > end) throw new Error(`not so after 3 s: ${said()}`)
    await pass()
  }
}
/** the refusal of the n-th source made, its chunk `chunk` not the head's */
function refuse(n: number, chunk: number) {
  const told = made[n]?.options.refused as ((e: RangeRefusal) => void) | undefined
  if (!told) throw new Error(`no source ${n} made`)
  told(new RangeRefusal('digest', 'a chunk not the head names', chunk))
}

describe("the original from a host's origins: the proven source", () => {
  it("a host that names no origins (the extension's) reads the original by ranges, as before", async () => {
    await opened(server())
    expect(made.map((x) => [x.kind, x.options.url])).toEqual([['ranged', 'https://arxiv.org/pdf/2600.00001v1']])
  })

  it("the origins all and no facts; after a mismatch, the origins after the first and the head's facts; after theirs, the origins all again and no facts, the file as served", async () => {
    const unproven = vi.fn(async () => 'same' as const)
    const r = await opened(server(), { origins: () => [ONE, TWO], unproven })
    expect(made.map((x) => x.kind)).toEqual(['proven'])
    expect(made[0]?.options).toMatchObject({ origins: [ONE, TWO], facts: null })
    refuse(0, 2)
    await pass()
    expect(made.map((x) => x.kind)).toEqual(['proven', 'proven'])
    expect(made[1]?.options).toMatchObject({
      origins: [TWO],
      facts: { bytes: ORIGINAL.bytes, chunks: ORIGINAL.chunks },
    })
    // (the first mismatch is no origin's last word: nothing told to the host)
    expect(unproven).not.toHaveBeenCalled()
    refuse(1, 3)
    await pass()
    expect(r.state().layer).toMatchObject({ s: 'refused', why: 'mismatch' })
    expect(unproven.mock.calls).toEqual([[{ catalog: CATALOG, chunk: 3 }]])
    // no origin proves: the original read again from every origin with no facts (arXiv's file as served), never unavailable
    expect(made.map((x) => x.kind)).toEqual(['proven', 'proven', 'proven'])
    expect(made[2]?.options).toMatchObject({ origins: [ONE, TWO], facts: null })
    expect(r.state().original).toMatchObject({ s: 'opening' })
    // told once a visit
    refuse(1, 4)
    await pass()
    expect(unproven).toHaveBeenCalledTimes(1)
    // each origin's counts in the probe, summed over the visit's sources (each stand-in counts one ask of each origin it reads)
    expect(r.probe()).toMatchObject({
      'original.one.asks': 2,
      'original.one.left': 'stall',
      'original.two.asks': 3,
      'original.two.proven': 3,
      'original.two.left': null,
    })
  })

  it("the host's verdict 'changed': the layer let go, the original read again from every origin, the document followed again", async () => {
    const s = server()
    const unproven = vi.fn(async () => 'changed' as const)
    const r = await opened(s, { origins: () => [ONE, TWO], unproven })
    refuse(0, 2)
    await pass()
    const follows = s.follows
    refuse(1, 2)
    await pass()
    expect(unproven).toHaveBeenCalledTimes(1)
    expect(made).toHaveLength(3)
    expect(made[2]?.options).toMatchObject({ origins: [ONE, TWO], facts: null })
    expect(r.state().layer.s).not.toBe('refused')
    expect(s.follows).toBeGreaterThan(follows)
  })

  it("the first read asked at once ends at the file's last byte: the re-open after a mismatch knows the length of a file shorter than a chunk", async () => {
    await opened(server(), { origins: () => [ONE, TWO], unproven: async () => 'same' })
    refuse(0, 0)
    await pass()
    expect(ORIGINAL.bytes).toBeLessThan(65536)
    expect(made.map((x) => x.reads?.[0])).toEqual([
      [0, 65536],
      [0, ORIGINAL.bytes],
    ])
  })

  it("a verdict that comes after the layer was retried and another catalog read lets that catalog's head stay", async () => {
    const s = server()
    let verdict: (v: 'changed') => void = () => {}
    const unproven = vi.fn(() => new Promise<'changed'>((r) => (verdict = r)))
    const r = await opened(s, { origins: () => [ONE, TWO], unproven })
    refuse(0, 2)
    await pass()
    refuse(1, 2)
    await pass()
    expect(unproven).toHaveBeenCalledTimes(1)
    // (the reader's retry, and our server's document naming another catalog: its head read)
    r.do({ do: 'retry' })
    await pass()
    s.tell(docOf(2, TWIN_CATALOG))
    await pass(2000)
    // (waited on, not counted in turns: its object held to its digest; the head held before has the same pages, so the
    // layer's pages known tell nothing of it)
    await until(
      () => heads.includes(TWIN_CATALOG.sha256),
      () => JSON.stringify({ heads, layer: r.state().layer }),
    )
    expect(r.state().layer).toMatchObject({ s: 'ready', total: 2 })
    verdict('changed')
    await pass()
    expect(r.state().layer).toMatchObject({ s: 'ready', total: 2 })
  })

  it("a retry of a layer refused for a mismatch, our server's document naming the same catalog: its head read again, the layer's pages known", async () => {
    const s = server()
    const r = await opened(s, { origins: () => [ONE, TWO], unproven: async () => 'same' })
    refuse(0, 2)
    await pass()
    refuse(1, 2)
    await pass()
    expect(r.state().layer).toMatchObject({ s: 'refused', why: 'mismatch' })
    expect(heads).toEqual([CATALOG.sha256])
    r.do({ do: 'retry' })
    await pass()
    // (our server's record unchanged: the follow tells the document held again)
    s.tell(docOf(1))
    await pass(2000)
    await until(
      () => heads.length === 2,
      () => JSON.stringify({ heads, layer: r.state().layer }),
    )
    expect(heads).toEqual([CATALOG.sha256, CATALOG.sha256])
    expect(r.state().layer).toMatchObject({ s: 'ready', total: 2 })
  })

  it("the layer's pages are its own head's: after a retry, before that head is read again, none known (never the head read before)", async () => {
    const s = server()
    const r = await opened(s, { origins: () => [ONE, TWO], unproven: async () => 'same' })
    expect(r.state().layer).toMatchObject({ s: 'ready', total: 2 })
    refuse(0, 2)
    await pass()
    refuse(1, 2)
    await pass()
    expect(r.state().layer).toMatchObject({ s: 'refused', why: 'mismatch' })
    // (the retry: the layer the document held names read again from it, its head asked anew and not read yet)
    r.do({ do: 'retry' })
    expect(r.state().layer).toMatchObject({ s: 'ready', total: 0 })
    await until(
      () => heads.length === 2,
      () => JSON.stringify({ heads, layer: r.state().layer }),
    )
    await until(headRead.bind(null, r), () => JSON.stringify(r.state().layer))
    expect(r.state().layer).toMatchObject({ s: 'ready', total: 2 })
  })

  it("a head the network failed to bring, the layer refused, then the reader's retry with the same catalog: the head asked again and read", async () => {
    const s = server()
    let failing = 2
    // (the catalog's object: the network failing it twice, the ask and the one more of client.ts request: Refused 'network')
    const fetch = async (url: string) => {
      if (url.split('?')[0] === `/api/v2/o/${CATALOG.path}` && failing > 0) {
        failing--
        throw new TypeError('Failed to fetch')
      }
      return s.fetch(url)
    }
    const r = openReader(document.createElement('div'), {
      host: {
        fetch,
        original: (ref) => `https://arxiv.org/pdf/${ref}`,
        prefs: {
          read: async () => ({ ...DEFAULTS, display: 'bilingual', target: 'de' }),
          write: async () => {},
          watch: () => () => {},
        },
      },
      paper: '2600.00001v1',
      visit: { display: 'bilingual', target: 'de' },
    })
    reader = r
    await pass()
    s.tell(docOf(1))
    // (the gate's 1.5 s, then the one more ask's pause)
    await pass(2000)
    await pass(2000)
    await until(
      () => r.state().layer.s === 'refused',
      () => JSON.stringify(r.state().layer),
    )
    expect(r.state().layer).toMatchObject({ s: 'refused', why: 'unreachable' })
    expect([failing, heads]).toEqual([0, []])
    r.do({ do: 'retry' })
    await pass()
    s.tell(docOf(2))
    await pass(2000)
    await until(
      () => heads.length === 1,
      () => JSON.stringify({ heads, layer: r.state().layer }),
    )
    expect(heads).toEqual([CATALOG.sha256])
    expect(r.state().layer).toMatchObject({ s: 'ready', total: 2 })
  })

  it("a head read for a catalog the session has let go is let go too: never the reader's head, never the re-open's facts", async () => {
    const s = server()
    s.hold(OTHER_CATALOG.path)
    const r = openReader(document.createElement('div'), {
      host: {
        fetch: s.fetch,
        original: (ref) => `https://arxiv.org/pdf/${ref}`,
        origins: () => [ONE, TWO],
        unproven: async () => 'same' as const,
        prefs: {
          read: async () => ({ ...DEFAULTS, display: 'bilingual', target: 'de' }),
          write: async () => {},
          watch: () => () => {},
        },
      },
      paper: '2600.00001v1',
      visit: { display: 'bilingual', target: 'de' },
    })
    reader = r
    await pass()
    // (a layer whose head's answer is slow, then a newer document naming another catalog, whose head is read)
    s.tell(docOf(1, OTHER_CATALOG))
    await pass(2000)
    s.tell(docOf(2, CATALOG))
    await pass(2000)
    await until(
      () => headRead(r) && heads.includes(CATALOG.sha256),
      () => JSON.stringify({ heads, layer: r.state().layer }),
    )
    // the slow one answered now, and read: the catalog the session let go
    s.let(OTHER_CATALOG.path)
    await until(
      () => heads.includes(OTHER_CATALOG.sha256),
      () => JSON.stringify({ heads, layer: r.state().layer }),
    )
    refuse(0, 2)
    await pass()
    expect(made[1]?.options).toMatchObject({
      origins: [TWO],
      facts: { bytes: ORIGINAL.bytes, chunks: ORIGINAL.chunks },
    })
  })

  it("the re-open's facts are the head of the layer the session holds: a newer catalog's not read yet, none (never the reader's last head)", async () => {
    const s = server()
    const r = await opened(s, { origins: () => [ONE, TWO], unproven: async () => 'same' })
    refuse(0, 2)
    await pass()
    expect(made[1]?.options).toMatchObject({ origins: [TWO], facts: { bytes: ORIGINAL.bytes } })
    // (the re-open's source failed by the network; meanwhile a newer document names a layer made over another original, its
    // head's answer held)
    refuseAs(1, 'network')
    s.hold(OTHER_CATALOG.path)
    s.tell(docOf(2, OTHER_CATALOG))
    await pass()
    expect(r.state().layer).toMatchObject({ s: 'ready', total: 0 })
    // opened again by itself a second on: the origins after the first, and no facts (the old head's would refuse the file the
    // newer layer was made over)
    await pass(backoff(1) + 100)
    expect(made).toHaveLength(3)
    expect(made[2]?.options).toMatchObject({ origins: [TWO], facts: null })
  })

  it("a catalog whose object is no head (format's read refuses it): the layer refused as broken, which a retry asks again", async () => {
    const s = server()
    const r = openReader(document.createElement('div'), {
      host: {
        fetch: s.fetch,
        original: (ref) => `https://arxiv.org/pdf/${ref}`,
        prefs: {
          read: async () => ({ ...DEFAULTS, display: 'bilingual', target: 'de' }),
          write: async () => {},
          watch: () => () => {},
        },
      },
      paper: '2600.00001v1',
      visit: { display: 'bilingual', target: 'de' },
    })
    reader = r
    await pass()
    s.tell(docOf(1, NOT_HEAD_CATALOG))
    await pass(2000)
    await until(
      () => r.state().layer.s === 'refused',
      () => JSON.stringify(r.state().layer),
    )
    expect(r.state().layer).toMatchObject({ s: 'refused', why: 'broken' })
  })

  it('one origin: the re-open after a mismatch reads it again with the facts, and its mismatch refuses the layer, the origin read again as served', async () => {
    const unproven = vi.fn(async () => null)
    const r = await opened(server(), { origins: () => [ONE], unproven })
    refuse(0, 1)
    await pass()
    expect(made[1]?.options).toMatchObject({ origins: [ONE], facts: { bytes: ORIGINAL.bytes } })
    refuse(1, 1)
    await pass()
    expect(r.state().layer).toMatchObject({ s: 'refused', why: 'mismatch' })
    expect(unproven.mock.calls).toEqual([[{ catalog: CATALOG, chunk: 1 }]])
    expect(made[2]?.options).toMatchObject({ origins: [ONE], facts: null })
  })
})

/** our server's copy of the bytes whose SHA-256 is `d`, at the address that names them, as a host forms it (Host.copy) */
const copyOf = (ref: string, d: string) => `/api/v2/o/arxiv/${ref.replace(/[./]/g, '_')}/${d}.pdf`
/** our server's copy at the address that names the paper alone: the website's original, and the reader's own after a
 *  mismatch where the host names no copy */
const FIRST = `/api/v2/o/arxiv/${SEG}.pdf`
const ARXIV = 'https://arxiv.org/pdf/2600.00001v1'
/** the n-th source made told a refusal of `kind` */
function refuseAs(n: number, kind: 'missing' | 'network') {
  const told = made[n]?.options.refused as ((e: RangeRefusal) => void) | undefined
  if (!told) throw new Error(`no source ${n} made`)
  told(new RangeRefusal(kind, kind === 'missing' ? 'the server has no such object (404)' : 'the network failed'))
}

describe('our copy of the original once a head is read: asked by the digest the head states for the original', () => {
  it("the re-open after a mismatch asks our copy at the address the host names for the head's digest (Host.copy)", async () => {
    const copy = vi.fn(copyOf)
    await opened(server(), { copy })
    expect(made.map((x) => x.options.url)).toEqual([ARXIV])
    expect(copy).not.toHaveBeenCalled()
    refuse(0, 0)
    await pass()
    expect(copy.mock.calls).toEqual([['2600.00001v1', ORIGINAL.sha256]])
    expect(made.map((x) => x.options.url)).toEqual([ARXIV, copyOf('2600.00001v1', ORIGINAL.sha256)])
  })

  it('a host that names no copy (one written before it): the re-open asks our copy at the address that names the paper alone, as before', async () => {
    await opened(server())
    refuse(0, 0)
    await pass()
    expect(made.map((x) => x.options.url)).toEqual([ARXIV, FIRST])
  })

  it("the website's host (its original our copy): the open's first source as before, a re-open once a head is read by the digest", async () => {
    const copy = vi.fn(copyOf)
    await opened(server(), { original: () => FIRST, copy })
    expect(made.map((x) => x.options.url)).toEqual([FIRST])
    // (the original's first source failed by the network, the head held: the original opened again by itself)
    refuseAs(0, 'network')
    await pass(backoff(1) + 100)
    expect(made.map((x) => x.options.url)).toEqual([FIRST, copyOf('2600.00001v1', ORIGINAL.sha256)])
  })

  it("a re-open while a newer catalog's head is not read yet: our copy at the address that names the paper alone, never by the old head's digest", async () => {
    const s = server()
    const r = await opened(s, { copy: copyOf })
    refuse(0, 0)
    await pass()
    expect(made.map((x) => x.options.url)).toEqual([ARXIV, copyOf('2600.00001v1', ORIGINAL.sha256)])
    refuseAs(1, 'network')
    s.hold(OTHER_CATALOG.path)
    s.tell(docOf(2, OTHER_CATALOG))
    await pass()
    expect(r.state().layer).toMatchObject({ s: 'ready', total: 0 })
    await pass(backoff(1) + 100)
    expect(made.map((x) => x.options.url)).toEqual([ARXIV, copyOf('2600.00001v1', ORIGINAL.sha256), FIRST])
  })

  it("arXiv's address opened again once a head is read (the extension's): arXiv's, never our copy", async () => {
    const copy = vi.fn(copyOf)
    await opened(server(), { copy })
    refuseAs(0, 'network')
    await pass(backoff(1) + 100)
    expect(made.map((x) => x.options.url)).toEqual([ARXIV, ARXIV])
    expect(copy).not.toHaveBeenCalled()
  })

  it('a paper named with no version: the host is given the id with the version the head was made for', async () => {
    const copy = vi.fn(copyOf)
    await opened(server(), { copy }, '2600.00001')
    refuse(0, 0)
    await pass()
    expect(copy.mock.calls).toEqual([['2600.00001v1', ORIGINAL.sha256]])
  })

  it("a host's origins once a head is read are those it names for the head's digest: the re-open after a mismatch reads them", async () => {
    const byDigest: Origin = { name: 'two', url: `/two/${ORIGINAL.sha256}.pdf` }
    const origins = vi.fn((_ref: string, d?: string) => (d ? [ONE, byDigest] : [ONE, TWO]))
    await opened(server(), { origins, unproven: async () => 'same' })
    expect(origins.mock.calls).toEqual([['2600.00001v1']])
    refuse(0, 2)
    await pass()
    expect(origins.mock.calls.at(-1)).toEqual(['2600.00001v1', ORIGINAL.sha256])
    expect(made[1]?.options).toMatchObject({ origins: [byDigest], facts: { bytes: ORIGINAL.bytes } })
  })

  it("no copy of those bytes on our server (a 404 to the address that names them): the layer refused as a second mismatch, the original read again at arXiv's address as served, never the paper not found", async () => {
    const r = await opened(server(), { copy: copyOf })
    refuse(0, 0)
    await pass()
    refuseAs(1, 'missing')
    await pass()
    expect(r.state().layer).toMatchObject({ s: 'refused', why: 'mismatch' })
    expect(r.state().original).toMatchObject({ s: 'opening' })
    expect(made.map((x) => x.options.url)).toEqual([ARXIV, copyOf('2600.00001v1', ORIGINAL.sha256), ARXIV])
  })

  it('a host that names no copy: a 404 to the address that names the paper alone is what it was (the paper not found)', async () => {
    const r = await opened(server())
    refuse(0, 0)
    await pass()
    refuseAs(1, 'missing')
    await pass()
    expect(r.state().original).toMatchObject({ s: 'failed', why: 'not-found' })
  })
})
