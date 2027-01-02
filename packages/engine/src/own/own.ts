// Each unit's own ink in our final pass, by its marks in content-stream order (per-unit optional-content erasure, design
// `docs/route/ocg-erasure.md` §1): the classes a unit's ink is hidden by — its text `u<id>`, its placeholders `u<id>.p`, its
// label `u<id>.l` — and a babel name's `n<occ>`, as glyphs and painted rules of each page of the compile the reader shows. The
// layout file and the page's geometry are not read (but one baseline test for a label): what a unit owns is what TeX shipped
// between its points (`/axt-<name> ri`, marks/marks.ts LAYOUT_TEX), in its start point's region (stream.ts regionsOf: in a
// column's body or not, at a depth of floats).
//
// The rules (MR):
//   1. a region is a column's body or not × a depth of floats;
//   2. text: from the unit's start mark (`<id>s`, `t<id>s`, `h<id>s`) to its end mark, in the start's region; across pages only
//      inside the bodies, but 2a: a range outside the bodies from page p to page p + 1 at one depth (a footnote continued) is
//      page p from its start to the next unit's start in that region (else the stream's end) and page p + 1 from after the last
//      other unit's end in it (else the stream's start) to its end mark; over more pages, `across`;
//   2b. and the rules TeX painted on the text's own lines (OT1's \_, an underline): thin, on a baseline of its glyphs and across
//      within their extent (lineRules); any other box in the range is the page's;
//   3. a unit with an end mark alone (a title: TeX sets no start in vertical mode): from the point before it on its page, its
//      glyphs alone (a rule above a title is no title's); marks set twice are its first occurrence where that is an end mark
//      alone and every later one a pair (a title its class sets again: acmart);
//   4. a placeholder (`p<id>.<j>a`/`b`, a footnote call `n<id>.<j>a`/`b`): stream.ts ownedOf's entry where the marking is
//      given (`follows`), else the pair, or an opening alone to the next point in its region (a unit's head piece's opening
//      point at the unit's start mark: patch writes the start mark first, so that no run-in heading sets it);
//   4b. a footnote's call after the unit's last word that TeX gave no mark: the raised glyphs right after its end mark, on that
//      line, in no group;
//   4c. the closing punctuation TeX sets after the unit's end mark (amsthm's ")" after a theorem's note where the body begins on
//      a line of its own, a bibliography style's stop after an entry): the glyphs right after the mark, on that line, in no
//      group, each TAIL_PUNCT abutting the one before it — the unit's text, which the layer draws again after its translation;
//   5. a label: the glyphs on the start's line — each glyph's box meeting the extent of the unit's own glyphs TeX set on its
//      first glyph's baseline, whatever its size and raise, in the paragraph TeX began at its last point `q<n>` before the
//      start — between the previous unit's end mark and the start, the
//      placeholders' and names' ranges passed over — but the closing punctuation a head sets abutting the unit before it, that
//      unit's text (amsthm's "(Note).") —; none for a table cell; a caption's by TeX's call alone: what TeX set from the label
//      point before its \fnum@<type> (`ka<k>`, marks/marks.ts) to its start, whatever line it stands on (IEEEtran's "TABLE I"
//      centred above its text), none where TeX set no such point;
//   6. a babel name `n<occ>`: between `n<occ>.<key>.s` and `.e`; 6b. the counter TeX set after it on its line, no unit's, its own;
//      6c. the number TeX set right before it at its line's start, no unit's, TeX's stream setting nothing between, its label
//      `n<occ>.l` (marks/names.ts counterBefore: a heading its class numbers itself);
//   7. images and forms are no unit's text here (a form whose ink is all one group's is wrapped whole by wrap.ts); an image TeX
//      painted inside a placeholder's ink (an inline \includegraphics, 2610.21924v1's `\COMPASSicon`) is the placeholder's.
// A glyph is one group's: a placeholder's or a name's over the text's, the text's over a label's, the first text's over a later.
// A placeholder whose ink cannot be told apart (its range lost) makes its unit the original's (`marks`), as do marks that the
// units do not name; the work is bounded (OWN_WORK).
//
// The spell check (§1.3) is what makes "a unit that cannot be delimited shows the original" exact: a unit's `u` glyphs must
// spell its source text, letters and digits alone (stream.ts spellOf: NFKD, marks and case dropped, a letter Unicode does not
// decompose as its base letters: TeX's accents, ligatures, letter symbols, hyphenation and punctuation are no unit's evidence),
// a wrapper's own words at its slot and lines of their own no unit's aside (spells), or it is `unhidden: 'spell'`; its label
// must be a label's form (a number, an item's mark,
// a caption's name and number) or empty, else the label is left the original's ink (`labelKept`, PDF-READER §19.9) where its
// ink is apart from the text's, and the unit `spell` where it is not.
//
// Pure arithmetic over what pageInk read (ink.ts, `indices`); imports the stream's regions and a unit's source text.
// An original module (no port statement).
import { utf8 } from '../instrument/mt.ts'
import { symbolText } from '../source/text-symbols.ts'
import { UNHIDDEN } from '../delta-wire.ts'
import { isGround, isPieceInk } from '../doc.ts'
import { classOf, headsOf, INK_ANY, leadStep } from '../marks/marks.ts'
import { columnsAt, OWNED, OWNED_HOW, ownedOf, READ_ALONE, regionsOf, spellOf } from './stream.ts'
import { isLabelForm, labelFormOf, labelText } from '../marks/label-form.ts'
import { counterAfter, counterBefore } from '../marks/names.ts'
import type { Glyph, InkPoint } from '../ink.ts'
import type { Unhidden } from '../delta-wire.ts'
import type { SourcePiece } from '../source/latex-front.ts'
import type { Follow, Place, StreamPage, View } from './stream.ts'

// ---------------------------------------------------------------- the types of what the ownership reads and makes
/** a glyph of a page as ownOf reads it (pageInk's with `indices`): its character where it has one, its advance across, its
 *  baseline and size, its own ink up and down and across where that differs (`ix0`, `ix1`) */
export type OwnGlyph = Pick<Glyph, 'x0' | 'x1' | 'y' | 'size' | 'top' | 'bottom'> & {
  u?: string
  ix0?: number
  ix1?: number
}
/** a glyph set turned as ownOf reads one (pageInk's `turned`, ink.ts turnedGlyph): its character, its box's index among the
 *  page's boxes (its place in the stream beside the points'; -1 where its clip left none), its direction across the page */
export type OwnTurned = { u?: string; box: number; ux: number; uy: number; blank?: boolean }
/** a page as ownOf reads it (pageInk's with `indices`): its glyphs in stream order, its boxes (stride 4), each box's painted
 *  path's place or its kind (< 0), its points, each glyph's boxes before it, its view and its paragraphs' points, and the
 *  glyphs it sets turned (`turned`, read with pageInk's `turned`); a page not read has none of them */
export type OwnPage = {
  glyphs: readonly OwnGlyph[]
  boxes: readonly number[]
  paths: readonly (number | undefined)[]
  /** each box's placed form (pageInk's `boxForms`: the form XObject painted that painted it, 0 for the page's own), where read */
  forms?: readonly number[]
  /** the boxes whose paint the ink cannot draw again as it is (pageInk's `unrepaintable`), where read */
  unrepaintable?: ReadonlySet<number>
  points: readonly InkPoint[]
  boxAt?: ArrayLike<number>
  view?: View
  paras?: readonly InkPoint[]
  turned?: readonly OwnTurned[]
}
/** a unit's piece as the ownership reads it: the front end's (latex-front.ts), of a file or none */
type Piece = SourcePiece<string | null>
/** a unit as ownOf reads it: its kind, its pieces, its source text where it is given one (`src`), whether it is written in an
 *  optional argument's brackets */
export type OwnUnit = { kind?: string; pieces?: readonly Piece[]; src?: string; bracketed?: boolean }
/** a unit's ownership: the groups its ink is hidden by and the pages they stand on, why it is the original's (UNHIDDEN) or
 *  null, whether its label was left the original's ink */
export interface UnitOwned {
  groups: Set<string>
  pages: Set<number>
  unhidden: Unhidden | null
  labelKept: boolean
  /** a unit whose text TeX set turned (its text glyphs all turned, none level): their one direction across the page, the turn
   *  of the box TeX set level and turned (TURNED below) */
  turn?: [number, number]
}
/** ownOf's options: the paper's units, the marking's follows, texts and macros of no ink where known, its theorem names */
export type OwnOptions = {
  units?: readonly OwnUnit[] | null
  follows?: ((name: string) => Follow | null) | null
  texts?: ReadonlyMap<string | undefined, string> | null
  inkless?: ReadonlySet<string | undefined> | null
  names?: readonly unknown[] | null
  /** read the units whose text TeX set turned (TURNED, readTurned): the instrument's, whose locate lays them in their frame;
   *  a caller with no frame to lay such a unit in does not ask it, and reads every unit as a level one */
  turned?: boolean
}
/** what ownOf gives: each page's glyphs' and boxes' groups, each unit's ownership, each page's displays a unit opens with,
 *  and the counts */
export interface Ownership {
  glyphs: (string | null)[][]
  boxes: (string | null)[][]
  /** each page's turned glyphs' groups, as `glyphs` states its level ones' (`turned[p - 1][j]`) */
  turned: (string | null)[][]
  units: Map<number, UnitOwned>
  leads: Map<number, string>[]
  stats: {
    units: number
    unhidden: Record<string, number>
    spell: number[]
    labelKept: number
    leaks: { count: number; units: number[] }
    /** the units whose text TeX set turned: owned so, and those whose turned glyphs share no one direction (left as they were) */
    turned: { units: number; mixed: number }
  }
}
/** a reading's glyphs and painted boxes, each [page, index] */
type Taken = { glyphs: Place[]; boxes: Place[] }
/** a unit's text range: its start point, none for a unit of an end mark alone (a title), and its end point */
type TextRange = { s: Place | null; e: Place }
/** a unit's source text for the spell check (sourceOf) */
type Source = { text: string; bare: string; parts: string[] }
/** a line of a text's glyphs (lineRulesOf): its page, baseline, largest size and extent */
type LineRun = { p: number; y: number; size: number; x0: number; x1: number }

export { UNHIDDEN }
/** a label's form, the paper's theorem names beside the standard ones: marks/label-form.ts */
export { isLabelForm, labelFormOf }
/** pageInk's kind of an image's box (ink.ts: -3), a placeholder's ink where TeX painted it between its points (an inline image) */
const IMAGE_BOX = -3
/** the readings of a placeholder bounded by TeX's facts on both sides (stream.ts OWNED_HOW): between its two points, or from
 *  its opening one to the text after it in its unit */
const BOUNDED: ReadonlySet<number | undefined> = new Set([
  OWNED_HOW.indexOf('closed'),
  OWNED_HOW.indexOf('open, to the text after it'),
])
/** the glyphs and boxes the ownership of a paper may visit (real ranges never overlap: they cost its ink once): a count of
 *  visits, the ownership's bound (PDF-READER §19.9: past it a unit is `marks`); unmeasured */
export const OWN_WORK = 20_000_000
/** the unit ids a record lists the spell check's refusals of, and of its leaks, at most: a count of ids; unmeasured */
const SPELL_LIST_MAX = 64

const START = /^([th]?)(\d+)s$/
/** the point the marked compile sets before a caption's label, \\fnum@<type>, where TeX sets it (marks/marks.ts POINTS_TEX) */
const LABEL_POINT = /^ka\d+$/
/** two turned glyphs are set in one turn where their directions' components agree within this (a cosine's share: a turn of
 *  the box TeX set is one matrix for all its glyphs, its directions equal but for the PDF's rounding of its numbers) */
export const TURN_SAME = 1e-3
const END = /^([th]?)(\d+)e$/
/** a rule TeX paints on a line of a unit's text (OT1's \\_, an underline) is no thicker than this share of the line's size:
 *  its rules are a default rule's 0.4 pt (a twentieth of an 8 pt line, a sixtieth of a 24 pt one); a letter's ink, an icon's,
 *  a logo's parts are a quarter of a size or more */
export const RULE_EM = 0.1
/** a cell's lead macro's ink abuts its start: each gap under this share of an em (a word's space is a third; two \\tabcolsep
 *  between columns are more than one) */
const CELL_ABUT = 0.6
/** a footnote's mark after a unit's last word stands at least this share of the line's size above its baseline */
const RAISED = 0.2
/** a head macro's closing punctuation after the unit before a start: a closing bracket or quote, a stop, a colon */
export const HEAD_PUNCT = /^[)\]}.,:;!?\u2019\u201d]$/u
/** that punctuation abuts the glyph before it: each gap under this share of an em (a word's space is a third) */
export const HEAD_ABUT = 0.2
/** the closing punctuation glued past a unit's end mark on its line that is the unit's text, which the layer draws again after
 *  its translation: a stop, a comma, a colon, a closing bracket */
