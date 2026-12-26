// Phase 4b of locate (locate.ts): the title of an abstract, where the source names none. LaTeX's own classes set it by
// \abstractname, which TeX's marks tell (`n<occ>.abstract`); a class that writes the word itself, or sets it in a box, tells
// nothing, and the word alone is then a unit of its own, sent without its abstract and answered with the adjective (PDF-READER
// §18.131). What stands on the page tells it: each abstract's text, and the one text right before it.
// Reads: the index's glyphs, the members placed and made. Writes: `units` (the title's a name's), the title's `name`, `kind`,
// `id`, and `leads`/`leader` where the abstract runs on after it on its line.
import { unitId } from '@readarxiv/format'
import { textOf } from './facts.ts'
import { SHARED_SEP } from './flows.ts'
import { ON_BASE } from './geometry.ts'
import type { Member, Work } from './work.ts'

/** the whole text of an abstract's title, its white space aside: the word, and the stop or the colon a class sets after it */
const TITLE = /^abstract[.:]?$/i
/** the kinds that are no text before an abstract: a page's running head, a contents list's entry */
const ASIDE: ReadonlySet<string> = new Set(['inkheads', 'inkcontents'])

export function abstractTitles(w: Work): void {
  const { gA, pageA } = w.ix
  // (each member's ink on the page it begins on: across, and its first and last baselines)
  const boxOf = (mem: Member) => {
    const gs = mem.text.filter((a) => !gA(a).blank)
    if (!mem.located || !gs.length) return null
    const page = Math.min(...gs.map((a) => pageA[a]!))
    const on = gs.filter((a) => pageA[a] === page).map(gA)
    const ys = on.map((g) => g.y)
    const first = Math.max(...ys)
    const at = (y: number) => on.filter((g) => Math.abs(g.y - y) <= ON_BASE)
    return {
      mem,
      page,
      first,
      last: Math.min(...ys),
      x0: Math.min(...on.map((g) => g.x0)),
      x1: Math.max(...on.map((g) => g.x1)),
      size: on[0]!.size,
      from: Math.min(...at(first).map((g) => g.x0)),
    }
  }
  const boxes = w.members.flatMap((mem) => boxOf(mem) ?? [])
  for (const body of boxes) {
    if (body.mem.kind !== 'abstract') continue
    // (the text right before it: on its first line, no further than two pieces of one line stand (flows.ts), the nearest; else the
    // nearest line over it, across its measure. Two as near: none is told)
    const others = boxes.filter((b) => b.mem !== body.mem && b.page === body.page && !ASIDE.has(b.mem.kind))
    const beside = others.filter(
      (b) =>
        Math.abs(b.last - body.first) <= ON_BASE && b.x1 <= body.from && body.from - b.x1 <= SHARED_SEP * body.size,
    )
    const over = others.filter((b) => b.last > body.first + ON_BASE && b.x1 > body.x0 && b.x0 < body.x1)
    const near = beside.length ? Math.max(...beside.map((b) => b.x1)) : Math.min(...over.map((b) => b.last))
    const [title, ...more] = beside.length
      ? beside.filter((b) => b.x1 === near)
      : over.filter((b) => b.last - near <= ON_BASE)
    if (!title || more.length) continue
    const mem = title.mem
    const unit = w.units[mem.unit]
    if (!unit || mem.name !== undefined || unit.cell || mem.fixed || mem.label.length) continue
    // (an included drawing's word is the drawing's: another paper's first page, 2609.19644v1 p3)
    if (mem.text.some((a) => gA(a).form) || !TITLE.test(textOf(mem.text.map(gA)).normalize('NFKC').replace(/\s/gu, '')))
      continue
    const content = [{ t: 'text' as const, s: 'abstract' }]
    const id = unitId('name', content)
    w.units[mem.unit] = { id, kind: 'name', content, name: 'abstract', kept: true }
    Object.assign(mem, { name: 'abstract', kind: 'name', id })
    if (beside.length) {
      mem.leads = body.mem.ord
      body.mem.leader = mem.ord
    }
  }
}
