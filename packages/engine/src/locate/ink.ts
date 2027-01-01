// The units no source unit is, made on arXiv's page (PDF-READER §19.10): the running heads
// and feet, contents and lists, notes and orphan text, a biblatex entry's lines (ink units), the kept blocks, and the text inside a
// figure (figure texts), cut and kinded by the ink makers — ledgerOf, inkUnitsOf, keptUnitsOf and figureUnitsOf (ledger.ts,
// ink-units.ts, figure-text.ts) — run over A's page in place of
// B's: A's glyphs, each owned where a source unit owns it (its partner's owner on B, or locate's claim: a located member's, a held
// glyph), every other free, those B never printed among them (a page our compile never makes, a second top-level file's; on a
// page it sets, a glyph it never printed is arXiv's ink, which the figure reading takes none of: `ARXIV_INK`); and B's marks
// (its points, paragraphs and their ends, regions, pictures) carried onto A's stream through the mapping. What the
// instrument states is source units alone: these are made here, each a unit of the instrument's shape (its id format's unitId
// over its kind and content; an ink unit's echo, its alignment as TeX set its paragraph, a figure text's set and direction,
// a kept block fixed) with its ink on A.
import { type KnownKind, type Piece, type Style, unitId } from '@readarxiv/format'
import type { Mapping } from '../align/align.ts'
import type { Doc, DocGlyph, DocPoint } from '../doc.ts'
import { glyphWith } from '../glyph.ts'
import { displayTextMask, inDisplay, type PageInk, regionMask } from '../ink.ts'
import type { Instrument, InstrumentUnit, PieceClass, SpanClass } from '../instrument.ts'
import { keptAsWritten, paperNamesOf } from '../instrument/language.ts'
import { runIns } from '../marks/run-ins.ts'
import { type AuthorBlock, authorBlockOf } from './author-block.ts'
import { copyRunsOf, type FigureText, figureLinesOf, type LinesWork, textOf as lineTextOf } from './figure-lines.ts'
import {
  changeOf,
  faceKeyOf,
  type StyleGlyph,
  styleKeyOf,
  styleOf as glyphStyleOf,
  turnedStyleGlyph,
  oneSize,
  unitSize,
} from './facts.ts'
import { identifiersIn } from '../source/latex-front.ts'
import { figureGroup, figureUnitsOf, SPACE_GAP } from './figure-text.ts'
import {
  statedClassOf as classOf,
  claimInk,
  type InkLink,
  inkUnitsOf,
  keptUnitsOf,
  type TodayInkUnit,
  UNIT_FLAG,
} from './ink-units.ts'
import { type Annotation, annotationOf, pointsOf } from './annotations.ts'
import { captionsOf, type PageLink, type Unread, unreadUnits } from './unread.ts'
import { type FloatLine, inkLeft, ledgerOf, type TodayPage, type TodayPiece, type TodayUnit } from './ledger.ts'

/** the owner the figure reading's input gives arXiv's ink (PDF-READER §18.27): on a page of A our compile sets, a glyph it never
 *  printed — arXiv's margin stamp, which its newer pages show inside a form of arXiv's — is no text the paper's TeX set, and so
 *  no figure glyph: never a unit, never sent, erased or lit, the page's ink where it stands */
const ARXIV_INK = 'a'

/** the owner the ink makers' input gives every glyph, level and turned, no source unit owns on a page on which TeX set no text
 *  of its own (align.ts textPagesOf: a page of a PDF the "source" includes whole, pdfpages' \includepdf, a full page of a PDF of
 *  text, a page arXiv joins from a file our compile never makes): read from the page's ink alone, its prose is cut by a spacing
 *  rule, its tables read as prose, its notes and its head by where they stand, and the figure reading, made for the words inside
 *  a figure, cannot state the paragraphs, formulas and citations of a page of prose; so the page is the original's, no unit of
 *  any kind made of it (no ink unit, kept block or figure text: its running head, its notes and the labels of a figure that
 *  page holds alone among them), its ink standing as arXiv drew it (PDF-READER §19.12) */
const INCLUDED = 'i'

/** a figure text's anchor as an alignment: its start's, its centre's, its end's (Placed.align) */
const ALIGN_OF = { start: 'l', centre: 'c', end: 'r' } as const

/** a unit made on A and its ink there: its text glyphs (global, stream order), its label's (an ink unit's leading mark, which its
 *  text does not say), its placeholders' glyphs (the element `ph`), its turned glyphs ([page, index]) and its boxes ([page,
 *  index]) */
interface Made {
  unit: InstrumentUnit
  text: number[]
  label?: number[]
  ph: number[]
  phId: string | null
  turned: [number, number][]
  textBoxes: [number, number][]
  elBoxes: [number, number][]
  /** a figure text's groups of its runs in another face (figureRuns): each one's style, its glyphs', by its piece id */
  spanStyles?: [string, Style][]
  /** of those, the groups whose glyphs stand at several sizes (figureRuns): each states no size of its own, the part's style
   *  the member's size (bundle.ts), so that it is drawn at the size the figure text's own rule draws it */
  spanSeveral?: string[]
  /** an ink unit's elements of a kept run, each its own (by piece id): the run's glyphs the claim gave the unit's placeholders
   *  (inkUnitsOf's `glyphs.runs`; none where another unit owns them all) and the rules the claim gave them that stand nearest
   *  its glyphs */
  els?: Map<string, { glyphs: number[]; boxes: [number, number][] }>
  /** an ink unit's forced breaks (by piece id): the last glyph of the line TeX ended at each (inkUnitsOf's `glyphs.breaks`) */
  breaks?: Map<string, number>
}

export interface InkInput {
  ins: Instrument
  inkA: Doc
  /** A's pages as pageInk read them (read.ts `raw`), null for a page not read; with `take`, the ink step's own: each let go
   *  (the array's entry null) once its TodayPage is made of it, and each page's shapes once its figure texts are read */
  raws: (PageInk | null)[]
  take?: boolean
  m: Mapping
  pageA: Int32Array
  /** whether a glyph of A (global) is a source unit's: its partner's owner on B, a located member's claim, a held glyph */
  owned: (a: number) => boolean
  /** the headings a macro sets before their paragraphs, held among the `owned` (place.ts): each a unit of its own (unread.ts) */
  headings?: readonly Unread[]
  /** whether a member's list holds box `i` of A's page `p` already (a mark a name's trail took): no ink unit's rule to claim */
  boxTaken: (p: number, i: number) => boolean
  /** the pages of A our compile sets (align.ts setPagesOf): on one, a glyph with no partner on B is arXiv's ink */
  setA: readonly boolean[]
  /** the pages of A on which TeX set text of its own (align.ts textPagesOf): on any other, every glyph is an included file's
   *  or arXiv's, and no unit of any kind is made of it (`INCLUDED`) */
  textA: readonly boolean[]
  /** what the front half reads of an ink unit's pieces (the instrument adapter's classesOf), where it is given */
  classesOf?: ((pieces: TodayPiece[]) => [string, PieceClass][]) | undefined
  /** whether glyphs (A's, global; a figure text's turned ones by [page, index]) are an artefact: set wholly in a face of one
   *  pitch where the paper's body face is not one (locate.ts, Rule 1, PDF-READER §18.22); a figure text so set is kept */
  artefact?: ((text: readonly number[], turned: readonly [number, number][]) => boolean) | undefined
  /** the source unit a glyph of A (global) is, -1 none: where it is given, the author block under the title is read
   *  (author-block.ts) */
  ownerOf?: ((a: number) => number) | undefined
  /** the source units whose only place on A is a paragraph that sets a unit again (members.ts SET_AGAIN): no place of their own,
   *  as one that owns no glyph of A has none (the ink units' rule 8, inkUnitsOf `unplaced`) */
  released?: ReadonlySet<number> | undefined
  /** the faces the document sets at one pitch (facts.ts fixedFacesOf), where Rule 1 keeps such text: a figure's run goes into
   *  or out of none of them (figure-text.ts figureUnitsOf `fixed`, PDF-READER §18.22) */
  fixed?: ReadonlySet<string> | null | undefined
  /** each A page's annotations as PDF.js gives them (LocateOptions.annotations): a link over part of an ink unit's text is a
   *  group of it (inkUnitsOf `links`, PDF-READER §19.10) */
  annotations?: readonly (readonly unknown[] | null)[] | undefined
}

/**
 * Each page's link annotations as the ink units read them (InkLink, PDF-READER §19.10): the open of a group whose source names the
 * annotation's target, `\href{<its address, TeX's specials escaped>}{` or `\hyperlink{<its destination's name>}{`, and the glyphs
 * of the page (`pages`, the ink units' own) it holds by glyph point. Only where the part reads that source back as the
 * annotation's target (linkTargetOf, compared as the typesetter compares two: an address in the WHATWG parser's form), so that the
 * typesetter pairs the two by target: an explicit destination (an array, no name), an address with a brace or a backslash, or
 * one that parses as no absolute URL, none
 */
function inkLinksOf(
  annotations: readonly (readonly unknown[] | null)[] | undefined,
  pages: readonly TodayPage[],
): PageLink[][] | null {
  if (!annotations?.length) return null
  return annotations.map((list, i) => {
    // (the ink makers' page (TodayPage), its glyphs the ink units' own: InkPage's)
    const G = pages[i]?.glyphs as readonly { u: string; x0: number; x1: number; y: number }[] | undefined
    if (!list?.length || !G) return []
    const out: PageLink[] = []
    for (const an of list as Annotation[]) {
      const read = annotationOf(an)
      const pts = read ? pointsOf(G, read) : []
      if (!read || !pts.length) continue
      let src: string | null = null
      if ('url' in read.to) src = `\\href{${read.to.url.replace(/[#%_&~$]/g, '\\$&')}}{`
      else {
        const name: unknown = JSON.parse(read.to.dest)
        if (typeof name === 'string') src = `\\hyperlink{${name}}{`
      }
      if (src !== null && !sameTarget(linkTargetOf([{ t: 'open', src }], 0), read.to)) src = null
      out.push({ src, pts: new Set(pts) })
    }
    return out
  })
}
/** two targets as the typesetter compares them (lay/links.ts `key`): an address in the WHATWG parser's form, a destination as
 *  stated */
