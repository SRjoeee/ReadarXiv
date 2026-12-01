// The original read from origins whose answers show a page's script neither Content-Range nor ETag (arXiv's PDF read from a
// page across origins, then a second origin the host names), every chunk proven against the layer's head before it is handed
// on (docs/PDF-READER.md §11.5, "The original's bytes from origins").
//
// - **One stream and its tail.** At creation one GET of the first origin with no Range, its body read as a stream; and, once the
//   file's length is known (the head's, where given; before it, the answer's Content-Length, which a page reads across origins),
//   one Range of the same origin for the file's last TAIL_CHUNKS chunks (PDF.js reads a file's trailer right after its first
//   chunk): two requests a paper. Measured from a page in three browsers (2026-11-29): a range costs 0.34 to 0.56 s whatever its
//   size, and one whole GET is faster than the same bytes by ranges. A read waits for the chunks it covers; a chunk the stream
//   will reach is never asked by range (a page whose objects lie late in a large file waits for the stream to reach them: the
//   cost said, the counters' to weigh).
// - **Every chunk proven.** Every 64 KiB of a body (the file's last chunk short) is a chunk, digested as it completes, one after
//   the other in the body's order. With the head's facts a chunk is compared before anything takes it. Before them (a first
//   open: the paper is being prepared, no head yet) a chunk is held, and a read takes it: the left pane alone, arXiv's file as
//   arXiv serves it, nothing of ours over it; `prove(facts)` then compares every chunk held, and another length or one
//   chunk that disagrees refuses the source (`digest`). No Content-Range and no ETag is read: the length is the head's, or the
//   answer's Content-Length before it, or where its body ends.
// - **Origins in order.** An origin is left at its first fault (`OriginFault`): the fetch rejected, nothing for STALL_MS, a
//   status other than 200 to the whole and 206 to a range, a body of another length than the file's or the range's, a chunk
//   that does not prove. Its requests are let go, and what is not yet held is asked of the next origin as ONE Range, from the
//   first chunk not held to the last (the tail's start where the tail is in), each chunk proven as it comes; an origin left is
//   never asked again by this source. While the browser says it is offline a network failure leaves no origin: the same one is
//   asked again once it is online. Before any head, a 404 of an origin after the first is "not yet" (the host's own server,
//   whose copy is not stored yet), asked again after the pause; the first origin's 404 to the whole file before any byte is the
//   paper not there (`missing`). With the head's facts, the last origin's 404 or 410 before any byte of it is no copy of the
//   head's bytes there (the host's own server, asked at the address of the head's digest): the source refused for its digest,
//   as a chunk that disagrees is, so that the host is told; never asked again as the network's.
// - **Another file.** An answer that shows its origin's file of another length than the one known (the head's, or the first
//   told) is no passing fault: the file's end inside a range (a 416, RFC 9110 §15.5.17; a 206 shorter than its range, §14.1.2;
//   a body with no Content-Length that ends short), a 200 to a range whose Content-Length is another (§14.2), the whole read's
//   own length. The tail's is let go while the whole read of its origin has not failed: that read says the length (two answers
//   of one origin, whichever comes first), and brings the tail's chunks itself. Any other leaves its origin for its length, and
//   on the last refuses the source for its digest, as a chunk that disagrees does: the mismatch the host is told of. A 206
//   longer than its range answers no file (the origin's fault, as a 200 of the file's own length to a range is).
//   The last origin is asked again as the ranged source asks (RANGE_TRIES, the pause; for as long as an owner that keeps
//   reading reads), then the source is refused: `digest` where a chunk disagreed there or its file is of another length (the
//   chunk named: the first not proven; the host's report reads it), else the network's.
// - **The store.** A chunk held is kept in the reader's store under a name of this source's own: no other source's chunk is ever
//   taken, so that every chunk handed on was proven by the source that read it. One the store let go is asked again of the
//   origin read now, by one Range for each run of them a read waits on, and compared again (with the head's digest, or with
//   its first reading).
// - `whole()` is the file, [0, its length) through the same chunks, once the head's facts are given: the PDF download, read the
//   store's chunks in flight at a time, so that a cancel asks nothing after the window under way.
// - The progress told is the file's bytes held, each chunk once, never past its length.
import { CHUNK, rangeOf, TAIL_CHUNKS } from './chunk.ts'
import {
  browserOnline,
  chunkDigest,
  type Fetch,
  type Online,
  type OriginalFacts,
  type OriginalSource,
  RANGE_TRIES,
  RangeRefusal,
  RETRY_MAX_MS,
  RETRY_MS,
  realTimers,
  STALL_MS,
  type Bound,
  type Timers,
} from './source.ts'
import { CHUNKS_IN_FLIGHT, type ChunkStore, chunkStore } from './store.ts'