export const TAIL_PUNCT = /^[.,;:!?)\]]$/
const OPENING = /^([pn])(\d+)\.(\d+)a$/
const CLOSING = /^([pn])(\d+)\.(\d+)b$/
/** whether a point is the opening point of one of unit `id`'s own pieces: before its start point, a head piece's (\\axthpk) */
const headOpen = (name: string, id: number): boolean => {
  const m = /^p(\d+)\.\d+a$/.exec(name)
  return !!m && Number(m[1]) === id
}
const NAME_START = /^n(\d+)\.([a-z]{1,16})\.s$/
const NAME_END = /^n(\d+)\.([a-z]{1,16})\.e$/
const BRACKET = /^[bf][se]\d+$/

/** a text's evidence for the spell check: its letters and digits, without their accents, lower case (stream.ts's) */
export { spellOf }
/** a coordinate on a hundredth, as the engine states its numbers (one box's glyphs share one baseline there) */
const r2 = (v: number): number => Math.round(v * 100) / 100
/** an accent TeX sets beside or over its letter, a glyph of its own before it: a mark, or its spacing clone (U+02C6 and U+02C7,
 *  OT1's \\^ and \\v, are modifier letters to Unicode, the others modifier symbols) */
const ACCENT = /^[\p{M}\p{Sk}\u02c6\u02c7]$/u
/** what a label's form is read from: a heading's number may have a letter before it, as a supplement counts its sections ("S7.",
 *  "A3.1."). Alone before any other unit a letter and a number are a model's or a product's name (label-form.ts, "A100") */
const unlettered = (chars: string, kind?: string): string =>
  kind === 'heading' ? chars.replace(/^\p{Lu}(?=\d)/u, '') : chars
/** a unit's first line's extent up and down (MR 5): the glyphs of its own group `own` (`owners`, the page's) TeX set on the
 *  baseline of its first glyph `from` (one box's glyphs share one baseline, equal on a hundredth), from it up to glyph `to`. An
 *  accent first is no glyph of the baseline: it stands over its letter, set after it, whose height is then the line's */
function lineExtentOf(
  glyphs: readonly OwnGlyph[],
  owners: readonly (string | null)[],
  own: string,
  from: number,
  to: number,
): { bottom: number; top: number } {
  while (from + 1 < to && ACCENT.test(glyphs[from]!.u ?? '')) from++
  const F = glyphs[from]!
  const base = r2(F.y)
  const line = { bottom: F.bottom, top: F.top }
  for (let i = from; i < to; i++) {
    const G = glyphs[i]!
    if (owners[i] !== own || r2(G.y) !== base) continue
    if (G.bottom < line.bottom) line.bottom = G.bottom
    if (G.top > line.top) line.top = G.top
  }
  return line
}
/** where the paragraph holding glyph `at` begins in region `r` (`region` each glyph's): the glyph TeX's last paragraph point
 *  `q<n>` there stands before (marks.ts POINTS_TEX at LaTeX's para/begin, which runs before \everypar sets an item's label),
 *  0 where TeX set none on the page; what TeX set before it is another paragraph's */
function paraStartOf(paras: readonly InkPoint[], at: number, region: ArrayLike<number>, r: number): number {
  let from = 0
  for (const x of paras) if (x.glyph <= at && x.glyph > from && region[x.glyph] === r) from = x.glyph
  return from
}
/** a head's joint between a babel name and its unit's text, as a label holds it: its punctuation alone */
const JOINT = /^[.:;,\u2013\u2014-]{1,2}$/u
/** a mark of LaTeX's \\fnsymbol, the whole of its set (∗ † ‡ § ¶ ‖ ∗∗ †† ‡‡), as a label holds it: what numbers a title's
 *  notes. One mark is read as another character by the face it is set in: ∗ or *, ‖ or ∥ */
const FNSYMBOL = /^(?:[∗*]{1,2}|†{1,2}|‡{1,2}|[§¶‖∥])$/u

/**
 * The labels of the units TeX shipped whole inside a unit's range (ownOf's text, from its start `s` to `e`): each other unit
 * whose start and end stand between them in the range's region, the range's glyphs right before that start on the start's line
 * (half the larger size apart across at most, own/stream.ts toStart's line), where they are a label's form (a note's number) or
 * a mark of \\fnsymbol's, and the range sets nothing more on that line after the unit's end: the line is the shipped unit's. A
 * unit TeX set inline in the range's own line keeps the words before it the range's (no label's form), and so does a line the
 * range goes on with after it. (The marks are asked for here alone: label-form.ts's table holds the first of them, and a "†"
 * elsewhere is its unit's label by where TeX set it, gluedMark. The authors' notes of a first page, "†" and "‡", were the words of
 * the paragraph that crosses the column over them.)
 * (REVTeX's grid sets a column's notes inside the body, between the two parts of a paragraph that crosses the column:
 * 2611.16683v1 p3's note number was the paragraph's, which laid a line of its translation over the note.) The range without
 * them, and the work counted on from `work0`
 */
function shippedLabels(
  pages: readonly OwnPage[],
  regions: readonly { at: ArrayLike<number> }[],
  where: ReadonlyMap<string, Place[]>,
  list: Taken,
  s: Place,
  e: Place,
  id: number,
  form: RegExp,
  work0: number,
): { list: Taken; work: number } {
  const glyphs = new Set<string>()
  let work = work0
  const before = (a: Place, b: Place): boolean => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])
  const r = regions[s[0] - 1]!.at[s[1]]
  for (let p = s[0]; p <= e[0]; p++) {
    const pg = pages[p - 1]!,
      q1 = p === e[0] ? e[1] : pg.points.length
    for (let q = p === s[0] ? s[1] + 1 : 0; q < q1; q++) {
      const x = pg.points[q]!,
        m = START.exec(x.name)
      work += 1
      if (!m || Number(m[2]) === id || regions[p - 1]!.at[q] !== r) continue
      const end = [`${m[2]}e`, `t${m[2]}e`, `h${m[2]}e`]
        .flatMap((n) => where.get(n) ?? [])
        .find((y) => before([p, q], y) && before(y, e))
      const G = pg.glyphs,
        N = G[x.glyph]
      if (!end || !N) continue
      const onLine = (g: number) => Math.abs(G[g]!.y - N.y) < 0.5 * Math.max(G[g]!.size, N.size)
      const mine = list.glyphs.filter(([q2]) => q2 === p).map(([, g]) => g)
      work += mine.length
      let k = mine.findIndex((g) => g >= x.glyph)
      if (k < 0) k = mine.length
      let a = k
      while (a > 0 && onLine(mine[a - 1]!)) a--
      if (a === k) continue
      const label = mine.slice(a, k)
      const text = label.map((g) => G[g]!.u ?? '').join('')
      if (!labelText(text) || !(isLabelForm(text, false, form) || FNSYMBOL.test(labelText(text)))) continue
      const after = end[0] === p ? pages[p - 1]!.points[end[1]]!.glyph : G.length
      if (mine.some((g) => g >= after && onLine(g))) continue
      for (const g of label) glyphs.add(`${p}|${g}`)
    }
  }
  return {
    list: glyphs.size ? { glyphs: list.glyphs.filter(([p, g]) => !glyphs.has(`${p}|${g}`)), boxes: list.boxes } : list,
    work,
  }
}
/**
 * Each unit's own ink of a document, by its marks. `pages` (page p at index p - 1): what pageInk read of each page with
 * `indices` — `glyphs` ({ n, k, u, x0, x1, y, size, top, bottom }, stream order), `boxes` (stride 4), `paths` (each box's
 * painted path's place, or its kind: < 0), `points` ({ name, glyph, box }), `boxAt` — and its `view`; a page that was not read
 * is { glyphs: [], boxes: [], paths: [], points: [], boxAt: [] }. `units` the paper's units (their ids their indices; each its
 * source text `src`, else its pieces' text, sourceOf); `follows` (marks/marks.ts followsOf over the
 * units and the points' names) where the marking is known, else null; `texts` (a Map, a macro's source -> the text the
 * marking's probe showed it sets: the marks file's `marking.texts`) where known, else null; `inkless` (a Set, the macros TeX
 * said set no ink: the marks file's `marking.inkless`) where known, else null: such a macro is no placeholder of ink
 * (inkClassOf), so a unit that opens with one (a title's `\\boldmath`) opens with its text; `names` the paper's
 * theorem-like environments' printed names (openPaper's `theoremNames`), each a label's name (labelFormOf), else null.
 * Returns { glyphs, boxes, units, stats }: `glyphs[p - 1][g]`, `boxes[p - 1][b]` the group a page's glyph or painted rule is
 * hidden with, or null; `units` Map id -> { groups: Set, pages: Set, unhidden: a code of UNHIDDEN or null, labelKept }; `stats`
 * { units, unhidden: { marks, across, spell, page: 0, bounds: 0 }, spell: [ids, at most SPELL_LIST_MAX], labelKept }
 */
