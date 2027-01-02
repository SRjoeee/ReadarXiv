// Each placeholder's own ink in the marked compile, by content-stream order (PDF-READER §19.9). LAYOUT_TEX sets a point,
// `/axt-<name> ri`, beside each destination it sets (marks/marks.ts POINTS_TEX), and points around each column's body (bs<n>,
// be<n>, in \@makecol, else at \@outputpage) and each float's box (fs<n>, fe<n>); pageInk reads them in order among the glyphs
// and the boxes (ink.ts). A piece's own ink is what the
// content stream shows between its two points: every glyph and rule TeX set for it, its scripts, limits, bars and
// radicals, and nothing of its neighbours', where geometry can only guess. What TeX ships between two points that is
// not the piece's — a page's footnotes and their rule, its running foot and the next page's head, a float shipped in
// mid-paragraph or at a column's head — lies outside the region of its opening point, and is cut: a region is in a
// column's body or not, at a depth of floats.
// Imports a label's form alone (marks/label-form.ts): pure arithmetic over what pageInk read.
import type { InkPoint, PackedGlyphs } from '../ink.ts'
import { isLabelForm, LABEL_NAME, labelText } from '../marks/label-form.ts'

/** a page's glyphs as ownedOf reads them: packGlyphs' columns STREAM_COLUMNS (more may be there) */
export type StreamGlyphs = Pick<PackedGlyphs, 'n' | 'x0' | 'y' | 'size' | 'u'>
/** a page's view as PDF.js gives it (PDFPageProxy.view): x0, y0, x1, y1 */
export type View = readonly [x0: number, y0: number, x1: number, y1: number]
/** a page of the marked compile as pageInk read it, its glyphs packed in stream order (packGlyphs), with its view; its
 *  paragraphs' points (marks/marks.ts POINTS_TEX q<n>), where a display a unit opens with begins */
export interface StreamPage {
  glyphs: StreamGlyphs
  boxes: readonly number[]
  points: readonly InkPoint[]
  boxAt: ArrayLike<number>
  view: View
  paras?: readonly InkPoint[]
  /** whether a box is a ground (doc.ts isGround), no piece's: what a piece's marks bracket is read past it */
  ground?: (box: number) => boolean
}
/** the one unmarked piece after a paper's macro (marks/marks.ts followsOf `split`): its opening mark's name, the text the probe
 *  showed the macro sets, and where text follows the piece, that text as an opening's (`want`, `rest`) and the points that
 *  may end it (`ends`), the three together */
export type Split =
  | { name: string; text: string; want?: undefined; rest?: undefined; ends?: undefined }
  | { name: string; text: string; want: string; rest: string; ends: string[] }
/** what the marking says of a piece with an opening point (marks/marks.ts followsOf): `closing`, it has a closing mark; `want`, the
 *  first WANT characters of the text after it in its unit, '' for none; `ends`, the names of its unit's next marks; `blocked`,
 *  a visible piece with no mark follows it with no text between; `through` (the erasure's), past such pieces, the next marked
 *  piece's opening mark, else null; `rest`, the whole text after it up to its next visible piece as spellOf reads it;
 *  `display`, the piece is a display; `group`, its display group's later displays' opening marks; `split`, the piece after a
 *  paper's macro; `moved`, the punctuation mark its command may set before its own ink */
export interface Follow {
  closing: boolean
  want: string
  rest?: string
  display?: boolean
  ends: string[]
  blocked: boolean
  through?: string | null
  group?: readonly string[]
  split?: Split
  moved?: string
}
/** a display a unit opens with, which the marking passes over (marks/marks.ts headsOf), by its unit's start mark: the opening
 *  mark's name it would have had, its display group's later displays', and whether it is one display of no row break (`whole`) */
export interface Head {
  name: string
  group?: readonly string[]
  whole?: boolean
}
/** a glyph, a box or a point of the pages: its page (1-based) and its index on that page */
export type Place = [page: number, index: number]
/** a piece's own ink (ownedOf): how it was found (OWNED_HOW's index), its glyphs and boxes in stream order */
export interface Owned {
  how: number
  glyphs: Place[]
  boxes: Place[]
  /** a reading past its column's end that the text after it ends (pastColumn, pastNotes): bounded by TeX's facts on both sides,
   *  its opening point and the text after it, as 'open, to the text after it' is on its page (the frame's guard below; own.ts
   *  claims an image for it) */
  toText?: true
}
/** a page's regions (regionsOf): of each glyph, of each box, at each point; whether the page brackets any body */
export interface Regions {
  glyph: Int32Array
  box: Int32Array
  at: Int32Array
  bodies: boolean
}
/** what a caller of ownedPages is handed for each piece found: its name, its entry, the window of pages held */
export type Take = (name: string, e: Owned, pages: readonly StreamPage[]) => void

/** how a piece's ink was found, or why none was: the first OWNED are owned (its glyphs and rules, maybe none), the rest
 *  are not — but 'in the display before it' (OWNED), a later display of a display group, whose ink is the group's first
 *  display's. A piece not owned here keeps no ink of the stream's: of a trailing piece whose text TeX states, the instrument
 *  (instrument.ts tailInkOf) finds the glyphs that spell that text, never a box; a piece whose text is not stated has no ink,
 *  and its unit's lay is unproven */
export const OWNED_HOW = Object.freeze([
  'closed',
  'open, to the text after it',
  "open, to its unit's next mark",
  "open, to its column's end",
  "open, past its column's end",
  'open, with the displays after it',
  'in the display before it',
  'marks out of order',
  'a mark set twice',
  'its marks in two regions',
  'across a page, unbracketed',
  'across a column, unbracketed',
  'closing point not read',
  'open, the next mark on another page',
  'open, an unmarked piece follows',
  "open, the next mark not its unit's",
  'open, the text after it not found',
  'open, nothing before the text after it',
  'more glyphs than a piece may own',
  'past the glyphs a paper may own',
  'ink out of bounds',
] as const)
/** how a piece's ink was found, or why none was */
export type OwnedHow = (typeof OWNED_HOW)[number]
export const OWNED = 6
/** the glyph columns ownedOf reads of a page (ink.ts packGlyphs; own.ts streamPage): a glyph's origin, baseline, size and
 *  character */
export const STREAM_COLUMNS = Object.freeze(['x0', 'y', 'size', 'u'] as const satisfies readonly (keyof StreamGlyphs)[])
const HOW = Object.fromEntries(OWNED_HOW.map((h, i) => [h, i])) as Readonly<Record<OwnedHow, number>>
/** a bracket's point: a column's body (b) or a float's box (f), its start (s) or end (e), by a number */
const BRACKET = /^([bf])([se])(\d+)$/
/** a babel name's point (marks/marks.ts NAMES_TEX): no piece's next mark, its text no unit's */
const NAME_POINT = /^n\d+\.[^.]+\.[se]$/
/** a point one reader reads alone (marks/marks.ts POINTS_TEX): a caption's label's `ka<k>` (own.ts's labels, locate/unread.ts), its
 *  text's `ks<k>` and `kz<k>` (locate/unread.ts), a float of no counter's `fn<n>` (the ledger's); every other reading passes over
 *  it as over a bracket (PDF-READER §18.34) */
export const READ_ALONE = /^(?:k[asz]|fn)\d+$/
/** where other text begins that no unit's mark opens: the start of a babel name that heads a block of its own ("References",
 *  "Abstract", "Proof", marks/marks.ts NAME_MACROS; not a figure's or a table's, which a caption or a formula sets inside its own
 *  text: `\[x=\text{\figurename}\,1\]`), its key in any case (a primitive \uppercase's capitals), and a biblatex entry's
 *  (marks/marks.ts POINTS_TEX `bi<n>`): a piece alone past its unit's end owns nothing past one on its page. The keys are the
 *  caption names' (article.cls's \abstractname, \refname, \contentsname, \listfigurename, \listtablename, \appendixname,
 *  \indexname; book.cls's \bibname; amsthm.sty's \proofname; babel's english.ldf's \prefacename, \glossaryname) */
const BEGINS =
  /^(?:n\d+\.(?:abstract|ref|bib|contents|listfigure|listtable|appendix|index|proof|preface|glossary)\.s|bi\d+)$/i
/** a biblatex entry's point, and its bibliography's end: no piece's next mark either, its entry no unit of the source */
const BIB_ITEM = /^b[iz]\d+$/
/** a draft image frame's corner (compile/live.ts DRAFT: g<n>a, g<n>b on its baseline, g<n>t at its top): no piece's next mark
 *  either. What the frame holds between g<n>a and g<n>b is graphicx's draft — its outline's rules, its file's name — where the
 *  final pass sets the image: a piece's reading takes the outline, the image's box there, and never the name, no glyph of
 *  the paper's */
const FRAME = /^g(\d+)[abt]$/
/** each page's glyphs and boxes inside a draft frame (FRAME: from its g<n>a point to its g<n>b point on the page), 1 each:
 *  { glyph, box }; null for a page with none */
function framedOf(page: StreamPage) {
  let out: { glyph: Uint8Array; box: Uint8Array } | null = null
  const open = new Map<string, InkPoint>(),
    nBoxes = (page.boxes?.length ?? 0) / 4
  for (const pt of page.points) {
    const m = /^g(\d+)([ab])$/.exec(pt.name)
    if (!m) continue
    if (m[2] === 'a') {
      open.set(m[1]!, pt)
      continue
    }
    const from = open.get(m[1]!)
    if (!from) continue
    out ??= { glyph: new Uint8Array(page.glyphs.n), box: new Uint8Array(nBoxes) }
    out.glyph.fill(1, from.glyph, Math.min(pt.glyph, page.glyphs.n))
    out.box.fill(1, from.box, Math.min(pt.box, nBoxes))
  }
  return out
}
/** a piece's opening point: a placeholder's (p) or a footnote call's (n), by its unit and source piece index */
const OPENING = /^([pn])(\d+)\.(\d+)a$/
/** a unit's start mark: MARK_DEF's, a cell's, a heading's */
const START = /^[th]?(\d+)s$/
/** a mark of a unit: its start or end mark, or a point of one of its pieces; its unit's number */
const UNIT_MARK = /^(?:[th]?(\d+)[se]|[pn](\d+)\.\d+[ab])$/
/** whether a point's name is a mark of a unit numbered before `id`: the source sets its units in order, so after a piece of
 *  unit `id` it is that unit's text set again (a title its class sets again), never the next unit's */
const earlierUnit = (name: string, id: number) => {
  const m = UNIT_MARK.exec(name)
  return !!m && Number(m[1] ?? m[2]) < id
}
/** the index of the first column body's end (`be<n>`) among a page's points after another unit's start at `k`, where every unit
 *  started from `k` on has its end mark before it and no mark of the unit `id` stands before it; -1 where there is none so. What
 *  a class that sets a column's notes inside the body it brackets ships from that start to that end is the notes', each whole,
 *  none of unit `id`'s text (ownedOf's pastNotes): a note left open there may go on at the head of the next column */
function bodyEndAfter(points: readonly InkPoint[], k: number, id: string) {
  const open = new Set<string>()
  for (let j = k; j < points.length; j++) {
    const n = points[j]!.name
    if (/^be\d+$/.test(n)) return open.size ? -1 : j
    const u = UNIT_MARK.exec(n)
    if (!u) continue
    const of = u[1] ?? u[2]!
    if (of === id) return -1
    if (START.test(n)) open.add(of)
    else if (n.endsWith('e')) open.delete(of)
  }
  return -1
}
/** a range in a region outside the column bodies (an output routine of its own: REVTeX's, multicol's) that goes from
 *  low on a page to high on it, and right by this share of the page's width and up by this share of its height, crossed
 *  into the next column: what TeX shipped between is in it, and cannot be told apart */
