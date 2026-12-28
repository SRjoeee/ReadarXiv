// The v2 client's asks, as today's (R session/server.ts `fetched`, `bodyWithin`): each bounded at 30 s, its answer and its body
// together; asked once more after a second where the network fails, a 5xx answers or nothing comes; a second failure our server
// out of reach. An object read within its bound, never by a content-length, held to its digest, fetched once while wanted. The
// follow's and the open's answers read as the session reads them; the follow at our server's pace, counted over minutes against a
// stand-in of its paper object, and one follow for a visit whatever the session's state does.
import { FORMATS, type Head, OpenAsk } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { DEFAULTS } from '../src/prefs.ts'
import {
  bodyWithin,
  follow,
  object,
  objectStore,
  open,
  REQUEST_MS,
  Refused,
  RETRY_MS,
  request,
} from '../src/session/client.ts'
import { type Doc, type Input, init, type Ref, type Ticket } from '../src/session/machine.ts'
import { createRuntime, type Handlers } from '../src/session/runtime.ts'
import { flush, manualTimers } from './helpers/ranged-server.ts'
import { layerOf, paperDoc, prepareOf, runOf } from './helpers/doc.ts'

const enc = (s: string) => new TextEncoder().encode(s)
const sha = async (b: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>))]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')
/** an answer that never comes: rejected once its ask is let go */
const never = (init?: RequestInit) =>
  new Promise<Response>((_, reject) =>
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true }),
  )
/** a body that gives `first`, then nothing more until its ask is let go */
const stalled = (first: Uint8Array, init?: RequestInit) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(first)
      init?.signal?.addEventListener('abort', () => c.error(init.signal?.reason), { once: true })
    },
  })
const settle = async (n = 6) => {
  for (let i = 0; i < n; i++) await flush()
}
/** a part of a body the network delivers (and its end): to a body already let go (its ask aborted), nothing */
function delivered(body: ReadableStreamDefaultController<Uint8Array> | null, s: string, end = false) {
  try {
    if (s) body?.enqueue(enc(s))
    if (end) body?.close()
  } catch {
    // (the body errored by the ask's abort: what comes after is the network's to drop)
  }
}
/** timers on a page whose thread is held: `hold` moves the time on and runs nothing (a long task: what falls due waits for
 *  it), `run` runs what is due now, in the order it fell due (the timers' task, after the tasks queued before it) */
function heldTimers() {
  let now = 0,
    next = 1
  const due = new Map<number, { at: number; f: () => void }>()
  return {
    later(f: () => void, ms: number) {
      const id = next++
      due.set(id, { at: now + ms, f })
      return id
    },
    clear(id: unknown) {
      due.delete(id as number)
    },
    hold(ms: number) {
      now += ms
    },
    run() {
      for (const [id, t] of [...due].sort((a, b) => a[1].at - b[1].at))
        if (t.at <= now && due.has(id)) {
          due.delete(id)
          t.f()
        }
    },
  }
}
const DOC = paperDoc({
  epoch: 'e',
  rev: 3,
  prepare: prepareOf({ state: 'running', why: null, retryAt: null, stage: 'units', units: [] }),
})
const CATALOG: Ref = { path: 'p/1706_03762v7/x/catalog', sha256: 'c'.repeat(64), bytes: 1 }