function sameTarget(a: { url: string } | { dest: string } | undefined, b: { url: string } | { dest: string }): boolean {
  if (!a) return false
  if ('dest' in a || 'dest' in b) return 'dest' in a && 'dest' in b && a.dest === b.dest
  const form = (u: string) => {
    try {
      return new URL(u).href
    } catch {
      return u
    }
  }
  return form(a.url) === form(b.url)
}

export interface InkStats {
  ink: number
  kept: number
  figures: number
  glyphs: number
  /** the figure texts kept as artefacts (InkInput.artefact) */
  code: number
  /** the pages of A on which TeX set no text of its own (InkInput.textA), none of whose glyphs the ink makers read */
  included: number
  /** the figure reading's work (figure-lines.ts LinesWork) */
  lines: LinesWork
  /** the ledger's counts, stated beside the units and never read by them (PDF-READER §18.45): the orphan letters no unit owns once
   *  the ink units own theirs (invariant (o)'s), and the float lines, the lines the depth rule reads as their float's text, their
   *  letters and their count by why */
  ledger: {
    orphanLetters: number
    floatLines: number
    floatLetters: number
    floatWhy: Record<FloatLine['why'], number>
  }
}

/** a line on A the engine reads as a display's formula (a ledger line of the class math at least half of whose glyphs TeX set in a
 *  display, not in its text mode): [page, x0, bottom, x1, top, baseline, display] — what the lab's stage reads a display's ink
 *  by; `display` the display's number on its page (its region's index among the page's displays as carried onto A), so
 *  that the lab tells a display's lines apart from another's (lab/pdf/prepare-back/display-pieces.mjs) */
export type DisplayLine = [number, number, number, number, number, number, number]

/** the units made on A, in the bundle's order (ink units, kept blocks, figure texts: those drawn first, and the wholes no source
 *  unit is, unread.ts), their indices from `ins.units.length` on (an echo's index, of a source unit or of an ink unit before it, in that one list) */