const JUMP_X = 0.25,
  JUMP_Y = 0.25
/** a piece alone at its unit's end owns its lines up to a gap this many of the page's line pitches deep, or more: TeX's skip
 *  before another block (an author block's affiliations below its names), never the leading of the lines a piece wraps over */
const BLOCK_GAP = 1.5
/** the baseline most of a line's glyphs stand on (to a tenth), the first met on a tie: its text's, not a mark's raised over it */
function lineBase(G: StreamGlyphs, glyphs: readonly Place[], from: number, to: number) {
  const n = new Map<number, number>()
  let best = G.y[glyphs[from]![1]]!,
    most = 0
  for (let q = from; q < to; q++) {
    const y = Math.round(G.y[glyphs[q]![1]]! * 10) / 10,
      c = (n.get(y) ?? 0) + 1
    n.set(y, c)
    if (c > most) {
      most = c
      best = y
    }
  }
  return best
}
/** a page's line pitch: the drop between consecutive lines' baselines that most of them have (to a half), where its glyphs run on
 *  a line's start (left by an em, down by half its size) and the drop is under three of its size; null where none */
function pitchOf(G: StreamGlyphs) {
  const n = new Map<number, number>()
  let best: number | null = null,
    most = 0,
    prev = -1
  for (let g = 0; g < G.n; g++) {
    if (prev >= 0) {
      const em = Math.min(G.size[prev]!, G.size[g]!),
        drop = G.y[prev]! - G.y[g]!
      if (G.x0[g]! < G.x0[prev]! - em && drop > 0.5 * em && drop < 3 * Math.max(G.size[prev]!, G.size[g]!)) {
        const d = Math.round(drop * 2) / 2,
          c = (n.get(d) ?? 0) + 1
        n.set(d, c)
        if (c > most) {
          most = c
          best = d
        }
      }
    }
    prev = g
  }
  return best
}
/** how many of `glyphs` ([page, g], stream order, one page) a piece alone at its unit's end owns: its lines up to the first that
 *  starts a gap BLOCK_GAP of the page's pitch or more below the line before (`anchor`, the baseline of its unit's line it opens
 *  on, the first line's where it opens on a line of its own), or all; a new line is one TeX set below the glyph before by half
 *  its size, at or left of where that glyph starts, or below it by a size or more wherever it starts (an indented block) */
function lineEnd(G: StreamGlyphs, glyphs: readonly Place[], anchor: number | null, pitch: number | null | undefined) {
  if (!pitch) return glyphs.length
  let from = 0,
    base = anchor
  for (let j = 1; j <= glyphs.length; j++) {
    const a = glyphs[j - 1]![1],
      b = glyphs[j]?.[1]
    if (b !== undefined) {
      const em = Math.min(G.size[a]!, G.size[b]!),
        drop = G.y[a]! - G.y[b]!
      // (a drop of a size or more is a line apart, wherever it starts: an indented or centred block after a short line)
      if (!(drop > 0.5 * em && (G.x0[b]! <= G.x0[a]! || drop > Math.max(G.size[a]!, G.size[b]!)))) continue
    }
    const y = lineBase(G, glyphs, from, j)
    if (from > 0 && (base as number) - y >= BLOCK_GAP * pitch) return from
    base = from === 0 && anchor !== null ? anchor : y
    from = j
  }
  return glyphs.length
}
/** the characters of the text after an opening point alone that it is found by */
export const WANT = 8
/** the glyph visits a paper's ownership may cost: real ranges never overlap, and cost the glyphs once. A count of visits;
 *  unmeasured. Ranges that overlap past it, packages/engine/tests/own-work.test.ts */
const WORK = 20_000_000

/** a text's letters and digits, without their accents, lower case: the per-unit erasure's evidence that ink is a text's (own.ts's
 *  spell check, the text after a piece told from the piece's own ink) */
// (a spacing accent — OT1's \\^ sets ˆ beside its letter, a modifier letter to Unicode: TeX's own, U+02C6, U+02C7 and
// U+02D8 to U+02DD, the others no letters already; not every modifier letter, CJK's prolonged sound mark and iteration mark among
// them — is no letter, and a dotless ı or ȷ under an accent is its letter: 2610.20595v1 "Ciˆencia", 2610.20581v1 "Estad´ısticas".
// A letter Unicode does not decompose is its base letters, so that a letter symbol reads the same whichever way the font maps
// it: \\o ø, \\ae æ, \\oe œ, \\l ł — OT1 sets \\l as a bar over an l, T1 as its own glyph —, \\ss ß, \\dh đ; and a final sigma
// is a sigma, the one letter whose lower case hangs on what follows it ("ΟΣ" lowers to "ος", its "Σ" alone to "σ"), so that a
// text spelled a glyph at a time spells as it does whole)
const BASE_LETTERS: Readonly<Record<string, string>> = {
  ß: 'ss',
  ı: 'i',
  ȷ: 'j',
  ø: 'o',
  æ: 'ae',
  œ: 'oe',
  ł: 'l',
  đ: 'd',
  ð: 'd',
  ħ: 'h',
  þ: 'th',
  ŋ: 'n',
  ς: 'σ',
}
export const spellOf = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\p{M}\u02c6\u02c7\u02d8-\u02dd]/gu, '')
    .toLowerCase()
    .replace(/[ßıȷøæœłđðħþŋς]/g, (c) => BASE_LETTERS[c]!)
    .replace(/[^\p{L}\p{N}]/gu, '')

/** a region's code: in a column's body or not, at a depth of floats */
const code = (body: boolean, depth: number) => depth * 2 + (body ? 1 : 0)

/** how far below every other glyph of its page a folio stands, in its size: LaTeX's running foot is \\footskip (30pt) below the
 *  text block's last baseline, a display's or a footnote's next line one baselineskip */
const FOLIO_GAP = 1.5
/** how far right of a footnote's own lines' start each line of a display that ends it starts, at least, in its size (an em) */
const FOOT_DISPLAY_INDENT = 2
/** how far apart two lines of a display that ends a footnote may stand, at most, in their size: a display's rows and its
 *  scripts lie within two, the page's foot \\footskip (30pt) below the text block */
const FOOT_DISPLAY_GAP = 2.5
/** a folio's characters: a page number, arabic or roman, maybe between dashes */
const FOLIO = /^[-\u2013\u2014]?(?:\d{1,4}|[ivxlcdm]{1,8})[-\u2013\u2014]?$/
/** where a page's folio begins among its glyphs (its glyph count where it has none, `regions` its regionsOf): the run of
 *  glyphs that ends its stream, on one baseline and outside the bodies, that spells a page number alone and stands below every
 *  other glyph of the page by FOLIO_GAP of its size or more */
function folioOf(page: StreamPage, regions: Regions) {
  const G = page.glyphs,
    n = G.n
  if (!n) return 0
  let k = n - 1
  const y = G.y[k]!,
    size = G.size[k]!
  while (k > 0 && Math.abs(G.y[k - 1]! - y) < 0.5 * Math.max(size, G.size[k - 1]!)) k--
  let s = ''
  for (let g = k; g < n; g++) {
    if (regions.glyph[g]! % 2 === 1) return n
    s += charOf(G.u[g] ?? '')
  }
  if (!FOLIO.test(s)) return n
  for (let g = 0; g < k; g++) if (G.y[g]! - y < FOLIO_GAP * size) return n
  return k
}
/** a glyph's character as the text after a piece is compared with it: NFKD (Unicode's decomposition: a spacing accent TeX set
 *  as a glyph of its own, ´ U+00B4, is a space and its combining mark, the mark alone once the space is out), lower case, no
 *  white space, no variation selector */
const charOf = (u: string) =>
  u
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\s|\p{Variation_Selector}/gu, '')

/** each page's regions: of each glyph, of each box, at each point; every page begins outside any body. A glyph is in a body
 *  while a body's opening point (`bs<n>`) stands before it and that body's closing one (`be<n>`, the same n) not yet: the
 *  brackets nest where a page's columns are balanced, both split from one box whose opening point stays at the left column's
 *  top and whose closing one comes after the right column's end, the left column's own pair inside them (`bs58 bs57 … be57 …
 *  be58`, 2608.25210v2 p17). Read as one flag, the left column's close put the right column outside every body: its
 *  references' text refused across the page break and drawn as notes */
/** a page's columns: by the page's column mark (MARK_DEF's c<n>-<k>, the last of the page's) and its view's middle, an x
 *  range's column, 0 or 1 on a page of two columns, 2 across both (4 pt past the middle either way), 0 on a page of one */
export function columnsAt(page: { points?: readonly { name: string }[]; view?: View }) {
  let two = false
  for (const pt of page.points ?? []) {
    const m = /^c([12])-\d+$/.exec(pt.name)
    if (m) two = m[1] === '2'
  }
  if (!two) return () => 0
  const v: View = page.view ?? [0, 0, 0, 0],
    mid = (v[0] + v[2]) / 2
  return (x0: number, x1: number) => (x0 < mid - 4 && x1 > mid + 4 ? 2 : (x0 + x1) / 2 >= mid ? 1 : 0)
}

export function regionsOf(page: {
  glyphs: { n: number }
  boxes: ArrayLike<number>
  points: readonly InkPoint[]
}): Regions {
  const { glyphs, points } = page,
    nBoxes = page.boxes.length / 4
  const glyph = new Int32Array(glyphs.n),
    box = new Int32Array(nBoxes),
    at = new Int32Array(points.length)
  let body = false,
    depth = 0,
    bodies = false
  const open = new Set<string>()
  const apply = (name: string) => {
    const m = BRACKET.exec(name)
    if (!m) return
    if (m[1] === 'b') {
      if (m[2] === 's') open.add(m[3]!)
      else open.delete(m[3]!)
      body = open.size > 0
      bodies = true
    } else depth = m[2] === 's' ? depth + 1 : Math.max(0, depth - 1)
  }
  for (let q = 0, g = 0; g <= glyphs.n; g++) {
    while (q < points.length && points[q]!.glyph <= g) {
      apply(points[q]!.name)
      at[q] = code(body, depth)
      q++
    }
    if (g < glyphs.n) glyph[g] = code(body, depth)
  }
  body = false
  depth = 0
  open.clear()
  for (let q = 0, b = 0; b < nBoxes; b++) {
    while (q < points.length && points[q]!.box <= b) apply(points[q++]!.name)
    box[b] = code(body, depth)
  }
  return { glyph, box, at, bodies }
}

/** a unit's start mark as MARK_DEF sets it: a paragraph's, a theorem's, an item's (not a cell's `t`, nor a heading's `h`) */
const MARK_START = /^\d+s$/
/** a glyph's line, as two glyphs on one baseline are: within half the larger size */
const onLine = (G: StreamGlyphs, g: number, y: number, size: number) =>
  Math.abs(G.y[g]! - y) < 0.5 * Math.max(G.size[g]!, size)
