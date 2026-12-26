// arXiv's ink, for the prepare's readings: every glyph of a page of
// arXiv's PDF placed as PDF.js's canvas places it, and the page's graphics as boxes, read from the page's operator list
// (page.getOperatorList(): fnArray, argsArray). The text layer gives a run's box only, its characters an even share of
// its width; the canvas places each glyph by its own width, which is where the layer erases and what a placeholder's
// rendering is cut from. Pure arithmetic on the list, in the page's user space (unrotated, y up, PDF units).
//
// What the canvas does (pdfjs-dist 6.3.289, display/canvas.js) and this follows: the graphics state's stack (save,
// restore, transform; a form XObject's matrix and box; a group; an annotation's own space), the text state (font and
// size, character and word spacing, horizontal scale, rise, leading, render mode), the text matrix and its line moves.
// In PDF.js 6 the evaluator gives every text-showing operator as showText (TJ's numbers inside its array), a text
// matrix as one argument, and a path as one constructPath ([painting op, data, minMax], minMax its box in the path's
// own space). arXiv's PDF is untrusted: no more than OPS_CAP operations and STEPS_MAX steps are read, the graphics
// state's stack holds no more than STACK_MAX copies (a level past it holds none, and ink placed in a state it lost caps the
// page), a reader that asks keeps no more than GLYPHS_PAGE glyphs and BOXES_PAGE boxes
// one by one (the boxes past it merged, below), a matrix or a number that is not one places
// nothing, and nothing here throws on a malformed list. Each bound is an abuse guard, twenty times or more above the
// corpus's heaviest page (measured 2026-10-16: the 2,793 pages of the 124 papers of data/corpus, read by the pinned
// PDF.js on the lite worker), and every one of those pages is read under them exactly as under none: no real page meets one.
// Imports only its readers of PDF.js's values (ink-args.ts) and the engine's shared reads (bounded-reads.ts, a leaf): a host
// runs it in a Worker or in Node alike.
import { at } from './bounded-reads.ts'
import {
  argsOf,
  fontIdOf,
  fontView,
  fourOf,
  gstateOf,
  lengthOf,
  listOf,
  minMaxOf,
  pathOf,
  procOf,
  shownOf,
  sixOf,
} from './ink-args.ts'
import type { Box4, Matrix, PdfFont, PdfGlyph } from './ink-args.ts'
import type { OpsReader } from './opstream.ts'

/** a page's common objects as PDF.js declares them (display/pdf_objects.js PDFObjects: `get(objId: string): any`, its any read
 *  as unknown, and `has(objId: string): boolean`): `has` optional, as the walk asks whether a reader gave it before it calls it
 *  (outlineBox; a reader may give `get` alone) */
export interface InkObjects {
  get(objId: string): unknown
  has?(objId: string): boolean
}
/** why a glyph's Unicode is no reading of it (read.ts noReadingOf, which alone tells): it is known to be another, or nothing is
 *  known */
export type NoReading = 'other' | 'unsaid'
/** a glyph as PDF.js's canvas places it: its character, its advance across (x0, x1) and baseline, size and the font's
 *  PostScript name (its subset tag kept: the font table strips it); `top` and `bottom` its own ink up and down, `ix0` and
 *  `ix1` across, where PDF.js gives its outline (outlineBox), else its font's declared ascent and descent and its advance */
export interface Glyph {
  u: string
  x0: number
  x1: number
  y: number
  top: number
  bottom: number
  size: number
  font: string
  ix0: number
  ix1: number
  /** its fill colour, 0xRRGGBB (black 0), or NO_FILL for none (a pattern's, a transparent one); none given, NO_FILL */
  fill?: number
  /** its size along the line where it differs from its size up (an expanded font's: emit) */
  along?: number
  /** a Type 3 glyph whose procedure paints its own colours (d0, a fill in it): `fill` no reading of its ink */
  ownColour?: boolean
  /** with `indices`: its text-showing operation's place among the page's own (-1 in an annotation's appearance), its
   *  place among that operation's glyphs, whether its Unicode is blank, and whether it is shown inside a form XObject */
  n?: number
  k?: number
  blank?: boolean
  form?: boolean
  /** with `turned` (the figures' reading): not wholly inside the clip in force (`clipped`); nothing of it shown (`unseen`: wholly
   *  outside the clip, painted at an alpha of 0, or covered whole by an opaque fill or image painted after it); its form's number and its
   *  innermost picture's (`fid`, `pid`) */
  clipped?: true
  unseen?: true
  fid?: number
  pid?: number
  /** its Unicode is no reading of it (set by read.ts, where the document is read `mapped`) */
  nu?: NoReading
}
/** a point of the marked compile (`/axt-<name> ri`): its name, and the glyphs and boxes the page showed before it */
export interface InkPoint {
  name: string
  glyph: number
  box: number
}
/** a line TeX set in a region of a kind (regionsOfPoints): its glyphs from `from` up to `to`, stream order */
export interface InkRegion {
  kind: string
  from: number
  to: number
}
/** what pageInk returns for a page: its glyphs and graphics boxes (images, paths: x0, y0, x1, y1) from its operator list, in
 *  stream order, every painted glyph whatever its Unicode; the marked compile's points among them, and each glyph's boxes before
 *  it; `capped` when the walk stopped at OPS_CAP, `stepsMax`, a state lost past STACK_MAX, `glyphsMax` or BOXES_CAP, `timedOut`
 *  when it stopped past `msMax` (a wait a reader asks: none by default, no clock read); `degraded` when the boxes past `boxesMax`
 *  were merged by the grid's cells (after the others, from `mergedAt`, each MERGED in `paths`); `rotated` when the page's /Rotate
 *  is not 0 (then nothing is read: no `paras`, `paraEnds` or `fronts`) */
export type PageInk = {
  glyphs: Glyph[]
  boxes: number[]
  points: InkPoint[]
  boxAt: number[]
  paras?: InkPoint[]
  paraEnds?: (InkPoint & { point: number; para: number })[]
  /** where TeX begins a front matter environment no author's (`fm<n>`, FRONT_POINT): the author block's end */
  fronts?: InkPoint[]
  /** where TeX ends a line at a forced break (`kb<n>`, FORCED_BREAK) */
  breaks?: InkPoint[]
  regions: InkRegion[]
  paths?: number[]
  /** with `indices` and `forms`: each box's placed form, the number of the form XObject painted on the page (its outermost `Do`, one each
   *  time it is painted) that painted it, 0 for the page's own: what one included graphic paints (own/own.ts, one ink) */
  boxForms?: number[]
  shows?: number
  turned?: TurnedGlyph[]
  offLevel?: Map<number, OffLevel>
  shapes?: Map<number, Shape>
  pictures?: InkPoint[]
  figures?: Map<string, Box4>
  unseen?: Set<number>
  /** with `indices`: the boxes of paths painted so that drawing them again in their colour would not paint them as they are
   *  (paintsAsIs): a fill not opaque or a pattern's, a stroke alone not opaque and Normal; a rule of a line is never one of them
   *  (own/own.ts lineRulesOf): the page's ink. Absent where there is none */
  unrepaintable?: Set<number>
  cut?: Map<number, Box4>
  capped: boolean
  timedOut: boolean
  degraded: boolean
  mergedAt: number | null
  rotated: boolean
}
/** pageInk's walk as a reader of the list in pieces (inkReader): an OpsReader, and the image objects its end will read (`asks`) */
export type InkReader = OpsReader<PageInk> & { asks(): string[] }
/** pageInk's options */
export interface PageInkOptions {
  rotate: number
  indices?: boolean
  /** with `indices`: each box's placed form (`boxForms`) */
  forms?: boolean
  /** a glyph's outline box by outlineKey, [] for none drawn (readOutlines') */
  outlines?: ReadonlyMap<string, Box4 | []> | null
  /** the outline boxes this reading meets are added to it, by outlineKey */
  collect?: Map<string, Box4 | []> | null
  glyphsMax?: number
  boxesMax?: number
  stepsMax?: number
  msMax?: number
  glyphsOnly?: boolean
  turned?: boolean
  /** with `turned`: every painted path's lines (`shapes`), not a figure's alone */
  shapesAll?: boolean
  /** the reader's own table across its pages, each font's name by its object: read once a document (none: once a page) */
  names?: Map<unknown, string> | null
  /** false: no figure path's lines (`shapes` empty), every other reading as it is */
  shapes?: boolean
  /** with `turned`: the page's image objects, by a paint's object id, as PDF.js resolves them (an id that starts `g_` the
   *  document's common objects', any other the page's own: PDF.js's canvas getObject). Given, an image painted after a glyph
   *  covers it as an opaque fill does where its samples are opaque (imageOpaque), read at the walk's end over the glyphs painted
   *  before it: the reader's `asks` names the objects it will read, which its host awaits first. None given, an image covers
   *  nothing */
  images?: InkObjects | null
}
/** a glyph set turned (pageInk's `turned`): its baseline from its origin to its advance's end, its direction, its size, its
 *  font's band in em, its own ink up and down from its baseline in em (`up`, `down`: its outline's, else its font's band), its
 *  box's index (-1 for none), the level glyphs and the pictures' points before it; `clipped` where its own ink (its outline,
 *  else its font's band, across its advance) is not wholly inside the clip in force; `unseen` where nothing of it is shown (that
 *  ink wholly outside the clip, painted at an alpha of 0, or covered whole by an opaque fill or image painted after it) */
export interface TurnedGlyph {
  u: string
  n: number
  k: number
  ox: number
  oy: number
  ex: number
  ey: number
  ux: number
  uy: number
  size: number
  ascent: number
  descent: number
  up: number
  down: number
  font: string
  fill: number
  box: number
  at: number
  pt: number
  blank?: true
  form?: true
  clipped?: true
  unseen?: true
  fid?: number
  pid?: number
  nu?: NoReading
}
/** a glyph not set level, turned or mirrored or sheared alike, by its box (pageInk's `turned`): its show and its place in it, and
 *  its ink on the page as a level glyph's is read, its outline up and down, its advance and its outline across, as far as the clip
 *  shows it: its box is its face's band */
export interface OffLevel {
  n: number
  k: number
  ink: Box4
}
/** a figure's painted path as its lines (pageInk's `turned`): its segments on the page (x0, y0, x1, y1 stride 4), whether it
 *  strokes and fills, its half line width on the page, whether its fill is a tiling pattern's (`pattern`) and whether it covers
 *  what was painted under it (`opaque`: a colour at an alpha of 1, under no blend mode but Normal and no soft mask), and its
 *  fill's colour as the page's operators set it (0xRRGGBB, every colour space as PDF.js turns it to RGB; none for a pattern's
 *  or PDF.js's transparent: `colour`), which tells a fill a reader sees from one of the colour under it (locate/frames.ts) */
export interface Shape {
  segs: Float32Array
  stroke: boolean
  fill: boolean
  hw: number
  pattern?: true
  opaque?: true
  colour?: number
  /** a stroke's own: its colour as the page's operators set it (0xRRGGBB, every space as PDF.js turns it to RGB; none for a
   *  pattern's or PDF.js's transparent), its width on the page (`hw` is floored for the ink's reading, this is the PDF's; none
   *  under a transform that scales across and along differently, whose level and upright lines are of two widths), its
   *  line cap where not butt (PDF's 1 round, 2 projecting square), whether a dash is in force, and whether it covers what was
   *  painted under it as a fill's `opaque` does (`strokeOpaque`: at a stroking alpha of 1, under no blend mode but Normal and no
   *  soft mask) */
  strokeColour?: number
  strokeOpaque?: true
  width?: number
  cap?: number
  dashed?: true
}
/** why a page's ink is not read whole: nothing read, past a cap, past the walk's backstop; null where it is read whole */
export type Unread = 'rotated' | 'capped' | 'timedOut'
/** a page's glyphs packed as columns (packGlyphs): the i-th of each the glyph `order[i]` (each in its own place where no
 *  order is given); `ix0` and `ix1` its ink across with its advance; `font` the id `fontIds` gives (-1 where none is
 *  asked); `most` the largest size */
export type PackedGlyphs = {
  n: number
  x0: Float64Array
  x1: Float64Array
  y: Float64Array
  top: Float64Array
  bottom: Float64Array
  ix0: Float64Array
  ix1: Float64Array
  size: Float64Array
  font: Int32Array
  u: string[]
  fill: Int32Array
  most: number
}
/** a column packGlyphs may keep (GLYPH_COLUMNS') */
export type GlyphColumn = (typeof GLYPH_COLUMNS)[number]
type PackOptions = { order?: readonly number[] | null; fontIds?: ((font: string) => number) | null }
/** the columns packGlyphs makes, each written by its name (any of them, or none) */
type PackSink = { [column: string]: unknown; n: number; most: number } & Partial<Omit<PackedGlyphs, 'n' | 'most'>>
/** the graphics state the walk keeps (fresh's) */
interface InkState {
  ctm: Matrix
  clip: Box4 | null
  lw: number
  font: PdfFont | null
  fontId: string
  size: number
  dir: number
  cs: number
  ws: number
  hs: number
  rise: number
  leading: number
  tr: number
  tm: Matrix
  x: number
  y: number
  lx: number
  ly: number
  pendingClip: boolean
  lost: boolean
  fill: number
  /** the stroke colour, 0xRRGGBB (PDF's default black, 0), or NO_FILL for one of no colour (a pattern, PDF.js's transparent) */
  stroke: number
  /** the line cap (PDF's 0 butt, 1 round, 2 projecting square) and whether a dash is in force */
  cap: number
  dashed: boolean
  form: number
  formId: number
  /** the outermost form painted now (its number, formId's), 0 on the page itself */
  topForm: number
  ca: number
  CA: number
  ga: number
  gclip: Box4 | null
  tile: boolean
  bm: boolean
  sm: boolean
  gblend: boolean
  rclip: boolean
  /** the glyphs the clip in force is made of (text shown in a clipping mode, 4 to 7): their box on the page, and the points
   *  before the first of them; null where it is made of none */
  glyphClip: { box: Box4; points: number } | null
}
/** what a Type 3 glyph's procedure paints (paintOf) */
interface Paint {
  d0: boolean
  fill: boolean
  stroke: boolean
  lit: boolean
}
/** the runtime's clock where it has one (Node's and the browser's global, which the package's ESNext library does not declare) */
declare const performance: { now(): number } | undefined

/** the operations read on a page at most; past it the page is capped (its reader gives it no ink). The corpus's busiest
 *  page holds 146,115 (2608.12606 page 5: 17,903 paths, each with its save, transform, colour, width and restore; the next
 *  102,052, and 6 pages of 2,793 more than 50,000); this is 20.5 times that. It bounds the walk, not the page: PDF.js
 *  parses a page to its end whatever the walk. A list read whole (pageInk) is the dearer: a
 *  painted path is some 580 bytes of it (`re f`; a plot's mix 150 an operation), so a page of paths fills the server's 768
 *  MiB at some 1,300,000 of them, long before this (still 58 times the corpus's most, 22,381 paths a page); one read in
 *  PDF.js's pieces (inkReader: readPdf, the prepare's) is held a piece at a time. 25,000 saves left open cost PDF.js's parse 19 s (it grows
 *  with their square: 100,000, 299 s). The prepare's readers wait for a page's list however long it
 *  takes (opstream.ts readOps): no clock decides what is read, and a parse that never ends is the run's deadline's */
export const OPS_CAP: number = 3_000_000
/** the glyphs a page's ink holds at most, where its reader asks (`glyphsMax`): one text-showing operation may show any
 *  number of glyphs, so OPS_CAP alone does not bound a page's ink. A page past it is capped as one past OPS_CAP is: no ink,
 *  that page alone. The densest page of the corpus's arXiv PDFs holds a few thousand */
export const GLYPHS_PAGE: number = 100_000
/** the steps a page's walk takes at most (`stepsMax`): an operation, each element of a shown array (a glyph, a number), each
 *  box placed (a path's, an image's or each of its placements, a shading's, a glyph set turned), each entry of a graphics
 *  state, each cell a merged box meets. Past it reading stops and the page is capped: the walk's own bound, counted, so that
 *  a page is read alike on every machine (OPS_CAP alone does not bound it: one operation may carry any number of glyphs,
 *  numbers or placements). The corpus's busiest page takes 173,861 (2608.12606 page 5; the gate's 30 outputs 22,639 at
 *  most); this is 28.8 times that. On a laptop the dearest kinds reach it in 0.3 to 0.6 s (a painted path merged, an
 *  image's placements); a page of the corpus walks at 310 ns a step at worst */
export const STEPS_MAX: number = 5_000_000
/** the boxes a page's ink keeps one by one at most where its reader asks (`boxesMax`), every box it holds counted: past it
 *  each further box, of whatever kind (a path's, an image's or one of its placements, a shading's, a glyph set turned), is
 *  merged into the cells of a grid it meets (TILE), and the page is `degraded`. What a reader holds of a page's boxes is
 *  so bounded whatever the page: some 140 bytes a box in all (the walk's 4 numbers and kind, the reader's own array of
 *  them), 65 MB at the budget and its 4,096 cells. The corpus's most: 22,101 boxes (2608.27728 page 15); this is 22.6
 *  times that */