export function inkOf(o: InkInput): {
  made: Made[]
  /** how many of them, the last, are the wholes of unread.ts */
  wholes: number
  stats: InkStats
  /** the float lines the ledger states (FloatLine; InkStats.ledger counts them all) */
  floatLines: FloatLine[]
  block: AuthorBlock | null
  displays: DisplayLine[]
} {
  const { ins, inkA, m } = o
  const base = ins.units.length
  const carried = carry(ins.ink, inkA, m, o.pageA)
  // ---- each A page as the ink makers read one (TodayPage), its glyphs' and boxes' owners
  const turnedOwned = inkA.pages.map((pg) => new Array<string | null>(pg.turned?.length ?? 0).fill(null))
  // (a turned glyph's partner on B: whether TeX showed it in an included figure)
  const turnedForm = inkA.pages.map((pg) => new Array<boolean | null>(pg.turned?.length ?? 0).fill(null))
  ins.ink.pages.forEach((pg, p) => {
    ;(pg.turned ?? []).forEach((t, j) => {
      const ap = m.turnedPage[p]?.[j] ?? 0
      if (ap > 0) turnedForm[ap - 1]![m.turnedIndex[p]![j] as number] = t.form
    })
  })
  ;(ins.turned ?? []).forEach((ow, p) => {
    for (let j = 0; j < ow.unit.length; j++) {
      const ap = m.turnedPage[p]?.[j] ?? 0
      if ((ow.unit[j] as number) >= 0 && ap > 0) turnedOwned[ap - 1]![m.turnedIndex[p]![j] as number] = 'u'
    }
  })
  // (arXiv's ink, turned: on a page our compile sets, a turned glyph with no partner on B, whose form flag is A's alone (arXiv's
  // stamp: turned up page 1's margin, in a form of arXiv's). The figure reading alone reads a turned glyph's owner)
  turnedOwned.forEach((row, i) => {
    if (!o.setA[i]) return
    for (let j = 0; j < row.length; j++) if (row[j] === null && turnedForm[i]![j] === null) row[j] = ARXIV_INK
  })
  // (a page on which TeX set no text of its own: no turned glyph of it read by the ink makers, the figure reading among them)
  turnedOwned.forEach((row, i) => {
    if (!o.textA[i]) row.fill(INCLUDED)
  })
  // (whether a glyph is shown in an included figure, and which: its partner's on B, where it has one, as TeX included it; arXiv's
  // producer may have flattened the figure's form)
  const B = ins.ink
  const pageB = new Int32Array(m.offB[B.pages.length] as number)
  B.pages.forEach((pg, p) => {
    pageB.fill(p + 1, m.offB[p] as number, (m.offB[p] as number) + pg.glyphs.length)
  })
  const formOf = (i: number, j: number): { form: boolean; fid: number | undefined } | null => {
    const b = m.aToB[(m.offA[i] as number) + j] as number
    if (b < 0) return null
    const p = (pageB[b] as number) - 1
    const g = B.pages[p]!.glyphs[b - (m.offB[p] as number)]!
    return { form: g.form, fid: g.fid }
  }
  // (each page's glyphs A's Doc's, its raw page for the rest: the back half reads A with its raw glyphs let go)
  const pages: TodayPage[] = inkA.pages.map((pg, i) =>
    pageOf(pg.view, o.raws[i] ?? null, pg.glyphs, carried[i]!, turnedOwned[i]!, (j) => formOf(i, j), turnedForm[i]!),
  )
  // (taken: a raw page is held from here by its TodayPage alone, which this step lets go at its end; and each page's shapes,
  // which only its figure texts read, once they are: the rest of locate, the wrap and the bundle run without them)
  if (o.take) o.raws.fill(null)
  const shapesRead = o.take
    ? (p: number) => {
        ;(pages[p] as { shapes: unknown }).shapes = new Map()
      }
    : null
  const own: { glyphs: (string | null)[][]; boxes: (string | null)[][] } = {
    // (a glyph no source unit has, on a page on which TeX set no text of its own: none of the ink makers' to read, `INCLUDED`)
    glyphs: inkA.pages.map((pg, i) =>
      Array.from({ length: pg.glyphs.length }, (_, j): string | null =>
        o.owned((m.offA[i] as number) + j) ? 'u' : o.textA[i] ? null : INCLUDED,
      ),
    ),
    boxes: inkA.pages.map((pg) => new Array<string | null>(pg.kinds.length).fill(null)),
  }
  ins.boxes.forEach((ow, p) => {
    for (let x = 0; x < ow.unit.length; x++) {
      const ap = m.boxPage[p]?.[x] ?? 0
      if ((ow.unit[x] as number) >= 0 && ap > 0) own.boxes[ap - 1]![m.boxIndex[p]![x] as number] = 'u'
    }
  })
  // (a figure's text kept as written, as a table's cell is (R1: no ordinary word; R2: the paper's own names, read off its running
  // text, the source's units: PDF-READER §18.72); its mark for the lab's dump)
  const names = paperNamesOf(ins.units)
  const keptMarks = (content: readonly Piece[]): { kept?: true; words?: true; paperNames?: true } => {
    const k = keptAsWritten(content, names)
    return k === 'words' ? { kept: true, words: true } : k === 'paperNames' ? { kept: true, paperNames: true } : {}
  }
  const units: TodayUnit[] = ins.units.map((u) =>
    u.kind === 'name' ? null : { kind: u.kind, pieces: flatOf(u.content) },
  )
  // (the author block's own text where TeX set it apart from its units' marks, the ink units' rule 8 by the source: the author
  // and affiliation units with no place of their own on A, none of A's glyphs theirs or their only place a paragraph that sets
  // a unit again; and the author commands' arguments a macro stores, whose ink is the ink units', `stored`)
  const placed = new Set<number>()
  if (o.ownerOf)
    inkA.pages.forEach((pg, i) => {
      for (let j = 0; j < pg.glyphs.length; j++) placed.add(o.ownerOf!((m.offA[i] as number) + j))
    })
  const unplaced = ins.units.flatMap((u, i) =>
    (u.kind === 'author' || u.kind === 'affiliation') &&
    u.name === undefined &&
    (!placed.has(i) || !!o.released?.has(i))
      ? [units[i]!]
      : [],
  )
  const stored = ins.units.flatMap((u, i) => (u.stored ? [units[i]!] : []))
  // ---- the author block under the title (author-block.ts), read twice: before the figure texts, so that a framed title box's
  // block is no figure's text (TeX drew it in the picture its title is in); and once the ink units are cut, from its first name
  // (an ink unit rule 8 made of the names) on
  const ownerOf = o.ownerOf
  const blockOf = (named: ((i: number, j: number) => boolean) | null) =>
    ownerOf
      ? authorBlockOf(
          pages.map((pg, i) => {
            const gs = pg.glyphs as { pid?: number; form?: boolean; y: number; size: number }[]
            const at = pg.boxAt as ArrayLike<number>
            return {
              n: gs.length,
              owner: (j: number) => ownerOf((m.offA[i] as number) + j),
              pid: (j: number) => gs[j]?.pid,
              form: (j: number) => !!gs[j]?.form,
              onLine: (j: number, k: number) => {
                const G = gs[j]
                const F = gs[k]
                return !!G && !!F && Math.abs(G.y - F.y) < 0.5 * Math.max(G.size, F.size)
              },
              graphicBefore: (j: number) => {
                for (let x = j > 0 ? (at[j - 1] as number) : 0; x < (at[j] as number); x++)
                  if (own.boxes[i]![x] === null) return true
                return false
              },
              ...(named ? { named: (j: number) => named(i, j) } : {}),
              ends: carried[i]!.fronts.map((x) => x.glyph),
            }
          }),
          ins.units,
        )
      : null
  const framed = blockOf(null)

  // ---- in this order: the figure texts of what no unit owns, the ledger with them
  // owned, the ink units, their claims, then the kept blocks of what is left
  // (the block's ink is no figure's text, though TeX drew it in the picture its title is in: a framed title box. Nor is arXiv's
  // ink, a level glyph with no partner on B on a page our compile sets; the ledger reads it free: inside a unit our
  // compile set it makes that unit a content difference (locate.ts), and a line of it alone in a form is the class `figures`)
  // (a page on which TeX set no text of its own: its glyphs `INCLUDED` already, none a figure glyph)
  const figOwn = own.glyphs.map((row, i) => {
    const block = framed?.page === i
    if (!block && !o.setA[i]) return row
    const at = m.offA[i] as number
    return row.map(
      (x, g) => x ?? (block && framed.has(g) ? 'b' : o.setA[i] && (m.aToB[at + g] as number) < 0 ? ARXIV_INK : null),
    )
  })
  const fig = figureUnitsOf(pages, { glyphs: figOwn }, { done: shapesRead, fixed: o.fixed ?? null })
  // (the figure texts its printed lines make anew, F0's, and those the relation reading judges anew: figure-lines.ts, PDF-READER
  // §18.26. A run of none stays as figureUnitsOf made it)
  // (F1: the faces the source units set their text in, a letter of theirs: no formula's own upright face)
  const textFaces = new Set<string>()
  own.glyphs.forEach((row, i) => {
    const G = (pages[i]?.glyphs ?? []) as { u: string; font: string }[]
    row.forEach((w, j) => {
      const g = G[j]
      if (w === 'u' && g && /\p{L}/u.test(g.u)) textFaces.add(String(g.font ?? '').replace(/^[A-Z]{6}\+/, ''))
    })
  })
  const work: LinesWork = {
    rounds: 0,
    pairs: 0,
    scripts: 0,
    votes: 0,
    faces: 0,
    ends: 0,
    boxed: fig.stats?.boxed ?? 0,
    interior: fig.stats?.interior ?? 0,
    kept: { double: 0, torn: 0, today: 0, code: 0, formula: 0, script: 0, decoration: 0, inked: 0 },
  }
  const texts = figureLinesOf(pages, fig, (p, g) => figOwn[p - 1]?.[g] != null, o.fixed ?? null, textFaces, work)
  // (each text by its first run; the runs it takes after its first, and those wholly a doubled copy of a text's glyphs: no
  // figure text of their own. Of two runs each the other's copy, the first's text stands, the second's is its copy)
  const textAt = new Map<number, FigureText>()
  const taken = new Set<number>()
  for (const t of [...texts].sort((a, b) => a.ks[0]! - b.ks[0]!)) {
    if (taken.has(t.ks[0]!)) continue
    textAt.set(t.ks[0]!, t)
    for (const k of t.ks.slice(1)) taken.add(k)
    for (const k of copyRunsOf(t, fig, pages)) {
      taken.add(k)
      textAt.delete(k)
    }
  }
  const ledgerOwn = own.glyphs.map((row, i) => {
    const f = fig.glyphs[i]
    if (!f?.size) return row
    const out = [...row]
    for (const [g, k] of f) out[g] = figureGroup(k)
    // (the glyphs a text takes that no run held: its own, no line of the ledger's)
    for (const t of textAt.values()) if (t.page === i + 1) for (const g of t.claimed) out[g] = figureGroup(t.ks[0]!)
    return out
  })
  const floats = ins.units.map((u) => u.float ?? null)
  const ledger = ledgerOf(pages, { glyphs: ledgerOwn }, { units, floats })
  // (the running heads of the pages no unit is made on, read by the same ledger over those pages alone, every other page's glyphs
  // `INCLUDED`: a folio's evidence (ink-units.ts `folios`), the number a head's words recur with on another page, wherever TeX's
  // output routine set it; no unit is made of them)
  const heads = o.textA.every(Boolean)
    ? null
    : ledgerOf(
        pages,
        {
          glyphs: own.glyphs.map((row, i) =>
            o.textA[i] ? row.map(() => INCLUDED) : row.map((x) => (x === INCLUDED ? null : x)),
          ),
        },
        { units, floats },
      ).lines.filter((L) => L.cls === 'heads')
  const links = inkLinksOf(o.annotations, pages)
  const groups = links?.map((l) => l.filter((x): x is InkLink => x.src !== null)) ?? null
  const ink = inkUnitsOf(pages, ledger, { units, from: base, unplaced, stored, links: groups, heads })
  const namedAt = new Set<string>()
  for (const u of ink)
    if (u.kind === 'inknames') for (const [p, g] of [...u.glyphs.text, ...u.glyphs.ph]) namedAt.add(`${p - 1}|${g}`)
  const block = blockOf((i, j) => namedAt.has(`${i}|${j}`))
  if (block) nameBlock(ink, ledger, (p, g) => block.page === p - 1 && block.has(g))
  for (const [i, row] of own.boxes.entries()) for (const b of row.keys()) if (o.boxTaken(i + 1, b)) row[b] = 'u'
  const boxesBefore = own.boxes.map((row) => [...row])
  claimInk(own, ink, pages)
  // (the orphan letters no unit owns once the ink units own theirs: invariant (o), ledger.ts inkLeft; a statement)
  const orphanLetters = inkLeft(ledger, own, pages).orphanLetters
  const kept = keptUnitsOf(
    pages,
    ledger,
    (p, g) => own.glyphs[p - 1]?.[g] ?? (fig.glyphs[p - 1]?.has(g) ? 'f' : null),
    { from: base + ink.length },
  )

  // (the headings and the captions no source unit is, of the ink no unit above has: cut, claimed and made as ink units, stated last)
  const global = (p: number, g: number) => (m.offA[p - 1] as number) + g
  const keptAt = new Set(kept.flatMap((u) => u.glyphs.text.map(([p, g]) => global(p, g))))
  const free = (p: number, g: number) =>
    own.glyphs[p - 1]![g] === null && ledgerOwn[p - 1]![g] === null && !keptAt.has(global(p, g))
  const unread = unreadUnits(pages, own, [...(o.headings ?? []), ...captionsOf(pages, free)], {
    from: base + ink.length,
    links,
    kept: (pieces) => !!keptMarks(contentOf(pieces)).kept,
  })

  // ---- the units, in the instrument's shape (InstrumentUnit)
  const made: Made[] = []
  for (const u of [...ink, ...unread]) {
    const e = u.echo
    const echoed = e === null ? null : e < base ? ins.units[e]! : made[e - base]!.unit
    const content = echoed ? echoed.content : contentOf(u.pieces)
    const classes = o.classesOf?.(u.pieces) ?? []
    const spans: [string, SpanClass][] = echoed
      ? (echoed.spans ?? []).flatMap(([id, x]): [string, SpanClass][] =>
          x.cmd !== undefined ? [[id, { cmd: x.cmd, ...(x.to ? { to: x.to } : {}) }]] : [],
        )
      : spansOf(u.pieces)
    const flags = u.rows.unit[3]
    const align =
      flags === UNIT_FLAG.CENTRED
        ? 'c'
        : flags === UNIT_FLAG.FLUSH_LEFT
          ? 'l'
          : flags === UNIT_FLAG.FLUSH_RIGHT
            ? 'r'
            : flags === UNIT_FLAG.JUSTIFIED
              ? 'j'
              : undefined
    const unit: InstrumentUnit = {
      id: unitId(u.kind, content),
      kind: u.kind,
      content,
      ...(classes.length ? { classes } : {}),
      ...(spans.length ? { spans } : {}),
      ...(e !== null ? { echo: e } : {}),
      ...(align ? { align } : {}),
    }
    // (its text and placeholders' glyphs as its claim set them; a placeholder's its first element's, there being no points to tell
    // them apart)
    const first = firstEl(content)
    const x: Made = { unit, text: [], ph: [], phId: first, turned: [], textBoxes: [], elBoxes: [] }
    // (its label's glyphs, which its claim gave its text's group: a source unit's label is a role of its own, its group `.l`,
    // kept where it stands, carried with a line set otherwise or drawn anew, never erased with the text it is no word of)
    const labelled = new Set((u.glyphs.label ?? []).map(([p, g]) => global(p, g)))
    const label: number[] = []
    for (const [p, g] of u.glyphs.text)
      if (own.glyphs[p - 1]?.[g] === `u${u.id}`) (labelled.has(global(p, g)) ? label : x.text).push(global(p, g))
    if (label.length) x.label = label
    for (const [p, g] of u.glyphs.ph) {
      const w = own.glyphs[p - 1]?.[g]
      if (w === `u${u.id}.p`) (first !== null ? x.ph : x.text).push(global(p, g))
      else if (w === `u${u.id}`) x.text.push(global(p, g))
    }
    // (each forced break the maker states, the last glyph of the line TeX ended at it, its content's break elements in their order,
    // an echo's the unit it echoes's: the line the facts pass states each ends; an echo's key holds where its breaks stand, so
    // the two hold as many)
    const anchors = u.glyphs.breaks ?? []
    const breakIds = anchors.length ? breaksOf(content) : []
    if (anchors.length && breakIds.length === anchors.length)
      x.breaks = new Map(anchors.map(([p, g], q) => [breakIds[q]!, global(p, g)]))
    // (each element its own kept run's glyphs, the maker's, so that each placeholder is drawn by its own run: were the first
    // given them all, every run would be drawn at its place and none at the others')
    if (first !== null) {
      x.els = new Map()
      for (const [k, gs] of u.glyphs.runs ?? []) {
        const mine = gs.filter(([p, g]) => own.glyphs[p - 1]?.[g] === `u${u.id}.p`).map(([p, g]) => global(p, g))
        x.els.set(String(k), { glyphs: mine, boxes: [] })
      }
    }
    made.push(x)
  }
  // (the rules TeX painted on an ink unit's lines, which its claim took: its text's, or a placeholder's)
  own.boxes.forEach((row, i) => {
    row.forEach((w, b) => {
      if (w === null || boxesBefore[i]![b] !== null) return
      const r = /^u(\d+)(\.p)?$/.exec(w)
      const x = r ? made[Number(r[1]) - base] : undefined
      if (!x) return
      ;(r![2] && x.phId !== null ? x.elBoxes : x.textBoxes).push([i + 1, b])
    })
  })
  // (and each rule the claim gave an ink unit's placeholders, the element's whose glyph stands nearest it: claimInk gives a
  // placeholder a rule inside its extent, an inline fraction's bar between its numerator and its denominator)
  for (const x of made) {
    if (!x.els?.size) continue
    for (const [p, b] of x.elBoxes) {
      const B4 = inkA.pages[p - 1]!.boxes
      const cx = ((B4[4 * b] as number) + (B4[4 * b + 2] as number)) / 2
      const cy = ((B4[4 * b + 1] as number) + (B4[4 * b + 3] as number)) / 2
      let best: { boxes: [number, number][] } | null = null
      let near = Number.POSITIVE_INFINITY
      for (const e of x.els.values())
        for (const a of e.glyphs) {
          if (o.pageA[a] !== p) continue
          const g = inkA.pages[p - 1]!.glyphs[a - (m.offA[p - 1] as number)]!
          const d = Math.hypot(Math.max(g.x0 - cx, 0, cx - g.x1), Math.max(g.bottom - cy, 0, cy - g.top))
          if (d < near) {
            near = d
            best = e
          }
        }
      best?.boxes.push([p, b])
    }
  }
  const last = made.splice(ink.length)
  for (const u of kept) {
    const content: Piece[] = []
    const x: Made = {
      unit: {
        id: unitId(u.kind, content),
        kind: u.kind,
        content,
        kept: true,
        fixed: true,
        // (why it is kept, for the lab's dump: a block of e-mail addresses alone, else a block of rule 10's)
        ...(u.address ? { address: true as const } : { block: true as const }),
        // (a block of a display TeX set: its lines on A its rows by the display rule, geometry.ts)
        ...(u.display ? { display: true as const } : {}),
      },
      text: [],
      ph: [],
      phId: null,
      turned: [],
      textBoxes: [],
      elBoxes: [],
    }
    for (const [p, g] of u.glyphs.text) if (own.glyphs[p - 1]?.[g] == null) x.text.push(global(p, g))
    made.push(x)
  }
  // (the figure texts in the bundle's order: those drawn first, in their order, then those whose ink stays)
  const whyOf = (k: number) => {
    const t = textAt.get(k)
    return t ? (t.why === 'crowded' ? 1 : 0) : fig.units[k]!.why ? 1 : 0
  }
  const figOrder = [...fig.units.keys()].filter((k) => !taken.has(k)).sort((a, b) => whyOf(a) - whyOf(b) || a - b)
  // (each figure text's set, the part's size tie, which the typesetter reads for no size: each figure text is sized by its own
  // width (PDF-READER §19.12, §18.54). It is the set figure-text.ts gave its line (setsOf: its column, its baseline); a text the
  // paragraph path lays (figureTextOf: lines joined, an element, a label) stands among the labels of its lines' sets, which it
  // joins into one, itself one member of it. One kept as the original's (its why: a formula, code, a script, a double, a
  // decorated word) is laid by no path and keeps a set of its own)
  const setRoot = new Map<number, number>()
  const setOf = (k: number): number => {
    let s = fig.units[k]!.set ?? k
    while (setRoot.has(s)) s = setRoot.get(s)!
    return s
  }
  const laidAsParagraph = (t: FigureText) => !t.why && (t.ks.length > 1 || t.els.length > 0 || t.label.length > 0)
  for (const t of textAt.values()) {
    if (!laidAsParagraph(t)) continue
    const sets = [...new Set(t.ks.map(setOf))]
    const root = Math.min(...sets)
    for (const s of sets) if (s !== root) setRoot.set(s, root)
  }
  // (each figure text's glyphs: its level ones (global, stream order) and its turned ones ([page, index]), in figureUnitsOf's
  // order of them)
  const figText = new Map<number, number[]>()
  const figTurned = new Map<number, [number, number][]>()
  fig.glyphs.forEach((mp, i) => {
    for (const [g, k] of mp) (figText.get(k) ?? figText.set(k, []).get(k)!).push(global(i + 1, g))
  })
  fig.turned.forEach((mp, i) => {
    for (const [j, k] of mp) (figTurned.get(k) ?? figTurned.set(k, []).get(k)!).push([i + 1, j])
  })
  for (const k of figOrder) {
    const f = fig.units[k]!
    const t = textAt.get(k)
    if (t && (t.ks.length > 1 || t.els.length || t.label.length)) {
      made.push(
        figureTextOf(
          t,
          laidAsParagraph(t) ? setOf(t.ks[0]!) : -1 - t.ks[0]!,
          fig,
          pages,
          inkA,
          m,
          o.pageA,
          global,
          keptMarks,
        ),
      )
      continue
    }
    const text = (figText.get(k) ?? []).sort((a, b) => a - b)
    // (a run alone the relation reading judged: its doubled copy's glyphs hidden with its text, its decoration's boxes)
    if (t) for (const g of t.copies) text.push(global(t.page, g))
    const turned = figTurned.get(k) ?? []
    const held = t ? t.why === 'decoration' : !f.why && !!f.decorated
    // (its text in the runs its glyphs set in another face than its own: each a group of its own, its style its glyphs')
    const { content, styles, several } = figureRuns(f.text ?? '', streamOfFigure(text, turned, pages, inkA, m, o.pageA))
    const ux = f.ux ?? 1
    const uy = f.uy ?? 0
    const dir: [number, number] | undefined =
      Math.abs(ux - 1) > 1e-6 || Math.abs(uy) > 1e-6
        ? [Math.round(ux * 1e4) / 1e4, Math.round(uy * 1e4) / 1e4]
        : undefined
    // (one that holds an identifier, a token holding two letters or digits joined by underscores (the front end's identifiersIn:
    // `str_replace`, `w/o sol_pool_freq`), is the original's, whatever its face: a figure text is drawn whole, its text and no element, so the
    // identifier cannot be kept apart from the words around it, and sent, its words came back translated inside it, as
    // 2608.25210v2's `llm_equal_human` in a unit came back with its last part in Chinese; an ink unit keeps one as an element instead)
    // (where a translation of it may stand, as figureUnitsOf tells it: S.figures reads these from the part)
    const room = {
      ...(Number.isFinite(f.x) ? { x: f.x } : {}),
      ...(Number.isFinite(f.y) ? { y: f.y } : {}),
      ...(Number.isFinite(f.length) ? { length: f.length } : {}),
      ...(f.anchor ? { anchor: f.anchor } : {}),
      ...(Number.isFinite(f.before) ? { before: f.before } : {}),
      ...(Number.isFinite(f.after) ? { after: f.after } : {}),
      ...(typeof f.under === 'number' && Number.isFinite(f.under) ? { under: f.under } : {}),
      ...(t ? roomOfText(t) : {}),
    }
    made.push({
      unit: {
        id: unitId('inkfigures', content),
        kind: 'inkfigures',
        content,
        // (one held with its label's decorated word, §18.61: a set of its own, as a text the decoration holds keeps)
        figure: { set: held ? -1 - k : setOf(k), ...(dir ? { dir } : {}), ...room },
        ...(f.anchor ? { align: ALIGN_OF[f.anchor as keyof typeof ALIGN_OF] } : {}),
        ...((t ? t.why : f.why)
          ? {
              why: `figure: ${t ? t.why : f.why}`,
              fixed: true as const,
              // (a line of code is kept for its pitch as the paragraph path's is, below; one kept as crowded says so)
              ...(t?.why === 'code' ? { pitch: true as const } : {}),
              ...((t ? t.why : f.why) === 'crowded' ? { crowded: true as const } : {}),
              ...(t?.why === 'formula' ? { formula: true as const } : {}),
              ...(f.double ? { double: true as const } : {}),
              ...(f.script ? { script: true as const } : {}),
              ...(t?.why === 'decoration' ? { decorated: t.withLabel ? ('label' as const) : ('token' as const) } : {}),
            }
          : f.decorated
            ? { why: 'figure: decoration', fixed: true as const, decorated: f.decorated }
            : o.artefact?.(text, turned)
              ? { why: 'figure: code', fixed: true as const, pitch: true as const }
              : identifiersIn((f.text ?? '').normalize('NFKC')).length
                ? { why: 'figure: identifier', fixed: true as const }
                : // (a text kept as written, as a table's cell is: R1, R2, PDF-READER §18.72)
                  keptMarks(content)),
      },
      text,
      ph: [],
      phId: null,
      turned,
      textBoxes: t ? t.textBoxes.map((b): [number, number] => [t.page, b]) : [],
      elBoxes: [],
      ...(styles.length ? { spanStyles: styles } : {}),
      ...(several.length ? { spanSeveral: several } : {}),
    })
  }
  made.push(...last)
  for (const x of made) x.text.sort((a, b) => a - b)
  // (the lines the ledger read as a display's formula: its glyphs in a display, not in the display's text mode, at least half:
  // inDisplay, the one test, which the instrument reads a piece's ink by too)
  const displays: DisplayLine[] = []
  const masks = carried.map((c, i) => {
    const n = inkA.pages[i]!.glyphs.length
    return [regionMask(c.regions, n, 'display'), displayTextMask(c.regions, n)] as const
  })
  const displayRegions = carried.map((c) => c.regions.filter((r) => r.kind === 'display'))
  for (const L of ledger.lines as { page: number; cls: string; gs: number[]; x0: number; x1: number; y: number }[]) {
    if (L.cls !== 'math' || !L.gs.length) continue
    const [d, t] = masks[L.page - 1]!
    const G = inkA.pages[L.page - 1]!.glyphs
    let k = 0,
      bottom = Infinity,
      top = -Infinity
    for (const g of L.gs) {
      if (d[g] && !t[g]) k++
      bottom = Math.min(bottom, G[g]!.bottom)
      top = Math.max(top, G[g]!.top)
    }
    if (inDisplay(k, L.gs.length)) {
      // (the display holding most of its glyphs)
      const ds = displayRegions[L.page - 1]!
      const held = ds.map((r) => L.gs.filter((g) => g >= r.from && g < r.to).length)
      displays.push([L.page, L.x0, bottom, L.x1, top, L.y, held.indexOf(Math.max(...held))])
    }
  }
  return {
    displays,
    made,
    wholes: last.length,
    stats: {
      ink: ink.length + unread.length,
      kept: kept.length,
      figures: fig.units.length,
      glyphs: made.reduce((n, x) => n + x.text.length + x.ph.length, 0),
      code: made.filter((x) => x.unit.why === 'figure: code').length,
      included: o.textA.filter((x) => !x).length,
      lines: work,
      ledger: {
        orphanLetters,
        floatLines: ledger.floatCount.lines,
        floatLetters: ledger.floatCount.letters,
        floatWhy: ledger.floatCount.why,
      },
    },
    floatLines: ledger.floatLines,
    block,
  }
}

