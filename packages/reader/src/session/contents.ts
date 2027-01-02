// The contents (docs/PDF-READER.md §6.3):
// the paper's headings as its units name them (kind `heading`, their `depth` the sectioning command's), the title left out, in
// the order the paper sets them, a title that stands twice at each of its places, of that place's depth where the head states
// one; a tree of three levels at most ranked among
// the depths the paper uses (an article's sections are 1, a thesis's chapters 1 and its sections 2); a heading with no depth (a
// \paragraph) is not in the contents once any has one. Each is at its member's first line once a part places it, else at the
// page the head's outline gives it (the located headings, by member), else at the page the original's own outline gives a
// heading of its title (in order, the pages of the title's located places left out), else at none; titled by its row once taken,
// else by its source; in either, each element as its copy text (the part's), never its TeX source; numbered by its label as the
// part that places it states it (none until then, none where TeX set none). Pure: the reader tells it what comes and asks it
// what to show. No heading is told as the one being read: the contents mark none (§6.3).
import {
  type El,
  type Head,
  headNumberOf,
  type OutPiece,
  type Piece,
  type Placed,
  type Row,
  type Unit,
} from '@readarxiv/format'

/** a contents entry: `id` its place in the contents (stable for a layer), `title` its row's text once taken else `original`, the
 *  source's, each element in both as its copy text (copyTextOf); `level` 1 to 3; `page` the page it is on, null where none is
 *  known; `number` the heading's number as its part states it (its member's label, Label.num: "3.1", "IV", "A"), null where
 *  TeX set none (a starred section) or no part read yet states it */
export interface OutlineEntry {
  id: number
  title: string
  original: string
  level: 1 | 2 | 3
  page: number | null
  number: string | null
}
/** a rectangle on a page: [page, x0, y0, x1, y1] (PDF units, y up) */
export type Rect = [number, number, number, number, number]

interface Heading {
  id: number
  unit: Unit
  src: string
  depth?: number
  /** the member's ord and page where the head's outline locates it */
  ord: number | null
  page: number | null
}

/** a title as the outline and a heading are compared: its section number, case, marks and spaces aside */
const normal = (s: unknown) =>
  String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^\s*(?:\d+(?:\.\d+)*|[ivxlcdm]+|[a-z])[.)]?\s+(?=\S)/, '')
    .replace(/[^\p{L}\p{N}]+/gu, '')

/** a unit's plain source: its text, an element by its source, a nested unit by what is around it (what a heading is matched to
 *  the original's own outline by; never shown) */
export function plainOf(pieces: readonly Piece[]): string {
  let out = ''
  for (const p of pieces)
    out += p.t === 'text' ? p.s : p.t === 'el' ? p.src : p.t === 'span' ? plainOf(p.content) : `${p.pre}${p.post}`
  return out.replace(/\s+/g, ' ').trim()
}
/**
 * An element's copy text in a title, as its part states it (format's El): `text`, its glyphs' text on A ('' where TeX set nothing
 * for it), else `copy`, its source's plain text (a formula's as linear text: "τ_V"); a forced break a space. An element no part has
 * stated yet, or one that states neither (its ink not found: 2608.06701v1's `\sage`), is nothing: never its TeX source, which
 * the contents showed as "\sys" and the translated words for "Overview of BLIP" (2608.25210v2; 177 entries of 38 papers)
 */
function copyTextOf(kind: string | undefined, el: El | undefined): string {
  if (kind === 'break' || el?.brk) return ' '
  return el?.text !== undefined ? el.text : (el?.copy ?? '')
}
/** a unit's text as a title: its text, each element as its copy text, a nested unit nothing (its mark) */
function titleOf(pieces: readonly Piece[], copyOf: (id: string) => string): string {
  let out = ''
  for (const p of pieces)
    out += p.t === 'text' ? p.s : p.t === 'el' ? copyOf(p.id) : p.t === 'span' ? titleOf(p.content, copyOf) : ''
  return out
}
/** a row's text as a title: its text, each element as its copy text */
function titleOfRow(content: readonly OutPiece[], copyOf: (id: string) => string): string {
  let out = ''
  for (const p of content) out += p.t === 'text' ? p.s : p.t === 'el' ? copyOf(p.id) : titleOfRow(p.content, copyOf)
  return out
}
/** a unit's elements' kinds, by id */
function kindsOf(pieces: readonly Piece[], into = new Map<string, string>()): Map<string, string> {
  for (const p of pieces) {
    if (p.t === 'el') into.set(p.id, p.kind)
    else if (p.t === 'span') kindsOf(p.content, into)
  }
  return into
}
const spaced = (s: string) => s.replace(/\s+/g, ' ').trim()

