// The proven source (bytes/proven.ts): an original read from origins that show a page's script no Content-Range and no ETag,
// by one streamed GET of the whole file and one range for its tail, every 64 KiB chunk proven against the head's facts
// before anything takes it, an origin that fails left for the next by one run of chunks. The origins are scripted: each
// answer's body a stream the test feeds piece by piece (or all of it at once), every ask recorded with its Range; the file is
// bytes of our own, six chunks and a short seventh, its digests made by the head's recipe (format's chunkDigests).
import { createHash } from 'node:crypto'
import { chunkDigests } from '@readarxiv/format'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { composedSource } from '../src/bytes/composed.ts'
import { type Origin, provenSource } from '../src/bytes/proven.ts'
import { type ByteSource, type Fetch, type RangeRefusal, STALL_MS } from '../src/bytes/source.ts'
import { CHUNK, chunkStore } from '../src/bytes/store.ts'
import { bytesOf, expectBytes, manualTimers } from './helpers/ranged-server.ts'

const FILE = bytesOf(6 * CHUNK + 1234, 11)
const FACTS = { bytes: FILE.length, chunks: chunkDigests(FILE) }
/** the tail's first byte: the last two chunks (chunk.ts TAIL_CHUNKS) */
const TAIL = 5 * CHUNK
const ONE: Origin = { name: 'one', url: 'https://one.test/pdf/x' }
const TWO: Origin = { name: 'two', url: '/two/x.pdf' }
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
/** the file with every byte of chunk `i` changed */
const altered = (i: number, file = FILE) => {
  const b = file.slice()
  for (let at = i * CHUNK; at < Math.min((i + 1) * CHUNK, b.length); at++) b[at] = (b[at] as number) ^ 0x5a
  return b
}

/** what an origin answers an ask: a network failure, a status (with a body: an HTML page), or the bytes of `file` (the whole
 *  file to a GET with no Range, 200; the range asked, 206), at once or fed by the test (`manual`), with its Content-Length
 *  (`length`; null: none sent) */
type Answer =
  | 'reject'
  | { status: number; body?: Uint8Array }
  /** `held`: the answer's head given only once it resolves */
  | { file: Uint8Array; manual?: boolean; length?: number | null; held?: Promise<void> }
interface Ask {
  url: string
  /** the Range header as sent, or null */
  range: string | null
  /** this origin's asks before this one */
  nth: number
  /** the body's bytes sent so far */
  sent: number
  aborted: boolean
  /** the body fed in pieces of `piece` bytes up to the body's offset `upTo` (a manual answer) */
  feed(upTo: number, piece?: number): void
}

/** a fetch over scripted origins: `plan(ask)` says what each ask is answered. Every answer carries a Content-Range and an
 *  ETag of another file: the source reads neither (a page's script is shown neither by arXiv) */
function scripted(plan: (a: Ask) => Answer) {
  const asks: Ask[] = []
  const fetch: Fetch = async (url, init) => {
    const range = new Headers(init?.headers).get('range')
    const a: Ask = {
      url,
      range,
      nth: asks.filter((x) => x.url === url).length,
      sent: 0,
      aborted: false,
      feed: () => {},
    }
    asks.push(a)
    const signal = init?.signal ?? undefined
    signal?.addEventListener('abort', () => (a.aborted = true), { once: true })
    if (signal?.aborted) throw signal.reason
    const answer = plan(a)
    if (answer === 'reject') throw new TypeError('network')
    const lie = { 'content-range': 'bytes 0-0/1', etag: '"sha256:0000"' }
    if ('status' in answer)
      return new Response((answer.body as Uint8Array<ArrayBuffer> | undefined) ?? '', {
        status: answer.status,
        headers: { ...lie, 'content-length': String(answer.body?.length ?? 0) },
      })
    if (answer.held) await answer.held
    if (signal?.aborted) throw signal.reason
    const m = range ? /^bytes=(\d+)-(\d+)$/.exec(range) : null
    if (range && !m) throw new Error(`not a range of bytes: ${range}`)
    const body = m ? answer.file.slice(Number(m[1]), Number(m[2]) + 1) : answer.file
    const headers = new Headers(lie)
    const length = answer.length === undefined ? body.length : answer.length
    if (length !== null) headers.set('content-length', String(length))
    let c: ReadableStreamDefaultController<Uint8Array> | null = null
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        c = controller
        signal?.addEventListener('abort', () => controller.error(signal.reason), { once: true })
      },
    })
    a.feed = (upTo, piece = 1000) => {
      while (!a.aborted && a.sent < Math.min(upTo, body.length)) {
        const next = Math.min(a.sent + piece, upTo, body.length)
        c?.enqueue(body.slice(a.sent, next))
        a.sent = next
      }
      if (!a.aborted && a.sent === body.length) c?.close()
    }
    if (!answer.manual) a.feed(body.length, 4096)
    return new Response(stream, { status: m ? 206 : 200, headers })
  }
  return { fetch, asks, of: (o: Origin) => asks.filter((a) => a.url === o.url) }
}

