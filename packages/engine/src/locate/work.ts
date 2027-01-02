// The record locate's phases work over: the index, built once from the instrument, A's ink and the
// mapping and never written after; the record each phase reads and writes (the order locate.ts calls them in is the contract);
// the types of what locate states (Member, Located, Place); and the names two or more phase files read.
import type { El, Ink, Label, Line, LinkBorder, Piece, Room, Style } from '@readarxiv/format'
import type { Mapping } from '../align/align.ts'
import { setPagesOf, textPagesOf } from '../align/align.ts'
import type { Doc, DocGlyph } from '../doc.ts'
import type { PageInk } from '../ink.ts'
import type { Instrument, InstrumentUnit, PieceClass, TexFrame } from '../instrument.ts'
import { fixedFacesOf } from './facts.ts'
import type { DisplayLine, InkInput, InkStats } from './ink.ts'
import { r2 } from './lines.ts'
import type { DestPoint } from './dests.ts'
import type { TargetKind } from '@readarxiv/format'
import type { PaintedFrame } from './frames.ts'
import type { FloatLine } from './ledger.ts'
import type { Unread } from './unread.ts'
import type { Word } from './words.ts'

/** where a located unit stands on A against B */
export type Place = 'same' | 'shifted' | 'respaced' | 'rebroken'

