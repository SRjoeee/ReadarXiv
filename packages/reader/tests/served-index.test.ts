// The served faces' index asked ahead of the code that reads it (compose/served-index.ts): asked once, at once; its answer the
// first ask of the index made through the fetch it gives, which ends it as it would its own; every other ask the host's. And
// with the served faces over it (compose/served.ts): the index is asked of the network once a visit, at the address they read.
import { describe, expect, it } from 'vitest'
import { createServed } from '../src/compose/served.ts'
import { FACES_INDEX, indexAhead } from '../src/compose/served-index.ts'

/** a network: each ask kept, answered when the test says; ended by its signal, as a browser's fetch */
function network() {
  const asks: { url: string; signal: AbortSignal | undefined; answer(r: Response): void }[] = []
  const fetch = (url: string, init?: RequestInit) =>
    new Promise<Response>((answer, no) => {
      const signal = init?.signal ?? undefined
      signal?.addEventListener('abort', () => no(signal.reason), { once: true })
      asks.push({ url, signal, answer })
    })
  return { asks, fetch, urls: () => asks.map((a) => a.url) }
}

describe('the faces’ index asked ahead', () => {
  it('is asked at once, once; its answer is the first ask of the index, and no other ask’s', async () => {
    const n = network()
    const a = indexAhead(n.fetch)
    expect(n.urls()).toEqual([FACES_INDEX])
    const first = a.fetch(FACES_INDEX)
    const other = a.fetch('/static-fonts/shs-sc.json?fonts=7')
    const second = a.fetch(FACES_INDEX)
    expect(n.urls()).toEqual([FACES_INDEX, '/static-fonts/shs-sc.json?fonts=7', FACES_INDEX])
    const r = new Response('{}')
    n.asks[0]?.answer(r)
    expect(await first).toBe(r)
    n.asks[1]?.answer(new Response('table'))
    n.asks[2]?.answer(new Response('again'))
    expect(await (await other).text()).toBe('table')
    expect(await (await second).text()).toBe('again')
  })

  it('is ended by the ask it was handed to (its bound, the reader closed), as that ask’s own would be', async () => {
    const n = network()
    const a = indexAhead(n.fetch)
    const mine = new AbortController()
    const got = a.fetch(FACES_INDEX, { signal: mine.signal })
    expect(n.asks[0]?.signal?.aborted).toBe(false)
    mine.abort(new Error('nothing within 20 s'))
    await expect(got).rejects.toThrow('nothing within 20 s')
    expect(n.asks[0]?.signal?.aborted).toBe(true)
    // (an ask already ended when it is handed over ends it too)
    const m = network()
    const b = indexAhead(m.fetch)
    await expect(b.fetch(FACES_INDEX, { signal: AbortSignal.abort(new Error('closed')) })).rejects.toThrow('closed')
    expect(m.asks[0]?.signal?.aborted).toBe(true)
  })

  it('is let go by `stop` where no one came for it, with nothing left unhandled', async () => {
    const n = network()
    const a = indexAhead(n.fetch)
    a.stop()
    expect(n.asks[0]?.signal?.aborted).toBe(true)
    await new Promise((f) => setTimeout(f))
  })

  it('is the served faces’ own ask of their index: one ask of the network a visit, at the address they read', async () => {
    const n = network()
    const a = indexAhead(n.fetch)
    const s = createServed({ fetch: a.fetch, root: document.body, warn: () => {} })
    const warm = s.warm([])
    await new Promise((f) => setTimeout(f))
    // (the served faces asked their index: nothing more went to the network for it)
    expect(n.urls()).toEqual([FACES_INDEX])
    n.asks[0]?.answer(new Response(JSON.stringify({ schema: 1, fonts: '7', faces: {} })))
    await warm
    expect(n.urls()).toEqual([FACES_INDEX])
    s.faces.dispose()
  })
})
