// Phase 4b of locate (locate.ts): the title of an abstract, where the source names none. LaTeX's own classes set it by
// \abstractname, which TeX's marks tell (`n<occ>.abstract`); a class that writes the word itself, or sets it in a box, tells
// nothing, and the word alone is then a unit of its own, sent without its abstract and answered with the adjective (PDF-READER
// §18.131). What stands on the page tells it: the one text right before an abstract's, the word alone, and no text of the
// source's. A text the source states is what the source says it is: a paragraph, an item, an abstract's own first word.
// Reads: the index's glyphs, the members placed and made. Writes: `units` (the title's a name's), the title's `name`, `kind`,
// `id`, and `leads`/`leader` where the abstract runs on after it on its line.
import { unitId } from '@readarxiv/format'
import { textOf } from './facts.ts'
import { SHARED_SEP } from './flows.ts'
import { ON_BASE } from './geometry.ts'
import type { Member, Work } from './work.ts'

/** the whole text of an abstract's title, its white space aside: the word, and the stop or the colon a class sets after it */
const TITLE = /^abstract[.:]?$/i

export function abstractTitles(w: Work): void {
  const { gA, pageA, ins } = w.ix
  // (each member's ink on the page it begins on: across, its first and last baselines, and where its first line starts; none of a
  // caption unread.ts makes: a figure's between the two hides no title)
  const boxOf = (mem: Member) => {
    const gs = mem.text.filter((a) => !gA(a).blank)
    if (!mem.located || !gs.length || (mem.kind === 'caption' && mem.unit >= ins.units.length)) return []
    const page = Math.min(...gs.map((a) => pageA[a]!))
    const on = gs.filter((a) => pageA[a] === page).map(gA)
    const first = Math.max(...on.map((g) => g.y))
    const from = Math.min(...on.filter((g) => first - g.y <= ON_BASE).map((g) => g.x0))
    const [x0, x1] = [Math.min(...on.map((g) => g.x0)), Math.max(...on.map((g) => g.x1))]
    return [{ mem, page, first, last: Math.min(...on.map((g) => g.y)), x0, x1, from, size: on[0]!.size }]
  }
  const boxes = w.members.flatMap(boxOf)
  for (const body of boxes) {
    if (body.mem.kind !== 'abstract') continue
    // (the text right before it: on its first line, no further than two pieces of one line stand (flows.ts), the nearest; else the
    // nearest line over it, across its measure)
    const others = boxes.filter((b) => b.mem !== body.mem && b.page === body.page)
    const gap = (b: (typeof boxes)[number]) => body.from - b.x1
    const [beside] = others
      .filter((b) => Math.abs(b.last - body.first) <= ON_BASE && gap(b) >= 0 && gap(b) <= SHARED_SEP * body.size)
      .sort((a, b) => gap(a) - gap(b))
    const [over] = others
      .filter((b) => b.last > body.first + ON_BASE && b.x1 > body.x0 && b.x0 < body.x1)
      .sort((a, b) => a.last - b.last)
    const mem = (beside ?? over)?.mem
    if (!mem || mem.unit < ins.units.length || mem.fixed) continue
    // (an included drawing's word is the drawing's: another paper's first page, 2609.19644v1 p3)
    const text = mem.text.map(gA)
    if (text.some((g) => g.form) || !TITLE.test(textOf(text).normalize('NFKC').replace(/\s/gu, ''))) continue
    const content = [{ t: 'text' as const, s: 'abstract' }]
    const id = unitId('name', content)
    w.units[mem.unit] = { id, kind: 'name', content, name: 'abstract', kept: true }
    Object.assign(mem, { name: 'abstract', kind: 'name', id })
    if (beside) {
      mem.leads = body.mem.ord
      body.mem.leader = mem.ord
    }
  }
}
