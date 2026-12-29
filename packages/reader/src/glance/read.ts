// The glance's page read (prototype, behind Host.glance; docs/route notes in the PR): the glyphs of arXiv's page as PDF.js drew
// them (glyphs.ts), in the page's own order, cut into words, lines and blocks, each block a unit of the page's own
// (its formulas' runs its elements, their ink cut from the page), placed as a part states a member, so that the reader's own
// typesetter lays it. No TeX, no layer: what a cold open can show before its prepare ends. Each rule is measured on the third
// sample's 57 pages against their final pages; a block the rules doubt stays the original's.
import { type Part, type Piece, type Placed, type Unit, unitId } from '@readarxiv/format'
import { isLetterOrDigit, NAME_ENGLISH, type NameKey, opensAfter, sentenceCuts, wordBreak } from '@readarxiv/text'
import type { OPS, PDFPageProxy } from 'pdfjs-dist'
import { type Box, type Glyph, glyphsOf } from './glyphs.ts'

/** a run: a word, a number, a sign or a blank, in one face and size on one baseline, `at` the glyph of each of its characters (a
 *  blank's none). A script, set smaller than its line, is of mathematics too */
type Run = Glyph & { at: Glyph[] }
/** `held`: what stands between two parts of one paragraph and stays the page's, a display's rows as one line (Line's KEPT) */
export type L = { runs: Run[]; x0: number; x1: number; base: number; size: number; ink: Box; held?: true }
type Ink = [page: number, x0: number, y0: number, x1: number, y1: number, base: number]
type El = [string, { kind: 'other' | 'display'; ink: Ink[]; copy?: string; keep?: 1 }]
type Label = NonNullable<Placed['label']>
/** a block of the page: a unit of its own, asked of the host; or a name (a heading that is one of babel's names: set in the
 *  target's own word for it by the typesetter, as the final page sets it, and never asked). `of`: the kinds of the final page's
 *  units it may be, where the reader's settings leave one of them the original's (compose/classes.ts); none, prose. `math`:
 *  the runs its formulas are of. `lines`: in the text's order, in as many columns as it runs through, what is held between them
 *  among them. `base`: a run in the face and colour the most of it is set in, what is set otherwise a span of its unit
 *  (`spans`, as a part states them). `label`: what stands before its text and is no part of it, its number or its mark, with
 *  its place. `title`: it is set in the line its paragraph, the next block, begins on */
export type Block = {
  lines: L[]
  els: El[]
  spans: NonNullable<Placed['spans']>
  base: Run
  math: Run[]
  of: string[]
  label?: { line: L; is: Label } | undefined
  title?: boolean | undefined
} & ({ unit: Unit } | { name: NameKey })

/** the one box round these */
const round = (all: readonly Box[]) =>
  all.reduce<Box>(
    (b, c) => [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])],
    [Infinity, Infinity, -Infinity, -Infinity],
  )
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
/** the lines of a block's own text, none held */
export const textLines = (b: readonly L[]) => b.filter((l) => !l.held)
/** how a run is set: its face's kind, weight and slant, and its colour */
const lookOf = (r: Run) => `${r.fam} ${r.bold} ${r.italic} ${r.fill}`
const median = (v: number[], d: number) =>
  v.length ? (v.sort((a, b) => a - b)[Math.floor(v.length / 2)] as number) : d
const join = (rs: Run[]) => rs.map((r) => r.s).join('')
const textOf = (b: L[]) => b.map((l) => join(l.runs)).join(' ')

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
/** the page's lines, in the order it was drawn in (TeX's own: a column after the one before it, a script beside its base),
 *  upright text alone. A run goes on with the line before it while its baseline is in the ink of one of that line's runs, or
 *  one of theirs in its ink (a large bracket, a sum or a root is set from its top), a twentieth of a size aside, a tenth where
 *  one of the two is mathematics, a function's name too (a minus is thin: the index of U′₋ hangs clear of its letter by a
 *  twentieth and more; the numbers of a figure's axis stand as close, and are lines of their own), and it stands no further
 *  right than a word's gap; nothing is sorted, so what the page keeps apart stays apart */
function linesOf(glyphs: Glyph[]): L[] {
  const stands = (p: Run, q: Run) => {
    const by = ([p, q].some((r) => r.math || NAME.test(r.s)) ? 0.1 : 0.05) * q.size
    return p.base > Math.min(q.base, q.ink[1]) - by && p.base < Math.max(q.base, q.ink[3]) + by
  }
  const runs = cut(glyphs, (b, g) => {
    const p = b[b.length - 1] as Glyph
    const gap = (g.x0 - p.x1) / p.size
    const face = g.font === p.font && g.fill === p.fill && g.math === p.math && Math.abs(g.size - p.size) < 0.01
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
  }).map(lineOf)
  // (a line printed again where it stands, a figure drawn twice for its weight: read once)
  const seen = new Set<string>()
  return lines.filter((l) => {
    const at = `${l.x0.toFixed(1)} ${l.base.toFixed(1)} ${textOf([l])}`
    return !seen.has(at) && seen.add(at)
  })
}

/** whether a line has a word of prose: a display's has none, nor a piece of one (a sum, a level of a fraction) */
const worded = (l: L) => l.runs.some((r) => !r.math && /\p{L}{2}/u.test(r.s))
/** whether a block is as wide as a text's: a table's cell or a figure's words are not */
const prose = (b: readonly L[]) => b.some((l) => l.x1 - l.x0 >= 20 * l.size)
/** whether a line stands under the one before it, of its size */
const below = (last: L, l: L) =>
  Math.abs(last.size - l.size) < 0.13 * l.size && Math.min(last.x1, l.x1) > Math.max(last.x0, l.x0)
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
// of prose and a stop, and a block with one that is still not whole stays the original's
/** a function's name; a word of prose, any other; a sign, which stands between two parts of a formula; a letter or a sign no
 *  text face sets, a formula's wherever it is (<, =, >, ≤ and ≥ by the codes a symbol font of an office's has for them too) */
