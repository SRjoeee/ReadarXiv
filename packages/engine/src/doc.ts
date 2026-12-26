// A document's ink as the back half of the prepare reads it: each page's glyphs in content-stream order as pageInk places
// them (the wrap's options: indices, every painted glyph), each with the character code and the font PDF.js read it by, its
// painted boxes (rules, images) in stream order with their kinds, and the page's points. Made by read.ts from a PDF, or by a
// test by hand: align, locate and the wrap's plan read nothing else of a PDF.
import { GLYPH_FILL, type NoReading } from './ink.ts'

export interface DocGlyph {
  /** its Unicode, as PDF.js reads it */
  u: string
  /** the character code PDF.js read it by (originalCharCode), -1 where it gives none */
  code: number
  /** its font's name (pageInk's `font`) and that name with a subset's tag off (ABCDEF+): the font's base name */
  font: string
  base: string
  x0: number
  x1: number
  y: number
  top: number
  bottom: number
  size: number
  ix0: number
  ix1: number
  /** its show's place among the page's own shows (-1 in an annotation's appearance) and its place in that show */
  n: number
  k: number
  /** shown inside a form XObject */
  form: boolean
  /** its Unicode is blank (no ink by its text: not by its outline, which a blank Unicode can have, CMEX's bar) */
  blank: boolean
  /** its fill, 0xRRGGBB, -1 none */
  fill: number
  /** with `turned`: the form it is painted in, the picture it is set in */
  fid?: number | undefined
  pid?: number | undefined
  clipped?: true | undefined
  unseen?: true | undefined
  /** its Unicode is no reading of it (read.ts noReadingOf); read where the document was read `mapped` */
  nu?: NoReading | undefined
  /** its size along the line (PDF.js's text item's: its transform's x scale), where it differs from `size`, the size up it:
   *  a font expanded by pdfTeX's font expansion, a horizontal scale */
  along?: number | undefined
}

/** a point of a marked compile (`/axt-<name> ri`): its name, and the glyphs and boxes the page showed before it */
export interface DocPoint {
  name: string
  glyph: number
  box: number
}

/** a glyph set turned (pageInk's `turned`: a figure's y-axis title, arXiv's margin stamp), which no line of the page holds:
 *  its Unicode and code, its font's base name, its show and place there, the level glyphs before it in the stream (`at`), its
 *  own box's index among the page's boxes (`box`, a kind -4; -1 where its clip left none), its baseline from its origin to its
 *  advance's end, its direction, size, its font's band in em, its fill (0xRRGGBB, -1 none; absent, a page read without it) and
 *  its own ink's band */
export interface DocTurned {
  u: string
  code: number
  base: string
  n: number
  k: number
  at: number
  box: number
  ox: number
  oy: number
  ex: number
  ey: number
  ux: number
  uy: number
  size: number
  ascent: number
  descent: number
  form: boolean
  fill?: number
  /** its own ink up and down from its baseline in em (pageInk's `up`, `down`: its outline's top and bottom, 0 and 0 for an
   *  outline of nothing drawn, its font's band where no outline is read): whether it paints, whatever its Unicode (lines.ts
   *  isInk's reading of a level glyph), and how far its ink reaches across its line; absent, a page read without them */
  up?: number
  down?: number
  /** its Unicode is no reading of it, as a level glyph's (DocGlyph.nu) */
  nu?: NoReading
}

/** the points pageInk keeps apart from the marks' (`points`): TeX's paragraphs' (`q<n>`) and their ends (`qe<n><code>`, with the
 *  counts of the page's points and paragraph points before each), its regions (a code region's glyphs, regionsOfPoints) and its
 *  pictures' (`zs`, `ze`): what the ledger, ink units and figure texts read of a marked compile's page besides its points */
