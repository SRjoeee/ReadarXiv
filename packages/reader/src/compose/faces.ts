// The faces a reader paints translations in (no state outside a reader): each a FontFace of its own family name,
// made from bytes read through the reader's fetch (a font is fetched as data, never imported: Chromium keeps a failed import()
// failed for the page's life, as the website found), added to the document while the reader lives and taken out with it, and a class
// a run is drawn with. A face the table names a local family for (a test's, a system's) is that family.
//
// Loaded in waves (docs/PDF-READER.md §11.8): the faces asked together are read in the order asked
// (the page in the middle of the view first), WAVE_SLOTS at a time while the documents have reads in flight (the original's,
// the add-on's), so that a wave does not hold them behind it, and WIDE_SLOTS at a time while they have none (`narrow`: a first
// page's 30 to 45 CJK slices are asked once its documents are read, ten round trips four at a time); each asked once. A face
// whose answer is a 4xx other than 408 and 429 is never asked again (the website's rule); any other
// failure (the network, a 5xx, a 408 or 429) is forgotten, and asked again by the next wave that wants it.
import type { Fetch } from '../bytes/source.ts'
import type { FaceId } from './page.ts'

export interface FaceEntry {
  /** where its font file is read (through the reader's fetch); none: `local` */
  src?: string
  /** a family the browser has, used as it is */
  local?: string
  weight?: string
  style?: string
  /** families after it, for characters it lacks */
  fallback?: string
}
export type FaceTable = Readonly<Record<FaceId, FaceEntry>>
/** how many faces a wave reads at a time while the documents have reads in flight */
export const WAVE_SLOTS = 4
/** how many while they have none (a first page's CJK slices on a 9 Mbps, 170 ms link: 16 at a time took 0.83 s off its first
 *  translated page against 4, 64 at a time 0.73 s, its original's first page unchanged; docs/PDF-READER.md §11.8) */
export const WIDE_SLOTS = 16

export interface Faces {
  /** the class a run of `id` is drawn with */
  classOf(id: FaceId): string
  /** the CSS family a run of `id` is measured and drawn in */
  familyOf(id: FaceId): string
  /** the CSS font a run of `id` is measured in at 100 px: the style, small capitals and weight its class draws it in (classOf)
   *  before its family (familyOf), so that a measure resolves the face the drawing does, a bold or an italic one of its family */
  fontOf(id: FaceId): string
  /** the faces loaded (each once), in the order given, WAVE_SLOTS at a time; a face that cannot be read is left to its
   *  fallback, and told. A face given with a text (`[face, text]`: what a page waits for, what it draws) is loaded as far as that
   *  text needs (the served faces' slices: compose/served.ts); a face of a table is its one file either way. `wanted`, the
   *  demand of the page that asks (none: always): a load still waiting for its slot when its slot comes is let go, not asked,
   *  where no ready() that asked it wants it any more (a page scrolled away, a generation before); a later ask asks it again */
  ready(ids: Iterable<FaceId | readonly [FaceId, string]>, wanted?: () => boolean): Promise<void>
  /** the face the overlay's text rendering is probed in, once a reader (text-rendering.ts decideOnce), loaded for `text`: a
   *  Latin face the reader draws from web font bytes it reads (a face the system holds is laid out with fractional advances
   *  under both renderings on every platform, and tells nothing); null where there is none, or it cannot be had */
  probeFace(text: string): Promise<FaceId | null>
  /** the served faces' alone (compose/served.ts; a table's faces have none): `f` (a lay) called, with the keys of the slices
   *  lost for now (a failure that may pass, met twice) that a text it measured needs */
  lostIn?<T>(f: () => T): [T, string[]]
  /** the served faces' alone: the slices of `keys` lost for now asked again by themselves, at the session's pace, while
   *  `wanted` (the demand of a page whose lay met them) or another page's demand holds */
  heal?(keys: readonly string[], wanted: () => boolean): void
  /** the served faces' alone: `f` told the key of each slice lost for now that comes, its texts ready now; the listener's
   *  removal */
  healed?(f: (key: string) => void): () => void
  /** the wave's slots filled again to its width now: told by the host once the documents' reads are all in (`narrow` false) */
  widen?(): void
  /** the faces asked of the network, and the most read at once (the probe's) */
  readonly asked: number
  readonly most: number
  dispose(): void
}