/** a judged text's room beside its run's: the stroke under its text where the relation reading freed it, a container's edges */
function roomOfText(t: FigureText): { under?: number; over?: number } {
  const under = Math.min(t.under ?? Infinity, t.container?.under ?? Infinity)
  return {
    ...(Number.isFinite(under) ? { under } : {}),
    ...(t.container ? { over: t.container.over } : {}),
  }
}

/**
 * A figure text its printed line makes (figure-lines.ts): its content in its line's order, its text pieces as figureRuns states a
 * figure text's (each run of another face a group), each element a piece of its own (`code`: a run of one pitch; `cite`, `ref`:
 * a stretch a decoration holds; `symbol`: a sign no run holds on a path's line), a space between two where their glyphs stand
 * SPACE_GAP of their size apart; each element drawn
 * from its ink (its class `other`, a code one `literal`, its glyphs' text its copy), its glyphs and its boxes (a ground's, a
 * decoration's) its own. Laid by the paragraph path (it states no own text, locate): its room the line's, from its first run's
 * room before to its last run's after; in `set`, the set of the labels its lines stand among, whose size tie holds it with the
 * labels S.figures sets (a tie no size reads: PDF-READER §19.12); one kept as the original's, a set of its own
 */
function figureTextOf(
  t: FigureText,
  set: number,
  fig: ReturnType<typeof figureUnitsOf>,
  pages: readonly TodayPage[],
  inkA: Doc,
  m: Mapping,
  pageA: Int32Array,
  global: (p: number, g: number) => number,
  keptMarks: (content: readonly Piece[]) => { kept?: true; words?: true; paperNames?: true },
): Made {
  const p = t.page
  const G = inkA.pages[p - 1]!.glyphs
  const glob = (g: number) => global(p, g)
  const textGs = t.order.flatMap((o) => (o.t === 'text' ? o.glyphs : []))
  const own = textGs.map((g) => G[g]!)
  // (its pieces with ids of their own, renumbered by place once the white space between them is merged)
  type Raw = {
    piece: Piece
    style?: Style
    several?: true
    cls?: PieceClass
    el?: { glyphs: number[]; boxes: [number, number][] }
  }
  const raw: Raw[] = []
  const space = () => {
    const last = raw.at(-1)
    if (last?.piece.t === 'text') last.piece = { t: 'text', s: `${last.piece.s} ` }
    else raw.push({ piece: { t: 'text', s: ' ' } })
  }
  let prev: (typeof G)[number] | null = null
  for (const o of t.order) {
    // (a line's end inside a paragraph, F3: a space; a word's own hyphen kept, nothing more; TeX's hyphen dropped, the word whole)
    if (o.t === 'br') {
      const last = raw.at(-1)
      if (o.end === 'space') space()
      else if (o.end === 'drop' && last?.piece.t === 'text')
        last.piece = { t: 'text', s: last.piece.s.replace(/[-‐\u00ad]$/u, '') }
      prev = null
      continue
    }
    const gs = o.t === 'text' ? o.glyphs : t.els[o.i]!.glyphs
    const first = G[gs[0]!]!
    const spaced = !!prev && first.x0 - prev.x1 >= SPACE_GAP * first.size
    if (o.t === 'text') {
      const s = (spaced ? ' ' : '') + lineTextOf(gs, G)
      const r = figureRuns(s, {
        stream: streamOfFigure(
          gs.map(glob).sort((a, b) => a - b),
          [],
          pages,
          inkA,
          m,
          pageA,
        ).stream,
        own,
      })
      const st = new Map(r.styles)
      for (const x of r.content) {
        const last = raw.at(-1)
        if (x.t === 'text' && last?.piece.t === 'text') last.piece = { t: 'text', s: last.piece.s + x.s }
        else
          raw.push({
            piece: x,
            ...(x.t === 'span' && st.has(x.id) ? { style: st.get(x.id)! } : {}),
            ...(x.t === 'span' && r.several.includes(x.id) ? { several: true as const } : {}),
          })
      }
    } else {
      if (spaced) space()
      const e = t.els[o.i]!
      const src = lineTextOf(e.glyphs, G)
      raw.push({
        piece: { t: 'el', id: '', kind: e.kind, src },
        cls: { cls: 'other', ...(e.kind === 'code' ? { literal: true as const } : {}), copy: src },
        el: { glyphs: e.glyphs.map(glob).sort((a, b) => a - b), boxes: e.boxes.map((b): [number, number] => [p, b]) },
      })
    }
    prev = G[gs.at(-1)!]!
  }
  const content: Piece[] = []
  const styles: [string, Style][] = []
  const several: string[] = []
  const classes: [string, PieceClass][] = []
  const els = new Map<string, { glyphs: number[]; boxes: [number, number][] }>()
  for (const x of raw) {
    const id = String(content.length)
    if (x.piece.t === 'text') content.push(x.piece)
    else if (x.piece.t === 'span') {
      content.push({ ...x.piece, id })
      if (x.style) styles.push([id, x.style])
      if (x.several) several.push(id)
    } else if (x.piece.t === 'el') {
      content.push({ ...x.piece, id })
      classes.push([id, x.cls!])
      els.set(id, x.el!)
    }
  }
  const f0 = fig.units[t.ks[0]!]!
  const fz = fig.units[t.ks.at(-1)!]!
  const anchor = t.anchor ?? f0.anchor
  const all = t.order.flatMap((o) => (o.t === 'text' ? o.glyphs : o.t === 'el' ? t.els[o.i]!.glyphs : []))
  const x1 = Math.max(...all.map((g) => G[g]!.x1))
  const x0 = G[all[0]!]!.x0
  // (a paragraph, F3: laid in its lines as a body paragraph is, its room the facts pass's (its lines' sides, below it): none of
  // a line's free line along its run; a line alone has it. One the container step made of a path's rows has the path's
  // inside across as its room beside its lines (§18.36), stated as a line's free line is, from its rows' extent: the facts pass
  // takes it as Room.side, never the column's)
  const across = t.para && t.container?.side
  const left = Math.min(...all.map((g) => G[g]!.x0))
  const room = t.para
    ? {
        ...roomOfText(t),
        ...(across ? { x: left, length: x1 - left, before: left - across[0], after: across[1] - x1 } : {}),
      }
    : {
        x: x0,
        ...(Number.isFinite(f0.y) ? { y: f0.y } : {}),
        length: x1 - x0,
        ...(anchor ? { anchor } : {}),
        ...(Number.isFinite(f0.before) ? { before: f0.before } : {}),
        ...(Number.isFinite(fz.after) ? { after: fz.after } : {}),
        ...(typeof f0.under === 'number' && Number.isFinite(f0.under) ? { under: f0.under } : {}),
        ...roomOfText(t),
      }
  return {
    unit: {
      id: unitId('inkfigures', content),
      kind: 'inkfigures',
      content,
      ...(classes.length ? { classes } : {}),
      ...(classes.length
        ? {
            keptEls: classes.map(([id]): [string, 'pitch' | 'formula' | 'decoration' | 'symbol'] => {
              const kind = (content.find((q) => q.t === 'el' && q.id === id) as { kind?: string })?.kind
              return [
                id,
                kind === 'code' ? 'pitch' : kind === 'math' ? 'formula' : kind === 'symbol' ? 'symbol' : 'decoration',
              ]
            }),
          }
        : {}),
      figure: { set, ...(t.para ? { para: t.para.by } : {}), ...room },
      ...(t.para
        ? { align: t.para.justified ? ('j' as const) : (t.para.align ?? ('l' as const)) }
        : anchor
          ? { align: ALIGN_OF[anchor as keyof typeof ALIGN_OF] }
          : {}),
      ...(t.why
        ? {
            why: `figure: ${t.why}`,
            fixed: true as const,
            ...(t.why === 'code' ? { pitch: true as const } : {}),
            ...(t.why === 'crowded' ? { crowded: true as const } : {}),
            ...(t.why === 'formula' ? { formula: true as const } : {}),
            ...(fig.units[t.ks[0]!]?.double ? { double: true as const } : {}),
            ...(t.why === 'script' ? { script: true as const } : {}),
            ...(t.why === 'decoration' ? { decorated: t.withLabel ? ('label' as const) : ('token' as const) } : {}),
          }
        : // (a text kept as written, as a table's cell is: R1, R2, PDF-READER §18.72)
          keptMarks(content)),
    },
    text: [...textGs, ...t.copies].map(glob).sort((a, b) => a - b),
    ...(t.label.length ? { label: t.label.map(glob).sort((a, b) => a - b) } : {}),
    ph: [],
    phId: null,
    turned: [],
    textBoxes: t.textBoxes.map((b): [number, number] => [p, b]),
    elBoxes: [],
    ...(styles.length ? { spanStyles: styles } : {}),
    ...(several.length ? { spanSeveral: several } : {}),
    ...(els.size ? { els } : {}),
  }
}