export const BOXES_PAGE: number = 500_000
/** the boxes a page's ink holds at most, whatever its reader: one operation may place any number of them (a repeat or a group
 *  of images, which PDF.js's own list for getOperatorList never holds, its queue optimiser being off for it, but a list from
 *  elsewhere may; a text-showing operation's glyphs set turned, a box each), so OPS_CAP alone does not bound them. A page past
 *  it is capped as one past OPS_CAP is: no ink, that page alone. A reader that asks for BOXES_PAGE never meets it (its boxes
 *  past the budget are merged, 4,096 at most); the corpus's most is 22,101 boxes (2608.27728 page 15) */
export const BOXES_CAP: number = 1_000_000
/** the graphics state's levels that hold a copy of it at most (a save, a form, a group, an annotation each push one; a copy
 *  some 177 bytes: 3,000,000 saves unrestored held 530 MB). Past it a level holds none: its save changes nothing, and the
 *  walk goes on exactly; its restore cannot give back the state of its save, and ink placed before a restore reaches a level
 *  that holds a copy caps the page (pageInk's `lost`), so a page is read exactly or not at all. Measured 2026-10-17 (the
 *  127 papers of data/corpus and the gate's pack, 2,836 pages, by the pinned PDF.js): the deepest 27 (2608.04183 page 15),
 *  then 26 and 19, the median paper's deepest 6; and no page leaves a save open at its list's end. This is 37 times that */
export const STACK_MAX: number = 1_000
/** a degraded page's grid: cells of TILE points from the page's origin, TILES across and up (1,536 points), the
 *  outermost reaching on past the grid (a box beyond it lands there). A merged box is the union of the parts of the boxes
 *  past the budget that lie in its cell: every one of their points is in a merged box, none is more than a cell from one of
 *  them, and the cells are 4,096 at most. A page larger than the grid (a poster), or set far from the origin, has its
 *  outer cells' boxes coarser: they cover more than the ink, which is safe (kept ink where there is none) */
const TILE = 24,
  TILES = 64
/** a merged box's kind in `paths` (beside -1 to -4): no path of the page's own, so that nothing removes or owns it */
export const MERGED: number = -5
/** the kind (`paths`) of a shading painted into the shapes of glyphs: this, less its place among the page's shadings */
export const GLYPH_FILL = MERGED - 1
/** the walk's steps (STEPS_MAX's) between two readings of the clock */
const CLOCK_EVERY = 1024
const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/** where a font gives no ascent or descent (an old Type 3 font gives none worth reading) */
const ASCENT = 0.75,
  DESCENT = -0.22
/** a glyph's run counts as level when its rise across is under this share of its advance */
const LEVEL = 1e-3
/** a turned glyph's axes meet square within this share (a cosine): a shear past it is no turn (pageInk's `turned`) */
const TURN_SKEW = 0.02
/** a TikZ picture's points (marks/marks.ts POINTS_TEX, around pgf's picture): a figure's text and lines lie between them */
export const PICTURE_START = 'zs',
  PICTURE_END = 'ze'
/** a region's points (marks/marks.ts regionsTex, POINTS_TEX): `<kind>s<n>` before a line TeX set in a region of that kind,
 *  `<kind>e<n>` after it, the kind's name one of REGION_POINT_KINDS. A code region's: each line of the body of an environment
 *  the source sets as code (source/latex-front.ts codeEnvsOf, the listing packages' own), whatever box or picture holds it. A
 *  display's: each display TeX sets, its start before its formula's first ink and its end the last thing in its formula,
 *  before its number, or after each of its rows where TeX set it as an alignment; a display the source ends with $$ has no
 *  end, and its start alone states no region */
export const REGION_POINT = /^(cd|dp|dt|dm)([se])(\d+)$/
/** the region kinds by their points' names (read by locate's ledger, figures and ink units: ledger.ts, figure-text.ts,
 *  ink-units.ts): a display's text,
 *  `dtext`, what an \\hbox opened in its math set in text mode (`dts<n>` first in the box, `dte<n>` after it); `dmath`, the math
 *  opened again in such a text (`dms<n>`, `dme<n>`) */
export const REGION_POINT_KINDS = Object.freeze<Record<string, string>>({
  cd: 'code',
  dp: 'display',
  dt: 'dtext',
  dm: 'dmath',
})
/** the kinds whose region runs to its last end: an alignment's rows each end with one (marks/marks.ts POINTS_TEX \\axt@dpcr) */
const TO_LAST_END = new Set(['display'])
/** the kinds whose start and end are paired alone, never from or to a column body's bracket: a box TeX set once and placed
 *  elsewhere (\\setbox), or set again (\\copy, \\unhcopy), states nothing */
const PAIRED = new Set(['dtext', 'dmath'])
/** a column body's bracket (marks/marks.ts POINTS_TEX: `bs<n>` before it, `be<n>` after it) */
const BODY_BRACKET = /^b[se]\d+$/
/** a figure's curve as this many chords (`turned`'s shapes), and the numbers a page's shapes hold at most */
const CURVE_STEPS = 8,
  SHAPE_NUMBERS_PAGE = 1_000_000
const FONT_MATRIX: Matrix = [0.001, 0, 0, 0.001, 0, 0]
/** a matrix that was not one: everything under it is placed nowhere (each number it gives is not finite) */
const BROKEN = Object.freeze<Matrix>([Number.NaN, Number.NaN, Number.NaN, Number.NaN, Number.NaN, Number.NaN])
const IDENTITY = Object.freeze<Matrix>([1, 0, 0, 1, 0, 0])

const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
]
/** six numbers from an argument (an array or a typed array), else BROKEN */
function matrixOf(v: unknown): Matrix {
  return sixOf(v) ?? BROKEN
}
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const finite = (...xs: number[]): boolean => xs.every(Number.isFinite)

/** a fresh graphics state: the page's own, or an annotation's. `fill`: the fill colour, 0xRRGGBB (PDF's default black, 0), or
 *  NO_FILL for one of no colour (a pattern, PDF.js's transparent); `ca`, `CA` the alpha constants (a fill's and an image's, a
 *  stroke's) and `ga` the alpha the groups open now are painted with, multiplied, and `gclip` the box the groups open now bound
 *  what they paint to, as PDF.js bounds a group (the figures' reading: `unseen`, `cut`); `bm`, `sm` whether a blend mode other
 *  than Normal, or a soft mask, is in force, and `gblend` whether a group open now is painted under either, so that what is
 *  painted now does not simply cover what lies under it; `rclip` whether every clip in force, and every group's bounds, is a
 *  rectangle on the page's axes, so that `clip` (their box) is where what is painted now shows (the figures' reading: a shape's
 *  `opaque`) */
const fresh = (): InkState => ({
  ctm: IDENTITY,
  clip: null,
  lw: 1,
  font: null,
  fontId: '',
  size: 0,
  dir: 1,
  cs: 0,
  ws: 0,
  hs: 1,
  rise: 0,
  leading: 0,
  tr: 0,
  tm: IDENTITY,
  x: 0,
  y: 0,
  lx: 0,
  ly: 0,
  pendingClip: false,
  lost: false,
  fill: 0,
  stroke: 0,
  cap: 0,
  dashed: false,
  form: 0,
  formId: 0,
  topForm: 0,
  ca: 1,
  CA: 1,
  ga: 1,
  gclip: null,
  tile: false,
  bm: false,
  sm: false,
  gblend: false,
  rclip: true,
  glyphClip: null,
})
/** whether a matrix keeps a rectangle on the page's axes (a scale, a translation, a quarter turn, a mirror) */
const squareOf = (m: Matrix): boolean =>
  (Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9) || (Math.abs(m[0]) < 1e-9 && Math.abs(m[3]) < 1e-9)
/** whether a matrix scales across and along alike (a uniform scale, turned or mirrored or not: its two columns at a right angle
 *  and of one length, within the arithmetic's rounding of their size), so that a stroke's one width is its width on the page in
 *  every direction */
const similar = (m: Matrix): boolean => {
  const n = m[0] * m[0] + m[1] * m[1] + m[2] * m[2] + m[3] * m[3]
  return (
    Math.abs(m[0] * m[2] + m[1] * m[3]) <= 1e-9 * n &&
    Math.abs(m[0] * m[0] + m[1] * m[1] - m[2] * m[2] - m[3] * m[3]) <= 1e-9 * n
  )
}
/** whether a path PDF.js gives (constructPath's data: 0 moveTo, 1 lineTo, 2 and 3 curves, 4 closePath) is one rectangle on the
 *  page's axes under matrix `m`: one subpath of four corners, its edges level and upright in turn (0.01 of a unit across) */
function rectPathOf(m: Matrix, path: unknown): boolean {
  const data = pathOf(path)
  if (!data) return false
  const pts: [number, number][] = []
  for (let i = 0, moves = 0; i < data.length; ) {
    const o = data.at(i++)
    if (o === 4) continue
    if (o !== 0 && o !== 1) return false
    if (o === 0 && ++moves > 1) return false
    const x = data.at(i),
      y = data.at(i + 1)
    i += 2
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false
    const X = m[0] * x + m[2] * y + m[4],
      Y = m[1] * x + m[3] * y + m[5],
      p = pts.at(-1)
    if (!p || Math.abs(p[0] - X) > 0.01 || Math.abs(p[1] - Y) > 0.01) pts.push([X, Y])
  }
  if (pts.length === 5 && Math.abs(pts[0]![0] - pts[4]![0]) <= 0.01 && Math.abs(pts[0]![1] - pts[4]![1]) <= 0.01)
    pts.pop()
  if (pts.length !== 4) return false
  const level = (i: number) => Math.abs(pts[i]![1] - pts[(i + 1) % 4]![1]) <= 0.01,
    upright = (i: number) => Math.abs(pts[i]![0] - pts[(i + 1) % 4]![0]) <= 0.01
  return (level(0) && upright(1) && level(2) && upright(3)) || (upright(0) && level(1) && upright(2) && level(3))
}
/** whether a segment on the page from (ax, ay) to (bx, by) passes inside a box (x0, y0, x1, y1), its edges not: the part of the
 *  segment inside the box with its edges (Liang and Barsky's clip), whose middle is inside the box proper where any of it is, the
 *  box being convex; a segment along an edge, or touching a corner, is not inside */
function entersBox(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): boolean {
  const dx = bx - ax,
    dy = by - ay
  // (the segment's parameter from 0 to 1 cut to the inner side of the box's left, right, bottom and top sides in turn)
  const t: [number, number] = [0, 1]
  if (!inside(t, -dx, ax - x0) || !inside(t, dx, x1 - ax) || !inside(t, -dy, ay - y0) || !inside(t, dy, y1 - ay))
    return false
  const mid = (t[0] + t[1]) / 2,
    mx = ax + mid * dx,
    my = ay + mid * dy
  return mx > x0 && mx < x1 && my > y0 && my < y1
}
/** Liang and Barsky's step: a segment's parameter range `t` cut to one side's inner half plane, `p` the segment's motion across
 *  the side and `q` its start's distance inside it; false where nothing of the range is left */
function inside(t: [number, number], p: number, q: number): boolean {
  if (p === 0) return q >= 0
  const r = q / p
  if (p < 0) {
    if (r > t[1]) return false
    if (r > t[0]) t[0] = r
  } else {
    if (r < t[0]) return false
    if (r < t[1]) t[1] = r
  }
  return true
}
/** the numbers a fill's prepared region keeps of each of its pieces (fillRegion): its kind (0 a straight edge, 1 a curve), the
 *  edge's ends or the curve's chord's (ax, ay, bx, by) and the box that decides what it meets (the edge's own; the curve's points'
 *  and control points', which holds the curve) */
const PIECE = 9
/** a region of at most this many pieces is read whole for every box; past it, from its second box on, by the cells of its grid */
const REGION_LINEAR = 32
/** the cells of a region's grid across and up at most (the square root of its pieces, below it) */
const REGION_GRID = 256
/** the cells a piece's box may meet and be kept in each of them; a piece whose box meets more is in the list every box reads */
const REGION_CELLS = 8
/** a fill's region, prepared once (fillRegion): `holds` the test of one box, `read` the path's numbers the preparation read and
 *  `last` the pieces and cells the last test visited, the steps each costs the walk */
export interface FillRegion {
  holds(x0: number, y0: number, x1: number, y1: number): boolean
  readonly read: number
  last: number
}
/**
 * The region a path PDF.js gives encloses under matrix `m` (constructPath's data: 0 moveTo, 1 lineTo, 2 and 3 curves, 4 closePath;
 * each subpath closed, as a fill closes it), by the nonzero rule or the even-odd one, prepared once for the boxes a cover tests:
 * `holds(x0, y0, x1, y1)` whether it holds a box on the page (of some area) whole. Held where no edge of the region passes inside
 * the box and the box's middle is inside the region: the region's edges then leave the box whole on one side of them. A straight
 * edge is read exactly; a curve by the box of its points and control points, which holds the curve (a Bézier curve lies in its
 * control points' hull): a box a curve's control box meets is not held, whether the curve passes clear of it or not, and one clear
 * of every such box is inside or outside alike by the curve or by its chord, which the middle's count reads. A path of no reading
 * holds nothing.
 * The answer is the one test's whatever the path's size; its cost is not. The path is read once into its pieces (an edge, a
 * curve), each in the page's space as the test reads it; a region of more than REGION_LINEAR pieces keeps them, from its second
 * box on, by the cells of a grid over their boxes, and a box's test reads only the pieces that can decide it: those whose box
 * meets the cells about the box (an edge that passes inside it lies there), and those that cross the level line through its
 * middle in the cells of that line's row on the side of fewer cells (each subpath closed, the crossings of a line by its edges
 * going up and down are as many: the winding to one side is the other's, turned). Where the test's arithmetic could stand a
 * rounding past a piece's own box, the cells read reach 1e-9 of the coordinates' size past the box. Each glyph's test reading
 * the whole path, a figure's fill of 154,688 numbers over a page's glyphs took the walk past STEPS_MAX and the page was capped
 * (2611.26863v1 p1; PDF-READER §18.98)
 */
export function fillRegion(m: Matrix, path: unknown, evenOdd: boolean): FillRegion {
  const data = pathOf(path)
  const P = data ? piecesOf(m, data) : null
  const n = P ? P.length / PIECE : 0
  let asked = 0
  // (the grid, made at the second box: its cells' pieces in one list by cell (`at` its starts), and the pieces of many cells)
  let grid: RegionGrid | null = null
  let seen: Uint32Array | null = null,
    stamp = 0
  const region: FillRegion = {
    read: data?.length ?? 0,
    last: 0,
    holds(x0, y0, x1, y1) {
      region.last = 0
      if (!P || !(x1 > x0 && y1 > y0)) return false
      const cx = (x0 + x1) / 2,
        cy = (y0 + y1) / 2
      /** whether piece j meets the box: an edge that passes inside it, a curve whose control box meets it */
      const meets = (j: number): boolean => {
        const o = j * PIECE
        return P[o] === 0
          ? entersBox(P[o + 1]!, P[o + 2]!, P[o + 3]!, P[o + 4]!, x0, y0, x1, y1)
          : P[o + 5]! < x1 && P[o + 7]! > x0 && P[o + 6]! < y1 && P[o + 8]! > y0
      }
      /** piece j's crossing of the level line through the box's middle (its edge, or its chord): 0 where it crosses none, else
       *  1 going up, -1 going down; doubled where the crossing lies to the middle's right */
      const crossing = (j: number): number => {
        const o = j * PIECE,
          ax = P[o + 1]!,
          ay = P[o + 2]!,
          bx = P[o + 3]!,
          by = P[o + 4]!
        if (!((ay <= cy && by > cy) || (by <= cy && ay > cy))) return 0
        const s = by > ay ? 1 : -1
        return ax + ((cy - ay) / (by - ay)) * (bx - ax) > cx ? 2 * s : s
      }
      if (n <= REGION_LINEAR || asked++ === 0) {
        region.last = n
        let wind = 0
        for (let j = 0; j < n; j++) {
          if (meets(j)) return false
          const k = crossing(j)
          if (k === 2 || k === -2) wind += k / 2
        }
        return evenOdd ? wind % 2 !== 0 : wind !== 0
      }
      if (!grid) {
        grid = gridOf(P, n)
        seen = new Uint32Array(n)
        region.last += grid.size
      }
      const { gx, col, row, at, of, wide } = grid,
        S = seen!
      let visited = 0
      // (the margin: past a piece's box by a rounding of the test's arithmetic, 1e-9 of the coordinates' size)
      const d = 1e-9 * (1 + Math.max(grid.scale, Math.abs(x0), Math.abs(x1), Math.abs(y0), Math.abs(y1)))
      stamp++
      for (let r = row(y0 - d), r1 = row(y1 + d); r <= r1; r++)
        for (let c = col(x0 - d), c1 = col(x1 + d); c <= c1; c++) {
          const e = r * gx + c
          visited += 1 + at[e + 1]! - at[e]!
          for (let k = at[e]!; k < at[e + 1]!; k++) {
            const j = of[k]!
            if (S[j] === stamp) continue
            S[j] = stamp
            if (meets(j)) {
              region.last += visited
              return false
            }
          }
        }
      visited += wide.length
      for (const j of wide)
        if (meets(j)) {
          region.last += visited
          return false
        }
      // (the crossings on the side of fewer cells; to the left, the winding is the right's turned)
      const cc = col(cx),
        right = gx - cc <= cc + 1,
        r = row(cy)
      let wind = 0
      stamp++
      const count = (j: number): void => {
        const k = crossing(j)
        if (right ? k === 2 || k === -2 : k === 1 || k === -1) wind += right ? k / 2 : k
      }
      for (let c = right ? col(cx - d) : 0, c1 = right ? gx - 1 : col(cx + d); c <= c1; c++) {
        const e = r * gx + c
        visited += 1 + at[e + 1]! - at[e]!
        for (let k = at[e]!; k < at[e + 1]!; k++) {
          const j = of[k]!
          if (S[j] === stamp) continue
          S[j] = stamp
          count(j)
        }
      }
      visited += wide.length
      for (const j of wide) count(j)
      region.last += visited
      if (!right) wind = -wind
      return evenOdd ? wind % 2 !== 0 : wind !== 0
    },
  }
  return region
}
/** a region's grid (fillRegion): `gx` by `gy` cells over its pieces' boxes, `col` and `row` a coordinate's cell (the outermost
 *  reaching on past the grid), `at` each cell's start in `of`, its pieces; `wide` the pieces whose box meets more than
 *  REGION_CELLS cells; `scale` the largest size of a coordinate of the pieces; `size` the steps its making took */