let readers = 0
/** a wave's width now: WAVE_SLOTS while `narrow` says the documents have reads in flight (or none is given), else WIDE_SLOTS */
export const slotsOf = (narrow: (() => boolean) | undefined): number => (!narrow || narrow() ? WAVE_SLOTS : WIDE_SLOTS)
const always = () => true
export function createFaces(o: {
  table: FaceTable
  fetch: Fetch
  root: HTMLElement
  warn?(what: string, e: unknown): void
  /** a face lost: its passages drawn in its fallback for good (an answer no ask would mend), or again after it was asked once
   *  more (a failure that may pass, met twice): told once a face */
  lost?(id: FaceId): void
  /** true while the documents have reads in flight: a wave then reads WAVE_SLOTS at a time, else WIDE_SLOTS (none: always
   *  WAVE_SLOTS) */
  narrow?(): boolean
}): Faces {
  const rid = ++readers
  const sheet = document.createElement('style')
  o.root.append(sheet)
  const classes = new Map<FaceId, string>()
  const loading = new Map<FaceId, Promise<void>>()
  /** the demands of each face waiting for its slot (compose/served.ts's, the same rule) */
  const demands = new Map<FaceId, (() => boolean)[]>()
  /** the faces whose read failed once, and those told lost */
  const failed = new Set<FaceId>(),
    told = new Set<FaceId>()
  const added: FontFace[] = []
  /** the faces added to the document */
  const had = new Set<FaceId>()
  /** let go: a face whose read ends after is not added (it would outlive the reader in the document) */
  let gone = false
  /** the reads waiting for a slot, and the slots taken */
  const waiting: (() => void)[] = []
  let busy = 0,
    asked = 0,
    most = 0
  const width = () => slotsOf(o.narrow)
  const slot = () =>
    new Promise<void>((go) => {
      if (busy < width()) {
        busy++
        most = Math.max(most, busy)
        go()
      } else waiting.push(go)
    })
  /** the waiting reads given the slots free under the width now */
  const fill = () => {
    for (let next = waiting.shift(); next; next = busy < width() ? waiting.shift() : undefined) {
      busy++
      most = Math.max(most, busy)
      next()
    }
  }
  const free = () => {
    busy--
    if (busy < width()) fill()
  }
  class Answer extends Error {
    readonly status: number
    constructor(status: number) {
      super(`answered ${status}`)
      this.status = status
    }
  }
  /** a 4xx other than 408 and 429: the face is not there, and will not be (asking again would only fail again) */
  const lasting = (e: unknown) =>
    e instanceof Answer && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429
  const familyOf = (id: FaceId) => {
    const e = o.table[id]
    return e?.local
      ? `${JSON.stringify(e.local)}${e.fallback ? `, ${e.fallback}` : ''}`
      : `"axt-${rid}-${id.replace(/[^a-z0-9-]/gi, '_')}"${e?.fallback ? `, ${e.fallback}` : ''}`
  }
  const classOf = (id: FaceId) => {
    let c = classes.get(id)
    if (c) return c
    c = `axt-f${rid}-${classes.size}`
    classes.set(id, c)
    const e = o.table[id] ?? {}
    sheet.sheet?.insertRule(
      `.${c}{font-family:${familyOf(id)};font-weight:${e.weight ?? 'normal'};font-style:${e.style ?? 'normal'}}`,
    )
    return c
  }
  const faces: Faces = {
    classOf,
    familyOf,
    fontOf(id) {
      const e = o.table[id] ?? {}
      return `${e.style ?? 'normal'} ${e.weight ?? 'normal'} 100px ${familyOf(id)}`
    },
    // (the table's first face read from a file: a host's own, the e2e's Liberation Sans)
    async probeFace() {
      const id = Object.keys(o.table).find((k) => o.table[k]?.src)
      if (id === undefined) return null
      await faces.ready([id])
      return had.has(id) ? id : null
    },
    ready(ids, wanted = always) {
      const waits: Promise<void>[] = []
      for (const item of ids) {
        const id = typeof item === 'string' ? item : item[0]
        const e = o.table[id]
        if (!e?.src) continue
        let p = loading.get(id)
        if (p) demands.get(id)?.push(wanted)
        else {
          demands.set(id, [wanted])
          const mine: Promise<void> = (async () => {
            await slot()
            const want = demands.get(id) ?? []
            demands.delete(id)
            try {
              // (no page wants it any more: not asked, and forgotten, so that a later ask asks it)
              // (the entry is this load's: none other is made while it stands)
              if (!want.some((f) => f())) {
                loading.delete(id)
                return
              }
              asked++
              const r = await o.fetch(e.src as string)
              if (!r.ok) throw new Answer(r.status)
              const face = new FontFace(`axt-${rid}-${id.replace(/[^a-z0-9-]/gi, '_')}`, await r.arrayBuffer(), {
                weight: e.weight ?? 'normal',
                style: e.style ?? 'normal',
              })
              await face.load()
              if (gone) return
              document.fonts.add(face)
              added.push(face)
              had.add(id)
            } finally {
              free()
            }
          })().catch((err) => {
            o.warn?.(`the face ${id}`, err)
            if (!gone && !told.has(id) && (lasting(err) || failed.has(id))) {
              told.add(id)
              o.lost?.(id)
            }
            failed.add(id)
            // (a failure that may pass is forgotten: the next wave that wants the face asks it again)
            if (!lasting(err) && loading.get(id) === mine) loading.delete(id)
          })
          p = mine
          loading.set(id, p)
        }
        waits.push(p)
      }
      return Promise.all(waits).then(() => {})
    },
    widen() {
      if (busy < width()) fill()
    },
    get asked() {
      return asked
    },
    get most() {
      return most
    },
    dispose() {
      gone = true
      for (const f of added) document.fonts.delete(f)
      added.length = 0
      sheet.remove()
    },
  }
  return faces
}