describe('the client: every ask bounded and asked once more', () => {
  it('a network that fails is asked once more after a second; a second failure is our server out of reach', async () => {
    const timers = manualTimers()
    let asks = 0
    const p = request(
      {
        fetch: async () => {
          asks++
          throw new TypeError('network')
        },
        timers,
      },
      '/x',
      {},
      async () => 1,
    )
    p.catch(() => {})
    await settle()
    expect(asks).toBe(1)
    timers.advance(RETRY_MS)
    await expect(p).rejects.toMatchObject({ why: 'network' })
    expect(asks).toBe(2)
  })
  it('a 5xx twice is our server at fault, not the network: its own word', async () => {
    const timers = manualTimers()
    const p = request({ fetch: async () => new Response('', { status: 503 }), timers }, '/x', {}, async () => 1)
    p.catch(() => {})
    await settle()
    timers.advance(RETRY_MS)
    await expect(p).rejects.toMatchObject({ why: 'server' })
  })
  it('a 5xx is asked once more, and the second answer taken', async () => {
    const timers = manualTimers()
    const statuses = [503, 200]
    const p = request(
      { fetch: async () => new Response('ok', { status: statuses.shift() }), timers },
      '/x',
      {},
      async (r) => r.text(),
    )
    await settle()
    timers.advance(RETRY_MS)
    expect(await p).toBe('ok')
  })
  it('an answer under 500 the caller names is asked once more after the wait it gives, never more than once more in all', async () => {
    const timers = manualTimers()
    const run = (statuses: number[]) => {
      const asked = { n: 0 }
      const p = request(
        {
          fetch: async () => {
            asked.n++
            return new Response('', { status: statuses.shift() ?? 200 })
          },
          timers,
        },
        '/x',
        {},
        async (r) => r.status,
        (r) => (r.status === 429 ? 5000 : null),
      )
      p.catch(() => {})
      return { p, asked }
    }
    // (named: asked again at its wait, the last answer read as it is)
    const busy = run([429, 429])
    await settle()
    timers.advance(4999)
    await settle()
    expect(busy.asked.n).toBe(1)
    timers.advance(1)
    expect(await busy.p).toBe(429)
    expect(busy.asked.n).toBe(2)
    // (not named: read at once)
    const gone = run([404])
    expect(await gone.p).toBe(404)
    expect(gone.asked.n).toBe(1)
    // (a 429, then a 5xx: the 5xx was the one more ask, so our server at fault; a 5xx, then a 429: the 429 read)
    const both = run([429, 503])
    await settle()
    timers.advance(5000)
    await expect(both.p).rejects.toMatchObject({ why: 'server' })
    expect(both.asked.n).toBe(2)
    const after = run([503, 429])
    await settle()
    timers.advance(RETRY_MS)
    expect(await after.p).toBe(429)
    expect(after.asked.n).toBe(2)
  })
  it('nothing within 30 s is let go and asked once more; nothing again is out of reach', async () => {
    const timers = manualTimers()
    let asks = 0
    const p = request(
      {
        fetch: (_u, init) => {
          asks++
          return never(init)
        },
        timers,
      },
      '/x',
      {},
      async () => 1,
    )
    p.catch(() => {})
    await settle()
    timers.advance(REQUEST_MS)
    await settle()
    timers.advance(RETRY_MS)
    await settle()
    expect(asks).toBe(2)
    timers.advance(REQUEST_MS)
    await expect(p).rejects.toMatchObject({ why: 'network' })
  })
  it('a body that stops is bounded with its answer: out of reach at 30 s, not asked again', async () => {
    const timers = manualTimers()
    let asks = 0
    const p = request(
      {
        fetch: async (_u, init) => {
          asks++
          return new Response(stalled(enc('{"a"'), init))
        },
        timers,
      },
      '/x',
      {},
      (r) => bodyWithin(r, 1000),
    )
    p.catch(() => {})
    await settle()
    timers.advance(REQUEST_MS - 1)
    await settle()
    expect(asks).toBe(1)
    timers.advance(1)
    await expect(p).rejects.toMatchObject({ why: 'network' })
    expect(asks).toBe(1)
  })
  it("an answer that came while the page's thread was held past the bound is read, not failed by the reader's own timer (Chromium 153: the answer's task runs first, the bound's after it, the body's last; staging A, 2026-11-17)", async () => {
    const clock = heldTimers()
    let answer: ((r: Response) => void) | null = null
    let body: ReadableStreamDefaultController<Uint8Array> | null = null
    let asks = 0
    const p = request(
      {
        fetch: (_u, init) => {
          asks++
          return new Promise<Response>((resolve) => {
            answer = resolve
            init?.signal?.addEventListener('abort', () => body?.error(init.signal?.reason), { once: true })
          })
        },
        timers: clock,
      },
      '/x',
      {},
      (r) => bodyWithin(r, 1000),
    )
    p.catch(() => {})
    await settle()
    // the thread held past the bound while the answer and its body came; then the answer's task, the bound's timer due during
    // the hold, and the body's task, in that order
    clock.hold(REQUEST_MS + 1000)
    ;(answer as unknown as (r: Response) => void)(
      new Response(
        new ReadableStream<Uint8Array>({
          start: (c) => {
            body = c
          },
        }),
      ),
    )
    await settle()
    clock.run()
    await settle()
    delivered(body, '{"a":1}', true)
    expect(new TextDecoder().decode(await p)).toBe('{"a":1}')
    expect(asks).toBe(1)
  })
  it('a body read part by part is bounded by its silence: parts within 30 s of each other are read whatever it takes in all; 30 s with none after the last is out of reach', async () => {
    const timers = manualTimers()
    let body: ReadableStreamDefaultController<Uint8Array> | null = null
    const ask = () =>
      request(
        {
          fetch: async (_u, init) =>
            new Response(
              new ReadableStream<Uint8Array>({
                start: (c) => {
                  body = c
                  init?.signal?.addEventListener('abort', () => c.error(init.signal?.reason), { once: true })
                },
              }),
            ),
          timers,
        },
        '/x',
        {},
        (r) => bodyWithin(r, 1000),
      )
    const part = (s: string) => delivered(body, s)
    const p = ask()
    p.catch(() => {})
    await settle()
    for (const s of ['{"a"', ':', '1', '}']) {
      timers.advance(REQUEST_MS - 1)
      part(s)
      await settle()
    }
    delivered(body, '', true)
    expect(new TextDecoder().decode(await p)).toBe('{"a":1}')
    const q = ask()
    q.catch(() => {})
    await settle()
    timers.advance(REQUEST_MS - 1)
    part('{"a"')
    await settle()
    timers.advance(REQUEST_MS - 1)
    await settle()
    timers.advance(1)
    await expect(q).rejects.toMatchObject({ why: 'network' })
  })
  it("the caller's abort is the caller's, never asked again", async () => {
    const timers = manualTimers()
    const ac = new AbortController()
    let asks = 0
    const p = request(
      {
        fetch: (_u, init) => {
          asks++
          return never(init)
        },
        timers,
        signal: ac.signal,
      },
      '/x',
      {},
      async () => 1,
    )
    p.catch(() => {})
    ac.abort(new Error('let go'))
    await expect(p).rejects.toThrow('let go')
    timers.advance(RETRY_MS + REQUEST_MS)
    await settle()
    expect(asks).toBe(1)
  })
})