export interface DocMarks {
  paras: DocPoint[]
  paraEnds: (DocPoint & { point: number; para: number })[]
  /** where TeX begins a front matter environment no author's (`fm<n>`): the author block's end (locate/author-block.ts) */
  fronts?: DocPoint[]
  /** where TeX ends a line at a forced break (`kb<n>`, ink.ts FORCED_BREAK): the line TeX ended at a break the marking gives
   *  no mark (locate/facts-pass.ts) */
  breaks?: DocPoint[]
  regions: { kind: string; from: number; to: number }[]
  pictures: DocPoint[]
}

export interface DocPage {
  glyphs: DocGlyph[]
  /** the glyphs set turned, in stream order (none where the page was read without `turned`) */
  turned?: DocTurned[]
  /** every painted box, x0, y0, x1, y1 a box, in stream order */
  boxes: number[]
  /** each box's kind (pageInk's `paths`): a path by its constructPath's index (≥ 0), an image -3, an annotation -1, a
   *  shading -2, a turned glyph's -4, a merged box -5, a shading painted into the shapes of glyphs GLYPH_FILL less its place
   *  among the page's shadings */
  kinds: number[]
  /** each glyph's boxes before it */
  boxAt: number[]
  points: DocPoint[]
  /** the page's other points, where it has any (a marked compile's: B's) */
  marks?: DocMarks
  view: [number, number, number, number]
  rotate: number
  /** why the page's ink is not read whole (rotated, capped, timedOut, degraded), null where it is */
  unread: string | null
}

export interface Doc {
  pages: DocPage[]
}

/** a box's kind in `kinds`: a path, an image */
const IMAGE_BOX = -3
export const isPath = (kind: number): boolean => kind >= 0
export const isImage = (kind: number): boolean => kind === IMAGE_BOX
/** the place, among the page's shadings, of one painted into the shapes of glyphs; null for a box of any other kind */
export const glyphFillOf = (kind: number): number | null => (kind <= GLYPH_FILL ? GLYPH_FILL - kind : null)
/** whether a box is a ground: a shading painted into no glyph, what it is painted for the file does not say */
export const isGround = (kind: number): boolean => kind === -2
/** whether a box is ink TeX set for the piece it is painted with: a path, an image, or glyphs PDF.js places as a box (a glyph
 *  set turned, glyphs filled by a shading) */
export const isPieceInk = (kind: number): boolean =>
  isPath(kind) || isImage(kind) || kind === -4 || glyphFillOf(kind) !== null
/** a painted box's ink on its page: the box itself, and for a glyph set turned, whose box is its face's band, its own ink up and
 *  down as a level glyph's is read (its `up` and `down`), never past what a clip left of the band. The line above stands in the
 *  band of a turned "!" raised over a word, and a crop as tall as the band holds the feet of its letters */
export function inkBoxOf(pg: Pick<DocPage, 'boxes' | 'kinds' | 'turned'>, b: number): [number, number, number, number] {
  const box = pg.boxes.slice(4 * b, 4 * b + 4) as [number, number, number, number]
  const t = pg.kinds[b] === -4 ? pg.turned?.find((x) => x.box === b) : undefined
  if (!t || t.up === undefined || t.down === undefined || !(t.up > t.down)) return box
  const [lo, hi] = [t.down * t.size, t.up * t.size],
    xs = [t.ox, t.ex].flatMap((x) => [x - t.uy * lo, x - t.uy * hi]),
    ys = [t.oy, t.ey].flatMap((y) => [y + t.ux * lo, y + t.ux * hi])
  const own: typeof box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  // (an outline past its face's band: the box says nothing of where a clip stands beyond it)
  if (t.up > t.ascent || t.down < t.descent) return own
  const cut: typeof box = [
    Math.max(own[0], box[0]),
    Math.max(own[1], box[1]),
    Math.min(own[2], box[2]),
    Math.min(own[3], box[3]),
  ]
  return cut[0] < cut[2] && cut[1] < cut[3] ? cut : box
}
