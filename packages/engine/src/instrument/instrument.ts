// The front half's adapter (the one front half, DESIGN
// §16): the one adapter from the source reader's, the marks' and the compile's outputs to the prepare's seam, the Instrument
// (packages/engine/src/instrument.ts). The only code that knows
// the front end's shapes on the back half's side. What it reads: our
// marked final pass B read once by the engine package's readPdf (pageInk, its turned glyphs too: instrumentOf), each
// glyph's and rule's owner by the ownership of the source units (own/own.ts by the marks' points), and TeX's
// statements in the marked compile's log (the units' alignments, \lineskip, each page's text frame). It writes nothing and wraps nothing: the back half
// carries the ownership onto arXiv's page. It states source units alone: the ink units, kept blocks and figure texts (the
// ledger, ink-units.ts, figure-text.ts) are made by the back half's locate on arXiv's page, of the glyphs no source unit owns
// there (packages/engine/src/locate/ink.ts), from B's marks the Doc carries (its points and DocPage.marks).
//
// The units, in the bundle's order (a unit's index is the one its marks name): the paper's source units, its names (cleveref's
// and the counters' words, kind `name`); then one unit for each babel name's key that occurs (kind `name`, `name` its key:
// drawn in the target's word, never translated). Each unit's content is its pieces typed: a text, an element (`el`, its kind marks.ts classOf's,
// `other` for an invisible one), a group's open and close as a span (its style read off its command, a link's `must`), a nested
// unit; strings as Unicode (the front end holds them as UTF-8 bytes read latin1), its id format's unitId.
import {
  boxedAlignOf,
  framesOf,
  readAlign,
  readBodies,
  readBoxAlign,
  readCellBoxes,
  readCellStands,
  readGlues,
  readHeads,
  readMeasures,
  readParas,
  readRefNames,
  readSkips,
  readWhole,
} from '../marks/channels.ts'
import { groupFacts } from '../marks/faces.ts'
import { holdsLetter } from '../locate/figure-lines.ts'
import { isInk } from '../locate/lines.ts'
import { INKED_CLASSES } from '../locate/work.ts'
import { latin1View, linkTargetOf, unicodeOf } from '../locate/ink.ts'
import { textOf } from '../locate/facts.ts'
import { ownersOf, ROLE } from '../instrument.ts'
import { readPdf } from '../read.ts'
import { runIns } from '../marks/run-ins.ts'
import { unitId } from '@readarxiv/format'
import {
  classOf,
  endPiecesOf,
  followsOf,
  headEnd,
  INK_ANY,
  INVISIBLE,
  joinedRead,
  leadStep,
  ownNoInk,
  probeFactsOf,
  readColours,
  readSkipProbe,
  refKeyOf,
  refKeysOf,
} from '../marks/marks.ts'
import { ownOf, spellOf } from '../own/own.ts'
import { READ_ALONE, regionsOf, WANT } from '../own/stream.ts'
import {
  BACKREF_LIST,
  forcedBreak,
  lastTexLog,
  ownReading,
  startOf,
  statedGlue,
  texFilesOf,
} from '../source/latex-front.ts'
import { paperOf, textless } from '../source/arg-roles.ts'
import { bundleUnitsOf } from './units.ts'
import { phClass, texToText } from './layer1.ts'
import { textPieceOf } from '../source/text-piece.ts'
import { symbolText } from '../source/text-symbols.ts'
import { DECLARATION_WORDS } from '../source/tex-kernel.ts'
import { displayStop, isInkless, utf8 } from './mt.ts'
import { keptAsWritten, namesOfBlocks, paperNamesOf, RUNNING } from './language.ts'
import type { Piece } from '@readarxiv/format'
import { displayTextMask, inDisplay, regionMask } from '../ink.ts'
import type { InkPoint, InkRegion, PageInk, Shape } from '../ink.ts'
import type { Box4 } from '../ink-args.ts'
import type { Instrument, InstrumentUnit, Owners, PieceClass, Role, SpanClass } from '../instrument.ts'
import type { PdfJs } from '../read.ts'
import type { BlockCell } from './language.ts'
import type { Ownership } from '../own/own.ts'
import type { PieceLike } from '../marks/marks.ts'
import type { Fsys, OpenPiece, PhPiece, SourcePiece, SourceUnit } from '../source/latex-front.ts'
import type { DocGlyph } from '../doc.ts'

// ---------------------------------------------------------------- the types of what the adapter reads and states
/** the front end's units and pieces (latex-front.ts: loadProject's, each of a file) */
type Unit = SourceUnit
type SrcPiece = SourcePiece
/** a front end's piece as the adapter's readings read one: its kind and its fields (a group's open `sets`, a text's `s`) */
type PieceIn = { t: string; s?: string; src?: string; sets?: 0; pre?: string; post?: string; unit?: Unit }
/** a glyph of B as the readings read it: its character, whether it is blank, its extent */
type InkGlyph = {
  u?: string
  blank?: boolean
  form?: boolean
  x0: number
  x1: number
  ix0?: number
  ix1?: number
  top: number
  bottom: number
}
/** a page of B as the adapter's readings take it: its glyphs (the Doc page's), its boxes (stride 4) and their
 *  kinds (`paths`), its points, each glyph's boxes before it */
export type InkPage = {
  glyphs: readonly InkGlyph[]
  boxes: readonly number[]
  points: readonly InkPoint[]
  paths?: readonly number[]
  boxAt?: readonly number[]
}
/** a page of B as the adapter hands it to the ownership and the readings: pageInk's regions, turned glyphs, shapes,
 *  pictures, figures, unseen and cut boxes, boxes, paths, points, paragraphs and their ends, each glyph's boxes before it; the Doc
 *  page's glyphs and view */
type BPage = {
  regions: PageInk['regions']
  glyphs: DocGlyph[]
  turned?: PageInk['turned']
  shapes?: PageInk['shapes']
  pictures?: PageInk['pictures']
  figures?: PageInk['figures']
  unseen?: PageInk['unseen']
  cut?: PageInk['cut']
  boxes: number[]
  paths: number[]
  forms?: number[]
  unrepaintable?: PageInk['unrepaintable']
  points: InkPoint[]
  paras?: InkPoint[]
  paraEnds?: PageInk['paraEnds']
  boxAt: number[]
  view: [number, number, number, number]
}
/** each unit's classesOf, by piece id */
type ClassesBy = readonly ReadonlyMap<string, PieceClass>[]
/** a point's place among a page's points: [page (0-based), index] */
type At = [page: number, index: number]
/** a place in B's stream: its page (0-based), the glyphs and the boxes shown before it there */
type StreamAt = [page: number, glyph: number, box: number]
/** a reading's place (pieceReading's placeAt): its page, its glyph, the first point index past it, its region */
type ReadAt = { p: number; g: number; q: number; r: number | undefined }
/** a piece's claimed ink (tailInkOf, splitInkOf): its unit, its piece id, its page (0-based), its glyphs, their role */
type InkClaim = { unit: number; piece: string; page: number; glyphs: number[]; role: Role }
/** a piece stated so, by its unit's index and its id */
type PieceRef = { unit: number; piece: string }
/** why a unit is kept as it is (unitFactsOf) */
export type KeptBy = 'pseudocode' | 'words' | 'paperNames' | 'namesBlock'
/** the paper as the adapter reads it (live.ts openPaper's, its bibliography made): its source units and names, each caption's
 *  float type, its algorithm floats' bodies, its tables' blocks, its theorem names */
export type InstrumentPaper = {
  units: Unit[]
  names?: readonly string[]
  floatTypes?: readonly (readonly [unit: number, type: string])[]
  pseudocode?: readonly number[]
  tableBlocks?: readonly (readonly BlockCell[])[]
  theoremNames?: readonly string[] | null
  /** its files and its main file (compile/live.ts openPaper's): the commands it defines are read from them (ownCommandsOf) */
  fsys?: Fsys
  meta?: { main?: string | null }
}
/** instrumentOf's input: the paper, our marked final pass's bytes, the marks file's options, the marked compile's last log,
 *  PDF.js and its document options, and what made it */
/** piecesOf's options: an element's kind, a nested unit's id, a reference item's full name, whether the unit is a bibliography's */
type PiecesOptions = {
  kindOf?: (p: SrcPiece) => string
  idOfNested?: (u: Unit) => string | null
  nameOf?: (p: SrcPiece) => { name?: string | undefined; lang?: string | undefined } | undefined
  bib?: boolean
}
export type InstrumentInput = {
  paper: InstrumentPaper
  finalPdf: Uint8Array
  options?: {
    texts?: unknown
    inkless?: readonly string[] | null
    decorated?: unknown
    /** the asks' texts, [source, text] pairs (MarkedOptions.told) */
    told?: unknown
    lineskip?: [number, number] | null
  }
  log?: string
  /** the mark probe's own log, as the box stores it beside the instrument (PDF-READER §18.78): read for TeX's quotation marks
   *  in the samples' texts and for the samples TeX ends with ink a fill pushed (marks.ts probeFactsOf); none: neither is read */
  probeLog?: string | null
  pdfjs: PdfJs
  documentOptions?: Record<string, unknown>
  made?: { compiler?: string; tree?: string; front?: string }
}

// (locate/ink.ts's unicodeOf, the one copy, exported here as well)
export { unicodeOf }
/** a unit's start point and end point (MARK_DEF's `<i>s`/`<i>e`, a heading's `h<i>…`, a cell's `t<i>…`), by unit index */
const START_POINT = /^[ht]?(\d+)s$/
const END_POINT = /^[ht]?(\d+)e$/

/** a group's style, read off its command (the source reader states none). The
 *  commands: latex.ltx's \textbf, \bfseries, \textit, \itshape, \emph, \em, \textsl, \slshape, \texttt, \ttfamily, \verb,
 *  \textsc, \scshape, \underline; fontmath.ltx's \mathbf; article.cls's \bf, \it, \sl, \tt; amsbsy.sty's \boldsymbol;
 *  listings.sty's \lstinline; hyperref.sty's \href, \hyperlink, \hyperref and url.sty's \url; color.sty's \textcolor,
 *  \color, \colorbox; ulem.sty's \uline */
const SPAN_STYLES: readonly (readonly [RegExp, string])[] = [
  [/^\\(?:textbf|bfseries|bf|mathbf|boldsymbol)\b/, 'bold'],
  [/^\\(?:textit|itshape|it|emph|em|textsl|slshape|sl)\b/, 'italic'],
  [/^\\(?:texttt|ttfamily|tt|verb|lstinline)\b/, 'mono'],
  [/^\\(?:textsc|scshape)\b/, 'sc'],
  [/^\\(?:href|url|hyperlink|hyperref)\b/, 'link'],
  [/^\\(?:textcolor|color|colorbox)\b/, 'colour'],
  [/^\\(?:underline|uline)\b/, 'underline'],
]
const styleOf = (src: string | undefined): string =>
  SPAN_STYLES.find(([re]) => re.test((src ?? '').trimStart()))?.[1] ?? 'other'

/** what a wire reads of an element's source, stated so that no translator reads a source: backref's list set after the
 *  unit's text (`after`, BACKREF_GAP); a display's own stop
 *  (mt.ts displayStop: the punctuation it sets at its end that is its sentence's, `x = y.`, which a wire writes after the
 *  element so that the sentence ends there: in Microsoft's recorded answers no display ending its sentence had the sentence cut
 *  after it, 0 of 444, a marker before `. ` and a capital every time, 1,357 of 1,357, TRANSLATE_VERSION 5), and an element that
 *  sets nothing where it stands (mt.ts isInkless, from TeX's tables: a declaration, a key written to a file, a penalty,
 *  `\noindent`, `\-`, a table's row rule; never a space, a break, a fill or a skip), which no translator needs: a marker for
 *  it is a hard boundary to Microsoft (2610.19159's `\bfseries` before every coloured word, 13,000 markers and word salad,
 *  TRANSLATE_VERSION 3 and 10) */
const wireFacts = (p: PhPiece): { after?: string; stop?: string; silent?: 1; newblock?: 1 } => {
  if (p.src === BACKREF_LIST) return { after: BACKREF_GAP }
  if (NEWBLOCK.test(unicodeOf(p.src))) return { newblock: 1 }
  const stop = displayStop(p.src)
  return { ...(stop ? { stop } : {}), ...(isInkless(p) ? { silent: 1 } : {}) }
}
/** LaTeX's `\\newblock`, where a new block of a bibliography entry begins (BibTeX's styles write it between an entry's authors,
 *  title and venue; the source reader makes it a placeholder of its own): stated `newblock` (format's el). Its classes define it
 *  as a skip (natbib's, article's and IEEEtran's `\\hskip .11em plus .33em minus .07em`, revtex's `\\ `, amsart's and acmart's
 *  `{}`), so it is never `silent`, which no list of the kernel's names it as either (mt.ts isInkless) */
const NEWBLOCK = /^\\newblock(?![A-Za-z@])\s*$/
/** the kind of the units the source reader makes of a bibliography's `\\bibitem`s (latex-front.ts BIB_KINDS: one unit an entry,
 *  its later paragraphs TeX's other entries) */
const ENTRY_KIND = 'reference'
/** whether a unit is a bibliography's entry, the source reader's `\\bibitem` (format's Unit.entry: its parts are its blocks) */
export const entryOf = (u: { readonly kind: string }): boolean => u.kind === ENTRY_KIND
/** backref's list after a bibliography entry (source/latex-front.ts BACKREF_LIST: the piece the front end ends the entry's first
 *  paragraph in, no byte of the source, its ink between the marks LAYOUT_TEX's hook sets around the list): TeX sets it after the
 *  entry's text and is no word of it — backref.sty's parscan reads the entry to its paragraph's end (`\BR@@bibitem#1#2\par`),
 *  sets it, then the list (\BR@backref, \newblock's glue before it) —, stated `after` with the white space a wire puts
 *  before it after the translation (translate's tailOf: an en space; on the wire Microsoft's Chinese read the
 *  list's marker as a page number and wrote the character for "page" before it, 2610.37668v1, 5 of 41 entries) */
const BACKREF_GAP = '\u2002'
/** a unit's flat pieces ([open … close] pairs) as nested ones, and its run-in labels `must` (runIns); a source unit's are stated
 *  once TeX's glyphs are read (piecesOf, marksOf) */
export const contentOf = (pieces: readonly SrcPiece[], o: PiecesOptions = {}): Piece[] => runIns(piecesOf(pieces, o))
/** a declaration a group scopes, as a placeholder's whole source: one of LaTeX's declarations of a font, a size, a paragraph's
 *  shape or its line breaking (source/tex-kernel.ts DECLARATION_WORDS, the source reader's `declares` reads the same), alone or
 *  ended by an empty group, or `\\color{…}`; what it declares lasts to its group's end, so a bare group around it carries it */
const SCOPED = new RegExp(
  String.raw`^\\(?:${DECLARATION_WORDS.join('|')})(?![A-Za-z@])(?:\s*\{\})?\s*$|^\\color\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}\s*$`,
)
/**
 * The pieces of a unit's groups that carry nothing, by index, each open with its close: a pair the front end read as setting its
 * argument alone (source/latex-front.ts identityPair, the open piece's `sets` 0: RevTeX's `\\bibinfo{title}{…}` and name fonts, a
 * `.bbl`'s `\\showarticletitle`, a paper's `\\newcommand{\\x}[1]{#1}`), or a bare group `{…}` that scopes no declaration of its own
 * (none at its own level of the declarations a group scopes, SCOPED: a placeholder that sets nothing and scopes nothing, a
 * `\\relax`, a `\\nobreak`, a `\\protect`, a `\\-`, gives it nothing to carry: 2610.21377v1's 176 `{.\\nobreak\\kern0.3333em}`),
 * both of its ends in the unit.
 * Such a group sets no face, no fill, no link and no paragraph of its own (TeX sets its content as it would with no group), and
 * a span of it has nothing to carry but costs a tag pair on the tags wire: it is its content (PDF-READER §18.31).
 * Over the 88 papers' bundles, 20,172 pairs and 2,943 bare groups, every fill on one also its link's around
 * it; a group the front end says nothing of, as `\\enquote` (its quotes TeX's), stays one
 */
export function passThroughOf(pieces: readonly SrcPiece[]): Set<number> {
  const out = new Set<number>()
  pieces.forEach((p, k) => {
    if (p.t !== 'open' || (p.sets !== 0 && p.src !== '{')) return
    let depth = 0
    for (let j = k + 1; j < pieces.length; j++) {
      const q = pieces[j]!
      if (q.t === 'open') depth++
      else if (q.t === 'close') {
        if (depth--) continue
        out.add(k).add(j)
        return
      } else if (!depth && p.sets !== 0 && q.t === 'ph' && SCOPED.test(q.src ?? '')) return
    }
  })
  return out
}
/** a bibliography's source units (the front end's: an entry, its names) */
const BIB_UNITS = new Set(['reference', 'refnames'])
/** the face declarations that draw nothing (TeX's shape and series switches): a bare group one opens sets that face */
const FACE_SWITCH = /^\\(?:em|it|itshape|sl|slshape|bf|bfseries|sc|scshape)(?![A-Za-z@])/
/** the face each of those switches sets, as a group's style names it */
const SWITCH_FACE: Readonly<Record<string, string>> = {
  em: 'italic',
  it: 'italic',
  itshape: 'italic',
  sl: 'italic',
  slshape: 'italic',
  bf: 'bold',
  bfseries: 'bold',
  sc: 'sc',
  scshape: 'sc',
}
/**
 * Each bare group whose first piece (white space aside) is a face switch that draws nothing (`{\\em …}`, `{\\bfseries …}`,
 * `{\\scshape …}`): by its open's index, the switch's index, its name and the face it sets. TeX sets `{\\em x}` as it sets
 * `\\emph{x}`: the switch gives the group its face and sets nothing where it stands, so it is the group's face and command (its
 * style, SpanAt.cmd), no element of its text, and the group is stated as `\\emph{…}`'s is. Read as an element, the group would be
 * `other`, its face drawn off the element alone: a translation that lost the element would lose the face; a group
 * holding an element is placed nowhere (packages/translate groups.ts); the tags wire would send an empty element first in its pair.
 * Over the 88 papers' bundles (measured 2026-11-12), 610 bibliography units in 22 papers held an italic stretch on arXiv's page
 * their unit stated as no italic group, 589 of them in such a group (16,680 letters; PDF-READER §18.56). A size, a family, a
 * colour, a switch that is not first: an element, as any placeholder
 */
export function switchesOf(pieces: readonly PieceIn[]): Map<number, { at: number; cmd: string; face: string }> {
  const out = new Map<number, { at: number; cmd: string; face: string }>()
  pieces.forEach((p, k) => {
    if (p.t !== 'open' || unicodeOf(p.src ?? '').trim() !== '{') return
    let j = k + 1
    while (pieces[j]?.t === 'text' && !/\S/.test(pieces[j]!.s!)) j++
    const q = pieces[j]
    const m = q?.t === 'ph' && isInkless(q) ? /^\\([A-Za-z]+)\s*$/.exec(unicodeOf(q.src ?? '')) : null
    if (m && Object.hasOwn(SWITCH_FACE, m[1]!)) out.set(k, { at: j, cmd: m[1]!, face: SWITCH_FACE[m[1]!]! })
  })
  return out
}
/** the indices of the switches switchesOf makes their groups' faces (no element of the unit's text) */
const switchedOf = (pieces: readonly PieceIn[]): Set<number> =>
  new Set([...switchesOf(pieces).values()].map((x) => x.at))
/**
 * In a bibliography entry, the face groups that fill a field whose pair passThroughOf writes as its content (`\\bibinfo{journal}{
 * \\emph{…}}`, REVTeX's `\\bibfield{journal}{\\emph{\\bibinfo{journal}{…}}\\ }`): each of the group's ends stands at such a pair's
 * edge, outside it or inside it, white space aside. Such a face group is `must` (PDF-READER §18.38), so that the face a field
 * is set in comes back with its words: the field's pair is no group (passThroughOf) and a markers wire sends `must` groups
 * alone, so as any other group its face would come back upright. Nothing more: a face that fills no field stays upright on a
 * markers wire. A face group: a
 * command that sets italic, bold or small capitals (styleOf), or a bare group a face switch opens (`{\\em …}`), holding text of
 * its own on the wire (not placeholders alone: a volume's number is its original's ink, its face with it). By open's index
 */