/** a rule on a glyph's line: its middle within that line's body, from its descenders to its ascenders */
const ruleOnLine = (box: readonly number[], y: number, size: number) => {
  const m = (box[1]! + box[3]!) / 2
  return m >= y - 0.35 * size && m <= y + 0.75 * size
}
/** a label of a name (a theorem's, a proof's, a definition's …), not a number or a mark alone: what \\everypar sets before a display */
const NAMED_LABEL = new RegExp(`^${LABEL_NAME}`, 'u')
/**
 * The ink of a display its unit opens with, which the marking passes over (`heads`, marks/marks.ts headsOf: no mark goes before
 * a unit's start mark at its head, marks/marks.ts headEnd, so the display has no point of its own): TeX ships it right before
 * the unit's start mark, in the paragraph it begins (\\[ or $$ in vertical mode begins one), so what the start mark's region holds
 * on its page from that paragraph's point (`paras`, marks/marks.ts POINTS_TEX q<n>) — or, with none after it, from the last mark
 * before the start mark — to the start mark is the display's: a listing or any text no mark bounds before it stays out; none
 * where neither stands on the start mark's page before it in its region (the display may have begun on the page before, TeX
 * breaking it over the page), but for a display of no row break (`whole`), from where its region begins on the page. A babel
 * name's points are passed over, a name TeX sets inside a display being the display's (`\text{\figurename}`). Out
 * of it: what stands on the line of the region's glyph before that point (the closing punctuation the unit before set after its
 * end mark, own.ts's; a rule under that line) and on the start mark's own line (the unit's label, own.ts's); and the paragraph's
 * first line where it stands above all the rest and is a label of a name (marks/label-form.ts: "Theorem 5.", "Proof.", which
 * \\everypar sets on that line before the display; never a number, a letter or a mark alone, which a display's top row may be).
 * Page `P`, its regions `R`, the start mark at `q`. Null where it cannot be
 * told: the mark before is a piece's opening point (its ink runs to the next mark, this start mark: the two would share it), or no
 * glyph is left
 */
function headInk(P: StreamPage, R: Regions, q: number, whole = false) {
  const S = P.points[q]!,
    r = R.at[q],
    G = P.glyphs
  // (in the start mark's region alone: a float's caption marks shipped among the display's rows are another region's)
  let A: InkPoint | null = null
  for (let k = q - 1; k >= 0 && !A; k--) {
    const n = P.points[k]!.name
    if (R.at[k] === r && !BRACKET.test(n) && !NAME_POINT.test(n) && !BIB_ITEM.test(n) && !READ_ALONE.test(n))
      A = P.points[k]!
  }
  if (A && OPENING.test(A.name)) return null
  // (the paragraph the display begins: its point, the last before the start mark and at or after the mark before, in its region —
  // a paragraph point's the region of the glyph it stands before)
  let Q: InkPoint | null = null
  for (const x of P.paras ?? [])
    if (
      x.glyph < S.glyph &&
      x.box <= S.box &&
      R.glyph[x.glyph] === r &&
      (!A || x.glyph >= A.glyph) &&
      (!Q || x.glyph >= Q.glyph)
    )
      Q = x
  // (none on its page before the start mark in its region: the display may have begun on the page before, TeX breaking it between
  // two of its rows, and what this page holds of it is no whole display — but a display of no row break, which TeX never breaks,
  // from where its region begins on the page, a column's body after a float at its top: 2610.21084v1 p19u177)
  let from = Q ?? A
  if (!from && whole)
    for (let k = q - 1; k >= 0 && !from; k--)
      if (R.at[k] === r && /^bs\d+$/.test(P.points[k]!.name)) from = P.points[k]!
  if (!from) return null
  const g0 = from.glyph,
    b0 = from.box
  let glyphs: number[] = [],
    boxes: number[] = []
  for (let g = g0; g < S.glyph; g++) if (R.glyph[g] === r) glyphs.push(g)
  for (let b = b0; b < S.box; b++) if (R.box[b] === r) boxes.push(b)
  // (the line of the region's glyph before that point, and the start mark's: the region's glyph at or after it)
  let before = -1,
    after = -1
  for (let g = g0 - 1; g >= 0 && before < 0; g--) if (R.glyph[g] === r) before = g
  for (let g = S.glyph; g < G.n && after < 0; g++) if (R.glyph[g] === r) after = g
  const box = (b: number) => P.boxes.slice(4 * b, 4 * b + 4)
  for (const g of before < 0 ? [] : [before]) {
    while (glyphs.length && onLine(G, glyphs[0]!, G.y[g]!, G.size[g]!)) glyphs.shift()
    boxes = boxes.filter((b) => !ruleOnLine(box(b), G.y[g]!, G.size[g]!))
  }
  for (const g of after < 0 ? [] : [after]) {
    while (glyphs.length && onLine(G, glyphs.at(-1)!, G.y[g]!, G.size[g]!)) glyphs.pop()
    boxes = boxes.filter((b) => !ruleOnLine(box(b), G.y[g]!, G.size[g]!))
  }
  // (the paragraph's first line, where it stands above all the rest — a display's run of glyphs on one baseline goes on above or
  // beside it, a fraction's, a script's — and is a label of a name: none of the display's)
  if (glyphs.length) {
    const g = glyphs[0]!
    let n = 0
    while (n < glyphs.length && onLine(G, glyphs[n]!, G.y[g]!, G.size[g]!)) n++
    const text = glyphs
      .slice(0, n)
      .map((k) => G.u[k] ?? '')
      .join('')
    let above = n < glyphs.length
    for (let k = n; k < glyphs.length && above; k++)
      above = G.y[glyphs[k]!]! < G.y[g]! - 0.5 * Math.max(G.size[g]!, G.size[glyphs[k]!]!)
    if (above && NAMED_LABEL.test(labelText(text)) && isLabelForm(text, true)) {
      const upTo = P.boxAt[glyphs[n]!]!
      boxes = boxes.filter((b) => b >= upTo || !ruleOnLine(box(b), G.y[g]!, G.size[g]!))
      glyphs = glyphs.slice(n)
    }
  }
  return glyphs.length ? { glyphs, boxes } : null
}
/** the head displays' entries a start mark at (p, q) gives (`out`'s, in ownedOf's shape): the display's ink (headInk), `closed`
 *  between the point before and the start mark, its group's later displays (none with a point of its own: `has`) in it; none
 *  where `head` names a display with a point of its own, or its ink cannot be told */
function headEntries(
  head: Head | null,
  P: StreamPage,
  R: Regions,
  p: number,
  q: number,
  has: (name: string) => boolean,
  put: (name: string, e: Owned) => void,
) {
  if (!head || has(head.name)) return
  const ink = headInk(P, R, q, head.whole === true)
  if (!ink) return
  put(head.name, {
    how: HOW[head.group?.length ? 'open, with the displays after it' : 'closed'],
    glyphs: ink.glyphs.map((g) => [p, g]),
    boxes: ink.boxes.map((b) => [p, b]),
  })
  for (const g of head.group ?? []) if (!has(g)) put(g, { how: HOW['in the display before it'], glyphs: [], boxes: [] })
}

/**
 * Each piece's own glyphs and rules in the marked compile, by its opening point's name: Map name → { how, glyphs, boxes }
 * (OWNED_HOW; glyphs and boxes [page, index] into the pages, in stream order, none where it is not owned). `pages`, page
 * by page (1-based at index 0), what pageInk read of the marked compile, its glyphs packed in stream order (ink.ts
 * packGlyphs, STREAM_COLUMNS at least), with each page's view; `follows(name)`, for an opening point's name, what the
 * marking says of its piece ({ closing, want, ends, blocked, group }, Follow), or null for a name that is no piece of a
 * unit; `dropped`, the names the log reports set twice.
 * - Two points: the glyphs and boxes between them in the opening point's region; on another page only where it is a
 *   column's body (else what TeX shipped between cannot be cut: unbracketed), the two in one region; outside the
 *   bodies, not across a column (JUMP_X, JUMP_Y). A closing point expected (`closing`) and not read: none.
 * - An opening point alone: to the next mark's point on its page, in its region; where text follows the piece in its
 *   unit, to where that text's first WANT characters (`want`) begin, a hyphen passed over — and where the next point is its
 *   unit's next mark, so that the text after it runs to that point, the first such place from which the glyphs to the point
 *   spell that whole text (`rest`, spellOf: textTo), its first characters standing in the piece's own ink before (a display's
 *   \\text{for every} before "For", a URL's dots before the full stop after it); where none does, the next
 *   mark must be its unit's next one (`ends`), or a later unit's start mark — MARK_DEF sets a unit's end mark before a
 *   display that ends it — and then what stands on that mark's line before it is that unit's label (a heading's number,
 *   an item's mark), not the piece's; or, where that mark is outside the bodies (a footnote's), the column's body's end;
 *   no unmarked visible piece may come between (`blocked`). Past its unit's end mark (a display that ends its unit), it ends
 *   where a block's babel name (BEGINS) or a biblatex entry begins after it on its page, before any next mark, as at a later unit's
 *   start: that text is no unit's of the source, and none of it the piece's. Nothing at all before the
 *   next point is a piece of nothing; nothing before the text after it, with glyphs there, is none (REVTeX sets the
 *   punctuation after a citation before its number).
 * - A piece of a table cell (docs/PDF-READER.md §18.74): an element's ink is what TeX set between its two points, and where TeX
 *   gives it no closing point it ends where TeX ends what it stands in, never later; for a piece of a cell, the cell's end. A
 *   piece after its cell's end mark with its opening point alone (its source ends in a control word, or its class may read
 *   ahead) ends at its cell's end point, `t<i>x`, which LAYOUT_TEX sets at the cell template's end and the marking names among
 *   its unit's next marks (`ends`): its unit's next mark, as any. Without that point it would run to the next unit's start: the
 *   row's other entries no unit is, the rules between the columns, the rules under its row and a later row's ground
 *   (2610.21176v1 p13's `\checkmark` its table's bottom rule). Where TeX states no cell end (a table no template of LaTeX's
 *   sets: tabularray's tblr, a plain \halign; a p column of LaTeX's own tabular without array.sty, whose template latex.ltx's
 *   \@classv builds and the marks do not wrap), the reading runs to the next mark: no bound is guessed
 * - Past another region's mark (pastOther): an opening point alone whose next mark is another region's (a float TeX shipped into
 *   the stream after a display, before the text after it), the text after it not found before that mark, owns what its own region
 *   holds from it to the next mark there on its page, up to the text after it (2610.20507v1's display (16) before its Figure 3)
 * - Past its column's end (pastColumn): an opening point alone in a column's body whose next mark lies past that body's
 *   end — on another page, or a later unit's or a footnote's on its own — owns what its region holds from it on, through
 *   the bodies' breaks, up to the text after it (`want`), or with none to its body's end (or through to its unit's next
 *   mark there). TeX ships a column's body between its two points in the order it set it: what stands in the piece's
 *   region after its point and before its unit's next text is what TeX set for it (a display at a column's foot, its
 *   number, a display \allowdisplaybreaks breaks over a page). The rule is asked only where the one before it found
 *   nothing ('the next mark on another page', 'the text after it not found'), so no piece found otherwise moves. Where a class
 *   sets the column's notes inside the body it brackets, the notes' start bounds the piece's ink as the body's end does, each
 *   note whole before that end and none of the piece's unit's marks among them: the notes' labels, their separator rule and all
 *   they hold are none of the piece's, and its reading goes on from the body's end to the text after it (pastNotes, §18.121).
 *   A reading so ended by the text after it is not refused for a draft frame it holds (FRAME, below).
 * - A display group (`group`, marks/marks.ts followsOf): displays with nothing visible between them whose later ones have no
 *   opening point, since TeX sets none on the empty list it resumes the paragraph with (a whatsit there would keep the
 *   empty paragraph between two displays a line). The first owns the whole group's ink, to the text after the last
 *   ('open, with the displays after it'); each later one is 'in the display before it'. Their split is not TeX's to give.
 * - A display its unit opens with (`heads(start)`, the start mark's name to { name, group }: marks/marks.ts headsOf), which has
 *   no point, since the marking sets none at a unit's head: what the start mark's region holds on its page from the paragraph's
 *   point the display begins (a page's `paras`) or the mark before to the start mark, on lines of its own (headInk), 'closed'; its
 *   group's later displays in it. A start mark set twice gives none.
 * A name set twice owns nothing, nor where the work is past its bound.
 * `erasure` (own.ts's, the per-unit erasure's reading): a piece is found where its ink is told exactly though the reading
 * without it leaves it LOST — the text after it compared with TeX's quotes as one (`"`
 * set as ” by OT1); nothing before the text after it but rules, those rules its own (\\_ before \\allowbreak); an opening
 * alone followed by placeholders with no mark of their own and nothing else up to the next marked piece's opening
 * (`through`, marks/marks.ts followsOf), what stands between the two its own and theirs; and a later unit's opening next, as a
 * later unit's start mark is (that unit's label on its line left out).
 * Without it, the reading takes `through` too where the marking gives a `split` (marks/marks.ts followsOf: a paper's macro and
 * the one placeholder after it no mark could stand before, \\footnote after \\xspace, the macro's text known): the glyphs to
 * the next marked piece's point parted, the macro's those that set its text from the first, character for character
 * (textedTo), the placeholder's the rest, under the opening mark's name it would have had; where they do not set it, leave
 * nothing, or the rest runs on as the macro's word (runsOn), LOST.
 * - A display that ends a footnote (footEnd: a display, its unit's last visible piece, after the unit's end mark, outside the
 *   bodies, no mark after it on its page): what its region holds from it to the page's folio (folioOf), each of its lines
 *   indented from the footnote's own and near the one before; with no folio, a line at the footnote's edge (a note after it
 *   with no mark) or one apart (the page's foot), none (2610.16663v1 p16u58: unread, it would be LOST without
 *   `erasure`, and with it its unit the original's).
 */