export interface Member {
  ord: number
  /** the unit it is: the instrument's, or one locate made on A (Located.units) */
  unit: number
  id: string
  kind: string
  /** a babel name's key, for a name's occurrence */
  name?: string
  located: boolean
  /** why it is not located: the class of its first unmatched glyph, `box`, `no ink` or the instrument's why */
  cause?: string
  place?: Place
  /** its ink stays (a kept block): in no group */
  fixed: boolean
  /** its unit is the paper's as it is, never translated (InstrumentUnit.kept): a fixed one holds no text a translation could
   *  stand for (a kept block); a fixed one not kept holds text held for its drawing (a figure text the figure reading keeps, a
   *  cell held for its decorated word, §18.61), which the bundle states unwrapped (bundle.ts stateOf) */
  kept: boolean
  figure: boolean
  /** its elements made of a group set wholly in a face of one pitch on lines of their own (Rule 1 by group, PDF-READER §18.22):
   *  TeX's vertical box, its rows kept where TeX set them as a display's are, by piece id */
  ownRows?: Set<string>
  /** A's glyphs (global) by role; elements by piece id. These nine lists are written by the ownership alone (ownership.ts),
   *  with the owner of each glyph of `text`, `label` and `els`: read-only everywhere else */
  readonly text: readonly number[]
  readonly label: readonly number[]
  readonly els: ReadonlyMap<string, readonly number[]>
  /** A's boxes ([page, index]) by role */
  readonly textBoxes: readonly [number, number][]
  /** the label's boxes on A: what TeX painted in the label's range (an included graphic before its number), one ink with it */
  readonly labelBoxes?: readonly [number, number][]
  readonly elBoxes: ReadonlyMap<string, readonly [number, number][]>
  /** each element box's partner on B ([page index, index]), by piece id, in elBoxes' order: where TeX shipped it in B's stream */
  readonly elBoxesB: ReadonlyMap<string, readonly [number, number][]>
  /** A's turned glyphs ([page, index among the page's turned]): a figure text set turned, a unit whose text TeX set turned */
  readonly turned: readonly [number, number][]
  /** a unit whose text TeX set turned (turned-frames.ts): its elements' turned glyphs by piece id, and its label's */
  readonly turnedEls: ReadonlyMap<string, readonly [number, number][]>
  readonly turnedLabel: readonly [number, number][]
  lines: Line[]
  elements: [string, El][]
  /** the elements (by piece id) of a symbol's class whose ink is not that symbol as its reading draws it (a letter or digit among
   *  its glyphs, or a raise or a drop the reading does not draw): drawn as their ink, a formula's (bundle.ts classed) */
  asInk?: Set<string>
  /** what each of its commands without ink of its own prints in its text, by piece id, where that is known (place.ts
   *  readAsItsSource, which held the unit's words to it): the B glyphs of the text that are its, the text TeX was seen to set for it,
   *  '' nothing. The one reading of it: its element is stated by it (stateSet) */
  sets?: ReadonlyMap<string, readonly number[] | string>
  /** the share an element's faked small capitals are set at, by its id, where its text is in TeX's case for them (facts.ts
   *  elementCase): its style states it (facts-pass, El.style.sc) */
  smallCaps?: Map<string, number>
  /** the elements (by piece id) whose glyphs TeX set on the baseline of the lines they stand on, one baseline a line and no rule or
   *  image among their ink, read for every class (geometry.ts, `level`'s reading for a class of text): what the bundle states an
   *  element's text on its line by (format's el `text`, PDF-READER §18.47); no part carries it */
  onBase?: Set<string>
  labelAt?: Label
  /** where its label stands on none of its lines: TeX's measure for the label's own line (columnsAndMeasures), what its alignment
   *  is read against (facts-pass.ts, Label.align) */
  labelMeasure?: [number, number]
  style: Style
  align: 'j' | 'l' | 'c' | 'r'
  /** a table cell of several lines: how its lines stand in its box, read off A (columns.ts innerOf; Placed.inner, §18.75) */
  inner?: 'l' | 'c' | 'r'
  lead: number
  room: Room
  pages: number[]
  join?: [number] | [number, 1]
  /** a unit whose text TeX set turned, read in its frame (turned-frames.ts): its turn's direction on the page, its lines, lead and room
   *  in the frame's coordinates (its page's turned back by it) */
  frame?: [number, number]
  dir?: [number, number]
  /** a figure text set turned (`dir`): its run, its first glyph's origin, its box's length along `dir` and its room before and
   *  after its box along it (Placed.run; its line is its box on the page), as figure-text.ts tells them */
  run?: [x: number, y: number, length: number, before: number, after: number]
  /** a babel name's own text on A, as the text layer reads it (Placed.plain: S.names tells by it a target word the original's) */
  plain?: string
  /** a babel name TeX set right before a unit on that unit's first line (amsthm's "Proof.", IEEEtran's "Abstract—"): the ord of
   *  the member it leads (Placed.bound: drawn as that member's lead, in its flow before it) */
  leads?: number
  /** the name that leads it, by its ord: its glyphs are its lead's, no ink beside its first line */
  leader?: number
  /** a babel name's counter TeX set after it on its line, where it leads no unit (IEEEtran's "APPENDIX A", "Appendix A:" in a
   *  contents list: Word.counter): its A glyphs, those of its occurrence after its end point on B
   *  (marks/marks.ts `n<occ>.<key>.e`; the wrap gives them the name's group, own/own.ts, marks/names.ts counterAfter) */
  counterA?: number[]
  counter?: [string, Ink]
  /** its first and last glyph on B (global), -1 for none */
  bFirst: number
  bLast: number
  /** the class's marks after its text */
  tail?: [string, Style][]
  /** the groups TeX opened a paragraph at inside it (SpanAt.opens, PDF-READER §18.66), by their open piece's id: that paragraph's
   *  first line */
  spanOpens?: Map<string, number>
  /** paragraphs TeX opened inside it where a group the instrument wrote as its content stood (InstrumentUnit.passed): none is
   *  stated, and lab/pdf/prepare-back/run.mjs fails the paper (Located.stats.opensLost) */
  opensLost?: number
  /** paragraph ends of B inside it (its glyphs on both sides) that state no point (no SpanAt.opens, no El.opens, no forced break,
   *  no first word, no region): where an open or an element stands where the next paragraph begins in the source, and where
   *  plain text does (facts-pass.ts) */
  opensUnstated?: [anchored: number, plain: number]
  /** those ends, each by the line its paragraph opens on and whether anchored (1) or plain (0): the stage's listing */
  opensPlain?: [line: number, anchored: 0 | 1][]
  /** the paragraphs TeX opened inside it, by what states each (facts-pass.ts readOpens): a group's open, an element, a forced
   *  break, a region (a display before it: a block of its own), its first word alone; and how many of them state their first
   *  word (Placed.paras) */
  opensStated?: { span: number; el: number; break: number; region: number; text: number; words: number }
  /** each paragraph TeX opened inside its text by its first word: [the word's offset in the source projection, the line TeX
   *  opened it on] (Placed.paras), ascending */
  paras?: [offset: number, line: number][]
  /** beside `paras`, point by point: the id of the element the point's first word stands directly after in the source
   *  projection, white space alone between, no glyph of it on B at or after the paragraph's end (facts-pass.ts readOpens),
   *  else null; absent where no point names one (Placed.parasAfter) */
  parasAfter?: (string | null)[]
  /** each placed word's (and each element's word's) glyphs on A, global: the word as [its offset, its line] (sentences.ts, beside
   *  `words`): what a paragraph's first glyph on A is found by (facts-pass.ts readOpens). Never stated */
  wordAt?: Map<number, readonly [offset: number, line: number]>
  /** a figure text's runs in another face than its own, by their group's piece id: each one's style, read off its glyphs on A
   *  (ink.ts figureRuns; SpanAt.style) */
  spanStyles?: [string, Style][]
  /** of those, the groups whose glyphs stand at several sizes: each states no size of its own, its style the member's size in
   *  the part (bundle.ts), so that the typesetter draws it at the size the figure text's own rule draws it (docs/PDF-READER.md
   *  §18.114). And a group of a source unit whose face group-style.ts states, likewise (`spanFaces`) */
  spanSeveral?: string[]
  /** the face TeX set its marks in outside every group, where it is not its letters' (group-style.ts; Placed.markFace) */
  markFace?: { bold?: 1; slant?: 1 }
  /** each size declaration at its top level whose run's glyphs share one size (group-style.ts `sizes`): its element's id and
   *  that size, stated as the element's El.size (facts-pass.ts readElements) */
  sizeDecls?: [id: string, size: number][]
  /** a unit made on A's forced breaks (ink-units.ts rule 3b), by piece id: the last glyph (A, global) of the line TeX ended at
   *  each, the break's line (facts-pass.ts readElements); a source unit's break is placed by its point on B instead */
  breakAfter?: ReadonlyMap<string, number>
  /** its groups whose text TeX set in a fill other than the fill around it, read off its glyphs on A (group-style.ts;
   *  SpanAt.colour where the instrument states none): each one's open piece id and fill */
  spanFills?: [string, number][]
  /** its groups whose command names no face and whose own text TeX set in a face other than the face around it, read off its
   *  glyphs on A (group-style.ts; SpanAt.style where the instrument states none): each one's open piece id and style */
  spanFaces?: [string, Style][]
  /** the groups of `spanFaces` whose command names a face (ulem.sty's `\\emph`, upright and underlined): their face is their
   *  glyphs', which the typesetter takes instead of their name's (SpanAt.face) */
  spanNamed?: string[]
  /** its groups' lines TeX drew under or through their text, read off A (group-rules.ts): each one's open piece id and its
   *  rules, SpanAt.rules */
  spanRules?: [string, [offset: number, thickness: number][], colour?: number][]
  /** its groups' fills behind and frames round their text, read off A (group-boxes.ts): each one's open piece id and its box,
   *  SpanAt.box */
  spanBoxes?: [string, GroupBox][]
  /** the facts it carries as read off A's geometry, not stated by TeX */
  read: string[]
  /** its alignment read centred by its own block (facts.ts centredByBlock, a single line's stack): read again on TeX's line once
   *  the flows say which members share it (the row's) */
  byBlock?: true
  /** each line's glyphs on A (global), by line, for the facts read after the lines */
  lineGlyphs: number[][]
  /** where on A a sentence of its may begin: each word of its projection at its first glyph (words.ts; Placed.words), for a
   *  unit lit by sentence */
  words?: Word[]
}

