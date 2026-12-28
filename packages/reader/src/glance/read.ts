// The glance's page read (prototype, behind Host.glance; docs/route notes in the PR): the glyphs of arXiv's page as PDF.js drew
// them (glyphs.ts), in the page's own order, cut into words, lines and blocks, each block a unit of the page's own
// (its formulas' runs its elements, their ink cut from the page), placed as a part states a member, so that the reader's own
// typesetter lays it. No TeX, no layer: what a cold open can show before its prepare ends. Each rule is measured on the third
// sample's 57 pages against their final pages; a block the rules doubt stays the original's.
import { type Part, type Placed, type Unit, unitId } from '@readarxiv/format'
import { NAME_ENGLISH, type NameKey, readFontName, tokenKind } from '@readarxiv/text'
import type { OPS, PDFPageProxy } from 'pdfjs-dist'
import { type Box, type Glyph, glyphsOf } from './glyphs.ts'

/** a run: a word, a number, a sign or a blank, in one face and size on one baseline, `at` the glyph of each of its characters (a
 *  blank's none). A script, set smaller than its line, is of mathematics too */
type Run = Glyph & { at: Glyph[] }
/** a line; `cell`: the table it stands in, where it is a cell's (tablesOf) */
export type L = { runs: Run[]; x0: number; x1: number; base: number; size: number; ink: Box; cell?: Box }
type Ink = [page: number, x0: number, y0: number, x1: number, y1: number, base: number]
type El = [string, { kind: 'other'; ink: Ink[]; copy?: string }]
/** a block of the page: a unit of its own, asked of the host; or a name (a heading that is one of babel's names: set in the
 *  target's own word for it by the typesetter, as the final page sets it, and never asked). `of`: the kinds of the final page's
 *  units it may be, where the reader's settings leave one of them the original's (compose/classes.ts); none, prose. `math`:
 *  the runs its formulas are of */
export type Block = { lines: L[]; els: El[]; math: Run[]; of: string[] } & ({ unit: Unit } | { name: NameKey })

/** the one box round these */
const round = (all: readonly Box[]) =>
  all.reduce<Box>(
    (b, c) => [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])],
    [Infinity, Infinity, -Infinity, -Infinity],
  )
/** whether the middle of a box is in another */
const inside = (b: Box, c: Box) =>
  b[0] + b[2] > 2 * c[0] && b[0] + b[2] < 2 * c[2] && b[1] + b[3] > 2 * c[1] && b[1] + b[3] < 2 * c[3]
/** how far apart two boxes stand, across and up; under 0, how far one is in the other */
export const between = (b: Box, c: Box) =>
  [Math.max(c[0] - b[2], b[0] - c[2]), Math.max(c[1] - b[3], b[1] - c[3])] as const
/** a box with a blank round it, `most` wide and on each side no more than half of what is free to the next of `others` */
export function widened(b: Box, others: readonly Box[], most: number): Box {
  const out = [most, most, most, most]
  for (const c of others) {
    const [h, v] = between(b, c)
    if (Math.max(h, v) >= 2 * most) continue
    const side = h > v ? (c[0] - b[2] === h ? 2 : 0) : c[1] - b[3] === v ? 3 : 1
    out[side] = Math.min(out[side] as number, Math.max(0, h, v) / 2)
  }
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = out
  return [b[0] - x0, b[1] - y0, b[2] + x1, b[3] + y1]
}

const inked = (r: Run) => r.s.trim() !== ''
/** the characters of the runs' ink */
const count = (rs: Run[]) => rs.reduce((n, r) => n + r.s.trim().length, 0)
/** the value the most characters of the runs are set in */
function most<T>(rs: Run[], of: (r: Run) => T): T | undefined {
  const n = new Map<T, number>()
  for (const r of rs) n.set(of(r), (n.get(of(r)) ?? 0) + count([r]))
  return [...n].sort((p, q) => q[1] - p[1])[0]?.[0]
}
/** whether a colour (0xRRGGBB, none black: a block's as it is laid) can be read on white: at 3 to 1 or more, the least contrast
 *  WCAG 2.2 has for any text (1.4.3, the large text's; relative luminance as it defines it). Under it a colour was chosen for a
 *  ground of its own */
export function legible(fill = 0): boolean {
  const [r = 0, g = 0, b = 0] = [16, 8, 0]
    .map((at) => ((fill >> at) & 255) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) >= 3
}
const median = (v: number[], d: number) =>
  v.length ? (v.sort((a, b) => a - b)[Math.floor(v.length / 2)] as number) : d
const textOf = (b: L[]) => b.map((l) => l.runs.map((r) => r.s).join('')).join(' ')

/** things in groups: a thing begins one, or goes on with the group before it */
const cut = <T>(all: T[], goesOn: (group: T[], x: T, i: number) => boolean) =>
  all.reduce<T[][]>((groups, x, i) => {
    const b = groups[groups.length - 1]
    if (b && goesOn(b, x, i)) b.push(x)
    else groups.push([x])
    return groups
  }, [])

/** a line of these runs: its size and baseline those most of its text is set at, its words, numbers and signs apart, a blank
 *  where the page sets one or two stand a tenth of their size apart (TeX sets no glyph for one). A script has no say in the
 *  size, though it be the line's one word in the text's face (L_BCE): smaller than the letter it stands at, off its baseline */