export function ownedOf(
  pages: readonly StreamPage[],
  {
    follows,
    dropped = [],
    erasure = false,
    heads = null,
    headInk = null,
  }: {
    follows: (name: string) => Follow | null
    dropped?: readonly string[]
    erasure?: boolean
    heads?: ((start: string) => Head | null) | null
    /** the opening points of the head pieces with ink on their unit's first line, before its start mark (own.ts) */
    headInk?: ReadonlySet<string> | null
  },
): Map<string, Owned> {
  const twice = new Set(dropped)
  const regions = pages.map(regionsOf)
  /** each page's glyphs a draft frame holds (framedOf), no reading's */
  const framed = pages.map(framedOf)
  /** each page's line pitch (pitchOf), read once where a piece alone at its unit's end asks for it */
  const pitches = new Map<number, number | null>()
  // every point by its name, in stream order: [page, index]; the mark points in stream order (brackets and names apart)
  const where = new Map<string, Place[]>(),
    seq: Place[] = []
  // biome-ignore lint/suspicious/useIterableCallbackReturn: a concise arrow, the inner forEach's value, which no one reads
  pages.forEach((p, i) =>
    p.points.forEach((pt, q) => {
      const list = where.get(pt.name)
      if (list) list.push([i + 1, q])
      else where.set(pt.name, [[i + 1, q]])
      if (
        !BRACKET.test(pt.name) &&
        !NAME_POINT.test(pt.name) &&
        !BIB_ITEM.test(pt.name) &&
        !FRAME.test(pt.name) &&
        !READ_ALONE.test(pt.name)
      )
        seq.push([i + 1, q])
    }),
  )
  const rank = new Map<string, number>()
  // biome-ignore lint/suspicious/useIterableCallbackReturn: a concise arrow, Map.set's value, which no one reads
  seq.forEach(([p, q], r) => rank.set(`${p}|${q}`, r))
  const out = new Map<string, Owned>()
  let work = 0
  const none = (how: number): Owned => ({ how, glyphs: [], boxes: [] })
  /** what a piece owns up to the glyph `end` of its glyphs ([page, index], stream order), and the boxes before it */
  const cut = (how: number, glyphs: Place[], boxes: Place[], end: number): Owned => {
    if (end >= glyphs.length) return { how, glyphs, boxes }
    const [p, g] = glyphs[end]!,
      upTo = pages[p - 1]!.boxAt[g]!
    return { how, glyphs: glyphs.slice(0, end), boxes: boxes.filter(([q, b]) => q < p || (q === p && b < upTo)) }
  }
  for (const [name, list] of where) {
    const m = OPENING.exec(name)
    if (!m) continue
    const f = follows(name)
    if (!f) continue
    const close = `${name.slice(0, -1)}b`,
      closes = where.get(close) ?? []
    if (list.length > 1 || closes.length > 1 || twice.has(name) || twice.has(close)) {
      out.set(name, none(HOW['a mark set twice']))
      continue
    }
    if (work > WORK) {
      out.set(name, none(HOW['past the glyphs a paper may own']))
      continue
    }
    const [pa, qa] = list[0]!,
      A = pages[pa - 1]!.points[qa]!,
      rA = regions[pa - 1]!.at[qa]!
    /** the glyphs and boxes of page p from (g0, b0) to (g1, b1) in A's region, onto `glyphs` and `boxes` */
    const take = (glyphs: Place[], boxes: Place[], p: number, g0: number, g1: number, b0: number, b1: number) => {
      const R = regions[p - 1]!,
        F = framed[p - 1]?.glyph,
        P = pages[p - 1]!
      work += g1 - g0 + b1 - b0
      for (let g = g0; g < g1; g++) if (R.glyph[g] === rA && !F?.[g]) glyphs.push([p, g])
      for (let b = b0; b < b1; b++) if (R.box[b] === rA && !P.ground?.(b)) boxes.push([p, b])
    }
    /** what A's region holds from A to the point `to` ([page, index], null: the paper's end), page by page */
    const takeTo = (to: Place | null | undefined) => {
      const glyphs: Place[] = [],
        boxes: Place[] = []
      const last = to ? to[0] : pages.length
      for (let p = pa; p <= last; p++) {
        const P = pages[p - 1]!,
          T = to && p === to[0] ? P.points[to[1]] : null
        take(
          glyphs,
          boxes,
          p,
          p === pa ? A.glyph : 0,
          T ? T.glyph : P.glyphs.n,
          p === pa ? A.box : 0,
          T ? T.box : P.boxes.length / 4,
        )
      }
      return { glyphs, boxes }
    }
    /** a jump from low on a page to high and right on it, outside the bodies: across a column */
    const jumps = (glyphs: readonly Place[]) => {
      if (rA !== 0) return false
      for (let j = 1; j < glyphs.length; j++) {
        const [p, g] = glyphs[j]!,
          [o, h] = glyphs[j - 1]!
        if (p !== o) continue
        const v = pages[p - 1]!.view,
          G = pages[p - 1]!.glyphs
        if (G.y[g]! - G.y[h]! > JUMP_Y * (v[3] - v[1]) && G.x0[g]! - G.x0[h]! > JUMP_X * (v[2] - v[0])) return true
      }
      return false
    }
    /** where the text after the piece begins among `glyphs`, which run to the point named `to` (textAt; where
     *  that point is its unit's next mark, so that the text after it runs to it: textTo) */
    const textEnd = (glyphs: readonly Place[], to: string | null) =>
      typeof f.rest === 'string' && to !== null && f.ends.includes(to)
        ? textTo(pages, glyphs, f.want, f.rest, erasure)
        : textAt(pages, glyphs, f.want, erasure)
    if (closes.length) {
      const [pb, qb] = closes[0]!
      if (pb < pa || (pb === pa && qb < qa)) {
        out.set(name, none(HOW['marks out of order']))
        continue
      }
      if (regions[pb - 1]!.at[qb] !== rA) {
        out.set(name, none(HOW['its marks in two regions']))
        continue
      }
      if (pb !== pa && rA % 2 === 0) {
        out.set(name, none(HOW['across a page, unbracketed']))
        continue
      }
      let { glyphs, boxes } = takeTo([pb, qb])
      // (another unit TeX shipped whole between its two points, in its region — a class that sets a column's notes inside the
      // body it brackets, REVTeX's grid, at the column's end its opening point stands before, an inline formula TeX moved whole
      // to the next column —, with its label, the glyphs before its start on that start's line, is no ink of the piece's, as at a
      // later unit's start (toStart, pastUnit): 2611.16683v1 p25's note was its formula's element, the note a unit of no text)
      const cuts: [page: number, g0: number, g1: number, b0: number, b1: number][] = []
      const rb = rank.get(`${pb}|${qb}`) ?? -1
      for (let r = (rank.get(`${pa}|${qa}`) ?? -2) + 1; r >= 1 && r < rb; r++) {
        const [p, q] = seq[r]!
        if (regions[p - 1]!.at[q] !== rA) continue
        const P = pages[p - 1]!,
          N = P.points[q]!,
          s = START.exec(N.name)
        if (!s || s[1] === m[2]) continue
        const E = [`${s[1]}e`, `t${s[1]}e`, `h${s[1]}e`]
          .flatMap((n) => where.get(n) ?? [])
          .find(([e, x]) => e === p && x > q && (rank.get(`${e}|${x}`) ?? Infinity) < rb)
        if (!E) continue
        const G = P.glyphs,
          low = p === pa ? A.glyph : 0
        let g0 = N.glyph
        while (
          g0 > low &&
          N.glyph < G.n &&
          Math.abs(G.y[g0 - 1]! - G.y[N.glyph]!) < 0.5 * Math.max(G.size[g0 - 1]!, G.size[N.glyph]!)
        )
          g0--
        // (a unit TeX shipped there carries its label, a note's number, a float's name and number: one with none before its start
        // on its line is what the piece itself sets — a paper's macro whose definition is a unit of its own, 2610.39068v1's
        // \\LawStrongNames{} —, its ink the piece's)
        const label = Array.from({ length: N.glyph - g0 }, (_, j) => G.u[g0 + j] ?? '').join('')
        if (!labelText(label) || !isLabelForm(label)) continue
        const T = P.points[E[1]]!
        // (where the piece set no glyph of its own before the first of them, TeX set the piece whole after them — a formula moved
        // whole to the next column —, and what it painted from the piece's opening point to that label is what it shipped with
        // them: the rule a class sets above a column's notes, the formula's element one box from it to the next column's head)
        const bare = !cuts.length && !glyphs.some(([q, g]) => q < p || (q === p && g < g0))
        cuts.push([p, g0, T.glyph, bare ? (p === pa ? A.box : 0) : g0 < G.n ? P.boxAt[g0]! : N.box, T.box])
        r = rank.get(`${E[0]}|${E[1]}`)!
      }
      if (cuts.length) {
        const out = ([p, i]: Place, glyph: boolean) =>
          cuts.some(([c, g0, g1, b0, b1]) => c === p && (glyph ? i >= g0 && i < g1 : i >= b0 && i < b1))
        glyphs = glyphs.filter((x) => !out(x, true))
        boxes = boxes.filter((x) => !out(x, false))
      }
      // (a punctuation mark its command set before its own ink, moved from after it (marks/marks.ts followsOf `moved`, TeX's 3: the
      // closing mark after that mark), the text's, not the piece's: its first glyph where that is the mark, more follow, and no such
      // mark stands right after the closing point — TeX's own output telling the moved mark from a piece's own ink that opens
      // with it: `\url{../data}.` keeps its dot, the full stop after its closing point)
      if (f.moved && glyphs.length > 1) {
        const [p0, g0] = glyphs[0]!,
          B = pages[pb - 1]!,
          G = B.glyphs
        let next = B.points[qb]!.glyph
        while (next < G.n && !setAs(G.u[next] ?? '')) next++
        if (pages[p0 - 1]!.glyphs.u[g0] === f.moved && !(next < G.n && G.u[next] === f.moved)) {
          const [p1, g1] = glyphs[1]!,
            from = pages[p1 - 1]!.boxAt[g1]!
          glyphs = glyphs.slice(1)
          boxes = boxes.filter(([q, b]) => q > p1 || (q === p1 && b >= from))
        }
      }
      out.set(name, jumps(glyphs) ? none(HOW['across a column, unbracketed']) : { how: HOW.closed, glyphs, boxes })
      continue
    }
    if (f.closing) {
      out.set(name, none(HOW['closing point not read']))
      continue
    }
    /** an opening point alone: to the next mark's point, on its page */
    /** the piece's ink up to the point N where other text begins on its page, a later unit's start: that text's label not the
     *  piece's — the glyphs on N's line before it, the boxes after the first of them */
    const toStart = (glyphs: Place[], boxes: Place[], N: InkPoint): Owned => {
      const P = pages[pa - 1]!,
        G = P.glyphs,
        after = N.glyph
      // (a piece that is no display, alone at its unit's end, owns its lines up to TeX's skip before another block, no further:
      // the next unit may start many lines on — the last author's \\orcidlink of 2609.20976v1 ran to the abstract's label over
      // the affiliations and the e-mail below the names, which no unit then owned and no ink unit was made of; a reference's
      // \\Eprint wrapped over two lines, its entry's full stop on a third, keeps them, at the bibliography's leading)
      let line = glyphs.length
      if (!f.display && glyphs.length) {
        // (the unit's line it opens on: the glyph before its first, on that glyph's line)
        const g0 = glyphs[0]![1],
          before = g0 - 1
        const anchor =
          before >= 0 && Math.abs(G.y[before]! - G.y[g0]!) < Math.max(G.size[before]!, G.size[g0]!)
            ? G.y[before]!
            : null
        line = lineEnd(G, glyphs, anchor, pitches.get(pa) ?? pitches.set(pa, pitchOf(G)).get(pa))
      }
      if (line < glyphs.length) {
        const upTo = P.boxAt[glyphs[line]![1]]!
        glyphs = glyphs.slice(0, line)
        boxes = boxes.filter(([, b]) => b < upTo)
      }
      let end = glyphs.length
      while (
        after < G.n &&
        end > 0 &&
        Math.abs(G.y[glyphs[end - 1]![1]]! - G.y[after]!) < 0.5 * Math.max(G.size[glyphs[end - 1]![1]]!, G.size[after]!)
      )
        end--
      const upTo = end < glyphs.length ? P.boxAt[glyphs[end]![1]]! : N.box
      return {
        how: HOW["open, to its unit's next mark"],
        glyphs: glyphs.slice(0, end),
        boxes: boxes.filter(([, b]) => b < upTo),
      }
    }
    const alone = (): Owned => {
      // (past its unit's end mark — MARK_DEF sets it before a display that ends the unit —, nothing after it is its unit's: the
      // text that begins on its page after it with no unit's mark, a block's babel name or a biblatex entry, is another's.
      // 2608.08872v1's proof ends in a display, and the whole bibliography after it on the page, its "References" and every
      // entry, was that display's ink. A name before the unit's end mark is the unit's own text)
      const past =
        !f.want &&
        [`${m[2]}e`, `t${m[2]}e`, `h${m[2]}e`].some((n) =>
          (where.get(n) ?? []).some(([p, q]) => p < pa || (p === pa && q < qa)),
        )
      if (past) {
        const pts = pages[pa - 1]!.points,
          next = seq[(rank.get(`${pa}|${qa}`) ?? -2) + 1]
        for (let q = qa + 1; q < pts.length && !(next && next[0] === pa && q >= next[1]); q++) {
          if (!BEGINS.test(pts[q]!.name)) continue
          const { glyphs, boxes } = takeTo([pa, q])
          if (jumps(glyphs)) return none(HOW['across a column, unbracketed'])
          if (f.blocked && (glyphs.length || boxes.length)) return none(HOW['open, an unmarked piece follows'])
          // (as to a later unit's start: a numeric entry's label, which the list's \\item set before its point, the entry's; a piece
          // that is no display, its lines to TeX's skip before another block)
          return toStart(glyphs, boxes, pts[q]!)
        }
      }
      const next = seq[(rank.get(`${pa}|${qa}`) ?? -2) + 1]
      if (!next || next[0] !== pa) return none(HOW['open, the next mark on another page'])
      const P = pages[pa - 1]!,
        N = P.points[next[1]]!
      // (an earlier unit's marks right after it, in its region, before the text after it: that unit's text TeX set again inside
      // this piece's own ink — a unit's later occurrence, a class keeping a title's or an author's argument, marks and all, that a
      // paper's macro sets once more: acmart's \shorttitle and \authors where VLDB's Reference Format calls \vldbtitle and
      // \vldbauthors, 2608.25210v2 p1, whose \vldbtitle owned nothing, its next point the title's start mark set again. No bound
      // of the piece's: its ink runs past them to where the text after it begins; where that text is not found there, or where
      // its own ink stands before them (nothing then tells them its ink's), to the next mark)
      if (f.want && !f.blocked && earlierUnit(N.name, Number(m[2])) && regions[pa - 1]!.at[next[1]] === rA) {
        const lead = takeTo(next)
        let r = rank.get(`${next[0]}|${next[1]}`)! + 1
        while (
          seq[r] &&
          seq[r]![0] === pa &&
          regions[pa - 1]!.at[seq[r]![1]] === rA &&
          earlierUnit(P.points[seq[r]![1]]!.name, Number(m[2]))
        )
          r++
        if (!lead.glyphs.length && !lead.boxes.length && seq[r] && seq[r]![0] === pa) {
          const { glyphs, boxes } = takeTo(seq[r])
          const end = textAt(pages, glyphs, f.want, erasure)
          if (end > 0 && !jumps(glyphs.slice(0, end))) return cut(HOW['open, to the text after it'], glyphs, boxes, end)
        }
      }
      // nothing after it in its unit, its next mark outside the bodies (a footnote's, shipped below its column): the piece
      // ends with its column's body, where no body begins again before that mark
      if (!f.want && rA % 2 === 1 && regions[pa - 1]!.at[next[1]]! % 2 === 0) {
        let E: number | null = null
        for (let q = qa + 1; q < next[1]; q++) {
          const n = P.points[q]!.name
          if (/^be\d+$/.test(n)) E = q
          else if (/^bs\d+$/.test(n)) E = null
        }
        if (E !== null) {
          const { glyphs, boxes } = takeTo([pa, E])
          return f.blocked && (glyphs.length || boxes.length)
            ? none(HOW['open, an unmarked piece follows'])
            : { how: HOW["open, to its column's end"], glyphs, boxes }
        }
      }
      let { glyphs, boxes } = takeTo(next)
      if (jumps(glyphs)) return none(HOW['across a column, unbracketed'])
      // (its own unit's start mark, the closing mark of a macro at the unit's head (marks/marks.ts \\axthpk), the text after it past
      // that mark: all TeX set between the two is the piece's, over a line's end too. A piece with none of its ink on the start's
      // line, a table above the paragraph, is not told so)
      if (START.exec(N.name)?.[1] === m[2] && headInk?.has(name))
        return { how: HOW['open, to the text after it'], glyphs, boxes }
      // (nothing of its region before its next mark, that mark another region's, text after it in its unit: a float TeX set
      // right after its point, the text after it past that float, not found yet (pastOther). 2608.06701v1's u221,
      // `Specifically, \approach significantly …`, a figure set after the line its point ends, owned nothing and was LOST)
      if (!glyphs.length && !boxes.length && f.want && regions[pa - 1]!.at[next[1]] !== rA)
        return none(HOW['open, the text after it not found'])
      if (!glyphs.length && !boxes.length)
        return { how: HOW[f.want ? 'open, to the text after it' : "open, to its unit's next mark"], glyphs, boxes }
      if (!f.want) {
        // (the erasure's: a later unit's opening as its start mark only where that unit's start mark follows it on the page — the
        // opening is its lead placeholder's, on its first line; an end-only unit's opening may stand lines into it. And either's
        // for a display past its unit's end mark, which ends the unit: its ink found where the erasure's is, so that its light is a
        // block of its own, never LOST outside its unit's lines while the wrap hides it with its unit's placeholders, 2610.20595v1
        // p19u153)
        const opening = erasure || (f.display && past) ? OPENING.exec(N.name) : null
        const startsAfter = (id: string) =>
          [`${id}s`, `h${id}s`, `t${id}s`].some((n) => (where.get(n) ?? []).some(([p, q]) => p === pa && q > next[1]))
        const later = START.exec(N.name) ?? (opening && startsAfter(opening[2]!) ? [N.name, opening[2]] : null)
        const S = f.blocked ? f.split : null
        if (S && (S.ends ? S.ends.includes(N.name) : f.through && N.name === f.through)) {
          // (a paper's macro and the one unmarked piece right after it, which no mark could stand before (marks/marks.ts followsOf
          // `split`), their ink to the next marked piece's point — or, text after that piece, to where that text begins, as an
          // opening's ink runs to the text after it: a .bbl's `\\DOIprefix\\doi{…}.` at an entry's end —, the macro's the glyphs
          // that set the text TeX sets for it, character for character, the piece's the rest; but where the rest runs on as the
          // macro's word, which its text then did not hold whole, none. The reading without `erasure` parts the two; the
          // erasure's owns them as the macro's, one ink of its unit's as `through` reads it)
          const end = textedTo(pages, glyphs, S.text)
          const stop =
            end > 0 && end < glyphs.length && !runsOn(pages, glyphs, end)
              ? S.ends
                ? afterText(pages, glyphs, end, S, erasure)
                : glyphs.length
              : -1
          if (stop > end) {
            if (erasure)
              return cut(
                HOW[S.ends ? 'open, to the text after it' : "open, to its unit's next mark"],
                glyphs,
                boxes,
                stop,
              )
            const [p, g] = glyphs[end]!,
              from = pages[p - 1]!.boxAt[g]!,
              piece = cut(HOW["open, to its unit's next mark"], glyphs, boxes, stop)
            out.set(S.name, {
              how: piece.how,
              glyphs: piece.glyphs.slice(end),
              boxes: piece.boxes.filter(([q, b]) => q > p || (q === p && b >= from)),
            })
            return cut(HOW["open, to its unit's next mark"], glyphs, boxes, end)
          }
        }
        if (f.blocked)
          return erasure && f.through && N.name === f.through
            ? { how: HOW["open, to its unit's next mark"], glyphs, boxes }
            : none(HOW['open, an unmarked piece follows'])
        // (its unit's next mark: its end mark, its next piece's opening, or, a cell's piece, its cell's end point, `t<i>x`: what
        // TeX set in the cell after the piece's opening point and no later; with no cell end stated, the next unit's start below)
        if (f.ends.includes(N.name)) return { how: HOW["open, to its unit's next mark"], glyphs, boxes }
        if (later && Number(later[1]) > Number(m[2])) return toStart(glyphs, boxes, N)
        return none(HOW["open, the next mark not its unit's"])
      }
      const end = textEnd(glyphs, N.name)
      if (end < 0) return none(HOW['open, the text after it not found'])
      if (end === 0) {
        // (the erasure's: rules alone before the text after it are the piece's ink — a glyph set there would be one, and
        // REVTeX's swapped punctuation sets none)
        // (a rule under or over the text after it — ulem's \\uline, soul's \\hl paint theirs before the word — is that text's, not
        // the piece's: none where a rule reaches past the first glyph of the text after it on its line)
        const [p0, g0] = glyphs[0]!,
          P0 = pages[p0 - 1]!,
          ruled = boxes.filter(([q, b]) => q < p0 || (q === p0 && b < P0.boxAt[g0]!))
        const under = ([q, b]: Place) =>
          q === p0 &&
          P0.boxes[4 * b + 2]! > P0.glyphs.x0[g0]! + 0.1 * P0.glyphs.size[g0]! &&
          P0.boxes[4 * b + 1]! < P0.glyphs.y[g0]! + P0.glyphs.size[g0]! &&
          P0.boxes[4 * b + 3]! > P0.glyphs.y[g0]! - 0.5 * P0.glyphs.size[g0]!
        if (erasure && ruled.length && !ruled.some(under))
          return { how: HOW['open, to the text after it'], glyphs: [], boxes: ruled }
        // (and in either reading where they are a draft image frame's outline alone: the final pass's image in its place, FRAME)
        if (ruled.length && ruled.every(([q, b]) => framed[q - 1]?.box[b]))
          return { how: HOW['open, to the text after it'], glyphs: [], boxes: ruled }
        return none(HOW['open, nothing before the text after it'])
      }
      return cut(HOW['open, to the text after it'], glyphs, boxes, end)
    }
    /** pastColumn where a class sets the column's notes inside the body it brackets (REVTeX's ltxgrid): the first mark after the
     *  piece in its region, `stop`, on its page, is another unit's start — a note's —, and its page's body ends after it with no
     *  mark of the piece's unit between (bodyEndAfter). The note's start bounds the piece's ink as the body's end does: what its
     *  region holds from it to that start, less the glyphs on the start's line before it (the note's label: none where they are
     *  words of no label's form, which may be the piece's own) and the boxes TeX shipped after its last glyph there that stand
     *  below that glyph's line (the notes' separator rule, which TeX ships with them under the column's text); then what its
     *  region holds from the body's end on, through the bodies' breaks, up to the text after it. Everything from the note's start
     *  to the body's end is the notes', whatever stands there: a note's placeholder after its end mark, its points and ink.
     *  Null where it is not so, where the piece set no glyph before the note, or where the text after it is not found */
    const pastNotes = (stop: Place | null): Owned | null => {
      if (!stop || stop[0] !== pa) return null
      const P = pages[pa - 1]!,
        G = P.glyphs,
        S = P.points[stop[1]]!,
        s = START.exec(S.name)
      if (!s || s[1] === m[2]) return null
      const B = bodyEndAfter(P.points, stop[1], m[2]!)
      if (B < 0) return null
      const lead = takeTo(stop)
      let k = lead.glyphs.length
      while (
        k > 0 &&
        S.glyph < G.n &&
        Math.abs(G.y[lead.glyphs[k - 1]![1]]! - G.y[S.glyph]!) <
          0.5 * Math.max(G.size[lead.glyphs[k - 1]![1]]!, G.size[S.glyph]!)
      )
        k--
      if (!k) return null
      const label = lead.glyphs
        .slice(k)
        .map(([, g]) => G.u[g] ?? '')
        .join('')
      if (labelText(label) && !isLabelForm(label)) return null
      const g1 = lead.glyphs[k - 1]![1],
        after = P.boxAt[g1]!,
        upTo = k < lead.glyphs.length ? P.boxAt[lead.glyphs[k]![1]]! : S.box
      const glyphs = lead.glyphs.slice(0, k),
        boxes = lead.boxes.filter(
          ([, b]) => b < upTo && (b < after || P.boxes[4 * b + 3]! > G.y[g1]! - 0.5 * G.size[g1]!),
        )
      // (the stop past the body's end: the first mark in the piece's region after it, on its page or a later one)
      let next: Place | null = null
      for (let r = (rank.get(`${pa}|${stop[1]}`) ?? -2) + 1; r >= 1 && r < seq.length && !next; r++) {
        const [p, q] = seq[r]!
        if ((p > pa || q > B) && regions[p - 1]!.at[q] === rA) next = seq[r]!
      }
      const E = P.points[B]!
      for (let p = pa; p <= (next ? next[0] : pages.length); p++) {
        const Q = pages[p - 1]!,
          T = next && p === next[0] ? Q.points[next[1]] : null
        take(
          glyphs,
          boxes,
          p,
          p === pa ? E.glyph : 0,
          T ? T.glyph : Q.glyphs.n,
          p === pa ? E.box : 0,
          T ? T.box : Q.boxes.length / 4,
        )
      }
      const end = textEnd(glyphs, next ? pages[next[0] - 1]!.points[next[1]]!.name : null)
      if (end < k) return null
      return { ...cut(HOW["open, past its column's end"], glyphs, boxes, end), toText: true }
    }
    /** an opening point alone in a column's body, its next mark past that body's end, or null where it is not so */
    const pastColumn = (): Owned | null => {
      if (rA % 2 !== 1) return null
      // its stop: the first mark after it in its region (a footnote's or a float's, shipped elsewhere, passed over)
      let stop: Place | null = null
      for (let r = (rank.get(`${pa}|${qa}`) ?? -2) + 1; r >= 1 && r < seq.length && !stop; r++)
        if (regions[seq[r]![0] - 1]!.at[seq[r]![1]] === rA) stop = seq[r]!
      // the first end of a body after it, before its stop
      let E: Place | null = null
      for (let p = pa; p <= (stop ? stop[0] : pages.length) && !E; p++) {
        const pts = pages[p - 1]!.points
        for (let q = p === pa ? qa + 1 : 0; q < (stop && p === stop[0] ? stop[1] : pts.length); q++)
          if (/^be\d+$/.test(pts[q]!.name)) {
            E = [p, q]
            break
          }
      }
      if (!E) return f.want ? pastNotes(stop) : null
      if (f.want) {
        const { glyphs, boxes } = takeTo(stop)
        const end = textEnd(glyphs, stop ? pages[stop[0] - 1]!.points[stop[1]]!.name : null)
        return end > 0 ? { ...cut(HOW["open, past its column's end"], glyphs, boxes, end), toText: true } : null
      }
      if (f.blocked) return null
      // with no text after it: to its body's end, or through to its unit's next mark where that is its stop
      const stopName = stop ? pages[stop[0] - 1]!.points[stop[1]]!.name : null
      const through = stopName !== null && f.ends.includes(stopName)
      const { glyphs, boxes } = takeTo(through ? stop : E)
      return { how: HOW[through ? "open, past its column's end" : "open, to its column's end"], glyphs, boxes }
    }
    /** an opening point alone outside the bodies, its unit's last visible piece with no text after it, after its
     *  unit's end mark on its page (MARK_DEF sets the end mark before a display that ends a unit), no mark after it on its page:
     *  a display that ends a footnote (2610.16663v1 p16u58). What its region holds from it to the page's folio (folioOf) is what
     *  TeX set for it, where every line of it starts FOOT_DISPLAY_INDENT of its size or more right of where the footnote's own
     *  text starts its lines: a display is centred or indented in the footnote's measure, and a footnote after it with no mark
     *  of its own (a note of a URL alone) starts at that edge, its number within 1.8 em of it (LaTeX's \\@makefntext), and each
     *  line within FOOT_DISPLAY_GAP of its size of the one before it: a line of the page's foot above the folio (a copyright
     *  line, centred) stands \\footskip below the text block. None on a page with no folio to tell where it ends (a running
     *  foot's text would be hidden with it), where a line starts nearer or stands apart, or for a piece that is no display (an
     *  inline formula or a citation ends with its own ink, which this reading cannot tell from what follows it) */
    const footEnd = (): Owned | null => {
      if (!f.display || rA % 2 !== 0 || f.want || f.blocked || f.ends.some((n) => OPENING.test(n))) return null
      const end = f.ends.flatMap((n) => where.get(n) ?? []).find(([p, q]) => p === pa && q < qa)
      if (!end) return null
      const P = pages[pa - 1]!,
        G = P.glyphs,
        R = regions[pa - 1]!,
        stop = folioOf(P, R),
        glyphs: Place[] = [],
        boxes: Place[] = []
      if (stop < A.glyph || stop >= G.n) return null
      take(glyphs, boxes, pa, A.glyph, stop, A.box, P.boxAt[stop]!)
      if (!glyphs.length) return null
      // (the footnote's own text on this page: from its start mark there, else the page's start, to its end mark)
      const start = [`${m[2]}s`, `t${m[2]}s`, `h${m[2]}s`]
        .flatMap((n) => where.get(n) ?? [])
        .find(([p, q]) => p === pa && q < end[1])
      let edge = Infinity
      for (let g = start ? P.points[start[1]]!.glyph : 0; g < P.points[end[1]]!.glyph; g++)
        if (R.glyph[g] === rA && /\S/.test(G.u[g] ?? '')) edge = Math.min(edge, G.x0[g]!)
      if (edge === Infinity) return null
      let before: { y: number; size: number } | null = null
      for (let j = 0; j < glyphs.length; ) {
        let k = j,
          x0 = Infinity,
          size = 0
        const y = G.y[glyphs[j]![1]]!
        while (
          k < glyphs.length &&
          Math.abs(G.y[glyphs[k]![1]]! - y) < 0.5 * Math.max(G.size[glyphs[k]![1]]!, G.size[glyphs[j]![1]]!)
        ) {
          x0 = Math.min(x0, G.x0[glyphs[k]![1]]!)
          size = Math.max(size, G.size[glyphs[k]![1]]!)
          k++
        }
        if (x0 < edge + FOOT_DISPLAY_INDENT * size) return null
        if (before && Math.abs(before.y - y) > FOOT_DISPLAY_GAP * Math.max(before.size, size)) return null
        before = { y, size }
        j = k
      }
      return { how: HOW["open, to its column's end"], glyphs, boxes }
    }
    /** an opening point alone whose next mark is another region's (a float or a note TeX shipped into the stream after it, before
     *  the text after it): its ink is what its own region holds from it to the next mark there, on its page, up to the text after
     *  it (`want`), as `take` reads a region alone; or null where it is not so */
    const pastOther = (): Owned | null => {
      if (!f.want) return null
      const next = seq[(rank.get(`${pa}|${qa}`) ?? -2) + 1]
      if (!next || next[0] !== pa || regions[pa - 1]!.at[next[1]] === rA) return null
      let stop: Place | null = null
      for (let r = (rank.get(`${pa}|${qa}`) ?? -2) + 1; r >= 1 && r < seq.length && !stop; r++)
        if (regions[seq[r]![0] - 1]!.at[seq[r]![1]] === rA) stop = seq[r]!
      if (!stop || stop[0] !== pa) return null
      const { glyphs, boxes } = takeTo(stop)
      if (jumps(glyphs)) return null
      const end = textEnd(glyphs, pages[pa - 1]!.points[stop[1]]!.name)
      return end > 0 ? cut(HOW['open, to the text after it'], glyphs, boxes, end) : null
    }
    /** an opening point alone whose next mark is another unit's start in its own region: units TeX shipped into the body
     *  between the piece and the text after it (a class that sets a column's footnotes inside the body it brackets, REVTeX's
     *  ltxgrid), each whole (its start, then its end mark, on its page), the glyphs before each start on that start's line its
     *  label (a note's number), the text after it right after the last of them, on its page or at the head of its region on a
     *  later one. Its ink is what its region holds from it to the first such start, that unit's label left out, as at a later
     *  unit's start (toStart); or null where it is not so */
    const pastUnit = (): Owned | null => {
      if (!f.want) return null
      const first = seq[(rank.get(`${pa}|${qa}`) ?? -2) + 1]
      if (!first || first[0] !== pa || regions[pa - 1]!.at[first[1]] !== rA) return null
      /** what A's region holds from the point `from` to the point `to` (null: the paper's end), page by page */
      const between = (from: Place, to: Place | null): Place[] => {
        const out: Place[] = []
        for (let p = from[0]; p <= (to ? to[0] : pages.length); p++) {
          const P = pages[p - 1]!
          take(
            out,
            [],
            p,
            p === from[0] ? P.points[from[1]]!.glyph : 0,
            to && p === to[0] ? P.points[to[1]]!.glyph : P.glyphs.n,
            0,
            0,
          )
        }
        return out
      }
      /** the next mark in A's region after the point at rank r, on any page */
      const nextIn = (r: number): Place | null => {
        for (let x = r + 1; x >= 1 && x < seq.length; x++)
          if (regions[seq[x]![0] - 1]!.at[seq[x]![1]] === rA) return seq[x]!
        return null
      }
      let at: Place = [pa, qa],
        nx: Place | null = first
      for (let passed = 0; ; passed++) {
        const glyphs = between(at, nx)
        const N = nx ? pages[nx[0] - 1]!.points[nx[1]]! : null,
          s = N ? START.exec(N.name) : null
        const E =
          s && s[1] !== m[2]
            ? [`${s[1]}e`, `t${s[1]}e`, `h${s[1]}e`]
                .flatMap((n) => where.get(n) ?? [])
                .find(([p, q]) => p === nx![0] && q > nx![1])
            : undefined
        if (!E) return null
        if (passed > 0) {
          // (between the units: their labels alone, each on its start's line)
          const G = pages[nx![0] - 1]!.glyphs,
            y = G.y[N!.glyph]
          if (y === undefined || glyphs.some(([p, g]) => p !== nx![0] || Math.abs(G.y[g]! - y) > 0.5 * G.size[g]!))
            return null
        }
        at = E
        nx = nextIn(rank.get(`${E[0]}|${E[1]}`) ?? -2)
        const N2 = nx ? pages[nx[0] - 1]!.points[nx[1]]! : null,
          s2 = N2 ? START.exec(N2.name) : null
        if (s2 && s2[1] !== m[2]) continue
        if (textAt(pages, between(at, nx), f.want, erasure) !== 0) return null
        const { glyphs: own, boxes } = takeTo(first)
        if (jumps(own)) return null
        // (what stands before the first start on its line is that unit's label — a note's number — only where it is a label's form:
        // the piece's own words there say nothing tells the units after them its ink's, as for an earlier unit's marks set again)
        const F = pages[pa - 1]!.points[first[1]]!,
          G = pages[pa - 1]!.glyphs
        let k = own.length
        while (
          k > 0 &&
          F.glyph < G.n &&
          Math.abs(G.y[own[k - 1]![1]]! - G.y[F.glyph]!) < 0.5 * Math.max(G.size[own[k - 1]![1]]!, G.size[F.glyph]!)
        )
          k--
        const label = own
          .slice(k)
          .map(([p, g]) => pages[p - 1]!.glyphs.u[g] ?? '')
          .join('')
        if (labelText(label) && !isLabelForm(label)) return null
        return toStart(own, boxes, F)
      }
    }
    let e = alone()
    if (e.how === HOW['open, the text after it not found']) e = pastOther() ?? pastUnit() ?? e
    if (e.how === HOW['open, the next mark on another page'] || e.how === HOW['open, the text after it not found'])
      e = pastColumn() ?? e
    if (e.how === HOW['open, the next mark on another page']) e = footEnd() ?? e
    // (a reading past a draft image frame that the text after it does not end — it runs to its unit's next mark, its column's
    // end —: what TeX set between is not told, a figure after a heading's last piece (2010.11929v2's wrapfigure after
    // `\subsection{Inspecting \oursfull{}}`), nothing owned, as where the frame's mark stopped it before; FRAME. A reading past
    // its column's end that the text after it ends (Owned.toText) is told as the one to the text after it on its page: a display
    // holding a picture at a column's foot owns its frame and its number)
    if (
      e.how < OWNED &&
      e.how !== HOW['open, to the text after it'] &&
      !e.toText &&
      e.boxes.some(([q, b]) => framed[q - 1]?.box[b])
    )
      e = none(HOW["open, the next mark not its unit's"])
    if (f.group?.length && e.how < OWNED) {
      e = { ...e, how: HOW['open, with the displays after it'] }
      for (const g of f.group) if (!where.has(g)) out.set(g, none(HOW['in the display before it']))
    }
    out.set(name, e)
  }
  // a display its unit opens with, no point of its own (headEntries): by its unit's start mark, set once
  if (heads)
    for (const [name, list] of where) {
      if (!MARK_START.test(name) || list.length > 1 || twice.has(name)) continue
      const [p, q] = list[0]!
      headEntries(
        heads(name),
        pages[p - 1]!,
        regions[p - 1]!,
        p,
        q,
        (n) => where.has(n) || out.has(n),
        (n, e) => out.set(n, e),
      )
    }
  return out
}

