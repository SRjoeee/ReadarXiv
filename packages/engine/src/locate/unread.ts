// The words TeX says are one whole though no source unit is them, each made an ink unit of its own (ink.ts): a heading a macro of
// the paper's sets before its paragraph from its one argument, which the instrument gives the paragraph as an element of no piece
// and place.ts holds as the original's ink; and a caption of a maker the front end reads none in, which the ledger counts as its
// float's text (docs/PDF-READER.md §18.73). What each is, the source or TeX says: no wording, distance or size is read. Nothing of
// one is made where any of its ink has no place in the unit: it stays the original's whole.
import { type Annotation, annotationOf, pointsOf } from './annotations.ts'
import type { InkGlyph, InkLink, InkPage, TodayInkUnit } from './ink-units.ts'
import { claimInk, inkUnitsOf, WORD_GAP } from './ink-units.ts'
import { regionMask } from '../ink.ts'
import type { InstrumentUnit } from '../instrument.ts'
import { type LedgerPage, ledgerOf, type TodayOwn, type TodayPiece } from './ledger.ts'

/** the glyphs of one such whole that print something, by their index on their page (1-based): its words', and the number before
 *  them, its label */
export interface Unread {
  page: number
  text: number[]
  label: number[]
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
  return { page: ink[0]!.page, text: text.map((x) => x.g), label: label.map((x) => x.g) }
}

/** the captions none of whose ink is a unit's (`free`): from the point TeX set before a caption's label (`ka<n>`, one or more at a
 *  place) to the first end TeX states after it, its paragraph's, its float's (`fe<n>`) or a code region's start (a listing's
 *  caption); none where another caption begins before that */
export function captionsOf(pages: readonly InkPage[], free: (page: number, g: number) => boolean): Unread[] {
  return pages.flatMap((pg, i) => {
    const G = pg.glyphs ?? []
    const at = (name: RegExp) => (pg.points ?? []).filter((x) => name.test(x.name)).map((x) => x.glyph)
    const starts = [...new Set(at(/^ka\d+$/))]
    if (!starts.length) return []
    const code = regionMask(pg.regions, G.length, 'code')
    const ends = [...(pg.paraEnds ?? []).map((x) => x.glyph), ...at(/^fe\d+$/)]
    return starts.flatMap((from) => {
      const to = Math.min(...ends.filter((e) => e > from))
      if (to > Math.min(...starts.filter((s) => s > from), G.length)) return []
      const text: number[] = []
      for (let g = from; g < to && !code[g]; g++) if (/\S/u.test(G[g]!.u ?? '')) text.push(g)
      return text.length && text.every((g) => free(i + 1, g)) ? [{ page: i + 1, text, label: [] }] : []
    })
  })
}

/** a page's links, each with the letter set against a number it holds ("5" of "Fig. 5a", a figure's part), so that its group parts
 *  no word, which the ink units' maker makes none of */
const withLetters = (links: readonly InkLink[], G: readonly InkGlyph[]): InkLink[] => {
  const against = (g: number, h: number) => {
    const [a, b] = [G[Math.min(g, h)], G[Math.max(g, h)]]
    if (!a || !b || !/\p{N}/u.test(G[g]!.u) || !/^\p{L}$/u.test(G[h]!.u)) return false
    return b.x0 > a.x0 && b.x0 - a.x1 <= WORD_GAP * Math.max(a.size, b.size)
  }
  return links.map(({ src, pts }) => ({
    src,
    pts: new Set([...pts].flatMap((g) => [g, ...[g - 1, g + 1].filter((h) => against(g, h))])),
  }))
}

/** the unit `u` cut of a whole's words `c` holds all its ink and parts none of it: each glyph once; no two glyphs, one set over the
 *  other (a mark over its letter), in two of its pieces, which a translation sets apart; each link over a part of it a group */
function holdsWhole(
  u: TodayInkUnit,
  c: Unread,
  G: readonly InkGlyph[],
  annotations: readonly unknown[],
  links: readonly InkLink[],
) {
  const piece = new Map<number, number>(u.glyphs.text.map(([, g]) => [g, -1]))
  for (const [k, gs] of u.glyphs.runs ?? []) for (const [, g] of gs) piece.set(g, k)
  if (piece.size !== c.text.length || !c.text.every((g) => piece.has(g))) return false
  const over = (a: InkGlyph, b: InkGlyph) =>
    (a.x0 + a.x1) / 2 > b.x0 && (a.x0 + a.x1) / 2 < b.x1 && Math.abs(a.y - b.y) < b.size
  for (let i = 1; i < c.text.length; i++) {
    const [a, b] = [c.text[i - 1]!, c.text[i]!]
    if (piece.get(a) !== piece.get(b) && (over(G[a]!, G[b]!) || over(G[b]!, G[a]!))) return false
  }
  return annotations.every((an) => {
    const read = annotationOf(an as Annotation)
    const pts = read ? pointsOf(G, read) : []
    if (!pts.some((g) => piece.has(g)) || c.text.every((g) => pts.includes(g))) return true
    return links.some((l) => pts.every((g) => l.pts.has(g)) && u.pieces.some((p) => p.src === l.src))
  })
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
    links: readonly (readonly InkLink[] | null)[] | null
    annotations: readonly (readonly unknown[] | null)[] | undefined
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
  const links = o.links?.map((l, i) => l && withLetters(l, pages[i]!.glyphs ?? [])) ?? null
  for (const c of found) {
    const i = c.page - 1
    const pg = pages[i]! as InkPage & { boxAt: ArrayLike<number> }
    const all = new Set([...c.label, ...c.text])
    const lines = cut.filter((l) => l.page === c.page && l.gs.some((g) => all.has(g)))
    const [u] = inkUnitsOf(pages, { lines }, { from: o.from + out.length, links })
    if (!u || o.kept(u.pieces)) continue
    if (!holdsWhole(u, c, pg.glyphs!, o.annotations?.[i] ?? [], links?.[i] ?? [])) continue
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