function lineOf(all: Run[]): L {
  let of = all[0] as Run
  const full = all.filter((r, i) => {
    const small = r.size < 0.8 * of.size && r.size > 0.45 * of.size && Math.abs(r.base - of.base) > 0.03 * of.size
    if (small && r.x0 - (all[i - 1] as Run).x1 < 0.25 * of.size) return false
    of = r
    return true
  })
  const words = full.filter((r) => !r.math)
  const text = words.length ? words : full
  const size = most(text, (r) => r.size) ?? 0
  const base =
    most(
      text.filter((r) => r.size === size),
      (r) => r.base,
    ) ?? 0
  const runs = all.flatMap((r, i) => {
    const math = r.math || r.size < 0.8 * size
    let end = 0
    const parts = (math ? [r.s] : (r.s.match(/\p{L}[\p{L}\p{M}'’-]*|\d+([.,]\d+)*%?|./gu) ?? [])).map((s) => {
      const at = r.at.slice(end, end + s.length)
      end += s.length
      const [x0, x1] = [at[0]?.x0 ?? r.x0, at[at.length - 1]?.x1 ?? r.x1]
      return { ...r, s, math: math || SIGN.test(s), at, x0, x1, ink: round(at.map((g) => g.ink)) }
    })
    const last = all[i - 1]
    return last && (r.apart || r.x0 - last.x1 > 0.102 * last.size)
      ? [{ ...r, s: ' ', math: false, at: [], x1: r.x0 }, ...parts]
      : parts
  })
  // (what is set back over the one before it, and that, are a formula's)
  const ink = runs.filter(inked)
  ink.forEach((r, i) => {
    const p = ink[i - 1]
    if (p && setBack(p, r)) p.math = r.math = true
  })
  const [x0, x1] = [Math.min(...all.map((r) => r.x0)), Math.max(...all.map((r) => r.x1))]
  return { runs, x0, x1, base, size, ink: round(all.map((r) => r.ink)) }
}
/** the blank between the runs of one text, at most, in their size: a word's space stretched to a line's end stays under it, and a
 *  table's columns stand further apart (of 3,063 lines of cells 5 have a wider one of their own, and it parts 282 of the 331
 *  pairs a paragraph's bound joined) */
const COLUMN = 0.6
/** the pieces of a line a table's column could be between */
const pieces = (rs: Run[]) =>
  cut(rs, (b, r) => r.x0 - Math.max(...b.map((c) => c.x1)) <= COLUMN * Math.max(r.size, ...b.map((c) => c.size)))
/** the parts of a page that are a table's rows: from a level rule down to the next as wide, at the same place, where two texts stand
 *  side by side, none goes across, and three in four are no full line of the page's text, of the width the most of it has (the
 *  rules at a page's head and foot have all of it between them, in two columns) */
function tablesOf(lines: Run[][], bars: Box[]): Box[] {
  const texts = lines.flatMap(pieces).map((rs) => ({ rs, box: round(rs.map((r) => r.ink)) }))
  const wide = new Map(texts.flatMap(({ rs, box }) => rs.map((r) => [r, Math.round((box[2] - box[0]) / 4)] as const)))
  const full = most([...wide.keys()], (r) => wide.get(r)) ?? 0
  const rules = bars.filter((b) => b[2] - b[0] > 40).sort((a, b) => b[1] - a[1])
  return rules.flatMap((top, i) => {
    const as = (b: Box) => Math.abs(b[0] - top[0]) < 3 && Math.abs(b[2] - top[2]) < 3 && top[1] - b[3] > 3
    const low = rules.slice(i + 1).find(as)
    if (!low) return []
    const box: Box = [top[0], low[3], top[2], top[1]]
    const held = texts.flatMap((t) => (inside(t.box, box) ? [t.box] : []))
    const beside = held.some((t) => held.some((u) => u[0] > t[2] && u[1] < t[3] && u[3] > t[1]))
    const across = held.some((t) => t[2] - t[0] > 0.9 * (box[2] - box[0]))
    const lines = held.filter((t) => Math.abs((t[2] - t[0]) / 4 - full) < 0.03 * full)
    return beside && !across && 4 * lines.length <= held.length ? [box] : []
  })
}
/** the page's lines, in the order it was drawn in (TeX's own: a column after the one before it, a script beside its base),
 *  upright text alone. A run goes on with the line before it while its baseline is in the ink of one of that line's runs, or
 *  one of theirs in its ink (a large bracket, a sum or a root is set from its top), a twentieth of a size aside, a tenth where
 *  one of the two is mathematics, a function's name too (a minus is thin: the index of U′₋ hangs clear of its letter by a
 *  twentieth and more; the numbers of a figure's axis stand as close, and are lines of their own), and it stands no further
 *  right than a word's gap; nothing is sorted, so what the page keeps apart stays apart. In a table a line is a cell's: it ends at
 *  a column's gap */
function linesOf(glyphs: Glyph[], bars: Box[]): L[] {
  const stands = (p: Run, q: Run) => {
    const by = ([p, q].some((r) => r.math || NAME.test(r.s)) ? 0.1 : 0.05) * q.size
    return p.base > Math.min(q.base, q.ink[1]) - by && p.base < Math.max(q.base, q.ink[3]) + by
  }
  const runs = cut(glyphs, (b, g) => {
    const p = b[b.length - 1] as Glyph
    const gap = (g.x0 - p.x1) / p.size
    const face = g.font === p.font && g.math === p.math && Math.abs(g.size - p.size) < 0.01
    return face && !g.apart && Math.abs(g.base - p.base) < 0.25 * p.size && gap > -0.2 && gap <= 0.102
  }).map((b) => ({
    ...(b[0] as Glyph),
    s: b.map((g) => g.s).join(''),
    x1: (b[b.length - 1] as Glyph).x1,
    ink: round(b.map((g) => g.ink)),
    at: b.flatMap((g) => (g.s.length > 1 ? Array<Glyph>(g.s.length).fill(g) : g)),
  }))
  // (a new line: a line's height off the baseline, a column's gap to the right, back to the left and under it, or back
  // further than a fraction is wide: a line's large bracket at its start is hardly under the line before)
  const lines = cut(runs, (b, r) => {
    const top = Math.max(...b.map((c) => c.size))
    const em = Math.max(top, r.size)
    const right = r.x0 - Math.max(...b.map((c) => c.x1))
    const under = right < -em && (b[0] as Run).base - r.base > 0.5 * em
    const level = b.some((c) => stands(c, r) || stands(r, c))
    return level && !under && right <= Math.max(1.4 * top, 9) && right >= -8 * r.size
  })
  const tables = tablesOf(lines, bars)
  // (a line printed again where it stands, a figure drawn twice for its weight: read once)
  const seen = new Set<string>()
  const parted = lines.flatMap((rs) => {
    const cell = tables.find((t) => inside(round(rs.map((r) => r.ink)), t))
    return cell ? pieces(rs).map((p) => ({ ...lineOf(p), cell })) : [lineOf(rs)]
  })
  return parted.filter((l) => {
    const at = `${l.x0.toFixed(1)} ${l.base.toFixed(1)} ${textOf([l])}`
    return !seen.has(at) && seen.add(at)
  })
}

/** whether a line has a word of prose: a display's has none, nor a piece of one (a sum, a level of a fraction) */
const worded = (l: L) => l.runs.some((r) => !r.math && /\p{L}{2}/u.test(r.s))
/** whether a line stands under the one before it, of its size */
const below = (last: L, l: L) =>
  !last.cell === !l.cell &&
  Math.abs(last.size - l.size) < 0.13 * l.size &&
  Math.min(last.x1, l.x1) > Math.max(last.x0, l.x0)
/** how far apart the lines of one paragraph may be on this page, in their size: 1.55, or a little over the page's own pitch (a
 *  manuscript's is 1.7 to 2.5), read where a full line follows a full one; the lower third of them, for a list's items and a
 *  bibliography's stand further apart than a paragraph's lines */
function apartOf(lines: L[]): number {
  const full = lines.flatMap((l, i) => {
    const last = lines[i - 1]
    const pitch = last ? (last.base - l.base) / l.size : 0
    const long = Math.min(l.x1 - l.x0, last ? last.x1 - last.x0 : 0) > 18 * l.size
    return last && long && pitch > 0.7 && pitch < 3 && below(last, l) && Math.abs(l.x1 - last.x1) < l.size
      ? [pitch]
      : []
  })
  return Math.max(1.55, 1.15 * (full.sort((a, b) => a - b)[Math.floor(full.length * 0.35)] ?? 1))
}
/** blocks: a paragraph's lines each. Lines that follow one another on the page, one under the other at the page's own pitch
 *  and of one size, are a stretch, whose right edge is its longest line's; in it a paragraph begins where the line before had
 *  room for this one's first word, or where the left edge is not the paragraph's own, the second line's (the first is set in, or
 *  hangs): so a list's items and a bibliography's part with no look at their marks, and a paragraph's end in bold does not. A
 *  line with no word of prose is a paragraph's on its left edge alone */
function blocksOf(lines: L[]): L[][] {
  const apart = apartOf(lines)
  return cut(lines, (b, l) => {
    const last = b[b.length - 1] as L
    const pitch = last.base - l.base
    return pitch > 0.7 * l.size && pitch < apart * Math.max(l.size, last.size) && below(last, l)
  }).flatMap((stretch) => {
    const right = Math.max(...stretch.map((l) => l.x1))
    return cut(stretch, (b, l, i) => {
      const [first, last] = [b[0] as L, stretch[i - 1] as L]
      const [next, after] = stretch.slice(i + 1, i + 3)
      const at = (m: L, n: L) => Math.abs(m.x0 - n.x0) < 0.3 * l.size
      const text = textOf([l]).trim()
      const word = ((l.x1 - l.x0) * text.search(/\s|$/)) / text.length
      // (a line as long as the one before it or after it is full, beside a figure it is set round)
      const full = [stretch[i - 2], l].some((m) => m && Math.abs(m.x1 - last.x1) < 0.2 * l.size)
      // (after a line alone, a full line that the next hangs from is an item's first: hangs, no paragraph's indent, where that
      // one is the item's last or has another on its edge)
      const item =
        b.length === 1 &&
        at(last, l) &&
        right - l.x1 < l.size &&
        next &&
        next.x0 - l.x0 > 0.3 * l.size &&
        (right - next.x1 > l.size || (after && at(next, after)))
      if (!worded(first) || (!full && right - last.x1 > word) || item) return false
      // (centred lines are on one edge by their middles; beside a dropped capital a line is on none)
      const middle = Math.abs(l.x0 + l.x1 - last.x0 - last.x1) < 2
      const free = b.length === 1 || middle || first.runs.some((r) => r.size > 2 * l.size)
      return at(last, l) || (free && (worded(l) || !l.runs.some((r) => r.math)))
    })
  })
}

// ---- what a block is: a heading, the front matter's, a name, an address (kept the original's)
const HEAD_WORD =
  /^(abstract|references|bibliography|acknowledge?ments?|appendix|introduction|conclusions?|related work|discussion|methods?|results?|summary|keywords|index terms)\b/i
/** a heading's number: digits with their stops (2, 2.1, 2.1.), a Roman numeral or a letter from A to H with its stop,
 *  then a blank and a capital letter ("3 ablation" has no heading's number) */
const HEAD_NUM = /^\s*((\d+(\.\d+)*\.?)|([IVX]+\.)|([A-H]\.))\s+\p{Lu}/u
const CAPTION = /^(fig(ure)?|table|algorithm)\s*\.?\s*\d/i
const STOP = new Set(
  'the of a an in for with to is are we this that on by from as be which our it can has have'.split(' '),
)
// ---- a formula, whole. A page tells a formula by its faces, and a formula's digits, brackets, signs and upright names are
// often set in the text's own: what is left of it among the words is translated with them, and the rest moves away from it (a
// reader sees M for M̄, "Tr" in one sentence and its index in another). So a formula takes all that stands at it but a word
// of prose and a stop; and where it is open still, what it is open to, words too: they move with it as the page set them, a word
// or two in the original's language, where the paragraph would be all of it
/** a function's name; a word of prose, any other; a sign, which stands between two parts of a formula; a letter or a sign no
 *  text face sets, a formula's wherever it is (<, =, >, ≤ and ≥ by the codes a symbol font of an office's has for them too) */
const NAME = /^(ln|[Tt]r|Re|Im|Pr|log|exp|max|min|sup|inf|lim|sin|cos|tanh?|det|dim|ker|deg|arg|diag|mod|Var|Cov)$/
const WORD = /^\p{L}[\p{L}\p{M}'’-]/u
const MARK = /^([^\P{Sm}|~∥∞∗⋆⊤⊥∅∇∂∆↑↓]|[·*/\uf03c-\uf03e\uf0a3\uf0b3])$/u
const SIGN = /[^\P{Sm}+<=>|~]|[\u0370-\u03ff\u{1d400}-\u{1d7ff}¯˙\p{Co}]/u
/** a name's letter after its accent, which a text face sets apart (Poincar´e, Mu˜noz): one letter alone under a hat or a tilde
 *  is a formula's */
const ACCENTED = /^([´`¨ˇ˝¸˛˘˚]|[ˆ˜¯˙]\p{L})\p{L}/u

const join = (rs: Run[]) => rs.map((r) => r.s).join('')
/** a text's brackets that have no other of their pair, the closing ones before the opening ones */
function lone(t: string): string {
  const less = t.replace(/[^()[\]{}]|[([{][)\]}]/g, '')
  return less === t ? t : lone(less)
}
/** whether run r is set back over the run before it: a letter under its hat, the lower of two indices, a fraction's lower level */
const setBack = (p: Run, r: Run) =>
  p.x1 - r.x0 > 0.25 * r.size && /[\p{L}\d(]/u.test(r.s) && !ACCENTED.test(p.s.slice(-1) + r.s)
/** the formula run i of a block is of, by its first run and its last (`row`: the line each run is on, `size`: that of i's): it goes
 *  on to the next run of mathematics of its line where no letter stands between, then takes the run at either side while that
 *  is its own, on the next line too; then what it is open to, and so on, until it is shut */
function formulaAt(runs: Run[], row: number[], size: number, i: number): [from: number, to: number] {
  let [from, to] = [i, i]
  const small = (r: Run) => r.size < 0.8 * size
  const word = (r?: Run) => r !== undefined && !r.math && WORD.test(r.s) && !NAME.test(r.s)
  /** the next run of ink past run j, before it or after it */
  const next = (j: number, by: 1 | -1) => {
    do j += by
    while (runs[j] && !inked(runs[j] as Run))
    return j
  }
  /** the blank between two runs, in the line's size; one on another line is none's neighbour */
  const gap = (j: number, k: number) => {
    const [p, q] = [runs[j], runs[k]]
    return p && q && row[j] === row[k] ? (Math.max(p.x0, q.x0) - Math.min(p.x1, q.x1)) / size : Infinity
  }
  /** the run that has the pair of the last bracket `src` leaves open, read on from run `at`, if the block has one */
  const pairOf = (by: 1 | -1, at: number, src: string) => {
    const left = by > 0 ? /[([{]/ : /[)\]}]/
    if (!left.test(lone(src))) return undefined
    for (let j = at + by, t = src; runs[j]; j += by) {
      t = by > 0 ? t + (runs[j] as Run).s : (runs[j] as Run).s + t
      if (!left.test(lone(t))) return j
    }
    return undefined
  }
  // (a function's name; what closes its bracket; a sign, and what is past one, but no word; what touches it; its script, or its script's letter)
  const own = (by: 1 | -1, src: string) => {
    const at = by > 0 ? to : from
    const j = next(at, by)
    const [e, r, past] = [runs[at] as Run, runs[j], next(j, by)]
    if (!r) return false
    const near = gap(j, at) < 0.12
    // (a word is its own where the script is under it, MoS₂, and a bracket of words, (OH)₂; one raised at either is a note's
    // mark, mostly)
    const pair = by < 0 ? pairOf(-1, j, r.s) : undefined
    if (word(r) || (pair !== undefined && runs.slice(pair, j).some(word)))
      return by < 0 && near && small(e) && e.base < r.base - 0.03 * size
    if (NAME.test(r.s) || (by > 0 ? /[([{]$/ : /^[)\]}]/).test(lone(src))) return true
    if (MARK.test(r.s)) return !word(runs[past]) || (near && gap(j, past) > 0.12)
    if (!(by > 0 ? /^[\p{L}\d([{|]/u : /^[\p{L}\d)\]|]/u).test(r.s)) return false
    // (a number is its own past its comma, (0, 1); a script is of the letter before it, a little off it too; a, A and I
    // alone past a sign or a raised mark are words)
    if (/^[aAI]$/.test(r.s) && (by < 0 ? !near && !small(e) : small(e))) return false
    const listed = /,$/.test(e.s) && /^\d/.test(r.s)
    const [left, right] = by < 0 ? [r, e] : [e, r]
    return near || listed || (MARK.test(e.s) && !small(e)) || (gap(j, at) < 0.25 && small(right) && !small(left))
  }
  /** the run a formula is open to at its end: what its last sign stands before, one between two parts, with TeX's blank of a sum
   *  or a relation on its inner side too (4 or 5 eighteenths of a size, 3 beside a large operator, none beside a factor's or a
   *  number's sign: 10×, −1). One it begins with stands after a word, mostly (a distance < 9) */
  const goesOn = () => {
    const [e, j] = [runs[to] as Run, next(to, 1)]
    return MARK.test(e.s) && !small(e) && from !== to && runs[j] && gap(to, next(to, -1)) > 0.2 ? j : undefined
  }
  for (;;) {
    const src = join(runs.slice(from, to + 1)).trim()
    let far = to + 1
    while (row[far] === row[to] && !runs[far]?.math) far++
    if (row[far] === row[to] && far - to <= 6 && !/\p{L}/u.test(join(runs.slice(to + 1, far)))) to = far
    else if (own(1, src)) to = next(to, 1)
    else if (own(-1, src)) from = next(from, -1)
    else {
      const [after, before] = [pairOf(1, to, src) ?? goesOn(), pairOf(-1, from, src)]
      if (after === undefined && before === undefined) return [from, to]
      ;[from, to] = [before ?? from, after ?? to]
    }
  }
}
/** whether two lines are the levels of one formula, a fraction's: within a line's height of one another, and side by side or
 *  one over the other; on one baseline only where they are printed over one another */
const levels = (l: L, m: L) => {
  const off = Math.abs(m.base - l.base) / Math.max(l.size, m.size)
  return l !== m && off < 0.6 && Math.max(l.x0, m.x0) - Math.min(l.x1, m.x1) < (off > 0.05 ? 0.3 : -1) * l.size
}
/** whether a sign of line m is of one of l's formulas, which has not taken it: it stands at it, level with l (an arrow over a
 *  letter, what a limit goes to, a sum drawn after its bounds) */
const lost = (l: L, m: L) =>
  m.runs.some((r) => {
    const up = ((r.ink[1] + r.ink[3]) / 2 - l.base) / l.size
    const at = (q: Run) => inked(q) && (q.math || NAME.test(q.s)) && between(q.ink, r.ink)[0] < 0.15 * l.size
    return r.math && up > -0.45 && up < 0.95 && l.runs.some(at)
  })

type Ctx = { body: number; page: number; frontTop: number; frontBottom: number }
/** the names a heading may be, by their English value's letters in lower case: babel's (@readarxiv/text NAME_ENGLISH) but
 *  the three a class sets as a label or a paragraph's lead and never as a heading of its own (Figure, Table, Proof) */
const NAMES = new Map(
  (Object.entries(NAME_ENGLISH) as [NameKey, string][])
    .filter(([k]) => k !== 'figure' && k !== 'table' && k !== 'proof')
    .map(([k, v]) => [v.replace(/\s/g, '').toLowerCase(), k]),
)
/** the name a heading is: alone on its line, its letters a name's and nothing else (a stop or a colon after them aside) */
const nameOf = (b: L[], t: string) =>
  b.length === 1 ? NAMES.get(t.replace(/\s/g, '').replace(/[.:]$/, '').toLowerCase()) : undefined
const letters = (t: string) => t.match(/\p{L}/gu)?.length ?? 0
/** whether a text has a word at all: no number, symbol or name of a method alone, which the final page keeps as it is (R1) */
const saysWord = (t: string) => t.split(/\s+/).some((w) => tokenKind(w) === 'word')

function headingOf(b: L[], t: string, c: Ctx): boolean {
  if (letters(t) < 3 || b.length > 2 || t.includes('@') || CAPTION.test(t.trim())) return false
  const s = t.trim()
  // (by its weight alone only where it is set no smaller than 95 % of the body's size: a figure's bold label or a table's is
  // set smaller, and was asked and drawn as a heading the final page then left the original's. The bound is off the third
  // sample's 57 pages: of the 220 blocks that were headings by their weight alone 171 stand under it, the highest at 0.906,
  // none of them a heading of the final page; 49 stand from 0.98 to 1.02, the final page's bold headings at 0.992; none in
  // between. The other three ask for no weight, each under its own terms: by its word, one of HEAD_WORD at its start in
  // under 60 characters; by its number, HEAD_NUM (a capital letter after the number, the line's first letter a capital)
  // in under 70; by its size, a tenth over the body's or more, with a number or in under 70. A paper's own bold heading
  // set under the bound with none of the three stays the original's until its final page)
  const strong = (b[0] as L).size >= 1.1 * c.body || ((b[0] as L).size >= 0.95 * c.body && boldShare(b) > 0.6)
  return (
    (HEAD_WORD.test(s) && s.length < 60) ||
    (strong && (HEAD_NUM.test(s) || s.length < 70)) ||
    (HEAD_NUM.test(s) && s.length < 70 && /\p{Lu}/u.test(s[s.search(/\p{L}/u)] ?? ''))
  )
}
function boldShare(b: L[]) {
  const text = b.flatMap((l) => l.runs).filter((r) => !r.math)
  const n = (rs: Run[]) => rs.reduce((k, r) => k + letters(r.s), 0)
  return n(text.filter((r) => r.bold)) / Math.max(1, n(text))
}
const smallWords = (t: string) => (t.match(/\p{L}[\p{L}'’-]*/gu) ?? []).filter((w) => STOP.has(w.toLowerCase())).length

/** the page's body size, and on page 1 its front matter: under the title, over the abstract's heading, the introduction's or
 *  the first paragraph of prose (a list of names or affiliations has few of a sentence's small words) */
function contextOf(blocks: L[][], page: number): Ctx {
  const lines = blocks.flat()
  const body =
    most(
      lines.flatMap((l) => l.runs).filter((r) => !r.math),
      (r) => Math.round(r.size * 2) / 2,
    ) ?? 10
  const top = Math.max(0, ...lines.map((l) => l.base))
  const c: Ctx = { body, page, frontTop: -1, frontBottom: -1 }
  if (page !== 1) return c
  const upper = blocks.filter((b) => (b[0] as L).base > 0.55 * top && letters(textOf(b)) >= 8)
  const title = upper.sort((p, q) => (q[0] as L).size - (p[0] as L).size || (q[0] as L).base - (p[0] as L).base)[0]
  if (!title || (title[0] as L).size < 1.15 * body) return c
  c.frontTop = (title[title.length - 1] as L).base - 0.3 * (title[0] as L).size
  const anchors = blocks.filter((b) => {
    if ((b[0] as L).base >= c.frontTop) return false
    const t = textOf(b).trim()
    if (/^abstract\b/i.test(t) || /^(\d\.?|I\.)?\s*introduction\b/i.test(t)) return true
    const wide = b.filter((l) => Math.abs(l.size - body) < 0.12 * body).length
    return b.length >= 4 && wide >= 3 && !t.includes('@') && smallWords(t) >= 6
  })
  c.frontBottom = anchors.length ? Math.max(...anchors.map((b) => (b[0] as L).base)) + 0.1 : -1
  return c
}

/** whether a block stays the original's: the first page's front matter (between the title and the abstract) */
function kept(at: L, t: string, c: Ctx): boolean {
  const s = t.trim()
  return (
    c.page === 1 &&
    c.frontTop > 0 &&
    at.base < c.frontTop &&
    at.base > c.frontBottom &&
    !HEAD_WORD.test(s) &&
    !CAPTION.test(s) &&
    at.size >= 0.8 * c.body
  )
}

/** the ink of a formula's runs on line l, and of the page's `bars` over them and under them, nearest
 *  first: one box, as wide as the room the final page gives it (El.ink: from where a glyph begins to where the next would),
 *  but never past half way to another's ink; it is cut by it, and so its measure's own error higher (glyphs.ts inkOf). None
 *  where another's ink stands in it: they are set over one another, and no box is the formula's alone */
function inkOf(page: number, l: L, own: Run[], lines: L[], bars: Box[]): Ink | undefined {
  const letters = round(own.map((r) => r.ink))
  const near = 0.12 * l.size
  const off = (b: Box, c: Box) => between(b, c)[1]
  const box = bars
    .filter((b) => b[0] > letters[0] - near && b[2] < letters[2] + near && off(letters, b) < l.size)
    .sort((b, c) => off(letters, b) - off(letters, c))
    .reduce((all, b) => (off(all, b) < 2 * near ? round([all, b]) : all), letters)
  const others = lines
    .filter((m) => Math.max(...between(box, m.ink)) < l.size)
    .flatMap((m) => m.runs.filter((r) => inked(r) && !own.includes(r)).flatMap((r) => r.at.map((g) => g.ink)))
  const most = 0.015 * l.size
  if (others.some((o) => Math.max(...between(box, o)) < -most)) return undefined
  const free = widened(box, others, near)
  const [x0, y0, x1, y1] = round([box, ...own.flatMap((r) => r.at).map((g): Box => [g.x0, box[1], g.x1, box[3]])])
  const top = Math.min(free[3], y1 + 0.02 * l.size)
  return [page, Math.max(free[0], x0), Math.max(free[1], y0 - 0.02 * l.size), Math.min(free[2], x1), top, l.base]
}

/** a text's citations by name and year, both in brackets or the year alone, after its name: a bibliography has none */
const CITED =
  /\([^()\d]*\p{L}[^()]*\b(1[89]|20)\d\d[a-z]?[^()]*\)|(\p{L}{2}|\bal\.),?\s\((1[89]|20)\d\d[a-z]?[^()]*\)/gu
/** whether each block is of a bibliography, which may begin on another page. Where the page has its name, it is what stands under
 *  the name to the next heading. Where it has none, it is told by its entries. An entry has a year, and a stop, a comma or a
 *  digit to every 17 characters (the median entry one to six, a paragraph one to 38); one may be cut in pieces that have not.
 *  So: a block is where more than four tenths of those from three up to three down are entries of its size, itself among them,
 *  and no fewer than two; a piece, where an entry is on both its sides. A heading parts one side from the other, and the page's
 *  head and foot are no block of either, nor is a table's cell */
function listed(blocks: Block[]): boolean[] {
  const entry = blocks.map(({ lines }) => {
    const t = textOf(lines).replace(CITED, '')
    return /\b(1[89]|20)\d\d/.test(t) && (t.match(/[.,:;\d]/g)?.length ?? 0) > 0.06 * t.length
  })
  const parts: { named: boolean; at: number[] }[] = [{ named: false, at: [] }]
  blocks.forEach((b, i) => {
    if (b.of.includes('inkheads') || b.lines[0]?.cell) return
    // (a short entry has a heading's number)
    if ('name' in b) parts.push({ named: b.name === 'ref' || b.name === 'bib', at: [] })
    else if (b.unit.kind === 'heading' && !entry[i]) parts.push({ named: false, at: [] })
    else parts.at(-1)?.at.push(i)
  })
  const under = parts.filter((p) => p.named && p.at.some((i) => entry[i]))
  const is = new Set(under.flatMap((p) => p.at))
  const size = (i: number) => (blocks[i] as Block).lines[0]?.size ?? 0
  if (!under.length)
    for (const { at } of parts)
      at.forEach((i, k) => {
        const [over, below] = [at.slice(Math.max(0, k - 3), k), at.slice(k + 1, k + 4)]
        const like = (side: number[]) =>
          side.filter((j) => entry[j] && Math.abs(size(j) - size(i)) < 0.05 * size(i)).length
        const n = like([...over, i, ...below])
        const among = entry[i] || [over, below].every((side) => !side.length || like(side))
        if (among && n > Math.max(1, 0.4 * (over.length + 1 + below.length))) is.add(i)
      })
  return blocks.map((_, i) => is.has(i))
}
/** the page's blocks as units: each block's text, its formula runs (with what stands between two of them) its elements,
 *  numbered within the block (a unit's id is of its kind and content: two blocks of the same words share an answer, and its
 *  elements); a number, a formula's line, a figure's word (under 12 letters, no heading), a display, a block with a
 *  formula in no box of its own and the first page's front matter stay the original's. A heading that is a name alone ("Abstract",
 *  "References") is no unit: a translator given the one word answers with any sense of it (zh: the adjective, "not concrete",
 *  on 29 of the third sample's 57 pages), where the final page sets the target's name for it; so does the glance (partOf). A
 *  heading with its number ("1 Introduction") is a unit, as on the final page. `gone`: the steps of the page's list it is
 *  painted again without (glyphs.ts `bareOf`), its words and its formulas' bars */
export function blocksOfPage(
  page: PDFPageProxy,
  ops: typeof OPS,
  layers: Parameters<typeof glyphsOf>[2],
): { blocks: Block[]; lines: L[]; gone: ReadonlySet<number>; lacks?: 'list' | 'face' } {
  const drawn = glyphsOf(page, ops, layers)
  if (typeof drawn === 'string') return { blocks: [], lines: [], gone: new Set(), lacks: drawn }
  const n = page.pageNumber
  const lines = linesOf(drawn.glyphs, [...drawn.bars.values()])
  const blocks = blocksOf(lines)
  const c = contextOf(blocks, n)
  const bases = lines.map((l) => l.base)
  const out: Block[] = []
  for (const b of blocks) {
    const text = textOf(b)
    const { cell } = b[0] as L
    const heading = !cell && headingOf(b, text, c)
    // (the letters a block has at least: a line of a few is a figure's word, but in a table a cell's, which holds a word or is kept)
    const few = heading ? 3 : cell ? 2 : 12
    const all = b.flatMap((l) => l.runs)
    if (
      kept(b[0] as L, text, c) ||
      // (a listing, set in a typewriter face: the final page's stays the original's)
      count(all.filter((r) => readFontName(r.font).fam === 'mono')) > 0.5 * count(all) ||
      letters(text) < few ||
      count(all.filter((r) => r.math)) > 0.45 * text.length
    )
      continue
    const name = heading ? nameOf(b, text) : undefined
    if (name) {
      out.push({ name, lines: b, els: [], math: [], of: [] })
      continue
    }
    const content: Unit['content'][number][] = []
    const els: El[] = []
    const math: Run[] = []
    let s = ''
    let boxed = true
    // (a formula is of the block, over a line's end too: one element, its ink a box a line)
    const row = b.flatMap((l, li) => l.runs.map(() => li))
    const formulas = new Map<number, number>()
    let [begin, done] = [0, -1]
    all.forEach((r, i) => {
      if (!r.math || i <= done) return
      const [from, to] = formulaAt(all, row, (b[row[i] as number] as L).size, i)
      // (one that has taken one before it, or a part of one, for its bracket's pair, stands for both)
      begin = from > done ? from : Math.min(from, begin)
      formulas.set(begin, to)
      done = to
    })
    for (let i = 0; i < all.length; i++) {
      if (i && row[i] !== row[i - 1]) s = /\p{L}[-‐]$/u.test(s) ? s.slice(0, -1) : `${s} `
      const last = formulas.get(i)
      if (last === undefined) {
        s += (all[i] as Run).s
        continue
      }
      math.push(...all.slice(i, last + 1))
      if (s) content.push({ t: 'text', s })
      s = ''
      const parts = b.flatMap((l, li) => {
        const own = all.slice(i, last + 1).filter((_, k) => row[i + k] === li)
        const ink = own.length && inkOf(n, l, own.filter(inked), lines, [...drawn.bars.values()])
        return own.length ? [{ src: join(own).trim(), ink }] : []
      })
      const src = parts.map((p) => p.src).join(' ')
      const ink = parts.flatMap((p) => (p.ink ? [p.ink] : []))
      boxed &&= ink.length === parts.length
      // (its bars go with it)
      for (const [k, b] of drawn.bars)
        if (ink.some((i) => b[0] >= i[1] && b[1] >= i[2] && b[2] <= i[3] && b[3] <= i[4])) drawn.texts.add(k)
      const id = String(els.length + 1)
      content.push({ t: 'el', id, kind: 'math', src } as Unit['content'][number])
      els.push([id, { kind: 'other', ink, copy: src }])
      i = last
    }
    const words = content.map((c) => (c.t === 'text' ? c.s : '')).join('') + s
    const white = all.filter((r) => inked(r) && r.fill === '#ffffff')
    if (
      !boxed ||
      letters(words) < few ||
      (cell && !saysWord(words)) ||
      b.some((l) => lines.some((m) => levels(l, m) || (!b.includes(m) && lost(l, m)))) ||
      // (white letters among others stand on a dark ground of their own, a number's disc: the translation has no place on it; and a
      // white formula is lost, a crop of the page darkening what it is put on: the final page leaves its block the original's too)
      (white.length > 0 && (white.length < all.filter(inked).length || els.length > 0))
    )
      continue
    if (s) content.push({ t: 'text', s })
    // (a line alone at the page's head or foot; the first page's notes; a small text or a narrow one, a table's or a figure's)
    const { base: at, size } = b[0] as L
    const small = size < 0.93 * c.body
    const narrow = b.every((l) => l.x1 - l.x0 < 20 * l.size)
    const end = b.length === 1 && (at > Math.max(...bases) - 1 || at < Math.min(...bases) + 1)
    const of = cell ? ['cell'] : end ? ['inkheads'] : []
    if (!cell && n === 1 && small && !heading && at < 0.35 * Math.max(...bases) && !CAPTION.test(text.trim()))
      of.push('author')
    if (!cell && b.length < 5 && (small || narrow) && !heading && !CAPTION.test(text.trim())) of.push('cell', 'figure')
    // (a title too long for a heading's line, by its size)
    const kind = heading || (size > 1.15 * c.body && b.length <= 3) ? 'heading' : 'para'
    out.push({ unit: { id: unitId(kind, content), kind, content } as Unit, lines: b, els, math, of })
  }
  listed(out).forEach((is, i) => {
    if (is) out[i]?.of.push('reference')
  })
  return { blocks: out, lines, gone: drawn.texts }
}

/** the blocks as a part: each a member of its own flow, its style read off its runs, no room but its own lines' */
export function partOf(page: number, blocks: Block[], all: L[]): Part {
  const fonts = new Map<string, number>()
  for (const l of all) for (const r of l.runs) if (r.font) fonts.set(r.font, (fonts.get(r.font) ?? 0) + count([r]))
  // (the middle of the page's text: a line alone is centred where it stands about it)
  const middle = (Math.min(...all.map((l) => l.x0)) + Math.max(...all.map((l) => l.x1))) / 2
  const flows = blocks.map((b, ord): Placed[] => {
    const { lines, els } = b
    const size = median(
      lines.map((l) => l.size),
      10,
    )
    const lead = median(
      lines
        .slice(1)
        .map((l, i) => (lines[i] as L).base - l.base)
        .filter((p) => p > 0.7 * size),
      1.2 * size,
    )
    const m0 = Math.min(...lines.map((l) => l.x0)),
      m1 = Math.max(...lines.map((l) => l.x1))
    const design =
      most(
        lines.flatMap((l) => l.runs).filter((r) => !r.math),
        (r) => r.font,
      ) ?? ''
    const face = readFontName(design)
    // (the colour the most of its characters have)
    const colour = most(lines.flatMap((l) => l.runs).filter(inked), (r) => r.fill)
    const fill = Number.parseInt(colour?.slice(1) ?? '0', 16)
    const centred =
      lines.length <= 3 &&
      lines.every((l) => Math.abs((l.x0 + l.x1) / 2 - (m0 + m1) / 2) < 3) &&
      (lines.length === 1 ? Math.abs((m0 + m1) / 2 - middle) < 3 : lines.some((l) => l.x0 - m0 > 5))
    const style: Placed['style'] = {
      role: face.fam === 'math' ? 'serif' : face.fam,
      size,
      ...(face.bold ? { bold: 1 as const } : {}),
      ...(face.italic ? { slant: 1 as const } : {}),
      ...(design ? { design } : {}),
      ...(fill ? { fill } : {}),
    }
    // (a name's room is its column's: the lines right under it that it stands over, the text it heads)
    const head = lines[0] as L
    const under =
      'name' in b
        ? all.filter((l) => l.base < head.base && head.base - l.base < 4 * size && l.x0 < m1 && l.x1 > m0)
        : []
    // (a cell's is to the next one of its row, a column's gap before it, or to the table's end)
    const box = round(lines.map((l) => l.ink))
    const next = all.filter((l) => head.cell && l.x0 > m1 && l.ink[1] < box[3] && l.ink[3] > box[1])
    const end = head.cell ? Math.min(head.cell[2], ...next.map((l) => l.x0 - COLUMN * size)) : m1
    const c0 = Math.min(m0, ...under.map((l) => l.x0)),
      c1 = Math.max(m1, end, ...under.map((l) => l.x1))
    const plain = textOf(lines).trim()
    return [
      {
        ord,
        ...('name' in b
          ? {
              kind: 'name' as const,
              text: { name: b.name, ...(/\p{Ll}/u.test(plain) ? {} : { caps: 1 as const }) },
              plain,
              align: centred ? ('c' as const) : ('l' as const),
            }
          : {
              // (the page's rhythm is its body text's: what may be none has no say in it)
              kind: b.of.length && b.unit.kind === 'para' ? 'inkorphan' : b.unit.kind,
              text: b.unit.id,
              align:
                lines.length === 1
                  ? b.unit.kind === 'heading' && centred
                    ? ('c' as const)
                    : ('l' as const)
                  : centred
                    ? ('c' as const)
                    : ('j' as const),
            }),
        lead,
        style,
        lines: lines.map((l) => [
          page,
          0,
          l.x0,
          l.x1,
          l.base,
          l.base + 0.72 * l.size,
          l.base - 0.22 * l.size,
          c0,
          c1,
          0,
          l.size,
        ]),
        ...(els.length ? { els } : {}),
        room: { below: 0, side: [c0, c1] },
        read: ['style', 'lead', 'measure', 'align'],
      },
    ]
  })
  return {
    format: 1,
    page,
    paper: { faces: { fonts: [...fonts].sort((a, b) => b[1] - a[1]) }, bases: 1 },
    flows,
  }
}