/** an origin of the original: the counters' name for it, and its address (absolute, or a path of the host's own server) */
export interface Origin {
  name: string
  url: string
}
/** why an origin was left for the next (or, the last, why the source was refused) */
export type OriginFault = 'network' | 'stall' | 'status' | 'length' | 'digest'
/** each origin's asks, the bytes it sent, the chunks of it proven, and the fault it was left for (null: none) */
export interface ProvenCounts {
  origins: Record<string, { asks: number; bytes: number; proven: number; left: OriginFault | null }>
}
export interface ProvenSource extends OriginalSource {
  readonly proven: ProvenCounts
  /** the file, every chunk proven, once the head's facts are given; rejected where `signal` aborts or the source is refused */
  whole(signal: AbortSignal): Promise<Uint8Array>
}
interface ProvenOptions {
  /** the host's fetch: the reader's only network */
  fetch: Fetch
  /** one at least, in order */
  origins: readonly Origin[]
  /** the head's `original`, where known at creation (a re-open after a head): every chunk compared before it is given */
  facts?: OriginalFacts | null
  /** the reader's store of chunks (a store of the source's own where none is given) */
  store?: ChunkStore | null
  signal?: AbortSignal
  /** told once, where the source is refused */
  refused?: (e: RangeRefusal) => void
  /** whether the last origin's network failures are asked again for as long as the source lives (read at each failure) */
  keepReading?: () => boolean
  /** told once, as the file's length is first learnt (before the head: its answer's Content-Length, or its body's end) */
  onBound?: (b: Bound) => void
  /** told the bytes of the file held so far, as its chunks come (each chunk once: what a failover or the tail asked again of
   *  it is no progress), never past its length */
  onProgress?: (loaded: number) => void
  timers?: Timers
  online?: Online
}

/** one request and its body read chunk by chunk: of origin `k`, bytes [begin, end) asked by Range, or (`whole`) the file by a
 *  GET with no Range, its end the file's length (read as it is known) */
interface Feed {
  k: number
  begin: number
  end: number | null
  whole: boolean
  /** the next byte of its body */
  at: number
  ac: AbortController
  /** whether its chunks may be taken (false once it or its origin failed) */
  ok: boolean
  /** whether its body is still being read */
  reading: boolean
  /** its chunks taken one after the other, in the body's order */
  chain: Promise<void>
  silent: unknown
}

const messageOf = (e: unknown): string => String((e as Error)?.message ?? e).slice(0, 300)
/** an answer's Content-Length (a CORS-safelisted header: a page reads it across origins), or null where none is told */
const declaredOf = (r: Response): number | null => {
  const v = r.headers.get('content-length')
  const n = v === null ? Number.NaN : Number(v)
  return Number.isSafeInteger(n) && n >= 0 ? n : null
}
/** the sources made: each one's chunks under a name of its own in the store */
let made = 0

