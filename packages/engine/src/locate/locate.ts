// locate(instrument, inkA, mapping): every unit the instrument owns, on arXiv's page (ARCHITECTURE.md's Located).
//
// - A unit is LOCATED where every glyph it owns on B has a partner on A (or is a line-end hyphen a `hyphen` hunk holds, or lies
//   off its page), and every rule and image it owns pairs with A's. No partial credit, no threshold; a unit that is not
//   located stays the original's, with the cause: `content difference: <class>` (the hunk class that holds its first
//   unmatched glyph, B's and A's glyphs differing there; or a rule, an image, a turned glyph with no partner), `no ink` (the
//   instrument gives it none), or the instrument's own why.
// - Its ink on A: its glyphs' partners, each in the role and piece its B glyph has, and A's own unmatched glyphs inside its A
//   span whose matched neighbours on both sides are its own (a word TeX broke on A and not on B: its hyphen; a content
//   difference: A's own glyphs there), in their neighbours' role where both have one, else its text's.
// - Everything geometric is A's: lines cut in its own glyph run (lines.ts), elements' ink per line, its label, its room, its
//   style's size and fill; TeX's statements where the instrument has them (its alignment). Where it stands on A against B:
//   `same` (every pair within 0.01 pt on its page), `shifted` (each of B's lines moved whole), `respaced`, `rebroken`.
// - Members: one placement per unit, a babel name's every occurrence its own; then the units no source unit is, made on A by
//   the ink makers where A's pages are given (ink.ts: ink units, kept blocks, figure texts, of A's glyphs no source unit owns, B's
//   marks carried onto A), none on a page on which TeX set no text of its own (a page our compile never makes among them: the
//   original's, PDF-READER §19.12). Flows: members that share a TeX line, consecutive in the stream. Ties: a table's cells; a
//   figure's set. Links: A's annotations, each owned by the element or the text its rectangle lies over.
// - Link previews (docs/PDF-READER.md §20): each float's box on A from its brackets on B (floats.ts), and where each destination
//   of A's links lands (targets.ts), both read after everything else and changing nothing of it.
// - Groups: per member and page, `<ord>.<page>.t` its text (and a name's or figure text's word), `.e` its
//   travelling elements, `.l` its label; a display, a kept block and what is not located are in no group.
import type { Mapping } from '../align/align.ts'
import type { Doc } from '../doc.ts'
import type { Instrument } from '../instrument.ts'
import { abstractTitles } from './abstract-titles.ts'
import { END, TRAIL } from './facts.ts'
import { factsOf } from './facts-pass.ts'
import { keepArtefacts, keepOwnParagraphs } from './artefacts.ts'
import { endMarks } from './end-marks.ts'
import { frameTurned, holdTurned } from './turned-frames.ts'
import { framesOnPage, type PaintedFrame } from './frames.ts'
import { frameMeasures, groupBoxes, lineGeometry, rooms } from './geometry.ts'
import { floatBoxes } from './floats.ts'
import { flowsAndTies, rowAligns } from './flows.ts'
import { leadNames } from './leads.ts'
import { linksOnA } from './links.ts'
import { paragraphMeasures } from './measures.ts'
import { placeUnits } from './members.ts'
import { empty } from './place.ts'
import { groupsOf, type Owned, ownershipOf } from './ownership.ts'
import { sentenceStarts } from './sentences.ts'
import { targetsOf } from './targets.ts'
import { unitsMadeOnA } from './page-units.ts'
import { claimTrails } from './trails.ts'
import {
  type BoxPaint,
  eachBetweenPaired,
  field,
  type Located,
  type LocateOptions,
  type Member,
  open,
  type Rect4,
  type Work,
} from './work.ts'

export { eachBetweenPaired, type Located, type LocateOptions, type Member }
export { urlBreaks } from './geometry.ts'
export { TEXT_NAMES } from './page-units.ts'
export type { Place } from './work.ts'

// ---- each A page's closed painted paths that hold text (frames.ts), read before the ink step takes A's raw pages: given
// (`frames`), else read off the raw pages (their lines, fills and colours: what the frames keep once the pages are let go)
function paintedOf(inkA: Doc, o: LocateOptions): Map<number, readonly PaintedFrame[]> {
  const out = new Map<number, readonly PaintedFrame[]>()
  inkA.pages.forEach((pg, i) => {
    const raw = o.pages?.[i]
    const f = o.frames?.[i] ?? (raw ? framesOnPage(raw, pg) : null)
    if (f?.length) out.set(i + 1, f)
  })
  return out
}

