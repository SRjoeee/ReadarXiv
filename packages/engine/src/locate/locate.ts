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
import { END, TRAIL } from './facts.ts'
import { factsOf } from './facts-pass.ts'
import { keepArtefacts } from './artefacts.ts'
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
import { groupsOf, type Owned, ownershipOf } from './ownership.ts'
import { sentenceStarts } from './sentences.ts'
import { targetsOf } from './targets.ts'
import { unitsMadeOnA } from './page-units.ts'
import { claimTrails } from './trails.ts'
import { eachBetweenPaired, field, type Located, type LocateOptions, type Member, open, type Work } from './work.ts'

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

// ---- each A page's painted fills and their colours, read before the ink step takes A's raw pages (as the frames are; given,
// `fills`, as the frames may be): by box
// index, the colour of each path the page fills in one (pageInk's Shape.colour; none for a pattern's, a transparent one, one
// painted at an alpha of 0, a stroke alone, a path past SHAPE_NUMBERS_PAGE). The colour of a line TeX drew under a group's text is read from it (geometry.ts
// readGroupRules)
function fillsOf(inkA: Doc, o: LocateOptions): Map<number, ReadonlyMap<number, number>> {
  const out = new Map<number, ReadonlyMap<number, number>>()
  inkA.pages.forEach((_, i) => {
    const given = o.fills?.[i]
    if (given) {
      if (given.size) out.set(i + 1, given)
      return
    }
    const shapes = o.pages?.[i]?.shapes,
      unseen = o.pages?.[i]?.unseen
    if (!shapes?.size) return
    const fills = new Map<number, number>()
    for (const [b, sh] of shapes)
      if (sh.fill && sh.colour !== undefined && !sh.pattern && !unseen?.has(b)) fills.set(b, sh.colour)
    if (fills.size) out.set(i + 1, fills)
  })
  return out
}

// ---- the facts of each located member read off the page for the typesetter (facts-pass.ts)
function facts(w: Work, owned: Owned): void {
  const { ins, inkA, m, unitB, roleB, pieceB, pageA, framesA, paintedA } = w.ix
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
  const w = open(ins, inkA, m, paintedOf(inkA, o), fillsOf(inkA, o))
  const claims = ownershipOf({ size: w.ix.pageA.length, aToB: m.aToB, unitB: w.ix.unitB })
  placeUnits(w, claims) // 1
  const held = holdTurned(w) // 1b: the units TeX set turned held out of the page's readings, for their frames
  claimTrails(w, claims) // 2
  keepArtefacts(w, claims) // 3
  unitsMadeOnA(w, claims, o) // 4 (5, the units born on A, went with PIPELINE 135: page-units.ts)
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