interface RegionGrid {
  gx: number
  gy: number
  col: (x: number) => number
  row: (y: number) => number
  at: Int32Array
  of: Int32Array
  wide: number[]
  scale: number
  size: number
}
/** a cell's index along one axis of `g` cells from `v0`, each `w` wide (one cell where they have no finite width) */
const cellsAlong = (v0: number, w: number, g: number): ((v: number) => number) =>
  g === 1
    ? () => 0
    : (v) => {
        const c = Math.floor((v - v0) / w)
        return c > 0 ? (c < g ? c : g - 1) : 0
      }
function gridOf(P: readonly number[], n: number): RegionGrid {
  let X0 = Infinity,
    Y0 = Infinity,
    X1 = -Infinity,
    Y1 = -Infinity
  for (let o = 0; o < P.length; o += PIECE) {
    if (P[o + 5]! < X0) X0 = P[o + 5]!
    if (P[o + 6]! < Y0) Y0 = P[o + 6]!
    if (P[o + 7]! > X1) X1 = P[o + 7]!
    if (P[o + 8]! > Y1) Y1 = P[o + 8]!
  }
  const g = Math.min(REGION_GRID, Math.ceil(Math.sqrt(n))),
    w = (X1 - X0) / g,
    h = (Y1 - Y0) / g,
    gx = w > 0 && w < Infinity ? g : 1,
    gy = h > 0 && h < Infinity ? g : 1,
    col = cellsAlong(X0, w, gx),
    row = cellsAlong(Y0, h, gy)
  // (each piece's cells: counted, then placed; a piece of more than REGION_CELLS cells in `wide`)
  const at = new Int32Array(gx * gy + 1),
    wide: number[] = []
  let inserts = 0
  const span = (j: number): [number, number, number, number] | null => {
    const o = j * PIECE,
      c0 = col(P[o + 5]!),
      c1 = col(P[o + 7]!),
      r0 = row(P[o + 6]!),
      r1 = row(P[o + 8]!)
    return (c1 - c0 + 1) * (r1 - r0 + 1) > REGION_CELLS ? null : [c0, c1, r0, r1]
  }
  const spans = new Array<[number, number, number, number] | null>(n)
  for (let j = 0; j < n; j++) {
    const s = span(j)
    spans[j] = s
    if (!s) {
      wide.push(j)
      continue
    }
    for (let r = s[2]; r <= s[3]; r++) for (let c = s[0]; c <= s[1]; c++) at[r * gx + c + 1]!++
    inserts += (s[1] - s[0] + 1) * (s[3] - s[2] + 1)
  }
  for (let e = 0; e < gx * gy; e++) at[e + 1]! += at[e]!
  const of = new Int32Array(inserts),
    fill = at.slice(0, gx * gy)
  for (let j = 0; j < n; j++) {
    const s = spans[j]
    if (s) for (let r = s[2]; r <= s[3]; r++) for (let c = s[0]; c <= s[1]; c++) of[fill[r * gx + c]!++] = j
  }
  const scale = Math.max(Math.abs(X0), Math.abs(X1), Math.abs(Y0), Math.abs(Y1))
  return { gx, gy, col, row, at, of, wide, scale, size: n + inserts + gx * gy }
}
/** a path's pieces in the page's space under matrix `m` (fillRegion's, PIECE numbers each): each straight edge, each subpath's
 *  closing edge where it does not end where it began, each curve's chord with its points' and control points' box; null for a
 *  path of no reading (a coordinate of no number, a line or a curve before a move, a code of none) */
function piecesOf(m: Matrix, data: NonNullable<ReturnType<typeof pathOf>>): number[] | null {
  const X = (px: number, py: number): number => m[0] * px + m[2] * py + m[4],
    Y = (px: number, py: number): number => m[1] * px + m[3] * py + m[5]
  const out: number[] = []
  let px = Number.NaN,
    py = Number.NaN,
    sx = Number.NaN,
    sy = Number.NaN,
    open = false
  const edge = (ax: number, ay: number, bx: number, by: number): void => {
    out.push(0, ax, ay, bx, by, Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by))
  }
  const close = (): void => {
    if (open && !(px === sx && py === sy)) edge(px, py, sx, sy)
  }
  for (let i = 0; i < data.length; ) {
    const o = data.at(i++)
    if (o === 0) {
      close()
      px = sx = X(data.at(i), data.at(i + 1))
      py = sy = Y(data.at(i), data.at(i + 1))
      if (!finite(px, py)) return null
      open = true
      i += 2
    } else if (o === 1) {
      const qx = X(data.at(i), data.at(i + 1)),
        qy = Y(data.at(i), data.at(i + 1))
      if (!open || !finite(qx, qy)) return null
      edge(px, py, qx, qy)
      px = qx
      py = qy
      i += 2
    } else if (o === 2 || o === 3) {
      // (a cubic's two control points and end, a quadratic's one control point and end; the box of them and its start)
      const n = o === 2 ? 6 : 4
      let bx0 = px,
        by0 = py,
        bx1 = px,
        by1 = py,
        ex = px,
        ey = py
      for (let q = 0; q < n; q += 2) {
        ex = X(data.at(i + q), data.at(i + q + 1))
        ey = Y(data.at(i + q), data.at(i + q + 1))
        if (!finite(ex, ey)) return null
        bx0 = Math.min(bx0, ex)
        by0 = Math.min(by0, ey)
        bx1 = Math.max(bx1, ex)
        by1 = Math.max(by1, ey)
      }
      if (!open) return null
      out.push(1, px, py, ex, ey, bx0, by0, bx1, by1)
      px = ex
      py = ey
      i += n
    } else if (o === 4) {
      close()
      px = sx
      py = sy
    } else return null
  }
  close()
  return out
}
/** a coordinate's cell of the grid (TILE points, TILES across and up; the outermost cells reaching on past it) */
const cellOf = (v: number): number => Math.min(TILES - 1, Math.max(0, Math.floor(v / TILE)))
/** a box of a glyph's text space ([a0, a1] across, [b0, b1] up) on the page under matrix `M`: its four corners' box */
function textBoxOnPage(M: Matrix, a0: number, a1: number, b0: number, b1: number): Box4 {
  let X0 = Infinity,
    Y0 = Infinity,
    X1 = -Infinity,
    Y1 = -Infinity
  for (const [x, y] of [
    [a0, b0],
    [a1, b0],
    [a0, b1],
    [a1, b1],
  ] as const) {
    const X = M[0] * x + M[2] * y + M[4],
      Y = M[1] * x + M[3] * y + M[5]
    if (X < X0) X0 = X
    if (X > X1) X1 = X
    if (Y < Y0) Y0 = Y
    if (Y > Y1) Y1 = Y
  }
  return [X0, Y0, X1, Y1]
}
/** the unit square an image is painted into under its matrix (PDF 8.9.4; PDF.js's paintInlineImageXObject alike), as the path
 *  data PDF.js gives one (moveTo, three lineTos, closePath): an image's region read as a fill's is (fillRegion) */
const UNIT_SQUARE = Float32Array.from([0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 4])
/** PDF.js's kinds of decoded image data (shared/util.js ImageKind): one bit of grey, RGB, RGBA */
const GRAYSCALE_1BPP = 1,
  RGB_24BPP = 2,
  RGBA_32BPP = 3
/**
 * Whether every sample of an image paints at full opacity, from what PDF.js gives of it: the box's lite worker's record of no
 * pixels (compile/pdf-lite.ts: `alpha` false where the image has no /SMask, no /Mask and no alpha in its data, PDFImage's own test
 * of whether its decoded data carries alpha), or its decoded data (an inline image the list carries, a document read with its
 * pixels): of a kind with no alpha channel, or one whose alpha is 255 at every sample. Anything else is not opaque, so that a text
 * under it stays shown: no object yet, a decode that failed (null), a bitmap that gives no samples to read
 */
export function imageOpaque(img: unknown): boolean {
  if (!img || typeof img !== 'object') return false
  const alpha = at(img, 'alpha')
  if (typeof alpha === 'boolean') return !alpha
  const kind = at(img, 'kind')
  if (kind === GRAYSCALE_1BPP || kind === RGB_24BPP) return true
  if (kind !== RGBA_32BPP) return false
  const data = at(img, 'data'),
    n = lengthOf(data)
  if (!(n > 0) || n % 4 !== 0) return false
  for (let i = 3; i < n; i += 4) if (at(data, i) !== 255) return false
  return true
}
/**
 * The figures' reading of what an opaque paint after a glyph covers whole (pageInk's `turned`): a fill, an image. `add`: a glyph
 * painted, level or turned, with its own ink's box on the page, kept by the cell of the grid its box's middle lies in. `cover`: an
 * opaque paint (under matrix `m`, its path's data, its rule, and `fb` its box on the page cut to the clip in force and the groups'
 * bounds, where it shows): each glyph painted before it (the first `before` added, all by default) whose box lies inside `fb` and
 * whose ink its region holds whole (fillRegion) is `unseen`, a turned glyph's box with it (`boxes`, the walk's unseen boxes).
 * `count`: the glyphs added so far, an image's `before` where its cover is read later. A step of the walk's (`step`, which may
 * stop it: `stopped`) each cell it meets, each glyph it tests, each of the path's numbers its region's preparation reads, once
 * a paint, and each piece and cell of the region a glyph's test visits
 */
function coverReading(boxes: Set<number>, step: (k: number) => void, stopped: () => boolean) {
  const glyphs: (Glyph | TurnedGlyph)[] = [],
    inks: Box4[] = []
  let cells: (number[] | undefined)[] | null = null
  return {
    count: (): number => glyphs.length,
    add(x: Glyph | TurnedGlyph, x0: number, y0: number, x1: number, y1: number): void {
      if (!(x1 > x0 && y1 > y0) || !finite(x0, y0, x1, y1)) return
      cells ??= new Array(TILES * TILES)
      const c = cellOf((y0 + y1) / 2) * TILES + cellOf((x0 + x1) / 2)
      let cell = cells[c]
      if (!cell) {
        cell = []
        cells[c] = cell
      }
      cell.push(glyphs.length)
      glyphs.push(x)
      inks.push([x0, y0, x1, y1])
    },
    cover(m: Matrix, path: unknown, evenOdd: boolean, fb: Box4, before = Infinity): void {
      if (!cells) return
      // (the region prepared at the first glyph inside the paint's box, once)
      let region: FillRegion | null = null
      for (let cy = cellOf(fb[1]); cy <= cellOf(fb[3]); cy++)
        for (let cx = cellOf(fb[0]); cx <= cellOf(fb[2]); cx++) {
          step(1)
          if (stopped()) return
          for (const i of cells[cy * TILES + cx] ?? []) {
            if (i >= before) break
            const x = glyphs[i],
              b = inks[i]
            if (!x || !b || x.unseen) continue
            step(1)
            if (stopped()) return
            if (b[0] < fb[0] || b[1] < fb[1] || b[2] > fb[2] || b[3] > fb[3]) continue
            if (!region) {
              region = fillRegion(m, path, evenOdd)
              step(region.read)
              if (stopped()) return
            }
            const held = region.holds(b[0], b[1], b[2], b[3])
            step(region.last)
            if (stopped()) return
            if (!held) continue
            x.unseen = true
            if ('box' in x && x.box >= 0) boxes.add(x.box)
          }
        }
    },
  }
}
/** an alpha constant as an ExtGState gives it, 0 to 1 (a value of no number: 1, PDF's default) */
const alphaOf = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1)
/** a glyph's fill of no colour (a pattern's, PDF.js's transparent) */
export const NO_FILL = -1
/** a fill colour as PDF.js's operator list gives it, every colour space turned to RGB (setFillRGBColor: '#rrggbb'), as
 *  0xRRGGBB; NO_FILL for anything else */
const fillOf = (a: readonly unknown[]): number =>
  typeof a?.[0] === 'string' && /^#[0-9a-f]{6}$/i.test(a[0]) ? Number.parseInt(a[0].slice(1), 16) : NO_FILL

/**
 * A glyph's own ink in em, [x0, y0, x1, y1] from its origin, y up: the extremes of its outline, as PDF.js gives it where
 * it draws glyphs as paths (`<font's loadedName>_path_<fontChar>` in the common objects, a FontPathInfo: in Node, where
 * the font face is disabled by default, or wherever the document is opened with `disableFontFace`; Float32 whatever the runtime
 * where the host made it so, compile/pdf-lite.ts float32Outlines). The outline's points
 * and its curves' control points bound it, and a font's outline has a point at each extreme (TrueType's and CFF's own
 * rule), so the box is its ink. [] for a glyph of no outline (a space drawn); null where no outline is given (a Type 3
 * font, the browser's default): the font's declared ascent and descent then
 */
export function outlineBox(
  commonObjs: InkObjects | null | undefined,
  font: unknown,
  fontChar: unknown,
): Box4 | [] | null {
  if (
    !font ||
    typeof at(font, 'loadedName') !== 'string' ||
    typeof fontChar !== 'string' ||
    typeof commonObjs?.has !== 'function'
  )
    return null
  const id = `${at(font, 'loadedName')}_path_${fontChar}`
  let path: unknown = null
  try {
    if (commonObjs.has(id)) path = at(commonObjs.get(id), 'path')
  } catch {
    return null
  }
  // DrawOPS: moveTo 0 and lineTo 1 a point, curveTo 2 three, quadraticCurveTo 3 two, closePath 4 none
  return pointsBox(path)
}

/** a Type 3 glyph's procedure's steps read at most (type3Box): matplotlib's glyphs are a width and one path, a bitmap font's a
 *  width, a matrix and an image; past it the glyph is read as one of no procedure (its font's ascent and descent) */
const TYPE3_OPS = 512
/** each Type 3 font's glyph boxes by procedure (type3Box), read once a font */
const type3Boxes = new WeakMap<PdfFont, Map<unknown, Box4 | [] | null>>()
/**
 * A Type 3 glyph's own ink in em, [x0, y0, x1, y1] from its origin, y up, as outlineBox gives an outline's (PDF-READER §19.12:
 * its font's ascent and descent would box its glyphs alike, a "." as an "M"): the extent of what its char procedure paints
 * (PDF.js's `charProcOperatorList` for the glyph's `operatorListId`, as the canvas runs it: each painted path's box, a
 * stroke's widened by half its line width, each image's unit square, through the procedure's own transforms), carried
 * through the font's matrix. [] for a procedure that paints nothing (a space); null where it cannot be read whole (no
 * procedure, one past TYPE3_OPS steps, or one holding any operation but a path, an image and those that paint nothing
 * (QUIET_NAMES): text shown, a shading, a form, a group, whose extent is not read here):
 * the font's ascent and descent then. Never the FontBBox, which bounds every glyph of the font. Read once a font
 * and glyph; nothing is rendered
 */