export function ownOf(
  pages: readonly OwnPage[],
  { units = null, follows = null, texts = null, inkless = null, names = null, turned = false }: OwnOptions = {},
): Ownership {
  const form = labelFormOf(names)
  const P = pages.length
  // (the glyphs and boxes visited: real ranges never overlap and cost the paper's ink once; past OWN_WORK a unit is not owned)
  let work = 0
  const regions = pages.map((pg) => regionsOf({ glyphs: { n: pg.glyphs.length }, boxes: pg.boxes, points: pg.points }))
  const gOwn: (string | null)[][] = pages.map((pg) => new Array(pg.glyphs.length).fill(null)),
    bOwn: (string | null)[][] = pages.map((pg) => new Array(pg.boxes.length / 4).fill(null)),
    tOwn: (string | null)[][] = pages.map((pg) => new Array(pg.turned?.length ?? 0).fill(null))
  // every point by its name: [page, index]; and each page's points in stream order
  const where = new Map<string, Place[]>()
  // biome-ignore lint/suspicious/useIterableCallbackReturn: a concise arrow, the inner forEach's value, which no one reads
  pages.forEach((pg, i) =>
    pg.points.forEach((pt, q) => {
      const l = where.get(pt.name)
      if (l) l.push([i + 1, q])
      else where.set(pt.name, [[i + 1, q]])
    }),
  )
  const pt = ([p, q]: Place): InkPoint => pages[p - 1]!.points[q]!
  const at = ([p, q]: Place): number => regions[p - 1]!.at[q]!
  const before = (a: Place, b: Place): boolean => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])

  /** the glyphs and boxes of A's region r from point A to point B (pages between whole), each [page, index] */
  const take = (A: Place, B: Place, r: number, crossOk = true): Taken => {
    const glyphs: Place[] = [],
      boxes: Place[] = []
    work += B[0] - A[0] + 1
    for (let p = A[0]; p <= B[0]; p++) {
      if (p !== A[0] && p !== B[0] && !crossOk) continue
      const pg = pages[p - 1]!,
        R = regions[p - 1]!
      const g0 = p === A[0] ? pt(A).glyph : 0,
        g1 = p === B[0] ? pt(B).glyph : pg.glyphs.length
      const b0 = p === A[0] ? pt(A).box : 0,
        b1 = p === B[0] ? pt(B).box : pg.boxes.length / 4
      work += g1 - g0 + b1 - b0
      for (let g = g0; g < g1; g++) if (R.glyph[g] === r) glyphs.push([p, g])
      for (let b = b0; b < b1; b++) if (R.box[b] === r) boxes.push([p, b])
    }
    return { glyphs, boxes }
  }
  /** a page's points from index q0 to q1 (exclusive), in order */
  const pointsOn = (p: number, q0: number, q1: number): [InkPoint, number][] =>
    pages[p - 1]!.points.slice(q0, q1).map((x, i): [InkPoint, number] => [x, q0 + i])
  const unitOf = new Map<number, UnitOwned>()
  const unit = (id: number): UnitOwned => {
    let u = unitOf.get(id)
    if (!u) {
      u = { groups: new Set(), pages: new Set(), unhidden: null, labelKept: false }
      unitOf.set(id, u)
    }
    return u
  }
  // (the claims, in their order of precedence: a text's first, a label's where nothing is, a placeholder's and a name's over both)
  // (kind 'q': a placeholder's claim whose reading may run past its own ink, which takes painted paths alone of the boxes: as 'p' else)
  const claim = (
    list: { glyphs: readonly Place[]; boxes?: readonly Place[] },
    group: string,
    kind0: 'u' | 'l' | 'p' | 'q' | 'n',
  ) => {
    const kind = kind0 === 'q' ? 'p' : kind0
    for (const [p, i] of list.glyphs) {
      const cur = gOwn[p - 1]![i]!
      if (
        kind === 'l' ? cur !== null : kind === 'u' ? cur !== null : kind === 'n' && cur !== null && cur.endsWith('.p')
      )
        continue
      gOwn[p - 1]![i] = group
    }
    for (const [p, b] of list.boxes ?? []) {
      const path = pages[p - 1]!.paths[b] ?? -1
      if (path < 0 && !(kind0 === 'p' ? isPieceInk(path) : kind0 === 'l' && path === IMAGE_BOX)) continue
      const cur = bOwn[p - 1]![b]
      if (kind === 'u' && cur !== null) continue
      bOwn[p - 1]![b] = group
    }
  }

  /** a placeholder's class, none for a macro TeX said sets no ink (`inkless`, the marking's) */
  const inkClassOf = (piece: Piece) => {
    const c = classOf(piece)
    return c === 'macro' && inkless?.has(piece.src) ? null : c
  }
  /** the text symbols among a unit's pieces before its first text (white space aside), in order, up to the first piece of ink that is
   *  none: [{ k, sym }] */
  const headSymbolsOf = (u: OwnUnit | undefined): { k: number; sym: string }[] => {
    const out: { k: number; sym: string }[] = []
    for (let k = 0; k < (u?.pieces?.length ?? 0); k++) {
      const piece = u!.pieces![k]!
      if (piece?.t === 'text') {
        if (/\S/.test(typeof piece.s === 'string' ? piece.s : '')) break
        continue
      }
      if (piece?.t !== 'ph' || !inkClassOf(piece)) continue
      const sym = symbolText(piece.src)
      if (sym === null) break
      out.push({ k, sym })
    }
    return out
  }
  /** whether a unit's pieces open (before any text but white space) with a placeholder of ink that has no mark of its own */
  function opensUnmarked(u: OwnUnit | undefined, id: number): boolean {
    if (!Array.isArray(u?.pieces)) return false
    for (let k = 0; k < u.pieces.length; k++) {
      const piece = u.pieces[k]!
      if (piece?.t === 'text') {
        if (/\S/.test(typeof piece.s === 'string' ? piece.s : '')) return false
        continue
      }
      const c = inkClassOf(piece)
      if (c && c !== 'footnote' && !where.has(`p${id}.${k}a`) && !where.has(`p${id}.${k}b`)) return true
    }
    return false
  }

  // ---- the text of each unit
  const ids = new Set<number>()
  for (const name of where.keys()) {
    const m = START.exec(name) ?? END.exec(name) ?? OPENING.exec(name) ?? CLOSING.exec(name)
    if (m) ids.add(Number(m[2]))
  }
  // biome-ignore lint/suspicious/useIterableCallbackReturn: a concise arrow, Set.add's value, which no one reads
  if (units) units.forEach((_, i) => ids.add(i))
  const textOf = new Map<number, TextRange>()
  /** the units whose label the walk back from their start reached past a babel name's range: their label is that head's joint */
  const afterName = new Set<number>()
  for (const id of [...ids].sort((a, b) => a - b)) {
    const u = unit(id)
    if (work > OWN_WORK) {
      u.unhidden = 'marks'
      continue
    }
    const S = [`${id}s`, `t${id}s`, `h${id}s`].flatMap((n) => where.get(n) ?? []),
      E = [`${id}e`, `t${id}e`, `h${id}e`].flatMap((n) => where.get(n) ?? [])
    let s: Place | null = S[0] ?? null,
      e: Place | null = E[0] ?? null
    if (S.length > 1 || E.length > 1) {
      // (marks TeX set more than once: the unit is its first occurrence where that is an end mark alone and every later one a
      // pair, one start before each end — a title TeX set in vertical mode, where no start mark goes, its class setting
      // its text again later in a line, start and end marks both: acmart's ACM Reference Format, 2610.22065v1 p1u0. TeX keeps
      // the first destination of a name, so the layout's is that one too. The later occurrences' ink is the page's. Anything
      // else — a heading again in a running head, every occurrence a pair — is the original's)
      const startsIn = (k: number) => S.filter((y) => before(y, E[k]!) && (k === 0 || before(E[k - 1]!, y))).length
      if (startsIn(0) !== 0 || S.length !== E.length - 1 || E.some((_, k) => k > 0 && startsIn(k) !== 1)) {
        u.unhidden = 'marks'
        continue
      }
      s = null
    }
    if (!e) {
      if (!units || units[id]) u.unhidden = 'marks'
      continue
    }
    if (s && before(e, s)) {
      u.unhidden = 'marks'
      continue
    }
    let list = null
    if (s) {
      const r = at(s)
      if (s[0] === e[0] || r % 2 === 1) list = take(s, e, r)
      else if (e[0] === s[0] + 1 && at(e) === r) {
        // 2a: page p from the start to the next unit's start in its region, page p + 1 from after the last other unit's end
        const P1 = pages[s[0] - 1]!.points
        let stop: Place = [s[0], P1.length]
        for (const [x, q] of pointsOn(s[0], s[1] + 1, P1.length))
          if (regions[s[0] - 1]!.at[q] === r && START.test(x.name) && Number(START.exec(x.name)![2]) !== id) {
            stop = [s[0], q]
            break
          }
        let from: Place = [e[0], -1]
        for (const [x, q] of pointsOn(e[0], 0, e[1]))
          if (regions[e[0] - 1]!.at[q] === r && END.test(x.name) && Number(END.exec(x.name)![2]) !== id)
            from = [e[0], q]
        const a = stop[1] < P1.length ? take(s, stop, r) : takeToEnd(s, r)
        const b = from[1] >= 0 ? take(from, e, r) : takeFromStart(e, r)
        list = { glyphs: [...a.glyphs, ...b.glyphs], boxes: [...a.boxes, ...b.boxes] }
      } else {
        u.unhidden = 'across'
        continue
      }
    } else {
      // a title's: from the point before the end mark on its page (or the page's start); its glyphs alone, no rule: what stands
      // above a title (a class's rule over it) is no title's, and the spell check reads no rule
      // (the point before it not its own placeholder's: a title's placeholder — a dash, a colon in math — sets points in it,
      // 2610.20848v1 p1u1)
      const P1 = pages[e[0] - 1]!.points
      let q0 = e[1] - 1
      for (; q0 >= 0; q0--) {
        const m = OPENING.exec(P1[q0]!.name) ?? CLOSING.exec(P1[q0]!.name)
        if (!m || Number(m[2]) !== id) break
      }
      work += e[1] - q0
      const prev: Place | null = q0 >= 0 ? [e[0], q0] : null
      list = prev ? take(prev, e, at(e)) : takeFromStart(e, at(e))
      list = { glyphs: list.glyphs, boxes: [] }
    }
    // (a unit's text takes its glyphs and the rules TeX painted on its own lines: OT1's \_, which is a rule and no
    // glyph, an underline, a stroke through; any other box in its range — a footnote's separator above its lines, a box as tall
    // as a letter (an icon), a rule past its lines — is the page's, left standing; a placeholder's are its own, `.p`, claimed
    // over the text's below. A title of an end mark alone takes no box: `list.boxes` is empty there. Their search past
    // OWN_WORK: the unit not owned, as any past it)
    // (the labels of the units TeX shipped whole inside the range are theirs, no text of this unit's: shippedLabels)
    if (s) ({ list, work } = shippedLabels(pages, regions, where, list, s, e, id, form, work))
    const rules = lineRules(list)
    if (!rules) {
      u.unhidden = 'marks'
      continue
    }
    textOf.set(id, { s, e })
    claim({ glyphs: list.glyphs, boxes: rules }, `u${id}`, 'u')
  }
  /** the rules TeX painted on the text's own lines: lineRulesOf over the range's glyphs and boxes, its work counted;
   *  null where it would pass OWN_WORK */
  function lineRules(list: Taken): Place[] | null {
    const r = lineRulesOf(pages, list.glyphs, list.boxes, OWN_WORK - work)
    work += r.work
    return r.over ? null : r.rules
  }
  function takeToEnd(A: Place, r: number): Taken {
    const pg = pages[A[0] - 1]!,
      R = regions[A[0] - 1]!,
      glyphs: Place[] = [],
      boxes: Place[] = []
    for (let g = pt(A).glyph; g < pg.glyphs.length; g++) if (R.glyph[g] === r) glyphs.push([A[0], g])
    for (let b = pt(A).box; b < pg.boxes.length / 4; b++) if (R.box[b] === r) boxes.push([A[0], b])
    return { glyphs, boxes }
  }
  function takeFromStart(B: Place, r: number): Taken {
    const R = regions[B[0] - 1]!,
      glyphs: Place[] = [],
      boxes: Place[] = []
    for (let g = 0; g < pt(B).glyph; g++) if (R.glyph[g] === r) glyphs.push([B[0], g])
    for (let b = 0; b < pt(B).box; b++) if (R.box[b] === r) boxes.push([B[0], b])
    return { glyphs, boxes }
  }

  // ---- a text symbol's own glyph is its unit's text: the layer draws a text symbol as its character, never from a crop, so its ink
  // is hidden with the text wherever the unit is drawn (a cell's lead symbol's and a placeholder's below, a unit's lead's here)
  /** the text symbols whose own glyph went to their unit's text, by `${id}.${k}`: the spell check reads their characters */
  const symbolsInText = new Set<string>()
  /** how many of `glyphs` (a reading's, in stream order) from the first set `text` exactly, character for character (NFKC, white
   *  space out; a blank glyph passed over); 0 where they do not begin so */
  const settingOf = (glyphs: readonly Place[], text: string): number => {
    const want = text.normalize('NFKC').replace(/\s/g, '')
    let n = 0
    for (let j = 0; j < glyphs.length && n < want.length; j++) {
      const [p, i] = glyphs[j]!,
        t = (pages[p - 1]!.glyphs[i]?.u ?? '').normalize('NFKC').replace(/\s/g, '')
      if (!t) continue
      if (!want.startsWith(t, n)) return 0
      n += t.length
      if (n === want.length) return j + 1
    }
    return 0
  }
  // ---- the labels: before the placeholders, so that a placeholder's ink is never a label's
  // (a unit whose call the marked compile states, an author's (marks/marks.ts CALL_TEX's \axtcall: the point `<i>c` before the
  // command or the \and that opens its block): its lead is what TeX set between that point and its start, its label whatever its
  // form but a word, and what stands before the point is the author's before, its trail (locate). Walked back to the end mark
  // before, ICML's marks after a name would be the next name's label, 2611.03953v2's "12" before "Jiacheng Lu")
  const stated = new Set<number>()
  /** the head pieces the walk gave ink on their unit's first line, by their opening points: closed by the start (ownedOf) */
  const headInk = new Set<string>()
  labels: for (const [id, { s }] of textOf) {
    // (a table cell, its start mark `t<id>s`, carries no label: what stands before it on its line is another cell's, a number an
    // unmarked cell's)
    if (!s || units?.[id]?.kind === 'cell' || pt(s).name.startsWith('t')) continue
    if (work > OWN_WORK) {
      unit(id).unhidden ??= 'marks'
      continue
    }
    const [p, q] = s,
      pg = pages[p - 1]!,
      S = pt(s),
      r = at(s),
      R = regions[p - 1]!
    if (S.glyph >= pg.glyphs.length) continue
    const lead: { glyphs: Place[] } = { glyphs: [] }
    let g = S.glyph - 1
    work += S.glyph + q
    // (a caption's label is TeX's call's, from its label point on, on any line; no line is read for it)
    const caption = units?.[id]?.kind === 'caption'
    let called = false
    // (the start's line, its extent up to its end point on this page (lineExtentOf), and the paragraph it stands in (paraStartOf))
    const to = textOf.get(id)!.e[0] === p ? pt(textOf.get(id)!.e).glyph : pg.glyphs.length
    work += to - S.glyph
    const line = lineExtentOf(pg.glyphs, gOwn[p - 1]!, `u${id}`, S.glyph, to),
      from = paraStartOf(pg.paras ?? [], S.glyph, R.glyph, r)
    // (a glyph TeX set before the start on the start's line: its box meeting the line's extent across, whatever its size and
    // raise (a script, the reading the trail rule takes for a raised mark, locate/trails.ts), in the paragraph. llncs sets the
    // first institute's number, `\noindent$^{1}$\enspace`, in the size around the block before the institutes' own
    // \scriptsize: a script of 5.98 pt raised 3.81 over a line of 6.97 pt, which a band of half the larger size refused, left
    // standing at the original line's start while the translation was centred (2604.10456v1); the released engine's band reached
    // 0.75 of the size up (make.mjs labelOf): neither number is TeX's)
    const glyphAt = (i: number) => {
      if (R.glyph[i] !== r || gOwn[p - 1]![i] !== null) return
      const G = pg.glyphs[i]!
      if (caption || (i >= from && G.bottom < line.top && G.top > line.bottom)) lead.glyphs.push([p, i])
    }
    let qq = q - 1
    // (one included graphic is one ink: the boxes TeX painted in the head's range, between a point the walk stops at and the
    // start (or the head's next point), in the start's region and on its line as a glyph of the head is, no one's yet, go with
    // the glyphs that range gives: a placeholder's or the label's. 2611.18114v1's affiliation line opens with
    // `\\textsuperscript{1}\\afficon{logo_microsoft}`: its logo's paths were no one's, left where TeX set them while the head's "1"
    // moved with the translation). What TeX set in the head stands before the start on its line: a box ends where the start
    // glyph does at the latest (a frame painted round a theorem before its heading, 2501.14787v1, encloses the line and is no
    // ink of its label), and a placed form is taken only with its whole placement, one ink: each of its boxes in the range,
    // no one's, ending before the start, the placement meeting the line (a logo's bar under the baseline with its crown above;
    // 2610.30875v1 p5: a figure set beside a paragraph, one of its paths meeting the paragraph's first line, read as the
    // paragraph's label and the rest of it no one's: the wrap refused the page). And it meets no other line of its column:
    // TeX's lines of one vertical list never meet (its interline glue), so a box that reaches another is set in no line (a
    // theorem environment's rule down its statement's side, painted before its head: 2608.29181v2's "Lemma 2.1."). Another
    // line: a glyph of the start's region that does not meet the start's line (a script raised on that line meets it) and
    // stands across within the start line's extent (the unit's glyphs on it: a glyph of the other column is none)
    let upBox = S.box
    const startX1 = pg.glyphs[S.glyph]!.x1
    let others: [number, number][] | null = null
    const meetsLine = (G: OwnGlyph) => G.bottom < line.top && G.top > line.bottom
    const otherLines = (): [number, number][] => {
      if (others) return others
      others = []
      let x0 = Infinity,
        x1 = -Infinity
      work += to - S.glyph + pg.glyphs.length
      for (let i = S.glyph; i < to; i++) {
        const G = pg.glyphs[i]!
        if (gOwn[p - 1]![i] === `u${id}` && meetsLine(G)) {
          x0 = Math.min(x0, G.x0)
          x1 = Math.max(x1, G.x1)
        }
      }
      pg.glyphs.forEach((G, i) => {
        if (R.glyph[i] === r && !meetsLine(G) && G.x0 < x1 && G.x1 > x0) others!.push([G.bottom, G.top])
      })
      return others
    }
    // (the scan counts toward OWN_WORK and stops where it passes it: null, the unit `marks` as any past the bound, nothing claimed)
    const boxesFrom = (b0: number): Place[] | null => {
      const out: Place[] = []
      const B = pg.boxes,
        F = pg.forms
      const onLine = (y0: number, y1: number) =>
        caption || (y0 < line.top && y1 > line.bottom && !otherLines().some(([lo, hi]) => y0 < hi && y1 > lo))
      const inRange = (b: number) =>
        b >= b0 && b < upBox && R.box[b] === r && bOwn[p - 1]![b] === null && (caption || B[4 * b + 2]! <= startX1)
      // (a path that meets a painted path standing past the start is one drawing with it, a frame's side, not the head's: a
      // frame round a statement of one line reaches no other line. A path that holds it whole is behind it, a background)
      const framed = (b: number) => {
        work += B.length / 4
        if (work > OWN_WORK) return true
        const [x0, y0, x1, y1] = [B[4 * b]!, B[4 * b + 1]!, B[4 * b + 2]!, B[4 * b + 3]!]
        for (let c = 0; c < B.length / 4; c++) {
          if (c === b || !((pg.paths[c] ?? -1) >= 0) || !(B[4 * c + 2]! > startX1)) continue
          const [u0, v0, u1, v1] = [B[4 * c]!, B[4 * c + 1]!, B[4 * c + 2]!, B[4 * c + 3]!]
          if (u0 <= x1 && u1 >= x0 && v0 <= y1 && v1 >= y0 && !(u0 <= x0 && v0 <= y0 && u1 >= x1 && v1 >= y1))
            return true
        }
        return false
      }
      for (let b = Math.max(0, b0); b < upBox; b++) {
        // (a box read, and its or its placement's one test against the other lines read once: counted before it is made)
        work += 1 + (others?.length ?? 0)
        if (work > OWN_WORK) break
        const f = F?.[b] ?? 0
        if (!f) {
          if (inRange(b) && onLine(B[4 * b + 1]!, B[4 * b + 3]!) && (caption || !framed(b))) out.push([p, b])
          continue
        }
        // (a placement's boxes stand together in the stream, its one `Do`)
        let a = b
        while (a > 0 && F![a - 1] === f) a--
        let z = b
        while (z + 1 < F!.length && F![z + 1] === f) z++
        work += z - a + 1
        let whole = true,
          y0 = Infinity,
          y1 = -Infinity
        for (let j = a; j <= z && whole; j++) {
          whole = inRange(j)
          y0 = Math.min(y0, B[4 * j + 1]!)
          y1 = Math.max(y1, B[4 * j + 3]!)
        }
        if (whole && onLine(y0, y1)) for (let j = a; j <= z; j++) out.push([p, j])
        b = z
      }
      if (work > OWN_WORK) unit(id).unhidden ??= 'marks'
      return work > OWN_WORK ? null : out
    }
    // (the placeholders the walk passed over, each its unit and the glyphs between its points: not yet claimed, this pass
    // running before the placeholders')
    const passed: { unit: number; from: number; to: number }[] = []
    for (; qq >= 0; qq--) {
      const X = pg.points[qq]!
      for (; g >= X.glyph; g--) glyphAt(g)
      if (END.test(X.name)) break
      if (caption && LABEL_POINT.test(X.name)) {
        called = true
        break
      }
      if (X.name === `${id}c`) {
        stated.add(id)
        break
      }
      // (a paper's macro at the unit's head, its point \\axthpk's (marks/marks.ts layoutMarking): the glyphs between it and the
      // start, or the next such point, are that piece's ink, and the label is what stands before it)
      if (headOpen(X.name, id)) {
        const bx = boxesFrom(X.box)
        if (bx === null) continue labels
        if (lead.glyphs.length || bx.some(([, b]) => isPieceInk(pg.paths[b] ?? -1))) headInk.add(X.name)
        claim({ glyphs: lead.glyphs.reverse(), boxes: bx }, `u${id}.p`, 'p')
        lead.glyphs = []
        upBox = X.box
        continue
      }
      const c = CLOSING.exec(X.name),
        nm = NAME_END.exec(X.name)
      const open = c ? `${c[1]}${c[2]}.${c[3]}a` : nm ? `n${nm[1]}.${nm[2]}.s` : null
      const o = open ? (where.get(open) ?? []).find(([op, oq]) => op === p && oq < qq) : null
      if (o && c) passed.push({ unit: Number(c[2]), from: pg.points[o[1]]!.glyph, to: X.glyph })
      if (o) {
        qq = o[1]
        g = Math.min(g, pg.points[qq]!.glyph - 1)
      }
      // (a babel name passed over: what stands between it and the start is the head's joint, amsthm's "." after "Proof")
      if (o && nm) afterName.add(id)
    }
    if (qq < 0 && !caption) for (; g >= 0; g--) glyphAt(g)
    if (caption && !called) continue
    if (!lead.glyphs.length) continue
    // (the label's boxes: from where the walk stopped)
    const stopBox = qq >= 0 ? pg.points[qq]!.box : 0
    // a unit that opens with a placeholder of no mark of its own (a paper's macro first in it: \\bert, \\aidehuman): TeX set
    // that placeholder's ink before the start mark, after the label if the unit has one. On a unit's first line nothing but its
    // label and that ink stands between the unit before it and its start (a cell aside: an unmarked number cell may), so the
    // run is split: its longest opening that is a label's form the label, the rest the placeholder's ink (`.p`)
    lead.glyphs.reverse()
    // the closing punctuation a head macro sets after the unit before it, right after that unit's end mark and abutting its
    // last glyph on this line (amsthm's "(Note)." after a theorem's note, a run-in heading's \\@addpunct), is that unit's text:
    // its group hides it where that unit is drawn, as the line's erase did before the wrap (2610.21491v1 p7u71), and no label
    // of this unit's, which would leave it standing under this unit's drawing. Its last glyph is the one right before the
    // punctuation, the unit's text or a placeholder of its set after its end mark (a note that ends in a citation: a heading's
    // marks stand around its text, `\\axthmark{h…e} \\citep{…}`), which the walk back passed over: measured against the end
    // mark's glyph, the ")." after 2610.18513v1 p35's "[Bobkov and Ledoux, 2009b]" stood a citation away and was no one's
    const prev = qq >= 0 ? END.exec(pg.points[qq]!.name) : null
    if (prev && Number(prev[2]) !== id) {
      const mine = `u${prev[2]}`,
        L = lead.glyphs[0]![1],
        before = L > 0 ? gOwn[p - 1]![L - 1] : null
      const its =
        before === mine ||
        (before === null && passed.some((x) => x.unit === Number(prev[2]) && L - 1 >= x.from && L - 1 < x.to))
      let k = 0,
        left = its ? pg.glyphs[L - 1] : null
      while (left && k < lead.glyphs.length) {
        const G = pg.glyphs[lead.glyphs[k]![1]]!
        if (
          !HEAD_PUNCT.test((G.u ?? '').normalize('NFKC')) ||
          G.x0 - left.x1 >= HEAD_ABUT * Math.max(G.size, left.size) ||
          Math.abs(G.y - left.y) >= 0.5 * Math.max(G.size, left.size)
        )
          break
        left = G
        k++
      }
      if (k) {
        claim({ glyphs: lead.glyphs.slice(0, k) }, mine, 'u')
        lead.glyphs = lead.glyphs.slice(k)
      }
      if (!lead.glyphs.length) continue
    }
    const cell = units?.[id]?.kind === 'cell' || pt(s).name.startsWith('t')
    if (units && !cell && opensUnmarked(units[id], id)) {
      let k = 0
      // (the label ends at a word's end: the next glyph a gap of a fifth of an em or more after it, or none)
      const G = (j: number) => pg.glyphs[lead.glyphs[j]![1]]!
      const wordEnd = (j: number) =>
        j === lead.glyphs.length ||
        G(j).x0 - G(j - 1).x1 >= 0.2 * Math.max(G(j).size, G(j - 1).size) ||
        !/\S/.test(G(j).u ?? '')
      for (let j = lead.glyphs.length; j > 0; j--)
        if (
          wordEnd(j) &&
          isLabelForm(
            lead.glyphs
              .slice(0, j)
              .map(([, i]) => pg.glyphs[i]!.u ?? '')
              .join(''),
            units[id]?.bracketed === true,
            form,
          )
        ) {
          k = j
          break
        }
      const lb = k ? boxesFrom(stopBox) : []
      if (lb === null) continue
      if (k) claim({ glyphs: lead.glyphs.slice(0, k), boxes: lb }, `u${id}.l`, 'l')
      // (past the label, the glyphs that set the unit's leading text symbols, in their order from the first, are its text's: an
      // affiliation's `\\{kahe, …\\}`, 1512.03385v1 u321, whose "{" stood under its drawing in its placeholders' group)
      for (const x of headSymbolsOf(units[id])) {
        const n = settingOf(lead.glyphs.slice(k), x.sym)
        if (!n) break
        claim({ glyphs: lead.glyphs.slice(k, k + n) }, `u${id}`, 'p')
        symbolsInText.add(`${id}.${x.k}`)
        k += n
      }
      if (k < lead.glyphs.length) claim({ glyphs: lead.glyphs.slice(k) }, `u${id}.p`, 'p')
      continue
    }
    const bx = boxesFrom(stopBox)
    if (bx === null) continue
    claim({ glyphs: lead.glyphs, boxes: bx }, `u${id}.l`, 'l')
  }

  // ---- a cell's lead macro: a cell that opens with a placeholder of no mark of its own (\\CompletionTokenCap{}, \\#,
  // \\bertbase, \\texttt{max\\_tokens}, \\dprime{}) has that ink set before its start mark, on its line, after the point before
  // it. A cell takes no label, and what stands before it on its line may be an unmarked cell's (a number), however close the
  // columns (\\tabcolsep 2pt, @{}): so the placeholder's ink is told by its TEXT alone — the text the marking's probe showed the
  // placeholder sets (`texts`, marks/marks.ts readInkTexts: "1,024", "max_tokens", a formula's glyph it spells no character of as
  // INK_ANY, one glyph) or a text symbol's (\\# "#") — the glyphs right before the start, in stream order, that spell exactly it
  // (marks/marks.ts leadStep), none of them CELL_ABUT of an em or more from the next, on the start's line, in its region, in no
  // group. Where the text is not known or the glyphs there are not it, the cell is the original's (leadUnmarked);
  // 2610.21098v1 p13, 2610.21176v1 p13
  const cellLead = new Set<number>()
  /** the text a unit's unmarked lead placeholders set, NFKC with no white space, and its parts in order (each `symbol` where
   *  it is a text symbol's), or null where one is not known — or where a footnote's call stands among them, whose ink would
   *  stand between them and the start, and the text holds INK_ANY, which could be read from that ink */
  const norm = (t: string): string => t.normalize('NFKC').replace(/\s/gu, '')
  const leadText = (
    u: OwnUnit | undefined,
    id: number,
  ): { text: string; parts: { text: string; symbol: boolean }[] } | null => {
    let out = '',
      footnote = false
    const parts: { text: string; symbol: boolean }[] = []
    for (let k = 0; k < (u?.pieces?.length ?? 0); k++) {
      const piece = u!.pieces![k]!
      if (piece?.t === 'text') {
        if (/\S/.test(typeof piece.s === 'string' ? piece.s : '')) break
        continue
      }
      const c = classOf(piece)
      if (!c) continue
      if (c === 'footnote') {
        footnote = true
        break
      }
      if (where.has(`p${id}.${k}a`) || where.has(`p${id}.${k}b`)) break
      const sym = symbolText(piece.src),
        t = texts?.get(piece.src) ?? sym
      if (typeof t !== 'string') return null
      if (norm(t)) parts.push({ text: norm(t), symbol: sym !== null })
      out += t
    }
    out = norm(out)
    if (footnote && out.includes(INK_ANY)) return null
    return out ? { text: out, parts } : null
  }
  for (const [id, { s }] of textOf) {
    if (!s || !units || !(units[id]?.kind === 'cell' || pt(s).name.startsWith('t')) || !opensUnmarked(units[id], id))
      continue
    if (work > OWN_WORK) {
      unit(id).unhidden ??= 'marks'
      continue
    }
    const lead = leadText(units[id], id)
    if (lead === null) continue
    const want = lead.text
    const [p, q] = s,
      pg = pages[p - 1]!,
      S = pt(s),
      r = at(s),
      R = regions[p - 1]!
    if (S.glyph >= pg.glyphs.length) continue
    const F = pg.glyphs[S.glyph]!,
      from = q > 0 ? pg.points[q - 1]!.glyph : 0
    // (each glyph of the run and the characters of the text it took, a formula's glyph one)
    const run: Place[] = [],
      took: number[] = []
    let right = F,
      end = want.length
    work += S.glyph - from
    for (let g = S.glyph - 1; g >= from && end > 0; g--) {
      const G = pg.glyphs[g]!
      if (R.glyph[g] !== r || gOwn[p - 1]![g] !== null || Math.abs(G.y - F.y) >= 0.5 * Math.max(G.size, F.size)) break
      if (right.x0 - G.x1 >= CELL_ABUT * Math.max(G.size, right.size)) break
      const e = leadStep(want, end, norm(G.u ?? ''))
      if (e < 0) break
      run.push([p, g])
      took.push(end - e)
      end = e
      right = G
    }
    if (end !== 0) continue
    // (each part its own: a text symbol's (\\#) with the text — the layer draws it as its character in the translation, never
    // from a crop, so its ink is hidden whenever the cell is drawn —, a macro's, which glyphPiecesOf finds by the same text,
    // a crop, the placeholder's `.p`: a mixed lead all `.p` would leave the "#" under the drawn one)
    run.reverse()
    took.reverse()
    let w = 0
    for (const part of lead.parts) {
      const mine: Place[] = []
      let n = 0
      while (w < run.length && n < part.text.length) {
        n += took[w]!
        mine.push(run[w++]!)
      }
      // (the blank glyphs after a part: its own)
      while (w < run.length && took[w] === 0) mine.push(run[w++]!)
      if (part.symbol) claim({ glyphs: mine }, `u${id}`, 'u')
      else claim({ glyphs: mine }, `u${id}.p`, 'p')
    }
    cellLead.add(id)
  }

  // ---- the placeholders
  // (the erasure's reading: stream.ts ownedOf `erasure`, a piece's ink found exactly where the reading without it leaves it LOST;
  // and the displays units open with, by their start marks, `leads` below)
  const heads = units ? headsOf(units, new Set(where.keys())) : null
  const streamed = follows || heads ? pages.map((pg, i) => streamPage(pg, i)) : null
  const owned = follows ? ownedOf(streamed!, { follows, erasure: true, heads, headInk }) : null
  for (const [name, list] of where) {
    const m = OPENING.exec(name)
    if (!m) continue
    const id = Number(m[2])
    if (work > OWN_WORK) {
      if (unitOf.has(id)) unit(id).unhidden ??= 'marks'
      continue
    }
    let e: (Taken & { how?: number; toText?: true }) | null = null
    let lost = false
    if (owned) {
      const x = owned.get(name)
      if (x && x.how < OWNED) e = { ...x }
      else if (x && x.how > OWNED) lost = true
    } else if (list.length === 1) {
      const close = where.get(`${m[1]}${m[2]}.${m[3]}b`) ?? []
      const A = list[0]!,
        r = at(A)
      if (close.length === 1 && !before(close[0]!, A) && at(close[0]!) === r && (close[0]![0] === A[0] || r % 2 === 1))
        e = { ...take(A, close[0]!, r), how: OWNED_HOW.indexOf('closed') }
      else if (close.length === 0) {
        // an opening alone: to the next point in its region (a bracket's, a name's and a point another reader reads alone passed
        // over: stream.ts READ_ALONE)
        let B: Place | null = null
        for (let p = A[0]; p <= P && !B; p++) {
          const pts = pages[p - 1]!.points
          for (let q = p === A[0] ? A[1] + 1 : 0; q < pts.length; q++)
            if (!BRACKET.test(pts[q]!.name) && !READ_ALONE.test(pts[q]!.name) && regions[p - 1]!.at[q] === r) {
              B = [p, q]
              break
            }
          if (r % 2 === 0) break
        }
        if (B) e = take(A, B, r)
      }
      if (!e) lost = true
    }
    // (a text symbol's own glyph, those of its ink from the first that set its character, is its unit's text: the layer draws a text
    // symbol as its character, never from a crop, so its ink is hidden with the text wherever the unit is drawn, as a cell's lead
    // symbol's is above. In the placeholders' group it would stand under the drawing where no other piece of the unit moved on its
    // page: 2610.19159v1 p153u1701's `<`. A text symbol sets its character and nothing else, so what a reading
    // took past those glyphs is no ink of its: an opening point alone (`\\}` ends in a control symbol, and has no closing mark) reads
    // to its unit's next mark, past the box it ends (2610.21477v1 u42's `\\}` took the next box's title, "(3) Extraction Prompt",
    // into its placeholders' group, hidden wherever another piece of u42 moved on the page). Where the reading does not begin with
    // the character (a rule's `\\_` under OT1), it is the placeholder's
    const k = Number(m[3]),
      piece = units?.[id]?.pieces?.[k],
      sym = piece?.t === 'ph' ? symbolText(piece.src) : null
    if (e && sym !== null) {
      const n = settingOf(e.glyphs, sym)
      // (the glyphs the placeholder would have taken, as it takes them, given to the text's group instead of its placeholders')
      if (n > 0) {
        claim({ glyphs: e.glyphs.slice(0, n) }, `u${id}`, 'p')
        symbolsInText.add(`${id}.${k}`)
        e = null
      }
    }
    // (an image its own only where its reading is bounded by TeX's facts on both sides: its closing point, or the text after it in
    // its unit; one that runs on to its unit's next mark may pass over a figure TeX set there, 2010.11929v2's wrapfigure after
    // `\subsection{Inspecting \oursfull{}}`; one past its column's end to the text after it is bounded: stream.ts Owned.toText)
    if (e) claim(e, `u${id}.p`, BOUNDED.has(e.how) || e.toText ? 'p' : 'q')
    // a placeholder whose ink cannot be told apart is in the text's range: hidden with it, it could not be kept in place, and the
    // spell check reads no symbol (=, ×, †): its unit is the original's
    else if (lost && unitOf.has(id) && !unitOf.get(id)!.unhidden && textOf.has(id)) unit(id).unhidden = 'marks'
  }

  // ---- a footnote's call after the unit's last word that TeX gave no mark: its mark, the raised glyphs right after the
  // unit's end mark, on the end mark's line, in its region, in no group — `u<id>.p`, which the instrument gives the call's piece
  // (instrument/instrument.ts glyphPiecesOf): 2610.35877v1's abstract ends `step.\footnotemark`, TeX's answer for the call
  // `00000020` (a mark around it moves the word after it), and the "1" its translation draws again would stand under it
  for (const [id, { e }] of textOf) {
    const pieces = units?.[id]?.pieces
    if (!e || !Array.isArray(pieces)) continue
    const last = pieces.findLastIndex((q) => q.t === 'text' && /\S/.test(typeof q.s === 'string' ? q.s : ''))
    const tails = pieces.map((q, k) => [q, k]).filter(([q, k]) => k > last && classOf(q) !== null)
    if (
      last < 0 ||
      !tails.length ||
      !tails.every(
        ([q, k]) =>
          q.t === 'ph' && classOf(q) === 'footnote' && !where.has(`n${id}.${k}a`) && !where.has(`n${id}.${k}b`),
      )
    )
      continue
    if (work > OWN_WORK) break
    const [p] = e,
      pg = pages[p - 1]!,
      E = pt(e),
      r = at(e),
      R = regions[p - 1]!,
      L = pg.glyphs[E.glyph - 1]
    if (!L) continue
    const run: Place[] = []
    let edge = L.x1
    for (let g = E.glyph; g < pg.glyphs.length; g++) {
      const G = pg.glyphs[g]!
      work++
      if (
        R.glyph[g] !== r ||
        gOwn[p - 1]![g] !== null ||
        !(G.y - L.y >= RAISED * L.size) ||
        G.y - L.y > L.size ||
        G.x0 - edge > CELL_ABUT * L.size
      )
        break
      run.push([p, g])
      edge = G.x1
    }
    if (run.length) claim({ glyphs: run }, `u${id}.p`, 'p')
  }

  // ---- the closing punctuation TeX sets after a unit's end mark: the glyphs right after the mark, on its line, in its
  // region, in no group, each of TAIL_PUNCT right of the glyph before it and within HEAD_ABUT of its own em of it, the first
  // after the unit's own (its text's or a placeholder's): the unit's text, so that its group hides what the layer draws again
  // after the translation (the unit's tail, Placed.tail). The labels' walk gives them to it where the next unit begins on that
  // line; where the head breaks its line after the note (thmtools' headpunct `\\`), none reaches them, and 2501.14787v1 p10's
  // ")" after "Vector Space" would stand beside the note's translation drawn with its own. After the labels and the
  // placeholders, so that a mark the labels' walk gave a unit or a label stays theirs, and the glyph before it may be a
  // placeholder's
  for (const [id, { e }] of textOf) {
    if (!e || work > OWN_WORK) continue
    const [p] = e,
      pg = pages[p - 1]!,
      E = pt(e),
      r = at(e),
      R = regions[p - 1]!,
      G = gOwn[p - 1]!,
      mine = `u${id}`
    let left = E.glyph - 1
    if (left < 0 || (G[left] !== mine && G[left] !== `${mine}.p`)) continue
    const run: Place[] = []
    for (let g = E.glyph; g < pg.glyphs.length; g++) {
      const A = pg.glyphs[g]!,
        L = pg.glyphs[left]!
      work++
      // (right of the glyph before it, and within the gap at its own size, so that a placeholder set large before it widens
      // nothing)
      if (
        R.glyph[g] !== r ||
        G[g] !== null ||
        !TAIL_PUNCT.test(A.u ?? '') ||
        (A.x0 + A.x1) / 2 <= L.x1 ||
        A.x0 - L.x1 >= HEAD_ABUT * A.size ||
        Math.abs(A.y - L.y) >= 0.5 * Math.max(A.size, L.size)
      )
        break
      run.push([p, g])
      left = g
    }
    if (run.length) claim({ glyphs: run }, mine, 'u')
  }

  // ---- the names
  /** each name's group and its page, for its counter (below) */
  const named: [group: string, page: number][] = []
  for (const [name, list] of where) {
    const m = NAME_START.exec(name)
    if (!m || list.length !== 1 || work > OWN_WORK) continue
    const close = where.get(`n${m[1]}.${m[2]}.e`) ?? []
    if (close.length !== 1 || before(close[0]!, list[0]!) || at(close[0]!) !== at(list[0]!)) continue
    claim(take(list[0]!, close[0]!, at(list[0]!)), `n${m[1]}`, 'n')
    named.push([`n${m[1]}`, list[0]![0]])
  }

  // ---- the units whose text TeX set turned (TURNED): TeX sets a box level and turns it (\rotatebox, a sideways float), so that
  // every glyph of its text is a turned one (pageInk's `turned`, ink.ts turnedGlyph: a rotation of the page's axes, no mirror
  // nor shear) and none is level. A unit whose range holds no level glyph of ink and turned ones in its region takes them as
  // its text by the same rules as level ones: those between its points (by their boxes' places in the stream, a turned glyph's
  // box painted where it is shown), those between a placeholder's two points its placeholder's (MR 4, the closed reading), and a
  // caption's label those from TeX's label point to its start (MR 5). Its turn is the one direction of its text's glyphs; where
  // they share none, the unit is left as it was (`spell`: its level glyphs spell nothing), counted. A unit with level text is
  // read as before: the turned glyphs in its range (a figure's axis title TeX set inside a paragraph's range) are none of its
  const tr = turned
    ? readTurned({
        pages,
        regions,
        gOwn,
        tOwn,
        where,
        textOf,
        units,
        refused: (id) => !!unitOf.get(id)?.unhidden,
        budget: OWN_WORK - work,
      })
    : { units: new Map<number, [number, number]>(), mixed: 0, work: 0 }
  work += tr.work
  const turnedUnits = tr.units,
    turnedMixed = tr.mixed

  // ---- each unit's groups and pages, and the spell check (§1.3)
  const text = new Map<number, Place[]>(),
    label = new Map<number, Place[]>()
  const { text: turnedText, label: turnedLabel } = turnedListsOf(tOwn, unit)
  for (let p = 1; p <= P; p++) {
    const G = gOwn[p - 1]!
    for (let i = 0; i < G.length; i++) {
      const g = G[i]!
      if (g === null || g[0] !== 'u') continue
      const dot = g.indexOf('.'),
        id = Number(dot < 0 ? g.slice(1) : g.slice(1, dot))
      const u = unit(id)
      u.groups.add(g)
      u.pages.add(p)
      if (dot < 0) (text.get(id) ?? text.set(id, []).get(id)!).push([p, i])
      else if (g.endsWith('.l')) (label.get(id) ?? label.set(id, []).get(id)!).push([p, i])
    }
    for (const g of bOwn[p - 1]!) {
      if (g === null || g[0] !== 'u') continue
      const dot = g.indexOf('.'),
        id = Number(dot < 0 ? g.slice(1) : g.slice(1, dot))
      unit(id).groups.add(g)
      unit(id).pages.add(p)
    }
  }
  const spell: number[] = [],
    leaks: number[] = []
  let labelKept = 0
  /** whether a unit's pieces open (before any text but white space) with a placeholder that has no mark of its own, and ink in
   *  no group stands on its start's line before its start mark, back to the point before it: that placeholder's, set before the
   *  mark (an inkless one — \\hline, \\fontsize, \\boldmath — leaves none there, and a label's is its unit's `.l`) */
  function leadUnmarked(u: OwnUnit | undefined, id: number): boolean {
    if (!opensUnmarked(u, id)) return false
    const t = textOf.get(id)
    if (!t?.s) return false
    const [p, q] = t.s,
      pg = pages[p - 1]!,
      S = pt(t.s),
      R = regions[p - 1]!,
      r = at(t.s)
    if (S.glyph >= pg.glyphs.length) return false
    const F = pg.glyphs[S.glyph]!,
      from = q > 0 ? pg.points[q - 1]!.glyph : 0
    for (let g = S.glyph - 1; g >= from; g--) {
      const G = pg.glyphs[g]!
      if (
        R.glyph[g] === r &&
        gOwn[p - 1]![g] === null &&
        /\S/.test(G.u ?? '') &&
        Math.abs(G.y - F.y) < 0.5 * Math.max(G.size, F.size)
      )
        return true
    }
    return false
  }
  /** whether a unit's lead is a mark TeX set right before its first word: a script (each glyph smaller than the word's first and
   *  off its baseline) of no letter, glued to that glyph (no word's gap between: a fifth of an em, the label's word end above)
   *  and a word's gap or more after what stands before it on its line. TeX set it as the word's, whatever its symbol: Meta FAIR's
   *  \\contributionformat sets `$^{\\dagger}$Corresponding author` after the list's ", " (2604.14228v3 p1), the "†" no label's
   *  form, left the original's ink 33 pt after the note's translation. A mark glued to the word before, a space before this one
   *  (a \\thanks mark after a name), is none of this one's */
  function gluedMark(lead: readonly Place[], id: number): boolean {
    const t = textOf.get(id)
    if (!t?.s) return false
    const [p] = t.s,
      pg = pages[p - 1]!,
      F = pg.glyphs[pt(t.s).glyph]
    if (!F || lead.some(([q]) => q !== p)) return false
    const G = lead.map(([, i]) => pg.glyphs[i]!)
    if (
      /\p{L}/u.test(labelText(G.map((g) => g.u ?? '').join(''))) ||
      !G.every((g) => g.size < F.size && Math.abs(g.y - F.y) > 0.01)
    )
      return false
    const gap = (a: OwnGlyph, b: OwnGlyph) => b.x0 - a.x1 >= 0.2 * Math.max(a.size, b.size)
    if (gap(G.at(-1)!, F)) return false
    const before = lead[0]![1] > 0 ? pg.glyphs[lead[0]![1] - 1] : null
    return (
      !before ||
      !/\S/.test(before.u ?? '') ||
      Math.abs(before.y - F.y) >= 0.5 * Math.max(before.size, F.size) ||
      gap(before, G[0]!)
    )
  }
  /** the released labels' groups: their boxes given back in one pass over the pages' boxes after the check */
  const released = new Set<string>()
  for (const [id, u] of unitOf) {
    if (u.unhidden) continue
    // (a unit the marks name and the units do not: no source to spell it against, so the original's)
    if (units && !units[id]) {
      u.unhidden = 'marks'
      continue
    }
    const src = units
      ? sourceOf(
          units[id],
          (k) => where.has(`p${id}.${k}a`) || where.has(`p${id}.${k}b`),
          cellLead.has(id),
          (k) => symbolsInText.has(`${id}.${k}`),
        )
      : null
    if (src !== null && !spells(id, src)) {
      u.unhidden = 'spell'
      spell.push(id)
      continue
    }
    // (a unit set turned: its turn; its turned label a label's form, else left the original's ink, apart from its text as a
    // turned box's label stands before it)
    if (turnedUnits.has(id)) {
      turnedOwned(u, id, turnedUnits.get(id)!, turnedLabel.get(id), pages, tOwn, (s) =>
        isLabelForm(s, units?.[id]?.bracketed === true, form),
      )
      if (u.labelKept) labelKept++
      continue
    }
    const lead = label.get(id)
    // (a caption's label is TeX's call's, from its label point on, whatever its form: an old AAS class sets "Fig. 1.—")
    if (lead && units?.[id]?.kind !== 'caption') {
      const chars = lead.map(([p, i]) => pages[p - 1]!.glyphs[i]!.u ?? '').join('')
      // the label is no label: its ink left the original's where it stands apart from the text's, else the unit the original
      // (a head's joint after the babel name that leads the unit, its punctuation alone, is a label: the name's lead draws it,
      // the typesetter's lay/lead.ts jointOf; IEEEtran's "—" after "Abstract", amsthm's "." after "Proof")
      // (a lead a call states, set after the author's call, is the author's label whatever its form — a "†" before the name —, but
      // a word the class sets there, no label's form, llncs' and IJCAI's " and " before the last author: left the original's ink
      // where it stands and so to the ink units, translated there, never the author's label, which would keep it English)
      if (
        !isLabelForm(unlettered(chars, units?.[id]?.kind), units?.[id]?.bracketed === true, form) &&
        !(afterName.has(id) && JOINT.test(labelText(chars))) &&
        !(stated.has(id) && !/\p{L}/u.test(labelText(chars))) &&
        !gluedMark(lead, id)
      ) {
        if (!apart(lead, id)) {
          u.unhidden = 'spell'
          spell.push(id)
          continue
        }
        for (const [p, i] of lead) gOwn[p - 1]![i] = null
        // (and every box the label's claim took, the one-ink law's: left in a group no crop draws, it was erased with the
        // unit and drawn by no one)
        released.add(`u${id}.l`)
        u.groups.delete(`u${id}.l`)
        u.labelKept = true
      }
    }
    // (a unit that opens with a placeholder of ink the marker set no mark for, and ink still in no group on its start's line
    // before its start mark — a cell's, where the label rule does not split it, or one its label was left: the placeholder
    // would be drawn over that ink: the original's)
    if (units && !cellLead.has(id) && leadUnmarked(units[id], id)) {
      u.unhidden = 'marks'
      u.labelKept = false
      leaks.push(id)
      continue
    }
    if (u.labelKept) labelKept++
  }
  if (released.size) for (const B of bOwn) for (let b = 0; b < B.length; b++) if (released.has(B[b]!)) B[b] = null
  /** a unit with an end mark alone (a title) whose range, read from the point before it, opens with ink TeX set before it on
   *  lines of its own (amsart's date before its title, a journal's header): where the range's last glyphs spell its source
   *  exactly and every glyph before them stands on no line of theirs, those glyphs are left the page's (no group) and the
   *  title is the rest. Ink on a line of the title's own cannot be told from it: none is trimmed there (2610.20581v1 p1u0) */
  function trimLead(id: number, want: string): boolean {
    // (a title that opens with a placeholder of no mark of its own — \\sysname: before its text — has that ink in this lead,
    // which its source spells as nothing: never released, the title the original's)
    if (units && opensUnmarked(units[id], id)) return false
    const mine = `u${id}`,
      list: Place[] = []
    for (let p = 1; p <= P; p++)
      gOwn[p - 1]!.forEach((g, i) => {
        if (g === mine) list.push([p, i])
      })
    const G = ([p, i]: Place) => pages[p - 1]!.glyphs[i]!
    let acc = '',
      k = list.length
    while (k > 0 && acc.length < want.length) {
      k--
      acc = spellOf(G(list[k]!).u ?? '') + acc
    }
    if (acc !== want || k === 0) return false
    const lead = list.slice(0, k),
      rest = list.slice(k)
    for (const a of lead) {
      if (!/\S/.test(G(a).u ?? '')) continue
      if (rest.some((b) => b[0] === a[0] && Math.abs(G(b).y - G(a).y) < 0.5 * Math.max(G(b).size, G(a).size)))
        return false
    }
    for (const [p, i] of lead) gOwn[p - 1]![i] = null
    text.set(id, rest)
    return true
  }
  /** whether unit id's text glyphs spell its source `src` (sourceOf's): exactly; with a wrapper's own words at its slots
   *  (OPEN_WORDS letters at most, each: siamart's \\funding sets "Funding:" before its argument, 2610.20266v1 p1u0); a title
   *  whose lead TeX set on lines of its own (trimLead); or with lines of their own the source does not spell left the page's
   *  (releaseLines) */
  function spells(id: number, src: Source): boolean {
    const G = ([p, i]: Place) => pages[p - 1]!.glyphs[i]!
    // (a unit set turned: its turned text glyphs, in the stream's order; no line of its is let go, no lead trimmed)
    if (turnedUnits.has(id)) {
      const ink = (turnedText.get(id) ?? []).map(([p, j]) => spellOf(pages[p - 1]!.turned![j]!.u ?? '')).join('')
      return ink === src.text || ink === src.bare || (src.parts.length > 1 && slotted(src.parts, ink))
    }
    const ink = (text.get(id) ?? []).map((a) => spellOf(G(a).u ?? '')).join('')
    if (ink === src.text || ink === src.bare) return true
    if (src.parts.length > 1 && slotted(src.parts, ink)) return true
    const t = textOf.get(id)
    if (t && !t.s && trimLead(id, src.text)) return true
    return releaseLines(id, src.text)
  }
  /** a unit's lines of glyphs its source does not spell, each on a line of its own, left the page's: what TeX shipped in the
   *  unit's range that is no unit's — REVTeX's e-mail notes at a column's foot in mid-paragraph (2610.21765v1 p1u13), a page's
   *  folio after a footnote that runs on to the next page (2610.10069v1 p7u53). Its lines are its glyphs' runs in stream order
   *  on one page and one baseline; one is released where the source does not go on with its letters, no other line of the
   *  unit stands on its baseline where their extents meet, and every line kept that its extent meets on its page stands above
   *  it; every other line must spell the source in order, whole. A unit
   *  with a visible placeholder of no mark of its own is never released from: that ink, in the text's range, may be such a
   *  line, and would be drawn again over the original's */
  function releaseLines(id: number, want: string): boolean {
    if (units && unmarkedPiece(units[id], id)) return false
    const G = ([p, i]: Place) => pages[p - 1]!.glyphs[i]!
    const lines: Place[][] = []
    for (const a of text.get(id) ?? []) {
      const last = lines.at(-1),
        b = last?.at(-1)
      if (b && b[0] === a[0] && Math.abs(G(b).y - G(a).y) < 0.5 * Math.max(G(b).size, G(a).size)) last!.push(a)
      else lines.push([a])
    }
    const box = (l: readonly Place[]) => {
      let x0 = Infinity,
        x1 = -Infinity
      for (const a of l) {
        x0 = Math.min(x0, G(a).x0)
        x1 = Math.max(x1, G(a).x1)
      }
      return { p: l[0]![0], y: G(l[0]!).y, size: G(l[0]!).size, x0, x1 }
    }
    const boxes = lines.map(box)
    const alone = (k: number) =>
      boxes.every(
        (o, m) =>
          m === k ||
          o.p !== boxes[k]!.p ||
          Math.abs(o.y - boxes[k]!.y) >= 0.5 * Math.max(o.size, boxes[k]!.size) ||
          o.x1 <= boxes[k]!.x0 ||
          boxes[k]!.x1 <= o.x0,
      )
    let j = 0
    const released: number[] = []
    for (let k = 0; k < lines.length; k++) {
      const t = lines[k]!.map((a) => spellOf(G(a).u ?? '')).join('')
      if (want.startsWith(t, j)) {
        j += t.length
        continue
      }
      if (!alone(k)) return false
      released.push(k)
    }
    if (j !== want.length || !released.length) return false
    const out = new Set(released)
    // (and each stands below every line kept that its extent meets on its page: a column's foot, a page's — a line of words
    // TeX set above or among the unit's own, a wrapper's heading line, may be in the layout's frame of the unit, and the
    // translation drawn over it)
    const meets = (o: ReturnType<typeof box>, b: ReturnType<typeof box>) => o.p === b.p && o.x0 < b.x1 && b.x0 < o.x1
    for (const k of out) if (boxes.some((o, m) => !out.has(m) && meets(o, boxes[k]!) && o.y < boxes[k]!.y)) return false
    for (const k of out) for (const [p, i] of lines[k]!) gOwn[p - 1]![i] = null
    text.set(id, lines.filter((_, k) => !out.has(k)).flat())
    return true
  }
  /** whether a unit holds a visible placeholder (a text symbol aside, which sets a letter among the text's) with no mark of its
   *  own */
  function unmarkedPiece(u: OwnUnit | undefined, id: number): boolean {
    if (!Array.isArray(u?.pieces)) return false
    return u.pieces.some((piece, k) => {
      const c = inkClassOf(piece)
      if (!c || symbolText(piece.src) !== null) return false
      const n = c === 'footnote' ? 'n' : 'p'
      return !where.has(`${n}${id}.${k}a`) && !where.has(`${n}${id}.${k}b`)
    })
  }
  /** whether a label's glyphs stand apart from the unit's text glyphs on their pages (no two boxes meet) */
  function apart(lead: readonly Place[], id: number): boolean {
    const mine = `u${id}`
    for (const [p, i] of lead) {
      const a = pages[p - 1]!.glyphs[i]!
      const G = gOwn[p - 1]!,
        glyphs = pages[p - 1]!.glyphs
      for (let j = 0; j < G.length; j++) {
        if (G[j] !== mine) continue
        const b = glyphs[j]!
        if (
          Math.min(a.x0, a.ix0 ?? a.x0) < Math.max(b.x1, b.ix1 ?? b.x1) &&
          Math.min(b.x0, b.ix0 ?? b.x0) < Math.max(a.x1, a.ix1 ?? a.x1) &&
          a.bottom < b.top &&
          b.bottom < a.top
        )
          return false
      }
    }
    return true
  }
  // (a unit set turned that the spell check left the original's owns none of its turned glyphs: no reader takes them for its)
  releaseTurned(
    [...turnedUnits.keys()].filter((id) => !!unitOf.get(id)?.unhidden),
    tOwn,
    unitOf,
  )
  const unhidden: Record<string, number> = Object.fromEntries(UNHIDDEN.map((k) => [k, 0]))
  for (const u of unitOf.values()) if (u.unhidden) unhidden[u.unhidden]!++
  spell.sort((a, b) => a - b)
  leaks.sort((a, b) => a - b)
  // ---- a display its unit opens with, which the marking passes over (marks/marks.ts headsOf): TeX ships it in the paragraph
  // it begins, right before its unit's start mark (stream.ts headInk). Its glyphs no group's, none wrapped — the layer
  // draws such a display as the original's ink, never erasing it, which a group hidden with its unit's placeholders would — but
  // its unit's placeholders' for the ledger (`leads`: per page, glyph -> `u<id>.p`), so that no ink unit nor kept block is made
  // of it: it is its unit's display, a block of its own in the light map (2501.14787v1 p24u193 had three kept blocks of it)
  const leads = pages.map(() => new Map<number, string>())
  const found = heads ? (owned ?? ownedOf(streamed!, { follows: () => null, heads })) : null
  for (const [name, e] of found ?? []) {
    const m = OPENING.exec(name)
    if (!m || where.has(name) || e.how >= OWNED) continue
    for (const [p, g] of e.glyphs) if (gOwn[p - 1]![g] === null) leads[p - 1]!.set(g, `u${m[2]}.p`)
  }
  // ---- each name's counter: the counter TeX set after it on its line, no unit's once the units have let go of what is
  // not theirs (a heading's range from its start mark held IEEEtran's "A" on the line before its title, which its spelling let
  // go), in the name's column: the name's, so that the layer sets it after the name's word instead of leaving it at its own place
  // past a gap (marks/names.ts counterAfter; locate's member of the name reads them as its counter, `counterA`)
  for (const [group, p] of named) {
    const G = pages[p - 1]!.glyphs,
      O = gOwn[p - 1]!,
      colOf = columnsAt(pages[p - 1]!)
    let last = -1,
      x0 = Infinity
    for (let g = 0; g < G.length; g++)
      if (O[g] === group) {
        x0 = Math.min(x0, G[g]!.x0)
        if (last < 0 || G[g]!.x1 > G[last]!.x1) last = g
      }
    if (last < 0) continue
    const col = colOf(x0, G[last]!.x1)
    const y = G[last]!.y,
      size = G[last]!.size,
      next: number[] = []
    for (let g = 0; g < G.length; g++)
      if (
        O[g] !== group &&
        /\S/.test(G[g]!.u ?? '') &&
        Math.abs(G[g]!.y - y) < 0.25 * Math.max(G[g]!.size, size, 5) &&
        (G[g]!.x0 + G[g]!.x1) / 2 > G[last]!.x1
      )
        next.push(g)
    next.sort((a, b) => G[a]!.x0 - G[b]!.x0 || a - b)
    const k = counterAfter(
      G[last]!.x1,
      size,
      next.map((g) => G[g]!),
    )
    if (k && next.slice(0, k).every((g) => O[g] === null && colOf(G[g]!.x0, G[g]!.x1) === col))
      for (const g of next.slice(0, k)) O[g] = group
  }
  // ---- each name's number: the number TeX set right before it at its line's start (a heading its class numbers itself:
  // spconf.sty's thebibliography sets \section{References}, "9." and \hskip 0.6em before the word, 2610.20967v1), no unit's, in
  // the name's column, TeX's stream setting nothing between it and the name's first glyph: the name's label, `n<occ>.l`, so that
  // it moves with the name's word and the line TeX centred is laid whole (marks/names.ts counterBefore). Left the page's, the
  // line would be read off the word alone, justified, and its translation set from the word's start after the number
  for (const [group, p] of named) {
    const G = pages[p - 1]!.glyphs,
      O = gOwn[p - 1]!,
      colOf = columnsAt(pages[p - 1]!)
    let first = -1,
      x1 = -Infinity
    for (let g = 0; g < G.length; g++)
      if (O[g] === group) {
        if (first < 0) first = g
        x1 = Math.max(x1, G[g]!.x1)
      }
    if (first < 0) continue
    const col = colOf(G[first]!.x0, x1)
    const y = G[first]!.y,
      size = G[first]!.size,
      before: number[] = []
    for (let g = 0; g < G.length; g++)
      if (
        O[g] !== group &&
        /\S/.test(G[g]!.u ?? '') &&
        Math.abs(G[g]!.y - y) < 0.25 * Math.max(G[g]!.size, size, 5) &&
        (G[g]!.x0 + G[g]!.x1) / 2 < G[first]!.x0 &&
        colOf(G[g]!.x0, G[g]!.x1) === col
      )
        before.push(g)
    before.sort((a, b) => G[a]!.x0 - G[b]!.x0 || a - b)
    const k = counterBefore(
      G[first]!.x0,
      size,
      before.map((g) => G[g]!),
    )
    // (TeX set the number right before the name: its glyphs the stream's last before the name's first)
    const stream = [...before].sort((a, b) => a - b)
    if (k && stream.every((g, q) => O[g] === null && g === first - stream.length + q))
      for (const g of before) O[g] = `${group}.l`
  }
  oneInk(pages, bOwn)
  return {
    glyphs: gOwn,
    boxes: bOwn,
    turned: tOwn,
    units: unitOf,
    leads,
    stats: {
      units: unitOf.size,
      unhidden,
      spell: spell.slice(0, SPELL_LIST_MAX),
      labelKept,
      leaks: { count: leaks.length, units: leaks.slice(0, SPELL_LIST_MAX) },
      turned: { units: [...unitOf].filter(([, u]) => u.turn).length, mixed: turnedMixed },
    },
  }
}