/** a piece ownedPages has read the opening point of: its name, its point's index, its closing point's name, the page its
 *  closing point is awaited to (null: none), whether its stop is found, its region */
interface OpenPiece {
  name: string
  q: number
  close: string
  needPage: number | null
  stop: boolean
  r: number
  /** the unit's text after it (Follow.want): only a piece with text after it reads past a unit shipped whole (pastUnit) */
  want: boolean
}
/** a piece's closing point: a placeholder's (p) or a footnote call's (n) */
const CLOSING = /^[pn]\d+\.\d+b$/
/** a page of nothing, in a window's place for a page the window does not hold */
const EMPTY: StreamPage = Object.freeze({
  glyphs: Object.freeze({ n: 0 }) as StreamGlyphs,
  boxes: Object.freeze([]),
  points: Object.freeze([]),
  boxAt: new Int32Array(0),
  view: Object.freeze([0, 0, 0, 0] as const),
})

/**
 * ownedOf a page at a time (the page stream): the pages added in order, each piece found once every page it may read
 * is in, over a window of the pages held, and each page let go once no piece left to find may read it. A piece is found by
 * its opening point's page, in the pages' order and, on a page, as ownedOf meets them; it may read its own page, the page
 * of its closing point (its destination's, `closing(name)`: the two are one place in TeX's list, \axt@dest), and where it
 * has none, from its point on to the next point in its region (ownedOf's pastColumn; the document's end where there is
 * none); a closing point read on an earlier page than its opening one is put in the window as that one point (marks out
 * of order). What it finds is ownedOf's over the whole document, but that a piece's work is bounded per window (WORK) and
 * that a point read twice on pages apart is told by `twice()` (the caller's to apply: 'a mark set twice'), and a page at a
 * time by `repeats()`; `found()` the least page whose opening points are not all found yet.
 * `follows`, `dropped`: ownedOf's. `add(p, page, take)`: page p (1, 2, … in order), as ownedOf reads a page; `take(name,
 * e, pages)` is called for each piece found, `e` ownedOf's entry, `pages` the window (pages[p - 1] page p) while it is
 * held. `end(take)`: no page after; every piece left is found
 */