/** the kinds of the ink units the author block takes: the ledger's notes and orphans, and its names (rule 8) */
const BLOCK_TAKES = new Set<string>(['inknotes', 'inkorphan', 'inknames'] satisfies readonly KnownKind[])
/**
 * The ink units of the author block under the title its names, and none elsewhere (PDF-READER §19.13: the names
 * toggle governs the block under the title, whole, and nothing else). Inside it, an ink unit all of whose glyphs are the
 * block's ink is of the names (`inknames`), a note's or an orphan's of the ledger as much as one rule 8 named; outside it, one
 * rule 8 named for the letters of an author unit with no place of its own, or an echo of one (acmart's reference format, a
 * running line printed from the same data), is its ledger line's class again, the text it is; but one that holds an author
 * command's stored argument whole (`stored`: ICML's footnote of the places \icmlaffiliation stores) stays the names' where it
 * stands, the text the source ties to the block (PDF-READER §18.71)
 */
function nameBlock(
  ink: TodayInkUnit[],
  ledger: { lines: unknown[] },
  inBlock: (page: number, g: number) => boolean,
): void {
  const lineCls = new Map<string, string>()
  for (const l of ledger.lines as { page: number; cls: string; gs: number[] }[])
    for (const g of l.gs) lineCls.set(`${l.page}|${g}`, l.cls)
  for (const u of ink) {
    // (an ink unit of the text an author command's stored argument holds is the block's wherever TeX sets it: ICML's footnote of
    // its places, at the column's foot, rule 8's `stored`)
    if (!BLOCK_TAKES.has(u.kind) || u.stored) continue
    const gs = [...u.glyphs.text, ...u.glyphs.ph]
    const inside = gs.length > 0 && gs.every(([p, g]) => inBlock(p, g))
    let cls = u.cls
    if (inside) cls = 'names'
    else if (u.cls === 'names') {
      const first = u.glyphs.text[0] ?? u.glyphs.ph[0]
      const was = first ? lineCls.get(`${first[0]}|${first[1]}`) : undefined
      cls = was === 'notes' ? 'notes' : 'orphan'
    }
    if (cls === u.cls) continue
    const kind = cls === 'names' ? 'inknames' : cls === 'notes' ? 'inknotes' : 'inkorphan'
    u.cls = cls
    u.kind = kind
    u.rows.unit[1] = kind
  }
}