// ---- each A page's painted paths and the colour each is painted in, read before the ink step takes A's raw pages (as the
// frames are; given, `paints`, as the frames may be): by box index, a path the page fills in a colour, that colour (pageInk's
// Shape.colour) where the fill covers what was painted under it (Shape.opaque: at an alpha of 1, under no blend mode but Normal
// and no soft mask; a translucent highlight's colour is not what the page shows there, and drawn again it would be drawn
// opaque), and a path it strokes alone, its stroke's colour (Shape.strokeColour) where its stroke covers what was painted under it
// as a fill's must (Shape.strokeOpaque: at a stroking alpha of 1, Normal, no soft mask; a frame's side or a rule read off a
// translucent stroke would be drawn again opaque, and one the ink cannot tell is opaque is not claimed); none for a pattern's, a transparent one, one
// painted at an alpha of 0, a path past SHAPE_NUMBERS_PAGE, one the page does not show. A stroke that is one straight solid
// line, level or upright, states its true extent (`edge`): its centre line, widened across by half the stroke's width on
// either side and along by the same where its cap reaches past its ends (a round or projecting square cap; a butt cap ends
// where the line does), as the PDF defines a stroke (ISO 32000-1 §8.5.3.2, 8.4.3.3): the box the ink reads of it is widened
// by half its width on every side, past a butt cap's end. One width only where the reading states it (Shape.width: none under
// a transform that scales across and along differently, whose level and upright lines are of two widths); one line only where
// its pieces run on without a gap (several pieces stroked at once along one line with gaps between them are no solid rule). The colour of a line TeX drew under a group's text is read from them
// (geometry.ts readGroupRules), and a group's fill and frame (geometry.ts groupBoxes)
export function paintsOf(inkA: Doc, o: LocateOptions): Map<number, ReadonlyMap<number, BoxPaint>> {
  const out = new Map<number, ReadonlyMap<number, BoxPaint>>()
  inkA.pages.forEach((_, i) => {
    const given = o.paints?.[i]
    if (given) {
      if (given.size) out.set(i + 1, given)
      return
    }
    const shapes = o.pages?.[i]?.shapes,
      unseen = o.pages?.[i]?.unseen
    if (!shapes?.size) return
    const paints = new Map<number, BoxPaint>()
    for (const [b, sh] of shapes) {
      if (unseen?.has(b)) continue
      if (sh.fill) {
        if (sh.colour !== undefined && !sh.pattern && sh.opaque) paints.set(b, { colour: sh.colour })
      } else if (sh.stroke && sh.strokeColour !== undefined && sh.strokeOpaque) {
        const edge = sh.dashed || sh.width === undefined ? null : edgeOf(sh.segs, sh.width, sh.cap ?? 0)
        paints.set(b, { colour: sh.strokeColour, stroked: true, ...(edge ? { edge } : {}) })
      }
    }
    if (paints.size) out.set(i + 1, paints)
  })
  return out
}
/** a stroke's points lie on one level or one upright line where they differ by no more than this across it (PDF units, a
 *  point of the page): the PDF's numbers are written rounded, so the ends of one rule TeX set level differ by that rounding
 *  alone, and a hundredth of a point holds it */
const ONE_LINE = 0.01
/** a stroke's true extent where its lines lie on one level or one upright line and run on without a gap (the module's
 *  `paintsOf`), else null */
