// The words TeX says are one whole though no source unit is them, each made an ink unit of its own (ink.ts): a heading a macro of
// the paper's sets before its paragraph from its one argument, which the instrument gives the paragraph as an element of no piece
// and place.ts holds as the original's ink; and a caption of a maker the front end reads none in, which the ledger counts as its
// float's text (docs/PDF-READER.md §18.73). What each is and where it ends, the source or TeX says: no wording or place on the page
// is read. Nothing of one is made where that is not said, or where any of its ink has no place in the unit: it stays the
// original's whole, and every other unit as it was.
import type { InkGlyph, InkLink, InkPage, TodayInkUnit } from './ink-units.ts'
import { claimInk, INK_KIND, inkUnitsOf, wide } from './ink-units.ts'
import type { InstrumentUnit } from '../instrument.ts'
import { type LedgerPage, ledgerOf, type TodayOwn, type TodayPiece } from './ledger.ts'
import type { Member } from './work.ts'

/** the glyphs of one such whole that print something, by their index on their page (1-based): its words', and the number before
 *  them, its label; the kind of the unit it is made; whether TeX set it on one line (`row`) */
export interface Unread {
  page: number
  text: number[]
  label: number[]
  kind: string
  row?: true
}
/** a heading, and the paragraph it stands before: once it is made, that one's first glyph on B is `bFirst`, past it */
export interface Heading extends Unread {
  body: Member
  bFirst: number
}

/** a call of one argument that holds no command and no group */
const ONE_PLAIN = /^\\[A-Za-z@]+\s*\{([^\\{}]+)\}$/u
const printed = (s: string) => s.normalize('NFKC').replace(/\s+/g, '').replace(/[‘’]/g, "'")

/** the heading the ink before a unit's text is (`held`: each glyph's page, index, character and whether it is the label's), or
 *  null: the unit a paragraph whose first piece that prints is a macro's call of one argument, plain words, and the ink that
 *  argument character for character, and at most one mark that ends a sentence more. That mark or the label tells a heading from
 *  a word of the sentence (`\ac{PD}`). Known limit: a macro that adds a stop to a word of it (`\honor{Dr} Smith`) */
export function headingOf(
  unit: InstrumentUnit,
  held: readonly { page: number; g: number; u: string; label: boolean }[],
): Unread | null {
  const silent = new Set((unit.classes ?? []).flatMap(([id, c]) => (c.cls === 'zero' ? [id] : [])))
  const first = unit.content.find((p) => (p.t === 'text' ? /\S/u.test(p.s) : p.t !== 'el' || !silent.has(p.id)))
  const said = printed((first?.t === 'el' && ONE_PLAIN.exec(first.src)?.[1]) || '')
  const ink = held.filter((x) => /\S/u.test(x.u))
  const text = ink.filter((x) => !x.label)
  const label = ink.slice(0, ink.length - text.length)
  const more = printed(text.map((x) => x.u).join(''))
  if (unit.kind !== 'para' || !said || !more.startsWith(said)) return null
  if (!label.every((x) => x.label) || ink.some((x) => x.page !== ink[0]!.page)) return null
  if (more === said ? !label.length : !/^\p{Sentence_Terminal}$/u.test(more.slice(said.length))) return null
  return { page: ink[0]!.page, text: text.map((x) => x.g), label: label.map((x) => x.g), kind: INK_KIND.orphan }
}

/** the captions none of whose ink is another's (`free`), each from the point TeX set before its label (`ka<n>`, one or more at a
 *  place) to where TeX says it ends. Two things say so: a paragraph begins at the label's place, and the next point of TeX's is a
 *  paragraph's end, its own; or none does, a caption that fits its line being one box of no paragraph, and the next is its float's
 *  end or a code region's start: then it is one line (`row`). None where neither holds: what follows is not told from it */
export function captionsOf(pages: readonly InkPage[], free: (page: number, g: number) => boolean): Unread[] {
  return pages.flatMap((pg, i) => {
    const G = pg.glyphs ?? []
    const named = (name: RegExp) => (pg.points ?? []).filter((x) => name.test(x.name))
    const labels = named(/^ka\d+$/)
    if (!labels.length) return []
    const code = (pg.regions ?? []).filter((r) => r.kind === 'code')
    const starts = pg.paras ?? []
    const mark = (is: string) => (x: { glyph: number; box?: number }) => ({ at: x.glyph, box: x.box, is })
    // (in the page's order; at one place what ends before what begins, the sort a stable one)
    const marks = [
      ...(pg.paraEnds ?? []).map(mark('end')),
      ...[...named(/^fe\d+$/), ...code.map((r) => ({ glyph: r.from }))].map(mark('out')),
      ...labels.map(mark('label')),
      ...starts.map(mark('start')),
    ].sort((a, b) => a.at - b.at)
    const out: Unread[] = []
    let from = -1
    let para = false
    for (const { at, is, box } of marks) {
      if (is === 'label') {
        para = (at === from && para) || starts.some((q) => q.glyph === at && q.box === box)
        from = at
      } else if (from >= 0 && at > from) {
        const text: number[] = []
        for (let g = from; g < at; g++) if (/\S/u.test(G[g]!.u ?? '')) text.push(g)
        const mine = (g: number) => free(i + 1, g) && !code.some((r) => g >= r.from && g < r.to)
        if (is === (para ? 'end' : 'out') && text.length && text.every(mine))
          out.push({ page: i + 1, text, label: [], kind: 'caption', ...(para ? {} : { row: true as const }) })
        from = -1
      }
    }
    return out
  })
}