describe('the client: objects', () => {
  it('is read within its bound and held to its digest, whatever a content-length says past a content-encoding', async () => {
    const bytes = enc('0123456789')
    const ref = { path: 'p/x/o', sha256: await sha(bytes), bytes: bytes.length }
    // (an edge that compressed the object says the length it sent)
    const gz = async () => new Response(bytes, { headers: { 'content-encoding': 'gzip', 'content-length': '4' } })
    expect(await object({ fetch: gz }, ref)).toEqual(bytes)
    const longer = async () => new Response(enc('0123456789abc'))
    await expect(object({ fetch: longer }, ref)).rejects.toMatchObject({ why: 'bad' })
    const other = async () => new Response(enc('9876543210'))
    await expect(object({ fetch: other }, ref)).rejects.toMatchObject({ why: 'bad' })
    const gone = async () => new Response('', { status: 404 })
    await expect(object({ fetch: gone }, ref)).rejects.toMatchObject({ why: 'gone' })
  })
  it('each is fetched once while wanted; one that failed is forgotten and asked again', async () => {
    const bytes = enc('abc')
    const ref = { path: 'p/x/o', sha256: await sha(bytes), bytes: 3 }
    let asks = 0,
      fail = true
    const store = objectStore({
      fetch: async () => {
        asks++
        return fail ? new Response('', { status: 404 }) : new Response(bytes)
      },
    })
    await expect(store.of(ref)).rejects.toBeInstanceOf(Refused)
    fail = false
    const [a, b] = await Promise.all([store.of(ref), store.of(ref)])
    expect(a).toEqual(bytes)
    expect(b).toBe(a)
    await store.of(ref)
    expect(asks).toBe(2)
  })
})