export function ownedPages({
  follows,
  dropped = [],
  closing = () => null,
  heads = null,
}: {
  follows: (name: string) => Follow | null
  dropped?: readonly string[]
  closing?: (name: string) => number | null
  heads?: ((start: string) => Head | null) | null
}) {
  const held = new Map<number, StreamPage>(),
    regions = new Map<number, Regions>(),
    counts = new Map<string, number>(),
    opened = new Set<string>(),
    early = new Map<string, Place>()
  /** the point names read a second time since `repeats()` was last asked */
  let fresh: string[] = []
  /** pages added, in order; their pieces, each { name, q, close, needPage, stop } */
  const queue: { p: number; pieces: OpenPiece[] }[] = []
  let last = 0
  const seqPoint = (name: string) => !BRACKET.test(name) && !NAME_POINT.test(name) && !READ_ALONE.test(name)
  /** whether page pa's pieces can be found: every page each may read is in */
  const ready = (entry: { pieces: readonly OpenPiece[] }, ended: boolean) => {
    if (ended) return true
    for (const x of entry.pieces) {
      if (x.needPage !== null && last < x.needPage && !counts.has(x.close)) return false
      if (x.stop === false) return false
    }
    return true
  }
  /** the first point after (p, q) in region r on the pages held from p to the last: found where one is. Another unit's start
   *  whose end TeX set after it on its page is no stop: a unit shipped whole into the region (a note a class sets inside the
   *  body), which ownedOf reads past to the text after it (pastUnit), on whatever page that text resumes; the stop is the
   *  first point after the units so shipped, for a piece with text after it (`want`: pastUnit reads none past them for another).
   *  `unit` the piece's own unit's id */
  const stopFrom = (p: number, q: number, r: number, unit: string | undefined, want: boolean) => {
    for (let s = p; s <= last; s++) {
      const P = held.get(s)!,
        at = regions.get(s)!.at
      for (let k = s === p ? q + 1 : 0; k < P.points.length; k++) {
        if (!seqPoint(P.points[k]!.name) || at[k] !== r) continue
        const u = START.exec(P.points[k]!.name)?.[1]
        const ends = want && u && u !== unit ? [`${u}e`, `t${u}e`, `h${u}e`] : null
        const e = ends ? P.points.findIndex((pt, j) => j > k && ends.includes(pt.name)) : -1
        // (and the notes up to the body's end after them, which ownedOf reads past to the text after it, pastNotes)
        if (e < 0) return true
        k = Math.max(e, unit === undefined ? -1 : bodyEndAfter(P.points, k, unit))
      }
    }
    return false
  }
  const find = (entry: { p: number; pieces: readonly OpenPiece[] }, take: Take) => {
    const pa = entry.p,
      W = new Array<StreamPage>(last).fill(EMPTY)
    for (let p = pa; p <= last; p++) W[p - 1] = held.get(p)!
    const mine = new Set(entry.pieces.map((x) => x.name))
    for (const x of entry.pieces) {
      const e = early.get(x.close)
      if (e && e[0] < pa && W[e[0] - 1] === EMPTY)
        W[e[0] - 1] = { ...EMPTY, points: [{ name: x.close, glyph: 0, box: 0 }] }
    }
    const out = ownedOf(W, { follows: (name) => (mine.has(name) ? follows(name) : null), dropped })
    for (const [name, e] of out) take(name, e, W)
  }
  const drain = (take: Take, ended = false) => {
    while (queue.length && ready(queue[0]!, ended)) find(queue.shift()!, take)
    // the pages no piece left may read
    const low = queue.length ? queue[0]!.p : last + 1
    for (const p of [...held.keys()])
      if (p < low) {
        held.delete(p)
        regions.delete(p)
      }
  }
  return {
    add(p: number, page: StreamPage, take: Take) {
      if (p !== last + 1) throw new RangeError(`page ${p} added after page ${last}`)
      last = p
      held.set(p, page)
      const R = regionsOf(page)
      regions.set(p, R)
      const pieces: OpenPiece[] = []
      page.points.forEach((pt, q) => {
        const name = pt.name
        const seen = (counts.get(name) ?? 0) + 1
        counts.set(name, seen)
        if (seen === 2) fresh.push(name)
        if (CLOSING.test(name) && !opened.has(`${name.slice(0, -1)}a`) && !early.has(name)) early.set(name, [p, q])
        if (!OPENING.test(name) || opened.has(name)) return
        opened.add(name)
        const f = follows(name)
        if (!f) return
        const close = `${name.slice(0, -1)}b`,
          at = closing(name)
        // a closing point to wait for (its destination's page; with none known, the document's end), or a stop where it has none
        pieces.push({
          name,
          q,
          close,
          needPage: f.closing ? (Number.isInteger(at) ? at : Infinity) : null,
          stop: f.closing || R.at[q]! % 2 !== 1,
          r: R.at[q]!,
          want: !!f.want,
        })
      })
      // the stops looked for again with each page: the pieces' pages' and this one's
      for (const entry of [...queue, { p, pieces }])
        for (const x of entry.pieces)
          if (x.stop === false && stopFrom(entry.p, x.q, x.r, OPENING.exec(x.name)?.[2], x.want)) x.stop = true
      queue.push({ p, pieces })
      drain(take)
      // (a display its unit opens with, by the start mark: its own page alone, so found with it; a start mark read again later is
      // told by twice(), the caller's to apply as for any point)
      if (heads) {
        let W: StreamPage[] | null = null
        const window = () => {
          if (!W) {
            W = new Array<StreamPage>(p).fill(EMPTY)
            W[p - 1] = page
          }
          return W
        }
        page.points.forEach((pt, q) => {
          if (!MARK_START.test(pt.name) || counts.get(pt.name)! > 1 || dropped.includes(pt.name)) return
          headEntries(
            heads(pt.name),
            page,
            R,
            p,
            q,
            (n) => opened.has(n),
            (n, e) => take(n, e, window()),
          )
        })
      }
    },
    end(take: Take) {
      drain(take, true)
    },
    /** the point names read more than once, on every page added */
    twice() {
      return new Set([...counts].filter(([, n]) => n > 1).map(([name]) => name))
    },
    /** the point names read a second time since this was last asked, in the order read: `twice()` a page at a time */
    repeats() {
      const out = fresh
      fresh = []
      return out
    },
    /** the least page an opening point still to be found stands on (one past the last page added where none is): every
     *  piece whose opening point stands before it has been taken */
    found() {
      return queue.length ? queue[0]!.p : last + 1
    },
  }
}