/** the digests under way (crypto.subtle's, off the main thread: no number of turns is known to bring one back) */
let digesting = 0
beforeEach(() => {
  const digest = crypto.subtle.digest.bind(crypto.subtle)
  vi.spyOn(crypto.subtle, 'digest').mockImplementation(((algorithm: AlgorithmIdentifier, data: BufferSource) => {
    digesting++
    return digest(algorithm, data).finally(() => digesting--)
  }) as typeof crypto.subtle.digest)
})
/** every digest the test started answered before the next test begins: one answered later was counted off the next test's
 *  digests, whose settle then ended with one of its own under way */
afterEach(async () => {
  try {
    await settle()
  } finally {
    vi.restoreAllMocks()
  }
})
/** every answer and digest given meanwhile settled: turns until no digest is under way, ten in a row. Bounded by real time,
 *  and a throw past it: a bound of turns let a late digest through unanswered, and the test then read the state before it */
async function settle() {
  const end = performance.now() + 3_000
  for (let quiet = 0; quiet < 10; ) {
    if (performance.now() > end) throw new Error(`${digesting} digests still under way after 3 s`)
    await new Promise<void>((r) => setImmediate(r))
    quiet = digesting === 0 ? quiet + 1 : 0
  }
}
/** turns until `ok`, bounded by real time, and a throw past it (`said` the state in its message) */
async function until(ok: () => boolean, said: () => string) {
  const end = performance.now() + 3_000
  while (!ok()) {
    if (performance.now() > end) throw new Error(`not so after 3 s: ${said()}`)
    await new Promise<void>((r) => setImmediate(r))
  }
}
/** a read watched: whether it is settled, and with what */
function watch(src: ByteSource, begin: number, end: number) {
  const w = { begin, end, done: false, bytes: null as Uint8Array | null, error: null as unknown }
  src.read(begin, end).then(
    (b) => {
      w.done = true
      w.bytes = b
    },
    (e) => {
      w.done = true
      w.error = e
    },
  )
  return w
}
/** each of the reads settled with the file's own bytes */
function allRight(ws: ReturnType<typeof watch>[], file = FILE) {
  for (const w of ws) {
    expect(w.error, `the read of ${w.begin} to ${w.end}`).toBeNull()
    expectBytes(w.bytes, file.slice(w.begin, w.end))
  }
}
const everyChunk = (src: ByteSource) =>
  Array.from({ length: Math.ceil(FILE.length / CHUNK) }, (_, i) =>
    watch(src, i * CHUNK, Math.min((i + 1) * CHUNK, FILE.length)),
  )
const tailRange = `bytes=${TAIL}-${FILE.length - 1}`