describe('the client: the follow and the open', () => {
  const sse = (frames: string[], o: { end?: boolean } = {}) =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(c) {
          for (const f of frames) c.enqueue(enc(f))
          if (o.end !== false) c.close()
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    )
  it('reads a stream frame by frame, follows again a stream that ends a second on, and polls a JSON answer', async () => {
    const timers = manualTimers()
    const ac = new AbortController()
    const told: number[] = []
    const answers = [
      () => sse([`data: ${JSON.stringify({ ...DOC, rev: 1 })}\n\n`, `data: ${JSON.stringify({ ...DOC, rev: 2 })}\n\n`]),
      () => new Response(JSON.stringify({ ...DOC, rev: 5 }), { headers: { 'content-type': 'application/json' } }),
    ]
    const asked: string[] = []
    const p = follow({
      fetch: async (u) => {
        asked.push(u)
        return (answers.shift() ?? (() => new Response(JSON.stringify({ ...DOC, rev: 9 }))))()
      },
      timers,
      signal: ac.signal,
      paper: { id: '2401.01234', version: 2 },
      target: 'ja',
      onDoc: (d: Doc) => told.push(d.rev),
      pollMs: 2000,
    })
    p.catch(() => {})
    await settle(12)
    expect(told).toEqual([1, 2])
    expect(asked[0]).toBe('/api/v2/papers/2401_01234v2?f=1&t=ja')
    timers.advance(RETRY_MS)
    await settle(12)
    expect(told).toEqual([1, 2, 5])
    timers.advance(2000)
    await settle(12)
    expect(told).toEqual([1, 2, 5, 9])
    ac.abort()
    await expect(p).rejects.toBeDefined()
  })
  it("names the translation the session holds for the target followed (`c`): the held document's, then the last heard", async () => {
    const zh = paperDoc({ targets: { zh: runOf({ translator: '064ad25e3aad' }) } })
    const both = paperDoc({
      targets: { zh: runOf({ translator: '064ad25e3aad' }), ja: runOf({ translator: 'a1b2c3d4e5f6' }) },
    })
    /** the address of each of a follow's first `n` asks, each answered by `answer` */
    const asks = async (o: { held: Doc | null; target: string | null; answer?: Doc; shown?: () => string }, n = 1) => {
      const timers = manualTimers()
      const ac = new AbortController()
      const asked: string[] = []
      const p = follow({
        fetch: async (u) => {
          asked.push(u)
          return new Response(JSON.stringify(o.answer ?? DOC), { headers: { 'content-type': 'application/json' } })
        },
        timers,
        signal: ac.signal,
        paper: { id: '2401.01234', version: 2 },
        target: o.target,
        held: o.held,
        ...(o.shown ? { shown: o.shown } : {}),
        onDoc: () => {},
        pollMs: 2000,
      })
      p.catch(() => {})
      for (let i = 1; i < n; i++) {
        await settle(12)
        timers.advance(2000)
      }
      await settle(12)
      ac.abort()
      return asked
    }
    expect(await asks({ held: zh, target: 'zh' })).toEqual(['/api/v2/papers/2401_01234v2?f=1&t=zh&c=064ad25e3aad'])
    // (none held, a target none is held for, no target: no `c`)
    expect(await asks({ held: null, target: 'zh' })).toEqual(['/api/v2/papers/2401_01234v2?f=1&t=zh'])
    expect(await asks({ held: zh, target: 'ja' })).toEqual(['/api/v2/papers/2401_01234v2?f=1&t=ja'])
    expect(await asks({ held: zh, target: null })).toEqual(['/api/v2/papers/2401_01234v2?f=1'])
    // (the target changed: the new target's)
    expect(await asks({ held: both, target: 'ja' })).toEqual(['/api/v2/papers/2401_01234v2?f=1&t=ja&c=a1b2c3d4e5f6'])
    // (the one whose rows are shown, where the session says one: never the last document's in its place)
    expect(await asks({ held: zh, target: 'zh', shown: () => 'a1b2c3d4e5f6' })).toEqual([
      '/api/v2/papers/2401_01234v2?f=1&t=zh&c=a1b2c3d4e5f6',
    ])
    // (a follow that held none names, from its next ask on, the translation it was told: a document in which the prepare
    // runs, so that the next ask is a poll's)
    expect(await asks({ held: null, target: 'zh', answer: { ...DOC, targets: zh.targets } }, 2)).toEqual([
      '/api/v2/papers/2401_01234v2?f=1&t=zh',
      '/api/v2/papers/2401_01234v2?f=1&t=zh&c=064ad25e3aad',
    ])
  })
  it('tells the stream lost before it asks again, never for a poll', async () => {
    const timers = manualTimers()
    const ac = new AbortController()
    const log: string[] = []
    const answers = [
      () => sse([`data: ${JSON.stringify({ ...DOC, rev: 1 })}\n\n`]),
      () => new Response(JSON.stringify({ ...DOC, rev: 2 }), { headers: { 'content-type': 'application/json' } }),
    ]
    const p = follow({
      fetch: async () => {
        log.push('ask')
        return (answers.shift() ?? (() => new Response(JSON.stringify({ ...DOC, rev: 3 }))))()
      },
      timers,
      signal: ac.signal,
      paper: { id: '2401.01234', version: 2 },
      target: null,
      onDoc: (d: Doc) => log.push(`doc ${d.rev}`),
      onQuiet: () => log.push('quiet'),
      pollMs: 2000,
    })
    p.catch(() => {})
    await settle(12)
    timers.advance(RETRY_MS)
    await settle(12)
    timers.advance(2000)
    await settle(12)
    ac.abort()
    expect(log).toEqual(['ask', 'doc 1', 'quiet', 'ask', 'doc 2', 'ask', 'doc 3'])
  })
  it('a stream silent for 30 s is followed again; two in a row that tell nothing are our server out of reach', async () => {
    const timers = manualTimers()
    let asks = 0
    const p = follow({
      fetch: async () => {
        asks++
        return sse([': beat\n\n'], { end: false })
      },
      timers,
      paper: { id: '2401.01234', version: null },
      target: null,
      onDoc: () => {},
    })
    p.catch(() => {})
    await settle()
    timers.advance(REQUEST_MS)
    await settle()
    timers.advance(RETRY_MS)
    await settle()
    expect(asks).toBe(2)
    timers.advance(REQUEST_MS)
    await expect(p).rejects.toMatchObject({ why: 'network' })
  })
  it("reads a 429's wait, its word and the document it carries; a 404's and a 426's words", async () => {
    const at = (r: Response) =>
      follow({ fetch: async () => r, paper: { id: '2401.01234', version: 1 }, target: null, onDoc: () => {} }).catch(
        (e) => e as Refused,
      )
    // (the visitor's rate of asks, as our server answers it: its body's word `rate-limited`)
    const rate = await at(
      new Response(JSON.stringify({ error: 'rate-limited', retryAfterS: 60 }), {
        status: 429,
        headers: { 'retry-after': '60' },
      }),
    )
    expect(rate).toMatchObject({ why: 'rate', afterMs: 60_000 })
    const busy = await at(new Response('', { status: 429 }))
    expect(busy).toMatchObject({ why: 'busy', afterMs: null, doc: null })
    expect(await at(new Response(JSON.stringify({ error: 'not-found' }), { status: 404 }))).toMatchObject({
      why: 'not-found',
    })
    expect(await at(new Response(JSON.stringify({ error: 'not-opened' }), { status: 404 }))).toMatchObject({
      why: 'not-opened',
    })
    expect(await at(new Response('', { status: 426 }))).toMatchObject({ why: 'update' })
  })
  it('the open: its document, a refusal for capacity with its wait, and its other words', async () => {
    const at = (r: Response) => open({ fetch: async () => r, paper: { id: '2401.01234', version: 1 }, target: 'ja' })
    expect(await at(new Response(JSON.stringify({ doc: DOC, follow: null })))).toMatchObject({ doc: { rev: 3 } })
    // (a refusal of the open's new work: in the answer, format's OpenAnswer, its document beside it)
    const refused = { why: 'busy', retryAt: 60_000, retryAfterMs: 60_000, retryAfterS: 60 }
    expect(await at(new Response(JSON.stringify({ refused, doc: DOC, follow: null })))).toMatchObject({
      refused: { why: 'busy', afterMs: 60_000 },
      doc: { rev: 3 },
    })
    // (a refusal in a word this reader does not know: `other`, the generic failure, format's doc.ts)
    expect(
      await at(
        new Response(JSON.stringify({ refused: { ...refused, why: 'a-later-refusal' }, doc: DOC, follow: null })),
      ),
    ).toMatchObject({ refused: { why: 'other', afterMs: 60_000 } })
    // (an answer that is not the contract's, a bare document of an early fixture: no document)
    expect(await at(new Response(JSON.stringify(DOC)))).toEqual({ doc: null })
    expect(
      await at(
        new Response(JSON.stringify({ error: 'rate-limited', retryAfterS: 60 }), {
          status: 429,
          headers: { 'retry-after': '60' },
        }),
      ),
    ).toMatchObject({ refused: { why: 'rate', afterMs: 60_000 }, doc: null })
    await expect(at(new Response('', { status: 426 }))).rejects.toMatchObject({ why: 'update' })
    await expect(at(new Response('', { status: 404 }))).rejects.toMatchObject({ why: 'not-found' })
  })
  it("the open names the formats format's FORMATS states, as they are (what a host that opens a paper ahead of the reader sends)", async () => {
    const sent: unknown[] = []
    await open({
      fetch: async (_url, init) => {
        sent.push(JSON.parse(String(init?.body)))
        return new Response(JSON.stringify({ doc: DOC, follow: null }))
      },
      paper: { id: '2401.01234', version: null },
      target: null,
    })
    expect(sent).toEqual([{ paper: '2401.01234', target: null, formats: [...FORMATS], view: 1 }])
    expect(OpenAsk.parse(sent[0])).toEqual(sent[0])
  })
  it("a refusal's time as our server names it: the instant its period ends (`retryAt`, its clock's), read as it is, and the wait beside it", async () => {
    const at = (r: Response) => open({ fetch: async () => r, paper: { id: '2401.01234', version: 1 }, target: 'ja' })
    // (21:00:00 at Shanghai, 2026-11-11: the hour's end, exactly)
    const end = Date.UTC(2026, 10, 11, 13, 0, 0)
    // (its wait to the millisecond: the session's own ask at the instant, not a rounded second on)
    expect(
      await at(
        new Response(
          JSON.stringify({
            refused: { why: 'quota', retryAt: end, retryAfterS: 2570, retryAfterMs: 2_569_592 },
            doc: DOC,
            follow: null,
          }),
        ),
      ),
    ).toMatchObject({ refused: { why: 'quota', afterMs: 2_569_592, at: end } })
    // (one that names no instant nor its wait to the millisecond is not the contract's answer: no document, no refusal)
    const old = await at(
      new Response(JSON.stringify({ refused: { why: 'busy', retryAfterS: 30 }, doc: DOC, follow: null })),
    )
    expect(old).toEqual({ doc: null })
  })
})