/** what readTurned reads: ownOf's pages, their regions, its glyphs' and turned glyphs' groups (`tOwn` written here), its points
 *  by name, its units' text ranges, its units, whether a reading before left a unit the original's, the work it may still do */
type TurnedContext = {
  pages: readonly OwnPage[]
  regions: readonly ReturnType<typeof regionsOf>[]
  gOwn: readonly (string | null)[][]
  tOwn: (string | null)[][]
  where: ReadonlyMap<string, Place[]>
  textOf: ReadonlyMap<number, TextRange>
  units: readonly OwnUnit[] | null
  refused: (id: number) => boolean
  budget: number
}
/**
 * The units whose text TeX set turned (TURNED): TeX sets a box level and turns it (\rotatebox, a sideways float), so that every
 * glyph of its text is a turned one (pageInk's `turned`, ink.ts turnedGlyph: a rotation of the page's axes, no mirror nor shear)
 * and none is level. A unit whose range holds no level glyph of ink and turned ones in its region takes them as its text by
 * the same rules as level ones: those between its points (by their boxes' places in the stream, a turned glyph's box painted
 * where it is shown), those between a placeholder's two points its placeholder's (MR 4, the closed reading), and a caption's
 * label those from TeX's label point to its start (MR 5), each written to `tOwn`. Its turn is the one direction of its text's
 * glyphs; where they share none, the unit is left as it was (its level glyphs spell nothing: `spell`), counted (`mixed`). A
 * unit with level text, or one a reading before left the original's (a placeholder whose ink cannot be told apart), is read
 * as it was: the turned glyphs in its range (a figure's axis title TeX set inside a paragraph's range) are none of its.
 * Returns each unit's turn by id, the count of those left, and the glyphs visited
 */