export function fieldFacesOf(pieces: readonly SrcPiece[]): Set<number> {
  const through = passThroughOf(pieces),
    out = new Set<number>()
  // (each close's open: a field's close is a field's by its open)
  const openOf = new Map<number, number>(),
    opens: number[] = []
  pieces.forEach((p, k) => {
    if (p.t === 'open') opens.push(k)
    else if (p.t === 'close' && opens.length) openOf.set(k, opens.pop()!)
  })
  const field = (k: number) => {
    const o = pieces[k]!.t === 'close' ? openOf.get(k) : k
    return o !== undefined && through.has(o) && (pieces[o] as OpenPiece).sets === 0 && pieces[o]!.src !== '{'
  }
  const solid = (q: SrcPiece) => !(q.t === 'text' && !/\S/.test(q.s))
  const before = (k: number) => {
    for (let j = k - 1; j >= 0; j--) if (solid(pieces[j]!)) return j
    return -1
  }
  const after = (k: number) => {
    for (let j = k + 1; j < pieces.length; j++) if (solid(pieces[j]!)) return j
    return -1
  }
  const stack: number[] = []
  pieces.forEach((p, k) => {
    if (p.t === 'open') stack.push(k)
    else if (p.t === 'close' && stack.length) {
      const o = stack.pop()!
      if (through.has(o)) return
      const src = unicodeOf(pieces[o]!.src ?? '').trimStart(),
        first = pieces[after(o)]
      const face =
        ['italic', 'bold', 'sc'].includes(styleOf(src)) ||
        (src === '{' && first?.t === 'ph' && FACE_SWITCH.test(unicodeOf(first.src ?? '')))
      // (and text of its own on the wire: a group holding placeholders alone, REVTeX's `\\textbf{\\bibinfo{volume}{27}}`, goes as one
      // marker on the wire and its number's ink carries its face)
      if (!face || !pieces.slice(o + 1, k).some((q) => q.t === 'text' && /\S/.test(q.s))) return
      const b = before(o),
        i = after(o),
        e = after(k),
        l = before(k)
      const opens =
        (b >= 0 && pieces[b]!.t === 'open' && field(b)) || (i >= 0 && i < k && pieces[i]!.t === 'open' && field(i))
      const closes = (e >= 0 && pieces[e]!.t === 'close' && field(e)) || (l > o && pieces[l]!.t === 'close' && field(l))
      if (opens && closes) out.add(o)
    }
  })
  return out
}
/** where each group passThroughOf writes as its content opened, as offsets in the unit's projection (each text piece's characters,
 *  each element or nested unit one): the engine's facts pass counts a paragraph TeX opened at one, which must be none
 *  (InstrumentUnit.passed, Located.stats.opensLost) */
export function passedOf(pieces: readonly SrcPiece[]): number[] {
  const through = passThroughOf(pieces),
    switched = switchedOf(pieces),
    out: number[] = []
  let at = 0
  pieces.forEach((p, k) => {
    if (p.t === 'text') at += unicodeOf(p.s).length
    else if ((p.t === 'ph' && !switched.has(k)) || p.t === 'nested') at += 1
    else if (p.t === 'open' && through.has(k)) out.push(at)
  })
  return out
}
/** a unit's flat pieces ([open … close] pairs) as nested ones: an open starts a span, a close ends the innermost; a close with no
 *  open wraps what came before it at its level (the group began before the unit), an open left at the end has no close; an
 *  element's wire facts (wireFacts), and a reference's item's full name where the marked compile stated one, with the language
 *  TeX declared for it (`nameOf` { name, lang }: the engine's readRefNames over marks/marks.ts refsTex's statements) */
export function piecesOf(
  pieces: readonly SrcPiece[],
  { kindOf = () => 'other', idOfNested = () => null, nameOf = () => undefined, bib = false }: PiecesOptions = {},
): Piece[] {
  let level: Piece[] = []
  const stack: { outer: Piece[]; span: Extract<Piece, { t: 'span' }> }[] = []
  // (a group that carries nothing is its content, its text joined with the text on either side: passThroughOf; in a
  // bibliography entry a face group that fills such a field is `must`: fieldFacesOf)
  // (a face switch first in a bare group is the group's face, no element of its text: switchesOf)
  const through = passThroughOf(pieces),
    faces = bib ? fieldFacesOf(pieces) : new Set(),
    switches = switchesOf(pieces)
  const switched = new Set([...switches.values()].map((x) => x.at))
  let seam = false
  pieces.forEach((p, k) => {
    const id = String(k)
    if (through.has(k) || switched.has(k)) {
      seam = true
      return
    }
    const joined = seam
    seam = false
    switch (p.t) {
      case 'text': {
        const s = unicodeOf(p.s),
          last = level.at(-1)
        if (joined && last?.t === 'text') last.s += s
        else level.push({ t: 'text', s })
        break
      }
      case 'ph': {
        const n = nameOf(p)
        level.push({
          t: 'el',
          id,
          kind: kindOf(p) ?? 'other',
          src: unicodeOf(p.src),
          ...wireFacts(p),
          ...(n?.name ? { name: n.name, ...(n.lang ? { nameLang: n.lang } : {}) } : {}),
        })
        break
      }
      case 'nested':
        level.push({
          t: 'unit',
          id,
          unit: idOfNested(p.unit) ?? '0'.repeat(64),
          pre: unicodeOf(p.pre),
          post: unicodeOf(p.post),
        })
        break
      case 'open': {
        const style = switches.get(k)?.face ?? styleOf(unicodeOf(p.src))
        const span: Extract<Piece, { t: 'span' }> = {
          t: 'span',
          id,
          style,
          ...(style === 'link' || faces.has(k) ? { must: 1 } : {}),
          open: unicodeOf(p.src),
          content: [],
        }
        level.push(span)
        stack.push({ outer: level, span })
        level = span.content
        break
      }
      case 'close': {
        const top = stack.pop()
        if (top) {
          top.span.close = unicodeOf(p.src)
          level = top.outer
        } else level = [{ t: 'span', id, style: 'other', close: unicodeOf(p.src), content: level }]
        break
      }
      default:
        throw new Error(`a piece the front end does not make (${String((p as { t: unknown }).t).slice(0, 20)})`)
    }
  })
  return stack.length ? stack[0]!.outer : level
}
/** each source unit's text glyphs on B (the owners' ROLE.text of it), in B's stream order (page by page, each page's in its
 *  order), by unit index: `doc` B's pages as read, `owners` the instrument's glyph owners by page, and `turned` the owners of
 *  each page's glyphs TeX set turned (a unit whose text TeX set turned has its glyphs there: its groups' sizes read off them
 *  as a level unit's are), each set among the level ones by its place in the stream (DocTurned.at), as a style glyph */
export function textGlyphsOf<G>(
  doc: {
    pages: readonly {
      glyphs: readonly G[]
      turned?: readonly { u: string; base: string; size: number; fill?: number; at: number }[]
    }[]
  },
  owners: readonly Owners[],
  turned: readonly Owners[] = [],
): Map<number, (G | { u: string; base: string; size: number; fill: number })[]> {
  const out = new Map<number, (G | { u: string; base: string; size: number; fill: number })[]>()
  const push = (u: number, g: G | { u: string; base: string; size: number; fill: number }) =>
    (out.get(u) ?? out.set(u, []).get(u)!).push(g)
  doc.pages.forEach((pg, p) => {
    const O = owners[p]
    if (!O) return
    const T = turned[p]
    const tg = pg.turned ?? []
    let k = 0
    const turnedTo = (at: number) => {
      for (; k < tg.length && tg[k]!.at <= at; k++)
        if (T && T.role[k] === ROLE.text && T.unit[k]! >= 0)
          push(T.unit[k]!, { u: tg[k]!.u, base: tg[k]!.base, size: tg[k]!.size, fill: tg[k]!.fill ?? -1 })
    }
    pg.glyphs.forEach((g, j) => {
      turnedTo(j)
      if (O.role[j] !== ROLE.text || O.unit[j]! < 0) return
      push(O.unit[j]!, g)
    })
    turnedTo(Number.POSITIVE_INFINITY)
  })
  return out
}
/** a group's open that is a command (a paper's macro, a class's), not a bare group, whose switches inside say its style */
const COMMAND = /^\\[A-Za-z@]/
/**
 * What TeX set for a source unit's groups that their source does not say, stated (packages/engine/src/marks/faces.ts over its
 * text glyphs on B, `glyphs`): a group whose command names no style the table knows (its style `other`: a paper's macro, as
 * 2608.25210v2's `\topic{…}` that sets its argument `{\bf #1.}`), set in a face that is not the face around it, states that
 * face (its `style` named for what it changes, its group's facts in `spans` the face's Style); any group, of any command or
 * none, set at another size than it is drawn at by default states its Style with that size in `spans` (its own glyphs' face
 * and size; its span's style kept as its source names it: the unit's content, and so its wire, do not move); any group the
 * stop TeX set at its end that its source does not write (`stop`). Then the unit's run-in labels `must` (runIns), each group
 * of a face so read a style group. `textOf` the text TeX sets for an element whose glyphs are the unit's text (a text macro's,
 * PieceClass `text`). In place; returns `spans` (spansOf's, by open piece id, with every group a style is stated for, in
 * the order of their open pieces) with the faces and sizes stated
 */
export function marksOf(
  content: Piece[],
  glyphs: Parameters<typeof groupFacts>[1],
  spans: readonly [string, SpanClass][] = [],
  textOf: (el: Extract<Piece, { t: 'el' }>) => string | undefined = () => undefined,
): [string, SpanClass][] {
  const facts = groupFacts(content, glyphs, textOf)
  const faced = new Set<Piece>()
  const styles = new Map<string, SpanClass['style']>()
  for (const [s, f] of facts) {
    if (f.stop) s.stop = f.stop
    if (!f.style) continue
    if (f.change && s.style === 'other' && COMMAND.test(s.open ?? '')) {
      s.style = f.change
      faced.add(s)
      styles.set(s.id, f.style)
    } else if (f.sized) styles.set(s.id, f.style)
  }
  runIns(content, faced)
  const out = spans.map(([id, x]): [string, SpanClass] =>
    styles.has(id) ? [id, { ...x, style: styles.get(id) }] : [id, x],
  )
  const listed = new Set(spans.map(([id]) => id))
  for (const [id, style] of styles) if (!listed.has(id)) out.push([id, { style }])
  if (out.length === spans.length) return out
  // (in the order of their open pieces in the content)
  const at = new Map<string, number>()
  const walk = (ps: readonly Piece[]) => {
    for (const p of ps)
      if (p.t === 'span') {
        at.set(p.id, at.size)
        walk(p.content)
      }
  }
  walk(content)
  return out.sort((a, b) => (at.get(a[0]) ?? Infinity) - (at.get(b[0]) ?? Infinity))
}

// ---- the layer's reading of an element's source: texToText2, phClass2, textSymbol and phClassProven, by which the part
// states an element's class, its copy text and a symbol's drawing (classesOf), so that no rule of the typesetter reads a
// source
/** a placeholder's source as plain text, its environment, label and alignment marks left out (read with
 *  them, a displayed equation gives "equationeq:identity y= F(x, Wi) + x. equation", which no rendering resembles) */
const MORE_SYMBOLS: Readonly<Record<string, string>> = {
  downarrow: '↓',
  uparrow: '↑',
  Downarrow: '⇓',
  Uparrow: '⇑',
  leftrightarrow: '↔',
  longrightarrow: '⟶',
  dagger: '†',
  ddagger: '‡',
  varnothing: '∅',
  emptyset: '∅',
  ell: 'ℓ',
  prime: '′',
  bullet: '•',
  checkmark: '✓',
  triangle: '△',
  square: '□',
  blacksquare: '■',
  diamond: '◇',
  lfloor: '⌊',
  rfloor: '⌋',
  lceil: '⌈',
  rceil: '⌉',
  hbar: 'ℏ',
  Re: 'ℜ',
  Im: 'ℑ',
  aleph: 'ℵ',
  wedge: '∧',
  vee: '∨',
  neg: '¬',
  lnot: '¬',
  setminus: '∖',
  subsetneq: '⊊',
  supset: '⊃',
  supseteq: '⊇',
  ni: '∋',
  perp: '⊥',
  parallel: '∥',
  angle: '∠',
  models: '⊨',
  vdash: '⊢',
  gg: '≫',
  ll: '≪',
  equiv: '≡',
  cong: '≅',
  asymp: '≍',
  doteq: '≐',
  bigcup: '⋃',
  bigcap: '⋂',
  oint: '∮',
  iint: '∬',
  coloneqq: '≔',
  mapsto: '↦',
  leadsto: '⇝',
  circledast: '⊛',
  textdagger: '†',
  textbullet: '•',
  S: '§',
  P: '¶',
}
const ACCENTS: Readonly<Record<string, string>> = {
  '~': '\u0303',
  "'": '\u0301',
  '"': '\u0308',
  '`': '\u0300',
  '^': '\u0302',
  '=': '\u0304',
  '.': '\u0307',
  u: '\u0306',
  v: '\u030C',
  H: '\u030B',
  c: '\u0327',
  k: '\u0328',
  r: '\u030A',
}
/** (an alignment tab goes, not an escaped ampersand: else "Vinyals \& Kaiser" draws as "Vinyals \ Kaiser"; a LaTeX
 *  text symbol, alone or before an empty group, is its character, the one table's: source/text-symbols.ts) */
function texToText2(src: string): string {
  const own = symbolText(src)
  if (own !== null) return own
  // an accent over its letter, composed: \~{n} is "ñ", \"u "ü"
  const acc = src.replace(
    /\\([~'"`^=.]|[uvHckr](?![A-Za-z]))\s*\{?\\?([A-Za-z])\}?/g,
    (m: string, a: string, l: string) => `${l}${ACCENTS[a]}`.normalize('NFC'),
  )
  if (acc !== src) return texToText2(acc)
  const sym = src.replace(/\\([A-Za-z]+)\b/g, (m: string, name: string) =>
    MORE_SYMBOLS[name] ? MORE_SYMBOLS[name] : m,
  )
  if (sym !== src) return texToText2(sym)
  const bare = src
    .replace(/\\(?:begin|end)\{[^}]*\}(?:\{[^}]*\})?/g, ' ')
    .replace(/\\(?:label|tag)\*?\{[^}]*\}/g, ' ')
    .replace(/\\(?:nonumber|notag)\b/g, ' ')
    .replace(/\\\\/g, ' ')
    .replace(/(?<!\\)&/g, ' ')
  return bare === src ? texToText(src) : texToText(bare.trim())
}
/** what a character TeX sets as written stands for while texToText2 reads the source: none of the characters it reads */
const AS_WRITTEN = { _: '\uE010', '^': '\uE011' }
/** the commands whose argument TeX sets a character at a time, as written (textPieceOf's verbatim ones) */
const VERBATIM_CMD = /^\\(?:url|path|verb|lstinline)(?![A-Za-z@])/
/**
 * An element's copy text: its source as texToText2 reads it, a character TeX sets as written read as itself, never as a
 * script's mark. texToText2 reads `_x` as the subscript "ₓ", after reading `\_` as "_": an identifier's copy, what a reader
 * selects on its crop, was "conv3ₓ" for `conv3\_x`, "verify_boundaryₗaw" for `verify\_boundary\_law`, and 2610.20808v1's
 * `\path{data/current_soda_protocol.json}` "data/currentₛodaₚrotocol.json" (213 elements of 29 of the 88 papers).
 * LaTeX's `\_` and `\textunderscore` set the underscore and `\textasciicircum` the caret, in text and in math (`\nfss@text`), the
 * spaces after a control word TeX's to skip; a verbatim argument (\url, \path, \verb, \lstinline: a text piece's, textPieceOf)
 * sets its `_` and `^` as written. A bare `_` or `^` anywhere else is TeX's script
 */
function copyOf(src: string): string {
  let s =
    textPieceOf(src) && VERBATIM_CMD.test(src)
      ? src.replace(/[_^]/g, (c) => AS_WRITTEN[c as keyof typeof AS_WRITTEN])
      : src
  s = s.replace(
    /\\(?:([A-Za-z@]+)[ \t]*(?:\r?\n[ \t]*)?(?:\{\})?|([^A-Za-z@]))/g,
    (m: string, word: string | undefined, sym: string | undefined) =>
      sym === '_' || word === 'textunderscore' ? AS_WRITTEN._ : word === 'textasciicircum' ? AS_WRITTEN['^'] : m,
  )
  if (s === src) return texToText2(src)
  return texToText2(s)
    .replace(/\uE010/g, '_')
    .replace(/\uE011/g, '^')
}
/**
 * phClass, with the paper's own macros told apart: a command no table knows (\bert, \oursfull{}, $\dmodel$, $\cla$) has
 * no plain text, which read as a symbol would be drawn as nothing, though the page renders it ("BERT",
 * "ImageNet", "d_model"): 'umacro' for one in text (drawn as the page's text), 'other' with `unknown` for one in math
 * (a crop). Its rendering is looked for on the page like any other. The commands that render no plain text: latex.ltx's
 * \sqrt, \frac, \bigl, \bigr, \Bigl, \Bigr, \mbox, \textrm, \textbf, \textit, \underline, \begin, \end, \label, \nonumber,
 * \quad, \qquad; fontmath.ltx's \big, \Big, \bigg, \Bigg, \mathrm, \mathbf, \mathit, \mathsf, \mathtt, \mathcal and the accents
 * \hat, \widehat, \tilde, \widetilde, \bar, \vec, \dot, \ddot; amsmath.sty's \dfrac, \tfrac, \notag; amsfonts.sty's \mathbb,
 * \mathfrak; amsbsy.sty's \boldsymbol; bm.sty's \bm; amstext.sty's \text; amsopn.sty's \operatorname; TeX's primitives \left,
 * \right, \hbox, \overline, \limits, \nolimits, \displaystyle, \textstyle, \scriptstyle
 */
const STRUCTURAL = new Set([
  'sqrt',
  'frac',
  'dfrac',
  'tfrac',
  'left',
  'right',
  'big',
  'Big',
  'bigg',
  'Bigg',
  'bigl',
  'bigr',
  'Bigl',
  'Bigr',
  'mathrm',
  'mathbf',
  'mathit',
  'mathsf',
  'mathtt',
  'mathcal',
  'mathbb',
  'mathfrak',
  'boldsymbol',
  'bm',
  'text',
  'textrm',
  'textbf',
  'textit',
  'mbox',
  'hbox',
  'operatorname',
  'hat',
  'widehat',
  'tilde',
  'widetilde',
  'bar',
  'overline',
  'underline',
  'vec',
  'dot',
  'ddot',
  'limits',
  'nolimits',
  'displaystyle',
  'textstyle',
  'scriptstyle',
  'begin',
  'end',
  'label',
  'nonumber',
  'notag',
  'quad',
  'qquad',
])
/** whether a source holds a command no table renders (a paper's own: \dmodel in $\sqrt{\dmodel}$) */
const unknownCommand = (src: string): boolean =>
  (src.match(/\\([A-Za-z]+)/g) ?? []).some(
    (m) => !STRUCTURAL.has(m.slice(1)) && !texToText2(m) && !texToText2(`$${m}$`),
  )