// ---------------------------------------------------------------- a figure text's style runs
/** a figure text's glyph in its run's order: what figureUnitsOf read its text off (its Unicode, blank), and its style */
type FigureGlyph = { u: string; blank: boolean; style: StyleGlyph }
/** a figure text's glyphs, level and turned, in the order figureUnitsOf strings its text (figure-text.ts streamOf: by
 *  show and place in it), each as it read it (the page it was given) with its style as locate reads one (A's glyph: its font's
 *  base name, size and fill); and its own glyphs as locate's style reads them, its level ones then its turned ones */
function streamOfFigure(
  text: readonly number[],
  turned: readonly [number, number][],
  pages: readonly TodayPage[],
  inkA: Doc,
  m: Mapping,
  pageA: Int32Array,
): { stream: FigureGlyph[]; own: StyleGlyph[] } {
  type Read = { u?: string; blank?: boolean; n: number; k: number }
  const at: (FigureGlyph & { n: number; k: number })[] = []
  const own: StyleGlyph[] = []
  const read = (x: Read, style: StyleGlyph) => {
    at.push({ u: x.u ?? '', blank: !!x.blank || !/\S/u.test(x.u ?? ''), style, n: x.n, k: x.k })
    own.push(style)
  }
  for (const a of text) {
    const p = (pageA[a] as number) - 1
    const g = a - (m.offA[p] as number)
    read((pages[p]!.glyphs as Read[])[g]!, inkA.pages[p]!.glyphs[g]!)
  }
  for (const [p, j] of turned)
    read((pages[p - 1]!.turned as Read[])[j]!, turnedStyleGlyph(inkA.pages[p - 1]!.turned![j]!))
  at.sort((x, y) => x.n - y.n || x.k - y.k)
  return { stream: at, own }
}

/**
 * A figure text's content, its text (figureUnitsOf's: its glyphs' Unicode in its run's order, NFKC, a space where
 * they stand apart, white space collapsed) in the runs its glyphs set in another face than its own: each a group of its own,
 * the style its glyphs state on A, by its piece id. Its own style is locate's (facts.ts styleOf over its glyphs: the face of most of
 * them, the first to the most where two tie); the text outside its groups is in it. Each character is its glyph's, the k-th
 * that is no white space the k-th of its glyphs' text; a space between two characters of one run is that run's, any other its
 * own. A group is named for what its face changes (LaTeX's names: `bold` or `medium`, `italic` or `upright`, the role), has no
 * source (neither `open` nor `close`), and is a label (`must`) where the run-in rule makes one (runIns): figureUnitsOf
 * names one face for a run of one family's faces, its first glyph's (2608.25210v2 p2: "Data Extraction Task" in
 * HelveticaNeue-Bold, ": Extract all …" in HelveticaNeue, all drawn bold), and one style read off all of them is the face of
 * most of them (all drawn regular). One face: one text piece, no group
 */
function figureRuns(
  s: string,
  { stream, own }: { stream: readonly FigureGlyph[]; own: readonly StyleGlyph[] },
): { content: Piece[]; styles: [string, Style][]; several: string[] } {
  // (a run's key its face and its fill: TeX's line in a picture goes on over another colour (figure-text.ts texLine: the link's
  // colour of an address after its label), whose group states its fill where it is not the text's, black included; a figure text
  // a plotting program sets is of one fill, as its run was)
  const fillKey = (f: number | undefined) => (f !== undefined && f > 0 ? f : 0)
  const ownStyle = glyphStyleOf(own)
  const baseFill = fillKey(ownStyle.fill)
  const base = `${styleKeyOf(ownStyle)}|${baseFill}`
  const chars = [...s]
  const SPACE = /\s/u
  // (each character's glyph: its glyphs' text, white space aside, as figure-text.ts textOf strings it)
  const glyphOf: (number | null)[] = []
  let q = 0
  let left = 0
  const textOf = (x: FigureGlyph) => (x.blank ? 0 : [...x.u.normalize('NFKC')].filter((c) => !SPACE.test(c)).length)
  for (const c of chars) {
    if (SPACE.test(c)) {
      glyphOf.push(null)
      continue
    }
    while (left === 0 && q < stream.length) left = textOf(stream[q++]!)
    glyphOf.push(left > 0 ? q - 1 : null)
    left--
  }
  const keyOf = glyphOf.map((g) =>
    g === null ? null : `${faceKeyOf(stream[g]!.style.base)}|${fillKey(stream[g]!.style.fill)}`,
  )
  if (!keyOf.some((x) => x !== null && x !== base)) return { content: [{ t: 'text', s }], styles: [], several: [] }
  // (a space the run's on both sides of it, else its own style's)
  const key = keyOf.map((x, i) => {
    if (x !== null) return x
    let a = i - 1
    while (a >= 0 && keyOf[a] === null) a--
    let b = i + 1
    while (b < keyOf.length && keyOf[b] === null) b++
    return a >= 0 && b < keyOf.length && keyOf[a] === keyOf[b] ? (keyOf[a] as string) : base
  })
  const content: Piece[] = []
  const styles: [string, Style][] = []
  const several: string[] = []
  for (let i = 0; i < chars.length; ) {
    let j = i
    while (j < chars.length && key[j] === key[i]) j++
    const run = chars.slice(i, j).join('')
    if (key[i] === base) content.push({ t: 'text', s: run })
    else {
      const id = String(content.length)
      content.push({
        t: 'span',
        id,
        style: changeOf(key[i] as string, base) || 'colour',
        content: [{ t: 'text', s: run }],
      })
      // (its style its own glyphs', at the one size they share (facts.ts oneSize); a run of several sizes, ink small capitals
      // ("PREDOPT": P and O at the size, the rest smaller, 2609.19644v1 p11), states none: the member's size, bundle.ts)
      const gs = [...new Set(glyphOf.slice(i, j).filter((g): g is number => g !== null))].map((g) => stream[g]!.style)
      const { upper: _upper, ...st } = glyphStyleOf(gs)
      void _upper
      const fill = Number((key[i] as string).split('|')[3])
      const one = oneSize(gs)
      if (one === undefined) several.push(id)
      styles.push([id, { ...st, size: one ?? unitSize(gs) ?? st.size, ...(fill !== baseFill ? { fill } : {}) }])
    }
    i = j
  }
  return { content: runIns(content), styles, several }
}

