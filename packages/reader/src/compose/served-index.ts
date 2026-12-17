// The served faces' index asked ahead of the code that reads it (compose/served.ts, a chunk of its own): the reader asks it
// with the glance's chunks (reader.ts glanceSoon), a round trip sooner than the served faces could themselves, and hands the
// answer to their own ask of it, so that the table of the target's CJK face and its first slices follow that much sooner.
// The index's address is stated here alone.
import type { Fetch } from '../bytes/source.ts'

export const FACES_INDEX = '/static-fonts/index.json'

/** the index asked now through `fetch`; the `fetch` to give the served faces: their first ask of the index gets this answer
 *  and ends it as it would its own (its bound, the reader closed), every other ask is `fetch`'s; `stop` lets the ask go */
export function indexAhead(fetch: Fetch): { fetch: Fetch; stop(): void } {
  const end = new AbortController()
  let answer: Promise<Response> | null = fetch(FACES_INDEX, { signal: end.signal })
  answer.catch(() => {})
  return {
    fetch(url, init) {
      const mine = url === FACES_INDEX ? answer : null
      if (!mine) return fetch(url, init)
      answer = null
      const signal = init?.signal
      if (signal?.aborted) end.abort(signal.reason)
      else signal?.addEventListener('abort', () => end.abort(signal.reason), { once: true })
      return mine
    },
    stop: () => end.abort(),
  }
}