function edgeOf(segs: ArrayLike<number>, width: number, cap: number): Rect4 | null {
  if (!segs.length) return null
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (let k = 0; k + 1 < segs.length; k += 2) {
    const x = segs[k]!,
      y = segs[k + 1]!
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  const h = width / 2,
    e = cap === 0 ? 0 : h
  // (one line: its points within the PDF's rounding of one another across it, its pieces covering it end to end)
  if (y1 - y0 <= ONE_LINE) return covers(segs, 0) ? [x0 - e, (y0 + y1) / 2 - h, x1 + e, (y0 + y1) / 2 + h] : null
  if (x1 - x0 <= ONE_LINE) return covers(segs, 1) ? [(x0 + x1) / 2 - h, y0 - e, (x0 + x1) / 2 + h, y1 + e] : null
  return null
}
/** whether a stroke's pieces (x0, y0, x1, y1 each) along one line cover it from its least end to its greatest with no gap
 *  wider than the PDF's rounding (ONE_LINE): read along x (`along` 0) or y (1). Each piece by its ends, in order along the
 *  line; one piece always does */
function covers(segs: ArrayLike<number>, along: 0 | 1): boolean {
  const spans: [number, number][] = []
  for (let k = 0; k + 3 < segs.length; k += 4) {
    const a = segs[k + along]!,
      b = segs[k + 2 + along]!
    spans.push(a < b ? [a, b] : [b, a])
  }
  spans.sort((p, q) => p[0] - q[0])
  let reach = spans[0]?.[1] ?? 0
  for (const [a, b] of spans) {
    if (a > reach + ONE_LINE) return false
    if (b > reach) reach = b
  }
  return true
}

// ---- the facts of each located member read off the page for the typesetter (facts-pass.ts)
function facts(w: Work, owned: Owned): void {
  const { ins, inkA, m, unitB, roleB, pieceB, pageA, paraEnds, framesA, paintedA } = w.ix
  const { members, units } = w
  factsOf({
    ins,
    inkA,
    m,
    members,
    owned,
    pageA,
    unitB,
    roleB,
    pieceB,
    ends: paraEnds,
    units,
    framed: new Set(framesA.keys()),
    painted: paintedA,
  })
}

/** locate's phases, called in the order they run, which is the contract: each phase's file says what it reads of the record
 *  and what it writes, and a field one phase assigns is read only after it (work.ts `field`). The ownership of A's glyphs is
 *  no field of the record: locate makes it and hands each phase the face it may use (ownership.ts), `Claims` to the phases
 *  that claim, `Owned` to those that read who owns a glyph, nothing to the others */
export function locate(ins: Instrument, inkA: Doc, m: Mapping, o: LocateOptions = {}): Located {
  const w = open(ins, inkA, m, paintedOf(inkA, o), paintsOf(inkA, o))
  // (the members of the paper's documents before this one: nobody here, each holding its number)
  while (w.members.length < (o.membersBefore ?? 0)) w.members.push(empty(w, -1, '', ''))
  const claims = ownershipOf({ size: w.ix.pageA.length, aToB: m.aToB, unitB: w.ix.unitB })
  placeUnits(w, claims) // 1
  const held = holdTurned(w) // 1b: the units TeX set turned held out of the page's readings, for their frames
  claimTrails(w, claims) // 2
  keepArtefacts(w, claims) // 3
  keepOwnParagraphs(w) // 3b
  unitsMadeOnA(w, claims, o) // 4 (5, the units born on A, went with PIPELINE 135: page-units.ts)
  abstractTitles(w) // 4b
  lineGeometry(w, claims) // 6: reads an ownership still open
  groupBoxes(w, claims) // 6b: a group's fill and frame, claimed with its member's text
  sentenceStarts(w) // 7
  frameMeasures(w) // 8
  paragraphMeasures(w) // 8, after the frames' measures
  endMarks(w, claims) // 9: the last claim
  // (frozen: a write after this throws; the phases after read it)
  const owned = claims.freeze()
  rooms(w) // 10
  leadNames(w) // 11
  facts(w, owned) // 12
  flowsAndTies(w) // 13
  rowAligns(w) // 14
  linksOnA(w, owned, o, held) // 15: an annotation over a held unit's turned glyphs its member's
  const frames = frameTurned(w, held) // 16: the units TeX set turned, read in their frames
  const t0 = o.now?.() ?? 0
  const floats = floatBoxes(w, owned) // 17: each float's box, by its brackets
  const t1 = o.now?.() ?? 0
  const refusedTargets: Located['refusedTargets'] = []
  const targets = o.dests ? targetsOf(w, o.dests, floats, refusedTargets) : [] // 18: where each destination of A's links lands
  const t2 = o.now?.() ?? 0
  const located = close(w, owned, frames, floats, targets)
  located.refusedTargets = refusedTargets
  if (o.now) located.linkMs = { floats: t1 - t0, targets: t2 - t1 }
  return located
}

/** what locate states, read off the record its phases wrote: the wrap's groups, the ownership's check, the counts */
function close(
  w: Work,
  owned: Owned,
  frames: Located['frames'],
  floats: Located['floats'],
  targets: Located['targets'],
): Located {
  const { ins } = w.ix
  const { units, members, stats, displays, floatLines } = w
  const flows = field(w, 'flows')
  const ties = field(w, 'ties')
  const links = field(w, 'links')
  const noteUnlocated = (c: string) => {
    stats.unlocated[c] = (stats.unlocated[c] ?? 0) + 1
  }
  // ---- groups for the wrap (ownership.ts), and the check: the members' lists and the groups against the owners
  const { groups, figureGroups } = groupsOf(w.ix, units, members)
  const disagreements = owned.check(members, groups)

  for (const mem of members) {
    if (mem.unit < 0 || mem.unit >= ins.units.length) continue
    if (mem.located) {
      stats.located++
      if (mem.place) stats.places[mem.place]++
      if (mem.opensLost) stats.opensLost = (stats.opensLost ?? 0) + mem.opensLost
      if (mem.opensUnstated) {
        stats.opensUnstated ??= { anchored: 0, plain: 0 }
        stats.opensUnstated.anchored += mem.opensUnstated[0]
        stats.opensUnstated.plain += mem.opensUnstated[1]
      }
      for (const [j, anchored] of mem.opensPlain ?? []) {
        stats.opensPlain ??= []
        stats.opensPlain.push([mem.ord, j, anchored])
      }
      if (mem.opensStated) {
        stats.opensStated ??= { span: 0, el: 0, break: 0, region: 0, text: 0, words: 0 }
        const s = stats.opensStated
        for (const k of Object.keys(s) as (keyof typeof s)[]) s[k] += mem.opensStated[k]
      }
    } else noteUnlocated(mem.cause ?? 'no ink')
  }
  return {
    units,
    members,
    flows,
    ties,
    frames,
    links,
    floats,
    targets,
    groups,
    figureGroups,
    stats,
    displays,
    floatLines,
    disagreements,
  }
}

export { END, TRAIL }