// ---------------------------------------------------------------- B's marks on A
interface Carried {
  points: DocPoint[]
  paras: DocPoint[]
  /** a paragraph end, with where it stood on B (`b`: its page there and the first glyph from it on that has a partner on A,
   *  the place its point was put before) */
  paraEnds: (DocPoint & { point: number; para: number; b: [page: number, glyph: number] })[]
  /** each A glyph's place right after its partner on B, by twos: B's page and the first glyph after the partner that has a
   *  partner on A (-1 where the glyph has none): what tells, on B, whether an end stood right after a glyph (ink-units alignOf) */
  afterB: Int32Array
  regions: { kind: string; from: number; to: number }[]
  pictures: DocPoint[]
  /** where TeX begins a front matter environment no author's (DocMarks `fronts`) */
  fronts: DocPoint[]
  /** where TeX ends a line at a forced break (DocMarks `breaks`, B's `kb<n>`): an ink unit's break element (ink-units.ts) */
  breaks: DocPoint[]
}

/** B's marks carried onto A's pages: a mark that stands before B glyph n stands before that glyph's partner on A (the first glyph
 *  of its page from n on that has one), else after the partner of the last one before n that has one; none where its page has
 *  no glyph with a partner. A paragraph end keeps the counts of its page's points and paragraph points before it */
export function carry(B: Doc, inkA: Doc, m: Mapping, pageA: Int32Array): Carried[] {
  const out: Carried[] = inkA.pages.map((_, i) => ({
    points: [],
    paras: [],
    paraEnds: [],
    afterB: new Int32Array(2 * inkA.pages[i]!.glyphs.length).fill(-1),
    regions: [],
    pictures: [],
    fronts: [],
    breaks: [],
  }))
  B.pages.forEach((pg, p) => {
    const n = pg.glyphs.length
    const o = m.offB[p] as number
    const next = new Int32Array(n + 1).fill(-1)
    for (let j = n - 1; j >= 0; j--)
      next[j] = (m.bToA[o + j] as number) >= 0 ? (m.bToA[o + j] as number) : (next[j + 1] as number)
    // (the first glyph from j on with a partner on A, n where none: an end's place on B, and the place after each glyph)
    const nextB = new Int32Array(n + 1).fill(n)
    for (let j = n - 1; j >= 0; j--) nextB[j] = (m.bToA[o + j] as number) >= 0 ? j : (nextB[j + 1] as number)
    for (let j = 0; j < n; j++) {
      const a = m.bToA[o + j] as number
      if (a < 0) continue
      const P = pageA[a] as number
      const g = a - (m.offA[P - 1] as number)
      out[P - 1]!.afterB[2 * g] = p + 1
      out[P - 1]!.afterB[2 * g + 1] = nextB[j + 1] as number
    }
    const prev = new Int32Array(n + 1).fill(-1)
    for (let j = 1; j <= n; j++)
      prev[j] = (m.bToA[o + j - 1] as number) >= 0 ? (m.bToA[o + j - 1] as number) : (prev[j - 1] as number)
    const at = (count: number): [number, number] | null => {
      const c = Math.max(0, Math.min(n, count))
      const a = next[c] as number
      if (a >= 0) {
        const P = pageA[a] as number
        return [P, a - (m.offA[P - 1] as number)]
      }
      const b = prev[c] as number
      if (b >= 0) {
        const P = pageA[b] as number
        return [P, b - (m.offA[P - 1] as number) + 1]
      }
      return null
    }
    // (its box count likewise: before the partner of the first box from it on that has one on its A page, else after the last
    // one before it that has one there, else the boxes before its glyph. A turned glyph's own box partners through its glyph,
    // which the alignment pairs: a label set turned stands in the stream where its show is, so a picture's end after it stays
    // after it on A where no box of the page's own comes between them, 2610.21880v1 p5's third "Overhead (%)")
    const nb = pg.kinds.length
    const bp = m.boxPage[p]
    const bi = m.boxIndex[p]
    const turnedBox = new Map<number, [number, number]>()
    ;(pg.turned ?? []).forEach((t, j) => {
      const ap = m.turnedPage[p]?.[j] ?? 0
      if (t.box < 0 || ap === 0) return
      const ab = inkA.pages[ap - 1]!.turned?.[m.turnedIndex[p]![j] as number]?.box ?? -1
      if (ab >= 0) turnedBox.set(t.box, [ap, ab])
    })
    const partnerOn = (P: number, x: number): number => {
      if (bp?.[x] === P) return bi![x] as number
      const t = turnedBox.get(x)
      return t && t[0] === P ? t[1] : -1
    }
    const boxOf = (P: number, g: number, count: number) => {
      for (let x = count; x < nb; x++) {
        const a = partnerOn(P, x)
        if (a >= 0) return a
      }
      for (let x = Math.min(count, nb) - 1; x >= 0; x--) {
        const a = partnerOn(P, x)
        if (a >= 0) return a + 1
      }
      const A = inkA.pages[P - 1]!
      return A.boxAt[g] ?? A.kinds.length
    }
    const put = (x: DocPoint): [number, DocPoint] | null => {
      const w = at(x.glyph)
      return w ? [w[0], { name: x.name, glyph: w[1], box: boxOf(w[0], w[1], x.box) }] : null
    }
    // (each A page's points and paragraph points before this B page's: a paragraph end counts its own page's)
    const ptsBefore = out.map((c) => c.points.length)
    const parasBefore = out.map((c) => c.paras.length)
    const ptPage: number[] = []
    for (const x of pg.points) {
      const w = put(x)
      ptPage.push(w ? w[0] : 0)
      if (w) out[w[0] - 1]!.points.push(w[1])
    }
    const marks = pg.marks
    if (!marks) return
    const paraPage: number[] = []
    for (const x of marks.paras) {
      const w = put(x)
      paraPage.push(w ? w[0] : 0)
      if (w) out[w[0] - 1]!.paras.push(w[1])
    }
    for (const x of marks.paraEnds) {
      const w = put(x)
      if (!w) continue
      const P = w[0]
      let point = ptsBefore[P - 1] as number
      for (let q = 0; q < x.point; q++) if (ptPage[q] === P) point++
      let para = parasBefore[P - 1] as number
      for (let q = 0; q < x.para; q++) if (paraPage[q] === P) para++
      out[P - 1]!.paraEnds.push({
        ...w[1],
        point,
        para,
        b: [p + 1, nextB[Math.max(0, Math.min(n, x.glyph))] as number],
      })
    }
    for (const r of marks.regions) {
      const f = at(r.from)
      const t = at(r.to)
      if (!f || !t) continue
      if (f[0] === t[0]) out[f[0] - 1]!.regions.push({ kind: r.kind, from: f[1], to: t[1] })
      else {
        out[f[0] - 1]!.regions.push({ kind: r.kind, from: f[1], to: inkA.pages[f[0] - 1]!.glyphs.length })
        out[t[0] - 1]!.regions.push({ kind: r.kind, from: 0, to: t[1] })
      }
    }
    for (const x of marks.pictures) {
      const w = put(x)
      if (w) out[w[0] - 1]!.pictures.push(w[1])
    }
    for (const x of marks.fronts ?? []) {
      const w = put(x)
      if (w) out[w[0] - 1]!.fronts.push(w[1])
    }
    for (const x of marks.breaks ?? []) {
      const w = put(x)
      if (w) out[w[0] - 1]!.breaks.push(w[1])
    }
  })
  return out
}

/** an A page as the ink makers read one: pageInk's result for it, B's marks carried onto it, its glyphs' pictures (`pid`, a
 *  turned glyph's `pt` and `pid`) read again from those marks as pageInk reads them from its own (ink.mjs: a picture's id, its
 *  page's count of pictures opened, the innermost open) */
function pageOf(
  view: number[],
  raw: PageInk | null,
  docGlyphs: readonly DocGlyph[],
  c: Carried,
  turnedOwners: (string | null)[],
  formOf: (j: number) => { form: boolean; fid: number | undefined } | null,
  turnedForm: (boolean | null)[],
): TodayPage {
  const page = {
    view: [...view],
    points: c.points,
    paras: c.paras,
    paraEnds: c.paraEnds,
    breaks: c.breaks,
    afterB: c.afterB,
    regions: c.regions,
    pictures: c.pictures,
    turnedOwners,
  }
  if (!raw)
    return {
      ...page,
      glyphs: [],
      turned: [],
      boxes: [],
      paths: [],
      boxAt: [],
      shapes: new Map(),
      figures: new Map(),
      unseen: new Set(),
      cut: new Map(),
    }
  // (a glyph with its figure changed made by glyphWith, which keeps a page glyph's coordinates, never a spread)
  let glyphs: unknown[] = docGlyphs.map((g, j) => {
    const f = formOf(j)
    if (!f || (!!g.form === f.form && g.fid === f.fid)) return g
    return glyphWith(g, { form: f.form, fid: f.fid })
  })
  let turned: unknown[] = (raw.turned ?? []).map((t, j) => {
    const f = turnedForm[j]
    return f === null || f === undefined || !!t.form === f ? t : { ...t, form: f }
  })
  if (c.pictures.length) {
    const P = [...c.pictures].sort((a, b) => a.glyph - b.glyph)
    let seq = 0
    const stack: number[] = []
    const apply = (x: DocPoint) => {
      if (x.name === 'zs') stack.push(++seq)
      else if (x.name === 'ze') stack.pop()
    }
    let q = 0
    glyphs = (glyphs as DocGlyph[]).map((g, i) => {
      while (q < P.length && (P[q] as DocPoint).glyph <= i) apply(P[q++] as DocPoint)
      return glyphWith(g, { pid: stack.length ? stack.at(-1) : undefined })
    })
    turned = (turned as NonNullable<typeof raw.turned>).map((t) => {
      seq = 0
      stack.length = 0
      let pt = 0
      // (a point before it: before the level glyphs it follows, or at their count and before its own box)
      for (const x of P)
        if (x.glyph < t.at || (x.glyph === t.at && (t.box < 0 || x.box <= t.box))) {
          apply(x)
          pt++
        }
      const { pid: _, ...rest } = t as typeof t & { pid?: number }
      return { ...rest, pt, ...(stack.length ? { pid: stack.at(-1) } : {}) }
    })
  }
  return {
    ...page,
    glyphs,
    turned,
    boxes: raw.boxes,
    paths: raw.paths ?? [],
    boxAt: raw.boxAt,
    shapes: raw.shapes ?? new Map(),
    figures: raw.figures ?? new Map(),
    unseen: raw.unseen ?? new Set(),
    cut: raw.cut ?? new Map(),
    // (the boxes whose paint the ink cannot draw again as it is: no rule of an ink unit's line, own/own.ts lineRulesOf)
    ...(raw.unrepaintable ? { unrepaintable: raw.unrepaintable } : {}),
  }
}