function readTurned(c: TurnedContext): { units: Map<number, [number, number]>; mixed: number; work: number } {
  const { pages, regions, gOwn, tOwn, where, units } = c
  const out = new Map<number, [number, number]>()
  let mixed = 0,
    work = 0
  const pt = ([p, q]: Place): InkPoint => pages[p - 1]!.points[q]!
  const at = ([p, q]: Place): number => regions[p - 1]!.at[q]!
  const before = (a: Place, b: Place): boolean => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])
  const turnedOf = (p: number, b0: number, b1: number, r: number): number[] => {
    const T = pages[p - 1]!.turned ?? [],
      R = regions[p - 1]!,
      list: number[] = []
    work += T.length
    for (let j = 0; j < T.length; j++) {
      const b = T[j]!.box
      if (b >= b0 && b < b1 && R.box[b] === r && tOwn[p - 1]![j] === null) list.push(j)
    }
    return list
  }
  for (const [id, { s, e }] of [...c.textOf].sort((a, b) => a[0] - b[0])) {
    if (!s || s[0] !== e[0] || !pages[s[0] - 1]!.turned?.length || work > c.budget || c.refused(id)) continue
    const p = s[0],
      G = gOwn[p - 1]!,
      pg = pages[p - 1]!
    if (G.some((g, i) => g === `u${id}` && /\S/.test(pg.glyphs[i]!.u ?? ''))) continue
    const r = at(s)
    const mine = turnedOf(p, pt(s).box, pt(e).box, r)
    const dirs = mine.filter((j) => !pg.turned![j]!.blank).map((j) => pg.turned![j]!)
    if (!dirs.length) continue
    const [ux, uy] = [dirs[0]!.ux, dirs[0]!.uy]
    if (dirs.some((t) => Math.abs(t.ux - ux) > TURN_SAME || Math.abs(t.uy - uy) > TURN_SAME)) {
      mixed++
      continue
    }
    for (const j of mine) tOwn[p - 1]![j] = `u${id}`
    // (its placeholders' turned glyphs: between each one's two points on its page)
    for (const [name, list] of where) {
      const m = OPENING.exec(name)
      if (!m || Number(m[2]) !== id || list.length !== 1 || list[0]![0] !== p) continue
      const close = where.get(`${m[1]}${m[2]}.${m[3]}b`) ?? []
      if (close.length !== 1 || close[0]![0] !== p || before(close[0]!, list[0]!)) continue
      for (const j of mine)
        if (pg.turned![j]!.box >= pt(list[0]!).box && pg.turned![j]!.box < pt(close[0]!).box)
          tOwn[p - 1]![j] = `u${id}.p`
    }
    // (a caption's label: from TeX's label point before its start, past no end point, to the start)
    if (units?.[id]?.kind === 'caption')
      for (let q = s[1] - 1; q >= 0; q--) {
        const X = pg.points[q]!
        if (END.test(X.name)) break
        if (LABEL_POINT.test(X.name)) {
          for (const j of turnedOf(p, X.box, pt(s).box, r)) tOwn[p - 1]![j] = `u${id}.l`
          break
        }
      }
    out.set(id, [ux, uy])
  }
  return { units: out, mixed, work }
}
/** a unit set turned that spells its source: its turn stated; its turned label a label's form (`labelForm`), else left the
 *  original's ink, apart from its text as a turned box's label stands before it (`labelKept`) */