/** the three depths a paper's contents show: the smallest it uses */
const depthsOf = (hs: readonly { depth?: number }[]) =>
  [...new Set(hs.map((h) => h.depth).filter((d): d is number => d !== undefined))].sort((a, b) => a - b).slice(0, 3)

/**
 * The headings the contents list, among which the heading being read is found: the title left out (the front matter's headings,
 * those before the abstract, or before the first paragraph where there is none: the units carry no title mark); once any has a
 * depth, those with none and those below the third depth used
 */
export function listedOf<U extends Pick<Unit, 'kind' | 'depth'>>(units: readonly U[]): U[] {
  const firstBody = units.findIndex((u) => u.kind === 'abstract')
  const front = firstBody >= 0 ? firstBody : units.findIndex((u) => u.kind === 'para')
  const kept = units.filter((u, i) => u.kind === 'heading' && !(u.depth === undefined && front >= 0 && i < front))
  const depths = depthsOf(kept)
  return depths.length ? kept.filter((h) => h.depth !== undefined && depths.includes(h.depth)) : kept
}

export interface Contents {
  /** the entries now */
  entries(): OutlineEntry[]
  /** members placed (a part read): whether a heading gained its first rectangle */
  place(members: Iterable<Placed>): boolean
  /** rows taken: whether a heading's title changed */
  take(rows: Iterable<Row>): boolean
  /** the rows' titles let go (another target's rows to come): whether a heading had one */
  clearTexts(): boolean
  /** the original's own outline, read for the headings the head does not locate alone, each by its title, in order, no page of
   *  another place of that title: whether one has a page by it */
  outline(doc: OutlineDoc): Promise<boolean>
  /** an entry's first rectangle, where a part has placed it */
  firstRect(id: number): Rect | null
  /** the page the contents give an entry: its first rectangle's, else the head's outline's, else the original's outline's */
  pageOf(id: number): number | null
  /** the member an entry's heading is, where the head's outline locates it (its ord); null where none does */
  ordOf(id: number): number | null
}
/** what of PDF.js's document the original's outline is read through */
export interface OutlineDoc {
  getOutline(): Promise<readonly { title: string; dest: unknown; items?: readonly unknown[] }[] | null>
  getDestination(name: string): Promise<unknown[] | null>
  getPageIndex(ref: unknown): Promise<number>
}