/** where the text `want` begins among the glyphs (indices into `glyphs`, [page, index] of `pages`): the first glyph from
 *  which their characters spell it (a hyphen the text has not passed over, white space never compared, the last glyph's
 *  characters past its end: a ligature), or from which they spell the start of it up to the last glyph (the text runs
 *  to the next point); -1 where it is nowhere */
function textAt(pages: readonly StreamPage[], glyphs: readonly Place[], want: string, quotes = false) {
  for (const e of textStarts(pages, glyphs, want, quotes)) return e
  return -1
}

/** textAt where the text after a piece runs to the point its glyphs end at (its unit's next mark; `rest` the whole of that
 *  text as spellOf reads it): the first place textAt would take from which the glyphs to their end spell `rest` exactly, else
 *  textAt's. The first WANT characters of the text after a piece may stand in the piece's own ink first: a display's
 *  \\text{for every} before "For", a URL's dots before the full stop after it (2610.16663v1 p45u229, 2610.21376v1 p9u88) */
function textTo(pages: readonly StreamPage[], glyphs: readonly Place[], want: string, rest: string, quotes: boolean) {
  const spelled = glyphs.map(([p, g]) => spellOf(pages[p - 1]!.glyphs.u[g] ?? ''))
  const at = new Array<number>(glyphs.length)
  let n = 0
  for (let j = 0; j < glyphs.length; j++) {
    at[j] = n
    n += spelled[j]!.length
  }
  const all = spelled.join('')
  let first = -1
  for (const e of textStarts(pages, glyphs, want, quotes)) {
    if (first < 0) first = e
    if (n - at[e]! === rest.length && all.endsWith(rest)) return e
  }
  return first
}