// ---- what locate's last two phases state (floats.ts, targets.ts: link previews, docs/PDF-READER.md §20)
/** why a float has no box: its caption in no bracket (`unbracketed`: longtable's, which defines no \@captype, a \captionof
 *  outside a float), its bracket not closed on its page (`unclosed`), some of its ink on B with no partner on A (`unpaired`),
 *  its ink on two A pages (`pages`), no ink at all (`empty`), its caption not wholly inside its bracket (`caption`), ink on A of
 *  a member of the float outside the box (`outside`), another's glyph inside the box (`foreign`), A ink none of the float's
 *  crossing the box's edge (`cut`) */
export type FloatCause =
  | 'unbracketed'
  | 'unclosed'
  | 'unpaired'
  | 'pages'
  | 'empty'
  | 'caption'
  | 'outside'
  | 'foreign'
  | 'cut'
export type Box4 = [number, number, number, number]
/** a box on a page, x0, y0, x1, y1 (PDF units, y up) */
export type Rect4 = readonly [x0: number, y0: number, x1: number, y1: number]
/** a painted path's colour (0xRRGGBB): its fill's where the page fills it, its stroke's where it strokes it alone (`stroked`);
 *  a stroke's true extent where it is one straight solid line (`edge`, locate.ts paintsOf) */
export interface BoxPaint {
  colour: number
  stroked?: true
  edge?: Rect4
}
/** a group's box as SpanAt.box states it (group-boxes.ts): its outer edges from the group's text (`left` from its first
 *  glyph's start, `right` from its last glyph's end, `up` over its baseline, `down` under it; PDF units at its size on A), the
 *  room between the group's ink and its top and bottom (`pad`: over, under; apart from the room at its sides, which a
 *  fixed-width `\framebox` widens), its fill's colour where it has one, and its frame's rule (thickness, colour) where it has
 *  one */
export interface GroupBox {
  left: number
  right: number
  up: number
  down: number
  pad: [over: number, under: number]
  fill?: number
  rule?: [thickness: number, colour: number]
}
export interface FloatBox {
  /** its bracket's serial (`fs<n>`), -1 for a caption of no bracket */
  serial: number
  /** its page on A (1-based); for a float with no partner there, 0 */
  page: number
  /** its caption's member ord (the outermost bracket's caption where floats nest; of several, the first not a part of
   *  another: subcaption's `sub<type>` caption is its float's part), null where it has none */
  caption: number | null
  /** every caption member inside its bracket, by ord */
  captions: number[]
  /** LaTeX's \@captype as its caption's unit states it (InstrumentUnit.float), null where it has no caption */
  type: string | null
  /** the union of the A partners of every glyph, turned glyph and box between its two points; null with a cause */
  box: Box4 | null
  /** that union where it was made, a box or not (the lab's look at a refusal: never stated in the bundle) */
  union: Box4 | null
  cause: FloatCause | null
  /** the members that own its ink on A, by ord: what is its own beside its partners */
  members: number[]
  /** the measure's counts: A glyphs none of the float's inside `box`; A ink none of the float's crossing its edge; A ink of its
   *  members outside it; B ink with no partner */
  foreign: number
  cut: number
  outside: number
  unpaired: number
}

/** where a destination of A's links lands (targets.ts) */
export interface Landing {
  dest: string
  kind: TargetKind
  page: number
  /** the member's ord (a float's: its caption's) */
  ord: number
  box: Box4
  next?: [page: number, box: Box4]
  /** landed by its name's key (a citation's `cite.<key>`, the entry's \\bibitem's), with the member's ord the point's rule lands
   *  the point on (`geometry`; null where it lands nowhere) and the member the edge reading names where it names another
   *  (`edge`): the lab's count of where the geometric evidence disagrees with the paper's identity; the bundle does not carry it */
  byKey?: { geometry: number | null; edge?: number }
}
/** why a landing is not stated (targets.ts): the evidence contradicts it (a page's anchor `page`, another member's left edge at
 *  its point `edge`, its name's claim another kind `name`, its name claiming nothing and no edge confirming it `unproven`; the
 *  entry its name's key names beginning on another page than the point's, `key`),
 *  or its box cannot hold the whole of what it names (an element TeX set whose ink the bundle does not state `unstated`, what it
 *  names standing in two pieces `pieces`, the box meeting another member's ink `foreign`) */
export type Refusal = 'page' | 'edge' | 'name' | 'unproven' | 'key' | 'unstated' | 'pieces' | 'foreign'

