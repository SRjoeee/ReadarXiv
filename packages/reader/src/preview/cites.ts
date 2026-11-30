// A layer's citation file as the previews read it (link previews, phase 2: docs/PDF-READER.md §20.8): asked at the first hover
// over a citation of the session, never at open, through the reader's own client (its object store: bounded by the length the
// document names, held to its digest, one ask for every caller, a failure forgotten), read once by format's readCites with its
// digest, its cites by reference unit in a map that every card after reads. A file that cannot be had is none and its cards are
// phase 1's: a fetch that failed is forgotten, so the next hover asks again (never a timer); bytes that do not read as the file
// (another format, another digest) are none for good. A newer file named lets the old map go. A chunk of the previews' own:
// nothing of it is on the first paint's path.
import type { Ref } from '@readarxiv/format'
import { type Cite, readCites } from '@readarxiv/format/cites'

/** the citation file's entries by reference unit, once a session (null: none named, not readable, or failed) */
export type CitesFile = () => Promise<ReadonlyMap<string, Cite> | null>

export function citesFileOf(o: { ref(): Ref | null; object(r: Ref): Promise<Uint8Array> }): CitesFile {
  let held: { sha256: string; map: Promise<ReadonlyMap<string, Cite> | null> } | null = null
  return () => {
    const r = o.ref()
    if (!r) return Promise.resolve(null)
    if (held?.sha256 !== r.sha256) {
      const mine: { sha256: string; map: Promise<ReadonlyMap<string, Cite> | null> } = {
        sha256: r.sha256,
        map: Promise.resolve(null),
      }
      mine.map = o.object(r).then(
        (bytes) => {
          try {
            return new Map(readCites(bytes, r.sha256).cites.map((c) => [c.unit, c] as const))
          } catch {
            return null
          }
        },
        () => {
          if (held === mine) held = null
          return null
        },
      )
      held = mine
    }
    return held.map
  }
}