describe('the proven source: one stream and its tail, every chunk proven before it is handed on', () => {
  it('no byte of an unproven chunk is handed on: a streamed body', async () => {
    const BAD = altered(3)
    const net = scripted((a) =>
      a.url === ONE.url ? (a.range ? { file: BAD } : { file: BAD, manual: true }) : { file: FILE },
    )
    const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO], facts: FACTS, timers: manualTimers() })
    const reads = [0, 1, 3, 4, 6].map((i) => watch(src, i * CHUNK, Math.min((i + 1) * CHUNK, FILE.length)))
    const [c0, c1, c3] = reads as [ReturnType<typeof watch>, ReturnType<typeof watch>, ReturnType<typeof watch>]
    await settle()
    expect(net.asks.map((a) => [a.url, a.range])).toEqual([
      [ONE.url, null],
      [ONE.url, tailRange],
    ])
    const whole = net.asks[0] as Ask
    // (pieces of 1,000 bytes: chunk 0 completes in the piece [65000, 66000), and the piece [131000, 132000) straddles the
    // boundary of chunks 1 and 2)
    whole.feed(65_000)
    await settle()
    expect(c0.done).toBe(false)
    whole.feed(66_000)
    await settle()
    expect(c0.done).toBe(true)
    whole.feed(131_000)
    await settle()
    expect(c1.done).toBe(false)
    whole.feed(132_000)
    await settle()
    expect(c1.done).toBe(true)
    // chunk 3, altered, and chunk 4 after it: chunk 3 does not prove, origin one is left, chunk 4 is not taken from it
    whole.feed(TAIL)
    await settle()
    expect(whole.aborted).toBe(true)
    expect(net.of(TWO).map((a) => a.range)).toEqual([`bytes=${3 * CHUNK}-${TAIL - 1}`])
    await settle()
    expect(c3.done).toBe(true)
    allRight(reads)
    expect(src.refusal).toBeNull()
    expect(src.proven.origins).toMatchObject({
      one: { asks: 2, proven: 5, left: 'digest' },
      two: { asks: 1, proven: 2, left: null },
    })
  })

  it('two requests a paper: the whole GET and its tail, and a chunk ahead of the stream waits for it', async () => {
    const net = scripted((a) => (a.range ? { file: FILE } : { file: FILE, manual: true }))
    const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO], facts: FACTS })
    const c4 = watch(src, 4 * CHUNK, 5 * CHUNK)
    await settle()
    expect(net.asks.map((a) => [a.url, a.range])).toEqual([
      [ONE.url, null],
      [ONE.url, tailRange],
    ])
    expect(c4.done).toBe(false)
    ;(net.asks[0] as Ask).feed(FILE.length)
    await settle()
    const rest = everyChunk(src)
    await settle()
    allRight([c4, ...rest])
    expect(net.asks).toHaveLength(2)
    // (the stream let go at the tail's start, the tail being in: no byte of it twice)
    expect((net.asks[0] as Ask).aborted).toBe(true)
    expect(src.proven.origins).toMatchObject({
      one: { asks: 2, proven: 7, left: null },
      two: { asks: 0, bytes: 0, proven: 0, left: null },
    })
    expect(src.digested).toEqual({ chunks: 7, proven: 7 })
  })

  it('a seam read waits for the short last chunk to prove', async () => {
    const net = scripted(() => ({ file: FILE, manual: true }))
    const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO], facts: FACTS })
    const ADD = bytesOf(5000, 3)
    const addOn: ByteSource = {
      read: async (b, e) => ADD.slice(b, e),
      bound: { total: ADD.length, etag: null },
      refusal: null,
      abort() {},
    }
    const composed = composedSource(src, FACTS.bytes, addOn, ADD.length)
    const seam = watch(composed, 6 * CHUNK, FACTS.bytes + 10)
    await settle()
    const [whole, tail] = net.asks as [Ask, Ask]
    whole.feed(6 * CHUNK)
    tail.feed(FILE.length - TAIL - 1)
    await settle()
    expect(seam.done).toBe(false)
    tail.feed(FILE.length - TAIL)
    await settle()
    expect(seam.error).toBeNull()
    expectBytes(seam.bytes?.subarray(0, FILE.length - 6 * CHUNK), FILE.slice(6 * CHUNK))
    expectBytes(seam.bytes?.subarray(FILE.length - 6 * CHUNK), ADD.slice(0, 10))
  })

  it('a body of another length leaves its origin', async () => {
    const SHORT = FILE.slice(0, -1)
    const net = scripted((a) =>
      a.url === ONE.url ? (a.range ? { file: SHORT, manual: true } : { file: SHORT }) : { file: FILE },
    )
    const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO], facts: FACTS })
    const reads = everyChunk(src)
    await settle()
    allRight(reads)
    expect(net.of(TWO).map((a) => a.range)).toEqual([`bytes=0-${FILE.length - 1}`])
    expect(src.proven.origins.one?.left).toBe('length')
  })

  it('each fault leaves origin one for origin two, no unproven byte handed on, the counts naming it', async () => {
    const HTML = new TextEncoder().encode('<!doctype html><title>Not here</title><p>No such file.</p>')
    const cases: [string, Answer, string][] = [
      ['a rejected fetch', 'reject', 'network'],
      ['403', { status: 403 }, 'status'],
      ['429', { status: 429 }, 'status'],
      ['503', { status: 503 }, 'status'],
      ['a 200 whose body is an HTML page', { status: 200, body: HTML }, 'length'],
      ['a stall', { file: FILE, manual: true }, 'stall'],
      ['a chunk that does not prove', { file: altered(2) }, 'digest'],
    ]
    for (const [what, answer, fault] of cases) {
      const timers = manualTimers()
      const net = scripted((a) => (a.url === ONE.url && !a.range ? answer : { file: FILE }))
      const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO], facts: FACTS, timers })
      const reads = everyChunk(src)
      await settle()
      if (fault === 'stall') {
        timers.advance(STALL_MS)
        await settle()
      }
      expect([what, src.proven.origins.one?.left]).toEqual([what, fault])
      expect([what, net.of(TWO).length]).toEqual([what, 1])
      allRight(reads)
      expect(src.refusal).toBeNull()
    }
  })

  it('the failover asks one run of chunks: chunk 2 fails, chunks 2 to 4 of origin two in one request (the tail proved)', async () => {
    const net = scripted((a) => (a.url === ONE.url && !a.range ? { file: altered(2), manual: true } : { file: FILE }))
    const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO], facts: FACTS })
    const reads = everyChunk(src)
    await settle()
    ;(net.asks[0] as Ask).feed(FILE.length)
    await settle()
    expect(net.of(TWO).map((a) => a.range)).toEqual([`bytes=${2 * CHUNK}-${TAIL - 1}`])
    allRight(reads)
  })

  it('a chunk the store let go is proven again: one range of the origin read now, its digest compared', async () => {
    for (const changed of [false, true]) {
      // (a store of three chunks: the tail in first, then the stream, which lets chunk 0 go)
      const net = scripted((a) =>
        a.url === ONE.url && !a.range
          ? { file: FILE, manual: true }
          : a.url === ONE.url && a.nth === 2 && changed
            ? { file: altered(0) }
            : { file: FILE },
      )
      const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO], facts: FACTS, store: chunkStore(3 * CHUNK) })
      const reads = everyChunk(src)
      await settle()
      ;(net.asks[0] as Ask).feed(FILE.length)
      await settle()
      allRight(reads)
      expect(net.asks).toHaveLength(2)
      const c0 = watch(src, 0, CHUNK)
      await settle()
      allRight([c0])
      expect(net.of(ONE).map((a) => a.range)).toEqual([null, tailRange, `bytes=0-${CHUNK - 1}`])
      expect(net.of(TWO).map((a) => a.range)).toEqual(changed ? [`bytes=0-${CHUNK - 1}`] : [])
      expect(src.proven.origins.one?.left).toBe(changed ? 'digest' : null)
    }
  })

  it("another source over the same store takes none of its chunks: each reads its own origins' bytes", async () => {
    const store = chunkStore()
    const one = scripted(() => ({ file: FILE }))
    const first = everyChunk(provenSource({ fetch: one.fetch, origins: [ONE], facts: FACTS, store }))
    await settle()
    allRight(first)
    const two = scripted(() => ({ file: FILE }))
    const src = provenSource({ fetch: two.fetch, origins: [TWO], facts: FACTS, store })
    const c0 = watch(src, 0, CHUNK)
    await settle()
    allRight([c0])
    expect(two.asks.length).toBeGreaterThan(0)
  })
})