/** a page's link annotation: the glyphs it holds, and the open of the group of a unit's words that states its target (InkLink),
 *  null where none can */
export type PageLink = Omit<InkLink, 'src'> & { src: string | null }

/** a page's links a group can state, each with the letter set against a number it holds ("5" of "Fig. 5a", a figure's part), so
 *  that its group parts no word, which the ink units' maker makes none of; not a letter another target holds */
const withLetters = (links: readonly PageLink[], G: readonly InkGlyph[]): InkLink[] => {
  const against = (g: number, h: number) => {
    const [a, b] = [G[Math.min(g, h)], G[Math.max(g, h)]]
    if (!a || !b || !/\p{N}/u.test(G[g]!.u) || !/^\p{L}$/u.test(G[h]!.u)) return false
    return b.x0 > a.x0 && !wide(b.x0 - a.x1, a, b)
  }
  return links.flatMap(({ src, pts }) => {
    const mine = (g: number) => (h: number) => against(g, h) && !links.some((l) => l.src !== src && l.pts.has(h))
    return src === null ? [] : [{ src, pts: new Set([...pts].flatMap((g) => [g, ...[g - 1, g + 1].filter(mine(g))])) }]
  })
}

/** the unit `u` cut of a whole's words `c`, on `lines`, holds all its ink and parts none of it: each glyph once; no two glyphs of a
 *  line, one set over the other (a mark over its letter), in two of its pieces, which a translation sets apart; each link over a
 *  part of it a group of its own target */
function holdsWhole(
  u: TodayInkUnit,
  c: Unread,
  lines: readonly { gs: readonly number[] }[],
  G: readonly InkGlyph[],
  links: readonly PageLink[],
) {
  const piece = new Map<number, number>(u.glyphs.text.map(([, g]) => [g, -1]))
  for (const [k, gs] of u.glyphs.runs ?? []) for (const [, g] of gs) piece.set(g, k)
  if (piece.size !== c.text.length || !c.text.every((g) => piece.has(g))) return false
  const over = (a: InkGlyph, b: InkGlyph) => wide(Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), a, b)
  const parts = (g: number, h: number) => piece.get(g) !== piece.get(h) && over(G[g]!, G[h]!)
  if (lines.some(({ gs }) => gs.some((g) => gs.some((h) => parts(g, h))))) return false
  return links.every(
    ({ src, pts }) =>
      !c.text.some((g) => pts.has(g)) || c.text.every((g) => pts.has(g)) || u.pieces.some((p) => p.src === src),
  )
}

/** the wholes `found` as ink units, their ids from `from` on, each cut by the ledger and the ink units' maker from its own words
 *  alone and claimed in `own` where its ink is whole in one unit (holdsWhole), with each box painted among it, and the unit no
 *  text kept as written (`kept`); its label's glyphs its label's, as a class's mark before a note's text is. No echo of a unit of
 *  the same letters: an echo says that one's words, and the full stop a heading's macro sets is none of them */
export function unreadUnits(
  pages: readonly InkPage[],
  own: TodayOwn,
  found: readonly Unread[],
  o: {
    from: number
    links: readonly (readonly PageLink[])[] | null
    kept: (pieces: readonly TodayPiece[]) => boolean
  },
): TodayInkUnit[] {
  const out: TodayInkUnit[] = []
  if (!found.length) return out
  const words = pages.map(() => new Set<number>())
  for (const c of found) for (const g of c.text) words[c.page - 1]!.add(g)
  // (a space the page shows as a glyph of its own parts no line)
  const glyphs = pages.map((pg, i) =>
    (pg.glyphs ?? []).map((x, g) => (words[i]!.has(g) || !/\S/u.test(x.u ?? '') ? null : 'u')),
  )
  const cut = ledgerOf(pages as readonly LedgerPage[], { glyphs }).lines.map((l) => ({ ...l, cls: 'orphan' as const }))
  const links = o.links?.map((l, i) => withLetters(l, pages[i]!.glyphs ?? [])) ?? null
  for (const c of found) {
    const i = c.page - 1
    const pg = pages[i]! as InkPage & { boxAt: ArrayLike<number> }
    const all = new Set([...c.label, ...c.text])
    const lines = cut.filter((l) => l.page === c.page && l.gs.some((g) => all.has(g)))
    const [u] = inkUnitsOf(pages, { lines }, { from: o.from + out.length, links })
    if (!u || o.kept(u.pieces) || (c.row && lines.length > 1)) continue
    if (!holdsWhole(u, c, lines, pg.glyphs!, o.links?.[i] ?? [])) continue
    u.kind = c.kind
    const label = c.label.map((g): [number, number] => [c.page, g])
    u.glyphs.text.push(...label)
    u.glyphs.label = [...(u.glyphs.label ?? []), ...label]
    const freed = own.glyphs[i]!.map((o, g) => (all.has(g) ? null : o))
    const claimed = { glyphs: own.glyphs.with(i, freed), boxes: own.boxes.with(i, [...own.boxes[i]!]) }
    claimInk(claimed, [u], pages)
    const among = claimed.boxes[i]!.slice(pg.boxAt[c.text[0]!], pg.boxAt[c.text.at(-1)!])
    if (among.some((w) => w !== `u${u.id}` && w !== `u${u.id}.p`)) continue
    own.glyphs[i] = claimed.glyphs[i]!
    own.boxes[i] = claimed.boxes[i]!
    out.push(u)
  }
  return out
}