export function type3Box(OPS: Record<string, number>, font: PdfFont | null, id: unknown): Box4 | [] | null {
  if (font?.isType3Font !== true || id === undefined || id === null) return null
  let m = type3Boxes.get(font)
  // biome-ignore lint/suspicious/noAssignInExpressions: the table made where there is none, and kept, in one statement as written
  if (!m) type3Boxes.set(font, (m = new Map<unknown, Box4 | [] | null>()))
  let box = m.get(id)
  if (box === undefined) {
    box = procBox(OPS, font, id)
    m.set(id, box)
  }
  return box
}
function procBox(OPS: Record<string, number>, font: PdfFont, id: unknown): Box4 | [] | null {
  const proc = procOf(font, id)
  const fns = proc?.fnArray,
    args = proc?.argsArray
  if (!fns || typeof fns.length !== 'number' || fns.length > TYPE3_OPS) return null
  const fm = matrixOf(font.fontMatrix)
  if (fm === BROKEN) return null
  const STROKES: ReadonlySet<unknown> = new Set([
    OPS.stroke,
    OPS.closeStroke,
    OPS.fillStroke,
    OPS.eoFillStroke,
    OPS.closeFillStroke,
    OPS.closeEOFillStroke,
  ])
  const PAINTS = new Set([...STROKES, OPS.fill, OPS.eoFill])
  const IMAGES = new Set([
    OPS.paintImageXObject,
    OPS.paintInlineImageXObject,
    OPS.paintImageMaskXObject,
    OPS.paintSolidColorImageMask,
  ])
  const QUIET = quietOps(OPS)
  let ctm = fm,
    lw = 1,
    x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  const stack: [Matrix, number][] = []
  const add = (m: Matrix, a0: number, b0: number, a1: number, b1: number): boolean => {
    for (const [x, y] of [
      [a0, b0],
      [a1, b0],
      [a0, b1],
      [a1, b1],
    ] as const) {
      const X = m[0] * x + m[2] * y + m[4],
        Y = m[1] * x + m[3] * y + m[5]
      if (!finite(X, Y)) return false
      if (X < x0) x0 = X
      if (X > x1) x1 = X
      if (Y < y0) y0 = Y
      if (Y > y1) y1 = Y
    }
    return true
  }
  for (let j = 0; j < fns.length; j++) {
    const fn = fns[j],
      a = argsOf(args?.[j])
    if (QUIET.has(fn)) continue
    if (fn === OPS.save) {
      if (stack.length >= STACK_MAX) return null
      stack.push([ctm, lw])
    } else if (fn === OPS.restore) {
      const t = stack.pop()
      if (t) [ctm, lw] = t
    } else if (fn === OPS.transform) {
      ctm = mul(ctm, matrixOf(a))
      if (ctm.some((v) => !Number.isFinite(v))) return null
    } else if (fn === OPS.setLineWidth) lw = num(a[0])
    else if (fn === OPS.setGState) {
      for (const e of gstateOf(a[0])) if (Array.isArray(e) && e[0] === 'LW') lw = num(e[1])
    } else if (fn === OPS.constructPath) {
      const op = a[0],
        mm = minMaxOf(a[2])
      // (a bitmap glyph's image mask, which PDF.js compiles into a path of its ink's outline in the image's unit square
      // (rawFillPath; its minMax is the bitmap's size in pixels, no box of the path's): the path's own points)
      if (op === OPS.rawFillPath) {
        const b = pointsBox(at(a[1], 0))
        if (!b || (b.length === 4 && !add(ctm, b[0], b[1], b[2], b[3]))) return null
        continue
      }
      if (!PAINTS.has(op)) continue
      if (!(mm && mm[2] >= mm[0] && mm[3] >= mm[1])) return null
      const e = STROKES.has(op) ? lw / 2 : 0
      if (!add(ctm, mm[0] - e, mm[1] - e, mm[2] + e, mm[3] + e)) return null
    } else if (IMAGES.has(fn)) {
      if (!add(ctm, 0, 0, 1, 1)) return null
    }
    // (anything else — text shown, a shading, a form, a group, a repeat, an operation PDF.js may add — is not read here)
    else return null
  }
  return x0 <= x1 ? [x0, y0, x1, y1] : []
}
/** the operations a char procedure may hold that paint nothing and change no extent type3Box reads: the line's style, a
 *  colour, a clip (which only cuts ink), the glyph's width, the text state with nothing shown, a mark; by name, once a table.
 *  Each a name of PDF.js's operator table (pdfjs-dist's OPS, src/shared/util.js), held so by
 *  packages/engine/tests/mirrors.test.ts: a name it lacks would be dropped from the table unseen */
export const QUIET_NAMES = [
  'dependency',
  'setLineCap',
  'setLineJoin',
  'setMiterLimit',
  'setDash',
  'setRenderingIntent',
  'setFlatness',
  'endPath',
  'clip',
  'eoClip',
  'beginText',
  'endText',
  'setCharSpacing',
  'setWordSpacing',
  'setHScale',
  'setLeading',
  'setFont',
  'setTextRenderingMode',
  'setTextRise',
  'moveText',
  'setLeadingMoveText',
  'setTextMatrix',
  'nextLine',
  'setCharWidth',
  'setCharWidthAndBounds',
  'setStrokeColorSpace',
  'setFillColorSpace',
  'setStrokeColor',
  'setStrokeColorN',
  'setFillColor',
  'setFillColorN',
  'setStrokeGray',
  'setFillGray',
  'setStrokeRGBColor',
  'setFillRGBColor',
  'setStrokeCMYKColor',
  'setFillCMYKColor',
  'markPoint',
  'markPointProps',
  'beginMarkedContent',
  'beginMarkedContentProps',
  'endMarkedContent',
  'beginCompat',
  'endCompat',
  'setStrokeTransparent',
  'setFillTransparent',
]
const quietTables = new WeakMap<Record<string, number>, ReadonlySet<unknown>>()
function quietOps(OPS: Record<string, number>): ReadonlySet<unknown> {
  let q = quietTables.get(OPS)
  // biome-ignore lint/suspicious/noAssignInExpressions: the table made where there is none, and kept, in one statement as written
  if (!q) quietTables.set(OPS, (q = new Set(QUIET_NAMES.map((n) => OPS[n]).filter((v) => v !== undefined))))
  return q
}

/** the box of a path's points (PDF.js's DrawOPS, as outlineBox reads them): [x0, y0, x1, y1], [] for none, null where it is no
 *  such path */