function turnedOwned(
  u: UnitOwned,
  id: number,
  turn: [number, number],
  label: readonly Place[] | undefined,
  pages: readonly OwnPage[],
  tOwn: (string | null)[][],
  labelForm: (s: string) => boolean,
): void {
  u.turn = turn
  if (!label || labelForm(label.map(([p, j]) => pages[p - 1]!.turned![j]!.u ?? '').join(''))) return
  for (const [p, j] of label) tOwn[p - 1]![j] = null
  u.groups.delete(`u${id}.l`)
  u.labelKept = true
}
/** the turned glyphs of units `ids` given back to no group (`tOwn`), their groups cleared */
function releaseTurned(
  ids: readonly number[],
  tOwn: (string | null)[][],
  unitOf: ReadonlyMap<number, UnitOwned>,
): void {
  for (const id of ids) {
    for (const T of tOwn)
      for (let j = 0; j < T.length; j++) if (T[j] === `u${id}` || T[j]?.startsWith(`u${id}.`)) T[j] = null
    unitOf.get(id)?.groups.clear()
  }
}
/** each unit's turned text glyphs and turned label glyphs ([page, index among the page's turned]) by id, its groups and pages
 *  added to its ownership (`unit`) */
function turnedListsOf(
  tOwn: readonly (string | null)[][],
  unit: (id: number) => UnitOwned,
): { text: Map<number, Place[]>; label: Map<number, Place[]> } {
  const text = new Map<number, Place[]>(),
    label = new Map<number, Place[]>()
  tOwn.forEach((T, i) => {
    for (let j = 0; j < T.length; j++) {
      const g = T[j]
      if (g === null || g === undefined) continue
      const dot = g.indexOf('.'),
        id = Number(dot < 0 ? g.slice(1) : g.slice(1, dot))
      const u = unit(id)
      u.groups.add(g)
      u.pages.add(i + 1)
      if (dot < 0) (text.get(id) ?? text.set(id, []).get(id)!).push([i + 1, j])
      else if (g.endsWith('.l')) (label.get(id) ?? label.set(id, []).get(id)!).push([i + 1, j])
    }
  })
  return { text, label }
}