/**
 * Our server's follow as its paper object answers it: a stream
 * whose first frame names `retry: 1000` while something runs for the view and `retry: 60000` when nothing does; a document in
 * which nothing runs is its stream's last frame; a beat every 15 s. The document runs until `doneAt` (ms on `timers`), then is
 * done. Past `cap` asks it answers nothing more, so that a follow that asks without end is counted, not run for ever
 */
function paperObject(
  timers: ReturnType<typeof manualTimers>,
  o: { doneAt: number; target: string; units?: Ref[]; cap?: number },
) {
  const at: number[] = []
  const units = o.units ?? []
  const running = {
    ...DOC,
    rev: 1,
    prepare: { ...DOC.prepare, units },
    targets: { [o.target]: runOf({ state: 'running', rows: [], done: 0, total: 9 }) },
  }
  const done = {
    ...DOC,
    rev: 2,
    prepare: { ...DOC.prepare, state: 'done', stage: null, units },
    layer: layerOf({ catalog: CATALOG, units, format: 1 }),
    targets: { [o.target]: runOf({ state: 'done', rows: [], done: 9, total: 9 }) },
  }
  const frame = (d: unknown, retry: number | null) =>
    enc(`${retry === null ? '' : `retry: ${retry}\n`}id: ${(d as Doc).rev}\ndata: ${JSON.stringify(d)}\n\n`)
  const fetch = async (_u: string, init?: RequestInit) => {
    if (at.length >= (o.cap ?? 2000)) return never(init)
    at.push(timers.now)
    const terminal = timers.now >= o.doneAt
    return new Response(
      new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(frame(terminal ? done : running, terminal ? 60_000 : 1000))
          if (terminal) return c.close()
          const beat = () => {
            c.enqueue(enc(': beat\n\n'))
            beats = timers.later(beat, 15_000)
          }
          let beats = timers.later(beat, 15_000)
          timers.later(() => {
            timers.clear(beats)
            c.enqueue(frame(done, null))
            c.close()
          }, o.doneAt - timers.now)
        },
      }),
      { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } },
    )
  }
  return { fetch, at }
}
/** the time moved on by `ms` from one due timer to the next, what each settles settled before the clock moves again (one task's
 *  turn drains every microtask the follow chains: two are room enough); a span in which nothing is due is one advance. (Moved a
 *  second at a time, the three hours of the wake's test were 10,800 steps of two task turns: 27 s alone, and over its 30 s
 *  bound in whole runs on a loaded machine) */