function pointsBox(v: unknown): Box4 | [] | null {
  const path = pathOf(v)
  if (!path) return null
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (let i = 0; i < path.length; ) {
    const op = path.at(i++),
      k = op === 0 || op === 1 ? 2 : op === 2 ? 6 : op === 3 ? 4 : op === 4 ? 0 : -1
    if (k < 0 || i + k > path.length) return null
    for (let q = 0; q < k; q += 2) {
      const x = path.at(i + q),
        y = path.at(i + q + 1)
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
    i += k
  }
  return x0 <= x1 ? [x0, y0, x1, y1] : []
}

/** a glyph's key in an outline table: its font's PostScript name, its character as PDF.js maps it and its advance, as
 *  PDF.js gives them alike in Node and in the browser (its Unicode is not: a symbol font's glyph is blank in one and a
 *  private-use character in the other). A name alone is not one font: a long paper embeds one subset several times, each
 *  its own encoding (2307.16209's TeX Gyre Pagella, 546 characters that met another's; by character and advance, 51,
 *  whose boxes the table joins) */
export const outlineKey = (
  font: PdfFont | null,
  fontId: string,
  g: { fontChar?: unknown; unicode?: unknown; width?: unknown },
): string =>
  `${typeof font?.name === 'string' && font.name ? font.name : fontId}|${g.fontChar}|${Math.round(1000 * (Number(g.width) || 0))}`

/**
 * An outline table as the reader is sent it: { [font]: [char, x0, y0, x1, y1, …] } with each box in thousandths of an em
 * (a glyph of no outline, [], as four zeros and a flag: x0 > x1), from pageInk's `collect`; and back (readOutlines) to
 * the Map pageInk's `outlines` takes. Rounded outwards, so that a box never cuts its glyph's ink
 */
export function outlineTable(collected: ReadonlyMap<string, Box4 | []>): Record<string, (string | number)[]> {
  const out: Record<string, (string | number)[]> = {}
  for (const [key, box] of collected) {
    // (a PostScript name holds no '|'; the rest of the key may)
    const at = key.indexOf('|'),
      font = key.slice(0, at),
      ch = key.slice(at + 1)
    // biome-ignore lint/suspicious/noAssignInExpressions: the font's row made where there is none, and read, in one statement as written
    const row = (out[font] ??= [])
    if (box.length === 4)
      row.push(
        ch,
        Math.floor(1000 * box[0]),
        Math.floor(1000 * box[1]),
        Math.ceil(1000 * box[2]),
        Math.ceil(1000 * box[3]),
      )
    else row.push(ch, 1, 0, 0, 0)
  }
  return out
}
export function readOutlines(table: Record<string, (string | number)[]> | null | undefined): Map<string, Box4 | []> {
  const out = new Map<string, Box4 | []>()
  for (const [font, row] of Object.entries(table ?? {})) {
    if (!Array.isArray(row)) continue
    for (let i = 0; i + 4 < row.length; i += 5) {
      const x0 = Number(row[i + 1]) / 1000,
        y0 = Number(row[i + 2]) / 1000,
        x1 = Number(row[i + 3]) / 1000,
        y1 = Number(row[i + 4]) / 1000
      out.set(`${font}|${row[i]}`, x0 > x1 ? [] : [x0, y0, x1, y1])
    }
  }
  return out
}

/** a point of the marked compile (marks/marks.ts LAYOUT_TEX's \\axt@point): a rendering intent, `/axt-<name> ri`,
 *  which PDF.js keeps in the operator list with its name (it drops marked-content points, DP and MP) and which its text
 *  layer passes over. The name: a mark's, or a bracket's (bs, be, fs, fe and a number) */
const POINT = /^axt-([A-Za-z0-9.-]{1,64})$/
/** a paragraph's point (marks.ts POINTS_TEX: `q<n>` at LaTeX's para/begin): kept apart (`paras`), so that no reader of the marks
 *  meets it among their points; the ledger reads it (locate/ledger.ts) */
export const PARA_POINT = /^q\d+$/
/** a paragraph's end (marks.ts POINTS_TEX: `qe<n><code>` at LaTeX's para/end, the code TeX's alignment of the paragraph, c, l, r
 *  or j as readAlign's): kept apart (`paraEnds`, each with `point` and `para`, the counts of the page's points and paragraph
 *  starts before it, its place among them where they stand at one glyph), read by the ink units' alignment alone
 *  (locate/ink-units.ts alignOf) */
export const PARA_END = /^qe\d+[cjlr]$/
/** where TeX begins a front matter environment no author's (marks/marks.ts POINTS_TEX: `fm<n>`, set at the start of the paragraph
 *  that begins it): kept apart (`fronts`), no mark of any unit's, so that no reader of the marks meets it among their points (an
 *  opening alone read to the next point, own/own.ts MR 4); the author block's end (locate/author-block.ts) */
export const FRONT_POINT = /^fm\d+$/
/** where TeX ends a line at a forced break (marks.ts STATEMENTS_TEX's BREAKS_TEX: `kb<n>` after \@gnewline's \unskip): kept
 *  apart (`breaks`), no mark of any unit's, so that no reader of the marks meets it among their points; the line TeX ended at a
 *  break the marking gives no mark (locate/facts-pass.ts) */
export const FORCED_BREAK = /^kb\d+$/

/**
 * A page's ink: { glyphs, boxes, points, boxAt, capped, timedOut, degraded, mergedAt, rotated }. `glyphs`: each glyph
 * shown with a Unicode string, upright and painted (render mode not 3 or 7), as a Glyph, whatever its Unicode: a symbolic font's glyph that PDF.js
 * gives a blank one (txexs's big left parenthesis is its code 32) is ink to erase and to draw; a vertical font's glyphs
 * are passed over, a glyph set rotated or mirrored is a box of its em instead (it has no baseline across the page). A
 * glyph's `top` and `bottom`, and its ink across (`ix0`, `ix1`), are its own outline's (outlineBox) where PDF.js gives it:
 * a font's declared descent is no glyph's (CMSY10 declares 0.96 em, a line and more below its baseline; Pagella's
 * descenders reach past its declared 0.156 em); else its font's declared ascent and descent, and its advance.
 * `boxes`: x0, y0, x1, y1 (stride 4) for each image placed, each path painted (a stroke's widened by half the line
 * width; a clip paints nothing), each shading painted into a clip, and those glyphs; each cut to the clip in force (a
 * form's box, a clipping path), and one wholly outside it left out. Glyphs and boxes in the order the content stream
 * shows them; `points`: each point of the marked compile (POINT), { name, glyph, box }, the glyphs and the boxes shown
 * before it; `boxAt`: for each glyph, the boxes shown before it. On arXiv's PDF the points are nobody's. `capped`: the
 * list held more than OPS_CAP operations, the walk took more than `stepsMax` steps (STEPS_MAX), (`glyphsMax`) the page
 * showed more glyphs than that, ink was to be placed in a state a restore past STACK_MAX could not give back, or it kept
 * more than BOXES_CAP boxes, and reading stopped there, within the operation (a stack deeper than STACK_MAX alone caps
 * nothing: saves left open are read on exactly). `timedOut`: the walk
 * passed `msMax` (a wait the reader asked: none by default), and reading stopped there. A reader gives a page capped or timed out no ink.
 * `rotated`: the page's /Rotate is not 0, and nothing is read (the layer lays over no rotated page).
 * `boxesMax` (BOXES_PAGE where a reader asks; none by default): the boxes past it, of every kind, are not kept one by one
 * but merged by the grid's cells (TILE), after the others and in the cells' order (from `mergedAt`, the first merged box's
 * index; null on a page not degraded), each of kind MERGED in `paths` (no path's index), and the page is `degraded`. The
 * glyphs are read in full whatever the boxes, the boxes before the budget and every path's index stay what they are, and
 * a merged box covers all the ink it stands for: so a degraded page's text is placed and removed as any, and the ink past
 * the budget is kept (never owned, never removed: kept ink where a unit's rectangle meets it) and met where it lies, to a
 * cell. A merged box is no box of any one rule, and its reader must take it as none: so a placeholder whose rule lies past
 * the budget is LOST, a line's rule there is not the line's, a cell's rule there is not among its rules
 * `indices` (the text remover's, remove.ts): each glyph also carries where the content stream shows it: `n`, its
 * text-showing operation's place among the page's own (an annotation's appearance not counted: -1 there), and `k`, its
 * place among that operation's glyphs, `blank: true` where its Unicode is blank, and `form: true` where it is shown inside a
 * form XObject (an included PDF's, the ledger's figures: locate/ledger.ts); and `paths` gives, for each box,
 * its path's place among the page's own painted paths (constructPath), or its kind: -1 a path of an annotation's
 * appearance, -2 a shading, -3 an image, -4 a glyph set rotated or mirrored; and `shows` counts the page's own
 * text-showing operations. Off, the answer holds none of these.
 * `outlines` (the text removal's, the reader's side): the outline boxes of the paper's glyphs by font and character
 * (outlineTable's, made where PDF.js gives the outlines: in Node), for a glyph whose outline this reading has not (the
 * browser draws a font as a font face, and gives no outline): its box is then the server's, exactly. `collect`: a Map
 * this reading's outline boxes are added to, by outlineKey
 * `turned` (the figures' reading, locate/figure-text.ts; the wrap's alone): the glyphs set turned (`turned`), the figures' paths
 * as their lines (`shapes`), the pictures' points, each figure's extent (`figures`), and what the page does not show, which is no
 * ink a figure's label may be crowded by or stand on, nor a label's own: a glyph's `clipped` where it is not wholly inside the
 * clip in force and `unseen` where nothing of it is shown (wholly outside the clip, painted at an alpha of 0, or covered whole by
 * an opaque fill or image painted after it: coverReading, fillRegion, imageCover), and `unseen`, the boxes painted at an alpha of 0 (a fill's, an image's or
 * a shading's by the fill's alpha constant, a stroke's by the stroke's, a glyph's by its rendering mode's, each times the alpha
 * every transparency group open is painted with: PDF 11.6.6), and a turned glyph's box where its glyph is covered so. Every box is
 * kept, at its index, as every other reading has it
 * `glyphsOnly` (a reader's live fills): the glyphs alone, as a whole walk places them (their
 * text, place, size and fill: a fill's reader reads no more), with no box, path, image or outline read: `boxes` empty, a
 * glyph's outline its line's
 * `names`: a Map the reader keeps across its pages, each font's name by its object, read once (PDF.js's FontInfo.name decodes a
 * new string at every read): every glyph of a font holds one string. None given, one a page
 * `shapes` false (with `turned`): no figure path's lines (`shapes` empty), every other reading as it is: a reader that reads none
 * of them (the front half's read of B, which only arXiv's page's figure texts would read)
 */
export function pageInk(
  OPS: Record<string, number>,
  ops: { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> },
  commonObjs: InkObjects,
  options: PageInkOptions,
): PageInk {
  const reader = inkReader(OPS, commonObjs, options)
  reader.read(ops?.fnArray ?? [], ops?.argsArray ?? [])
  return reader.end()
}

/**
 * pageInk's walk as a reader of the list in pieces (`read(fnArray, argsArray)`, each piece after the one before, then `end()`, its
 * answer: pageInk's own), so that no reader holds a page's whole list: PDF.js's worker sends a list in pieces of 1,000 operations
 * (opstream.ts readOps), and a page of paths holds hundreds of thousands of them (2610.40394v1 page 23: 510,506 operations, 93 MiB
 * held as one list). The walk is the same whatever the pieces: its state (the graphics state's stack, the text state, the guards,
 * the steps) runs on from one piece to the next, OPS_CAP counts the operations of every piece read, and the clock (`msMax`) starts
 * as the reader is made. `asks()`, once every piece is read: the image objects `end` will read (pageInk's `images`), each id once,
 * none where no image may cover
 */
export function inkReader(
  OPS: Record<string, number>,
  commonObjs: InkObjects,
  {
    rotate,
    indices = false,
    forms = false,
    outlines: given = null,
    collect = null,
    glyphsMax = Infinity,
    boxesMax = Infinity,
    stepsMax = STEPS_MAX,
    msMax = Infinity,
    glyphsOnly = false,
    turned = false,
    shapesAll = false,
    shapes: withShapes = true,
    names = null,
    images = null,
  }: PageInkOptions,
): InkReader {
  const turn = ((Number(rotate) % 360) + 360) % 360
  if (turn !== 0) {
    const rotated: PageInk = {
      glyphs: [],
      boxes: [],
      points: [],
      boxAt: [],
      regions: [],
      ...(indices ? { paths: [], ...(forms ? { boxForms: [] } : {}), shows: 0 } : {}),
      ...(turned
        ? {
            turned: [],
            offLevel: new Map(),
            shapes: new Map(),
            pictures: [],
            figures: new Map(),
            unseen: new Set(),
            cut: new Map(),
          }
        : {}),
      capped: false,
      timedOut: false,
      degraded: false,
      mergedAt: null,
      rotated: true,
    }
    return { read() {}, end: () => rotated, asks: () => [] }
  }
  // (the operations of the pieces read so far, and those walked: OPS_CAP at most, the page capped past it)
  let listed = 0,
    walked = 0
  const glyphs: Glyph[] = [],
    boxes: number[] = [],
    points: InkPoint[] = [],
    boxAt: number[] = [],
    paths: number[] = [],
    boxForms: number[] = [],
    paras: InkPoint[] = [],
    paraEnds: (InkPoint & { point: number; para: number })[] = [],
    fronts: InkPoint[] = [],
    breaks: InkPoint[] = [],
    turnedOut: TurnedGlyph[] = [],
    offLevel = new Map<number, OffLevel>(),
    pictures: InkPoint[] = [],
    regionPoints: { name: string; glyph: number }[] = []
  // (the guards: reading stops once `stop` is set: `over` past glyphsMax, `deep` ink placed in a state past STACK_MAX not
  // kept, `many` past stepsMax, the three caps; `late` past msMax, a wait a reader asks of its own (a reader's live fills),
  // none by default: no clock decides what the prepare reads. Where one is asked, the clock is read once
  // every CLOCK_EVERY steps)
  let stop = false,
    over = false,
    deep = false,
    many = false,
    late = false,
    steps = 0,
    check = Number.isFinite(msMax) ? CLOCK_EVERY : Infinity
  const t0 = Number.isFinite(msMax) ? clock() : 0
  const step = (k: number): void => {
    steps += k
    if (steps > stepsMax) {
      many = true
      stop = true
      return
    }
    if (steps < check) return
    check = steps + CLOCK_EVERY
    if (clock() - t0 > msMax) {
      late = true
      stop = true
    }
  }
  // (the boxes past `boxesMax`: each cell's union, x0 y0 x1 y1, NaN until a part lands there; made at the first)
  const keep = typeof boxesMax === 'number' && boxesMax >= 0 ? Math.floor(boxesMax) : Infinity
  let tiles: Float64Array | null = null
  /** a box past the budget, its part in each cell it meets merged into that cell's union */
  const merge = (x0: number, y0: number, x1: number, y1: number): void => {
    tiles ??= new Float64Array(4 * TILES * TILES).fill(Number.NaN)
    const cx0 = cellOf(x0),
      cx1 = cellOf(x1),
      cy0 = cellOf(y0),
      cy1 = cellOf(y1)
    for (let cy = cy0; cy <= cy1 && !stop; cy++) {
      // (a part's edge where the box goes on into the next cell; the outermost cells reach on past the grid)
      const py0 = cy === cy0 ? y0 : cy * TILE,
        py1 = cy === cy1 ? y1 : (cy + 1) * TILE
      for (let cx = cx0; cx <= cx1; cx++) {
        const px0 = cx === cx0 ? x0 : cx * TILE,
          px1 = cx === cx1 ? x1 : (cx + 1) * TILE
        const o = 4 * (cy * TILES + cx)
        if (Number.isNaN(tiles[o])) {
          tiles[o] = px0
          tiles[o + 1] = py0
          tiles[o + 2] = px1
          tiles[o + 3] = py1
        } else {
          if (px0 < tiles[o]!) tiles[o] = px0
          if (py0 < tiles[o + 1]!) tiles[o + 1] = py0
          if (px1 > tiles[o + 2]!) tiles[o + 2] = px1
          if (py1 > tiles[o + 3]!) tiles[o + 3] = py1
        }
      }
      step(cx1 - cx0 + 1)
    }
  }
  // (indices: the showing operation's place and the glyph's within it; the painted path's place; inside an annotation, -1)
  // (a soft mask's group, an ExtGState's /SMask PDF.js lists as a group: no content stream the remover walks paints it, so
  // that its shows and paths are counted as an annotation's are not: remove.ts alignOf)
  let showAt = -1,
    pathAt = -1,
    shadingAt = -1,
    inAnnotation = 0,
    curShow = -1,
    glyphAt = -1,
    inMask = 0
  const maskGroups: boolean[] = []
  // (the images painted under a state that covers (opaquePaint), each read at the walk's end once its page's objects are there:
  // its object's id, its matrix, its box on the page as it shows, and the glyphs painted before it (coverReading's count))
  const imageCovers: { id: string; m: Matrix; fb: Box4; before: number }[] = []
  const fonts = new Map<string, PdfFont | null>()
  const fontOf = (id: string): PdfFont | null => {
    let font = fonts.get(id)
    if (font === undefined) {
      let f: unknown = null
      try {
        f = commonObjs.get(id)
      } catch {}
      font = f && typeof f === 'object' ? fontView(f) : null
      fonts.set(id, font)
    }
    return font
  }
  const {
    save: SAVE,
    restore: RESTORE,
    transform: TRANSFORM,
    setLineWidth: LINE_WIDTH,
    setGState: GSTATE,
    beginText: BEGIN_TEXT,
    setFont: FONT,
    setTextMatrix: TEXT_MATRIX,
    moveText: MOVE,
    setLeadingMoveText: LEADING_MOVE,
    setLeading: LEADING,
    nextLine: NEXT_LINE,
    setCharSpacing: CHAR_SPACING,
    setWordSpacing: WORD_SPACING,
    setHScale: HSCALE,
    setTextRise: RISE,
    setTextRenderingMode: RENDER,
    showText: SHOW,
    showSpacedText: SHOW_SPACED,
    nextLineShowText: NEXT_SHOW,
    nextLineSetSpacingShowText: NEXT_SPACING_SHOW,
    paintFormXObjectBegin: FORM,
    paintFormXObjectEnd: FORM_END,
    beginGroup: GROUP,
    endGroup: GROUP_END,
    beginAnnotation: ANNOTATION,
    endAnnotation: ANNOTATION_END,
    constructPath: PATH,
    clip: CLIP,
    eoClip: EO_CLIP,
    shadingFill: SHADING,
    paintImageXObject: IMAGE,
    paintInlineImageXObject: INLINE_IMAGE,
    paintImageMaskXObject: MASK,
    paintSolidColorImageMask: SOLID_MASK,
    paintImageXObjectRepeat: IMAGE_REPEAT,
    paintImageMaskXObjectRepeat: MASK_REPEAT,
    paintImageMaskXObjectGroup: MASK_GROUP,
    paintInlineImageXObjectGroup: INLINE_GROUP,
    setRenderingIntent: INTENT,
    setFillRGBColor: FILL_RGB,
    setFillTransparent: FILL_NONE,
    setFillColorN: FILL_N,
    setStrokeRGBColor: STROKE_RGB,
    setStrokeTransparent: STROKE_NONE,
    setStrokeColorN: STROKE_N,
    setLineCap: LINE_CAP,
    setDash: DASH,
    setCharWidthAndBounds: D1,
    setCharWidth: D0,
  } = OPS
  const STROKES: ReadonlySet<unknown> = new Set([
    OPS.stroke,
    OPS.closeStroke,
    OPS.fillStroke,
    OPS.eoFillStroke,
    OPS.closeFillStroke,
    OPS.closeEOFillStroke,
  ])
  const PAINTS = new Set([...STROKES, OPS.fill, OPS.eoFill])
  const FILLS: ReadonlySet<unknown> = new Set([
    OPS.fill,
    OPS.eoFill,
    OPS.fillStroke,
    OPS.eoFillStroke,
    OPS.closeFillStroke,
    OPS.closeEOFillStroke,
  ])
  let s = fresh()
  const stack: InkState[] = []
  // (past STACK_MAX a level holds no copy, `unsaved` counting them. Its save changes nothing, so the state goes on exact; its
  // restore cannot give back the state of its save, which is then unknown (`lost`, kept in each copy) until a restore
  // reaches a level that holds one, or an annotation sets a state of its own. Ink placed while the state is unknown stops
  // the reading and caps the page (`deep`): a page is read exactly or not at all, never with its ink misplaced)
  let unsaved = 0
  const push = () => {
    if (stack.length >= STACK_MAX) {
      unsaved++
      return
    }
    stack.push({ ...s })
  }
  const pop = () => {
    if (unsaved > 0) {
      unsaved--
      s.lost = true
      return
    }
    const t = stack.pop()
    if (t) s = t
  }
  /** whether ink may be placed now: not while the state is unknown (the page then capped) */
  const known = () => {
    if (s.lost) {
      deep = true
      stop = true
    }
    return !s.lost
  }

  /** a rectangle of space `m` as its box on the page, cut to `clip` (null: wholly outside it) */
  const boxOf = (m: Matrix, x0: number, y0: number, x1: number, y1: number, clip: Box4 | null): Box4 | null => {
    let bx0 = Infinity,
      by0 = Infinity,
      bx1 = -Infinity,
      by1 = -Infinity
    for (const [x, y] of [
      [x0, y0],
      [x1, y0],
      [x0, y1],
      [x1, y1],
    ] as const) {
      const X = m[0] * x + m[2] * y + m[4],
        Y = m[1] * x + m[3] * y + m[5]
      if (X < bx0) bx0 = X
      if (X > bx1) bx1 = X
      if (Y < by0) by0 = Y
      if (Y > by1) by1 = Y
    }
    if (!finite(bx0, by0, bx1, by1)) return null
    if (clip) {
      bx0 = Math.max(bx0, clip[0])
      by0 = Math.max(by0, clip[1])
      bx1 = Math.min(bx1, clip[2])
      by1 = Math.min(by1, clip[3])
    }
    return bx0 <= bx1 && by0 <= by1 ? [bx0, by0, bx1, by1] : null
  }
  /** a box painted, a step: kept one by one within the budget, else merged by cell (whatever its kind); past BOXES_CAP
   *  boxes kept (a reader that asks for no budget), reading stops, the page capped */
  const put = (x0: number, y0: number, x1: number, y1: number, path: number, alpha = 1): void => {
    step(1)
    if (stop || !known()) return
    if (turned && (s.form > 0 || picture > 0) && !inAnnotation && !inMask)
      extend(`${s.formId}:${pictureIds.at(-1) ?? 0}`, x0, y0, x1, y1)
    if (boxes.length >= 4 * keep) {
      merge(x0, y0, x1, y1)
      return
    }
    if (boxes.length >= 4 * BOXES_CAP) {
      over = true
      stop = true
      return
    }
    // (the figures' reading: a box painted at an alpha of 0 shows nothing, `unseen`; it is still of its figure's extent, the area
    // the figure takes, as a plot's background a transparent figure paints at 0 is. A box past the groups' bounds shows nothing
    // either, and one they cut shows as far as they let it, `cut`: every other reader's box stays the clip's)
    if (turned && !(alpha > 0)) unseen.add(boxes.length / 4)
    else if (turned && s.gclip) {
      const g = s.gclip,
        c: Box4 = [Math.max(x0, g[0]), Math.max(y0, g[1]), Math.min(x1, g[2]), Math.min(y1, g[3])]
      if (c[0] > c[2] || c[1] > c[3]) unseen.add(boxes.length / 4)
      else if (c[0] !== x0 || c[1] !== y0 || c[2] !== x1 || c[3] !== y1) cut.set(boxes.length / 4, c)
    }
    boxes.push(x0, y0, x1, y1)
    if (indices) {
      paths.push(path)
      if (forms) boxForms.push(s.topForm)
    }
  }
  const addBox = (m: Matrix, x0: number, y0: number, x1: number, y1: number, path = -1, alpha = 1): void => {
    if (!known()) return
    const b = boxOf(m, x0, y0, x1, y1, s.clip)
    if (b) put(b[0], b[1], b[2], b[3], path, alpha)
    else step(1)
  }
  /** the alpha a fill (or an image, a shading, a group) is painted with now, and a stroke: the alpha constant times the groups' */
  const fillAlpha = () => s.ga * s.ca,
    strokeAlpha = () => s.ga * s.CA
  /** whether what is painted now covers what was painted under it as far as the state says (`opaquePaint`): at an alpha of 1,
   *  under no blend mode but Normal and no soft mask, its groups' alike, and every clip in force a rectangle on the page's axes,
   *  so that `clip`, and the groups' bounds, are where it shows. A fill (`opaqueNow`, a shape's `opaque`) in a colour too, no
   *  pattern nor PDF.js's transparent; an image by its samples (imageCover) */
  const opaquePaint = (): boolean => fillAlpha() >= 1 && !s.bm && !s.sm && !s.gblend && s.rclip
  const opaqueNow = (): boolean => s.fill !== NO_FILL && opaquePaint()
  /** a stroke's own: at its own alpha (`CA`) of 1, the rest as opaquePaint, in a colour */
  const strokeOpaqueNow = (): boolean =>
    s.stroke !== NO_FILL && strokeAlpha() >= 1 && !s.bm && !s.sm && !s.gblend && s.rclip
  /** whether a path painted now by `op` is drawn again as it is in one colour: a fill (a fill and a stroke at once by its fill)
   *  opaque and no pattern's, a stroke alone opaque and Normal; as locate.ts paintsOf reads a shape's `opaque`, `pattern` and
   *  `strokeOpaque` */
  const paintsAsIs = (op: unknown): boolean => (FILLS.has(op) ? opaqueNow() && !s.tile : strokeOpaqueNow())
  /** what a Type 3 glyph's procedure paints, once a font and glyph: `d0` where it begins with d0, and where it paints, by the
   *  alpha the text gives it (`fill`, `stroke`: a fill's paint, or a stroke's, under no alpha of its own) or at an alpha its own
   *  ExtGState set above 0 (`lit`), as PDF.js keeps a procedure's alpha entries; a fill's paint is a path filled, a bitmap's mask
   *  PDF.js compiles into rawFillPath, an image, and any operation that is not one of those that paint nothing (QUIET, the
   *  state's), a stroke's a path stroked */
  const type3Paint = new WeakMap<PdfFont, Map<unknown, Paint>>(),
    QUIET = quietOps(OPS),
    STATE = new Set([SAVE, RESTORE, TRANSFORM, LINE_WIDTH, GSTATE])
  const STROKE_ONLY: ReadonlySet<unknown> = new Set([OPS.stroke, OPS.closeStroke])
  const paintOf = (font: PdfFont, id: unknown): Paint => {
    let m = type3Paint.get(font)
    // biome-ignore lint/suspicious/noAssignInExpressions: the table made where there is none, and kept, in one statement as written
    if (!m) type3Paint.set(font, (m = new Map<unknown, Paint>()))
    let had = m.get(id)
    if (!had) {
      const proc = procOf(font, id)
      const fns = proc?.fnArray ?? [],
        args = proc?.argsArray ?? []
      const out: Paint = { d0: fns[0] === D0, fill: false, stroke: false, lit: false }
      // (a procedure past the bound type3Box reads is not scanned, a step a read operation: taken as painting, never unseen)
      if (fns.length > TYPE3_OPS) {
        out.lit = true
        m.set(id, out)
        return out
      }
      step(fns.length)
      let st: { ca: number | null; CA: number | null } = { ca: null, CA: null }
      const saved: { ca: number | null; CA: number | null }[] = []
      const paint = (fills: boolean, strokes: boolean): void => {
        if (fills) {
          if (st.ca === null) out.fill = true
          else if (st.ca > 0) out.lit = true
        }
        if (strokes) {
          if (st.CA === null) out.stroke = true
          else if (st.CA > 0) out.lit = true
        }
      }
      for (let i = 0; i < fns.length; i++) {
        const fn = fns[i],
          a = argsOf(args[i])
        if (fn === SAVE) {
          if (saved.length >= STACK_MAX) {
            out.lit = true
            break
          }
          saved.push({ ...st })
        } else if (fn === RESTORE) st = saved.pop() ?? st
        else if (fn === GSTATE) {
          for (const e of gstateOf(a[0]))
            if (Array.isArray(e)) {
              if (e[0] === 'ca') st.ca = alphaOf(e[1])
              else if (e[0] === 'CA') st.CA = alphaOf(e[1])
            }
        } else if (QUIET.has(fn) || STATE.has(fn)) continue
        else if (fn === PATH) {
          const op = a[0]
          if (op !== OPS.endPath) paint(!STROKE_ONLY.has(op), STROKES.has(op))
        } else paint(true, false)
      }
      m.set(id, out)
      had = out
    }
    return had
  }
  /** a glyph's: the fill's where its rendering mode fills (0, 2), and where it strokes (1, 2) the stroke's or the fill's, the
   *  larger (PDF strokes text at the stroke's alpha, PDF.js's paintChar at the fill's: unseen only where neither shows it). A Type 3 glyph's as
   *  PDF.js draws it, which runs its procedure whatever the mode: the groups' where its procedure paints at an alpha of its own
   *  above 0, or under the text's above 0 (both 1 for one that begins with d0: showType3Text sets them so), else 0 */
  const textAlpha = (g: PdfGlyph): number => {
    if (s.font?.isType3Font === true && g?.operatorListId !== undefined) {
      const p = paintOf(s.font, g.operatorListId),
        ca = p.d0 ? 1 : s.ca,
        CA = p.d0 ? 1 : s.CA
      return p.lit || (p.fill && ca > 0) || (p.stroke && CA > 0) ? s.ga : 0
    }
    const m = s.tr & 3
    return Math.max(fillAlpha(), m === 1 || m === 2 ? strokeAlpha() : 0)
  }
  /** whether a box on the page shows nothing of itself inside the clip in force (none of it inside, a hair's slack: an edge on
   *  the clip's is inside) */
  const hiddenByClip = (x0: number, y0: number, x1: number, y1: number): boolean => {
    const c = figureClip()
    return (
      !!c &&
      (c[0] > c[2] || c[1] > c[3] || x1 < c[0] - 0.05 || y1 < c[1] - 0.05 || x0 > c[2] + 0.05 || y0 > c[3] + 0.05)
    )
  }
  /** the clip in force cut to a rectangle of space `m`; nothing left of it is a clip of no area */
  const clipTo = (m: Matrix, x0: number, y0: number, x1: number, y1: number): void => {
    const b = boxOf(m, x0, y0, x1, y1, s.clip)
    s.clip = b ?? [0, 0, -1, -1]
  }
  // (a font's name read once: PDF.js's FontInfo.name decodes a new string from the font's buffer at every read, so that each glyph
  // held a string of its own, read three times. One string a font, across the reader's pages where it gives its own table
  // (`names`, read.ts's: one a document); a font of no name its id)
  const fontNames: Map<unknown, string> = names ?? new Map()
  const fontName = (): string => {
    const f = s.font
    let n = fontNames.get(f)
    if (n === undefined) {
      const v = f?.name
      n = typeof v === 'string' ? v : ''
      fontNames.set(f, n)
    }
    return n || s.fontId
  }
  const setFont = (id: string, size: unknown): void => {
    s.font = fontOf(id)
    s.fontId = String(id)
    const v = typeof size === 'number' ? size : Number.NaN
    s.size = v < 0 ? -v : v
    s.dir = v < 0 ? -1 : 1
  }
  const moveText = (tx: unknown, ty: unknown): void => {
    s.lx += num(tx)
    s.ly += num(ty)
    s.x = s.lx
    s.y = s.ly
  }

  /** a glyph shown from text-space x `xa` to `xb` on the current line (the horizontal scale applied), under M = the CTM
   *  × the text matrix; `hs` the horizontal scale with the font's direction */
  const outlines = new Map<string, Box4 | [] | null>()
  /** a glyph's outline box in em (outlineBox), once a font and character; else the given table's */
  const outlineOf = (g: PdfGlyph): Box4 | [] | null | undefined => {
    // (a Type 3 glyph's from its own procedure, which PDF.js gives alike in Node and in the browser, by its procedure: PDF.js
    // maps a Type 3 character to a glyph name, so its fontChar is '' for every glyph, and a "," as wide as a "." is another
    // glyph. Never an outline table's, whose key tells such glyphs not apart)
    const t3 = s.font?.isType3Font === true
    const key = t3 ? `${s.fontId}|t3|${g.operatorListId}` : `${s.fontId}|${g.fontChar}|${g.width}`
    if (!outlines.has(key)) {
      let box = t3 ? type3Box(OPS, s.font, g.operatorListId) : outlineBox(commonObjs, s.font, g.fontChar)
      if (!t3 && box === null && given) box = given.get(outlineKey(s.font, s.fontId, g)) ?? null
      else if (!t3 && box !== null && collect) {
        // (two glyphs of one key, rare: the box of both, which a swap covers either with)
        const k = outlineKey(s.font, s.fontId, g),
          had = collect.get(k)
        collect.set(
          k,
          had && had.length === 4 && box.length === 4
            ? [Math.min(had[0], box[0]), Math.min(had[1], box[1]), Math.max(had[2], box[2]), Math.max(had[3], box[3])]
            : had?.length === 4
              ? had
              : box,
        )
      }
      outlines.set(key, box)
    }
    return outlines.get(key)
  }
  /** whether a Type 3 glyph paints colours of its own: a coloured glyph (d0, not d1) whose procedure sets a fill (PDF 9.6.4: a
   *  d1 glyph is a stencil painted in the current fill, whatever its procedure sets); once a font and glyph */
  const ownColours = new WeakMap<PdfFont, Map<unknown, boolean>>()
  const paintsOwn = (font: PdfFont | null, id: unknown): boolean | undefined => {
    if (font?.isType3Font !== true || id === undefined) return false
    let m = ownColours.get(font)
    // biome-ignore lint/suspicious/noAssignInExpressions: the table made where there is none, and kept, in one statement as written
    if (!m) ownColours.set(font, (m = new Map<unknown, boolean>()))
    if (!m.has(id)) {
      const proc = procOf(font, id)
      const fns = proc?.fnArray ?? []
      m.set(
        id,
        fns.length > 0 && fns[0] !== D1 && [...fns].some((fn) => fn === FILL_RGB || fn === FILL_N || fn === FILL_NONE),
      )
    }
    return m.get(id)
  }
  const emit = (g: PdfGlyph, M: Matrix, hs: number, xa: number, xb: number, ascent: number, descent: number): void => {
    const u = g.unicode
    if (typeof u !== 'string' || !known()) return
    const ty = s.y + s.rise,
      size = s.size
    // (a glyph shown in a clipping mode is a piece of the clip what follows is painted through, whether it is painted itself or
    // not; a Type 3 glyph is none, PDF 9.3.6)
    if (s.tr & 4 && !glyphsOnly && !s.font?.isType3Font && /\S/.test(u)) {
      // (its ink as a level glyph's is read: its outline up and down, else its font's band; its advance and its outline across.
      // Not collected: a clip is no glyph shown)
      const o = outlineBox(commonObjs, s.font, g.fontChar),
        [ia, ib] = o?.length === 4 ? [xa + o[0] * size * hs, xa + o[2] * size * hs] : [xa, xb],
        [down, up] = o?.length === 4 ? [o[1], o[3]] : [descent, ascent]
      const b = boxOf(M, Math.min(xa, xb, ia, ib), ty + down * size, Math.max(xa, xb, ia, ib), ty + up * size, s.clip),
        c = s.glyphClip
      if (b && o?.length !== 0)
        s.glyphClip = {
          box: c
            ? [Math.min(c.box[0], b[0]), Math.min(c.box[1], b[1]), Math.max(c.box[2], b[2]), Math.max(c.box[3], b[3])]
            : b,
          points: c ? c.points : points.length,
        }
    }
    if ((s.tr & 3) === 3) return
    const level = M[0] * hs > 0 && M[3] > 0 && Math.abs(M[1]) <= LEVEL * Math.abs(M[0])
    if (!level) {
      const had = boxes.length
      if (!glyphsOnly)
        addBox(
          M,
          Math.min(xa, xb),
          ty + descent * size,
          Math.max(xa, xb),
          ty + ascent * size,
          -4,
          turned ? textAlpha(g) : 1,
        )
      if (turned) turnedGlyph(g, M, hs, xa, xb, ty, ascent, descent, boxes.length > had ? had / 4 : -1)
      return
    }
    const ox = M[0] * xa + M[2] * ty + M[4],
      oy = M[1] * xa + M[3] * ty + M[5],
      ex = M[0] * xb + M[2] * ty + M[4]
    const sz = size * M[3]
    const name = fontName()
    // (its fill where its rendering mode paints one: 0, 2, 4 and 6 fill; 1 and 5 stroke alone; 3 and 7 paint nothing, above)
    const glyph: Glyph = {
      u,
      x0: Math.min(ox, ex),
      x1: Math.max(ox, ex),
      y: oy,
      top: oy + ascent * sz,
      bottom: oy + descent * sz,
      size: sz,
      font: name,
      ix0: Math.min(ox, ex),
      ix1: Math.max(ox, ex),
      fill: s.tr & 1 ? NO_FILL : s.fill,
    }
    // (its size along the line, as PDF.js's text content gives an item's (its transform's first column: the font size × the
    // horizontal scale × the matrix's x scale), where it differs from the size up the line: an expanded font's, pdfTeX's
    // font expansion setting a line's text matrix wider; the reader's text layer reads it)
    const along = size * Math.abs(hs) * Math.hypot(M[0], M[1])
    if (Math.abs(along - sz) > 1e-3) glyph.along = along
    // (a Type 3 glyph whose procedure paints its own colours: `fill` is only the fill it was shown in, no reading of its ink)
    if (paintsOwn(s.font, g.operatorListId)) glyph.ownColour = true
    const box = glyphsOnly ? null : outlineOf(g)
    if (box?.length === 4) {
      // the outline across from the origin (its x in em × size, the horizontal scale and the direction), and up
      const a = M[0] * (xa + box[0] * size * hs) + M[2] * ty + M[4],
        b = M[0] * (xa + box[2] * size * hs) + M[2] * ty + M[4]
      glyph.ix0 = Math.min(a, b)
      glyph.ix1 = Math.max(a, b)
      glyph.top = oy + box[3] * sz
      glyph.bottom = oy + box[1] * sz
    } else if (box) {
      glyph.top = glyph.bottom = oy
      glyph.ix0 = glyph.ix1 = ox
    }
    if (indices) {
      glyph.n = curShow
      glyph.k = glyphAt
      if (!/\S/.test(u)) glyph.blank = true
      if (s.form > 0) glyph.form = true
    }
    // (`turned`, the figures' reading: a glyph whose own ink (its outline, else its advance and its font's band) is not wholly
    // inside the clip in force is not shown whole, an included figure's text its viewport cuts off. Its own ink alone, never its
    // advance: a plotting program bounds its figure's box by the ink, so that the side bearing of a label at its edge stands past
    // it, and the label is shown whole (2610.19274v1 p9 "frames" and p56's title, read as cut by their advances, would be no
    // unit: PDF-READER §19.12))
    if (turned && outsideClip(glyph.ix0, glyph.bottom, glyph.ix1, glyph.top)) glyph.clipped = true
    // (and one nothing of which is shown, `unseen`: its own ink (its outline, else its advance and its font's band) wholly outside
    // the clip, a cropped plot's title its form's box hides, or painted at an alpha of 0: no ink a figure's label may be crowded
    // by, nor a label's own. An opaque fill or image painted after it may yet cover it whole: coverReading)
    if (
      turned &&
      (!(textAlpha(g) > 0) || (glyph.clipped && hiddenByClip(glyph.ix0, glyph.bottom, glyph.ix1, glyph.top)))
    )
      glyph.unseen = true
    if (turned) {
      if (s.formId) glyph.fid = s.formId
      if (pictureIds.length) glyph.pid = pictureIds.at(-1)
    }
    if (finite(glyph.x0, glyph.x1, glyph.y, glyph.top, glyph.bottom, glyph.size, glyph.ix0, glyph.ix1)) {
      if (glyphs.length >= glyphsMax) {
        over = true
        stop = true
        return
      }
      glyphs.push(glyph)
      boxAt.push(boxes.length / 4)
      if (turned && !glyph.unseen) covers.add(glyph, glyph.ix0, glyph.bottom, glyph.ix1, glyph.top)
    }
  }

  /** the clip the figures' reading tests a glyph against: the clip in force cut to the bounds of the groups open (PDF.js's) */
  const figureClip = (): Box4 | null => {
    const c = s.clip,
      g = s.gclip
    if (!g) return c
    return c ? [Math.max(c[0], g[0]), Math.max(c[1], g[1]), Math.min(c[2], g[2]), Math.min(c[3], g[3])] : g
  }
  /** whether a box on the page is not wholly inside the clip in force (a hair's slack: an edge on the clip's) */
  const outsideClip = (x0: number, y0: number, x1: number, y1: number): boolean => {
    const c = figureClip()
    return !!c && (x0 < c[0] - 0.05 || y0 < c[1] - 0.05 || x1 > c[2] + 0.05 || y1 > c[3] + 0.05)
  }
  /** a glyph set turned (`turned`, locate/figure-text.ts: a figure's y-axis title), as a TurnedGlyph: its baseline from its
   *  origin (ox, oy) to its advance's end (ex, ey), its direction (ux, uy), its size and its font's ascent and descent in em, a
   *  rotation of the page's axes alone (no mirror, no shear past TURN_SKEW); its own ink up and down from its baseline in em
   *  (`up`, `down`: its outline's top and bottom, none for an outline of nothing drawn, else its font's ascent and descent, as a
   *  level glyph's `top` and `bottom` are); its box's index among the page's boxes (-1 where its clip left none), the level glyphs
   *  and the points before it in the stream (`at`, `pt`); `clipped` where its own ink is not wholly inside the clip in force. A
   *  glyph mirrored or sheared is a box alone, its show and its ink by its box (`offLevel`) as a turned one's */
  const turnedGlyph = (
    g: PdfGlyph,
    M: Matrix,
    hs: number,
    xa: number,
    xb: number,
    ty: number,
    ascent: number,
    descent: number,
    box: number,
  ): void => {
    const o = outlineOf(g),
      has = o?.length === 4,
      none = Array.isArray(o) && o.length === 0
    const up = has ? o[3] : none ? 0 : ascent,
      down = has ? o[1] : none ? 0 : descent
    const ia = has ? xa + o[0] * s.size * hs : xa,
      ib = has ? xa + o[2] * s.size * hs : xb
    const b0 = ty + down * s.size,
      b1 = ty + up * s.size
    if (box >= 0) {
      const ink = none ? null : boxOf(M, Math.min(xa, xb, ia, ib), b0, Math.max(xa, xb, ia, ib), b1, s.clip)
      offLevel.set(box, { n: curShow, k: glyphAt, ink: ink ?? (boxes.slice(4 * box, 4 * box + 4) as Box4) })
    }
    const ax = M[0] * hs,
      ay = M[1] * hs,
      upx = M[2],
      upy = M[3]
    const la = Math.hypot(ax, ay),
      lu = Math.hypot(upx, upy)
    if (!(la > 0 && lu > 0) || ax * upy - ay * upx <= 0 || Math.abs(ax * upx + ay * upy) > TURN_SKEW * la * lu) return
    const ox = M[0] * xa + M[2] * ty + M[4],
      oy = M[1] * xa + M[3] * ty + M[5],
      ex = M[0] * xb + M[2] * ty + M[4],
      ey = M[1] * xb + M[3] * ty + M[5]
    const sz = s.size * lu
    const name = fontName()
    const t: TurnedGlyph = {
      u: g.unicode,
      n: curShow,
      k: glyphAt,
      ox,
      oy,
      ex,
      ey,
      ux: ax / la,
      uy: ay / la,
      size: sz,
      ascent,
      descent,
      up,
      down,
      font: name,
      fill: s.tr & 1 ? NO_FILL : s.fill,
      box,
      at: glyphs.length,
      pt: pictures.length,
    }
    if (!/\S/.test(t.u)) t.blank = true
    if (s.form > 0) t.form = true
    if (s.formId) t.fid = s.formId
    if (pictureIds.length) t.pid = pictureIds.at(-1)
    // (not shown whole where its own ink is not wholly inside the clip in force, as a level glyph (emit): its outline across it,
    // else its advance, its outline's bottom to its top, else its font's descent to its ascent (an outline of nothing drawn:
    // its baseline alone); the four corners of that box turned with it. Never a box of its whole size on both sides of its
    // baseline: a y-axis title or a colour bar's title set at its figure's edge, inside the form's box, would read as cut, no
    // unit (2610.35877v1 p8, 2610.22065v1 p3, PDF-READER §19.12: the final pass draws its figures with no group, whose
    // box PDF.js gives no form))
    // (its own ink, its outline across (else its advance), the four corners of that box turned with it: not shown whole where it
    // is not wholly inside the clip, as a level glyph's; nothing of it shown where it is wholly outside, or where an opaque fill
    // or image painted after it covers it whole: coverReading)
    const own = textBoxOnPage(M, Math.min(ia, ib), Math.max(ia, ib), b0, b1)
    if (figureClip()) {
      if (outsideClip(...own)) t.clipped = true
      if (t.clipped && hiddenByClip(...own)) t.unseen = true
    }
    if (!(textAlpha(g) > 0)) t.unseen = true
    if (finite(ox, oy, ex, ey, sz) && turnedOut.length < glyphsMax) {
      turnedOut.push(t)
      if (!t.unseen) covers.add(t, ...own)
    }
  }
  /** a figure's painted path as its lines (`turned`): inside a form or a TikZ picture (between the points `zs` and `ze`), its
   *  segments on the page (a curve's CURVE_STEPS chords, a fill's subpaths closed), whether it strokes and fills, whether its fill
   *  covers what was painted under it (`opaque`: a colour, no pattern nor PDF.js's transparent, at an alpha of 1 under no blend
   *  mode but Normal and no soft mask, its groups' alike, and every clip in force a rectangle on the page's axes, so that its box
   *  is where it shows), and its half line width on the page, by its box's index; at most
   *  SHAPE_NUMBERS_PAGE numbers a page, the paths past them their boxes alone */
  const shapes = new Map<number, Shape>()
  /** the boxes painted at an alpha of 0 or past the bounds of their groups (`turned`), and a turned glyph's whose glyph an opaque
   *  fill painted after it covers whole (coverReading), by index: nothing of them shows; and the boxes those bounds cut, by index, as far
   *  as they show */
  const unseen = new Set<number>(),
    cut = new Map<number, Box4>()
  /** PageInk.unrepaintable */
  const unrepaintable = new Set<number>()
  const covers = coverReading(unseen, step, () => stop)
  let picture = 0,
    shapeNumbers = 0
  /** each form painted and each TikZ picture its own number (`turned`: a figure's glyphs are of one figure, `fid` and `pid`, so
   *  that two figures side by side never make one label); the pictures open now */
  let formSeq = 0,
    pictureSeq = 0
  const pictureIds: number[] = []
  /** each figure's extent on the page (`turned`): the box of every box painted inside it, by `<fid>:<pid>` (its form's number and
   *  its innermost picture's, 0 for none), before any budget merges it, cut to the clip in force as every box is; a figure's
   *  glyphs carry the same numbers, so that its reader adds their boxes (locate/figure-text.ts: a label's room never leaves its
   *  figure) */
  const figureBoxes = new Map<string, Box4>()
  const extend = (key: string, x0: number, y0: number, x1: number, y1: number): void => {
    const b = figureBoxes.get(key)
    if (!b) {
      figureBoxes.set(key, [x0, y0, x1, y1])
      return
    }
    if (x0 < b[0]) b[0] = x0
    if (y0 < b[1]) b[1] = y0
    if (x1 > b[2]) b[2] = x1
    if (y1 > b[3]) b[3] = y1
  }
  const shapeOf = (box: number, op: unknown, path: unknown): void => {
    const data = pathOf(path)
    if (!data || shapeNumbers + data.length * 2 > SHAPE_NUMBERS_PAGE) return
    // (a fill and a stroke each as far as it shows: one painted at an alpha of 0 none of the shape's, `fillStroke` under ca 0 a
    // stroke alone)
    const m = s.ctm,
      fill = FILLS.has(op) && fillAlpha() > 0,
      stroke = STROKES.has(op) && strokeAlpha() > 0,
      segs: number[] = []
    let x = 0,
      y = 0,
      sx = 0,
      sy = 0,
      open = false
    const X = (px: number, py: number): number => m[0] * px + m[2] * py + m[4],
      Y = (px: number, py: number): number => m[1] * px + m[3] * py + m[5]
    const close = () => {
      if (fill && open && (x !== sx || y !== sy)) segs.push(x, y, sx, sy)
    }
    for (let i = 0; i < data.length; ) {
      const o = data.at(i++)
      if (o === 0) {
        close()
        x = sx = X(data.at(i), data.at(i + 1))
        y = sy = Y(data.at(i), data.at(i + 1))
        open = true
        i += 2
      } else if (o === 1) {
        const nx = X(data.at(i), data.at(i + 1)),
          ny = Y(data.at(i), data.at(i + 1))
        segs.push(x, y, nx, ny)
        x = nx
        y = ny
        i += 2
      } else if (o === 2 || o === 3) {
        // (a cubic's control points and end, a quadratic's one control point and end)
        const n = o === 2 ? 6 : 4,
          c: number[] = []
        for (let q = 0; q < n; q += 2)
          c.push(X(data.at(i + q), data.at(i + q + 1)), Y(data.at(i + q), data.at(i + q + 1)))
        i += n
        let px = x,
          py = y
        for (let k = 1; k <= CURVE_STEPS; k++) {
          const t = k / CURVE_STEPS,
            u = 1 - t
          const qx =
            o === 2
              ? u * u * u * x + 3 * u * u * t * c[0]! + 3 * u * t * t * c[2]! + t * t * t * c[4]!
              : u * u * x + 2 * u * t * c[0]! + t * t * c[2]!
          const qy =
            o === 2
              ? u * u * u * y + 3 * u * u * t * c[1]! + 3 * u * t * t * c[3]! + t * t * t * c[5]!
              : u * u * y + 2 * u * t * c[1]! + t * t * c[3]!
          segs.push(px, py, qx, qy)
          px = qx
          py = qy
        }
        x = px
        y = py
      } else if (o === 4) {
        if (x !== sx || y !== sy) segs.push(x, y, sx, sy)
        x = sx
        y = sy
      } else return
    }
    close()
    if (!segs.every(Number.isFinite)) return
    shapeNumbers += segs.length
    // (`pattern`: a fill of a tiling pattern, whose cells (a hatching) paint what is not read)
    const opaque = fill && opaqueNow()
    shapes.set(box, {
      segs: Float32Array.from(segs),
      stroke,
      fill,
      ...(fill && s.tile ? { pattern: true } : {}),
      ...(opaque ? { opaque: true } : {}),
      ...(fill && s.fill !== NO_FILL ? { colour: s.fill } : {}),
      hw: Math.max(0.25, (s.lw / 2) * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))),
      ...(stroke
        ? {
            ...(s.stroke !== NO_FILL ? { strokeColour: s.stroke } : {}),
            ...(strokeOpaqueNow() ? { strokeOpaque: true as const } : {}),
            // (one width only under a transform that scales across and along alike, turned or mirrored or not: a level and an
            // upright line of one stroke are of two widths under any other, which one number does not state)
            ...(similar(m) ? { width: s.lw * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) } : {}),
            ...(s.cap !== 0 ? { cap: s.cap } : {}),
            ...(s.dashed ? { dashed: true as const } : {}),
          }
        : {}),
    })
  }
  /** showText as the canvas runs it (showText, showType3Text): each glyph's origin, its advance, the line moved on */
  const show = (arr: unknown): void => {
    if (indices) {
      if (!inAnnotation && !inMask) showAt++
      curShow = inAnnotation || inMask ? -1 : showAt
      glyphAt = -1
    }
    // (text shown in a clipping mode (4 to 7) is added to the clip, its glyphs' shapes: no clip of known rectangles then)
    if (s.tr & 4) s.rclip = false
    // (in a state not known, its font, size and mode are not either: nothing shown is placed, and the page is capped)
    if (!known()) return
    const f = s.font,
      shown = shownOf(arr)
    if (!f || !shown) return
    const size = s.size,
      hs = s.hs * s.dir,
      vertical = !!f.vertical
    const own = matrixOf(f.fontMatrix),
      fm = own === BROKEN ? FONT_MATRIX : own
    const M = mul(s.ctm, s.tm)
    if (f.isType3Font) {
      // the canvas neither paints nor advances a Type 3 font's invisible text or one of size 0
      if (s.tr === 3 || size === 0) return
      for (const g of shown) {
        step(1)
        if (stop) return
        if (typeof g === 'number') {
          s.x += (((vertical ? 1 : -1) * g * size) / 1000) * hs
          continue
        }
        if (!g || typeof g !== 'object') continue
        glyphAt++
        // its advance through its own font matrix (x and translation), spacing after it unscaled by direction
        const w = (num(g.width) * fm[0] + fm[4]) * size,
          spacing = (g.isSpace ? s.ws : 0) + s.cs
        if (!vertical) emit(g, M, hs, s.x, s.x + w * hs, ASCENT, DESCENT)
        s.x += (w + spacing) * hs
      }
      return
    }
    if (!(size > 0)) return
    const adv = size * fm[0]
    const ascent = f.ascent > 0 ? f.ascent : ASCENT,
      descent = f.descent < 0 ? f.descent : DESCENT
    if (f.isInvalidPDFjsFont) {
      // drawn as one string from the line's place: each glyph by the widths before it, no spacing (as the canvas)
      let w = 0
      for (const g of shown) {
        step(1)
        if (stop) return
        if (!g || typeof g !== 'object') continue
        glyphAt++
        const gw = num(g.width) * adv
        if (!vertical) emit(g, M, hs, s.x + w * hs, s.x + (w + gw) * hs, ascent, descent)
        w += gw
      }
      s.x += w * hs
      return
    }
    let x = 0
    for (const g of shown) {
      step(1)
      if (stop) return
      if (typeof g === 'number') {
        x += ((vertical ? 1 : -1) * g * size) / 1000
        continue
      }
      if (!g || typeof g !== 'object') continue
      glyphAt++
      const spacing = (g.isSpace ? s.ws : 0) + s.cs
      if (vertical) {
        const vm = g.vmetric || f.defaultVMetrics
        x += (vm ? -num(at(vm, 0)) : num(g.width)) * adv - spacing * s.dir
        continue
      }
      // the glyph's own advance; the spacing after it moves the next one
      const w = num(g.width) * adv
      emit(g, M, hs, s.x + x * hs, s.x + (x + w) * hs, ascent, descent)
      x += w + spacing * s.dir
    }
    if (vertical) s.y -= x
    else s.x += x * hs
  }

  /** what an image painted now covers (the figures' reading of a page given its objects, `images`: the page a reader is shown),
   *  as an opaque fill does: where the state covers (opaquePaint) and every sample paints (imageOpaque), the glyphs painted
   *  before it whose ink its unit square holds whole, inside the clip in force and the groups' bounds. An image's object
   *  (paintImageXObject's id, which PDF.js's worker resolves after the operator) is read at the walk's end; an inline image's
   *  data, which the list carries, now; a stencil of one sample that paints (paintSolidColorImageMask) fills its square in the
   *  fill's colour, so now as a fill (opaqueNow). Any other stencil (paintImageMaskXObject) covers nothing: where it paints is
   *  its samples', which no box of the walk's reads, and a text under it stays shown; nor does a repeat or a group of images,
   *  which a list getOperatorList answers never holds (BOXES_CAP). A reading given no objects (B's) reads no image as covering */
  const imageCover = (fn: unknown, a: readonly unknown[]): void => {
    if (!turned || !images || glyphsOnly || inAnnotation || inMask || !known() || !opaquePaint()) return
    const fb = boxOf(s.ctm, 0, 0, 1, 1, figureClip())
    if (!fb) return
    if (fn === SOLID_MASK) {
      if (opaqueNow()) covers.cover(s.ctm, UNIT_SQUARE, false, fb)
    } else if (fn === INLINE_IMAGE) {
      if (imageOpaque(a[0])) covers.cover(s.ctm, UNIT_SQUARE, false, fb)
    } else if (fn === IMAGE && typeof a[0] === 'string')
      imageCovers.push({ id: a[0], m: [...s.ctm] as Matrix, fb, before: covers.count() })
  }

  /** the next piece of the list, walked on from the state the pieces before it left */
  function read(fnArray: ArrayLike<number>, argsArray: ArrayLike<unknown>): void {
    listed += fnArray.length
    for (let j = 0; j < fnArray.length && walked < OPS_CAP && !stop; j++, walked++) {
      step(1)
      const fn = fnArray[j],
        a = argsOf(argsArray[j])
      switch (fn) {
        case SAVE:
          push()
          break
        case RESTORE:
          pop()
          break
        case TRANSFORM:
          s.ctm = mul(s.ctm, matrixOf(a))
          break
        case LINE_WIDTH:
          s.lw = num(a[0])
          break
        // (the fill colour, every space PDF.js turns to RGB; a pattern's or a transparent one none)
        case FILL_RGB:
          s.fill = fillOf(a)
          s.tile = false
          break
        // (`tile`: a tiling pattern's fill, PDF.js's ["TilingPattern", …], whose cells paint what is not read; a shading's is smooth)
        case FILL_NONE:
        case FILL_N:
          s.fill = NO_FILL
          s.tile = fn === FILL_N && a?.[0] === 'TilingPattern'
          break
        // (the stroke's colour, read as the fill's; its cap and its dash, which tell a rule's true edge (locate/group-boxes.ts))
        case STROKE_RGB:
          s.stroke = fillOf(a)
          break
        case STROKE_NONE:
        case STROKE_N:
          s.stroke = NO_FILL
          break
        case LINE_CAP:
          s.cap = num(a[0])
          break
        case DASH:
          s.dashed = Array.isArray(a[0]) && a[0].some((v) => num(v) > 0)
          break
        case GSTATE:
          for (const e of gstateOf(a[0])) {
            step(1)
            if (stop) break
            if (!Array.isArray(e)) continue
            if (e[0] === 'LW') s.lw = num(e[1])
            else if (e[0] === 'LC') s.cap = num(e[1])
            else if (e[0] === 'D')
              s.dashed = Array.isArray(e[1]) && Array.isArray(e[1][0]) && e[1][0].some((v: unknown) => num(v) > 0)
            else if (e[0] === 'Font') {
              const font = listOf(e[1])
              if (font) setFont(fontIdOf(font[0]), font[1])
            } else if (e[0] === 'ca') s.ca = alphaOf(e[1])
            else if (e[0] === 'CA') s.CA = alphaOf(e[1])
            // (PDF.js gives a blend mode as the canvas's operation, Normal and Compatible 'source-over', and a soft mask as whether one
            // is set)
            else if (e[0] === 'BM') s.bm = e[1] !== 'source-over'
            else if (e[0] === 'SMask') s.sm = !!e[1]
          }
          break
        case BEGIN_TEXT:
          s.tm = IDENTITY
          s.x = s.y = s.lx = s.ly = 0
          break
        case FONT:
          setFont(fontIdOf(a[0]), a[1])
          break
        case TEXT_MATRIX:
          s.tm = matrixOf(a[0] && typeof a[0] === 'object' ? a[0] : a)
          s.x = s.y = s.lx = s.ly = 0
          break
        case MOVE:
          moveText(a[0], a[1])
          break
        case LEADING_MOVE:
          s.leading = num(a[1])
          moveText(a[0], a[1])
          break
        case LEADING:
          s.leading = -num(a[0])
          break
        case NEXT_LINE:
          moveText(0, s.leading)
          break
        case CHAR_SPACING:
          s.cs = num(a[0])
          break
        case WORD_SPACING:
          s.ws = num(a[0])
          break
        case HSCALE:
          s.hs = num(a[0]) / 100
          break
        case RISE:
          s.rise = num(a[0])
          break
        case RENDER:
          s.tr = num(a[0])
          break
        case SHOW:
        case SHOW_SPACED:
          show(a[0])
          break
        // the evaluator gives these as nextLine, spacing and showText; read as the PDF operators, should a list hold them
        case NEXT_SHOW:
          moveText(0, s.leading)
          show(a[0])
          break
        case NEXT_SPACING_SHOW:
          s.ws = num(a[0])
          s.cs = num(a[1])
          moveText(0, s.leading)
          show(a[2])
          break
        case FORM: {
          push()
          s.form++
          s.formId = ++formSeq
          if (s.form === 1) s.topForm = s.formId
          if (a[0]) s.ctm = mul(s.ctm, matrixOf(a[0]))
          const bb = fourOf(a[1])
          if (bb) {
            clipTo(s.ctm, num(bb[0]), num(bb[1]), num(bb[2]), num(bb[3]))
            if (!squareOf(s.ctm)) s.rclip = false
          }
          break
        }
        case FORM_END:
          pop()
          break
        // (a transparency group is painted with the alpha constant in force, and its content begins at alpha 1: PDF 11.6.6)
        case GROUP: {
          const m = !!at(a[0], 'smask')
          maskGroups.push(m)
          if (m) inMask++
          push()
          s.ga *= s.ca
          s.ca = s.CA = 1
          // (its blend mode and soft mask are the group's as a whole, its content's own Normal and none at its start, as its alpha)
          s.gblend = s.gblend || s.bm || s.sm
          s.bm = s.sm = false
          // (the figures' reading: what the group paints is bounded by its box, its matrix applied, as PDF.js's beginGroup bounds it)
          const bb = fourOf(at(a[0], 'bbox'))
          if (turned && bb) {
            const gm = at(a[0], 'matrix') ? mul(s.ctm, matrixOf(at(a[0], 'matrix'))) : s.ctm
            const b = boxOf(gm, num(bb[0]), num(bb[1]), num(bb[2]), num(bb[3]), s.gclip) ?? [0, 0, -1, -1]
            s.gclip = b
            if (!squareOf(gm)) s.rclip = false
          }
          break
        }
        case GROUP_END:
          if (maskGroups.pop()) inMask--
          pop()
          break
        case ANNOTATION: {
          // [id, rect, transform, matrix, …]: an annotation's appearance in its own space, clipped to its rectangle
          inAnnotation++
          push()
          const rect = fourOf(a[1])
          s = fresh()
          if (rect) clipTo(IDENTITY, num(rect[0]), num(rect[1]), num(rect[2]), num(rect[3]))
          s.ctm = mul(matrixOf(a[2]), matrixOf(a[3]))
          break
        }
        case ANNOTATION_END:
          inAnnotation = Math.max(0, inAnnotation - 1)
          pop()
          break
        case CLIP:
        case EO_CLIP:
          s.pendingClip = true
          break
        // (glyphsOnly: the glyphs and the state they are placed by alone; paths, shadings and images place no glyph)
        case PATH: {
          if (glyphsOnly) {
            s.pendingClip = false
            break
          }
          const op = a[0],
            mm = minMaxOf(a[2])
          if (!inAnnotation && !inMask) pathAt++
          const ok = mm && mm[2] >= mm[0] && mm[3] >= mm[1]
          if (ok && PAINTS.has(op)) {
            const e = STROKES.has(op) ? s.lw / 2 : 0
            const had = boxes.length
            addBox(
              s.ctm,
              mm[0] - e,
              mm[1] - e,
              mm[2] + e,
              mm[3] + e,
              inAnnotation || inMask ? -1 : pathAt,
              turned ? Math.max(FILLS.has(op) ? fillAlpha() : 0, STROKES.has(op) ? strokeAlpha() : 0) : 1,
            )
            // (a path its paint does not let be drawn again as it is: PageInk.unrepaintable)
            if (indices && boxes.length > had && !inAnnotation && !inMask && !paintsAsIs(op)) unrepaintable.add(had / 4)
            // (a figure's path, its segments kept: whether it crosses a figure's label is its lines', not its box's)
            // (`shapesAll`: every path's, where the page's figures are not told by its own forms and pictures: arXiv's page, whose
            // pictures' points are B's and whose included figures its producer may have flattened)
            if (
              turned &&
              withShapes &&
              boxes.length > had &&
              (shapesAll || s.form > 0 || picture > 0) &&
              !inAnnotation &&
              !inMask
            )
              shapeOf(had / 4, op, at(a[1], 0))
            // (what an opaque fill covers whole of the glyphs painted before it is not shown: an annotation's appearance, which a
            // viewer draws or not by its flags, and a soft mask's content, which paints no colour, cover nothing)
            const fb =
              turned && FILLS.has(op) && !inAnnotation && !inMask && known() && opaqueNow()
                ? boxOf(s.ctm, ...mm, figureClip())
                : null
            if (fb)
              covers.cover(
                s.ctm,
                at(a[1], 0),
                op === OPS.eoFill || op === OPS.eoFillStroke || op === OPS.closeEOFillStroke,
                fb,
              )
          }
          // a clip takes effect after the path is painted (the canvas's pendingClip)
          if (s.pendingClip) {
            if (ok) clipTo(s.ctm, mm[0], mm[1], mm[2], mm[3])
            else s.clip = [0, 0, -1, -1]
            // (the clip is kept as its box: a triangle's, a circle's or a turned rectangle's box is more than it shows)
            if (ok && !rectPathOf(s.ctm, at(a[1], 0))) s.rclip = false
            s.pendingClip = false
          }
          break
        }
        case SHADING:
          if (glyphsOnly) break
          if (!inAnnotation && !inMask) shadingAt++
          // painted into the shapes of glyphs, those glyphs' ink: its box theirs. With a point of the marked compile between them
          // and the paint, they are more than one piece's, and the paint is no one's
          if (s.glyphClip && s.glyphClip.points === points.length && fillAlpha() > 0 && !inAnnotation && !inMask) {
            const b = boxOf(IDENTITY, ...s.glyphClip.box, s.clip)
            if (b) {
              put(...b, GLYPH_FILL - shadingAt, fillAlpha())
              break
            }
          }
          // painted over the clip in force; with none, the page's background, left out (a clip not known: the page capped)
          if (known() && s.clip && s.clip[0] <= s.clip[2] && s.clip[1] <= s.clip[3])
            put(s.clip[0], s.clip[1], s.clip[2], s.clip[3], -2, fillAlpha())
          break
        case IMAGE:
        case INLINE_IMAGE:
        case MASK:
        case SOLID_MASK:
          if (!glyphsOnly) addBox(s.ctm, 0, 0, 1, 1, -3, fillAlpha())
          imageCover(fn, a)
          break
        case IMAGE_REPEAT:
        case MASK_REPEAT: {
          if (glyphsOnly) break
          // [id, scaleX, scaleY, positions]; a mask's [mask, scaleX, skewX, skewY, scaleY, positions]
          const mask = fn === MASK_REPEAT
          const [sa, sb, sc, sd] = mask ? [a[1], a[2], a[3], a[4]] : [a[1], 0, 0, a[2]]
          const places = a[mask ? 5 : 3]
          if (!places || !(lengthOf(places) >= 0)) break
          for (let i = 0; i + 1 < lengthOf(places) && !stop; i += 2)
            addBox(
              mul(s.ctm, matrixOf([sa, sb, sc, sd, at(places, i), at(places, i + 1)])),
              0,
              0,
              1,
              1,
              -3,
              fillAlpha(),
            )
          break
        }
        case MASK_GROUP:
        case INLINE_GROUP: {
          if (glyphsOnly) break
          const group = fn === MASK_GROUP ? a[0] : a[1]
          for (const img of listOf(group) ?? []) {
            if (stop) break
            addBox(mul(s.ctm, matrixOf(at(img, 'transform'))), 0, 0, 1, 1, -3, fillAlpha())
          }
          break
        }
        case INTENT: {
          const name = typeof a[0] === 'string' ? a[0] : a[0] && typeof a[0] === 'object' ? at(a[0], 'name') : null
          const point = typeof name === 'string' ? POINT.exec(name)?.[1] : undefined
          // (a picture's points apart, `pictures`, a paragraph's, `paras`, and a paragraph's end, `paraEnds`: no mark of any unit's,
          // never among the points the marks and the ownership read)
          if (point && (point === PICTURE_START || point === PICTURE_END)) {
            pictures.push({ name: point, glyph: glyphs.length, box: boxes.length / 4 })
            picture = point === PICTURE_START ? picture + 1 : Math.max(0, picture - 1)
            if (point === PICTURE_START) pictureIds.push(++pictureSeq)
            else pictureIds.pop()
          }
          // (a region's points apart too, `regions`: a line's kind, never a mark's; a column body's bracket (bs, be) is read by them as
          // well, where a code paragraph TeX broke over a page or a column ends and goes on)
          else if (point && REGION_POINT.test(point)) regionPoints.push({ name: point, glyph: glyphs.length })
          else if (point && FRONT_POINT.test(point))
            fronts.push({ name: point, glyph: glyphs.length, box: boxes.length / 4 })
          else if (point && FORCED_BREAK.test(point))
            breaks.push({ name: point, glyph: glyphs.length, box: boxes.length / 4 })
          else if (point && PARA_END.test(point))
            paraEnds.push({
              name: point,
              glyph: glyphs.length,
              box: boxes.length / 4,
              point: points.length,
              para: paras.length,
            })
          else if (point) {
            // biome-ignore format: a statement that opens with a parenthesis, first in its block (the formatter's ';' before it is an empty statement)
            (PARA_POINT.test(point) ? paras : points).push({ name: point, glyph: glyphs.length, box: boxes.length / 4 })
            if (BODY_BRACKET.test(point)) regionPoints.push({ name: point, glyph: glyphs.length })
          }
          break
        }
        default:
      }
    }
  }
  /** the page's ink, once every piece is read (the same answer however often it is asked) */
  let answer: PageInk | null = null
  function end(): PageInk {
    if (answer) return answer
    // (each image painted under a state that covers, over the glyphs painted before it, by its object as the page gives it now:
    // none yet, or one that does not say every sample paints, covers nothing)
    for (const c of imageCovers) {
      if (stop) break
      let img: unknown
      try {
        img = images?.has?.(c.id) === false ? undefined : images?.get(c.id)
      } catch {}
      if (imageOpaque(img)) covers.cover(c.m, UNIT_SQUARE, false, c.fb, c.before)
    }
    // (the merged boxes after the others, from `mergedAt` on, in the cells' order: rising, then across)
    const mergedAt = tiles ? boxes.length / 4 : null
    if (tiles) {
      for (let o = 0; o < tiles.length; o += 4) {
        if (Number.isNaN(tiles[o])) continue
        boxes.push(tiles[o]!, tiles[o + 1]!, tiles[o + 2]!, tiles[o + 3]!)
        if (indices) {
          paths.push(MERGED)
          if (forms) boxForms.push(0)
        }
      }
    }
    answer = {
      glyphs,
      boxes,
      points,
      boxAt,
      paras,
      paraEnds,
      fronts,
      ...(breaks.length ? { breaks } : {}),
      regions: regionsOfPoints(regionPoints, glyphs.length),
      ...(indices ? { paths, ...(forms ? { boxForms } : {}), shows: showAt + 1 } : {}),
      ...(turned ? { turned: turnedOut, offLevel, shapes, pictures, figures: figureBoxes, unseen, cut } : {}),
      ...(indices && unrepaintable.size ? { unrepaintable } : {}),
      capped: listed > OPS_CAP || over || deep || many,
      timedOut: late,
      degraded: tiles !== null,
      mergedAt,
      rotated: false,
    }
    return answer
  }
  return { read, end, asks: () => [...new Set(imageCovers.map((c) => c.id))] }
}