/**
 * One included graphic is one ink: every box a placed form paints (pageInk's `boxForms`, the form XObject's outermost `Do`, one
 * number each time it is painted: a form reused is each placement) is owned whole by the one piece TeX set it in. A `Do` stands
 * at one place in the stream, so the claims by points give its boxes one owner; what a reading of a part of it leaves (a box no
 * claim took) is that owner's too. Where its boxes hold two owners the placement is left as the claims made it (the wrap refuses
 * a form partly owned). 2611.18114v1's \\afficon logos in its affiliations: a logo's bar under the line's baseline was read as
 * the text's rule and its crown as no one's, and the page was refused
 */
function oneInk(pages: readonly OwnPage[], bOwn: (string | null)[][]) {
  pages.forEach((pg, i) => {
    const forms = pg.forms
    if (!forms?.length) return
    const owner = new Map<number, string | null | undefined>() // placement -> its one owner, undefined none yet, null two
    for (let b = 0; b < forms.length; b++) {
      const f = forms[b] ?? 0,
        g = bOwn[i]![b] ?? null
      if (!f || g === null) continue
      const o = owner.get(f)
      if (o === undefined) owner.set(f, g)
      else if (o !== g) owner.set(f, null)
    }
    for (let b = 0; b < forms.length; b++) {
      const o = owner.get(forms[b] ?? 0)
      if (o && ((pg.paths[b] ?? -1) >= 0 || pg.paths[b] === IMAGE_BOX)) bOwn[i]![b] = o
    }
  })
}
/**
 * The painted rules of `boxes` ([page, index] of `pages`' boxes) that stand on a line of `glyphs` ([page, index]): a unit's
 * text's (ownOf), and an ink unit's (locate/ink-units.ts claimInk; 1512.03385v1's Table 1 caption, whose three OT1 \_ rules
 * would stay under its translation). A rule: a painted box no thicker than RULE_EM of its line's size and at least twice as
 * long as thick, its middle within half a size of the line's baseline, across within the line's glyphs' extent and half a
 * size past either end, painted by no placed form (one included graphic is one ink: oneInk), and no part of a frame: no other
 * thin box of `boxes` that is no such rule meets it within its own
 * thickness (amsthm's \openbox, a \fbox: their upright sides; kept whole the page's; a box behind the text, thick both ways, is
 * none). Nor a box whose paint the ink cannot draw again as it is (`unrepaintable`, pageInk's: a translucent line, one under a
 * blend mode, a pattern's): drawn again under the translation it would be drawn opaque, in a colour it is not, so it is no
 * rule of the line, never erased with its text: the page's ink, where TeX set it (it still tells a frame's part, as any thin
 * box does). A line: the glyphs on one baseline of a page (a placeholder between them, its runs one line). The work is counted as
 * it is done (each glyph and box read, each line and box compared): past `max` the reading stops, `over`, with no rule (a PDF's
 * content is anyone's: a line of 20,000 rules beside 20,000 thin boxes would be 400 million comparisons). Returns
 * { rules, work, over }
 */