describe("the proven source before any head (the lead's ruling 1: the left alone draws them)", () => {
  it("the left reads the whole GET's chunks; at the head every chunk held is compared, one that disagrees refuses the source", async () => {
    const BAD = altered(2)
    const net = scripted((a) => (a.range ? { file: BAD } : { file: BAD, manual: true }))
    const refused: RangeRefusal[] = []
    const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO], refused: (e) => refused.push(e) })
    const c0 = watch(src, 0, CHUNK)
    await settle()
    // (the length the 200's Content-Length told: the tail asked beside the stream)
    expect(net.asks.map((a) => a.range)).toEqual([null, tailRange])
    expect(src.bound).toEqual({ total: FILE.length, etag: null })
    ;(net.asks[0] as Ask).feed(3 * CHUNK)
    await settle()
    allRight([c0])
    // (arXiv's own bytes as it serves them, on the left alone: nothing of ours lies over them before the head)
    const c2 = watch(src, 2 * CHUNK, 3 * CHUNK)
    await settle()
    expectBytes(c2.bytes, BAD.slice(2 * CHUNK, 3 * CHUNK))
    expect(await src.prove(FACTS)).toBe(false)
    expect(src.refusal).toMatchObject({ kind: 'digest', chunk: 2 })
    expect(refused.map((e) => e.kind)).toEqual(['digest'])
    await expect(src.read(0, CHUNK)).rejects.toMatchObject({ kind: 'digest' })
    expect(net.of(TWO)).toHaveLength(0)
  })

  it('every chunk held right: proven at the head, and every chunk after compared before it is given', async () => {
    const net = scripted((a) =>
      a.url === ONE.url ? (a.range ? { file: FILE } : { file: altered(3), manual: true }) : { file: FILE },
    )
    const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO] })
    await settle()
    ;(net.asks[0] as Ask).feed(2 * CHUNK)
    await settle()
    expect(src.digested).toEqual({ chunks: 4, proven: 0 })
    expect(await src.prove(FACTS)).toBe(true)
    expect(src.digested).toEqual({ chunks: 4, proven: 4 })
    const c3 = watch(src, 3 * CHUNK, 4 * CHUNK)
    ;(net.asks[0] as Ask).feed(FILE.length)
    await settle()
    allRight([c3])
    expect(net.of(TWO).map((a) => a.range)).toEqual([`bytes=${3 * CHUNK}-${TAIL - 1}`])
    expect(src.proven.origins.one?.left).toBe('digest')
  })

  it('another length than the head names refuses the source', async () => {
    const LONG = bytesOf(FILE.length + CHUNK, 11)
    const net = scripted(() => ({ file: LONG }))
    const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO] })
    await settle()
    expect(src.bound?.total).toBe(LONG.length)
    expect(await src.prove(FACTS)).toBe(false)
    expect(src.refusal?.kind).toBe('digest')
  })

  it("the second origin's 404 before any head is not yet: asked again after the pause; after a head, the head's bytes not there: refused for its digest, once", async () => {
    const timers = manualTimers()
    const net = scripted((a) => (a.url === ONE.url ? 'reject' : a.nth < 2 ? { status: 404 } : { file: FILE }))
    const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO], timers })
    const c0 = watch(src, 0, CHUNK)
    await settle()
    expect(net.of(TWO)).toHaveLength(1)
    timers.advance(1000)
    await settle()
    expect(net.of(TWO)).toHaveLength(2)
    timers.advance(2000)
    await settle()
    allRight([c0])
    expect(net.of(TWO).map((a) => a.range)).toEqual([null, null, null])
    expect(src.refusal).toBeNull()
    // after a head (the facts given), the last origin's 404 before any byte of it: no copy of the head's bytes there (our server
    // asked at the address of the head's digest): refused for its digest as a chunk that disagrees, the first chunk not proven
    // named (the host's report), never asked again as the network's
    for (const status of [404, 410]) {
      const after = scripted((a) => (a.url === ONE.url ? 'reject' : { status }))
      const refused: RangeRefusal[] = []
      const late = provenSource({
        fetch: after.fetch,
        origins: [ONE, TWO],
        facts: FACTS,
        timers: manualTimers(),
        refused: (e) => refused.push(e),
      })
      await expect(late.read(0, CHUNK)).rejects.toMatchObject({ kind: 'digest', chunk: 0 })
      expect(after.of(TWO)).toHaveLength(1)
      expect(refused.map((e) => [e.kind, e.chunk])).toEqual([['digest', 0]])
    }
  })

  it("the first origin's 404 before any byte: the paper is not there (missing), nothing asked of the next", async () => {
    const net = scripted((a) => (a.url === ONE.url ? { status: 404 } : { file: FILE }))
    const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO] })
    await expect(src.read(0, CHUNK)).rejects.toMatchObject({ kind: 'missing' })
    expect(net.of(TWO)).toHaveLength(0)
  })
})