export interface Located {
  /** the units the members are of (a member's `unit` its index here): the instrument's, then those locate made on A (ink.ts:
   *  its ink units, kept blocks and figure texts) */
  units: InstrumentUnit[]
  members: Member[]
  flows: number[][]
  ties: ({ rule: 'cells'; cells: number[][]; head?: 1 } | { rule: 'size'; ords: number[] })[]
  /** the frames of the units whose text TeX set turned (turned-frames.ts): by page and turn, their flows and ties (taken off `flows`
   *  and `ties`), each member's facts in the frame */
  frames: {
    page: number
    dir: [number, number]
    flows: number[][]
    ties: ({ rule: 'cells'; cells: number[][]; head?: 1 } | { rule: 'size'; ords: number[] })[]
  }[]
  links: Map<
    number,
    {
      box: [number, number, number, number]
      to: { url: string } | { dest: string }
      owner?: [number, string]
      text?: string
      label?: 1
      whole?: 1
      page?: number
      border?: LinkBorder
    }[]
  >
  /** each float's box on A, by its brackets on B (floats.ts), and each caption of no bracket, with why it has none */
  floats: FloatBox[]
  /** where each destination of A's links lands (targets.ts), sorted by destination; one that lands on nothing covered is absent */
  targets: Landing[]
  /** the landings the engine does not state (targets.ts: its own evidence contradicts them, or their box cannot hold the whole
   *  of what they name): each destination, the kind it would have had and why not, for the lab's measure; never stated in the
   *  bundle */
  refusedTargets?: [dest: string, kind: TargetKind, cause: Refusal][]
  /** the time phases 17 and 18 took, where a clock was given (LocateOptions.now): the lab's measure of their cost */
  linkMs?: { floats: number; targets: number }
  /** per A page (index p - 1): each glyph's and each box's group (the wrap's plan), null for none */
  groups: { glyphs: (string | null)[]; boxes: (string | null)[]; turned: (string | null)[] }[]
  /** groups that are figure texts' (the wrap writes their runs inside a form in the form) */
  figureGroups: Set<string>
  /** what the ownership's check finds (ownership.ts): each glyph whose owner and the members' lists disagree, and a fixed member's
   *  glyph in a group; read by the package's tests (none found) and lab/pdf/prepare-back/run.mjs (`ownership/<id>.json`) */
  disagreements: Disagreement[]
  /** the lines on A the units made there read as a display's formula (ink.ts DisplayLine), where A's pages were given: what the
   *  lab's stage states a unit absent from the candidate by (lab/pdf/prepare-back/stated.mjs) */
  displays: DisplayLine[]
  /** the lines on A TeX set inside a counted float that no unit owns, read as their float's text by depth alone, where A's pages
   *  were given (ink.ts; the ledger, PDF-READER §18.45): stated beside the units, never read by them; the lab's stage lists
   *  them and its report counts them */
  floatLines: FloatLine[]
  stats: {
    units: number
    located: number
    unlocated: Record<string, number>
    places: Record<Place, number>
    /** the units made on A (ink.ts), where A's pages were given */
    made?: InkStats
    /** the source units kept as artefacts (Rule 1, PDF-READER §18.22), and whether the paper's body face is one of one pitch */
    artefacts?: { units: number; bodyFixed: boolean; groups?: number; read?: number }
    /** paragraphs TeX opened inside a unit where a group the instrument wrote as its content stood (InstrumentUnit.passed), no
     *  group left to state it on (SpanAt.opens): a gate (lab/pdf/prepare-back/run.mjs fails a paper with one) */
    opensLost?: number
    /** paragraph ends of B inside a unit that state no point, by what stands where the next paragraph begins in the source: an
     *  open or an element (`anchored`: a gate, which must count none) or plain text (`plain`: no anchor exists for it) */
    opensUnstated?: { anchored: number; plain: number }
    /** each such end: the member's ord, the line its paragraph opens on, 1 where anchored (the stage lists them) */
    opensPlain?: [ord: number, line: number, anchored: 0 | 1][]
    /** the paragraphs TeX opened inside a unit that state their point, by what states each (Member.opensStated), and how many
     *  state their first word (Placed.paras) */
    opensStated?: { span: number; el: number; break: number; region: number; text: number; words: number }
    /** the units' end marks claimed after their end points (El.end) */
    ends?: number
  }
}

/** what the ownership's check finds (ownership.ts): a glyph a member's lists and the table state otherwise, or a fixed member's
 *  glyph in a group */
export interface Disagreement {
  kind: 'owned, not listed' | 'listed, not owned' | 'listed twice' | 'fixed, in a group'
  /** the glyph: its page (1-based) and its index there */
  page: number
  glyph: number
  /** the member whose list or claim it is, and its role there: 'text', 'label', an element id, '' where it lists none */
  member: number
  role: string
  /** the table's answer: a member's ord, -1 free, -2 held */
  owner: number
  /** a glyph a `takeAsStated` left on one side alone: a fault known before the check and carried as it is, not found by it */
  carried?: true
}

/** locate's index: built once by `open` from the instrument, A's ink and the mapping, never written after; every phase reads it */
export interface Index {
  readonly ins: Instrument
  readonly inkA: Doc
  readonly m: Mapping
  /** B's ink (the instrument's) */
  readonly B: Doc
  /** B's glyphs, all pages */
  readonly NB: number
  /** each B glyph's unit (-1 none), role and piece (-1 none), and page (1-based), by global index */
  readonly unitB: Int32Array
  readonly roleB: Uint8Array
  readonly pieceB: Int32Array
  readonly pageB: Int32Array
  /** each A glyph's page (1-based), by global index */
  readonly pageA: Int32Array
  /** each placeholder's span on B by `unit|piece`, NaN for a side the instrument does not state */
  readonly placeSpan: ReadonlyMap<string, [number, number]>
  /** the pieces the instrument states set no ink (`empty`), and those TeX set outside their unit's text (`outside`) */
  readonly emptyPiece: ReadonlySet<string>
  readonly outsidePiece: ReadonlySet<string>
  /** a glyph of A or B by global index; with its page */
  readonly gA: (a: number) => DocGlyph
  readonly gB: (b: number) => DocGlyph
  readonly atA: (a: number) => { page: number; g: DocGlyph }
  readonly atB: (b: number) => { page: number; g: DocGlyph }
  /** each instrument unit's B glyphs (global), boxes ([page index, index]) and turned glyphs ([page index, index]) */
  readonly glyphsOf: ReadonlyMap<number, number[]>
  readonly boxesOf: ReadonlyMap<number, [number, number][]>
  readonly turnedOf: ReadonlyMap<number, [number, number][]>
  /** where TeX ended each of B's paragraphs (Instrument.tex.paragraphEnds): the glyph after the end (global), rising, each once
   *  (two paragraphs ended with nothing set between them, a box's last and the one around it, end at one position) */
  readonly paraEnds: readonly number[]
  /** the A pages our compile sets (setPagesOf) */
  readonly setA: readonly boolean[]
  /** the A pages on which TeX set text of its own (textPagesOf): on any other, no figure text is made (ink.ts) */
  readonly textA: readonly boolean[]
  /** the faces of one pitch, read off A's glyphs (facts.ts fixedFacesOf) */
  readonly fixedFaces: ReadonlySet<string>
  /** each A page's text frame as TeX shipped it (framesOnA) */
  readonly framesA: ReadonlyMap<number, TexFrame>
  /** each A page's closed painted paths that hold text, seen or not (frames.ts framesOnPage), by page (1-based): a member's frame
   *  is read from them (geometry.ts rooms, facts-pass.ts readRoom) */
  readonly paintedA: ReadonlyMap<number, readonly PaintedFrame[]>
  /** each A page's painted paths' colours by box index, a stroke's true extent with its (locate.ts paintsOf), by page
   *  (1-based): a group's line's colour is read from them (geometry.ts readGroupRules), a group's fill and frame (groupBoxes) */
  readonly paintsA: ReadonlyMap<number, ReadonlyMap<number, BoxPaint>>
}