/**
 * A page's regions from their points (pageInk's `regions`): each { kind, from, to }, the glyphs from `from` up to `to` (stream
 * order) a paragraph TeX set in a region of that kind (a code line, or the lines of one it broke), its start point and its end
 * point of one number paired, in stream order. Where TeX broke such a paragraph over a page or a column, its points stand apart:
 * a start with no end after it runs to the end of its column's body (the `be` after it), an end with no start before it from the
 * start of its column's body (the `bs` before it); with no bracket there, none: never a glyph taken by a guess (a running head or
 * a folio, shipped outside the body, is no line of the region). A display's region runs from its start to its last end (an
 * alignment's rows each end with one); a display's start with no end is one the source ended with $$, and states no region
 */
export function regionsOfPoints(points: readonly { name: string; glyph: number }[], glyphCount: number): InkRegion[] {
  // (`empty`: a display's start whose first end stood on it, an alignment's first row painting nothing (`\\notag\\\\`): its
  // region from that start, once a later row's end passes it)
  const open = new Map<string, number>(),
    closed = new Map<string, InkRegion | null>(),
    empty = new Map<string, number>(),
    out: InkRegion[] = []
  let bodyStart: number | null = null
  const push = (kind: string, from: number, to: number): InkRegion | null => {
    if (to > from) {
      const r = { kind, from, to }
      out.push(r)
      return r
    }
    return null
  }
  for (const p of points) {
    if (BODY_BRACKET.test(p.name)) {
      if (p.name[1] === 's') bodyStart = p.glyph
      // (a start of a kind that runs to its last end has no end TeX broke off: a display with none is one the source ended
      // with $$, never the rest of the column)
      else {
        for (const [key, from] of open) {
          const kind = REGION_POINT_KINDS[key.replace(/\d+$/, '')]!
          if (!TO_LAST_END.has(kind) && !PAIRED.has(kind)) push(kind, from, Math.min(p.glyph, glyphCount))
        }
        open.clear()
        bodyStart = null
      }
      continue
    }
    const m = REGION_POINT.exec(p.name)
    if (!m) continue
    const key = `${m[1]}${m[3]}`,
      kind = REGION_POINT_KINDS[m[1]!]!
    if (m[2] === 's') {
      open.set(key, p.glyph)
      continue
    }
    // (an end its region's start closed already: a code paragraph's second one, which TeX set where the paragraph's group gave
    // its state back, closes nothing; a display alignment's next row's, which carries its region on to it)
    if (!open.has(key) && closed.has(key)) {
      const r = closed.get(key),
        to = Math.min(p.glyph, glyphCount)
      if (r && TO_LAST_END.has(kind)) r.to = Math.max(r.to, to)
      else if (!r && empty.has(key)) {
        const n = push(kind, empty.get(key)!, to)
        if (n) {
          closed.set(key, n)
          empty.delete(key)
        }
      }
      continue
    }
    const from = open.get(key) ?? (PAIRED.has(kind) ? null : bodyStart)
    if (from === null || from === undefined) continue
    open.delete(key)
    const r = push(kind, from, Math.min(p.glyph, glyphCount))
    if (!r && TO_LAST_END.has(kind)) empty.set(key, from)
    closed.set(key, r)
  }
  return out.sort((a, b) => a.from - b.from)
}
/** a page's glyphs (`n` of them) each 1 where TeX set it in text mode inside a display (its innermost region of `dtext` and
 *  `dmath` a `dtext`: the text an \\hbox set in a display's math, not the math opened again in it, the text in that again), else 0 */