// ---------------------------------------------------------------- the makers' flat pieces and the format's
const ENCODER = new TextEncoder()
const UTF8 = new TextDecoder('utf-8')
/** a text as the front end holds a source's: its UTF-8 bytes read latin1 (as ink-units.ts sourceView) */
export function latin1View(s: string): string {
  const b = ENCODER.encode(s)
  let out = ''
  for (let i = 0; i < b.length; i += 0x8000) out += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return out
}
/** a string held as UTF-8 bytes read latin1 (the makers' flat pieces) as Unicode; one already wide as it is */
export function unicodeOf(s: unknown): string {
  if (typeof s !== 'string') return ''
  let ascii = true
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c > 0xff) return s
    if (c > 0x7f) ascii = false
  }
  if (ascii) return s
  const b = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i)
  return UTF8.decode(b)
}
/** a unit's content as flat pieces (TodayPiece, the makers' reading of a unit): an element with the kind the instrument states */
function flatOf(content: readonly Piece[], out: TodayPiece[] = []): TodayPiece[] {
  for (const p of content) {
    if (p.t === 'text') out.push({ t: 'text', s: latin1View(p.s) })
    else if (p.t === 'el') out.push({ t: 'ph', src: latin1View(p.src ?? ''), kind: p.kind })
    else if (p.t === 'unit') out.push({ t: 'nested' })
    else {
      if (p.open !== undefined) out.push({ t: 'open', src: latin1View(p.open) })
      flatOf(p.content, out)
      if (p.close !== undefined) out.push({ t: 'close', src: latin1View(p.close) })
    }
  }
  return out
}
/** a content's forced breaks' element ids, depth first (kind `break`) */
function breaksOf(content: readonly Piece[], out: string[] = []): string[] {
  for (const p of content) {
    if (p.t === 'el' && p.kind === 'break') out.push(p.id)
    else if (p.t === 'span') breaksOf(p.content, out)
  }
  return out
}
/** the first element of a content, depth first (the first `ph` piece of its flat pieces) */
function firstEl(content: readonly Piece[]): string | null {
  for (const p of content) {
    if (p.t === 'el') return p.id
    if (p.t === 'span') {
      const x = firstEl(p.content)
      if (x !== null) return x
    }
  }
  return null
}
/** a group's style, read off its command: the instrument's table (instrument/instrument.ts SPAN_STYLES, the same seven),
 *  held to it command by command by packages/engine/tests/sides.test.ts; each entry a command of LaTeX's kernel or of a
 *  package's (hyperref's \href, \url, \hyperlink and \hyperref; ulem's \uline; color's \textcolor, \color and \colorbox;
 *  listings' \lstinline), a mirror of their definitions, never a list of the cases a paper gave */
const SPAN_STYLES: [RegExp, string][] = [
  [/^\\(?:textbf|bfseries|bf|mathbf|boldsymbol)\b/, 'bold'],
  [/^\\(?:textit|itshape|it|emph|em|textsl|slshape|sl)\b/, 'italic'],
  [/^\\(?:texttt|ttfamily|tt|verb|lstinline)\b/, 'mono'],
  [/^\\(?:textsc|scshape)\b/, 'sc'],
  [/^\\(?:href|url|hyperlink|hyperref)\b/, 'link'],
  [/^\\(?:textcolor|color|colorbox)\b/, 'colour'],
  [/^\\(?:underline|uline)\b/, 'underline'],
]
export const groupStyleOf = (src: string) =>
  SPAN_STYLES.find(([re]) => re.test((src ?? '').trimStart()))?.[1] ?? 'other'
/** the makers' flat pieces ([open … close] pairs) as the format's nested ones (an ink unit's pieces hold no nested unit): an
 *  element's kind its stated class (ink-units.ts statedClassOf), `other` for none; its run-in labels `must` */
export function contentOf(pieces: readonly TodayPiece[]): Piece[] {
  let level: Piece[] = []
  const stack: { outer: Piece[]; span: Extract<Piece, { t: 'span' }> }[] = []
  pieces.forEach((p, k) => {
    const id = String(k)
    switch (p.t) {
      case 'text':
        level.push({ t: 'text', s: unicodeOf(p.s) })
        break
      case 'ph':
        // (a forced break the ink unit states at TeX's point, ink-units.ts rule 3b: kind `break`, as a source unit's `\\` is)
        level.push({ t: 'el', id, kind: p.kind === 'break' ? 'break' : (classOf(p) ?? 'other'), src: unicodeOf(p.src) })
        break
      case 'open': {
        const style = groupStyleOf(unicodeOf(p.src))
        const span: Extract<Piece, { t: 'span' }> = {
          t: 'span',
          id,
          style,
          ...(style === 'link' ? { must: 1 as const } : {}),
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
        throw new Error(`a piece an ink unit does not make (${String(p.t).slice(0, 20)})`)
    }
  })
  // (its run-in labels `must`, as the source units': marks/run-ins.ts)
  return runIns(stack.length ? stack[0]!.outer : level)
}
/** an ink unit's colour group's open as its rule writes it (ink-units.ts groupsOf: the fill its glyphs hold), in xcolor's
 *  HTML model, which names a colour by its red, green and blue, two hexadecimal digits each */
const HTML_COLOUR = /^\\textcolor\[HTML\]\{([0-9A-Fa-f]{6})\}\{$/
/** each group's command, the fill its colour group's run is set in, and a link group's target, by its open piece's id.
 *  A source unit's colour group states the fill TeX set its run in,
 *  read off the marked compile's log; an ink unit has no log, and its colour group's source names that fill itself, the one its
 *  glyphs hold on A: stated so, as a source unit's (2609.36054v2 p1's grey e-mails, drawn in their note's black with none) */
export function spansOf(pieces: readonly TodayPiece[]): [string, SpanClass][] {
  const out: [string, SpanClass][] = []
  pieces.forEach((p, k) => {
    if (p.t !== 'open') return
    const src = unicodeOf(p.src)
    const m = /^\\([A-Za-z]+\*?)/.exec(src)
    const to = linkTargetOf(pieces, k)
    const rgb = HTML_COLOUR.exec(src)?.[1]
    if (m)
      out.push([
        String(k),
        { cmd: m[1]!, ...(rgb !== undefined ? { colour: Number.parseInt(rgb, 16) } : {}), ...(to ? { to } : {}) },
      ])
  })
  return out
}
/**
 * The target a link group's source names (SpanClass.to, the part's SpanAt.to): an \href's address, its first argument with
 * TeX's escapes undone (`\#`, `\%`, `\_`, `\&`, `\~`, `\$`), or a \url's, its text as written, each in the WHATWG URL
 * parser's form; a \hyperlink's
 * destination, its name, as the part states a named destination (PDF.js's dest as JSON, Link.to). None for any other group, a
 * \hyperref (its destination is its label's anchor, which TeX names), an address that is no absolute URL, and one the source
 * writes with a command or a group (only TeX expands it). `pieces` a unit's flat pieces (TodayPiece, strings as UTF-8 bytes read
 * latin1), `k` the group's open.
 */
export function linkTargetOf(
  pieces: readonly { t: string; s?: string; src?: string }[],
  k: number,
): { url: string } | { dest: string } | undefined {
  const open = unicodeOf(pieces[k]?.src)
  const href = /^\\href\*?\s*(?:\[[^\]]*\]\s*)?\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(open)
  const url = href
    ? href[1]!.replace(/\\([#%_&~$])/g, '$1')
    : /^\\url\*?\s*\{\s*$/.test(open)
      ? textOfGroup(pieces, k)
      : null
  if (url !== null) {
    if (/[\\{}]/.test(url)) return undefined
    try {
      return { url: new URL(url).href }
    } catch {
      return undefined
    }
  }
  const name = /^\\hyperlink\s*\{([^{}\\]*)\}/.exec(open)?.[1]?.trim()
  return name ? { dest: JSON.stringify(name) } : undefined
}
/** the text of the group opened at `k`, where it holds text alone up to its close (null where it holds anything else, or
 *  runs to the unit's end) */
function textOfGroup(pieces: readonly { t: string; s?: string }[], k: number): string | null {
  let s = ''
  for (let j = k + 1; j < pieces.length; j++) {
    const p = pieces[j]!
    if (p.t === 'close') return s
    if (p.t !== 'text') return null
    s += unicodeOf(p.s)
  }
  return null
}