/** the artefacts' reading the units made on A take (artefacts.ts): whether a unit set wholly in a face of one pitch is kept as
 *  an artefact (the paper's body face is none of them), and the test a figure text is kept by */
interface Pitch {
  artefacts: boolean
  figureArtefact: (text: readonly number[], turned: readonly [number, number][]) => boolean
}

/**
 * The record locate's phases work over. Each shared field has one writer, named here with its readers (phases by their number
 * in the order locate.ts calls them); those `open` makes are the record from the start, those of `Assigned` are assigned once
 * by their writer and read through `field`, which throws where the writer has not run:
 * - `headings`: written by 1 placeUnits (place.ts); read by 4 unitsMadeOnA.
 * - `jointPiece`: written by 4 unitsMadeOnA; read by 6 lineGeometry.
 * - `displays`, `floatLines`: written by 4 unitsMadeOnA; read by close.
 * - `readBy`: written by 4 unitsMadeOnA; read by 4b abstractTitles and 8 frameMeasures.
 * - `trailSep`, `runShared`: written by 2 claimTrails; read by 6 lineGeometry.
 * - `pitch`: written by 3 keepArtefacts; read by 4 unitsMadeOnA.
 * - `flows`, `ties`: written by 13 flowsAndTies; read by 14 rowAligns and close (`flows`), close (`ties`).
 * - `links`: written by 15 linksOnA; read by close.
 * Three fields have several writers, and are named so: `members` (pushed by 1 and 4; their glyph and box lists written by
 * the ownership alone, through which 1 placeUnits, 2 claimTrails, 3 keepArtefacts, 4 unitsMadeOnA and 9 endMarks
 * claim; their other facts by the phases after), `units` (written by 3 and 4), `stats` (by 3, 4, 9 and close). The ownership
 * of A's glyphs is no field: locate makes it and hands each phase the face it may use (ownership.ts).
 */
export interface Work {
  readonly ix: Index
  readonly members: Member[]
  readonly units: InstrumentUnit[]
  readonly stats: Located['stats']
  /** the headings a macro sets before a paragraph the source states without them (unread.ts), each with that paragraph: once it
   *  is made, the paragraph's first glyph on B is `bFirst`, past it */
  readonly headings: (Unread & { body: Member; bFirst: number })[]
  readonly jointPiece: Set<string>
  readonly displays: DisplayLine[]
  readonly floatLines: FloatLine[]
  /** the fields one phase assigns once (`assign`), read through `field` */
  readonly assigned: Partial<Assigned>
}

/** the fields of the record one phase assigns once (Work's comment names each one's writer and readers) */
interface Assigned {
  /** the members the page is read by: all but the wholes no source unit is (unread.ts), which change nothing of the others */
  readBy: readonly Member[]
  trailSep: Map<number, number>
  /** the pieces after an author's name whose ink is the run their first piece holds (trails.ts runOf), by `${unit}|${piece}` */
  runShared: Set<string>
  pitch: Pitch
  flows: number[][]
  ties: Located['ties']
  links: Located['links']
}

/** a field one phase assigns, read: it throws where the phase that writes it has not run (locate's order is the contract) */
export function field<K extends keyof Assigned>(w: Work, k: K): Assigned[K] {
  const v = w.assigned[k]
  if (v === undefined) throw new Error(`locate: ${k} read before the phase that writes it ran`)
  return v
}

/** a field one phase assigns, written: once, by that phase */
export function assign<K extends keyof Assigned>(w: Work, k: K, v: Assigned[K]): void {
  if (w.assigned[k] !== undefined) throw new Error(`locate: ${k} assigned twice`)
  w.assigned[k] = v
}

export interface LocateOptions {
  /** each A page's annotations as PDF.js gives them (getAnnotations), for the links */
  annotations?: (unknown[] | null)[]
  /** each A page as pageInk read it (read.ts `raw`): given, locate makes the units no source unit is on A (ink.ts) */
  pages?: (PageInk | null)[]
  /** the pages are locate's (prepareBack's, unless it keeps them): it lets each go (its entry null) once the ink step has read it,
   *  and each page's shapes once its figure texts are read; untaken, it reads them and leaves them as they are */
  take?: boolean
  /** what the front half reads of an ink unit's pieces (the adapter's classesOf) */
  classesOf?: InkInput['classesOf']
  /** each A page's closed painted paths that hold text (frames.ts framesOnPage), where the raw pages are not given (`pages`):
   *  read from them where they are */
  frames?: (readonly PaintedFrame[] | null)[]
  /** each A page's painted paths' colours by box index (locate.ts paintsOf), where the raw pages are not given (`pages`): read
   *  from them where they are */
  paints?: (ReadonlyMap<number, BoxPaint> | null)[]
  /** every destination A's links name, resolved on A (dests.ts destinationsOf), by its key as Link.to.dest writes it: where each
   *  lands is the last phase's (targets.ts). None given, no destination lands */
  dests?: ReadonlyMap<string, DestPoint | null>
  /** how many members the paper's documents before this one have (documents.ts): its own are numbered after them */
  membersBefore?: number
  /** a clock: given, locate states how long its link phases took (Located.linkMs) */
  now?: () => number
}