/** the original from `o.origins`, proven against the head (see the head of this file) */
export function provenSource(o: ProvenOptions): ProvenSource {
  const origins = o.origins
  if (!origins.length) throw new TypeError('a proven source reads one origin at least')
  const timers = o.timers ?? realTimers
  const online = o.online ?? browserOnline
  const store = o.store ?? chunkStore()
  const name = `proven#${++made}`
  const last = origins.length - 1
  let facts: OriginalFacts | null = o.facts ? { bytes: o.facts.bytes, chunks: o.facts.chunks } : null
  let total: number | null = facts?.bytes ?? null
  let dead: RangeRefusal | null = null
  const ac = new AbortController()
  const counts = { asks: 0, bytes: 0, retries: 0 }
  const per: ProvenCounts['origins'] = {}
  for (const x of origins) per[x.name] ??= { asks: 0, bytes: 0, proven: 0, left: null }
  const countsOf = (k: number) => per[(origins[k] as Origin).name] as ProvenCounts['origins'][string]
  /** each chunk's digest as first held, the origin it came from, the chunks proven against the head */
  const seen = new Map<number, string>()
  const from = new Map<number, number>()
  const good = new Set<number>()
  /** chunks complete in a body and not yet taken or let go */
  const digesting = new Set<number>()
  /** the reads' waits for a chunk */
  const waiting = new Map<number, PromiseWithResolvers<Uint8Array>>()
  /** every request made, and those whose body is still read */
  const all: Feed[] = []
  const feeds = new Set<Feed>()
  /** the origin read now */
  let k = 0
  /** the first request (the stream of the first origin), and the tail's first chunk and its request once its Range is asked */
  let first: Feed | null = null
  let tail: number | null = null
  let tailFeed: Feed | null = null
  /** between a fault and the next ask: nothing new is asked meanwhile */
  let pausing = false
  /** the last origin's failures in a row since a chunk came from it; before the head, a later origin's 404s in a row */
  let tries = 0
  let notYet = 0
  /** the bytes of the chunks held (the progress told) */
  let held = 0
  const length = Promise.withResolvers<number>()
  length.promise.catch(() => {})
  if (total !== null) length.resolve(total)
  const known = Promise.withResolvers<void>()
  known.promise.catch(() => {})
  if (facts) known.resolve()

  const countOf = (n: number) => Math.ceil(n / CHUNK)
  const endOf = (i: number) => Math.min((i + 1) * CHUNK, total as number)
  /** the head's digest of chunk i, where it names one */
  const named = (i: number): string | null =>
    facts && facts.chunks.length >= 22 * (i + 1) ? facts.chunks.slice(22 * i, 22 * i + 22) : null
  const proveOne = (i: number) => {
    if (good.has(i)) return
    good.add(i)
    countsOf(from.get(i) ?? k).proven++
  }
  const firstUnproven = () => {
    const n = total === null ? 0 : countOf(total)
    for (let i = 0; i < n; i++) if (!good.has(i)) return i
    return 0
  }

  // ---- the end: let go (`gone`, never told) or refused (told once)
  function stop(f: Feed) {
    timers.clear(f.silent)
    if (!f.reading) return
    f.reading = false
    feeds.delete(f)
    f.ac.abort(dead ?? new Error('let go'))
  }
  function end(e: RangeRefusal) {
    dead = e
    ac.abort(e)
    for (const f of all) {
      f.ok = false
      stop(f)
    }
    for (const w of waiting.values()) w.reject(e)
    waiting.clear()
    length.reject(e)
    known.reject(e)
  }
  const letGo = () => {
    if (!dead) end(new RangeRefusal('gone', 'let go'))
  }
  function refuse(kind: 'missing' | 'bytes' | 'digest' | 'network', why: string, chunk?: number): RangeRefusal {
    if (dead) return dead
    const e = new RangeRefusal(kind, why, chunk)
    end(e)
    try {
      o.refused?.(e)
    } catch {
      /* the listener's own */
    }
    return e
  }
  if (o.signal?.aborted) letGo()
  else o.signal?.addEventListener('abort', letGo, { once: true })

  const pause = (n: number) =>
    new Promise<void>((resolve) => {
      const t = timers.later(resolve, Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** (n - 1)))
      ac.signal.addEventListener(
        'abort',
        () => {
          timers.clear(t)
          resolve()
        },
        { once: true },
      )
    })
  /** asked again after `wait`, nothing asked meanwhile */
  function later(at: number, wait: Promise<void>) {
    pausing = true
    void wait.then(() => {
      pausing = false
      if (dead) return
      run(at)
      again()
    })
  }

  // ---- the length
  function learn(n: number) {
    if (total !== null) return
    total = n
    length.resolve(n)
    try {
      o.onBound?.({ total: n, etag: null })
    } catch {
      /* the listener's own */
    }
    askTail()
  }
  /** the first origin's tail, once a Range of it can be asked: the stream's own, unless the file is that short or the stream
   *  has passed it */
  function askTail() {
    if (tail !== null || total === null || !first || !first.ok || !first.reading) return
    const t = countOf(total) - TAIL_CHUNKS
    if (t < 1 || first.at >= t * CHUNK) return
    tail = t
    tailFeed = ask(first.k, t * CHUNK, total, false)
  }
  const tailIn = () => {
    if (tail === null || total === null) return false
    for (let i = tail; i < countOf(total); i++) if (!seen.has(i)) return false
    return true
  }

  // ---- the requests
  function ask(at: number, begin: number, end: number | null, whole: boolean): Feed {
    const f: Feed = {
      k: at,
      begin,
      end,
      whole,
      at: begin,
      ac: new AbortController(),
      ok: true,
      reading: true,
      chain: Promise.resolve(),
      silent: null,
    }
    all.push(f)
    feeds.add(f)
    counts.asks++
    countsOf(at).asks++
    void pour(f).catch((e) => fault(f, 'network', messageOf(e), { again: true }))
    return f
  }
  /** what is not held asked of origin `at` as one request: one Range from the first chunk not held to the last, or, where the
   *  file's length is not known, the whole file (its chunks held before not taken again) */
  function run(at: number) {
    if (dead) return
    if (total === null) {
      ask(at, 0, null, true)
      return
    }
    let a = -1,
      b = -1
    for (let i = 0; i < countOf(total); i++)
      if (!seen.has(i)) {
        if (a < 0) a = i
        b = i
      }
    if (a >= 0) ask(at, a * CHUNK, endOf(b), false)
  }
  /** an answer of request `f` that shows its origin's file of another length than the file's known (the head's, or the first
   *  told): the file's end inside a range (a 416, a 206 shorter than its range, a body with no Content-Length that ends short),
   *  a 200 to a range whose Content-Length is another, the whole read's own length. The tail's, while the whole read of its
   *  origin has not failed (under way, or ended at the file's length), is let go and nothing more: that read says the file's
   *  length, and brings the tail's chunks itself. Else its origin is left for its length, and on the last the source is
   *  refused for its digest: the mismatch, which the host is told, never the network's */
  function another(f: Feed, why: string) {
    if (f === tailFeed && first?.ok) {
      f.ok = false
      stop(f)
      again()
      return
    }
    fault(f, 'length', why, { other: true })
  }
  /** a fault of request `f`: its origin left for the next, or asked again (offline; the last origin's passing failures), or the
   *  source refused (see the head of this file). `again`: a failure that passes (the network's); `other`: the origin's file is
   *  of another length than the file's known (`another`) */
  function fault(
    f: Feed,
    kind: OriginFault,
    why: string,
    x: { again?: boolean; chunk?: number; other?: boolean } = {},
  ) {
    if (!f.ok || dead) return
    const at = f.k
    for (const g of all)
      if (g.k === at) {
        g.ok = false
        stop(g)
      }
    const origin = origins[at] as Origin
    if (kind === 'network' && !online.now()) {
      later(at, online.wait(ac.signal))
      return
    }
    if (at < last) {
      countsOf(at).left = kind
      k = at + 1
      tries = 0
      notYet = 0
      run(k)
      again()
      return
    }
    if (x.again) {
      tries++
      if (tries < RANGE_TRIES || o.keepReading?.()) {
        counts.retries++
        if (kind === 'stall') {
          run(at)
          again()
        } else later(at, pause(tries))
        return
      }
      countsOf(at).left = kind
      refuse('network', `${origin.name}: ${why}, ${tries} times`)
      return
    }
    countsOf(at).left = kind
    if (kind === 'digest' || x.other) refuse('digest', `${origin.name}: ${why}`, x.chunk ?? firstUnproven())
    else refuse('network', `${origin.name}: ${why}`)
  }
  /** a request's answer and body, read as it comes, each chunk handed to `accept` as it completes */
  async function pour(f: Feed) {
    const origin = origins[f.k] as Origin
    const heard = () => {
      timers.clear(f.silent)
      f.silent = timers.later(() => {
        if (f.reading) fault(f, 'stall', `nothing for ${STALL_MS / 1000} s`, { again: true })
      }, STALL_MS)
    }
    heard()
    const init: RequestInit = { signal: f.ac.signal, cache: 'no-store' }
    if (!f.whole) init.headers = { range: rangeOf(f.begin, f.end as number) }
    let r: Response
    try {
      r = await o.fetch(origin.url, init)
    } catch (e) {
      if (f.reading) fault(f, 'network', messageOf(e), { again: true })
      return
    }
    const cancel = () => void r.body?.cancel().catch(() => {})
    if (!f.reading) return cancel()
    heard()
    if (r.status !== (f.whole ? 200 : 206)) {
      cancel()
      const gone = r.status === 404 || r.status === 410
      // (before any head: the first origin's 404 to the whole file before any byte is the paper not there; a later origin's is
      // not yet; a 404 to the tail's range, the whole file answered, is a fault of its origin's)
      if (gone && !facts && f.k === 0 && f.whole && counts.bytes === 0) {
        refuse('missing', `${origin.name} has no such file (${r.status})`)
        return
      }
      if (gone && !facts && f.k > 0) {
        for (const g of all)
          if (g.k === f.k) {
            g.ok = false
            stop(g)
          }
        later(f.k, pause(++notYet))
        return
      }
      // (with the head's facts, the last origin's 404 before any byte of it: no copy of the head's bytes there (the host's own
      // server asked at the address of the head's digest), a chunk that proves on no origin, the host told; never asked again)
      if (gone && facts && f.k === last && countsOf(f.k).bytes === 0) {
        countsOf(f.k).left = 'status'
        refuse('digest', `${origin.name} has no copy of the head's file (${r.status})`, firstUnproven())
        return
      }
      // (a range out of the origin's file, RFC 9110 §15.5.17: the file is shorter than the range's start, which is inside the
      // length known, the head's or the first told)
      if (r.status === 416 && !f.whole) {
        another(f, `a range out of the file (416): it is shorter than the ${total} bytes`)
        return
      }
      // (a range answered by the whole file, RFC 9110 §14.2: its Content-Length is the file's; the tail's, beside the whole read,
      // let go whatever it tells)
      const told = declaredOf(r)
      if (r.status === 200 && !f.whole && (f === tailFeed || (told !== null && total !== null && told !== total))) {
        another(f, `the whole file (200) to a range, of ${told} bytes, not the ${total}`)
        return
      }
      const passing = r.status >= 500 || r.status === 408 || r.status === 429 || (gone && counts.bytes > 0)
      fault(f, 'status', `answered ${r.status}`, { again: passing })
      return
    }
    const declared = declaredOf(r)
    if (f.whole) {
      if (total !== null && declared !== null && declared !== total) {
        cancel()
        another(f, `a file of ${declared} bytes, not the ${total} ${facts ? 'the head names' : 'first told'}`)
        return
      }
      if (total === null && declared !== null) learn(declared)
    } else if (declared !== null && declared !== (f.end as number) - f.begin) {
      cancel()
      // (fewer bytes than asked: the file ends inside the range, RFC 9110 §14.1.2; more answer no file, its origin's fault)
      const why = `${declared} bytes, not the ${(f.end as number) - f.begin} asked`
      if (declared < (f.end as number) - f.begin) another(f, why)
      else fault(f, 'length', why)
      return
    }
    if (!r.body) {
      fault(f, 'length', 'an answer with no body')
      return
    }
    const reader = r.body.getReader()
    f.ac.signal.addEventListener('abort', () => void reader.cancel().catch(() => {}), { once: true })
    let i = Math.floor(f.begin / CHUNK)
    let buf: Uint8Array | null = null
    let filled = 0
    for (;;) {
      let piece: ReadableStreamReadResult<Uint8Array>
      try {
        piece = await reader.read()
      } catch (e) {
        if (f.reading) fault(f, 'network', messageOf(e), { again: true })
        return
      }
      if (!f.reading) return
      if (piece.done) break
      heard()
      const value = piece.value
      counts.bytes += value.byteLength
      countsOf(f.k).bytes += value.byteLength
      for (let off = 0; off < value.byteLength; ) {
        const limit = f.end ?? total
        if (limit !== null && f.at >= limit) {
          const why = `more than the ${limit - f.begin} bytes ${f.whole ? 'of the file' : 'asked'}`
          if (f.whole) another(f, why)
          else fault(f, 'length', why)
          return
        }
        buf ??= new Uint8Array(total === null ? CHUNK : endOf(i) - i * CHUNK)
        // (the file's length learnt while this chunk comes: the last chunk ends where the file does)
        const need = total === null ? buf.length : Math.min(buf.length, endOf(i) - i * CHUNK)
        const n = Math.min(need - filled, value.byteLength - off)
        buf.set(value.subarray(off, off + n), filled)
        filled += n
        off += n
        f.at += n
        if (filled === need) {
          complete(f, i, need === buf.length ? buf : buf.subarray(0, need))
          buf = null
          filled = 0
          i++
          // (the stream let go at the tail's start where the tail is in: none of its bytes twice)
          if (f.whole && tail !== null && i >= tail && tailIn()) {
            stop(f)
            again()
            return
          }
        }
      }
    }
    // the body's end: where the file's length was not known (no head, no Content-Length), the length it tells
    if (total === null && f.whole) {
      learn(f.at)
      if (buf && filled) complete(f, i, buf.subarray(0, filled))
    } else {
      const limit = f.end ?? (total as number)
      if (f.at !== limit) {
        // (a body with no Content-Length ends where the file does; one that ends before the length it told was cut, which a
        // browser tells as its stream's error: ERR_CONTENT_LENGTH_MISMATCH)
        const why = `the body ended at ${f.at - f.begin} of its ${limit - f.begin} bytes`
        if (declared === null) another(f, why)
        else fault(f, 'length', why, { again: true })
        return
      }
    }
    timers.clear(f.silent)
    f.reading = false
    feeds.delete(f)
    again()
  }

  // ---- the chunks
  function complete(f: Feed, i: number, bytes: Uint8Array) {
    digesting.add(i)
    f.chain = f.chain.then(() => accept(f, i, bytes)).catch(() => {})
  }
  /** chunk i of request f, digested and compared (the head's digest, else its first reading), then held and given to the reads
   *  that wait for it; let go where its request or origin failed meanwhile */
  async function accept(f: Feed, i: number, bytes: Uint8Array) {
    try {
      if (!f.ok || dead) return
      const d = await chunkDigest(bytes)
      if (!f.ok || dead) return
      if (facts) {
        if (named(i) !== d) {
          fault(f, 'digest', `chunk ${i} is not the one the layer was made over`, { chunk: i })
          return
        }
      } else {
        const was = seen.get(i)
        if (was !== undefined && was !== d) {
          refuse('digest', `chunk ${i} read again is not the one first read`, i)
          return
        }
      }
      if (!seen.has(i)) {
        seen.set(i, d)
        from.set(i, f.k)
        // (the file's bytes held so far: a chunk counted once, whatever origin and request brought it, however often)
        held += bytes.byteLength
        try {
          o.onProgress?.(held)
        } catch {
          /* the listener's own */
        }
      }
      if (facts) proveOne(i)
      if (f.k === last) tries = 0
      store.keep(name, total ?? Number.MAX_SAFE_INTEGER, i * CHUNK, bytes)
      const w = waiting.get(i)
      if (w) {
        waiting.delete(i)
        w.resolve(bytes)
      }
    } finally {
      digesting.delete(i)
      if (waiting.has(i)) want(i)
    }
  }
  /** whether a request under way will bring chunk i */
  const covered = (i: number) => {
    for (const f of feeds) {
      const limit = f.end ?? total
      if (f.ok && f.reading && i >= Math.floor(f.at / CHUNK) && (limit === null || i * CHUNK < limit)) return true
    }
    return false
  }
  /** the chunks waited for that nothing under way brings (the store let them go after the stream passed them), asked of the
   *  origin read now: one Range a run of them, a turn after the reads that want them */
  const wanted = new Set<number>()
  let flushing = false
  function want(i: number) {
    wanted.add(i)
    if (flushing) return
    flushing = true
    queueMicrotask(() => {
      flushing = false
      const asked = [...wanted].filter((x) => waiting.has(x) && !digesting.has(x) && !covered(x)).sort((a, b) => a - b)
      wanted.clear()
      if (dead || pausing || total === null) return
      for (let x = 0; x < asked.length; ) {
        let y = x
        while (y + 1 < asked.length && asked[y + 1] === (asked[y] as number) + 1) y++
        ask(k, (asked[x] as number) * CHUNK, endOf(asked[y] as number), false)
        x = y + 1
      }
    })
  }
  /** every chunk waited for looked at again (a request ended, an origin left, a pause over) */
  const again = () => {
    for (const i of waiting.keys()) want(i)
  }
  function chunkOf(i: number): Promise<Uint8Array> {
    if (dead) return Promise.reject(dead)
    const held = store.take(name, i)
    if (held) return Promise.resolve(held)
    let w = waiting.get(i)
    if (!w) {
      w = Promise.withResolvers<Uint8Array>()
      w.promise.catch(() => {})
      waiting.set(i, w)
      want(i)
    }
    return w.promise
  }

  async function read(begin: number, end: number): Promise<Uint8Array> {
    if (dead) throw dead
    if (
      !Number.isSafeInteger(begin) ||
      !Number.isSafeInteger(end) ||
      begin < 0 ||
      end <= begin ||
      (total !== null && end > total)
    )
      throw refuse('bytes', `no range of the original: ${begin} to ${end}`)
    // (a read made before the length is known ends at the file's last byte where it asks past it)
    if (total === null) end = Math.min(end, await length.promise)
    if (end <= begin) throw refuse('bytes', `no range of the original: ${begin} to ${end}`)
    const i0 = Math.floor(begin / CHUNK),
      i1 = Math.ceil(end / CHUNK)
    const parts = await Promise.all(Array.from({ length: i1 - i0 }, (_, x) => chunkOf(i0 + x)))
    // (a chunk held before the head is given only while the source stands: a proof that refused it refuses every read)
    if (dead) throw dead
    const out = new Uint8Array(end - begin)
    parts.forEach((c, x) => {
      const at = (i0 + x) * CHUNK
      const a = Math.max(begin, at),
        b = Math.min(end, at + c.byteLength)
      out.set(c.subarray(a - at, b - at), a - begin)
    })
    return out
  }

  const self: ProvenSource = {
    get bound() {
      return total === null ? null : { total, etag: null }
    },
    get refusal() {
      return dead && dead.kind !== 'gone' ? dead : null
    },
    get counts() {
      return counts
    },
    get digested() {
      return { chunks: seen.size, proven: good.size }
    },
    get proven() {
      return { origins: per }
    },
    abort: letGo,
    async prove(given) {
      if (dead) return false
      facts = { bytes: given.bytes, chunks: given.chunks }
      known.resolve()
      if (total !== null && total !== given.bytes) {
        refuse('digest', `a file of ${total} bytes, not the ${given.bytes} the head names`, firstUnproven())
        return false
      }
      learn(given.bytes)
      const held = [...seen.keys()].sort((a, b) => a - b)
      for (const i of held)
        if (named(i) !== seen.get(i)) {
          refuse('digest', `chunk ${i} is not the one the layer was made over`, i)
          return false
        }
      for (const i of held) proveOne(i)
      return true
    },
    read,
    async whole(signal) {
      const cancelled = new Promise<never>((_, reject) => {
        if (signal.aborted) reject(signal.reason)
        else signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
      cancelled.catch(() => {})
      await Promise.race([known.promise, cancelled])
      // (read the store's chunks in flight at a time: a cancelled download asks nothing of the file after the window under
      // way, where the store let its chunks go)
      const t = total as number
      const out = new Uint8Array(t)
      for (let a = 0; a < t; a += CHUNKS_IN_FLIGHT * CHUNK) {
        if (signal.aborted) throw signal.reason
        out.set(await Promise.race([read(a, Math.min(t, a + CHUNKS_IN_FLIGHT * CHUNK)), cancelled]), a)
      }
      return out
    },
  }
  if (!dead) {
    first = ask(0, 0, null, true)
    askTail()
  }
  return self
}