export function displayTextMask(regions: readonly InkRegion[] | null | undefined, n: number): Uint8Array {
  const out = new Uint8Array(n)
  // (nested regions start later than those holding them: in the order they start, each one's mode over its glyphs is the
  // innermost's; of two on the same glyphs the inner closed first, and regionsOfPoints states regions as they close)
  const rs = (regions ?? [])
    .map((r, i): [InkRegion, number] => [r, i])
    .filter(([r]) => r.kind === 'dtext' || r.kind === 'dmath')
    .sort(([a, i], [b, j]) => a.from - b.from || b.to - a.to || j - i)
  for (const [r] of rs) out.fill(r.kind === 'dtext' ? 1 : 0, Math.max(0, r.from), Math.min(n, r.to))
  return out
}
/** a page's glyphs (`n` of them) each 1 where it stands in a region of `kind` (pageInk's `regions`), else 0 */
export function regionMask(regions: readonly InkRegion[] | null | undefined, n: number, kind: string): Uint8Array {
  const out = new Uint8Array(n)
  for (const r of regions ?? []) if (r.kind === kind) out.fill(1, Math.max(0, r.from), Math.min(n, r.to))
  return out
}
/** whether ink lies in a display TeX stated, by its glyphs: `inside` of its `all` glyphs inside a display region and not in its
 *  text mode (a page's regionMask 'display' and displayTextMask), one at least and at least half. The one test of it: the ledger's
 *  reading of a line as a display's formula (locate/ink.ts), and the instrument's of a piece's ink (texDisplaysOf) */