/** one glyph of any text but none in a text the probe showed (marks/marks.ts INK_ANY: a formula's glyph no character spells) */
const INK_ANY = '\uFFFC'
/** a glyph's or a text's characters as the split reads them: NFKC, white space out */
const setAs = (s: string) => s.normalize('NFKC').replace(/\s/g, '')
/** the glyph after the first of `glyphs` that set `text` whole from their first, character for character (a glyph's own
 *  characters a run of the text's, a blank glyph passed over, INK_ANY one glyph of any text but none), the glyph that completes
 *  it the last; -1 where they do not begin so */
function textedTo(pages: readonly StreamPage[], glyphs: readonly Place[], text: string) {
  const want = setAs(text)
  let n = 0
  for (let j = 0; j < glyphs.length && n < want.length; j++) {
    const [p, g] = glyphs[j]!,
      t = setAs(pages[p - 1]!.glyphs.u[g] ?? '')
    if (want[n] === INK_ANY) {
      if (!t) return -1
      n++
    } else if (!t) continue
    else if (want.startsWith(t, n) && !want.slice(n, n + t.length).includes(INK_ANY)) n += t.length
    else return -1
    if (n === want.length) return j + 1
  }
  return -1
}
/** where the text after a split's piece begins among `glyphs` from `end` on (textTo with its `rest`, the glyphs running to a
 *  piece of its unit's ends), as an index into `glyphs`; -1 where it is not found, or the piece would own nothing */
function afterText(
  pages: readonly StreamPage[],
  glyphs: readonly Place[],
  end: number,
  S: { want: string; rest: string },
  quotes: boolean,
) {
  const e = textTo(pages, glyphs.slice(end), S.want, S.rest, quotes)
  return e > 0 ? end + e : -1
}
/** whether the glyph at `end` (the first not blank from it) runs on as the word the glyph before it ends: both a letter or a
 *  digit, on one page, on one baseline and at one size (within a twentieth of it) — the macro's text then ended inside its word
 *  (a state its probe's call did not have), and what follows is no other piece's ink alone */
function runsOn(pages: readonly StreamPage[], glyphs: readonly Place[], end: number) {
  const word = /[\p{L}\p{N}]/u
  const [p0, g0] = glyphs[end - 1]!,
    G0 = pages[p0 - 1]!.glyphs
  let j = end
  while (j < glyphs.length && !setAs(pages[glyphs[j]![0] - 1]!.glyphs.u[glyphs[j]![1]] ?? '')) j++
  if (j >= glyphs.length) return false
  const [p1, g1] = glyphs[j]!,
    G1 = pages[p1 - 1]!.glyphs,
    a = setAs(G0.u[g0] ?? ''),
    b = setAs(G1.u[g1] ?? '')
  return (
    p0 === p1 &&
    word.test(a.at(-1) ?? '') &&
    word.test(b[0] ?? '') &&
    Math.abs(G0.y[g0]! - G1.y[g1]!) < 0.05 * G0.size[g0]! &&
    Math.abs(G0.size[g0]! - G1.size[g1]!) < 0.05 * G0.size[g0]!
  )
}

/**
 * The spacing accents a PDF reports a kernel text accent's glyph as that Unicode does not decompose, each with the combining mark
 * it sets. The kernel's text accents (ot1enc.def, t1enc.def, ts1enc.def: \\DeclareTextAccent's \\` \\' \\^ \\~ \\" \\H \\r \\v \\u \\=
 * \\. and the capital ones, the \\char of \\b \\c \\k) set the glyphs their fonts name grave, acute, circumflex, tilde, dieresis,
 * hungarumlaut, ring, caron, breve, macron, dotaccent, cedilla and ogonek (cmr10's own encoding, cm-super's and Latin Modern's
 * T1 and TS1 encodings), which a PDF reports as pdfTeX's glyphtounicode.tex (its ToUnicode) and PDF.js's glyph list (where it
 * has none) map those names, the same thirteen characters: ten decompose under NFKD into a space and their mark (´ ˜ ¯ ˘ ˙ ¨ ˚ ˝
 * ¸ ˛), these three do not, each the spacing clone of its mark (GRAVE ACCENT and COMBINING GRAVE ACCENT, MODIFIER LETTER
 * CIRCUMFLEX ACCENT and COMBINING CIRCUMFLEX ACCENT, CARON and COMBINING CARON). Neither maps the ties' glyphs (\\t, TS1's
 * tieaccent): no character to read
 */
const UNDECOMPOSED_ACCENTS: Readonly<Record<string, string>> = {
  '\u0060': '\u0300',
  '\u02c6': '\u0302',
  '\u02c7': '\u030c',
}
const asMarks = (c: string) => c.replace(/[\u0060\u02c6\u02c7]/g, (a) => UNDECOMPOSED_ACCENTS[a]!)

/** each place textAt's text begins at, in order */
function* textStarts(pages: readonly StreamPage[], glyphs: readonly Place[], want: string, quotes: boolean) {
  // (`quotes`: TeX's quotes as one, a straight one set as a curly one by OT1 and the source's '' read as ”)
  const fold = (c: string) =>
    quotes ? c.replace(/[\u201c\u201d\u201e\u201f\u2033"]/g, '"').replace(/[\u2018\u2019\u201a\u201b\u2032']/g, "'") : c
  // (both sides as Unicode decomposes them, NFKD: a letter TeX set by \\accent is two glyphs, the accent's own and the letter's,
  // which is the source's precomposed letter decomposed, its base and its combining mark; a mark set as a glyph of its own
  // stands with the letter after it (\\accent sets the accent first) unless the text looked for puts it on the letter before
  // (a cedilla a font composes under its letter), and the letter and its marks are compared in Unicode's canonical order. The
  // spacing accents NFKD leaves as they are, UNDECOMPOSED_ACCENTS, read as their marks on both sides: one written as it stands
  // in the text is the same mark there and on B, and still matches as written)
  want = fold(asMarks(want.normalize('NFKD')))
  const chars = glyphs.map(([p, g]) => fold(asMarks(charOf(pages[p - 1]!.glyphs.u[g]!))))
  const marksAlone = (c: string) => /^\p{M}+$/u.test(c)
  for (let e = 0; e < chars.length; e++) {
    if (!chars[e]) continue
    let w = 0,
      h = e,
      pending = ''
    for (; h < chars.length && w < want.length; h++) {
      let c = chars[h]
      if (!c) continue
      if (marksAlone(c)) {
        if (h > e && !pending && want.startsWith(c, w)) w += c.length
        else pending += c
        continue
      }
      if (pending) {
        c = (c.slice(0, 1) + pending + c.slice(1)).normalize('NFD')
        pending = ''
      }
      // a glyph of several characters (a ligature) may run past the characters looked for, between two of its characters: never
      // between a letter and its marks, a letter under an accent the text looked for does not write (a spacing accent set on
      // nothing, `\\^{}`, before the text's last letter is the ink of the piece before it)
      if (
        want.startsWith(c, w) ||
        (w + c.length > want.length && c.startsWith(want.slice(w)) && !/^\p{M}/u.test(c.slice(want.length - w)))
      ) {
        w += c.length
        continue
      }
      if ((c === '-' || c === '‐') && h > e) continue
      break
    }
    if (w >= want.length || (h === chars.length && w > 0)) yield e
  }
}