describe('the proven source: the network, the download, the edges', () => {
  it('offline: a network failure leaves no origin; the same origin asked again once the browser is online', async () => {
    let on = false
    const backOnline: (() => void)[] = []
    const online = { now: () => on, wait: () => new Promise<void>((r) => backOnline.push(r)) }
    const net = scripted((a) => (a.url === ONE.url && a.nth < 2 ? 'reject' : { file: FILE }))
    const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO], facts: FACTS, online })
    const reads = everyChunk(src)
    await settle()
    expect(net.of(ONE)).toHaveLength(2)
    expect(net.of(TWO)).toHaveLength(0)
    on = true
    for (const go of backOnline.splice(0)) go()
    await settle()
    allRight(reads)
    expect(net.of(ONE).map((a) => a.range)).toEqual([null, tailRange, `bytes=0-${FILE.length - 1}`])
    expect(net.of(TWO)).toHaveLength(0)
    expect(src.proven.origins.one?.left).toBeNull()
  })

  it('the last origin asked again as a ranged source asks: a stall at once, then the network refused', async () => {
    const timers = manualTimers()
    const net = scripted(() => ({ file: FILE, manual: true }))
    const refused: RangeRefusal[] = []
    const src = provenSource({
      fetch: net.fetch,
      origins: [ONE],
      facts: FACTS,
      timers,
      refused: (e) => refused.push(e),
    })
    const c0 = watch(src, 0, CHUNK)
    await settle()
    timers.advance(STALL_MS)
    await settle()
    // (both asks let go; one run of the whole file asked again at once)
    expect(net.asks.map((a) => a.range)).toEqual([null, tailRange, `bytes=0-${FILE.length - 1}`])
    timers.advance(STALL_MS)
    await settle()
    expect(c0.error).toMatchObject({ kind: 'network' })
    expect(refused.map((e) => e.kind)).toEqual(['network'])
  })

  it('no origin left after a chunk disagreed on the last: refused digest, its chunk named', async () => {
    const net = scripted(() => ({ file: altered(4) }))
    const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO], facts: FACTS })
    await expect(src.read(4 * CHUNK, 5 * CHUNK)).rejects.toMatchObject({ kind: 'digest', chunk: 4 })
    expect(src.proven.origins.one?.left).toBe('digest')
  })

  it('whole() is the file and its SHA-256, after the head alone; a read after abort() is gone; a range past the length refused', async () => {
    const net = scripted(() => ({ file: FILE }))
    const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO] })
    const w = src.whole(new AbortController().signal)
    let got: Uint8Array | null = null
    void w.then((b) => (got = b))
    await settle()
    expect(got).toBeNull()
    expect(await src.prove(FACTS)).toBe(true)
    const bytes = await w
    expectBytes(bytes, FILE)
    expect(sha(bytes)).toBe(sha(FILE))
    expect(net.asks).toHaveLength(2)
    const cancel = new AbortController()
    const later = src.whole(cancel.signal)
    cancel.abort()
    await expect(later).rejects.toBeDefined()
    src.abort()
    await expect(src.read(0, CHUNK)).rejects.toMatchObject({ kind: 'gone' })
    const other = provenSource({ fetch: scripted(() => ({ file: FILE })).fetch, origins: [ONE], facts: FACTS })
    await expect(other.read(0, FILE.length + 1)).rejects.toMatchObject({ kind: 'bytes' })
  })

  it("the progress told is the file's bytes held: a failover's bytes and the tail's overlap never count past the file's length", async () => {
    const net = scripted((a) => (a.url === ONE.url && !a.range ? { file: altered(2) } : { file: FILE }))
    const told: number[] = []
    const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO], facts: FACTS, onProgress: (n) => told.push(n) })
    const reads = everyChunk(src)
    await settle()
    allRight(reads)
    expect(net.of(TWO)).toHaveLength(1)
    expect(Math.max(...told)).toBe(FILE.length)
    expect(told.at(-1)).toBe(FILE.length)
    expect(src.counts.bytes).toBeGreaterThan(FILE.length)
  })

  it("a 404 to the tail's range is a fault of its origin, never the paper not there", async () => {
    const net = scripted((a) =>
      a.url === ONE.url ? (a.range ? { status: 404 } : { file: FILE, manual: true }) : { file: FILE },
    )
    const src = provenSource({ fetch: net.fetch, origins: [ONE, TWO] })
    const c0 = watch(src, 0, CHUNK)
    await settle()
    expect(src.refusal).toBeNull()
    expect(src.proven.origins.one?.left).toBe('status')
    allRight([c0])
    expect(net.of(TWO)).toHaveLength(1)
  })

  it('a 416 to a range is a file shorter than the head names, whichever answer comes first: on the last origin the digest, its chunk named', async () => {
    // (the file remade four chunks long, the head's seven: its tail's range out of it, answered before the whole GET's head)
    const SHORT = bytesOf(3 * CHUNK + 500, 4)
    let go: () => void = () => {}
    const held = new Promise<void>((r) => (go = r))
    const net = scripted((a) => (a.range ? { status: 416 } : { file: SHORT, held }))
    const src = provenSource({ fetch: net.fetch, origins: [ONE], facts: FACTS })
    const c0 = watch(src, 0, CHUNK)
    await settle()
    go()
    await settle()
    expect(c0.error).toMatchObject({ kind: 'digest', chunk: 0 })
    expect(src.proven.origins.one?.left).toBe('length')
    // (and on an origin before the last: that origin left for its length)
    const two = scripted((a) =>
      a.url === ONE.url ? (a.range ? { status: 416 } : { file: SHORT, held }) : { file: FILE },
    )
    const next = provenSource({ fetch: two.fetch, origins: [ONE, TWO], facts: FACTS })
    const reads = everyChunk(next)
    await settle()
    allRight(reads)
    expect(next.proven.origins.one?.left).toBe('length')
  })

  it('a 206 to the tail shorter than asked (the file remade shorter, its end inside the tail): the whole read decides, the digest on the last origin, whichever answer comes first', async () => {
    // (the head's seven chunks; the file remade six whole chunks long, the head's own bytes up to there: its tail's range
    // answered with one chunk of the two, its whole read's Content-Length not the head's)
    const SHORT = FILE.slice(0, 6 * CHUNK)
    for (const first of ['tail', 'whole'] as const) {
      let go: () => void = () => {}
      const held = new Promise<void>((r) => (go = r))
      // (the answer that comes second held until the first is in)
      const second = first === 'tail' ? null : 'range'
      const net = scripted((a) =>
        (a.range === null ? null : 'range') === second ? { file: SHORT, held } : { file: SHORT },
      )
      const refused: RangeRefusal[] = []
      const src = provenSource({ fetch: net.fetch, origins: [ONE], facts: FACTS, refused: (e) => refused.push(e) })
      const c6 = watch(src, 6 * CHUNK, FILE.length)
      await settle()
      go()
      await settle()
      expect([first, c6.error]).toMatchObject([first, { kind: 'digest', chunk: 0 }])
      expect([first, refused.map((e) => e.kind)]).toEqual([first, ['digest']])
      expect([first, src.proven.origins.one?.left]).toEqual([first, 'length'])
    }
  })

  it('a range of the first origin answered with another length while its whole read is under way is let go: the whole read decides', async () => {
    // (the file served whole is the head's: the tail's answer, of a file remade between the two asks or of a range the origin
    // does not keep, is no fault of its origin's and no proof of another file while the whole read can say the length)
    const SHORT = FILE.slice(0, 6 * CHUNK)
    const cases: [string, Answer][] = [
      ['a 206 shorter than asked', { file: SHORT }],
      ['a 206 whose body ends short of its range, no length told', { file: SHORT, length: null }],
      ['a 416', { status: 416 }],
      ['a 200 (the range not kept)', { status: 200, body: FILE }],
    ]
    for (const [what, answer] of cases)
      for (const facts of [FACTS, null]) {
        const net = scripted((a) => (a.range ? answer : { file: FILE, manual: true }))
        const src = provenSource({ fetch: net.fetch, origins: [ONE], facts, timers: manualTimers() })
        const reads = everyChunk(src)
        await settle()
        ;(net.asks[0] as Ask).feed(FILE.length)
        await settle()
        if (!facts) expect([what, await src.prove(FACTS)]).toEqual([what, true])
        expect([what, !!facts, src.refusal]).toEqual([what, !!facts, null])
        allRight(reads)
        expect([what, !!facts, net.asks.length]).toEqual([what, !!facts, 2])
        expect([what, !!facts, src.proven.origins.one?.left]).toEqual([what, !!facts, null])
      }
  })

  it('a failover run answered as another file (shorter, out of it, a 200 of another length): on the last origin the digest, never the network', async () => {
    // (origin two's file the head's bytes up to ten bytes into chunk 2, or longer than the head's)
    const SHORT = FILE.slice(0, 2 * CHUNK + 10)
    const LONG = new Uint8Array([...FILE, ...bytesOf(CHUNK, 4)])
    const cases: [string, Answer][] = [
      ['a 206 shorter than asked', { file: SHORT }],
      ['a 206 whose body ends short of its range, no length told', { file: SHORT, length: null }],
      ['a 416', { status: 416 }],
      ['a 200 of a longer file', { status: 200, body: LONG }],
      ['a 200 of a shorter file', { status: 200, body: SHORT }],
    ]
    const twoAnswers = (answer: Answer) => {
      // (origin one's chunk 2 does not prove: chunks 2 to 4 asked of origin two in one run, the tail being in)
      const net = scripted((a) =>
        a.url === ONE.url ? (a.range ? { file: FILE } : { file: altered(2), manual: true }) : answer,
      )
      const refused: RangeRefusal[] = []
      const src = provenSource({
        fetch: net.fetch,
        origins: [ONE, TWO],
        facts: FACTS,
        timers: manualTimers(),
        refused: (e) => refused.push(e),
      })
      return { net, src, refused }
    }
    for (const [what, answer] of cases) {
      const { net, src, refused } = twoAnswers(answer)
      const c2 = watch(src, 2 * CHUNK, 3 * CHUNK)
      await settle()
      ;(net.asks[0] as Ask).feed(FILE.length)
      await settle()
      expect([what, net.of(TWO).map((a) => a.range)]).toEqual([what, [`bytes=${2 * CHUNK}-${TAIL - 1}`]])
      expect([what, c2.error]).toMatchObject([what, { kind: 'digest', chunk: 2 }])
      expect([what, refused.map((e) => e.kind)]).toEqual([what, ['digest']])
      expect([what, src.proven.origins.two?.left]).toEqual([what, 'length'])
    }
    // (a 200 of the head's length is the whole file again, no proof of another: its origin's status, as before)
    const { net, src, refused } = twoAnswers({ status: 200, body: FILE })
    const c2 = watch(src, 2 * CHUNK, 3 * CHUNK)
    await settle()
    ;(net.asks[0] as Ask).feed(FILE.length)
    await settle()
    expect(c2.error).toMatchObject({ kind: 'network' })
    expect(refused.map((e) => e.kind)).toEqual(['network'])
    expect(src.proven.origins.two?.left).toBe('status')
  })

  it("the whole read whose body ends short of the head's length, no length told: another file, the digest on the last origin", async () => {
    // (a body with no Content-Length ends where the file does: the head's bytes, six whole chunks of its seven; the tail's range
    // answered so too)
    const SHORT = FILE.slice(0, 6 * CHUNK)
    const net = scripted(() => ({ file: SHORT, length: null }))
    const refused: RangeRefusal[] = []
    const src = provenSource({
      fetch: net.fetch,
      origins: [ONE],
      facts: FACTS,
      timers: manualTimers(),
      refused: (e) => refused.push(e),
    })
    const c6 = watch(src, 6 * CHUNK, FILE.length)
    await settle()
    // (the chunk named the first not proven as the body ended: the host's server reads it and sees the file's length itself)
    expect(c6.error).toMatchObject({ kind: 'digest' })
    expect(refused.map((e) => e.kind)).toEqual(['digest'])
    expect(src.proven.origins.one?.left).toBe('length')
  })

  it('a download cancelled reads no more of the file: the chunks the store let go asked a window at a time, none after the cancel', async () => {
    const BIG = bytesOf(40 * CHUNK, 8)
    const facts = { bytes: BIG.length, chunks: chunkDigests(BIG) }
    // (the whole GET fed by the test, the tail answered at once, the download's first window held until the test feeds it:
    // the cancel comes while that window is under way, waited on as asked, never on a turn its digests may beat)
    const net = scripted((a) =>
      !a.range || a.range.startsWith('bytes=0-') ? { file: BIG, manual: true } : { file: BIG },
    )
    const src = provenSource({ fetch: net.fetch, origins: [ONE], facts, store: chunkStore(3 * CHUNK) })
    await settle()
    ;(net.asks[0] as Ask).feed(BIG.length, 16_384)
    await settle()
    expect(net.asks).toHaveLength(2)
    const cancel = new AbortController()
    const w = src.whole(cancel.signal)
    w.catch(() => {})
    await until(
      () => net.asks.length === 3,
      () => JSON.stringify(net.asks.map((a) => a.range)),
    )
    cancel.abort()
    // (the window's answer given after the cancel: the download ended all the same, nothing more asked of the file)
    ;(net.asks[2] as Ask).feed(16 * CHUNK, 16_384)
    await expect(w).rejects.toBeDefined()
    await settle()
    const asked = net.asks.slice(2).map((a) => a.range)
    expect(asked).toEqual([`bytes=0-${16 * CHUNK - 1}`])
  })

  it("a read made before the length is known ends at the file's last byte (a file shorter than a chunk)", async () => {
    const SMALL = bytesOf(1800, 5)
    const net = scripted(() => ({ file: SMALL }))
    const src = provenSource({ fetch: net.fetch, origins: [ONE] })
    expectBytes(await src.read(0, CHUNK), SMALL)
    expect(net.asks.map((a) => a.range)).toEqual([null])
    expect(await src.prove({ bytes: SMALL.length, chunks: chunkDigests(SMALL) })).toBe(true)
  })
})