/** the record of a locate: its index, and the fields the phases fill from the start */
export function open(
  ins: Instrument,
  inkA: Doc,
  m: Mapping,
  paintedA: ReadonlyMap<number, readonly PaintedFrame[]> = new Map(),
  paintsA: ReadonlyMap<number, ReadonlyMap<number, BoxPaint>> = new Map(),
): Work {
  const B = ins.ink
  const NB = m.offB[B.pages.length] as number
  const NA = m.offA[inkA.pages.length] as number
  // flat owners of B, and each document's glyph by global index
  const unitB = new Int32Array(NB).fill(-1)
  const roleB = new Uint8Array(NB)
  const pieceB = new Int32Array(NB).fill(-1)
  const pageB = new Int32Array(NB)
  B.pages.forEach((pg, p) => {
    const o0 = m.offB[p] as number
    const ow = ins.glyphs[p]
    for (let j = 0; j < pg.glyphs.length; j++) {
      pageB[o0 + j] = p + 1
      if (!ow) continue
      unitB[o0 + j] = ow.unit[j] as number
      roleB[o0 + j] = ow.role[j] as number
      pieceB[o0 + j] = ow.piece[j] as number
    }
  })
  // (each placeholder's span on B between its two points (the marked compile's p<unit>.<piece>a and b), global, by unit and piece;
  // NaN for a side the instrument does not state)
  const placeSpan = new Map<string, [number, number]>()
  for (const pl of ins.places ?? []) {
    const k = `${pl.unit}|${pl.piece}`
    const at = (m.offB[pl.page - 1] as number) + pl.glyph
    const was = placeSpan.get(k)
    if (!pl.end) placeSpan.set(k, [at, was?.[1] ?? Number.NaN])
    else placeSpan.set(k, [was?.[0] ?? Number.NaN, at])
  }
  // (the pieces TeX said set no ink, or whose points prove they set none of their own: the instrument's `empty`; and those TeX
  // set before their unit's start point, outside its text: its `outside`)
  const emptyPiece = new Set((ins.empty ?? []).map((x) => `${x.unit}|${x.piece}`))
  const outsidePiece = new Set((ins.outside ?? []).map((x) => `${x.unit}|${x.piece}`))
  // (an ink unit's elements of no kept run of its (inkOf: each element its own run's; an echoed unit's that sets nothing, for which
  // the ink unit has no run): none of their own, as the instrument's `empty` states it of a source unit's piece; by unit and
  // piece. One whose run's glyphs another unit owns is not found)
  const jointPiece = new Set<string>()
  const pageA = new Int32Array(NA)
  inkA.pages.forEach((pg, p) => {
    for (let j = 0; j < pg.glyphs.length; j++) pageA[(m.offA[p] as number) + j] = p + 1
  })
  const gA = (a: number): DocGlyph => {
    const p = (pageA[a] as number) - 1
    return inkA.pages[p]!.glyphs[a - (m.offA[p] as number)]!
  }
  const gB = (b: number): DocGlyph => {
    const p = (pageB[b] as number) - 1
    return B.pages[p]!.glyphs[b - (m.offB[p] as number)]!
  }
  const atA = (a: number) => ({ page: pageA[a] as number, g: gA(a) })
  const atB = (b: number) => ({ page: pageB[b] as number, g: gB(b) })

  // each unit's B glyphs and boxes
  const glyphsOf = new Map<number, number[]>()
  for (let b = 0; b < NB; b++) {
    const u = unitB[b] as number
    if (u < 0) continue
    const l = glyphsOf.get(u)
    if (l) l.push(b)
    else glyphsOf.set(u, [b])
  }
  const paraEnds = [
    ...new Set((ins.tex.paragraphEnds ?? []).flatMap((l, p) => l.map((g) => (m.offB[p] as number) + g))),
  ].sort((x, y) => x - y)
  const boxesOf = new Map<number, [number, number][]>()
  B.pages.forEach((pg, p) => {
    const ow = ins.boxes[p]
    if (!ow) return
    for (let x = 0; x < pg.kinds.length; x++) {
      const u = ow.unit[x] as number
      if (u < 0) continue
      const l = boxesOf.get(u)
      if (l) l.push([p, x])
      else boxesOf.set(u, [[p, x]])
    }
  })

  const turnedOf = new Map<number, [number, number][]>()
  ;(ins.turned ?? []).forEach((ow, p) => {
    for (let j = 0; j < ow.unit.length; j++) {
      const u = ow.unit[j] as number
      if (u < 0) continue
      const l = turnedOf.get(u)
      if (l) l.push([p, j])
      else turnedOf.set(u, [[p, j]])
    }
  })
  /** the instrument's units, then those made on A */
  const units: InstrumentUnit[] = [...ins.units]
  const members: Member[] = []
  const displays: DisplayLine[] = []
  const floatLines: FloatLine[] = []
  const stats: Located['stats'] = {
    units: ins.units.length,
    located: 0,
    unlocated: {},
    places: { same: 0, shifted: 0, respaced: 0, rebroken: 0 },
  }
  // (the A pages our compile sets: a page with a glyph paired with B's, or a turned one (setPagesOf))
  const setA = setPagesOf(m)
  // (the A pages on which TeX set text of its own: a glyph paired with one of a B page that holds a unit's glyph, or one TeX
  // shipped in a body or a float that is no included graphic's)
  const textA = textPagesOf(ins, m)
  // (the faces of one pitch, read off A's glyphs (facts.ts fixedFacesOf): what the artefacts read a unit's text by)
  const fixedFaces = fixedFacesOf(inkA.pages.flatMap((pg) => pg.glyphs))
  // (each A page's text frame as TeX shipped it, B's carried onto A by its partners)
  const framesA = framesOnA(ins.tex.frames, B, m, pageA, gA, gB)
  return {
    ix: {
      ins,
      inkA,
      m,
      B,
      NB,
      unitB,
      roleB,
      pieceB,
      pageB,
      pageA,
      placeSpan,
      emptyPiece,
      outsidePiece,
      gA,
      gB,
      atA,
      atB,
      glyphsOf,
      paraEnds,
      boxesOf,
      turnedOf,
      setA,
      textA,
      fixedFaces,
      framesA,
      paintedA,
      paintsA,
    },
    members,
    units,
    stats,
    headings: [],
    jointPiece,
    displays,
    floatLines,
    assigned: {},
  }
}