/** the contents of a layer's paper, from its units (in their objects' order) and its head */
export function createContents(units: readonly Unit[], head: Pick<Head, 'outline' | 'numbers' | 'depths'>): Contents {
  const at = new Map<string, [number, number][]>()
  for (const [ord, page, id] of head.outline ?? []) (at.get(id) ?? at.set(id, []).get(id))?.push([ord, page])
  for (const l of at.values()) l.sort((a, b) => a[0] - b[0])
  // (each unit at each of its places: of the depth the head states there, null none, else of its unit's)
  const own = new Map<number | null, number | null>(head.depths)
  const places = units.flatMap((unit) =>
    (at.get(unit.id) ?? [[null, null] as const]).map(([ord, page]) => {
      const stated = own.get(ord)
      return { kind: unit.kind, unit, ord, page, depth: stated === undefined ? unit.depth : (stated ?? undefined) }
    }),
  )
  // (by where each `stands`, its member's ord: a title that stands twice is one unit of two members; a heading located nowhere
  // stays after the one before it, at that one's first place)
  const found: (Omit<Heading, 'id'> & { stands: number })[] = []
  let stands = -1
  for (const h of listedOf(places)) {
    found.push({ ...h, src: plainOf(h.unit.content), stands: h.ord ?? stands })
    stands = at.get(h.unit.id)?.[0]?.[0] ?? stands
  }
  const headings: Heading[] = found.sort((a, b) => a.stands - b.stands).map((h, id) => ({ ...h, id }))
  const depths = depthsOf(headings)
  const byOrd = new Map<number, Heading>()
  for (const h of headings) if (h.ord !== null) byOrd.set(h.ord, h)
  const byUnit = new Map<string, Heading[]>()
  for (const h of headings) (byUnit.get(h.unit.id) ?? byUnit.set(h.unit.id, []).get(h.unit.id))?.push(h)
  /** each entry's first rectangle once a part places it; the pages the original's outline gives; by unit, the rows taken, its
   *  elements' kinds and the copy texts its members' parts state (Placed.els) */
  const first = new Map<number, Rect>()
  /** each entry's number: the head's, by its member's ord, at once; else the first part that places it states its label's (a
   *  head made before it stated numbers) */
  const numbers = new Map<number, string>()
  for (const [ord, n] of head.numbers ?? []) {
    const h = byOrd.get(ord)
    if (h && n.trim()) numbers.set(h.id, n.trim())
  }
  const outlined = new Map<number, number>()
  const rowOf = new Map<string, readonly OutPiece[]>()
  const kinds = new Map<string, Map<string, string>>()
  const copies = new Map<string, Map<string, El>>()
  const pageOf = (id: number) => first.get(id)?.[0] ?? headings[id]?.page ?? outlined.get(id) ?? null
  const copyOf = (unit: Unit) => {
    const k = kinds.get(unit.id) ?? kinds.set(unit.id, kindsOf(unit.content)).get(unit.id)
    const c = copies.get(unit.id)
    return (id: string) => copyTextOf(k?.get(id), c?.get(id))
  }
  /** a heading's source as a title, and its title: its row's text once taken (a row of no text, the source), each element as its
   *  copy text */
  const sourceTitle = (unit: Unit) => spaced(titleOf(unit.content, copyOf(unit)))
  const title = (unit: Unit) => {
    const row = rowOf.get(unit.id)
    return (row && spaced(titleOfRow(row, copyOf(unit)))) || sourceTitle(unit)
  }

  return {
    entries: () =>
      headings.map((h) => ({
        id: h.id,
        title: title(h.unit),
        original: sourceTitle(h.unit),
        level: (h.depth === undefined ? 1 : depths.indexOf(h.depth) + 1) as 1 | 2 | 3,
        page: pageOf(h.id),
        number: numbers.get(h.id) ?? null,
      })),
    place(members) {
      let moved = false
      for (const m of members) {
        const h = byOrd.get(m.ord)
        if (!h) continue
        const l = m.lines[0]
        if (!first.has(h.id) && l) {
          // (a line: page, column, x0, x1, baseline, top, bottom, …)
          first.set(h.id, [l[0], l[2], l[6], l[3], l[5]])
          moved = true
        }
        // (its number, the label TeX set before its title as the part reads it: a heading's, kind `head`; the first a part states)
        const n = headNumberOf(m.label) ?? undefined
        if (n && !numbers.has(h.id)) {
          numbers.set(h.id, n)
          moved = true
        }
        // (its elements' copy texts, the first a part states for each: a title that gains one is told as moved)
        if (!m.els?.length) continue
        const was = [title(h.unit), sourceTitle(h.unit)]
        const c = copies.get(h.unit.id) ?? copies.set(h.unit.id, new Map()).get(h.unit.id)
        for (const [id, el] of m.els) if (!c?.has(id)) c?.set(id, el)
        if (title(h.unit) !== was[0] || sourceTitle(h.unit) !== was[1]) moved = true
      }
      return moved
    },
    take(rows) {
      let moved = false
      for (const r of rows) {
        const hs = byUnit.get(r.id)
        if (!hs) continue
        const unit = (hs[0] as Heading).unit
        const was = title(unit)
        if (r.ok) rowOf.set(r.id, r.content)
        else rowOf.delete(r.id)
        if (title(unit) !== was) moved = true
      }
      return moved
    },
    clearTexts() {
      const had = rowOf.size > 0
      rowOf.clear()
      return had
    },
    async outline(doc) {
      const lost = new Set(headings.filter((h) => h.page === null))
      if (!lost.size) return false
      const items: { title: string; dest: unknown }[] = []
      const walk = (list: readonly unknown[] | null | undefined) => {
        for (const it of (list ?? []) as { title: string; dest: unknown; items?: readonly unknown[] }[]) {
          items.push(it)
          walk(it.items)
        }
      }
      walk(await doc.getOutline().catch(() => null))
      const pageAt = async (dest: unknown): Promise<number | null> => {
        try {
          const d = typeof dest === 'string' ? await doc.getDestination(dest) : dest
          const ref = Array.isArray(d) ? d[0] : null
          if (ref == null) return null
          return Number.isInteger(ref) ? (ref as number) + 1 : (await doc.getPageIndex(ref)) + 1
        } catch {
          return null
        }
      }
      for (const it of items) {
        const name = normal(it.title)
        const h = [...lost].find((h) => name && normal(h.src) === name)
        if (!h) continue
        const page = await pageAt(it.dest)
        // (the page of a place of this title the head gives, listed or not, is that place's)
        if (!page || places.some((p) => p.page === page && normal(plainOf(p.unit.content)) === name)) continue
        outlined.set(h.id, page)
        lost.delete(h)
      }
      return outlined.size > 0
    },
    firstRect: (id) => first.get(id) ?? null,
    pageOf,
    ordOf: (id) => headings[id]?.ord ?? null,
  }
}