export const inDisplay = (inside: number, all: number): boolean => inside > 0 && inside >= 0.5 * all
/** why a page's ink (pageInk's) is not read whole, or null where it is: 'rotated' (nothing read), 'capped' (past a cap) or
 *  'timedOut' (past the walk's backstop). What such a reading holds is a prefix of the page, or nothing: every reader keeps
 *  the page the original's (no unit located, owned or removed there) and never reads the prefix as the page */
export const unreadOf = (
  ink: { rotated?: boolean; capped?: boolean; timedOut?: boolean } | null | undefined,
): Unread | null => (ink?.rotated ? 'rotated' : ink?.capped ? 'capped' : ink?.timedOut ? 'timedOut' : null)

/** every column packGlyphs may keep: a vocabulary of the package's own, each a field of a Glyph */
export const GLYPH_COLUMNS = Object.freeze([
  'x0',
  'x1',
  'y',
  'top',
  'bottom',
  'ix0',
  'ix1',
  'size',
  'font',
  'u',
  'fill',
] as const satisfies readonly (keyof Glyph)[])
/**
 * A page's glyphs (pageInk's, a Glyph each) packed as columns, the form a reading keeps them in past its page: { n, most,
 * and each of `columns` (GLYPH_COLUMNS, all where none are given) }, the i-th of each column the glyph `order[i]`
 * (indices into `glyphs`; with no order, each glyph in its own place, the content stream's order). Each number as the
 * Glyph holds it, but `ix0` and `ix1`, its ink across with its advance (the lesser and the greater of the two: an
 * italic's overhang past its advance); `font` the id `fontIds` gives its font's name, -1 where none is asked; `most` the
 * largest size. A Glyph is an object of ten fields, some 290 bytes in Node; its ten columns 76, the four the marks read
 * keeps 32 (measured 2026-10-15; the columns ownedOf reads, own/stream.ts STREAM_COLUMNS)
 */
export function packGlyphs(glyphs: readonly Glyph[], o?: PackOptions & { columns?: undefined }): PackedGlyphs
export function packGlyphs<K extends GlyphColumn>(
  glyphs: readonly Glyph[],
  o: PackOptions & { columns: readonly K[] },
): Pick<PackedGlyphs, 'n' | 'most' | K>
export function packGlyphs(
  glyphs: readonly Glyph[],
  { order = null, fontIds = null, columns = GLYPH_COLUMNS }: PackOptions & { columns?: readonly string[] } = {},
): PackSink {
  const n = order ? order.length : glyphs.length
  const P: PackSink = { n, most: 0 }
  for (const k of columns)
    P[k] = k === 'u' ? new Array(n) : k === 'font' || k === 'fill' ? new Int32Array(n).fill(-1) : new Float64Array(n)
  const { x0, x1, y, top, bottom, ix0, ix1, size, font, u, fill } = P
  for (let i = 0; i < n; i++) {
    const t = glyphs[order ? order[i]! : i]!
    if (x0) x0[i] = t.x0
    if (x1) x1[i] = t.x1
    if (y) y[i] = t.y
    if (top) top[i] = t.top
    if (bottom) bottom[i] = t.bottom
    if (ix0) ix0[i] = Math.min(t.x0, t.ix0 ?? t.x0)
    if (ix1) ix1[i] = Math.max(t.x1, t.ix1 ?? t.x1)
    if (size) size[i] = t.size
    if (font && fontIds) font[i] = fontIds(t.font)
    if (u) u[i] = t.u
    if (fill) fill[i] = Number.isInteger(t.fill) ? t.fill! : NO_FILL
    if (t.size > P.most) P.most = t.size
  }
  return P
}