/** the kinds of the author block's units (source/latex-front.ts AUTHOR_KINDS: its names and its places) */
export const AUTHOR_KINDS = new Set(['author', 'affiliation'])
/** the classes of an element the typesetter draws from the ink TeX set for it (its reading's VISIBLE, a symbol aside: drawn from
 *  its source where it has no ink): one of no ink states which of three it is, TeX set nothing for it (El.text ''), it stands
 *  outside the unit's text (El.keep), or neither (its ink not found: the typesetter leaves its unit the original's) */
/** an element as the bundle states it (bundle.ts; targets.ts reads it so too): with what its source says of it (the
 *  instrument's PieceClass): its class as its kind, and the rest where set; `asInk`, a symbol whose ink locate found not that symbol as its reading draws it (Member.asInk): a formula's, `other`, drawn
 *  as its ink, no symbol's drawing (2610.10069v1 p20's `$\vs^*$`, read as "*" on the baseline, its bold s lost) */
export function classed(el: El, c: PieceClass | undefined, asInk = false): El {
  if (!c) return el
  // (a symbol TeX set nothing of its own for, El.text '': its sign is in the ink of the piece before it, or there is none; to
  // draw it from its source would set it twice)
  if (c.cls === 'symbol' && !el.ink.length && el.text === '') return { ink: el.ink, kind: 'zero' }
  const out: El = { ...el, kind: asInk && c.cls === 'symbol' ? 'other' : c.cls }
  if (c.unknown) out.unknown = 1
  // (the source's copy text, but where locate states the page's: a URL's, its glyphs' text, which its break points count in)
  if (c.copy && out.copy === undefined) out.copy = c.copy
  if (c.sym && !asInk) out.sym = c.sym[1] ? [c.sym[0], 1] : [c.sym[0]]
  if (c.mark) out.mark = 1
  if (c.literal) out.literal = 1
  if (c.glue) out.glue = c.glue[2] ? [c.glue[0], c.glue[1], 1] : [c.glue[0], c.glue[1]]
  if (c.cmd !== undefined) out.cmd = c.cmd
  if (c.bare) out.bare = 1
  if (c.brk) out.brk = 1
  if (c.note !== undefined) out.note = c.note
  if (c.same !== undefined) out.same = c.same
  if (c.colour !== undefined) out.colour = c.colour
  if (c.nested) out.nested = 1
  if (c.tie) out.tie = 1
  return out
}

export const INKED_CLASSES = new Set(['cite', 'num', 'other', 'display', 'macro', 'umacro'])

/** States an element of no ink, `stated` its class, by what TeX set for it (`set`, Member.sets): '' nothing in the unit's text; the
 *  text it was seen to set; outside the unit's text, before its start (`outside`, the instrument's): El.keep, its ink never erased.
 *  Neither, of a class drawn from its ink: its ink was not found, and the typesetter leaves the unit the original's. An empty ink
 *  read as TeX's nothing would leave 2608.25210v2 p7's algorithm erased under one line, 2402.10294v1's reference [1] drawn without
 *  its year. A symbol is drawn from its source, but where its sign is in the ink of the piece before it (2509.03767v1's
 *  `\Ri$\sim$3.9`, its ∼ drawn twice), and where TeX set it before the unit's start, as a space there: the unit's edge the start mark
 *  passes over, its ink the original's, kept with the label (PDF-READER §18.83; 2610.19159v1's 44 items of a hand-made list,
 *  `\noindent\textbullet\ The …`, read "• •") */
export function stateSet(el: El, stated: string, set: readonly number[] | string | undefined, outside: boolean) {
  if (el.ink.length || el.text !== undefined) return
  const inked = INKED_CLASSES.has(stated)
  if (set === '' && inked) el.text = ''
  else if (outside && (inked || stated === 'symbol' || stated === 'space')) el.keep = 1
  else if (typeof set === 'string' && (inked || (set === '' && stated === 'symbol'))) el.text = set
}

/** a unit's pieces by id, spans opened */
export function piecesOf(content: readonly Piece[], out = new Map<string, Piece>()): Map<string, Piece> {
  for (const p of content) {
    if (p.t === 'el' || p.t === 'unit') out.set(p.id, p)
    else if (p.t === 'span') {
      out.set(p.id, p)
      piecesOf(p.content, out)
    }
  }
  return out
}

/** the letters of a text, a modifier letter aside (a spacing accent TeX sets as a glyph of its own: ˇ, ˆ), a decomposed character's
 *  marks aside (č is one letter, as its source's \\v{c} is) */
export const lettersIn = (t: string): number => (t.normalize('NFKD').match(/[\p{Lu}\p{Ll}\p{Lt}\p{Lo}]/gu) ?? []).length

/** Each index of lo..hi with no partner that stands between two with one, with `pv` the last paired index before it and `nx` the
 * first after it. One walk: `pv` is the last paired index passed, `nx` found once for the whole run of unpaired indices it ends,
 * so each index is read at most twice (linear in the span; a walk back and forth from each unpaired index is quadratic in its run;
 * the units made on A walk alike, page-units.ts) */
export function eachBetweenPaired(
  lo: number,
  hi: number,
  paired: (i: number) => boolean,
  visit: (i: number, pv: number, nx: number) => void,
): void {
  let pv = lo - 1
  let nx = lo - 1
  for (let i = lo; i <= hi; i++) {
    // (`nx`, once found, is paired: not read again)
    if (i === nx || paired(i)) {
      pv = i
      continue
    }
    if (i > nx) {
      nx = i + 1
      while (nx <= hi && !paired(nx)) nx++
    }
    if (pv >= lo && nx <= hi) visit(i, pv, nx)
  }
}