const NAME = /^(ln|[Tt]r|Re|Im|Pr|log|exp|max|min|sup|inf|lim|sin|cos|tanh?|det|dim|ker|deg|arg|diag|mod|Var|Cov)$/
const WORD = /^\p{L}[\p{L}\p{M}'’-]/u
const MARK = /^([^\P{Sm}|~∥∞∗⋆⊤⊥∅∇∂∆↑↓]|[·*/\uf03c-\uf03e\uf0a3\uf0b3])$/u
const SIGN = /[^\P{Sm}+<=>|~]|[\u0370-\u03ff\u{1d400}-\u{1d7ff}¯˙\p{Co}]/u
/** a name's letter after its accent, which a text face sets apart (Poincar´e, Mu˜noz): one letter alone under a hat or a tilde
 *  is a formula's */
const ACCENTED = /^([´`¨ˇ˝¸˛˘˚]|[ˆ˜¯˙]\p{L})\p{L}/u

/** a text's brackets that have no other of their pair, the closing ones before the opening ones */
function lone(t: string): string {
  const less = t.replace(/[^()[\]{}]|[([{][)\]}]/g, '')
  return less === t ? t : lone(less)
}
const whole = (src: string) =>
  !lone(src) && (src.length === 1 || !(MARK.test(src.slice(-1)) || /^[=×·/∈→]/.test(src)) || /\d[×+]$/.test(src))
/** whether run r is set back over the run before it: a letter under its hat, the lower of two indices, a fraction's lower level */
const setBack = (p: Run, r: Run) =>
  p.x1 - r.x0 > 0.25 * r.size && /[\p{L}\d(]/u.test(r.s) && !ACCENTED.test(p.s.slice(-1) + r.s)
/** the formula run i of a line is of, by its first run and its last: it goes on to the next run of mathematics where no letter
 *  stands between, then takes the run at either side while that is its own */
function formulaAt({ runs, size }: L, i: number): [from: number, to: number] {
  let [from, to] = [i, i]
  const small = (r: Run) => r.size < 0.8 * size
  const word = (r?: Run) => r !== undefined && !r.math && WORD.test(r.s) && !NAME.test(r.s)
  for (;;) {
    const src = join(runs.slice(from, to + 1)).trim()
    const far = runs.findIndex((r, j) => j > to && r.math)
    const after = runs.slice(to + 1).filter(inked)
    const before = runs.slice(0, from).filter(inked).reverse()
    // (a function's name; what closes its bracket; a sign, and what is past one, but no word; what touches it; its script, or its script's letter)
    const own = ([r, past]: Run[], e: Run, closes: RegExp, at: RegExp) => {
      if (!r) return false
      const gap = (p: Run, q: Run) => (Math.max(p.x0, q.x0) - Math.min(p.x1, q.x1)) / size
      const near = gap(r, e) < 0.12
      // (a word is its own where the script is under it: MoS₂; one raised at a word is a note's mark, mostly)
      if (word(r)) return r.x0 < e.x0 && near && small(e) && e.base < r.base - 0.03 * size
      if (NAME.test(r.s) || closes.test(lone(src))) return true
      if (MARK.test(r.s)) return !past || !word(past) || (near && gap(r, past) > 0.12)
      if (!at.test(r.s)) return false
      // (a number is its own past its comma, (0, 1); a script is of the letter before it, a little off it too; a, A and I
      // alone past a sign or a raised mark are words)
      const [left, right] = r.x0 < e.x0 ? [r, e] : [e, r]
      if (/^[aAI]$/.test(r.s) && (r === left ? !near && !small(e) : small(e))) return false
      const listed = /,$/.test(e.s) && /^\d/.test(r.s)
      return near || listed || MARK.test(e.s) || (gap(r, e) < 0.25 && small(right) && !small(left))
    }
    const [s, e] = [runs[from] as Run, runs[to] as Run]
    if (far > 0 && far - to <= 6 && !/\p{L}/u.test(join(runs.slice(to + 1, far)))) to = far
    else if (own(after, e, /[([{]$/, /^[\p{L}\d([{|]/u)) to = runs.indexOf(after[0] as Run)
    else if (own(before, s, /^[)\]}]/, /^[\p{L}\d)\]|]/u)) from = runs.indexOf(before[0] as Run)
    else return [from, to]
  }
}
const formulas = new WeakMap<L, Map<number, number>>()
/** the formulas of a line, each by its first run and its last (one that has taken one before it, or a part of one, for its
 *  bracket's pair, stands for both) */
function formulasOf(l: L): Map<number, number> {
  const had = formulas.get(l)
  if (had) return had
  const at = new Map<number, number>()
  formulas.set(l, at)
  let [begin, end] = [0, -1]
  l.runs.forEach((r, i) => {
    if (!r.math || i <= end) return
    const [from, to] = formulaAt(l, i)
    begin = from > end ? from : Math.min(from, begin)
    at.set(begin, to)
    end = to
  })
  return at
}
/** the letters of a line that are of none of its formulas */
const lettersBeside = (l: L) => {
  const at = [...formulasOf(l)]
  return letters(join(l.runs.filter((_, i) => !at.some(([from, to]) => i >= from && i <= to))))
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

/** whether a block may be a table's cell or a figure's words, by its few lines, small or narrow */
const cell = (b: readonly L[], c: Ctx) => b.length < 5 && ((b[0] as L).size < 0.93 * c.body || !prose(b))

/** a paragraph or a part of one as the page's lines give it: a heading; what stays the original's (`still`: `display`, a
 *  formula's line, its number, its limits); `parts`: what it was joined of, each read by itself where the whole cannot be */
type Passage = Pick<Block, 'lines' | 'label' | 'title'> & {
  heading: boolean
  still: boolean
  display: boolean
  /** how the most of it is set: a paragraph goes on in the same */
  key: string
  parts?: Passage[]
}
/** a thing the page draws, one of its lines (`of`: the passage it was read in) or a shape (`step`: glyphs.ts), and its place: a
 *  line's from its baseline up, to its top where that is over its letters. `columns`: those of the page's text it stands in */
export type Thing = { box: Box; columns: number[]; line?: L; of?: Passage; step?: number }
/** all a page draws, from the top down by where each thing ends, and its text's columns, from the left: as wide as the
 *  paragraphs that stand side by side, one across two of them in none of its own */
function thingsOf(all: Passage[], shapes: ReadonlyMap<number, Box>, body: number): { things: Thing[]; columns: Box[] } {
  const placed = (l: L): Box => [l.x0, l.base, l.x1, Math.max(l.base, l.ink[3] - 0.8 * l.size)]
  /** the columns something stands in: by more than what hangs over an edge */
  const within = (b: Box) => columns.flatMap((col, i) => (between(b, col)[0] < -2 ? [i] : []))
  let columns: Box[] = []
  const texts = all.filter((p) => !p.still && prose(p.lines) && (p.lines[0] as L).size > 0.93 * body)
  const boxes = texts.map((p) => round(p.lines.map(placed)))
  for (const text of boxes.sort((a, b) => a[2] - a[0] - b[2] + b[0])) {
    const [at, more] = within(text)
    if (more === undefined) columns = [...columns.filter((_, i) => i !== at), round([text, columns[at ?? -1] ?? text])]
  }
  // (a line alone tells none)
  const held = texts.flatMap((p) => p.lines.flatMap((l) => within(placed(l))))
  columns = columns.filter((_, i) => held.indexOf(i) < held.lastIndexOf(i)).sort((a, b) => a[0] - b[0])
  const things: Thing[] = [
    ...all.flatMap((of) => of.lines.map((line) => ({ box: placed(line), columns: within(placed(line)), line, of }))),
    ...[...shapes].map(([step, box]) => ({ box, columns: within(box), step })),
  ]
  return { things: things.sort((a, b) => b.box[1] - a.box[1]), columns }
}
/** a line of some of l's runs, the blanks at its ends aside */
function lineWith(l: L, runs: Run[]): L | undefined {
  const own = runs.slice(runs.findIndex(inked), runs.findLastIndex(inked) + 1)
  const [first, last] = [own[0], own[own.length - 1]]
  if (!runs.some(inked) || !first || !last) return undefined
  const words = own.filter((r) => !r.math)
  const size = most(words, (r) => r.size) ?? l.size
  return { ...l, runs: own, x0: first.x0, x1: last.x1, size, ink: round(own.filter(inked).map((r) => r.ink)) }
}
const styleOf = (r: Run, size: number): Placed['style'] => {
  const fill = Number.parseInt(r.fill.slice(1), 16)
  return {
    role: r.fam === 'math' ? 'serif' : r.fam,
    size,
    ...(r.bold ? { bold: 1 as const } : {}),
    ...(r.italic ? { slant: 1 as const } : {}),
    ...(r.font ? { design: r.font } : {}),
    ...(fill ? { fill } : {}),
  }
}
/** a name with its number, a float's or a statement's, told by its shape and no word of it: a capital's word and a number, with
 *  a stop, a colon or a bar after them, or before what opens a sentence; an item's number or its mark */
const NAMED = /^(\p{Lu}\p{L}+(?:\.|(?=\s)))(\s*)([A-Z]?\.?\d[\d.]*?|[IVXL]+)(\s?[.:|](?=\s)|(?=\s+[^\p{Ll}\s]))/u
const ITEM = /^([^\p{L}\p{N}\s]+|[([]?(\d[\d.]*|\p{L}|[ivx]+)[\].):]+|(\p{Lu}|\d+)\.\d[\d.]*)$/u
const LETTER = /^\p{Lu}(\.\d[\d.]*)?$/u
/** the label of these runs, which hold nothing else: its name, its number and its stop, each with its ink, or the number or
 *  the mark they are */
function labelOf(page: number, l: L, heading: boolean, m: RegExpExecArray | null): Label {
  const { runs } = l
  const at = runs.flatMap((r) => (r.at.length ? r.at : [undefined]))
  const inkOf = (from: number, to: number): Ink => [
    page,
    ...round(at.slice(from, to).flatMap((g) => (g ? [g.ink] : []))),
    l.base,
  ]
  const text = join(runs)
  let from = 0
  const part = (s = ''): [string, Ink] | undefined => {
    const x = s ? ([s, inkOf(from, from + s.length)] as [string, Ink]) : undefined
    from += s.length
    return x
  }
  const name = m ? part(m[1]) : undefined
  if (m) part(m[2])
  const num = part(m ? m[3] : text)
  const punct = m ? part(m[4]) : undefined
  // (babel's two floats, which the typesetter names in the target)
  const float = (['figure', 'table'] as const).find((k) => m?.[1]?.toLowerCase() === NAME_ENGLISH[k].toLowerCase())
  return {
    kind: float ? 'float' : m || heading ? 'head' : 'number',
    ink: inkOf(0, text.length),
    style: styleOf(runs.find(inked) as Run, l.size),
    ...(name ? { name } : {}),
    ...(num ? { num } : {}),
    ...(punct ? { punct } : {}),
    line: 0,
    ...(float ? { float } : {}),
  }
}
/** the stop a display ends in, before its number */
const ENDED = /([.!?])\s*(?:\([\w.]+\))?$/
/** whether text b goes on with a sentence text a leaves open: the final page's own cutter ends none between them */
const goesOn = (a: string, b: string) => {
  const before = a.slice(-400).trimEnd()
  return !sentenceCuts(`${before} ${b.slice(0, 200)}`).includes(before.length + 1)
}
/** the page's blocks as passages, a line that holds the end of one and the start of another cut in two (`lines` too):
 *  - a label is no part of the text it stands before: a name and its number, a heading's number, an item's (no word, and the
 *    widest blank of its line after it);
 *  - a title set in its paragraph's first line, in a face of its own, after which a sentence opens, is a heading of its own;
 *  - a paragraph goes on past what stands between its lines, a display or a column's end (`turns`): its next lines are those
 *    next set as it is, where its sentence goes on into them and the page draws nothing else between.
 *  What the page sets apart, by a face, a blank or a colon of its own, begins something whatever stands before it; a name and a
 *  number set as the text is, with a stop, are a label only where no sentence goes on into them ("shown in | Table 1. The ...") */
function passagesOf(
  blocks: L[][],
  lines: L[],
  page: number,
  c: Ctx,
  shapes: ReadonlyMap<number, Box> | null,
): { passages: Passage[]; lines: L[]; things: Thing[] | null } {
  const cutUp = new Map<L, L[]>()
  const cutAt = (l: L, k: number): [L | undefined, L | undefined] => {
    const [a, b] = [lineWith(l, l.runs.slice(0, k)), lineWith(l, l.runs.slice(k))]
    const root = [...cutUp].find(([, parts]) => parts.includes(l))
    const parts = [a, b].filter((x) => x !== undefined)
    if (root) root[1].splice(root[1].indexOf(l), 1, ...parts)
    else cutUp.set(l, parts)
    return [a, b]
  }
  const keyOf = (b: L[]) => {
    const look = most(
      b.flatMap((l) => l.runs).filter((r) => !r.math),
      lookOf,
    )
    return `${Math.round((b[0] as L).size * 4)} ${look}`
  }
  const read = (b: L[]): Passage => {
    const text = textOf(b)
    const heading = headingOf(b, text, c)
    const all = b.flatMap((l) => l.runs)
    const still =
      kept(b[0] as L, text, c) ||
      // (a listing, set in a typewriter face: the final page's stays the original's)
      count(all.filter((r) => r.fam === 'mono')) > 0.5 * count(all) ||
      (letters(text) < 12 && !heading) ||
      count(all.filter((r) => r.math)) > 0.45 * text.length
    const beside = b.reduce((n, l) => n + lettersBeside(l), 0)
    const display = !heading && (!b.some(worded) || (all.some((r) => r.math) && beside < 12))
    return { lines: b, heading, still, display, key: keyOf(b) }
  }
  /** what passage p begins with cut from it, its label and its title; `apart`: the page sets it apart */
  const opened = (p: Passage): { ps: Passage[]; apart: boolean } => {
    const { heading } = p
    const own = { ...p }
    let apart = false
    const head = p.lines[0] as L
    const blank = head.runs.findIndex((r) => !inked(r))
    if (blank > 0) {
      const named = heading ? null : NAMED.exec(join(head.runs))
      const mark = join(head.runs.slice(0, blank))
      // (set apart by its face, or by the widest blank of its line: as wide as the page sets it, between the two beside it)
      const wide = (i: number) => (head.runs[i + 1]?.x0 ?? 0) - (head.runs[i - 1]?.x1 ?? 0)
      const faced = (k: number, asked = inked) => {
        const next = head.runs.slice(k).find((r) => inked(r) && !r.math)
        return !!next && head.runs.slice(0, k).every((r) => !asked(r) || lookOf(r) !== lookOf(next))
      }
      // (a name and its number tell their face: the stop after them may be set as the text is)
      const lettered = (r: Run) => isLetterOrDigit(r.s)
      const item = () =>
        faced(blank) || head.runs.every((r, i) => inked(r) || i === blank || wide(i) < 0.9 * wide(blank))
      const number = heading
        ? HEAD_NUM.test(textOf(p.lines)) || (LETTER.test(mark) && item())
        : ITEM.test(mark) && item()
      let k = number ? blank : 0
      if (named) for (let n = 0; n < named[0].length; k++) n += (head.runs[k] as Run).s.length
      apart = number || (k > 0 && (faced(k, lettered) || named?.[4]?.trim() === ':'))
      const [at, rest] = k && (apart || named?.[4] === '.') ? cutAt(head, k) : []
      if (at && rest) {
        own.label = { line: at, is: labelOf(page, at, heading, named) }
        own.lines = [rest, ...p.lines.slice(1)]
      }
    }
    if (heading || !prose(p.lines)) return { ps: [own], apart }
    const runs = own.lines.flatMap((l) => l.runs.filter((r) => isLetterOrDigit(r.s) && !r.math))
    const base = most(runs, lookOf)
    const look = runs[0] && lookOf(runs[0])
    const past = runs.find((r) => lookOf(r) !== look)
    if (look === base || !past) return { ps: [own], apart }
    const i = own.lines.findIndex((l) => l.runs.includes(past))
    const l = own.lines[i] as L
    // (what the face of its own ends with goes with it: a stop, not the bracket after it)
    const k = l.runs.slice(0, l.runs.indexOf(past)).findLastIndex((r) => inked(r) && lookOf(r) === look) + 1
    const t = textOf([...own.lines.slice(0, i), ...(k ? [{ ...l, runs: l.runs.slice(0, k) }] : [])]).trimEnd()
    const next = textOf([{ ...l, runs: l.runs.slice(k) }])
    if (letters(t) < 3 || opensAfter(`${t} ${next}`, t.length) === null) return { ps: [own], apart }
    const [end, rest] = k ? cutAt(l, k) : [undefined, l]
    const title = [...own.lines.slice(0, i), ...(end ? [end] : [])]
    const lines = [rest as L, ...own.lines.slice(i + 1)]
    const body = { ...own, lines, label: undefined, key: keyOf(lines) }
    return { ps: [{ ...own, lines: title, heading: true, title: true }, body], apart: true }
  }
  const open = new Map<string, Passage>()
  const passages: Passage[] = []
  const all = blocks.map(read)
  const { things, columns } = shapes ? thingsOf(all, shapes, c.body) : { things: null, columns: [] }
  /** whether line `last` ends a column of the text of p's kind and p begins the next, as wide: nothing across the two stands
   *  between, and no more of the text under the one or over the other but past such a thing */
  const turns = (last: L, p: Passage): boolean => {
    const first = p.lines[0] as L
    const alone = (l: L) => things?.find((t) => t.line === l && t.columns.length === 1)?.columns[0] ?? -1
    const [from, to] = [alone(last), alone(first)]
    const [a, b] = [columns[from], columns[to]]
    if (!things || !a || !b || to !== from + 1 || first.base <= last.base) return false
    const across = (t: Thing) => t.columns.includes(from) && t.columns.includes(to)
    // (a formula's line has no word in it, as a figure's words have: at a column's foot one of any size, at its head, where the
    // figures are, one of the text's)
    const text = ({ of, line }: Thing, least: number) =>
      of?.display
        ? line && line.size > least && line.runs.some((r) => r.math) && !worded(line)
        : of?.heading || (of?.key === p.key && prose(of.lines))
    const free = (column: number, on: Thing[], least: number) => {
      const next = on.find((t) => across(t) || (t.columns.includes(column) && text(t, least)))
      return !next || across(next)
    }
    return (
      Math.abs(a[2] - a[0] - b[2] + b[0]) < last.size &&
      !things.some((t) => across(t) && t.box[1] > last.base && t.box[3] < first.base) &&
      free(
        from,
        things.filter((t) => t.box[3] < last.base),
        0,
      ) &&
      free(to, things.filter((t) => t.box[1] > first.base).reverse(), 0.93 * c.body)
    )
  }
  /** whether passage o goes on into p: with what is held between them */
  const joined = (o: Passage, p: Passage): boolean => {
    const first = p.lines[0] as L
    const last = o.lines.at(-1) as L
    const both = [...o.lines, ...p.lines]
    const unended = (stop = '') => goesOn(textOf(textLines(o.lines)) + stop, textOf(p.lines))
    if (!things || cell(both, c) || !unended()) return false
    const [left, , right] = round(both.map((l) => l.ink))
    const amid = things.filter(
      ({ box: b, line }) =>
        b[1] < last.base && b[1] > first.base && b[0] < right && b[2] > left && !both.includes(line as L),
    )
    // (as they were drawn: a formula's stop is its last sign, its number after it)
    const held = lines.filter((l) => amid.some((t) => t.line === l))
    const ink = round(held.map((l) => l.ink))
    // (a rule or a picture between the two is of neither, but for a bar, by its middle, at the formula's letters or a line's own)
    const near = ({ box: [x0, y0, x1, y1] }: Thing) =>
      [ink, last.ink, first.ink].some((i) => between([x0, (y0 + y1) / 2, x1, (y0 + y1) / 2], i)[1] < 0.3 * last.size)
    const clear = held.some((l) => l.runs.some((r) => r.math)) && amid.every((t) => (t.of ? t.of.display : near(t)))
    // (a paragraph's first line is set in, one gone on with is on its edge)
    const edge = first.x0 - Math.min(...(held.length ? both : p.lines).map((l) => l.x0))
    // (a display that ends in a stop ends the sentence it stands in)
    const ended = !unended(ENDED.exec(textOf(held).trimEnd())?.[1])
    if (edge >= 0.3 * first.size || ended || !(held.length ? clear : prose(o.lines) && turns(last, p))) return false
    const [at] = held
    const runs = held.flatMap((l) => l.runs)
    o.parts = [...(o.parts ?? [{ ...o }]), p]
    o.lines = [
      ...o.lines,
      ...(at ? [{ ...at, runs, x0: ink[0], x1: ink[2], ink, held: true as const }] : []),
      ...p.lines,
    ]
    return true
  }
  for (const p of all) {
    const { ps, apart } = p.still || p.display ? { ps: [p], apart: false } : opened(p)
    if (p.heading) open.clear()
    const o = p.display || apart ? undefined : open.get(p.key)
    if (o && joined(o, p)) {
      for (const l of p.lines) cutUp.delete(l)
      continue
    }
    passages.push(...ps)
    const last = ps.at(-1) as Passage
    // (what has a name of its own stands outside the text, which goes on past it, unless its own sentence is open)
    const aside = last.label?.is.name && ENDED.test(textOf(last.lines).trimEnd())
    if (!last.still && !last.display && !aside) open.set(last.key, last)
  }
  return { passages, lines: lines.flatMap((l) => cutUp.get(l) ?? [l]), things }
}

/** the ink of a formula of line l, its runs from one to another, and of the page's `bars` over them and under them, nearest
 *  first: one box, as wide as the room the final page gives it (El.ink: from where a glyph begins to where the next would),
 *  but never past half way to another's ink; it is cut by it, and so its measure's own error higher (glyphs.ts inkOf). None
 *  where another's ink stands in it: they are set over one another, and no box is the formula's alone */
function inkOf(page: number, l: L, from: number, to: number, lines: L[], bars: Box[]): Ink | undefined {
  const own = l.runs.slice(from, to + 1).filter(inked)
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
 *  and no fewer than two; a piece, where an entry is on both its
 *  sides. A heading parts one side from the other, and the page's head and foot are no block of either */
function listed(blocks: Block[]): boolean[] {
  // (a title in its paragraph's line is that one's)
  const titled = (i: number) => (blocks[i - 1]?.title ? (blocks[i - 1] as Block).lines : [])
  const entry = blocks.map(({ lines }, i) => {
    const t = textOf([...titled(i), ...lines]).replace(CITED, '')
    return /\b(1[89]|20)\d\d/.test(t) && (t.match(/[.,:;\d]/g)?.length ?? 0) > 0.06 * t.length
  })
  const parts: { named: boolean; at: number[] }[] = [{ named: false, at: [] }]
  blocks.forEach((b, i) => {
    if (b.of.includes('inkheads') || b.title) return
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
  return blocks.map((b, i) => is.has(b.title ? i + 1 : i))
}
/** the page's blocks as units: each block's text, its formula runs (with what stands between two of them) its elements,
 *  numbered within the block (a unit's id is of its kind and content: two blocks of the same words share an answer, and its
 *  elements); a number, a formula's line, a figure's word (under 12 letters, no heading), a display, a block with a formula
 *  not read whole and the first page's front matter stay the original's. A heading that is a name alone ("Abstract",
 *  "References") is no unit: a translator given the one word answers with any sense of it (zh: the adjective, "not concrete",
 *  on 29 of the third sample's 57 pages), where the final page sets the target's name for it; so does the glance (partOf). A
 *  heading with its number ("1 Introduction") is a unit, as on the final page. `gone`: the steps of the page's list it is
 *  painted again without (glyphs.ts `bareOf`), its words and its formulas' bars */
export function blocksOfPage(
  page: PDFPageProxy,
  ops: typeof OPS,
  layers: Parameters<typeof glyphsOf>[2],
): {
  blocks: Block[]
  lines: L[]
  gone: ReadonlySet<number>
  things?: Thing[] | null
  lacks?: 'list' | 'face'
} {
  const drawn = glyphsOf(page, ops, layers)
  if (typeof drawn === 'string') return { blocks: [], lines: [], gone: new Set(), lacks: drawn }
  const n = page.pageNumber
  const read = linesOf(drawn.glyphs)
  const cuts = blocksOf(read)
  const c = contextOf(cuts, n)
  const { passages, lines, things } = passagesOf(cuts, read, n, c, drawn.shapes)
  const written = textOf(lines)
  const bases = lines.map((l) => l.base)
  const out: Block[] = []
  const blockOf = ({ lines: b, label, title, heading, still }: Passage): Block | undefined => {
    if (still) return undefined
    const own = textLines(b)
    const text = textOf(own)
    const all = own.flatMap((l) => l.runs)
    const plain = all.filter((r) => !r.math)
    const look = most(plain, lookOf)
    const based = plain.filter((r) => lookOf(r) === look)
    const font = most(based, (r) => r.font)
    const base = { ...(based.find((r) => r.font === font) ?? (all[0] as Run)) }
    const name = heading ? nameOf(b, text) : undefined
    const had = { lines: b, label, title, base }
    if (name) return { ...had, name, els: [], spans: [], math: [], of: [] }
    /** the unit's pieces, each text with how it is set (a blank and a formula: as what stands on both sides of it) */
    const bits: { p: Piece; look?: string | undefined }[] = []
    let words = ''
    const put = (s: string, look?: string) => {
      const last = bits[bits.length - 1]
      words += s
      if (last?.p.t === 'text' && last.look === look) last.p.s += s
      else bits.push({ p: { t: 'text', s }, look })
    }
    const els: El[] = []
    const math: Run[] = []
    let boxed = true
    // (the formulas' sources, the two halves of one the page breaks at a line's end as one; the line one ended last)
    const srcs: string[] = []
    let ended = Number.NaN
    b.forEach((l, li) => {
      const id = String(els.length + 1)
      if (l.held) {
        const src = join(l.runs).trim().slice(0, 200)
        bits.push({ p: { t: 'el', id, kind: 'display', src } })
        els.push([id, { kind: 'display', ink: [[n, ...l.ink, l.base]], copy: src, keep: 1 }])
        put(' ')
        return
      }
      const at = formulasOf(l)
      for (let i = 0; i < l.runs.length; i++) {
        const last = at.get(i)
        const r = l.runs[i] as Run
        if (last === undefined) {
          put(r.s, inked(r) ? lookOf(r) : undefined)
          continue
        }
        const src = join(l.runs.slice(i, last + 1)).trim()
        math.push(...l.runs.slice(i, last + 1))
        // (nor is it whole where the page's bars are not told)
        const ink = drawn.bars ? inkOf(n, l, i, last, lines, [...drawn.bars.values()]) : undefined
        boxed &&= ink !== undefined
        // (its bars go with it)
        for (const [k, b] of drawn.bars ?? [])
          if (ink && b[0] >= ink[1] && b[1] >= ink[2] && b[2] <= ink[3] && b[3] <= ink[4]) drawn.texts.add(k)
        const id = String(els.length + 1)
        bits.push({ p: { t: 'el', id, kind: 'math', src } })
        els.push([id, { kind: 'other', ink: ink ? [ink] : [], copy: src }])
        const goesOn = ended === li - 1 && !l.runs.slice(0, i).some(inked)
        srcs.push(goesOn ? `${srcs.pop()} ${src}` : src)
        if (!l.runs.slice(last + 1).some(inked)) ended = li
        i = last
      }
      const next = b[li + 1]
      if (!next) return
      const text = bits[bits.length - 1]?.p
      // (the last word alone is read: the text before it grows with every line)
      const end = /[-‐]/.test(words.at(-1) ?? '') ? words.slice(words.lastIndexOf(' ') + 1) : ''
      const [, start = '', before = ''] = /^(\S*?)(\p{L}+)[-‐]$/u.exec(end) ?? []
      if (!before || text?.t !== 'text') {
        put(' ')
        return
      }
      const [, word = '', rest = ''] = /^(\p{L}*)(\S*)/u.exec(join(next.runs)) ?? []
      const first = !isLetterOrDigit(start)
      const whole = { before, after: word, first, own: /[-‐]/.test(rest), source: written }
      if (wordBreak(whole) === 'drop') text.s = text.s.slice(0, -1)
    })
    const white = all.filter((r) => inked(r) && r.fill === '#ffffff')
    // (among words of another colour one that white does not show, at anything the page draws: what it stands on is not told)
    const grounded = (r: Run) =>
      inked(r) &&
      r.fill !== base.fill &&
      !legible(styleOf(r, 0).fill) &&
      (!things || things.some((t) => !t.line && Math.max(...between(t.box, r.ink)) < 0))
    if (
      !boxed ||
      letters(words) < (heading || label?.is.name ? 3 : 12) ||
      !srcs.every(whole) ||
      own.some((l) => lines.some((m) => levels(l, m) || (!b.includes(m) && lost(l, m)))) ||
      // (letters among others on a ground of their own, a number's disc, a word marked: the translation has no place on it; and a
      // white formula is lost, a crop of the page darkening what it is put on: the final page leaves its block the original's too)
      (white.length > 0 && (white.length < all.filter(inked).length || els.length > 0)) ||
      all.some(grounded)
    )
      return undefined
    // (a line alone at the page's head or foot; the first page's notes; a small text or a narrow one, a table's or a figure's)
    const { base: at, size } = b[0] as L
    const small = size < 0.93 * c.body
    const end = b.length === 1 && !title && (at > Math.max(...bases) - 1 || at < Math.min(...bases) + 1)
    const of = end ? ['inkheads'] : []
    const caption = !!label?.is.name || CAPTION.test(text.trim())
    if (n === 1 && small && !heading && at < 0.35 * Math.max(...bases) && !caption) of.push('author')
    if (cell(b, c) && !heading && !caption) of.push('cell', 'figure')
    // (a title too long for a heading's line, by its size)
    const kind = heading || (size > 1.15 * c.body && b.length <= 3) ? 'heading' : 'para'
    const { content, spans } = spanned(bits, look, base, plain, els.length)
    return { ...had, unit: { id: unitId(kind, content), kind, content }, els, spans, math, of }
  }
  for (const p of passages) {
    const one = blockOf(p)
    const made = one ? [one] : (p.parts ?? []).flatMap((q) => blockOf(q) ?? [])
    // (a title is translated with the paragraph it opens, or not)
    const title = out.at(-1)?.title && out.at(-1)?.lines.at(-1)?.base === p.lines[0]?.base
    if (title && made[0]?.lines[0] !== p.lines[0]) out.pop()
    out.push(...made)
  }
  listed(out).forEach((is, i) => {
    if (is) out[i]?.of.push('reference')
  })
  const stay = things?.filter((t) => t.line || !drawn.texts.has(t.step as number)) ?? null
  return { blocks: out, lines, gone: drawn.texts, things: stay }
}
/** a unit's pieces, what is set otherwise than its base (`look`, the run `base`) in a span: a stretch with a letter or a digit,
 *  a blank and a formula in it where they stand between two parts of it (`runs`: the unit's; ids go on from its `last`) */
function spanned(
  bits: { p: Piece; look?: string | undefined }[],
  look: string | undefined,
  base: Run,
  runs: Run[],
  last: number,
): { content: Piece[]; spans: Block['spans'] } {
  const spans: Block['spans'] = []
  const first = new Map<string | undefined, Run>()
  for (const r of runs) if (!first.has(lookOf(r))) first.set(lookOf(r), r)
  const near = (i: number, by: 1 | -1) => {
    while (bits[i] && bits[i]?.look === undefined) i += by
    return bits[i]?.look
  }
  const set = bits.map(({ p, look: own }, i) => ({ p, look: own ?? (near(i, -1) === near(i, 1) ? near(i, 1) : look) }))
  const content = cut(set, (b, x) => b[0]?.look === x.look).flatMap((stretch): Piece[] => {
    const ps = stretch.map((x) => x.p)
    const r = first.get(stretch[0]?.look)
    if (!r || lookOf(r) === look || !ps.some((p) => p.t === 'text' && isLetterOrDigit(p.s))) return ps
    const turned = r.fam !== base.fam || r.bold !== base.bold || r.italic !== base.italic
    const { design: _, fill = 0, ...style } = styleOf(r, base.size)
    const colour = r.fill !== base.fill ? { colour: fill } : {}
    if (!turned && !('colour' in colour)) return ps
    const id = String(last + spans.length + 1)
    spans.push([id, { ...(turned ? { style } : {}), ...colour }])
    const { bold, slant } = style
    const as = !turned ? 'colour' : bold && !base.bold ? 'bold' : slant && !base.italic ? 'italic' : 'other'
    return [{ t: 'span', id, style: r.fam === 'mono' ? 'mono' : as, content: ps }]
  })
  // (what stood in no span after all, with the text it stands in)
  return {
    content: content.reduce<Piece[]>((all, p) => {
      const last = all[all.length - 1]
      if (p.t === 'text' && last?.t === 'text') last.s += p.s
      else all.push(p)
      return all
    }, []),
    spans,
  }
}

/** the blocks as a part: each a member of its own flow, its style read off its runs, no room but its own lines' */
export function partOf(page: number, blocks: Block[], all: L[], things: readonly Thing[] | null = null): Part {
  const fonts = new Map<string, number>()
  for (const l of all) for (const r of l.runs) if (r.font) fonts.set(r.font, (fonts.get(r.font) ?? 0) + count([r]))
  // (the middle of the page's text: a line alone is centred where it stands about it)
  const middle = (Math.min(...all.map((l) => l.x0)) + Math.max(...all.map((l) => l.x1))) / 2
  /** the room under a paragraph: from its last line down to the next line of the page under it, a baseline's distance; a
   *  cell states none, nor does a line alone, which does not tell its column's width */
  const foot = Math.min(...blocks.filter((b) => !b.of.includes('inkheads')).flatMap((b) => b.lines.map((l) => l.base)))
  const roomOf = (lines: L[], sideOf: (l: L) => [number, number], sep: number): Partial<Placed['room']> => {
    if (!things) return {}
    /** what stands next under a line across its column, by where it begins, and its size; and where the line's room ends
     *  (`stop`): there, or at once where a shape stands over the line's foot, under it or beside it */
    const under = (l: L) => {
      const [x0, x1] = sideOf(l)
      const deep = l.base - 0.22 * l.size
      let [next, size, stop] = [-Infinity, 0, -Infinity]
      for (const { box, line } of things) {
        const past = line ? line.base >= l.base - 0.5 * l.size || lines.includes(line) : box[1] >= deep
        if (past || box[0] >= x1 || box[2] <= x0) continue
        if (!line && box[3] >= deep) stop = deep
        else if (box[3] > next) [next, size] = [box[3], line?.size ?? 0]
      }
      return { next: l.base - next, size, stop: l.base - Math.max(stop, next) }
    }
    let next: number | undefined
    const runs = lines.flatMap((l, i): [number, number, number][] => {
      const after = lines[i + 1]
      if (l.held || (after && !after.held && after.base <= l.base)) return []
      const at = under(l)
      // (never nearer a larger line than its own pitch)
      sep = Math.max(sep, 1.2 * at.size)
      if (!after && at.next < Infinity) next = at.next
      return at.stop < Infinity ? [[i, at.stop, Math.max(0, l.base - foot)]] : []
    })
    return { ...(next !== undefined ? { next } : {}), ...(runs.length ? { runs, sep } : {}) }
  }
  const members = blocks.map((b, ord): Placed => {
    const { lines, els, spans, label } = b
    const text = textLines(lines)
    const size = median(
      text.map((l) => l.size),
      10,
    )
    const lead = median(
      lines
        .slice(1)
        .map((l, i) => (l.held || lines[i]?.held ? 0 : (lines[i] as L).base - l.base))
        .filter((p) => p > 0.7 * size),
      1.2 * size,
    )
    // (the columns it runs through, each as wide as its lines there)
    const columns = cut(lines, (_, l, i) => l.base < (lines[i - 1] as L).base)
    const sides = columns.map((ls): [number, number] => {
      const own = ls.some((l) => !l.held) ? textLines(ls) : ls
      return [Math.min(...own.map((l) => l.x0)), Math.max(...own.map((l) => l.x1))]
    })
    // (columns are of one width, which a paragraph's few last lines in the next one do not tell)
    const wide = Math.max(...sides.map(([a, b]) => b - a))
    if (sides.length > 1) for (const s of sides) s[1] = s[0] + wide
    // (a line is centred with the label it begins with)
    const starts = lines.map((l, i) => (i || !label ? l.x0 : label.line.x0))
    const [own, m1] = sides[0] as [number, number]
    const from = Math.min(own, starts[0] as number)
    const centred =
      lines.length <= 3 &&
      lines.every((l, i) => Math.abs(((starts[i] as number) + l.x1) / 2 - (from + m1) / 2) < 3) &&
      (lines.length === 1 ? Math.abs((from + m1) / 2 - middle) < 3 : starts.some((x) => x - from > 5))
    const m0 = centred ? from : own
    const style = styleOf(b.base, size)
    // (a name's room is its column's: the lines right under it that it stands over, the text it heads)
    const head = lines[0] as L
    const under =
      'name' in b
        ? all.filter((l) => l.base < head.base && head.base - l.base < 4 * size && l.x0 < m1 && l.x1 > m0)
        : []
    const c0 = Math.min(m0, ...under.map((l) => l.x0)),
      c1 = Math.max(m1, ...under.map((l) => l.x1))
    const plain = textOf(text).trim()
    if (sides.length === 1) sides[0] = [c0, c1]
    const [before, first] = [blocks[ord - 1], lines[0] as L]
    // (the row the one before ends in is this one's first: its title's, or a row the page sets both in, this one's next line
    // under them both)
    const row = before?.lines.at(-1)
    const shared = before?.title || (lines[1]?.x0 ?? first.x0) < first.x0 - first.size
    const end = row && row.base === first.base && row.x1 < first.x0 && shared ? row : undefined
    const colOf = (l: L) => columns.findIndex((ls) => ls.includes(l))
    const sideOf = (l: L) => sides[colOf(l)] as [number, number]
    return {
      ord,
      ...(end ? { join: [first.x0 - end.x1] as [number] } : {}),
      ...('name' in b
        ? {
            kind: 'name' as const,
            text: { name: b.name, ...(/\p{Ll}/u.test(plain) ? {} : { caps: 1 as const }) },
            plain,
            align: centred ? ('c' as const) : ('l' as const),
          }
        : {
            kind: label?.is.kind === 'head' && b.unit.kind === 'para' ? 'theorem' : b.unit.kind,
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
      lines: lines.map((l) => {
        const [top, bottom] = l.held ? [l.ink[3], l.ink[1]] : [l.base + 0.72 * l.size, l.base - 0.22 * l.size]
        return [page, colOf(l), l.x0, l.x1, l.base, top, bottom, ...sideOf(l), l.held ? 1 : 0, l.size]
      }),
      ...(els.length ? { els } : {}),
      ...(spans.length ? { spans } : {}),
      ...(label ? { label: label.is } : {}),
      room: {
        below: 0,
        ...(sides.length === 1 ? { side: [c0, c1] } : {}),
        ...(text.length > 1 && !b.of.includes('cell') ? roomOf(lines, sideOf, lead) : {}),
      },
      read: ['style', 'lead', 'measure', 'align'],
    }
  })
  const flows = cut(members, (_, m) => !!m.join)
  return {
    format: 1,
    page,
    paper: { faces: { fonts: [...fonts].sort((a, b) => b[1] - a[1]) }, bases: 1 },
    flows,
  }
}