const run = async (timers: ReturnType<typeof manualTimers>, ms: number) => {
  const end = timers.now + ms
  for (let at = timers.next; at !== null && at <= end; at = timers.next) {
    timers.advance(Math.max(0, at - timers.now))
    await settle(2)
  }
  timers.advance(end - timers.now)
  await settle(2)
}

describe("the client: the follow's pace (staging, 2026-11-07: a done paper followed 30-50 times a second)", () => {
  it('once nothing runs, a follow given a wake asks nothing until it wakes: no ask in an hour, then one ask a wake', async () => {
    // (design-performance-2026-11-13 Q9: a settled tab asked once a minute, 60 asks an hour a tab)
    const timers = manualTimers()
    const server = paperObject(timers, { doneAt: 90_000, target: 'zh' })
    const ac = new AbortController()
    let woken: (() => void) | null = null
    let waits = 0
    const p = follow({
      fetch: server.fetch,
      timers,
      signal: ac.signal,
      paper: { id: '1706.03762', version: 7 },
      target: 'zh',
      onDoc: () => {},
      wake: () => {
        waits++
        return new Promise<void>((go) => {
          woken = go
        })
      },
    })
    p.catch(() => {})
    await settle()
    // an hour: the run's one stream for its 90 s, ended by the done document, and nothing after it
    await run(timers, 3_600_000)
    expect([server.at, waits]).toEqual([[0], 1])
    // each wake: one ask, the done document again, and nothing after it for another hour
    for (const k of [1, 2]) {
      ;(woken as (() => void) | null)?.()
      await settle()
      await run(timers, 3_600_000)
      expect([server.at.length, waits]).toEqual([1 + k, 1 + k])
    }
    ac.abort()
    await expect(p).rejects.toBeDefined()
  })
  /** a follow of a settled paper over `minutes`, each answer `answer`'s: when it asked, and how often it waited for its wake */
  async function settled(answer: (n: number) => Response, minutes: number) {
    const timers = manualTimers()
    const at: number[] = []
    let waits = 0
    const ac = new AbortController()
    const p = follow({
      fetch: async () => {
        at.push(timers.now)
        return answer(at.length)
      },
      timers,
      signal: ac.signal,
      paper: { id: '2401.01234', version: 2 },
      target: null,
      onDoc: () => {},
      wake: () => {
        waits++
        return new Promise<void>(() => {})
      },
    })
    p.catch(() => {})
    await settle()
    await run(timers, minutes * 60_000)
    ac.abort()
    return { at, waits }
  }
  const DONE = { ...DOC, prepare: { ...DOC.prepare, state: 'done' as const } }
  const frame = (head: string, d: Doc = DONE) =>
    new Response(`${head}data: ${JSON.stringify(d)}\n\n`, { headers: { 'content-type': 'text/event-stream' } })
  it('is asked again at the time our server names in the frame of a document in which nothing runs, under a minute (a better translation on its way), until it names none', async () => {
    const { at, waits } = await settled((n) => frame(n < 3 ? 'retry: 20000\n' : 'retry: 60000\n'), 60)
    expect(at).toEqual([0, 20_000, 40_000])
    expect(waits).toBe(1)
  })
  it("a time named for a stream still told is no such word (our server's own reconnection time), nor one of a frame before", async () => {
    const told = `retry: 1000\ndata: ${JSON.stringify(DOC)}\n\n`
    expect((await settled(() => frame(told, { ...DONE, rev: 4 }), 60)).at).toEqual([0])
    const named = `retry: 20000\ndata: ${JSON.stringify(DONE)}\n\n`
    expect((await settled(() => frame(named, { ...DONE, rev: 4 }), 60)).at).toEqual([0])
  })
  it('asks so a quarter of an hour at most, however long our server names a time', async () => {
    const { at } = await settled(() => frame('retry: 20000\n'), 120)
    expect(at.length).toBeGreaterThan(30)
    expect(at.at(-1)).toBeLessThanOrEqual(15 * 60_000)
  })
  it('a JSON answer in which nothing runs is polled again on a wake alone, where the follow is given one', async () => {
    const timers = manualTimers()
    const at: number[] = []
    const ac = new AbortController()
    const json = (d: unknown) => new Response(JSON.stringify(d), { headers: { 'content-type': 'application/json' } })
    let woken: (() => void) | null = null
    const p = follow({
      fetch: async (_u, init) => {
        if (at.length >= 50) return never(init)
        at.push(timers.now)
        return json(timers.now < 4000 ? DOC : { ...DOC, rev: 4, prepare: { ...DOC.prepare, state: 'done' } })
      },
      timers,
      signal: ac.signal,
      paper: { id: '2401.01234', version: 2 },
      target: null,
      onDoc: () => {},
      pollMs: 2000,
      wake: () =>
        new Promise<void>((go) => {
          woken = go
        }),
    })
    p.catch(() => {})
    await settle()
    await run(timers, 3_600_000)
    expect(at).toEqual([0, 2000, 4000])
    ;(woken as (() => void) | null)?.()
    await settle()
    await run(timers, 600_000)
    // (asked at once on its wake, at the hour's end)
    expect(at).toEqual([0, 2000, 4000, 3_600_000])
    ac.abort()
  })
  it("a document in which nothing runs is its stream's last frame: asked again after the server's retry, a minute, never at once", async () => {
    const timers = manualTimers()
    const server = paperObject(timers, { doneAt: 90_000, target: 'zh' })
    const ac = new AbortController()
    const told: number[] = []
    let quiet = 0
    const p = follow({
      fetch: server.fetch,
      timers,
      signal: ac.signal,
      paper: { id: '1706.03762', version: 7 },
      target: 'zh',
      onDoc: (d: Doc) => told.push(d.rev),
      onQuiet: () => quiet++,
    })
    p.catch(() => {})
    await settle()
    // ten minutes: the run's one stream for its 90 s, then the done document once a minute
    await run(timers, 600_000)
    ac.abort()
    expect(server.at.length).toBeLessThanOrEqual(11)
    expect(server.at.slice(0, 3)).toEqual([0, 90_000 + 60_000, 90_000 + 120_000])
    // (a stream that ends as the server ends it, after a document in which nothing runs, is not lost: nothing "reconnecting")
    expect(quiet).toBe(0)
    expect(told.slice(0, 2)).toEqual([1, 2])
  })
  it('a JSON answer in which nothing runs is polled once a minute, one in which something runs every pollMs', async () => {
    const timers = manualTimers()
    const at: number[] = []
    const ac = new AbortController()
    const json = (d: unknown) => new Response(JSON.stringify(d), { headers: { 'content-type': 'application/json' } })
    const p = follow({
      fetch: async (_u, init) => {
        if (at.length >= 50) return never(init)
        at.push(timers.now)
        return json(timers.now < 4000 ? DOC : { ...DOC, rev: 4, prepare: { ...DOC.prepare, state: 'done' } })
      },
      timers,
      signal: ac.signal,
      paper: { id: '2401.01234', version: 2 },
      target: null,
      onDoc: () => {},
      pollMs: 2000,
    })
    p.catch(() => {})
    await settle()
    await run(timers, 180_000)
    ac.abort()
    expect(at).toEqual([0, 2000, 4000, 64_000, 124_000])
  })
  it('a reconnection time our server names past a second is kept, from stream to stream, while something runs', async () => {
    const timers = manualTimers()
    const at: number[] = []
    const ac = new AbortController()
    const p = follow({
      fetch: async (_u, init) => {
        // (past fifty asks, nothing more: a follow that never waits is counted, not run for ever)
        if (at.length >= 50) return never(init)
        at.push(timers.now)
        const frame =
          at.length === 1 ? `retry: 5000\ndata: ${JSON.stringify(DOC)}\n\n` : `data: ${JSON.stringify(DOC)}\n\n`
        return new Response(
          new ReadableStream<Uint8Array>({
            start(c) {
              c.enqueue(enc(frame))
              c.close()
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        )
      },
      timers,
      signal: ac.signal,
      paper: { id: '2401.01234', version: 2 },
      target: null,
      onDoc: () => {},
    })
    p.catch(() => {})
    await settle()
    await run(timers, 12_000)
    ac.abort()
    expect(at).toEqual([0, 5000, 10_000])
  })
  it('through the session: one follow for the visit whatever the state does, at its pace; a new one for a new target alone', async () => {
    const timers = manualTimers()
    const paper = { id: '1706.03762', version: 7 }
    const server = paperObject(timers, {
      doneAt: 90_000,
      target: 'zh',
      units: [{ ...CATALOG, sha256: 'b'.repeat(64) }],
    })
    const acquired: string[] = []
    const emits = new Map<Ticket, (x: Input) => void>()
    const inert = (slot: string) => (_spec: unknown, t: Ticket, emit: (x: Input) => void) => {
      acquired.push(slot)
      emits.set(t, emit)
      return undefined
    }
    const handlers = {
      ...Object.fromEntries(['original', 'open', 'code', 'composed', 'rows', 'html'].map((s) => [s, inert(s)])),
      timer: (spec: { at: number }, t: Ticket, emit: (x: Input) => void) => {
        const id = timers.later(() => emit({ i: 'time', t, now: timers.now }), Math.max(0, spec.at - timers.now))
        return () => timers.clear(id)
      },
      // (the reader's own link: reader.ts handlers.link, over the stand-in of our server's paper object)
      link: (spec: { target: string | null }, t: Ticket, emit: (x: Input) => void, signal: AbortSignal) => {
        acquired.push('link')
        follow({
          fetch: server.fetch,
          timers,
          signal,
          paper,
          target: spec.target,
          onDoc: (doc) => emit({ i: 'paper', t, doc }),
          onQuiet: () => emit({ i: 'link.quiet', t }),
        }).catch((e) => {
          if (!signal.aborted) emit({ i: 'follow.lost', t, why: e instanceof Refused ? e.why : 'network' })
        })
        return undefined
      },
    } as unknown as Handlers
    const crashes: unknown[] = []
    const rt = createRuntime({
      state: init({
        paper,
        here: false,
        defaults: { ...DEFAULTS, target: 'zh' },
        visit: { target: 'zh' },
        now: 0,
        visible: true,
        online: true,
      }),
      handlers,
      effect() {},
      crash: (e) => crashes.push(e),
      check: true,
      now: () => timers.now,
    })
    rt.start()
    const tell = (slot: string, x: (t: Ticket) => Input) => {
      const t = [...rt.live].find(([, s]) => s === slot)?.[0] as Ticket
      emits.get(t)?.(x(t))
    }
    await settle()
    tell('original', (t) => ({ i: 'original.opened', t, pages: 4, bytes: 9 }))
    rt.input({ i: 'panes.drawn' })
    await run(timers, 100_000)
    expect(rt.state.layer.s).toBe('ready')
    // the website's session meanwhile (staging's: the layer ready, the rows complete, the host's hold, a preference)
    const head = {
      format: 1,
      paper: { id: paper.id, version: 7, pages: 4 },
      original: { bytes: 9, sha256: 'o'.repeat(64), chunk: 65536, chunks: '' },
      addOn: { digest: 'd'.repeat(64), bytes: 10 },
      units: [],
      parts: [],
    } as unknown as Head
    tell('code', (t) => ({ i: 'code.loaded', t }))
    rt.input({ i: 'head', digest: CATALOG.sha256, head })
    tell('composed', (t) => ({ i: 'composed.opened', t }))
    tell('rows', (t) => ({ i: 'rows.end', t }))
    rt.input({ i: 'cmd.hold', on: true })
    rt.input({ i: 'cmd.hold', on: false })
    rt.input({ i: 'panes.laid', laid: 4, total: 4 })
    rt.input({ i: 'prefs.landed', value: { ...DEFAULTS, target: 'zh' } })
    rt.input({ i: 'cmd.set', prefs: { dim: false } })
    rt.input({ i: 'env.visible', on: true })
    rt.input({ i: 'env.online', on: true })
    rt.input({ i: 'paper.title', title: 'Attention Is All You Need' })
    await run(timers, 500_000)
    expect(rt.state).toMatchObject({ layer: { s: 'ready', open: true }, rows: { s: 'complete' }, link: { s: 'on' } })
    expect(rt.state.link).toMatchObject({ lost: false })
    // ten minutes: one follow, asked once for the run and once a minute after it
    expect(acquired.filter((s) => s === 'link')).toHaveLength(1)
    expect(server.at.length).toBeLessThanOrEqual(11)
    // (a new target is what is followed changed: the one new follow)
    rt.input({ i: 'cmd.set', prefs: { target: 'ja' } })
    await settle()
    expect(acquired.filter((s) => s === 'link')).toHaveLength(2)
    expect(crashes).toEqual([])
    await rt.dispose()
  })
})