/** whether a run-in lead's line and the line TeX set after it stand in one column as columnsAndMeasures reads them: the same,
 *  or either over both (2). One rule for a name that leads a unit and a run-in head before its paragraph: on a one-column page
 *  that reads as two (a table's cells on both halves, 1706.03762v7 p10), the head's line keeps to the left half and its
 *  paragraph's first line, after it on its row, spans both. Members a tabular row sets side by side (an author block's names,
 *  the middle one over the page's middle, 1706.03762v7 p1) are no lead and its text: their columns must be the same */
export const sameColumn = (a: number, b: number) => a === b || a === 2 || b === 2
/** an author's call the marked compile states: the point `<i>c` before the command or the \and that opens unit i's block */
export const CALL = /^\d+c$/
/** a unit's start or end mark: `<i>s`, `<i>e`, a heading's `h<i>…`, a cell's `t<i>…` */
export const UNIT_MARK = /^[ht]?\d+[se]$/
/** a body's or a float's bracket in B's stream (LAYOUT_TEX) */
export const BRACKET = /^[bf][se]\d+$/

/** a glyph stands on a row where its baseline is within this share of the row's size of the row's (ink between two lines and a
 *  label on its line, flows.ts, geometry.ts; a unit's head on its first line, end-marks.ts) */
export const ON_ROW = 0.4

/** a member's own ink that goes with its lines, set anew where its translation is laid: the glyphs (A's, global) of its text,
 *  its label and its elements but those whose ink stays where TeX set it (El.keep), and the boxes (`page|index`, the page's
 *  numbered from 1) of its text and those elements. Ink between two of its lines that is its own (an underline under its line,
 *  a script reaching down) is no other's: no run of its lines ends at it (Room.runs, geometry.ts roomOf; a paragraph TeX opened
 *  there, facts-pass.ts readOpens). Read after lineGeometry, which states its elements */
export function travellingInk(mem: Member): { glyphs: Set<number>; boxes: Set<string> } {
  const kept = new Set(mem.elements.filter(([, el]) => el.keep).map(([id]) => id))
  const glyphs = new Set<number>([...mem.text, ...mem.label])
  const boxes = new Set(mem.textBoxes.map(([p, j]) => `${p}|${j}`))
  for (const [id, l] of mem.els) if (!kept.has(id)) for (const a of l) glyphs.add(a)
  for (const [id, l] of mem.elBoxes) if (!kept.has(id)) for (const [p, j] of l) boxes.add(`${p}|${j}`)
  return { glyphs, boxes }
}

/** the unit's own text line an ink stands on (the line TeX set it on: a radical's glyph origin is at its bar, a subscript's below
 *  the line, a footnote's mark raised over it): of its text lines on the ink's page whose band (its fonts' boxes, half a point
 *  out) the ink, `lo` to `hi`, meets, the one nearest its own baseline; -1 for none */
export function standsOn(lines: readonly Line[], page: number, lo: number, hi: number, own: number): number {
  let best = -1
  let d = Number.POSITIVE_INFINITY
  lines.forEach((l, j) => {
    if (l[9] & 1 || l[0] !== page || hi < l[6] - 0.5 || lo > l[5] + 0.5) return
    const e = Math.abs(l[4] - own)
    if (e < d) {
      d = e
      best = j
    }
  })
  return best
}

/**
 * Each A page's text frame as TeX shipped it (Instrument.tex.frames, B's pages), by A page: a B page's frame on the A page its
 * glyphs' partners stand on most, moved by the shift along x most of them share (the page set elsewhere as a whole; none where
 * A and B share their geometry, arXiv's compile of the same source, nor on a page TeX set its lines apart on A and B: a list
 * of figures whose entries' numbers differ in width moved most of its words by 3 pt and its numbers by none, 2610.19274v1
 * p67, a median of them 1.9 pt), the B page with the most partners there where two land on one
 */
function framesOnA(
  frames: readonly (TexFrame | null)[] | undefined,
  B: Doc,
  m: Mapping,
  pageA: Int32Array,
  gA: (a: number) => DocGlyph,
  gB: (b: number) => DocGlyph,
): Map<number, TexFrame> {
  const out = new Map<number, TexFrame>()
  const most = new Map<number, number>()
  if (!frames?.length) return out
  frames.forEach((f, pb) => {
    if (!f || !B.pages[pb]) return
    const o0 = m.offB[pb] as number
    const dx = new Map<number, number[]>()
    const dy = new Map<number, number[]>()
    for (let j = 0; j < B.pages[pb]!.glyphs.length; j++) {
      const a = m.bToA[o0 + j] as number
      if (a < 0) continue
      const pa = pageA[a] as number
      ;(dx.get(pa) ?? dx.set(pa, []).get(pa)!).push(gA(a).x0 - gB(o0 + j).x0)
      ;(dy.get(pa) ?? dy.set(pa, []).get(pa)!).push(gA(a).y - gB(o0 + j).y)
    }
    let best = 0
    let on: number[] = []
    for (const [pa, d] of dx)
      if (d.length > on.length) {
        best = pa
        on = d
      }
    if (!best || on.length <= (most.get(best) ?? 0)) return
    // (the shift most of them share, along x and, for the text block's bottom, along y; none where none is shared)
    const shared = (ds: readonly number[]) => {
      const by100 = new Map<number, number>()
      for (const d of ds) by100.set(r2(d), (by100.get(r2(d)) ?? 0) + 1)
      let v = 0
      for (const [d, n] of by100) if (2 * n > ds.length) v = d
      return v
    }
    const shift = shared(on)
    const by = (x: [number, number]): [number, number] => [r2(x[0] + shift), r2(x[1] + shift)]
    most.set(best, on.length)
    out.set(best, {
      block: by(f.block),
      columns: f.columns.map(by),
      ...(f.foot !== undefined ? { foot: r2(f.foot + shared(dy.get(best) ?? [])) } : {}),
    })
  })
  return out
}