export function lineRulesOf(
  pages: readonly {
    glyphs: readonly OwnGlyph[]
    boxes: readonly number[]
    paths: readonly (number | undefined)[]
    forms?: readonly number[]
    unrepaintable?: ReadonlySet<number>
  }[],
  glyphs: readonly Place[],
  boxes: readonly Place[],
  max = Infinity,
): { rules: Place[]; work: number; over: boolean } {
  let work = boxes.length
  const over = () => ({ rules: [], work, over: true })
  // (a path a placed form paints is that form's ink, one included graphic's, never a rule of a line: own.ts oneInk)
  const painted = boxes.filter(([p, b]) => (pages[p - 1]!.paths[b] ?? -1) >= 0 && !(pages[p - 1]!.forms?.[b] ?? 0))
  if (!painted.length) return { rules: [], work, over: work > max }
  const lines: LineRun[] = []
  let last: LineRun | null = null
  for (const [p, g] of glyphs) {
    work++
    const G = pages[p - 1]!.glyphs[g]!
    if (!/\S/.test(G.u ?? '') || !(G.size > 0)) continue
    const on = (l: LineRun) => l.p === p && Math.abs(l.y - G.y) < 0.5 * Math.max(l.size, G.size)
    let l: LineRun | null = last && on(last) ? last : null
    if (!l) {
      work += lines.length
      if (work > max) return over()
      l = lines.find(on) ?? null
    }
    if (l) {
      l.x0 = Math.min(l.x0, G.x0)
      l.x1 = Math.max(l.x1, G.x1)
      l.size = Math.max(l.size, G.size)
      last = l
      continue
    }
    last = { p, y: G.y, size: G.size, x0: G.x0, x1: G.x1 }
    lines.push(last)
  }
  const box = ([p, b]: Place): [x0: number, y0: number, x1: number, y1: number] => {
    const B = pages[p - 1]!.boxes
    return [B[4 * b]!, B[4 * b + 1]!, B[4 * b + 2]!, B[4 * b + 3]!]
  }
  const ruled = new Map<Place, number>()
  let most = 0
  for (const x of painted) {
    work += lines.length
    if (work > max) return over()
    const [x0, y0, x1, y1] = box(x),
      mid = (y0 + y1) / 2,
      w = x1 - x0,
      h = y1 - y0
    const l = lines.find(
      (l) =>
        l.p === x[0] &&
        Math.abs(mid - l.y) < 0.5 * l.size &&
        x0 >= l.x0 - 0.5 * l.size &&
        x1 <= l.x1 + 0.5 * l.size &&
        h <= RULE_EM * l.size &&
        w >= 2 * h,
    )
    if (l) {
      ruled.set(x, l.size)
      most = Math.max(most, l.size)
    }
  }
  if (!ruled.size) return { rules: [], work, over: false }
  // (a frame's part: a thin box of the range that is no such rule, thin at the largest size a rule stands at — each rule then
  // asks it at its own)
  const others = painted.filter((o) => {
    if (ruled.has(o)) return false
    const [a0, b0, a1, b1] = box(o)
    return Math.min(a1 - a0, b1 - b0) <= RULE_EM * most
  })
  const rules: Place[] = []
  for (const [x, size] of ruled) {
    work += others.length
    if (work > max) return over()
    const [x0, y0, x1, y1] = box(x),
      e = y1 - y0
    const framed = others.some((o) => {
      if (o[0] !== x[0]) return false
      const [a0, b0, a1, b1] = box(o)
      return (
        Math.min(a1 - a0, b1 - b0) <= RULE_EM * size && a0 <= x1 + e && x0 - e <= a1 && b0 <= y1 + e && y0 - e <= b1
      )
    })
    if (!framed && !pages[x[0] - 1]!.unrepaintable?.has(x[1])) rules.push(x)
  }
  return { rules, work, over: false }
}

/** the letters a wrapper's own words may take at its slot in the spell check (sourceOf) */
const OPEN_WORDS = 16
/** the steps the slotted reading of one unit may take; past them the unit is not read so (it stays `spell`): a count of
 *  steps; unmeasured */
const SLOT_WORK = 1_000_000
/** whether a unit's letters `ink` are its source's parts in order, a wrapper's slot of at most OPEN_WORDS letters between each
 *  two (a run of empty parts one slot): read by the places each part may end at, a part at a time — bounded by the ink's length
 *  and SLOT_WORK, never a backtracking search (seven \\emph{a} and 51 letters of ink took a regular expression over a
 *  second) */
function slotted(parts: readonly string[], ink: string): boolean {
  const SLOT = null,
    tokens: (string | null)[] = [parts[0]!]
  for (let k = 1; k < parts.length; k++) {
    if (tokens.at(-1) !== SLOT) tokens.push(SLOT)
    if (parts[k]) tokens.push(parts[k]!)
  }
  let at = new Set([0]),
    work = 0
  for (const t of tokens) {
    const next = new Set<number>()
    for (const x of at) {
      if (t === SLOT) {
        for (let w = 0; w <= OPEN_WORDS && x + w <= ink.length; w++) next.add(x + w)
        work += OPEN_WORDS + 1
      } else {
        if (ink.startsWith(t, x)) next.add(x + t.length)
        work += t.length + 1
      }
      if (work > SLOT_WORK) return false
    }
    if (!next.size) return false
    at = next
  }
  return at.has(ink.length)
}

/** a unit's source text for the spell check, as spellOf reads it, in parts: its `src` where it has one, else its pieces' — a
 *  placeholder dropped, but a text symbol whose glyph is the text's, its character: one of no mark of its own (\\o, \\ss:
 *  `marked(k)` false), whose ink TeX set among the text's (in the unit's lead, before any text, only where `lead`: a cell's lead
 *  ink taken with its text; any other unit's lead ink is its label's or its placeholder's), and one whose own glyph the
 *  placeholders' pass or a unit's lead gave the text (`inText(k)`); and a slot before each wrapper's argument (an `open`
 *  piece: siamart's \\funding{…}), where the macro may set words of its own. Returns { text, bare, parts: [text before the
 *  first slot, …] } (`bare` the text without the symbols: one whose ink an opening alone before it took, `$x$\\o`, is no
 *  text's), or null where there is none */
function sourceOf(
  u: OwnUnit | undefined,
  marked: (k: number) => boolean,
  lead: boolean,
  inText: (k: number) => boolean = () => false,
): Source | null {
  if (!u) return null
  if (typeof u.src === 'string') {
    const t = spellOf(u.src)
    return { text: t, bare: t, parts: [t] }
  }
  if (!Array.isArray(u.pieces)) return null
  const parts = ['']
  let opened = false,
    bare = ''
  u.pieces.forEach((p, k) => {
    if (p?.t === 'text') {
      const s = typeof p.s === 'string' ? p.s : '',
        t = spellOf(utf8(s))
      parts[parts.length - 1] += t
      bare += t
      if (/\S/.test(s)) opened = true
    } else if (p?.t === 'open') parts.push('')
    else if (p?.t === 'ph' && ((!marked(k) && (opened || lead)) || inText(k))) {
      const sym = symbolText(p.src)
      if (sym !== null) parts[parts.length - 1] += spellOf(sym)
    }
  })
  return { text: parts.join(''), bare, parts }
}

/** a page as stream.ts ownedOf reads one: its glyphs' columns (x0, y, size, u) and their count (the page's index, which the
 *  pages' map hands it, unread) */
function streamPage(pg: OwnPage, page?: number): StreamPage
function streamPage(pg: OwnPage): StreamPage {
  const n = pg.glyphs.length
  const x0 = new Float64Array(n),
    y = new Float64Array(n),
    size = new Float64Array(n),
    u = new Array(n)
  pg.glyphs.forEach((g, i) => {
    x0[i] = g.x0
    y[i] = g.y
    size[i] = g.size
    u[i] = g.u ?? ''
  })
  return {
    glyphs: { n, x0, y, size, u },
    boxes: pg.boxes,
    points: pg.points,
    boxAt: Int32Array.from(pg.boxAt ?? []),
    view: pg.view ?? [0, 0, 0, 0],
    paras: pg.paras ?? [],
    ground: (b) => isGround(pg.paths[b] ?? -1),
  }
}