function phClass2(src: string): { cls: string; unknown?: true } {
  const c = phClass(src)
  // a symbol's source that holds a paper's own macro is looked for on the page (else "√(" would be drawn for
  // $\sqrt{\dmodel}$, the macro being nothing to it)
  if (c === 'symbol' && texToText2(src) && /^\$|^\\\(/.test(src) && unknownCommand(src))
    return { cls: 'other', unknown: true }
  if (c !== 'symbol' || texToText2(src)) return { cls: c }
  const inner = src
    .replace(/^\$+|\$+$/g, '')
    .replace(/^\\\(|\\\)$/g, '')
    .trim()
  if (!inner) return { cls: 'zero' }
  const ci = phClass(inner)
  if (ci === 'zero' || ci === 'space') return { cls: ci }
  if (!/\\[A-Za-z]/.test(inner)) return { cls: c }
  return /^\$|^\\\(/.test(src) ? { cls: 'other', unknown: true } : { cls: 'umacro', unknown: true }
}
/** a 'symbol' placeholder's drawn text: its source's plain text, less the mark of the superscript
 *  it is drawn as; a LaTeX text symbol's character as it is (\textasciicircum's caret is no such mark) */
const symbolDrawn = (src: string): string => symbolText(src) ?? texToText2(src).replace(/^\^\(?|\)$/g, '')
const GRAPHEMES = new Intl.Segmenter('en', { granularity: 'grapheme' })
/**
 * Whether a placeholder of phClass2's 'symbol' (no Latin letter or digit in its rendering) is a text symbol, the one
 * kind the typesetter draws as text (lay/read.ts): its drawn text one grapheme (\%, \_, $\times$, $^\dagger$), and a formula's
 * holding none of the marks texToText2 writes for a formula's structure, `_`, `^`, `/` or `√(` (a text source's one
 * grapheme is that character: \_ is a TEXT symbol too, text-symbols.ts TEXT_SYMBOLS). Any other is a formula the page
 * sets as ink of its own ($\sum_{\alpha}^{\beta}$ drawn "Σ_α^β", $\int_{-\infty}^{\infty}$ "∫_(-∞)^∞",
 * $\frac{\alpha}{\beta}$ "α/β"), its ink found as any formula's: phClassProven's 'other' (PDF-READER §18.17)
 */
function textSymbol(src: string): boolean {
  const t = symbolDrawn(src)
  if (/^\$|^\\\(/.test(src) && /[_^/]|√\(/.test(t)) return false
  return [...GRAPHEMES.segment(t)].length === 1
}
/** phClass2 as the layer reads a unit's placeholders: a 'symbol' that is no text symbol (textSymbol) is 'other', a formula
 *  the page sets as ink of its own (PDF-READER §18.17) */
function phClassProven(src: string): { cls: string; unknown?: true } {
  const c = phClass2(src)
  return c.cls === 'symbol' && !textSymbol(src) ? { cls: 'other' } : c
}

// ---- what the typesetter's rules read of a piece's source besides its class (the rest of the rules' reads of `src`: the
// breaker's glue, style commands and links, breaker/tokens.ts; forced breaks, unit/breaks.ts; citation notes, unit/rename.ts;
// macros learnt by their source, unit/elements.ts), stated as facts so that the part carries them and no rule reads a source
// (glueOf, noteOf). A
// forced break is the source reader's statement on its piece (forcedBreak, §18.75), not read here from its source. A
// dimension in TeX's units of measure: pt, bp, mm, cm, in, pc, dd, cc, sp, and the font's em
const DIMEN = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(pt|bp|mm|cm|in|pc|dd|cc|sp|em)$/
const BP: Readonly<Record<string, number>> = {
  pt: 72 / 72.27,
  bp: 1,
  mm: 72 / 25.4,
  cm: 72 / 2.54,
  in: 72,
  pc: (12 * 72) / 72.27,
  dd: ((1238 / 1157) * 72) / 72.27,
  cc: (((12 * 1238) / 1157) * 72) / 72.27,
  sp: 72 / 72.27 / 65536,
}
const KERNS: Readonly<Record<string, number>> = {
  '\\enspace': 0.5,
  '\\thinspace': 1 / 6,
  '\\,': 1 / 6,
  '\\:': 2 / 9,
  '\\;': 5 / 18,
}
const SKIPS: Readonly<Record<string, number>> = { '\\quad': 1, '\\qquad': 2 }
/** explicit glue, as TeX sets it: { em } or { bp }, and whether a line may break at it */
export function glueOf(
  src: string,
): { em: number; bp?: undefined; brk: boolean } | { bp: number; em?: undefined; brk: boolean } | null {
  if (Object.hasOwn(KERNS, src)) return { em: KERNS[src]!, brk: false }
  if (Object.hasOwn(SKIPS, src)) return { em: SKIPS[src]!, brk: true }
  const m = /^\\(hspace\*?|hskip|kern)\s*(?:\{\s*([^{}]*?)\s*\}|([^{}\\]*?))\s*$/.exec(src)
  if (!m) return null
  const len = (m[2] ?? m[3] ?? '').replace(/\s+(?:plus|minus)\s.*$/, '').trim()
  const d = DIMEN.exec(len)
  if (!d || !(Number(d[1]) > 0)) return null
  const brk = m[1] !== 'kern'
  return d[2] === 'em' ? { em: Number(d[1]), brk } : { bp: Number(d[1]) * BP[d[2]!]!, brk }
}
/** a forced break's source, the pattern the source reader states a placeholder one by (phPiece), as FORCED_BREAK */
export { BREAK_SOURCE as FORCED_BREAK } from '../source/latex-front.ts'
/**
 * The kind a bundle's element states (the translator contract's ElKind, what a sentence cutter reads it as): a tie `~` a
 * `space` (TeX's interword space, which it sets whatever the space factor: the author's word that a stop before it ends no
 * sentence), a forced line break a `break` (the source reader's statement, forcedBreak: a line's end, which in a paragraph
 * separates its words as a space does; `\\\\`, and a paper's row-ending macro inside a grid cell, §18.75), each read so by
 * a sentence cutter; any other marks.ts classOf's, `other` where it names none.
 * As `other`, which the package's cutter reads as a word, `R.~S.~Sutton` would be cut after its initials, and a line
 * after `\\` would run on into the next only by the source's own line end. Neither enters a unit's id
 * (format's unitId reads an element's source). A name of the marking's no-ink lists the paper defines (marks.ts ownNoInk), which
 * the marking asks TeX about as the paper's macro, is told by its spelling's kind, `other`, whatever TeX answers: the source's
 * units are told their kinds before any compile (front.ts sourceUnitsOf) and the bundle's must say the same, so the translator's
 * statement of such a unit stays as it was before that rule (PDF-READER §18.122)
 */
export const elementKindOf = (p: PieceLike | null | undefined): string =>
  isTie(p) ? 'space' : forcedBreak(p) ? 'break' : ownNoInk(p) ? 'other' : (classOf(p) ?? 'other')
/** a tie: the front end's placeholder for the source's `~` (source/latex-front.ts, its one spelling of TeX's \nobreakspace; the
 *  command `\nobreakspace` itself is read as one that sets no ink, marks/marks.ts INVISIBLE_WORDS): \penalty10000 and interword
 *  glue, a space no line breaks at (PieceClass.tie, El.tie) */
export const isTie = (p: { src?: string } | null | undefined): boolean => p?.src === '~'
/** a citation's note: its last optional argument, its ties and control spaces a space, where it holds a letter (format's
 *  El.note) */
const CITE_NOTE = /^\\(?:cite[a-z]*|parencite|textcite|autocite)\*?((?:\s*\[[^\]]*\])+)\s*\{/
export function noteOf(src: string): string | null {
  const m = CITE_NOTE.exec(src)
  if (!m) return null
  const last = [...m[1]!.matchAll(/\[([^\]]*)\]/g)].at(-1)
  const note = last?.[1]
    ?.replace(/~|\\[ ,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return note && /\p{L}/u.test(note) ? note : null
}
/** the command a source begins with (its name and its star), and whether the source is that command alone (a declaration:
 *  /^\\[A-Za-z]+$/, a switch to the typesetter's rules: lay/read.ts srcOfEl) */
export function commandOf(src: string): { cmd: string; bare?: true } | null {
  const m = /^\\([A-Za-z]+\*?)/.exec(src)
  return m ? { cmd: m[1]!, ...(/^\\[A-Za-z]+$/.test(src) ? { bare: true } : {}) } : null
}
/** what a piece's source tells the rules besides its class: its glue, its command, a citation's note, an earlier piece of the
 *  unit with the same source (`same`: the source's identity, which U.elements' macros are learnt by), and the fill TeX set its
 *  run in (a colour piece's, readColours: `colours` by piece index); and whether it is a forced break, the source reader's
 *  statement on the piece (`brk`, forcedBreak) */
function sourceFactsOf(
  src: string,
  k: number,
  first: Map<string, string>,
  colours: ReadonlyMap<number, number> | null,
  brk: boolean,
  glue: string | null = null,
): Partial<PieceClass> {
  const x: Partial<PieceClass> = {}
  // (its glue: its source's, or the glue the reader stated its macro's body sets, glueBody)
  const g = glueOf(src) ?? (glue === null ? null : glueOf(glue))
  if (g)
    x.glue =
      g.em !== undefined
        ? [g.em, 'em', ...(g.brk ? ([1] as const) : ([] as const))]
        : [g.bp, 'bp', ...(g.brk ? ([1] as const) : ([] as const))]
  const c = commandOf(src)
  if (c) Object.assign(x, c)
  if (brk) x.brk = true
  const note = noteOf(src)
  if (note !== null) x.note = note
  const f = first.get(src)
  if (f === undefined) first.set(src, String(k))
  else x.same = f
  if (colours?.has(k)) x.colour = colours.get(k)
  return x
}
/** each group's facts by its open piece's id: the command its open begins with (a bare group's, the face switch it opens:
 *  switchesOf), the fill TeX set its run in, and a link group's target where its source names it (the engine's linkTargetOf:
 *  an \href's or a \url's address, a \hyperlink's destination), which the typesetter pairs the group's translation with its
 *  annotations by */
export function spansOf(
  pieces: readonly SrcPiece[],
  colours: ReadonlyMap<number, number> | null = null,
): [string, SpanClass][] {
  const out: [string, SpanClass][] = []
  const through = passThroughOf(pieces),
    switches = switchesOf(pieces)
  pieces.forEach((p, k) => {
    if (p.t !== 'open' || through.has(k)) return
    // (a bare group a face switch opens: that switch its command, as `\\emph{`'s is its group's, switchesOf)
    const sw = switches.get(k)
    const c = sw ? { cmd: sw.cmd } : commandOf(unicodeOf(p.src))
    const to = linkTargetOf(pieces, k)
    const x = {
      ...(c ? { cmd: c.cmd } : {}),
      ...(colours?.has(k) ? { colour: colours.get(k) } : {}),
      ...(to ? { to } : {}),
    }
    if (Object.keys(x).length) out.push([String(k), x])
  })
  return out
}

/** a control sequence url.sty's \\urldef defines (`\\urldef\\cs\\url{…}`, a url command's), stored as that command sets it */
const URL_DEF = /^\\urldef\s*$/,
  CS = /^\\[A-Za-z@]+\s*$/,
  URL_CMD = /^\\(?:url|nolinkurl|path|burl)\s*[{|!+]/
/** a piece that sets a control sequence, alone or as a command's one argument (a comment's line end inside it): its name */
const setsCs = (src: string): string | null =>
  /^(?:\\[A-Za-z@]+\*?\s*\{(?:\s|%[^\n]*\n)*)?(\\[A-Za-z@]+)(?:\s|%[^\n]*\n)*\}?\s*$/.exec(src)?.[1] ?? null
/**
 * The pieces of a unit that set a URL \\urldef stored earlier in it (url.sty: `\\urldef\\tempurl\\url{…}` defines \\tempurl as that
 * \\url sets its argument, robust; ACM-Reference-Format's entries then `\\showDOI{\\tempurl}` or `\\showURL{%\n\\tempurl}`), each with the
 * \\url piece it sets, by index: the piece sets the URL as the \\url piece would where it stands (a crop of its glyphs, its copy
 * and break points theirs), the \\url piece nothing where it stands (the definition stores it). Read by its own command, a paper's
 * macro, the piece was a text macro drawn as text, its line breaks lost and its link annotations unpaired: 2610.22065v1 p7 t126
 */
function urlsShown(pieces: readonly PieceIn[]): Map<number, number> {
  const out = new Map<number, number>(),
    defined = new Map<string, number>()
  pieces.forEach((p, k) => {
    if (p.t !== 'ph') return
    const src = unicodeOf(p.src)
    if (URL_DEF.test(src)) {
      // (\urldef, then its control sequence, then the url command: three placeholders in a row, white space between)
      const next: number[] = []
      for (let j = k + 1; j < pieces.length && next.length < 2; j++)
        if (pieces[j]!.t === 'ph') next.push(j)
        else if (pieces[j]!.t !== 'text' || /\S/.test(pieces[j]!.s ?? '')) break
      if (
        next.length === 2 &&
        CS.test(unicodeOf(pieces[next[0]!]!.src)) &&
        URL_CMD.test(unicodeOf(pieces[next[1]!]!.src))
      )
        defined.set(unicodeOf(pieces[next[0]!]!.src).trim(), next[1]!)
      return
    }
    const cs = defined.size ? setsCs(src) : null
    if (cs !== null && defined.has(cs) && !URL_DEF.test(unicodeOf(pieces[k - 1]?.src ?? '')))
      out.set(k, defined.get(cs)!)
  })
  return out
}

/** the classes of a placeholder that draws no ink: a space's (`\\\\`'s among them), one of no width's (\\newline's) */
const INKLESS_CLASSES = new Set(['space', 'zero'])
/** whether a piece classesOf reads is a forced break, as it is stated: the source reader's statement on a source unit's piece
 *  (forcedBreak), or, on an ink unit's piece made of a unit's content (locate/ink.ts flatOf, ink-units.ts's copies for an echo),
 *  its element's kind, `break`, the instrument's reading of that statement */
const statedBreak = (p: PieceIn): boolean => forcedBreak(p) || (p as { kind?: unknown }).kind === 'break'
/** each element's class as the layer reads its source (phClassProven, its symbol phClass2's; texToText2, its copy text; a
 *  symbol's drawn text and raise; a footnote's mark): what the part states of it, by piece id; and what the rest of the rules
 *  read of its source (sourceFactsOf), `colours` the unit's colour pieces' fills by index */
export function classesOf(
  pieces: readonly PieceIn[],
  colours: ReadonlyMap<number, number> | null = null,
  texts: ReadonlyMap<string | undefined, string> | null = null,
  told: ReadonlyMap<string | undefined, string> | null = null,
  inkless: ReadonlySet<string | undefined> | null = null,
): [string, PieceClass][] {
  const out: [string, PieceClass][] = []
  const first = new Map<string, string>()
  const shown = urlsShown(pieces)
  // (a face switch first in a bare group is the group's face, no element: no class of its own, switchesOf)
  const switched = switchedOf(pieces)
  pieces.forEach((p, k) => {
    if (switched.has(k)) return
    // (a nested unit: its mark a footnote mark's)
    if (p.t === 'nested') {
      out.push([String(k), { cls: 'num', copy: texToText2('\\footnotemark') || '', mark: true, nested: true }])
      return
    }
    if (p.t !== 'ph') return
    const src = unicodeOf(p.src)
    // (the placeholder's class: phClassProven, a symbol that is no text symbol a formula; its
    // drawing as a symbol, `sym`, where phClass2 reads it as one: the tokens' class, cls2)
    // (a forced break sets no ink: one whose source reads as a class that draws, a paper's row-ending macro the reader states a
    // break inside a grid cell (read as the paper's macro, umacro), is read as `\\\\` is; one whose source reads as none (`\\\\`
    // space, \\newline zero) as its source)
    const as = statedBreak(p) && !INKLESS_CLASSES.has(phClassProven(src).cls) ? '\\\\' : src
    // (a command the paper defines whose spelling the class table reads as drawing no ink (`zero`, `space`), which the marking
    // asks TeX about (marks.ts classOf `macro`: ownNoInk, or a paper's macro of the table's spelling): the paper's macro its
    // definition makes it, a class drawn from its ink (`umacro`, as a command no table knows), unless TeX answered that it sets
    // none (`inkless`, the marking's), where the table's class stands as before (PDF-READER §18.122)
    // (a run read off the ink that holds a glyph with no reading (locate/ink-units.ts wordsOf: U+FFFD): its ink alone says what
    // it is, so no symbol is drawn for it, and its copy text passes over that glyph)
    const unread = src.includes('\uFFFD')
    const table = unread ? { cls: 'other' } : phClassProven(as)
    const c =
        INKLESS_CLASSES.has(table.cls) && ownReading(p) !== undefined && classOf(p) === 'macro' && !inkless?.has(p.src)
          ? { cls: 'umacro', unknown: true as const }
          : table,
      copy = (copyOf(as) || '').replaceAll('\uFFFD', '')
    const x: PieceClass = { cls: c.cls, ...(c.unknown ? { unknown: true } : {}), ...(copy ? { copy } : {}) }
    if (!unread && phClass2(as).cls === 'symbol') {
      const own = symbolText(as)
      x.sym =
        own !== null
          ? [own]
          : [
              copy.replace(/^\^\(?|\)$/g, ''),
              ...(/^\$?\^/.test(as.replace(/^\$/, '')) || /^\^/.test(copy) ? ([true] as const) : ([] as const)),
            ]
    }
    if (/^\\footnotemark/.test(as)) x.mark = true
    if (isTie(p)) x.tie = true
    // (a text piece, TeX setting its characters as written: a code or URL mark, a plain-text source; no formula)
    if (textPieceOf(as)) x.literal = true
    // (a text macro's text, the marking's probe's: what TeX sets for it (the marks file's `texts`), which the typesetter draws it
    // as where the macro's glyphs are the unit's text (no points of its own))
    const t = (c.cls === 'macro' || c.cls === 'umacro') && texts ? (texts.get(p.src) ?? texts.get(src)) : undefined
    if (typeof t === 'string' && /\S/.test(t)) x.text = t
    // (the text TeX set for it where the document uses it, every glyph stated as itself: the loop's first pass's ask)
    const said = (c.cls === 'macro' || c.cls === 'umacro') && told ? (told.get(p.src) ?? told.get(src)) : undefined
    if (typeof said === 'string' && /\S/.test(said)) x.told = said
    Object.assign(x, sourceFactsOf(src, k, first, colours, statedBreak(p), statedGlue(p)))
    // (two such runs of one source may be two signs)
    if (unread) delete x.same
    // (a piece that sets a URL \urldef stored: the \url piece's class and copy, a text piece, a URL)
    if (shown.has(k)) {
      const u = unicodeOf(pieces[shown.get(k)!]!.src),
        uc = phClassProven(u),
        copy = copyOf(u) || ''
      for (const f of ['unknown', 'text', 'sym'] as const satisfies readonly (keyof PieceClass)[]) delete x[f]
      Object.assign(x, { cls: uc.cls, ...(copy ? { copy } : {}), literal: true, url: true })
    }
    out.push([String(k), x])
  })
  return out
}

/** the piece of each `.p` glyph (and rule): the innermost placeholder point `p<u>.<k>a` of its unit open before it, else the last
 *  one opened on its page, by the glyphs' (or boxes') counts the points carry. A unit's start point closes
 *  every point of its own opened before it: a head piece's (marks/marks.ts \\axthpk), whose ink ends where the unit's text begins.
 *  `open` the points open at the page's start, by unit (the pages before's, read in order: the caller's, carried): TeX's
 *  stream runs on across a page break, and a point opened and not closed on one page is open on the next. marks/marks.ts sets a
 *  placeholder's opening point before the glue in front of it, so a line TeX breaks there that ends a page leaves the point at
 *  that page's end and the piece's glyphs on the next; and a piece TeX breaks over the page break has glyphs on both */
function piecesByPoints(
  points: readonly InkPoint[],
  count: number,
  groupAt: (j: number) => string | null | undefined,
  by: 'glyph' | 'box',
  open: Map<number, number[]> = new Map(),
): Int32Array {
  const out = new Int32Array(count).fill(-1)
  const last = new Map<number, number>()
  let q = 0
  for (let j = 0; j <= count; j++) {
    while (q < points.length && points[q]![by] <= j) {
      const m = /^[pn](\d+)\.(\d+)([ab])$/.exec(points[q]!.name),
        s = START_POINT.exec(points[q]!.name)
      if (s) open.delete(Number(s[1]))
      if (m) {
        const u = Number(m[1]),
          k = Number(m[2])
        const st = open.get(u) ?? []
        if (m[3] === 'a') {
          st.push(k)
          open.set(u, st)
          last.set(u, k)
        } else {
          const x = st.lastIndexOf(k)
          if (x >= 0) st.splice(x, 1)
        }
      }
      q++
    }
    if (j === count) break
    const g = groupAt(j)
    if (!g || !g.endsWith('.p')) continue
    const u = Number(/^u(\d+)/.exec(g)?.[1])
    const st = open.get(u)
    out[j] = st?.length ? st.at(-1)! : (last.get(u) ?? -1)
  }
  return out
}

/** a text as a lead is spelled by its glyphs, so that a text and the glyphs that set it read alike: NFKC, in
 *  lower case, white space out. Case aside: faked small capitals set the source's lowercase letters as capitals, which the
 *  page's text reads as such (2608.06701v1's \\textsc{LivePlan} "LIVEPLAN") */
const leadNorm = (t: string): string => t.normalize('NFKC').toLowerCase().replace(/\s/gu, '')
/** a unit's lead as own/own.ts reads it (leadText): its pieces of ink before its first text, up to a footnote's call or a
 *  piece with a point of its own, each with the text the probe showed it sets (a text symbol's, its character); null where one's
 *  text is not known. Its macros alone, in order: own/own.ts gives a text symbol's glyphs the unit's text */
function leadParts(
  u: { pieces?: readonly SrcPiece[] } | undefined,
  id: number,
  texts: ReadonlyMap<string | undefined, string> | null,
  names: ReadonlySet<string>,
): { k: number; text: string }[] | null {
  const parts: { k: number; text: string }[] = []
  const pieces = u?.pieces ?? []
  for (let k = 0; k < pieces.length; k++) {
    const piece = pieces[k]!
    if (piece?.t === 'text') {
      if (/\S/.test(typeof piece.s === 'string' ? piece.s : '')) break
      continue
    }
    const c = classOf(piece)
    if (!c) continue
    if (c === 'footnote' || names.has(`p${id}.${k}a`) || names.has(`p${id}.${k}b`)) break
    const sym = symbolText(piece.src),
      t = texts?.get(piece.src) ?? sym
    if (typeof t !== 'string') return null
    if (sym === null && leadNorm(t)) parts.push({ k, text: leadNorm(t) })
  }
  return parts
}
/**
 * The piece of each of a page's glyphs its group names `.p` (the ownership's `row`, by glyph): by the points (piecesByPoints);
 * and where no point of its unit opened before it, a lead's (own/own.ts's: a cell that opens with a paper's macro, where no
 * mark goes, 1810.04805v2's `\\bertbase (Single)`; its ink TeX set right before the start point, claimed by the text the probe
 * showed the macro sets): its lead's pieces (leadParts) by their texts, nearest the start first, each glyph read against the
 * text from its end (marks.ts leadStep), case aside. Only where the texts spell
 * the unit's whole run of such glyphs on the page, exactly as own/own.ts claimed it; else none. `open` the points open
 * at the page's start (piecesByPoints'), the pages read in order with one map
 */
export function glyphPiecesOf(
  pg: { points: readonly InkPoint[]; glyphs: readonly { u?: string }[] },
  row: readonly (string | null | undefined)[],
  {
    units = [],
    texts = null,
    names = new Set(),
    open = new Map(),
  }: {
    units?: readonly { pieces?: readonly SrcPiece[] }[]
    texts?: ReadonlyMap<string | undefined, string> | null
    names?: ReadonlySet<string>
    open?: Map<number, number[]>
  } = {},
): Int32Array {
  const out = piecesByPoints(pg.points, pg.glyphs.length, (j) => row[j], 'glyph', open)
  const runs = new Map<number, number[]>()
  for (let j = 0; j < pg.glyphs.length; j++) {
    const m = out[j]! < 0 ? /^u(\d+)\.p$/.exec(row[j] ?? '') : null
    if (m) (runs.get(Number(m[1])) ?? runs.set(Number(m[1]), []).get(Number(m[1]))!).push(j)
  }
  for (const [u, run] of runs) {
    const parts = leadParts(units[u], u, texts, names)
    if (!parts?.length) continue
    const got = new Map<number, number>()
    let n = run.length - 1
    for (let q = parts.length - 1; q >= 0; q--) {
      const { k, text } = parts[q]!
      let end = text.length
      while (n >= 0 && end > 0) {
        const e = leadStep(text, end, leadNorm(pg.glyphs[run[n]!]?.u ?? ''))
        if (e < 0) break
        got.set(run[n--]!, k)
        end = e
      }
      if (end !== 0) {
        got.clear()
        break
      }
    }
    // (the texts spell the whole run, as own/own.ts claimed it, or the run is not the lead's: none of it a piece's)
    if (got.size && n < 0) for (const [j, k] of got) out[j] = k
  }
  // (and the glyphs own/own.ts claims `.p` after the unit's end point, a footnote's call TeX gave no mark after its last word:
  // the call's, where the unit's tail holds that one piece of a class, of no point of its own. Past the end point no piece before
  // the last text set anything, so not the last one opened on the page either, which the points gave them (2610.35877v1 p1's
  // abstract: its "1" its piece 15's, closed long before))
  const ends = new Map<number, number>()
  for (const pt of pg.points) {
    const e = END_POINT.exec(pt.name)
    if (e) ends.set(Number(e[1]), pt.glyph)
  }
  for (let j = 0; j < pg.glyphs.length; j++) {
    const m = /^u(\d+)\.p$/.exec(row[j] ?? '')
    const u = m ? Number(m[1]) : -1
    if (u < 0 || !((ends.get(u) ?? Infinity) <= j)) continue
    const pieces = units[u]?.pieces ?? []
    const last = pieces.findLastIndex((q) => q.t === 'text' && /\S/.test(typeof q.s === 'string' ? q.s : ''))
    const tails = pieces.map((q, k): [SrcPiece, number] => [q, k]).filter(([q, k]) => k > last && classOf(q) !== null)
    const [q, k] = tails.length === 1 ? tails[0]! : []
    if (
      q?.t === 'ph' &&
      classOf(q) === 'footnote' &&
      !names.has(`n${u}.${k}a`) &&
      !names.has(`n${u}.${k}b`) &&
      !names.has(`p${u}.${k}a`)
    )
      out[j] = k!
  }
  return out
}

/**
 * Each element's places in B's stream, from the marked compile's points (Instrument `places`): a placeholder's two points
 * `p<u>.<k>a` and `p<u>.<k>b` (u the unit's index, k its piece's); a paper's macro at a unit's head, its point \\axthpk's before
 * the unit's start point, its span ending at the start point or at the next such point of the unit, whichever stands first on
 * the page; one after the unit's end, its point \\axttg's `p<u>.<k>g` after the group it stands in, its span beginning at the
 * unit's end point before it and holding whatever TeX set between, so that no glyph there states it set none. A span of these
 * two with no glyph but a painted box between (an icon the macro set) is not stated. `pages` each with its `points` ({ name,
 * glyph, box }), `count` the units'
 */
export function placesOf(
  pages: readonly { points: readonly InkPoint[] }[],
  count: number,
): NonNullable<Instrument['places']> {
  const places: NonNullable<Instrument['places']> = []
  pages.forEach((pg, i) => {
    const pts = pg.points
    // (each unit's start and end point on the page, and the names set there, by index)
    const startAt = new Map<number, number>(),
      endAt = new Map<number, number>(),
      names = new Set(pts.map((x) => x.name))
    pts.forEach((pt, q) => {
      const s = START_POINT.exec(pt.name),
        e = END_POINT.exec(pt.name)
      if (s) startAt.set(Number(s[1]), q)
      if (e) endAt.set(Number(e[1]), q)
    })
    pts.forEach((pt, q) => {
      const m = /^p(\d+)\.(\d+)([abg])$/.exec(pt.name)
      const u = m ? Number(m[1]) : -1
      if (!m || u >= count) return
      if (m[3] === 'g') {
        const e = endAt.get(u) ?? -1
        // (no glyph between but a painted box, an image the macro set: not stated, TeX set something)
        if (e >= 0 && e < q && !(pt.glyph === pts[e]!.glyph && (pt.box ?? 0) !== (pts[e]!.box ?? 0)))
          places.push(
            { unit: u, piece: m[2]!, page: i + 1, glyph: pts[e]!.glyph, end: false },
            { unit: u, piece: m[2]!, page: i + 1, glyph: pt.glyph, end: true },
          )
        return
      }
      places.push({ unit: u, piece: m[2]!, page: i + 1, glyph: pt.glyph, end: m[3] === 'b' })
      // (a point of its own before the start: a head piece's, closed by the start or by the next head piece's opening)
      const r = startAt.get(u) ?? -1
      if (m[3] !== 'a' || r <= q || names.has(`p${u}.${m[2]}b`)) return
      const own = `p${u}.`
      let n = q + 1
      while (n < r && !(pts[n]!.name.startsWith(own) && pts[n]!.name.endsWith('a'))) n++
      if (pts[n]!.glyph === pt.glyph && (pts[n]!.box ?? 0) !== (pt.box ?? 0)) return
      places.push({ unit: u, piece: m[2]!, page: i + 1, glyph: pts[n]!.glyph, end: true })
    })
  })
  return places
}

/** the commands a paper's files define (source/arg-roles.ts paperOf over its TeX files, the source reader's own reading: \\newcommand's
 *  and \\def's families, \\let, …), or null where its files are not given */
export function ownCommandsOf(paper: InstrumentPaper): { has(name: string): boolean } | null {
  const main = paper.meta?.main
  return paper.fsys && main ? paperOf(texFilesOf(paper.fsys, main)).own : null
}

/** The pieces whose span the instrument states empty, TeX setting no ink for them where they stand, by unit index and piece
 *  id: a paper's macro the marking's probe said sets none (its `inkless`, to which the marking gives no point); and an element
 *  the marking reads as setting no ink by TeX's own tables, to which it gives no mark (marks.ts classOf null: one of TeX's and
 *  LaTeX's control words that set none, INVISIBLE: `\\index`, `\\color`, `\\label`, a skip, a .bbl's \\newblock, \\ttfamily,
 *  \\sloppy; or one the role table proves can set no letters, source/arg-roles.ts textless: a register's or a length's setting),
 *  whose places therefore no compile states, whatever class the element carries: one classification for both readers. Where
 *  its class is one the reading draws from its ink (locate/work.ts INKED_CLASSES: an `\\index{…}` or a `\\color[HTML]{…}` the
 *  class table reads as `other`, a text macro), stated empty it is drawn as nothing, proven (El.text ''); stated nothing, the
 *  typesetter left its unit unproven (an inked element of no found ink and no text: lay/read.ts), the original's: every
 *  BibTeX entry English, every paragraph holding an index entry. Of the marking's null, not an alignment's tab, a stray brace,
 *  a parameter or a script mark (STRUCTURE): a table's rows read as prose would then be laid as prose over a table, and a
 *  script mark in text sets a formula; nor a forced break (a space's class, which states its own kind). A class that draws no
 *  ink (a space, `zero`) reads no such statement: those are left out. The marking reads the name by its spelling: a command
 *  the paper defines (`own`, ownCommandsOf: `\\renewcommand{\\index}[1]{\\textdagger}`, its call still a placeholder) is read by
 *  its definition, which may set ink the paragraph's text range then holds, erased with the text and drawn by nothing were it
 *  stated empty; none such is stated, and with `own` not given none of this reading is made. (The text macro of the marking's
 *  null, the statement made before this one, is kept as it was: a class's own `\\newblock` is defined in the paper's files of
 *  many papers and sets no ink; telling which definition sets ink is the definition's reading, not this one's.) `units` the
 *  source units, `classes` each unit's classesOf by piece id, `own` the commands the paper defines */
export function inklessPieces(
  units: readonly Unit[],
  {
    classes,
    inkless = null,
    own = null,
  }: { classes: ClassesBy; inkless?: readonly string[] | null; own?: { has(name: string): boolean } | null },
): PieceRef[] {
  const noInk: ReadonlySet<string | undefined> = new Set(inkless ?? [])
  const out: PieceRef[] = []
  // biome-ignore lint/suspicious/useIterableCallbackReturn: a concise arrow, the inner forEach's value, which no one reads
  units.forEach((u, i) =>
    (u?.pieces ?? []).forEach((p, k) => {
      if (p.t !== 'ph') return
      const marked = classOf(p),
        cls = classes[i]?.get(String(k))?.cls
      // (the marking's reading of no ink, as classOf reads it: its source alone, its spelling. It holds only for a command the
      // paper does not define: one the paper defines (`own`) is read by its definition, which the spelling does not tell, so
      // its statement is not made. With `own` unknown, none of this reading is made)
      const cmd = /^\\([A-Za-z@]+)/.exec(p.src ?? '')?.[1]
      const noInkRead =
        marked === null &&
        own !== null &&
        !(cmd !== undefined && own.has(cmd)) &&
        (INVISIBLE.test(p.src ?? '') || textless(p.src ?? ''))
      if (
        (marked === 'macro' && noInk.has(p.src)) ||
        (marked === null && (cls === 'macro' || cls === 'umacro')) ||
        (noInkRead && cls !== undefined && INKED_CLASSES.has(cls))
      )
        out.push({ unit: i, piece: String(k) })
    }),
  )
  return out
}

/** a piece's own point: a placeholder's opening and closing (`p<u>.<k>a`, `b`; a footnote's call's `n…`; a head macro's \\axthpk
 *  opening), a trailing macro's point after its group (`g`) */
const OWN_POINT = /^[pn](\d+)\.(\d+)([abg])$/
/** pageInk's kind of an image's box (ink.ts, own/own.ts IMAGE_BOX): a piece's ink where TeX painted it with the piece */
const IMAGE_BOX = -3
/** a glyph that is ink: a character TeX set, no blank and no space */
const inked = (g: InkGlyph | undefined): boolean => /\S/.test(g?.u ?? '') && !g?.blank
/** a glyph TeX painted, whatever its Unicode: a character it set (`inked`), or ink by the locate's own reading of a glyph
 *  (locate/lines.ts isInk: its outline, else its advance and its font's band; a form's by its Unicode, whose .notdef box PDF.js
 *  never draws). pageInk's `blank` reads the Unicode alone: a symbol font's mark mapped to a space and a Type 3 glyph of no
 *  Unicode paint ink all the same, and read as none a piece's bounds would state it set nothing, its mark erased with its unit
 *  (the review's case on #668). What `boundedEmpty` states empty holds no glyph so painted */
const painted = (g: InkGlyph | undefined): boolean =>
  inked(g) ||
  (!!g && isInk({ u: g.u ?? '', form: !!g.form, ix0: g.ix0 ?? 0, ix1: g.ix1 ?? 0, top: g.top, bottom: g.bottom }))
/**
 * The pieces TeX's points prove set nothing of their own, as Instrument `empty` pieces. TeX's points
 * bound what TeX set: every piece of a unit lies between the two nearest points TeX shipped around it in the unit's source
 * order, the points of the pieces before and after it (OWN_POINT), the unit's start point before the piece patch sets it before
 * (source/latex-front.ts startOf) and its end point after its last text; where the unit has none on a side (a head piece before its
 * first, a tail piece after its last), the page's stream's nearest, of whatever it is the point. A piece with no closing point
 * of its own (none, or its opening one alone, which is then its lower) whose two hold between them in B's stream no glyph and
 * no painted box, and no text of the unit's between them in its source, set nothing (nor did any piece between them): 2402.10294v1's ACM references, whose `\\urldef\\tempurl` after `\\showISBNx`, a macro that may read
 * ahead, the marking gives no point, between the end point and `\\showDOI`'s opening one, where nothing stands wherever TeX
 * broke the line before the DOI; a `\\endgroup` after the last word, the next unit's start point next. Where the lower of the
 * two is the opening point of a piece TeX gave no closing one, and everything between them is that piece's by the ownership,
 * what the pieces after it set is in that piece's ink. A piece of its own opening point alone is bounded by it as by any
 * point, and, its unit's text next in the source, by that text's first glyph: nothing at all between the two (no glyph of its
 * own, of the unit's text or of another's, no painted box), TeX set none for it (a paper's macro that sets nothing for its
 * argument, 2608.29558v2's `\\delete{…}` before the text TeX resumes its paragraph with after a display). A nested unit's mark
 * (a footnote's call) is bounded as a placeholder is, by its own two points too, which no `places` states, and stated only
 * where no ink stands between its bounds at all: a call is drawn from its own ink, which is never in another piece's (a
 * macro's glyphs and the call's raised digit after an opening point alone read as that piece's ink). The points decide it,
 * never the line beside the unit's mark, which line breaking decides: read by that line, 19 of 2402.10294v1's 86 references
 * were English where its DOI began mid-line. A unit whose points TeX set more than once is not read. `pages` the adapter's
 * (glyphs, boxes, points), `owners` the instrument's glyphs' and boxes' owners by page
 */
export function boundedEmpty(
  pages: readonly InkPage[],
  units: readonly Unit[],
  { glyphs = [], boxes = [] }: { glyphs?: readonly Owners[]; boxes?: readonly Owners[] } = {},
): PieceRef[] {
  // (every unit's point by name, [page, index among the page's points]; the units whose points TeX set more than once)
  const at = new Map<string, At>(),
    twice = new Set<number>()
  // biome-ignore lint/suspicious/useIterableCallbackReturn: a concise arrow, the inner forEach's value, which no one reads
  pages.forEach((pg, p) =>
    (pg.points ?? []).forEach((pt, q) => {
      const m = START_POINT.exec(pt.name) ?? END_POINT.exec(pt.name) ?? OWN_POINT.exec(pt.name)
      if (!m) return
      if (at.has(pt.name)) twice.add(Number(m[1]))
      at.set(pt.name, [p, q])
    }),
  )
  /** a point's place in B's stream: its page, the glyphs and the boxes shown before it there */
  const placeOf = ([p, q]: At): StreamAt => [p, pages[p]!.points[q]!.glyph, pages[p]!.points[q]!.box ?? 0]
  const before = (x: StreamAt, y: StreamAt) => x[0] < y[0] || (x[0] === y[0] && x[1] < y[1])
  /** the stream's point after one, and before one, over pages */
  const next = ([p, q]: At): At | null => {
    if (q + 1 < pages[p]!.points.length) return [p, q + 1]
    for (let i = p + 1; i < pages.length; i++) if (pages[i]!.points?.length) return [i, 0]
    return null
  }
  const prev = ([p, q]: At): At | null => {
    if (q > 0) return [p, q - 1]
    for (let i = p - 1; i >= 0; i--) if (pages[i]!.points?.length) return [i, pages[i]!.points.length - 1]
    return null
  }
  const opened = (O: Owners | undefined, j: number, u: number, opener: number | null) =>
    opener !== null && O?.unit[j] === u && O.role[j] === ROLE.element && O.piece[j] === opener
  /** whether B's stream from `lo` to `hi` holds a glyph TeX painted (`painted`, whatever its Unicode) or a painted box but `opener`'s, the piece whose opening point
   *  `lo` is (its element's, by the ownership). Another unit's is not passed over: the ownership may have given it the piece's
   *  ink (2608.06701v1 p6's run-in heading `Comparison Against \\sage`, its "SAGE" the next paragraph's label) */
  const holds = (u: number, lo: StreamAt, hi: StreamAt, opener: number | null) => {
    for (let p = lo[0]; p <= hi[0]; p++) {
      const pg = pages[p]!
      const g0 = p === lo[0] ? lo[1] : 0,
        g1 = p === hi[0] ? hi[1] : pg.glyphs.length
      for (let j = g0; j < g1; j++) if (painted(pg.glyphs[j]) && !opened(glyphs[p], j, u, opener)) return true
      const b0 = p === lo[0] ? lo[2] : 0,
        b1 = p === hi[0] ? hi[2] : (pg.boxes?.length ?? 0) / 4
      for (let j = b0; j < b1; j++) if (!opened(boxes[p], j, u, opener)) return true
    }
    return false
  }
  /** after an opening point TeX gave no closing one, where the ink the ownership gives its piece ends: the place of the first glyph
   *  past it that is no glyph of that piece's, where that glyph is the unit's text and begins the text piece next in the source
   *  (TeX sets a text's characters as written: what the pieces between set lies before it); null else */
  const textAfter = (u: number, lo: StreamAt, opener: number | null, piece: SrcPiece): StreamAt | null => {
    const want = (typeof piece.s === 'string' ? piece.s : '').normalize('NFKC').replace(/\s/gu, '')
    for (let p = lo[0]; p < pages.length; p++) {
      const pg = pages[p]!
      for (let j = p === lo[0] ? lo[1] : 0; j < pg.glyphs.length; j++) {
        if (!painted(pg.glyphs[j]) || opened(glyphs[p], j, u, opener)) continue
        const t = (pg.glyphs[j]!.u ?? '').normalize('NFKC').replace(/\s/gu, '')
        const O = glyphs[p]
        return O?.unit[j] === u && O.role[j] === ROLE.text && t && want.startsWith(t)
          ? [p, j, pg.boxAt?.[j] ?? (p === lo[0] ? lo[2] : 0)]
          : null
      }
    }
    return null
  }
  const real = (q: SrcPiece | undefined) => q?.t === 'text' && /\S/.test(typeof q.s === 'string' ? q.s : '')
  const out: PieceRef[] = []
  units.forEach((unit, u) => {
    const P = unit?.pieces ?? []
    if (!P.length || twice.has(u)) return
    const S = at.get(`${u}s`) ?? at.get(`h${u}s`) ?? at.get(`t${u}s`) ?? null
    const E = at.get(`${u}e`) ?? at.get(`h${u}e`) ?? at.get(`t${u}e`) ?? null
    const own = (k: number) => {
      const a = at.get(`p${u}.${k}a`) ?? at.get(`n${u}.${k}a`) ?? null,
        b = at.get(`p${u}.${k}b`) ?? at.get(`n${u}.${k}b`) ?? null,
        g = at.get(`p${u}.${k}g`) ?? null
      return a || b || g ? { a, b, g } : null
    }
    // (the start point's piece as patch finds it, over the source's text as patch writes it)
    const start = S
      ? startOf(
          P.map((q) => (q.t === 'text' && q.src !== undefined ? { ...q, s: q.src } : q)),
          unit?.kind === 'cell',
        )[0]
      : -1
    const last = P.findLastIndex(real)
    const seen = new Map<string, boolean>()
    P.forEach((piece, k) => {
      // (a piece's own two points bound it already (placesOf), as a trailing macro's point after its group does with the end point;
      // one with its opening point alone is bounded by it and the next, or the text after it. A nested unit's mark is read here
      // by its own two points too: no `places` states a call's)
      const mine = own(k)
      const call = piece.t === 'nested'
      if ((piece.t !== 'ph' && !call) || (mine && ((mine.a && mine.b && !call) || mine.g))) return
      const alone = !!mine?.a && !mine.b
      // (the nearest point before it: a piece's (its closing, else its opening one, whose piece's ink then runs on), the start
      // point where the walk passes it, the end point after the last text; none of the unit's, the stream's; text first, or a
      // trailing macro's point after its group alone (which may stand after this piece), no bound)
      let lo: At | 'stream' | null = mine?.a ?? null,
        hi: At | 'stream' | null = mine?.b ?? null,
        opener: number | null = null
      if (!lo)
        for (let j = k - 1; ; j--) {
          if (S && k >= start && j === start - 1) {
            lo = S
            break
          }
          if (E && k > last && j === last) {
            lo = E
            break
          }
          if (j < 0) {
            lo = 'stream'
            break
          }
          const o = own(j)
          if (o) {
            lo = o.b ?? o.a
            if (!o.b && o.a) opener = j
            break
          }
          if (real(P[j])) break
        }
      if (!lo) return
      // (a call after an opener's point: its raised ink may stand in that piece's, which the ownership gave it: unknown)
      if (call && opener !== null) return
      // (the nearest after it; after an opener, its own opening point alone or an earlier piece's, text first is bounded by its
      // first glyph (textAfter): `\\DOIprefix\\doi{…}.`, the prefix's opening point alone and its ink to the stop, the DOI's in
      // it; `\\delete{…} By …`, nothing between its point and the text's first glyph, nothing passed over)
      let text: SrcPiece | null = null
      if (!hi)
        for (let j = k + 1; ; j++) {
          if (S && k < start && j === start) {
            hi = S
            break
          }
          if (j >= P.length) {
            hi = 'stream'
            break
          }
          const o = own(j)
          if (o) {
            hi = o.a ?? o.b
            break
          }
          if (real(P[j])) {
            if (opener !== null || alone) text = P[j]!
            break
          }
        }
      if ((!hi && !text) || (lo === 'stream' && hi === 'stream')) return
      if (lo === 'stream') lo = prev(hi as At)
      if (hi === 'stream') hi = next(lo!)
      if (!lo || (!hi && !text)) return
      const from = placeOf(lo),
        to = text ? textAfter(u, from, opener, text) : placeOf(hi!)
      if (!to || before(to, from)) return
      // (the pieces of one interval read it once)
      const key = `${from}|${to}|${opener}`
      if (!seen.has(key)) seen.set(key, holds(u, from, to, opener))
      if (!seen.get(key)) out.push({ unit: u, piece: String(k) })
    })
  })
  return out
}

/** a body's or a float's bracket (own/stream.ts BRACKET): it bounds no piece's ink, which may run on across a column's end; nor
 *  does a point one reader reads alone (own/stream.ts READ_ALONE) */
const BRACKET_POINT = /^[bf][se]\d+$/
/** a text as its glyphs spell it: NFKC, case aside (TeX may set it in capitals, \MakeUppercase or faked small capitals, which the
 *  probe's box does not: own/own.ts's and glyphPiecesOf's lead reading, leadNorm), white space out */
const spelled = (t: string | undefined): string => (t ?? '').normalize('NFKC').toLowerCase().replace(/\s/gu, '')
/** the hyphen TeX sets of itself where it breaks a word at a line's end: its font's hyphen character, as a PDF's fonts map it (the
 *  hyphen-minus, the soft hyphen, the hyphen) */
const HYPHEN = /[-\u00ad\u2010]/gu
/** what the readings of a piece's ink below share: each unit's and piece's point by name ([page, index]) and the units whose points
 *  TeX set more than once; each page's regions (own/stream.ts regionsOf); the last glyph the ownership gave each unit's element (by
 *  `${unit}|${piece}`); what TeX states a piece sets (`setting`: a text symbol's character, the unit's text; the probe's text of a
 *  paper's macro, a literal piece's characters, the element's), a place to read from (`placeAt`: its page, its glyph, the first
 *  point index past it, its region) and the glyph a reading from it stops at (`stopOf`: the stream's next point but a body's or a
 *  float's bracket and the unit's own end point) */
function pieceReading(
  pages: readonly InkPage[],
  { glyphs = [], classes = [] }: { glyphs?: readonly Owners[]; classes?: ClassesBy } = {},
) {
  const at = new Map<string, At>(),
    twice = new Set<number>()
  // biome-ignore lint/suspicious/useIterableCallbackReturn: a concise arrow, the inner forEach's value, which no one reads
  pages.forEach((pg, p) =>
    (pg.points ?? []).forEach((pt, q) => {
      const m = START_POINT.exec(pt.name) ?? END_POINT.exec(pt.name) ?? OWN_POINT.exec(pt.name)
      if (!m) return
      if (at.has(pt.name)) twice.add(Number(m[1]))
      at.set(pt.name, [p, q])
    }),
  )
  const regions = new Map<number, ReturnType<typeof regionsOf>>()
  const regionOf = (p: number) =>
    regions.get(p) ??
    regions
      .set(
        p,
        regionsOf({
          glyphs: { n: pages[p]!.glyphs.length },
          boxes: pages[p]!.boxes ?? [],
          points: pages[p]!.points ?? [],
        }),
      )
      .get(p)!
  const lastOwned = new Map<string, At>()
  glyphs.forEach((O, p) => {
    for (let j = 0; j < (O?.unit.length ?? 0); j++)
      if (O.unit[j]! >= 0 && O.role[j] === ROLE.element && O.piece[j]! >= 0)
        lastOwned.set(`${O.unit[j]}|${O.piece[j]}`, [p, j])
  })
  const setting = (u: number, k: number, piece: SrcPiece): { want: string; role: Role } | null => {
    const sym = piece.t === 'ph' ? symbolText(piece.src) : null
    if (sym !== null) return { want: spelled(sym), role: ROLE.text }
    const c = classes[u]?.get(String(k))
    const t =
      (c?.cls === 'macro' || c?.cls === 'umacro') && typeof c.text === 'string'
        ? c.text
        : (c?.literal || c?.url) && c.copy
          ? c.copy
          : ''
    return spelled(t) ? { want: spelled(t), role: ROLE.element } : null
  }
  const placeAt = ([p, q]: At): ReadAt => ({ p, g: pages[p]!.points[q]!.glyph, q: q + 1, r: regionOf(p).at[q] })
  const stopOf = (u: number, from: ReadAt): number => {
    const pts = pages[from.p]!.points ?? []
    for (let x = from.q; x < pts.length; x++) {
      const name = pts[x]!.name,
        e = END_POINT.exec(name)
      if (!BRACKET_POINT.test(name) && !READ_ALONE.test(name) && !(e && Number(e[1]) === u)) return pts[x]!.glyph
    }
    return pages[from.p]!.glyphs.length
  }
  return { at, twice, regionOf, lastOwned, setting, placeAt, stopOf }
}
/** the glyphs of `pages` from `from` (pieceReading's place) up to `stop` in its region that spell `want` from the first, character
 *  for character (spelled, a blank glyph passed over), each one `mine` allows; null where they do not */
function spelledRun(
  pages: readonly InkPage[],
  regionOf: (p: number) => ReturnType<typeof regionsOf>,
  from: ReadAt,
  stop: number,
  want: string,
  mine: (p: number, j: number) => boolean,
): number[] | null {
  const pg = pages[from.p]!,
    R = regionOf(from.p),
    got: number[] = []
  let n = 0
  for (let j = from.g; j < stop && n < want.length; j++) {
    if (R.glyph[j] !== from.r || !inked(pg.glyphs[j])) continue
    const t = spelled(pg.glyphs[j]!.u)
    if (!mine(from.p, j) || !t || !want.startsWith(t, n)) return null
    got.push(j)
    n += t.length
  }
  return n === want.length ? got : null
}
/**
 * The ink TeX set for a unit's tail pieces past its end point. The marking sets a unit's end point after its last
 * text, so a piece of ink after that text with no closing point of its own — a paper's macro that may read ahead, its opening point
 * alone (2608.25210v2 u8's `doi:\\vldbdoi`), or a piece no mark may stand before (an e-mail after `\\\\`, which reads ahead:
 * 2610.21313v1's affiliations) — sets ink that no reading of the ownership's gives anyone (own.ts reads an opening alone to its
 * unit's next mark, which past the end point is another's), and the typesetter drew the translation over it, never erased. The
 * unit's text ends at the end point; TeX states what such a piece sets: the text its probe showed a paper's macro sets
 * (PieceClass.text), a literal piece's characters as written (its copy), a text symbol's character. The tail is read in the source's
 * order, each piece from its own opening point, else from where the piece of ink before it ended (the end point for the first): its
 * ink is the glyphs there, in that point's region, no unit's, that spell its text from the first, character for character (spelled,
 * a blank glyph passed over), before the stream's next point (any but a body's or a float's bracket); a text symbol's glyph is its
 * unit's text, as own.ts gives it. A piece the end point and its point after its group bound (\\axttg's `g`) has the glyphs between
 * them no unit's, as a closed piece has those between its two points; one its own two points bound, or the ownership gave ink, is as
 * it is; the next is read from its end. One of no text TeX states, or not so spelled, leaves the pieces after it of no point unread.
 * Returns `ink`, the claims, each { unit, piece, page (0-based), glyphs, role }; and `unfound`, the text macros of a probe's text so
 * read and not found, their own points bounding none ({ unit, piece }): their glyphs, past the end point, are no text of their
 * unit's, which the probe's text says (PieceClass.text: drawn as the unit's text, the typesetter's `textOnly`). `pages` the
 * adapter's, `units` the source units, `glyphs` the owners by page, `classes` each unit's classesOf by piece id, `inkless`
 * the macros TeX said set no ink
 */
export function tailInkOf(
  pages: readonly InkPage[],
  units: readonly Unit[],
  {
    glyphs = [],
    classes = [],
    inkless = null,
  }: { glyphs?: readonly Owners[]; classes?: ClassesBy; inkless?: readonly string[] | null } = {},
): { ink: InkClaim[]; unfound: PieceRef[] } {
  const { at, twice, regionOf, lastOwned, setting, placeAt, stopOf } = pieceReading(pages, { glyphs, classes })
  const noInk: ReadonlySet<string | undefined> = new Set(inkless ?? [])
  const claimed = new Set<string>()
  const free = (p: number, j: number) => (glyphs[p]?.unit[j] ?? -1) < 0 && !claimed.has(`${p}|${j}`)
  const real = (q: SrcPiece | undefined) => q?.t === 'text' && /\S/.test(typeof q.s === 'string' ? q.s : '')
  const read = (u: number, from: ReadAt, want: string) => spelledRun(pages, regionOf, from, stopOf(u, from), want, free)
  const ink: InkClaim[] = [],
    unfound: PieceRef[] = []
  const take = (u: number, k: number, p: number, run: number[], role: Role) => {
    for (const j of run) claimed.add(`${p}|${j}`)
    ink.push({ unit: u, piece: String(k), page: p, glyphs: run, role })
  }
  units.forEach((unit, u) => {
    const P = unit?.pieces ?? []
    const last = P.findLastIndex(real)
    const E = at.get(`${u}e`) ?? at.get(`h${u}e`) ?? at.get(`t${u}e`) ?? null
    if (last < 0 || !E || twice.has(u)) return
    let from: ReadAt | null = placeAt(E)
    for (let k = last + 1; k < P.length; k++) {
      const piece = P[k]!,
        c = classOf(piece)
      if (c === null || (c === 'macro' && noInk.has(piece.src))) continue
      const a = at.get(`p${u}.${k}a`) ?? at.get(`n${u}.${k}a`) ?? null,
        b = at.get(`p${u}.${k}b`) ?? at.get(`n${u}.${k}b`) ?? null
      const g = at.get(`p${u}.${k}g`) ?? null,
        owned = lastOwned.get(`${u}|${k}`)
      if (owned) {
        // (given ink: read on from its last glyph)
        const [p, j] = owned,
          pts = pages[p]!.points ?? []
        let q = 0
        while (q < pts.length && pts[q]!.glyph <= j) q++
        from = { p, g: j + 1, q, r: regionOf(p).glyph[j] }
        continue
      }
      if (g) {
        // (the end point and its point after its group: what the region holds between them, no unit's, its ink)
        if (g[0] === E[0] && g[1] > E[1]) {
          const pg = pages[E[0]]!,
            R = regionOf(E[0]),
            r = R.at[E[1]],
            run: number[] = []
          for (let j = pg.points[E[1]]!.glyph; j < pg.points[g[1]]!.glyph; j++)
            if (R.glyph[j] === r && inked(pg.glyphs[j]) && free(E[0], j)) run.push(j)
          if (run.length) take(u, k, E[0], run, ROLE.element)
        }
        from = placeAt(g)
        continue
      }
      if (b) {
        from = placeAt(b)
        continue
      }
      const start: ReadAt | null = a ? placeAt(a) : from,
        set = setting(u, k, piece)
      const run: number[] | null = start && set ? read(u, start, set.want) : null
      if (run) {
        take(u, k, start!.p, run, set!.role)
        from = { ...start!, g: run.at(-1)! + 1 }
        continue
      }
      from = null
      const cls = classes[u]?.get(String(k))?.cls
      if ((cls === 'macro' || cls === 'umacro') && typeof classes[u]?.get(String(k))?.text === 'string')
        unfound.push({ unit: u, piece: String(k) })
    }
  })
  return { ink, unfound }
}

/**
 * A paper's macro whose text TeX states and whose ink no reading before found, read by that text (PDF-READER §18.80, "A stated
 * text read where TeX set it"). The probe's text (PieceClass.text), else the ask's (PieceClass.told), is what TeX sets for it;
 * stated with no glyph of its own, its element was drawn as that text while what TeX set for it stayed where it was: painted
 * beside the translation where those glyphs are no unit's or its unit's element role naming no piece (a cell's row head set
 * before its start point, a caption's leading macro), or another unit's ink said twice (a run-in heading's last macro, the next
 * paragraph's label). It is read where TeX set it (`windowOf`) to the stream's next point (pieceReading's stopOf); there the first
 * run of inked glyphs in its mark's region that spells its text (spelled, a blank glyph passed over; before its unit's start
 * point, the last), a run whose every glyph another element of its unit holds (by the ownership, or by this reading before it)
 * passed over:
 * - each no unit's, or its unit's element role naming no piece: its ink (`ink`);
 * - each its unit's own text or label, or, no run there being so, its unit's own text spelling it anywhere (`ownSpells`: a
 *   title's macro whose opening point TeX set past its text; a paragraph over two pages, its macro set on the second; a word
 *   TeX broke at a line's end, its hyphen aside): as it is, its glyphs the unit's text;
 * - another's, or nothing there spelling it: no text of its (`unstated`), the text stated being one TeX did not set there.
 * The pieces of one unit set before its start point are read from the last back, each before the run found for the one after it:
 * TeX set them in the source's order, so an earlier one's glyphs are never those of a later one's that begin with its text.
 * A piece with no mark to read from stays as it is, and so does every piece of a unit whose points TeX set more than once:
 * which of its places a point names is not stated, so no reading of it is one place. `pages` the adapter's, `units` the source
 * units, `glyphs` the owners by page, `classes` each unit's classesOf by piece id, `outside` the pieces TeX set before their
 * unit's start point (outsidePieces)
 */
export function statedInkOf(
  pages: readonly InkPage[],
  units: readonly Unit[],
  {
    glyphs = [],
    classes = [],
    outside = [],
  }: { glyphs?: readonly Owners[]; classes?: ClassesBy; outside?: readonly PieceRef[] } = {},
): { ink: InkClaim[]; unstated: PieceRef[] } {
  const { at, twice, regionOf, lastOwned, placeAt, stopOf } = pieceReading(pages, { glyphs, classes })
  const before = new Set(outside.map((x) => `${x.unit}|${x.piece}`))
  const real = (q: SrcPiece | undefined) => q?.t === 'text' && /\S/.test(typeof q.s === 'string' ? q.s : '')
  /** the glyphs this reading gave a piece, `${page}|${glyph}` to [unit, piece] */
  const taken = new Map<string, [unit: number, piece: number]>()
  /** whose glyph j of page p is to unit u's piece: `free` (no unit's, or u's element role naming no piece), u's `text` or
   *  `label`, `el` (another element of u's), `other` (another unit's, or u's in another role) */
  const whose = (u: number, p: number, j: number): 'free' | 'text' | 'label' | 'el' | 'other' => {
    const O = glyphs[p],
      t = taken.get(`${p}|${j}`)
    const v = t ? t[0] : (O?.unit[j] ?? -1)
    if (v < 0) return 'free'
    if (v !== u) return 'other'
    const role = t ? ROLE.element : O!.role[j]
    if (role === ROLE.element) return (t ? t[1] : O!.piece[j]!) < 0 ? 'free' : 'el'
    return role === ROLE.text ? 'text' : role === ROLE.label ? 'label' : 'other'
  }
  /** the runs of inked glyphs of page p from g0 up to g1 that each spell `want` from its first character (spelledRun), none
   *  overlapping: in region r, or each in the region of its first glyph. In the stream's order, the first found first; or
   *  (`back`) from g1 back, the last run that ends before g1 first, then the last that ends before that one */
  const runsOf = (p: number, g0: number, g1: number, want: string, r?: number, back = false): number[][] => {
    const pg = pages[p]!,
      R = regionOf(p),
      out: number[][] = []
    for (let j = g1 - 1, end = g1; back && j >= g0; j--) {
      if ((r !== undefined && R.glyph[j] !== r) || !inked(pg.glyphs[j])) continue
      const run = spelledRun(pages, regionOf, { p, g: j, q: 0, r: r ?? R.glyph[j] }, end, want, () => true)
      if (!run) continue
      out.push(run)
      end = j
    }
    for (let j = g0; !back && j < g1; j++) {
      if ((r !== undefined && R.glyph[j] !== r) || !inked(pg.glyphs[j])) continue
      const run = spelledRun(pages, regionOf, { p, g: j, q: 0, r: r ?? R.glyph[j] }, g1, want, () => true)
      if (!run) continue
      out.push(run)
      j = run.at(-1)!
    }
    return out
  }
  /** whether unit u's own text spells `want` on any page it has ink on: its text glyphs that follow one another in the stream
   *  (an inked glyph of another's or of another role parts them), a hyphen aside on both sides, which TeX sets of itself where it
   *  breaks a word at a line's end */
  const ownSpells = (u: number, want: string): boolean => {
    const bare = want.replace(HYPHEN, '')
    return (
      bare !== '' &&
      pages.some((pg, p) => {
        if (!glyphs[p]?.unit.includes(u)) return false
        let s = ''
        pg.glyphs.forEach((g, j) => {
          if (inked(g)) s += whose(u, p, j) === 'text' ? spelled(g.u).replace(HYPHEN, '') : '\0'
        })
        return s.includes(bare)
      })
    )
  }
  const ink: InkClaim[] = [],
    unstated: PieceRef[] = []
  units.forEach((unit, u) => {
    if (twice.has(u)) return
    const P = unit?.pieces ?? []
    const S = at.get(`${u}s`) ?? at.get(`h${u}s`) ?? at.get(`t${u}s`) ?? null
    const E = at.get(`${u}e`) ?? at.get(`h${u}e`) ?? at.get(`t${u}e`) ?? null
    const last = P.findLastIndex(real)
    // (the piece the start point stands before, as patch finds it over the source's text as patch writes it: boundedEmpty's)
    const start = S
      ? startOf(
          P.map((q) => (q.t === 'text' && q.src !== undefined ? { ...q, s: q.src } : q)),
          unit?.kind === 'cell',
        )[0]
      : -1
    const own = (k: number, x: string) => at.get(`p${u}.${k}${x}`) ?? at.get(`n${u}.${k}${x}`) ?? null
    /** the nearest point of a piece from k - 1 down to lo: its closing point, its point after its group, else its opening one */
    const markBefore = (k: number, lo: number): At | null => {
      for (let j = k - 1; j >= lo; j--) {
        const X = own(j, 'b') ?? own(j, 'g') ?? own(j, 'a')
        if (X) return X
      }
      return null
    }
    /** where TeX set piece k's glyphs: [from, stop), and whether the last run there is its (before the start point) */
    const windowOf = (k: number): { from: ReadAt; stop: number; last: boolean } | null => {
      // (its own closing point, or its point after its group (\axttg): its own points bound its ink, which the ownership read
      // between them, and with none found TeX set nothing there)
      if (own(k, 'b') || own(k, 'g')) return null
      // (its opening point alone, a paper's macro that may read ahead: TeX set its glyphs from that point on, and no mark of ours
      // stands before the stream's next one)
      const X =
        own(k, 'a') ??
        (before.has(`${u}|${k}`)
          ? null
          : last >= 0 && k > last
            ? // (past its unit's last text: TeX set the tail in the source's order after the end point (tailInkOf's reading), so
              // after the nearest point of a piece between, else after the end point)
              (markBefore(k, last + 1) ?? E)
            : k >= start
              ? // (from the piece the start point stands before on: TeX set the unit's pieces in the source's order after that
                // point, so after the nearest point of a piece between, else after the start point)
                (markBefore(k, Math.max(start, 0)) ?? S)
              : // (before that piece, its unit's text beginning before the start point (not outside): no mark of its unit
                // stands on its side)
                null)
      if (X) {
        const from = placeAt(X)
        return { from, stop: stopOf(u, from), last: false }
      }
      // (set before its unit's start point (outsidePieces: the marking passes over a unit's head, and the ownership gives the
      // unit's text nothing before that point): TeX set it after the stream's point before the start point (else the page's
      // start) and before the start point, its glyphs the last there that spell its text, nearest the unit's text)
      if (!before.has(`${u}|${k}`) || !S) return null
      const [p, q] = S
      return {
        from: { p, g: q > 0 ? pages[p]!.points[q - 1]!.glyph : 0, q, r: regionOf(p).at[q] },
        stop: pages[p]!.points[q]!.glyph,
        last: true,
      }
    }
    const reads: { k: number; want: string; w: NonNullable<ReturnType<typeof windowOf>> }[] = []
    P.forEach((_, k) => {
      const c = classes[u]?.get(String(k))
      if (c?.cls !== 'macro' && c?.cls !== 'umacro') return
      const want = spelled(typeof c.text === 'string' ? c.text : c.told)
      if (!want || lastOwned.has(`${u}|${k}`)) return
      const w = windowOf(k)
      if (w) reads.push({ k, want, w })
    })
    // (the pieces set before the start point, from the last back: TeX set them in the source's order, so each lies before the run
    // found for the one after it (`bound`), and an earlier one's text that a later one's begins with is not read off the later's
    // glyphs; then the others, in the source's order)
    let bound = Number.POSITIVE_INFINITY
    for (const { k, want, w } of [...reads.filter((x) => x.w.last).reverse(), ...reads.filter((x) => !x.w.last)]) {
      const p = w.from.p
      const runs = runsOf(p, w.from.g, w.last ? Math.min(w.stop, bound) : w.stop, want, w.from.r, w.last)
      const run = runs.find((r) => !r.every((j) => whose(u, p, j) === 'el'))
      const who = new Set(run?.map((j) => whose(u, p, j)))
      if (run && [...who].every((x) => x === 'free')) {
        for (const j of run) taken.set(`${p}|${j}`, [u, k])
        ink.push({ unit: u, piece: String(k), page: p, glyphs: run, role: ROLE.element })
        if (w.last) bound = run[0]!
      } else if (run && [...who].every((x) => x === 'text' || x === 'label')) {
        if (w.last) bound = run[0]!
      } else if (!ownSpells(u, want)) unstated.push({ unit: u, piece: String(k) })
    }
  })
  // (the claims in the units' order and each unit's in the source's)
  ink.sort((x, y) => x.unit - y.unit || Number(x.piece) - Number(y.piece))
  unstated.sort((x, y) => x.unit - y.unit || Number(x.piece) - Number(y.piece))
  return { ink, unstated }
}

/**
 * The ink of a piece TeX gave its opening point alone and of the one unmarked piece after it: a paper's macro
 * that may read ahead has no closing point, and where the piece right after it is one no mark may stand before (`\\sys\\footnote{…}`:
 * nothing of ours may stand between a macro that reads ahead and what it may read), neither has a point between them. own.ts parts
 * the two by the macro's text only where its next mark is the unit's own next one (own/stream.ts ownedOf's `split`); where the unit
 * runs on past its column's end, its reading stops, the two glyph runs stay the unit's text, and the second piece, of no ink, leaves
 * its unit unproven: 2608.25210v2 u41, `We introduce \\sys\\footnote{…}, a provenance …`, English on p2 and p3 without this reading.
 * TeX states both bounds: the macro's text (pieceReading's `setting`, its probe's), which the glyphs from its opening
 * point spell, and the text after the second piece as written, which no piece between sets; so the macro's ink is that run and the
 * second piece's what stands from its end to where the glyphs spell the text after it (its first WANT characters, stream.ts's, white
 * space out; to the reading's stop where it runs on past it), at least one glyph. Only where the second is the one piece of ink
 * between (white space aside), neither has a point of its own or ink the ownership gave it, and every glyph read is no unit's or the
 * unit's own text; a text symbol's glyph stays its unit's text. Returns the claims as tailInkOf's `ink`
 */
export function splitInkOf(
  pages: readonly InkPage[],
  units: readonly Unit[],
  { glyphs = [], classes = [] }: { glyphs?: readonly Owners[]; classes?: ClassesBy } = {},
): InkClaim[] {
  const { at, twice, regionOf, lastOwned, setting, placeAt, stopOf } = pieceReading(pages, { glyphs, classes })
  const ink: InkClaim[] = []
  units.forEach((unit, u) => {
    const P = unit?.pieces ?? []
    if (twice.has(u)) return
    // (a piece's own points by the suffix our marked TeX writes them with: marks/marks.ts's `\axtpma{…a}`, `\axtpmm{…a}` and
    // `\axthpk{…a}` an opening, `\axtpm{…b}` a closing, `\axttg{…g}` a trailing macro's group's end: OWN_POINT)
    const point = (k: number) => ['a', 'b', 'g'].some((x) => at.has(`p${u}.${k}${x}`) || at.has(`n${u}.${k}${x}`))
    // (glyphs the reading may take: no unit's, or the unit's own text, which own/own.ts gives what stands between its points)
    const mine = (p: number, g: number) => {
      const O = glyphs[p]
      return (O?.unit[g] ?? -1) < 0 || (O!.unit[g] === u && O!.role[g] === ROLE.text)
    }
    P.forEach((piece, k) => {
      const a = at.get(`p${u}.${k}a`) ?? at.get(`n${u}.${k}a`)
      if (
        !a ||
        piece.t !== 'ph' ||
        at.has(`p${u}.${k}b`) ||
        at.has(`n${u}.${k}b`) ||
        at.has(`p${u}.${k}g`) ||
        lastOwned.has(`${u}|${k}`)
      )
        return
      let j = k + 1
      while (j < P.length && P[j]!.t === 'text' && !/\S/.test(P[j]!.s ?? '')) j++
      if (
        j >= P.length ||
        (P[j]!.t !== 'ph' && P[j]!.t !== 'nested') ||
        classOf(P[j]) === null ||
        point(j) ||
        lastOwned.has(`${u}|${j}`)
      )
        return
      // (the text after it, to the next piece of ink: its groups' opens and closes and the pieces that set nothing passed over)
      let after = ''
      for (let q = j + 1; q < P.length && after.length < WANT; q++) {
        const x = P[q]!
        if (x.t === 'text') after += spelled(x.s)
        else if (x.t !== 'open' && x.t !== 'close' && classOf(x) !== null) break
      }
      const want = after.slice(0, WANT),
        set = setting(u, k, piece)
      if (!want || !set) return
      const from = placeAt(a),
        stop = stopOf(u, from)
      const run = spelledRun(pages, regionOf, from, stop, set.want, mine)
      if (!run) return
      const R = regionOf(from.p),
        pg = pages[from.p]!,
        rest: number[] = []
      for (let g = run.at(-1)! + 1; g < stop; g++) if (R.glyph[g] === from.r && inked(pg.glyphs[g])) rest.push(g)
      // (where the text after it begins: the first glyph past one of the second piece's from which they spell it, or spell the
      // start of it up to the reading's stop)
      const begins = (x: number) => {
        let n = 0
        for (let y = x; y < rest.length && n < want.length; y++) {
          const t = spelled(pg.glyphs[rest[y]!]!.u)
          if (!mine(from.p, rest[y]!) || !t || !want.startsWith(t, n)) return false
          n += t.length
        }
        return n > 0
      }
      let e = 1
      while (e < rest.length && !begins(e)) e++
      if (e >= rest.length || rest.slice(0, e).some((g) => !mine(from.p, g))) return
      if (set.role === ROLE.element)
        ink.push({ unit: u, piece: String(k), page: from.p, glyphs: run, role: ROLE.element })
      if (P[j]!.t === 'nested' || symbolText(P[j]!.src) === null)
        ink.push({ unit: u, piece: String(j), page: from.p, glyphs: rest.slice(0, e), role: ROLE.element })
    })
  })
  return ink
}

/**
 * The ink of a piece TeX set with no point of its own, or with its opening point alone, that no reading before found.
 * The marking leaves a paper's macro glued to the word before it unmarked (a mark would part the word's
 * hyphenation and kerns), and the piece right after a paper's macro that may read ahead (marks/marks.ts LOOKS_AHEAD: the probe asks
 * TeX of no paper's macro there, AHEAD_FOLLOWS, which "is found by the text TeX sets for it"); own.ts reads such a piece by the
 * probe's text where it has one (ownedOf's `split`). Where the probe gave none (readInkTexts refuses a listing of a rule: soul's
 * ground), or the piece is drawn from its ink (a paper's macro with an argument: classesOf's `other`, which holds no text), the
 * ownership left its glyphs its unit's text, and locate held the unit whole, its text not its source's words: 2111.09276v1's Figure 1
 * caption, `\\hlyellow{high}\\hlblue{lighted}` in one word, its three sentences the original's. TeX states what such a piece sets:
 * the probe's text of its source (`texts`, readInkTexts'; `decorated`, readInkDecorated's: the characters it set beside a box of
 * no width of its own, a ground, an underline, a stroke). And where it stands: from its opening point; else right after the ink
 * of the piece of ink before it, that piece's closing point or the last glyph a reading gave it (this one's claims too, in the
 * source's order); else, where the source writes text right before it, at the one place in its unit's text glyphs that spells
 * that text's end (WANT characters), its own text and the text after it. Its ink is the glyphs there that spell its text from the
 * first, character for character (spelled, a blank glyph passed over), each no unit's or its unit's text, the text after it as
 * written (WANT characters, where the source writes text there) spelled by its unit's text glyphs right after them; and, for a
 * decorated one, the boxes TeX painted in the stream from the glyph before its first glyph to its last, in their region, no
 * unit's, over its glyphs: its ground, underline or stroke, which own.ts gives no unit's text and which a translation
 * would leave behind. Not read: a text symbol and a text macro (their glyphs their unit's text, as own.ts gives them), a piece
 * before its unit's head ends or past its last text (glyphPiecesOf's, outsidePieces', tailInkOf's), a piece whose text TeX does
 * not state. Returns the claims, each { unit, piece, page (0-based), glyphs, boxes }
 */
export function unmarkedInkOf(
  pages: readonly InkPage[],
  units: readonly Unit[],
  {
    glyphs = [],
    boxes = [],
    classes = [],
    texts = null,
    decorated = null,
  }: {
    glyphs?: readonly Owners[]
    boxes?: readonly Owners[]
    classes?: ClassesBy
    texts?: ReadonlyMap<string | undefined, string> | null
    decorated?: ReadonlyMap<string | undefined, string> | null
  } = {},
): { unit: number; piece: string; page: number; glyphs: number[]; boxes: number[] }[] {
  const out: { unit: number; piece: string; page: number; glyphs: number[]; boxes: number[] }[] = []
  if (!texts?.size && !decorated?.size) return out
  const { at, twice, regionOf, lastOwned, placeAt, stopOf } = pieceReading(pages, { glyphs, classes })
  const taken = new Set<string>()
  const isText = (u: number, p: number, g: number) =>
    glyphs[p]?.unit[g] === u && glyphs[p].role[g] === ROLE.text && !taken.has(`${p}|${g}`)
  const real = (q: SrcPiece | undefined) => q?.t === 'text' && /\S/.test(typeof q.s === 'string' ? q.s : '')
  const inkPiece = (q: SrcPiece | undefined) => (q?.t === 'ph' || q?.t === 'nested') && classOf(q) !== null
  /** a reading's place right after glyph `g` of page `p` (pieceReading's placeAt, from a glyph) */
  const pastGlyph = (p: number, g: number): ReadAt => {
    const pts = pages[p]!.points ?? []
    let q = 0
    while (q < pts.length && pts[q]!.glyph <= g) q++
    return { p, g: g + 1, q, r: regionOf(p).glyph[g] }
  }
  /** whether the inked glyphs of the unit's text right after glyph `g` of page `p`, in region `r`, spell `want` from its first
   *  character (all of it, or up to the region's end on the page, one character at least) */
  const followedBy = (u: number, p: number, g: number, r: number | undefined, want: string) => {
    if (!want) return true
    const R = regionOf(p),
      pg = pages[p]!
    let n = 0
    for (let j = g + 1; j < pg.glyphs.length && n < want.length; j++) {
      if (R.glyph[j] !== r || !inked(pg.glyphs[j])) continue
      const t = spelled(pg.glyphs[j]!.u)
      if (!isText(u, p, j) || !t || !want.startsWith(t, n)) return n > 0 && !isText(u, p, j)
      n += t.length
    }
    return n > 0
  }
  /** the one place in the unit's text glyphs (stream order, one page) that spells `before`, `want` and `after` in a row: the glyphs
   *  spelling `want` [page, glyphs], null where there is none or more than one, or a glyph spells across two of them */
  /** each unit's text glyphs of ink, in stream order: [page, glyph] (read once, at the first search) */
  let textsBy: Map<number, At[]> | null = null
  const placed = (u: number, before: string, want: string, after: string): [page: number, glyphs: number[]] | null => {
    if (!textsBy) {
      textsBy = new Map()
      pages.forEach((pg, p) => {
        const O = glyphs[p]
        for (let g = 0; g < (O?.unit.length ?? 0); g++) {
          if (O!.unit[g]! < 0 || O!.role[g] !== ROLE.text || !inked(pg.glyphs[g])) continue
          const l = textsBy!.get(O!.unit[g]!)
          if (l) l.push([p, g])
          else textsBy!.set(O!.unit[g]!, [[p, g]])
        }
      })
    }
    const list = (textsBy.get(u) ?? []).filter(([p, g]) => !taken.has(`${p}|${g}`))
    const all = before + want + after,
      from = before.length,
      to = from + want.length
    let found: [page: number, glyphs: number[]] | null = null
    for (let i = 0; i < list.length; i++) {
      const p = list[i]![0],
        got: number[] = []
      let n = 0,
        x = i,
        ok = true
      while (n < all.length && x < list.length && list[x]![0] === p) {
        const t = spelled(pages[p]!.glyphs[list[x]![1]]!.u)
        if (!t || !all.startsWith(t, n) || (n < from && n + t.length > from) || (n < to && n + t.length > to)) {
          ok = false
          break
        }
        if (n >= from && n < to) got.push(list[x]![1])
        n += t.length
        x++
      }
      if (!ok || n !== all.length || !got.length) continue
      if (found) return null
      found = [p, got]
    }
    return found
  }
  /** the boxes TeX painted with a run of glyphs: in the stream from the glyph before its first to its last, in its region, no
   *  unit's, a painted path or an image, over one of its glyphs */
  const paintedWith = (p: number, run: readonly number[]): number[] => {
    const pg = pages[p]!,
      X = boxes[p],
      R = regionOf(p),
      r = R.glyph[run[0]!]
    const x0 = run[0]! > 0 ? (pg.boxAt?.[run[0]! - 1] ?? 0) : 0,
      x1 = pg.boxAt?.[run.at(-1)!] ?? x0
    const got: number[] = []
    for (let x = x0; x < x1; x++) {
      const path = pg.paths?.[x] ?? -1
      if (R.box[x] !== r || (X?.unit[x] ?? -1) >= 0 || (path < 0 && path !== IMAGE_BOX)) continue
      const bx0 = pg.boxes[4 * x]!,
        by0 = pg.boxes[4 * x + 1]!,
        bx1 = pg.boxes[4 * x + 2]!,
        by1 = pg.boxes[4 * x + 3]!
      const over = run.some((g) => {
        const G = pg.glyphs[g]!,
          lo = Math.min(G.top, G.bottom),
          hi = Math.max(G.top, G.bottom)
        return bx0 < G.x1 && bx1 > G.x0 && Math.min(by0, by1) < hi && Math.max(by0, by1) > lo
      })
      if (over) got.push(x)
    }
    return got
  }
  units.forEach((unit, u) => {
    const P = unit?.pieces ?? []
    if (twice.has(u)) return
    const head = headEnd(P, 0),
      last = P.findLastIndex(real)
    /** the last glyph of each piece this reading claimed: [page, glyph] */
    const ends = new Map<number, At>()
    for (let k = head; k < last; k++) {
      const piece = P[k]!
      if (piece.t !== 'ph' || classOf(piece) === null || symbolText(piece.src) !== null) continue
      const cls = classes[u]?.get(String(k))?.cls
      if (cls === 'macro' || cls === 'umacro') continue
      if (['b', 'g'].some((x) => at.has(`p${u}.${k}${x}`) || at.has(`n${u}.${k}${x}`)) || lastOwned.has(`${u}|${k}`))
        continue
      const deco = decorated?.get(piece.src),
        want = spelled(deco ?? texts?.get(piece.src))
      if (!want || want.includes(INK_ANY)) continue
      // (the text after it, to the next piece of ink, its groups' opens and closes passed over)
      let after = ''
      for (let q = k + 1; q < P.length && after.length < WANT; q++) {
        if (P[q]!.t === 'text') after += spelled(P[q]!.s)
        else if (inkPiece(P[q])) break
      }
      after = after.slice(0, WANT)
      // (the piece before it, white space, groups' opens and closes and pieces of no ink passed over; and the text written
      // before it back to the piece of ink before that)
      let j = k - 1,
        before = ''
      while (j >= 0 && !inkPiece(P[j])) {
        if (P[j]!.t === 'text') before = spelled(P[j]!.s) + before
        j--
      }
      const mine = (p: number, g: number) =>
        !taken.has(`${p}|${g}`) && ((glyphs[p]?.unit[g] ?? -1) < 0 || isText(u, p, g))
      let p = -1,
        run: number[] | null = null
      const a = at.get(`p${u}.${k}a`) ?? at.get(`n${u}.${k}a`)
      const prevEnd = j >= 0 && !before ? (at.get(`p${u}.${j}b`) ?? at.get(`n${u}.${j}b`) ?? null) : null
      const prevLast = j >= 0 && !before ? (ends.get(j) ?? lastOwned.get(`${u}|${j}`) ?? null) : null
      const from = a ? placeAt(a) : prevEnd ? placeAt(prevEnd) : prevLast ? pastGlyph(prevLast[0], prevLast[1]) : null
      if (from) {
        run = spelledRun(pages, regionOf, from, stopOf(u, from), want, mine)
        p = from.p
        if (run && !followedBy(u, p, run.at(-1)!, from.r, after)) run = null
      } else if (before) {
        const hit = placed(u, before.slice(-WANT), want, after)
        if (hit) [p, run] = hit
      }
      if (!run?.length) continue
      for (const g of run) taken.add(`${p}|${g}`)
      ends.set(k, [p, run.at(-1)!])
      out.push({
        unit: u,
        piece: String(k),
        page: p,
        glyphs: run,
        boxes: deco !== undefined ? paintedWith(p, run) : [],
      })
    }
  })
  return out
}

/**
 * The pieces TeX set before their unit's start point, as Instrument `outside` pieces: the marking passes
 * over a unit's head (marks.ts passedOver) and patch sets the start point before the piece latex-front.ts startOf names, so
 * whatever TeX set for a piece before that one stands before the unit's text, which begins at the point, and is never erased
 * with it: drawn as nothing, its ink, wherever TeX set it, the original's (format's El.keep: a head piece
 * not found, before its start mark). Only where the ownership gives the unit's text nothing before the start point in B's
 * stream; a unit whose points TeX set more than once is not read. And only up to the first piece that owns a glyph, a paper's
 * macro at the head: its ink moves with the unit's text, and the space after it with both (`\\ours\\ keeps` read
 * "Ternkeeps"). `pages` the adapter's, `owners` the instrument's glyphs'
 */
export function outsidePieces(
  pages: readonly InkPage[],
  units: readonly Unit[],
  { glyphs = [] }: { glyphs?: readonly Owners[] } = {},
): PieceRef[] {
  const at = new Map<string, At>(),
    twice = new Set<number>()
  // biome-ignore lint/suspicious/useIterableCallbackReturn: a concise arrow, the inner forEach's value, which no one reads
  pages.forEach((pg, p) =>
    (pg.points ?? []).forEach((pt) => {
      const m = START_POINT.exec(pt.name) ?? END_POINT.exec(pt.name) ?? OWN_POINT.exec(pt.name)
      if (!m) return
      if (at.has(pt.name)) twice.add(Number(m[1]))
      at.set(pt.name, [p, pt.glyph])
    }),
  )
  // (each unit's first glyph of its text in B's stream, and the first of its pieces that owns one)
  const first = new Map<number, At>()
  const inked = new Map<number, number>()
  glyphs.forEach((O, p) => {
    for (let j = 0; j < (O?.unit.length ?? 0); j++) {
      const u = O.unit[j]!
      if (u >= 0 && O.role[j] === ROLE.text && !first.has(u)) first.set(u, [p, j])
      if (u >= 0 && O.role[j] === ROLE.element && O.piece[j]! >= 0)
        inked.set(u, Math.min(O.piece[j]!, inked.get(u) ?? Infinity))
    }
  })
  const out: PieceRef[] = []
  units.forEach((unit, u) => {
    const P = unit?.pieces ?? []
    const S = at.get(`${u}s`) ?? at.get(`h${u}s`) ?? at.get(`t${u}s`) ?? null
    if (!S || !P.length || twice.has(u)) return
    const f = first.get(u)
    if (f && (f[0] < S[0] || (f[0] === S[0] && f[1] < S[1]))) return
    const start = startOf(
      P.map((q) => (q.t === 'text' && q.src !== undefined ? { ...q, s: q.src } : q)),
      unit?.kind === 'cell',
    )[0]
    for (let k = 0; k < Math.min(start, inked.get(u) ?? start); k++)
      if (P[k]!.t === 'ph') out.push({ unit: u, piece: String(k) })
  })
  return out
}

/** the texts the marking's probe showed the paper's macros set, by source: as markedOfPaper's options hold them (readInkTexts'
 *  [source, text] pairs: what the box and the lab hand in), as the marks file's `marking.texts` (flat [source, text, …]) or a
 *  Map; null where none is given */
/** the texts a reading gave (textsOf's), with those another reading of the same probe gives for a source the first gave none:
 *  the back half's reading of TeX's quotation marks (probeFactsOf), which only adds answers */
function withTexts(
  base: Map<string, string> | null,
  more: readonly (readonly [string, string])[] | undefined,
): Map<string, string> | null {
  if (!more?.length) return base
  const out = new Map(base ?? [])
  for (const [src, text] of more) if (!out.has(src)) out.set(src, text)
  return out
}
export function textsOf(texts: unknown): Map<string, string> | null {
  if (texts instanceof Map) return texts
  if (!Array.isArray(texts)) return null
  const pairs = texts.length > 0 && texts.every((x) => Array.isArray(x))
  const list: unknown[][] = pairs
    ? texts
    : Array.from({ length: Math.floor(texts.length / 2) }, (_, j) => [texts[2 * j], texts[2 * j + 1]])
  return new Map(
    list.filter((x): x is [string, string] => x.length === 2 && typeof x[0] === 'string' && typeof x[1] === 'string'),
  )
}

/** a piece's opening mark on B, `p<u>.<k>a` (marks.ts MARK_DEF's; a footnote's call, `n<u>.<k>a`, is no element's) */
const OPENING_MARK = /^p(\d+)\.(\d+)a$/
/**
 * TeX's statement of the displays it set at the units' pieces (PDF-READER §18.95), read off B: by unit index, the ids of the pieces
 * TeX set a display at. TeX states every display whose place it knew from the pass before (marks.ts POINTS: `dps<n>`
 * before its formula, `dpe<n>` its last thing; pageInk's display regions, read by points pageInk keeps out of a page's `points`).
 * Such a display is a piece's where its region holds the piece's ink by the one test of ink in a display (ink.ts inDisplay: of the
 * glyphs B's owners give the piece, ROLE.element, at least half inside a display and not in its text mode), and where it begins
 * at the piece: its first glyph the glyph the piece's opening mark stands at (TeX's start directly after the mark, nothing shown
 * between), or the piece has no opening mark of its own (the piece after another display, after a macro that may look ahead,
 * marks.ts:1814). Whatever the source spells there: a paper's macro for an environment (`\\be … \\ee`), one with a parameter
 * whose body is one (`\\al{…}`). Its ink, not its mark alone: a paper's `\\iffalse` macro (2608.23517v1's `\\iffa`) skips what
 * follows it to its `\\fi`, and the display after the `\\fi`, its piece unmarked, starts right at the macro's mark; the macro
 * owns no glyph of it. TeX states a display, never that a piece is none: one the pass before did not set at its place gets no
 * point (marks.ts:2115), a `$$` display no region (ink.ts regionsOfPoints); a piece TeX states none at keeps its marks' class
 * (classOf, how it was marked)
 */
export function texDisplaysOf(
  pages: readonly { points: readonly InkPoint[]; regions?: readonly InkRegion[] | null | undefined }[],
  owners: readonly Owners[],
): Map<number, Set<string>> {
  const marked = new Set<string>(),
    atStart = new Set<string>(),
    ink = new Map<string, [inside: number, all: number]>()
  pages.forEach((pg, p) => {
    const O = owners[p]
    const n = O?.unit.length ?? 0
    const starts = new Set((pg.regions ?? []).filter((r) => r.kind === 'display').map((r) => r.from))
    for (const x of pg.points) {
      const m = OPENING_MARK.exec(x.name)
      if (!m) continue
      const key = `${m[1]}.${m[2]}`
      marked.add(key)
      if (starts.has(x.glyph)) atStart.add(key)
    }
    if (!O) return
    const display = regionMask(pg.regions, n, 'display'),
      text = displayTextMask(pg.regions, n)
    for (let j = 0; j < n; j++) {
      if (O.role[j] !== ROLE.element || O.unit[j]! < 0) continue
      const key = `${O.unit[j]}.${O.piece[j]}`
      const x = ink.get(key) ?? ink.set(key, [0, 0]).get(key)!
      if (display[j] && !text[j]) x[0]++
      x[1]++
    }
  })
  const out = new Map<number, Set<string>>()
  for (const [key, [inside, all]] of ink) {
    if (!inDisplay(inside, all) || (marked.has(key) && !atStart.has(key))) continue
    const [u, k] = key.split('.') as [string, string]
    ;(out.get(Number(u)) ?? out.set(Number(u), new Set()).get(Number(u))!).add(k)
  }
  return out
}
/**
 * A unit's content and classes as TeX's statement of its displays has them (texDisplaysOf, `ids`): each element TeX set a display
 * at whose marks' class is another (a paper's `\\be … \\ee`, `macro`) stated `display`, in the content (the units objects' piece
 * kind, which locate, the run-ins and the wire read) and in its class (the part's El.kind: PieceClass.cls), with the stop its
 * source sets at its end read as a display's is (mt.ts displayStop given the statement); the class's readings of another kind
 * gone (a formula's `unknown`, a symbol's drawing, a macro's texts). In place; `pieces` the source unit's, by index
 */
export function stateDisplays(
  content: Piece[],
  ids: ReadonlySet<string>,
  pieces: readonly SrcPiece[],
  classes: ReadonlyMap<string, PieceClass> | undefined,
): void {
  for (const p of content) {
    if (p.t === 'span') stateDisplays(p.content, ids, pieces, classes)
    if (p.t !== 'el' || !ids.has(p.id) || p.kind === 'display') continue
    p.kind = 'display'
    // (its source up to where the paper's own definition closes it, where the source reader states that (PhPiece.closes: before
    // `\\ee`, before an `\\al{…}`'s argument's end), as a spelled display's is read up to its `\\end{…}`)
    const q = pieces[Number(p.id)] as (SrcPiece & { closes?: number }) | undefined
    const stop = displayStop(
      typeof q?.src === 'string' && q.closes !== undefined ? q.src.slice(0, q.closes) : q?.src,
      true,
    )
    if (stop) p.stop = stop
    const c = classes?.get(p.id)
    if (!c) continue
    c.cls = 'display'
    for (const f of ['unknown', 'sym', 'text', 'told'] as const satisfies readonly (keyof PieceClass)[]) delete c[f]
  }
}

/** a babel name's group as the wrap names it (own/own.ts): its occurrence `n<occ>`, whose word's glyphs the name owns
 *  (ROLE.name), and its label `n<occ>.l`, the number TeX set right before it at its line's start (a heading its class
 *  numbers itself), the name's label (ROLE.label); null for any other group */
export function nameGroupOf(g: string | null | undefined): { occurrence: string; role: Role } | null {
  const m = /^(n\d+)(\.l)?$/.exec(g ?? '')
  return m ? { occurrence: m[1]!, role: m[2] ? ROLE.label : ROLE.name } : null
}

/**
 * What the instrument states of each of the paper's units from the front end's facts beside them (compile/live.ts openPaper), by
 * index: `float`, a caption's float type (LaTeX's \\@captype there, `floatTypes`: the part's Label.float, by which its label
 * is drawn in the target's word); `kept`, a unit the paper keeps as it is, never translated: the body of an algorithm float
 * (`pseudocode`: kept as the original as code is, PDF-READER §18.62; its caption is the float's, translated), and a
 * table's cell or a figure's text that holds no ordinary word (`words`, R1 of PDF-READER §18.72: language.ts keptAsWritten over
 * its content, its elements by kind: what is content decided from the source's facts), or whose
 * words are the paper's own names (`paperNames`, R2: a title-case word its running text writes capitalised mid-sentence and never in
 * lower case, language.ts paperNamesOf); `why`, each kept unit's reason, the rule that keeps it ('pseudocode' first, then 'words',
 * 'paperNames'), which the lab's dump states (`keptBy`) and the bundle does not carry
 */
export function unitFactsOf(paper: InstrumentPaper): {
  float: Map<number, string>
  kept: Set<number>
  why: Map<number, KeptBy>
} {
  const float = new Map(paper.floatTypes ?? [])
  const why = new Map<number, KeptBy>((paper.pseudocode ?? []).map((i) => [i, 'pseudocode']))
  const contents = paper.units.map((u) =>
    JUDGED.has(u.kind) || u.printed || RUNNING.has(u.kind) ? piecesOf(u.pieces, { kindOf: elementKindOf }) : null,
  )
  // (the paper's own names, R2: read off its running text)
  const names = paperNamesOf(
    paper.units.flatMap((u, i) => (RUNNING.has(u.kind) ? [{ kind: u.kind, content: contents[i]! }] : [])),
  )
  paper.units.forEach((u, i) => {
    if (why.has(i) || !(JUDGED.has(u.kind) || u.printed)) return
    // (a heading of formulas alone is no language, whatever letters TeX prints of them)
    const math = u.printed?.every((p) => p.t !== 'ph' || elementKindOf(p) === 'math' || textless(p.src))
    const k = math ? 'words' : keptAsWritten(contents[i]!, names)
    if (k) why.set(i, k)
  })
  // (R4: the texts the paper's names blocks keep, over R1's and R2's, each kept in every cell of the paper's tables that prints it)
  const keyOf = (i: number) => JSON.stringify(contents[i])
  const blockNames = namesOfBlocks(paper.tableBlocks ?? [], (i) => why.has(i), keyOf)
  if (blockNames.size)
    paper.units.forEach((u, i) => {
      if (u.kind === 'cell' && !why.has(i) && blockNames.has(keyOf(i))) why.set(i, 'namesBlock')
    })
  return { float, kept: new Set(why.keys()), why }
}
/** the words of heading `i`, whose source has none of its own (source/latex-front.ts `printed`, its pieces): each command's the
 *  text TeX told of it, each formula's its copy text, where TeX set the same letters before the heading's end mark, else the text of
 *  the glyphs from its start mark to it. None where it set no end mark (a branch it never took), and none where the page holds no
 *  start mark (the title begins its paragraph, and \axt@hm sets none between two: wlscirep's \subsubsection*) and the letters
 *  before the end are others: the number's, or the line's before it */
export function printedOf(
  pages: readonly { glyphs: readonly DocGlyph[]; points: readonly InkPoint[] }[],
  i: number,
  printed: readonly SrcPiece[],
  told: ReadonlyMap<string | undefined, string> | null,
): string {
  for (const { glyphs, points } of pages) {
    const end = points.findIndex((x) => x.name === `h${i}e`)
    if (end < 0) continue
    const start = points.find((x) => x.name === `h${i}s`)
    const seen = textOf(glyphs.slice((start ?? points[end - 1])?.glyph ?? 0, points[end]!.glyph))
    const textAs = (x: SrcPiece) =>
      x.t === 'text' ? utf8(x.s) : x.t === 'ph' ? (told?.get(x.src) ?? copyOf(x.src)) : ''
    const said = printed.map(textAs).join('').trim()
    const same = spellOf(said) === spellOf(seen)
    return start ? (same ? said : seen) : same && spellOf(seen) ? said : ''
  }
  return ''
}
/** the kinds whose texts are judged as language or not (R1, PDF-READER §18.72): a table's cell, a TikZ picture's text (a figure's
 *  texts read off its ink are judged where they are made, locate/ink.ts) */
const JUDGED = new Set(['cell', 'figure'])

/**
 * The cells held whole as the original for a decorated word they hold (PDF-READER §18.61: until
 * a decoration can follow its words, a cell is never translated around one, no half-original line), by unit index: each a table's
 * cell (the front end's `cell`) the paper does not keep already (`kept`, unitFactsOf's), holding a placeholder whose source the
 * probe states TeX set beside a decoration of its own (`decorated`, marks/marks.ts readInkDecorated: soul's ground, underline or
 * strike, alone or in a paper's macro), a letter in the text it sets (the engine's holdsLetter, which tells a figure's decorated
 * word from a number: a decorated number or mark makes no half-original line, an element in the translation as any). The
 * instrument states each `fixed` and `decorated`, never `kept`: its text could be translated and is held for its drawing alone,
 * so its table's group decision reads it as no evidence of what its column holds (bundle.ts stateOf: unwrapped)
 */
export function decoratedCellsOf(
  units: readonly Unit[],
  decorated: ReadonlyMap<string | undefined, string> | null,
  kept: ReadonlySet<number> = new Set(),
): Set<number> {
  const out = new Set<number>()
  if (!decorated?.size) return out
  units.forEach((u, i) => {
    if (!u?.cell || kept.has(i)) return
    if ((u.pieces ?? []).some((p) => p.t === 'ph' && holdsLetter(decorated.get(p.src) ?? ''))) out.add(i)
  })
  return out
}

/**
 * The Instrument of the marked compile. `paper` compile/live.ts openPaper's (its bibliography made); `finalPdf` our marked final
 * pass's bytes; `options` the marks file's (`texts`, `inkless`); `log` the marked compile's last pass's log; `pdfjs` { getDocument,
 * OPS } and `documentOptions` the host's (the same the back half reads arXiv's PDF with: prepare.ts); `made` { compiler,
 * tree, front }. Returns the Instrument, and `today` (the ownership's own records, for the lab's checks)
 */
export async function instrumentOf({
  paper,
  finalPdf,
  options = {},
  log = '',
  probeLog = null,
  pdfjs,
  documentOptions = {},
  made = {},
}: InstrumentInput): Promise<{ instrument: Instrument; today: { own: Ownership; inkBase: number } }> {
  const bundle = bundleUnitsOf(paper)
  const inkBase = bundle.length
  // (B read once, its raw glyphs let go page by page as the Doc's are made: the ownership reads the Doc's glyphs, which carry every
  // field it reads (their character, place, ink box, size, font, fill, show and place in it, blank, form, clip, figure) and which it
  // never writes: it makes no copy of B's glyphs of its own, which would hold them three times at once)
  // (and with no figure path's lines, which no step reads of B: its figures' extents and glyphs are read as they were)
  const read = await readPdf(pdfjs, finalPdf, {
    options: documentOptions,
    turned: true,
    forms: true,
    rawGlyphs: false,
    shapes: false,
  })
  const lower = (x: InkPoint): InkPoint => (/[A-Z]/.test(x.name) ? { ...x, name: x.name.toLowerCase() } : x)
  // (each page of B as the adapter hands it to the ownership and the readings: BPage)
  const pages = read.pages.map(({ raw, page }): BPage => {
    if (!raw)
      return {
        glyphs: [],
        turned: [],
        shapes: new Map<number, Shape>(),
        pictures: [],
        figures: new Map<string, Box4>(),
        boxes: [],
        paths: [],
        points: [],
        boxAt: [],
        regions: [],
        view: [...page.view],
      }
    return {
      regions: raw.regions,
      glyphs: page.glyphs,
      turned: raw.turned,
      shapes: raw.shapes,
      pictures: raw.pictures,
      figures: raw.figures,
      unseen: raw.unseen,
      cut: raw.cut,
      boxes: raw.boxes,
      paths: raw.paths!,
      ...(raw.boxForms ? { forms: raw.boxForms } : {}),
      ...(raw.unrepaintable ? { unrepaintable: raw.unrepaintable } : {}),
      points: raw.points.map(lower),
      paras: raw.paras ?? [],
      paraEnds: raw.paraEnds ?? [],
      boxAt: raw.boxAt,
      view: [...page.view],
    }
  })
  const texts = options.texts,
    inkless = options.inkless ?? null,
    inklessSet: ReadonlySet<string | undefined> = new Set(inkless ?? [])
  // (the probe's own log, where the box hands it over: TeX's quotation marks read in the samples' texts, a text the stored
  // reading gave none taken (F16); and the samples TeX ends with ink a fill pushed (F14))
  const probe = probeLog ? probeFactsOf(probeLog, paper.units) : null
  const shown = withTexts(textsOf(texts), probe?.texts)
  // (the asks' texts: an element whose ink nothing on the page bounds is stated by them, locate/geometry.ts)
  const told = textsOf(options.told)
  // (a heading of no words of its source's has TeX's: the text every reader from here on knows it by)
  const units = paper.units.map((u, i) =>
    u.printed ? { ...u, pieces: [{ t: 'text' as const, s: latin1View(printedOf(pages, i, u.printed, told)) }] } : u,
  )
  const endSamples = new Set(probe?.ends ?? [])
  const names = new Set(pages.flatMap((pg) => pg.points.map((x) => x.name)))
  // (the placeholders TeX joined to the macro before them, marks/marks.ts joinedPieces: read through as that macro's ink)
  const joined = probe ? joinedRead(units, names, probe.joined) : []
  const follows = followsOf(units, names, shown, inkless, joined)
  const own = ownOf(pages, {
    units,
    follows,
    texts: shown,
    inkless: inkless === null ? null : new Set(inkless),
    names: paper.theoremNames ?? null,
    turned: true,
  })

  // ---- the units
  // (the engine's reading of TeX's statement: a unit set again by a template has its first setting's; a cell's, its own
  // paragraph's, else the class LaTeX built its column's template from: marks/channels.ts)
  const align = readAlign(lastTexLog(log))
  // (a unit TeX set only in a box inside a paragraph, ICML's \icmlauthor names in their \mbox: its line's alignment where the
  // skips in force at its end mark and the paragraph TeX ends after it state the same, its two statements of the line)
  const boxed = boxedAlignOf(readBoxAlign(lastTexLog(log)), pages)
  // (a cell's class where TeX set its text in its column template's own box, no paragraph of its own: what its column's box is
  // read by, locate/columns.ts)
  const cellBoxes = readCellBoxes(lastTexLog(log))
  // (where TeX stands a cell's lines in its row, a cell of an m or a b column: Placed.stand, §18.92)
  const cellStands = readCellStands(lastTexLog(log))
  // (each colour piece's fill as TeX set its run, by unit and piece index: marks.ts readColours over the marked compile's log)
  const colours = new Map<number, Map<number, number>>()
  for (const [i, k, rgb] of readColours(log)) (colours.get(i) ?? colours.set(i, new Map()).get(i)!).set(k, rgb)
  // (each reference's item's full name, as TeX stated it at the document's end for the labels the marked compile asked about:
  // marks/marks.ts refsTex, the engine's readRefNames; what a translator is sent for a word tied to it that abbreviates it)
  const refKeys = new Map(refKeysOf(units).map((k, i) => [k, i]))
  const refNames = readRefNames(lastTexLog(log))
  const nameOf = (p: SrcPiece) => {
    const k = refKeyOf(p)
    return k === null ? undefined : refNames.get(refKeys.get(k) ?? -1)
  }
  const ids: string[] = []
  const out: InstrumentUnit[] = []
  const kindOf = elementKindOf
  const classesBy: Map<string, PieceClass>[] = []
  const facts = unitFactsOf({ ...paper, units })
  // (the probe's decorated texts: the cells a decorated word holds whole, and the pieces of no point found by their text below)
  const decorated = withTexts(textsOf(options.decorated), probe?.decorated)
  const held = decoratedCellsOf(units, decorated, facts.kept)
  units.forEach((u, i) => {
    // (its run-in labels and what TeX set for its groups, once B's glyphs are owned: marksOf, below)
    const content = piecesOf(u.pieces, {
      kindOf,
      idOfNested: (x) => ids[units.indexOf(x)] ?? null,
      nameOf,
      bib: BIB_UNITS.has(u.kind),
    })
    const id = unitId(u.kind, content)
    ids[i] = id
    const unhidden = own.units.get(i)?.unhidden
    const classes = classesOf(u.pieces, colours.get(i) ?? null, shown, told, inklessSet)
    // (the piece the unit ends with that TeX sets as its end mark: El.end on its element, F14)
    for (const k of endPiecesOf(u.pieces, endSamples)) {
      const c = classes.find(([id]) => id === String(k))
      if (c) c[1].end = true
    }
    const spans = spansOf(u.pieces, colours.get(i) ?? null),
      passed = passedOf(u.pieces)
    classesBy[i] = new Map(classes)
    out.push({
      id,
      kind: u.kind,
      content,
      ...(classes.length ? { classes } : {}),
      ...(spans.length ? { spans } : {}),
      ...(passed.length ? { passed } : {}),
      ...(Number.isInteger(u.depth) ? { depth: u.depth } : {}),
      ...(u.title ? { title: true } : {}),
      ...(u.front ? { front: true } : {}),
      ...(entryOf(u) ? { entry: true } : {}),
      ...(entryOf(u) && u.key !== undefined ? { key: u.key } : {}),
      ...(u.of ? { of: u.of } : {}),
      ...(u.held && (u.kind === 'author' || u.kind === 'affiliation') ? { stored: true } : {}),
      ...(facts.kept.has(i) ? { kept: true, [facts.why.get(i)!]: true } : {}),
      ...(held.has(i) ? { fixed: true, decorated: 'token' } : {}),
      ...(facts.float.has(i) ? { float: facts.float.get(i) } : {}),
      ...(u.cell
        ? {
            cell: {
              table: u.cell.table,
              row: u.cell.row,
              col: u.cell.col,
              ...(u.cell.span ? { span: u.cell.span } : {}),
              ...(u.cell.head ? { head: true } : {}),
              ...(cellBoxes.has(i) ? { boxed: cellBoxes.get(i) } : {}),
              ...(cellStands.has(i) ? { stand: cellStands.get(i) } : {}),
            },
          }
        : {}),
      ...(align.has(i) ? { align: align.get(i) } : boxed.has(i) ? { align: boxed.get(i) } : {}),
      // (why the ownership left it the original's, its own reason: its marks, or its glyphs spelling no source of its (`spell`),
      // or its range across pages it cannot bound (`across`); the prepare's dump reads it where no glyph of B is the unit's)
      ...(unhidden === 'marks' || unhidden === 'spell' || unhidden === 'across' ? { why: unhidden } : {}),
    })
  })
  for (let i = units.length; i < inkBase; i++) {
    const content = contentOf(bundle[i]![5].map((p) => ({ t: 'text', s: p[1] as string })))
    out.push({ id: unitId(bundle[i]![0], content), kind: bundle[i]![0], content })
  }
  // a babel name's every key that occurs: a unit whose occurrences are its own (drawn in the target's word)
  const keyUnit = new Map<string, number>()
  const keyOf = new Map<string, string>()
  for (const pg of pages)
    for (const pt of pg.points) {
      const m = /^n(\d+)\.([a-z]{1,16})\.s$/.exec(pt.name)
      if (m) keyOf.set(`n${m[1]}`, m[2]!)
    }
  const babel = (key: string): number => {
    if (!keyUnit.has(key)) {
      keyUnit.set(key, out.length)
      const content: Piece[] = [{ t: 'text', s: key }]
      out.push({ id: unitId('name', content), kind: 'name', content, name: key, kept: true })
    }
    return keyUnit.get(key)!
  }

  // ---- the owners of B's glyphs and boxes
  const glyphs: Owners[] = [],
    boxes: Owners[] = [],
    turnedOwners: Owners[] = []
  // (the points open at each page's start, carried from page to page in order: one map for the glyphs' reading, one for the boxes')
  const openG = new Map<number, number[]>(),
    openX = new Map<number, number[]>()
  pages.forEach((pg, i) => {
    const G = ownersOf(pg.glyphs.length),
      X = ownersOf(pg.boxes.length / 4)
    const row = own.glyphs[i] ?? [],
      brow = own.boxes[i] ?? []
    const pieceG = glyphPiecesOf(pg, row, { units, texts: shown, names, open: openG })
    const pieceX = piecesByPoints(pg.points, pg.boxes.length / 4, (j) => brow[j], 'box', openX)
    const set = (O: Owners, j: number, g: string | null | undefined, piece: Int32Array) => {
      const m = /^u(\d+)(\.[pl])?$/.exec(g ?? '')
      if (m) {
        O.unit[j] = Number(m[1])
        O.role[j] = m[2] === '.p' ? ROLE.element : m[2] === '.l' ? ROLE.label : ROLE.text
        if (m[2] === '.p') O.piece[j] = piece[j]!
        return
      }
      const nm = nameGroupOf(g)
      if (nm && keyOf.has(nm.occurrence)) {
        O.unit[j] = babel(keyOf.get(nm.occurrence)!)
        O.role[j] = nm.role
      }
    }
    for (let j = 0; j < pg.glyphs.length; j++) set(G, j, row[j], pieceG)
    for (let j = 0; j < pg.boxes.length / 4; j++) set(X, j, brow[j], pieceX)
    glyphs.push(G)
    boxes.push(X)
    // (a turned glyph a source unit's text, placeholder or label where its text TeX set turned (own/own.ts TURNED), each
    // placeholder's piece by the points round its box as a box's; any other turned glyph is no source unit's, a figure's turned
    // text locate's, on arXiv's page)
    const T = ownersOf(pg.turned?.length ?? 0),
      trow = own.turned[i] ?? []
    if (trow.some((g) => g !== null)) {
      const atBox = new Map<number, string | null>()
      pg.turned!.forEach((t, j) => {
        if (t.box >= 0) atBox.set(t.box, trow[j] ?? null)
      })
      const byBox = piecesByPoints(pg.points, pg.boxes.length / 4, (b) => atBox.get(b), 'box')
      const pieceT = Int32Array.from(pg.turned!, (t) => (t.box >= 0 ? byBox[t.box]! : -1))
      for (let j = 0; j < trow.length; j++) set(T, j, trow[j], pieceT)
    }
    turnedOwners.push(T)
  })
  // (the ink TeX set for a unit's tail pieces past its end point that no point of theirs bounds, its glyphs no unit's that spell
  // what TeX sets for each; and the text macros there whose ink it does not find, whose probe's text then says no more than
  // TeX's: their glyphs are no text of their unit's, past its end point (tailInkOf). classesBy's are the units' PieceClass objects)
  // (the ink of a macro of its opening point alone and of the one unmarked piece after it, where own.ts's reading of the two
  // stops: splitInkOf)
  for (const c of splitInkOf(pages, units, { glyphs, classes: classesBy })) {
    const O = glyphs[c.page]!
    for (const j of c.glyphs) {
      O.unit[j] = c.unit
      O.role[j] = c.role
      O.piece[j] = Number(c.piece)
    }
  }
  // (the ink of a piece of no point of its own, or of its opening point alone, that no reading found, by the text TeX states it
  // sets where its source places it, and with it the boxes of its decoration: unmarkedInkOf)
  for (const c of unmarkedInkOf(pages, units, { glyphs, boxes, classes: classesBy, texts: shown, decorated })) {
    const O = glyphs[c.page]!,
      X = boxes[c.page]!
    for (const j of c.glyphs) {
      O.unit[j] = c.unit
      O.role[j] = ROLE.element
      O.piece[j] = Number(c.piece)
    }
    for (const x of c.boxes) {
      X.unit[x] = c.unit
      X.role[x] = ROLE.element
      X.piece[x] = Number(c.piece)
    }
  }
  const tail = tailInkOf(pages, units, { glyphs, classes: classesBy, inkless })
  for (const c of tail.ink) {
    const O = glyphs[c.page]!
    for (const j of c.glyphs) {
      O.unit[j] = c.unit
      O.role[j] = c.role
      O.piece[j] = c.role === ROLE.element ? Number(c.piece) : -1
    }
  }
  for (const { unit, piece } of tail.unfound) delete classesBy[unit]!.get(piece)!.text
  // (the pieces TeX set before their unit's start point (outsidePieces): whatever they set is no text of the unit's. Read here,
  // before the claims below, which give no glyph to a unit's text, the one thing it reads of the owners)
  const outside = outsidePieces(pages, units, { glyphs })
  // (a paper's macro whose text TeX states and whose ink no reading above found, read by that text where TeX set it: the glyphs
  // there its ink, or the text no text of its, neither the probe's nor the ask's (statedInkOf))
  const byText = statedInkOf(pages, units, { glyphs, classes: classesBy, outside })
  for (const c of byText.ink) {
    const O = glyphs[c.page]!
    for (const j of c.glyphs) {
      O.unit[j] = c.unit
      O.role[j] = ROLE.element
      O.piece[j] = Number(c.piece)
    }
  }
  for (const { unit, piece } of byText.unstated) {
    const c = classesBy[unit]!.get(piece)!
    delete c.text
    delete c.told
  }
  // (the displays TeX set at the units' pieces, once B's glyphs are owned: texDisplaysOf, the one statement every reader after the
  // compile reads of whether an element is a display (the content's kind, the class, the stop; through them locate's held rows,
  // the run-ins below, the part's El.kind, the wire). The ownership above read the marks' class, how each piece was marked: the
  // statement is made of what it owns)
  for (const [i, ids] of texDisplaysOf(pages, glyphs))
    if (i < units.length) stateDisplays(out[i]!.content, ids, units[i]!.pieces, classesBy[i])
  // (each source unit's groups as TeX set them, read off its text glyphs on B, and its run-in labels: marksOf. The unit's id is
  // its source's, none of these)
  const textGlyphs = textGlyphsOf(read.doc, glyphs, turnedOwners)
  units.forEach((u, i) => {
    // (an element whose glyphs are the unit's text: a text macro, its text the probe's; a text symbol, its character, own/own.ts)
    const textOf = (el: Extract<Piece, { t: 'el' }>) =>
      classesBy[i]?.get(el.id)?.text ?? symbolText(el.src) ?? undefined
    const spans = marksOf(out[i]!.content, textGlyphs.get(i) ?? [], out[i]!.spans ?? [], textOf)
    if (spans.length) out[i]!.spans = spans
  })
  // (TeX's \lineskip and \lineskiplimit: the mark probe's, which its log alone holds (compile/paper.ts, the options' `lineskip`,
  // what the plan states); the marked compile's log where the options have none)
  const lineskip = options.lineskip ?? readSkipProbe(log)
  // (TeX's paragraph ends, its `qe<n><code>` points, where the marked compile set them: a paragraph ends before that glyph)
  const paragraphEnds = read.pages.map(({ raw }) => (raw?.paraEnds ?? []).map((x) => x.glyph))
  // (each page's text frame as TeX shipped it: the bodies' statements in the log, LAYOUT_TEX's AXT-BODY, at their points)
  const frames = framesOf(pages, lastTexLog(log))
  // (each unit's \baselineskip and \parskip where its paragraph ends, LAYOUT_TEX's AXT-SKIPS: TeX's paragraph separation there)
  // (and \parskip's shrink where it is of points: TeX's least separation there)
  const skips = [...readSkips(lastTexLog(log))].map(([unit, [baselineskip, parskip, parskipShrink]]) => ({
    unit,
    baselineskip,
    parskip,
    ...(parskipShrink !== undefined ? { parskipShrink } : {}),
  }))
  // (each heading's \@startsection skips and the paper's float, caption and footnote separations, where the marked compile states
  // them: STATEMENTS_TEX's AXT-SECT and AXT-GLUE)
  const heads = [...readHeads(lastTexLog(log))].map(([unit, h]) => ({ unit, ...h }))
  const glues = readGlues(lastTexLog(log))
  const whole = readWhole(lastTexLog(log))
  const bodySides = [...readBodies(lastTexLog(log))].map(([n, b]): [number, 0 | 1 | 2] => [n, b.side])
  const paras = [...readParas(lastTexLog(log))]
  // (each paragraph's measure as TeX breaks it, STATEMENTS_TEX's AXT-MEASURE: those that are not the full \hsize)
  const measures = [...readMeasures(lastTexLog(log))]
    .filter(([, x]) => x.shape || x.hangindent !== 0 || x.leftskip !== 0 || x.rightskip !== 0)
    .map(([para, x]) => ({ para, ...x }))
  // (each placeholder's two points `p<u>.<k>a` and `p<u>.<k>b`, u the unit's index, k its piece's: where the element begins
  // and ends in B's stream)
  const places = placesOf(pages, units.length)
  // (the pieces TeX sets no ink for (inklessPieces), and those TeX's points prove set nothing of their own (boundedEmpty): their
  // span stated empty, by unit index and piece id)
  // (and the pairs' tail arguments TeX's tail samples answered set nothing: probeFactsOf's `tails`, marks.ts tailsSettingNothing)
  const empty = inklessPieces(units, { classes: classesBy, inkless, own: ownCommandsOf(paper) })
  const stated = new Set(empty.map((x) => `${x.unit}|${x.piece}`))
  // (and the placeholders TeX joined to the macro before them, marks.ts joinedPieces: their ink is that macro's, read through by
  // its opening point, and they set nothing apart from it)
  for (const x of [...(probe?.tails ?? []), ...joined])
    if (!stated.has(`${x.unit}|${x.piece}`)) {
      empty.push(x)
      stated.add(`${x.unit}|${x.piece}`)
    }
  for (const x of boundedEmpty(pages, units, { glyphs, boxes })) if (!stated.has(`${x.unit}|${x.piece}`)) empty.push(x)
  return {
    instrument: {
      ink: read.doc,
      units: out,
      glyphs,
      boxes,
      turned: turnedOwners,
      places,
      ...(empty.length ? { empty } : {}),
      ...(outside.length ? { outside } : {}),
      ...(read.recovered.length ? { recovered: read.recovered } : {}),
      tex: {
        ...(lineskip ? { lineskip } : {}),
        paragraphEnds,
        ...(frames.some(Boolean) ? { frames } : {}),
        ...(skips.length ? { skips } : {}),
        ...(heads.length ? { heads } : {}),
        ...(glues.length ? { glues } : {}),
        ...(measures.length ? { measures } : {}),
        ...(whole.length ? { whole } : {}),
        ...(bodySides.length ? { bodySides } : {}),
        ...(paras.length ? { paras } : {}),
      },
      made: { compiler: made.compiler ?? 'pdflatex', tree: made.tree ?? '', front: made.front ?? '' },
    },
    today: { own, inkBase },
  }
}
