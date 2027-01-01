// Phase 2 of locate (locate.ts): each member's trail, the ink TeX set right after its last glyph that no unit owns,
// claimed as its element TRAIL, or, an author's member's whose source writes pieces after its name that own no ink, as the
// first of those pieces' (runOf).
// Reads: the index; the record's `members` and `units`; the ownership (a glyph another member holds is no trail).
// Writes: the ownership (each trail taken by its member, its element TRAIL or its run's first piece), `trailSep` (assigned:
// an author's trail's gap, which phase 6 states), `runShared` (assigned: the run's other pieces, which phase 6 states empty).
import type { Piece } from '@readarxiv/format'
import { isImage, isPath } from '../doc.ts'
import { TRAIL } from './facts.ts'
import { lineTextOf, scriptOn } from './ink-units.ts'
import { isInk, r2 } from './lines.ts'
import type { Claims } from './ownership.ts'
import {
  AUTHOR_KINDS,
  assign,
  BRACKET,
  CALL,
  INKED_CLASSES,
  lettersIn,
  type Member,
  UNIT_MARK,
  type Work,
} from './work.ts'

/** a word ends where two glyphs stand this share of their size apart, and a trail with it (the ink units' word rule,
 *  ink-units.ts wordsOf's WORD_GAP); a table's entry no unit is read by its words (facts-pass.ts readColumns) */
export const WORD_GAP = 0.12

export function claimTrails(w: Work, claims: Claims): void {
  const { ins, B, NB, m, inkA, pageA, pageB, unitB, gA, paraEnds } = w.ix
  const { members } = w
  // ---- a member's trail: the ink TeX set right after its last glyph, glued to it on its row, that no unit owns (a class's marks
  // after a name and its separator: Meta FAIR's \authorformat sets `#2$^{#1}$` and \addtolist ", " after each \author's text; the
  // \thanks mark \maketitle sets in an \rlap after a name), claimed as its element TRAIL, which travels with its text (its group
  // `.e`, El.trail: laid after its translation's end). Left where TeX set it, that ink fenced the member's room beside it and kept
  // the member after it on the row where it stood: 2604.14228v3's translated names each at its original's start, a hole after
  // each, 1706.03762v7's first name set small before its \thanks mark. Glued: its glyphs one after the other in TeX's stream,
  // no other unit's between, each on the member's line (its box meeting the last glyph's across: a raised mark is, which a
  // row's baseline rule, ON_ROW, is not) and no word's gap (WORD_GAP, the ink units' word rule) after the one before; a mark TeX
  // set past a skip (an \hspace, a \hfill: a proof's QED box) is none of it, and stays (Room.stays)
  // A run TeX states (marks.ts \axtcall: the point `<i>c` the marked compile sets before each author's call, the command
  // or the \and that opens unit i's block, where TeX sets it on a line): an author's member owns what stands on its last line
  // between its end mark and the next author's call, before any unit's mark or bracket, whatever the gap (ICML's \, before its
  // marks, 0.17 em, past WORD_GAP: the marks were left behind its name's translation), and nothing past it, which the next
  // author's lead is (own/own.ts MR 5); a row of another line there (1706.03762v7's e-mails, under each place before NeurIPS'
  // \And) is none of it, left the original's where TeX set it (taken, the place was laid on two lines at 8.97 pt). The last of such calls, an author whose own call is stated with no call after it, owns what
  // stands on its last line before the paragraph TeX ends after it (Instrument.tex.paragraphEnds), no unit's mark between: the
  // end of the list its calls make (ICML's last name, "Zuo Bai 2 †"); a row of another line before that end (an e-mail a class
  // sets under the last name in its tabular) is none of it, and the glue rule below reads the run. Where no call is stated (a
  // class that stores its list and sets it whole, 2604.14228v3's \addtolist), the glue rule below, as before.
  // An author's member (the author block's names and places, docs/PDF-READER.md §18.59) also owns, past a word's gap, the ink of
  // no letter TeX set after it on its last line, up to the next unit's ink in B's stream: what TeX set as part of its line (a
  // \thanks mark after `\hspace{1.7mm} `, a footnote mark after `\,`, a postal code between two places) moves with it, the gap
  // TeX set before it stated (El.sep) and laid before its crop. Left where TeX set it, it fenced the member's room and its
  // neighbour's: 1706.03762v7's last name (no call after NeurIPS' last block) drawn at 0.875 beside its ‡, 2608.16117v1's
  // "19104," parting its line's runs, two places at 0.8. Ink holding a letter is text, never a trail: a class's "and" between two
  // names is an ink unit's, translated (the walk ends at it); a member of no author block keeps the glue rule alone.
  // A separator TeX set after the next author's call, the called author starting on another row (llncs's
  // `Hualuo Liu\inst{2} \and \\ Chunjie Zhang`, or a row TeX wrapped there): it stands on the row of the name it follows, no
  // lead of the next (whose label is what stands on its start's line, own/own.ts MR 5), and is the member's run, glued after
  // it, where it holds no letter; a separator of a word (", and") is the ink units' whole, translated and laid after the name in
  // its row's flow, as between two names of a row. The rows read as the trail reads its line (a glyph's box meeting the last
  // glyph's across): the called author's first glyph off the member's last line is another row. Left no one's, the comma stood
  // at the original row's end, past the shorter translated row (2604.10456v1, rows 1 and 2)
  const calledOwn = new Set<string>()
  for (const pg of B.pages) for (const x of pg.points ?? []) if (CALL.test(x.name)) calledOwn.add(x.name.slice(0, -1))
  const runEndOf = (mem: Member): { at: number; line: boolean; start?: number } | null => {
    if (!AUTHOR_KINDS.has(mem.kind)) return null
    const p = (pageB[mem.bLast] as number) - 1
    const o = m.offB[p] as number
    const pts = B.pages[p]?.points ?? []
    const k = pts.findIndex((x) => x.name === `${mem.unit}e`)
    if (k < 0) return null
    let next = Number.POSITIVE_INFINITY
    for (let j = k + 1; j < pts.length; j++) {
      const x = pts[j]!
      if (CALL.test(x.name)) {
        // (and the called author's start on this page, else the page's end: the glyph before which it begins)
        const own = `${x.name.slice(0, -1)}s`
        let start = o + (B.pages[p]?.glyphs.length ?? 0)
        for (let q = j + 1; q < pts.length; q++)
          if (pts[q]!.name === own) {
            start = o + pts[q]!.glyph
            break
          }
        return { at: o + x.glyph, line: false, start }
      }
      if (UNIT_MARK.test(x.name) || BRACKET.test(x.name)) {
        next = o + x.glyph
        break
      }
    }
    if (!calledOwn.has(String(mem.unit))) return null
    const from = o + pts[k]!.glyph
    const end = paraEnds.find((e) => e >= from)
    return end === undefined || end > next || pageB[end - 1] !== pageB[mem.bLast] ? null : { at: end, line: true }
  }
  // (an author's trail past a word's gap: the gap TeX set before it, by member ord)
  const trailSep = new Map<number, number>()
  // (the pieces of a run but its first, by `${unit}|${piece}`: their ink the first's, each stated empty by phase 6)
  const runShared = new Set<string>()
  for (const mem of members) {
    if (!mem.located || mem.fixed || mem.figure || mem.kind === 'cell' || mem.name !== undefined || mem.bLast < 0)
      continue
    const end = m.bToA[mem.bLast] as number
    if (end < 0) continue
    // (CHANGED: the member's last line is its own glyphs on its last glyph's baseline (lineOf), its band and its text, not its
    // last glyph's ink: a comma after a name stands at the baseline, and a mark TeX raised right after it read off the line)
    const { last, text } = lineOf(w, mem, end)
    // (an author's ink ends where its element boxes on its last glyph's band end, an ORCID icon after the name, no glyph: what
    // TeX set right after the icon is glued to the member, and a gap is read from there, as the crop it travels in ends there)
    let boxEnd = last.x1
    if (AUTHOR_KINDS.has(mem.kind))
      for (const l of mem.elBoxes.values())
        for (const [p, i] of l) {
          const bx = inkA.pages[p - 1]?.boxes
          if (p !== pageA[end] || !bx || (bx[4 * i] as number) < last.x0) continue
          if ((bx[4 * i + 1] as number) < last.top && (bx[4 * i + 3] as number) > last.bottom)
            boxEnd = Math.max(boxEnd, bx[4 * i + 2] as number)
        }
    let prev = boxEnd > last.x1 ? { ...last, x1: boxEnd } : last
    const trail: number[] = []
    // (the boxes TeX painted in it, A's [page, index] and B's [page index, box index] of each, and the trail's length at each)
    const boxes: [ap: number, ai: number, p: number, x: number, n: number][] = []
    let apart = false
    // (what the trail keeps whatever follows: the marks it opens with, one after the other, its scripts and every glyph
    // before a box TeX painted in it, and what TeX glued to the member before the first gap)
    let kept = 0
    const run = runEndOf(mem)
    let call = run ? run.at : -1
    // (the list's end: every free ink glyph before it on the member's last line, else the glue rule)
    if (run?.line)
      for (let b = mem.bLast + 1; b < run.at && b < NB && (unitB[b] as number) < 0; b++) {
        const a = m.bToA[b] as number
        if (a < 0 || !claims.free(a) || pageA[a] !== pageA[end]) continue
        const g = gA(a)
        if (isInk(g) && (g.top <= last.bottom || g.bottom >= last.top)) {
          call = -1
          break
        }
      }
    // (ONE SEQUENCE: what TeX shipped after the member's last glyph, in its order, each glyph after the boxes painted before it.
    // An author's trail holds those boxes too: a rule or an image of no unit's with a partner on the page of its last glyph,
    // meeting that glyph's line, or meeting a box taken before it: one over the other across, less than a line between them
    // (the dot of an icon's letter over the line, a cap over a stem, a block over a block with white between the two; a rule
    // lines under a mark, or one over the white between two marks, meets none and stays), and not before its start (an
    // ORCID icon a class draws after the name, no glyph), up to the box of the next author's call or of any unit's mark or
    // bracket after its end point, which the next author's ink is.
    // A box is a mark as a script is, and is never cut: what stands before it stays with it whatever follows (a comma between
    // two icons), and a glyph on it is kept as a script is (a badge's number). Whose a letter is, no box says: the glyph rule
    // below alone (glued to the name or a script of its line, the member's; past a gap, or past a box that stands between
    // the two, the text going on, where the walk ends). The letter the walk ends at says whose a box is: one it lies on is
    // the ground TeX painted under that text (a word's colour), given back with every box taken after it and the trail cut
    // to where it stood, so that a ground and its letters travel together (a badge's ID glued to the name) or stay together.
    // `meets`: the first box taken that ink overlaps, each edge `t` further across and `u` further up and down (a box: a
    // word's gap, WORD_GAP of the name's size, and that size), -1 where none; given its far edges first, ink lies on that
    // box: it passes no edge of it by a word's gap)
    const pB = (pageB[mem.bLast] as number) - 1
    const oB = m.offB[pB] as number
    const pg = B.pages[pB]!
    let to = 0
    if (AUTHOR_KINDS.has(mem.kind)) {
      const k = pg.points.findIndex((x) => x.name === `${mem.unit}e`)
      const stop = (x: { name: string }) => CALL.test(x.name) || UNIT_MARK.test(x.name) || BRACKET.test(x.name)
      to = (k < 0 ? undefined : pg.points.slice(k + 1).find(stop))?.box ?? pg.kinds.length
    }
    let xb = (pg.boxAt[mem.bLast - oB] as number | undefined) ?? to
    const bx = inkA.pages[(pageA[end] as number) - 1]!.boxes
    const meets = (x0: number, y0: number, x1: number, y1: number, t: number, u = t) =>
      boxes.findIndex(
        ([, i]) =>
          x0 < (bx[4 * i + 2] as number) + t &&
          y0 < (bx[4 * i + 3] as number) + u &&
          x1 > (bx[4 * i] as number) - t &&
          y1 > (bx[4 * i + 1] as number) - u,
      )
    for (let b = mem.bLast + 1; ; b++) {
      for (const upto = Math.min(to, (pg.boxAt[b - oB] as number | undefined) ?? to); xb < upto; xb++) {
        const kind = pg.kinds[xb] as number
        const ap = m.boxPage[pB]?.[xb] ?? 0
        if (!(isPath(kind) || isImage(kind)) || ap !== pageA[end] || (ins.boxes[pB]?.unit[xb] ?? -1) >= 0) continue
        const ai = m.boxIndex[pB]![xb] as number
        const [x0, y0, x1, y1] = [0, 1, 2, 3].map((q) => bx[4 * ai + q] as number) as [number, number, number, number]
        const met = meets(x0, y0, x1, y1, WORD_GAP * last.size, last.size) >= 0
        if (x0 < last.x0 || ((y0 >= last.top || y1 <= last.bottom) && !met)) continue
        boxes.push([ap, ai, pB, xb, trail.length])
        kept = trail.length
      }
      if (!(b < NB && pageB[b] === pageB[mem.bLast] && (unitB[b] as number) < 0)) break
      if (call >= 0) {
        if (b >= call) break
        const a = m.bToA[b] as number
        if (a < 0 || !claims.free(a) || pageA[a] !== pageA[end]) continue
        const g = gA(a)
        // (on the member's last line alone: another row before the call, an e-mail a block sets under its place, is no trail)
        if (isInk(g) && g.top > last.bottom && g.bottom < last.top) trail.push(a)
        continue
      }
      const a = m.bToA[b] as number
      if (a < 0 || !claims.free(a) || pageA[a] !== pageA[end]) break
      const g = gA(a)
      // (a glyph that paints nothing, a word space a producer wrote as one, decides nothing for an author's member: the ink after
      // it does, past the gap it stands in)
      if (!isInk(g) && AUTHOR_KINDS.has(mem.kind)) continue
      if (!isInk(g) || g.top <= last.bottom || g.bottom >= last.top || g.x0 < prev.x0) break
      // (past a word's gap, and on after it: an author's member alone, and ink of no letter alone. A letter on the line after it
      // is the paragraph's own text going on (acmart's reference format: "Ru Huang. 2027. ABNAT", the year the sentence's): none of
      // what stands past the gap is the member's then, as the end mark's walk reads text no unit owns after a unit's end)
      const wide = g.x0 - prev.x1 > WORD_GAP * Math.max(g.size, prev.size)
      // (CHANGED: a script of the member's line (smaller than its text and off its baseline, ink-units.ts scriptOn) that TeX set
      // right after it, and every one after that before any other glyph: a run of marks, whole past a thin space inside it)
      const script = scriptOn(text, g) !== 0
      const on = meets(g.ix1, g.top, g.ix0, g.bottom, WORD_GAP * g.size)
      if (on < 0 && boxes.at(-1)?.[4] === trail.length) apart = true
      if ((script && kept === trail.length) || on >= 0) kept = trail.length + 1
      if (wide || apart) {
        if (!AUTHOR_KINDS.has(mem.kind)) break
        if (!apart) kept = Math.max(kept, trail.length)
        if (!script && lettersIn(g.u) > 0) {
          // (CHANGED: cut back to what is kept, the glued part or the run of scripts, whichever is longer: marks TeX set as a
          // script are no text of the sentence that goes on after them, whatever follows: REVTeX's "Bob Ray,¹,²,³ and Cy
          // Day⁴"; on a box taken, to before that box, its ground, which goes back with the boxes after it)
          trail.length = on < 0 ? kept : boxes.splice(on)[0]![4]
          break
        }
        apart = true
      }
      trail.push(a)
      prev = g
    }
    // (the separator TeX set after the next author's call, the called author's first glyph on another row: on the member's last
    // line, holding no letter)
    const first = run?.start !== undefined && run.start < NB ? (m.bToA[run.start] as number) : -1
    const offRow =
      first < 0 || pageA[first] !== pageA[end] || gA(first).top <= last.bottom || gA(first).bottom >= last.top
    if (call >= 0 && run?.start !== undefined && offRow) {
      const said: number[] = []
      let word = false
      for (let b = call; b < run.start && b < NB && (unitB[b] as number) < 0; b++) {
        const a = m.bToA[b] as number
        if (a < 0 || !claims.free(a) || pageA[a] !== pageA[end]) continue
        const g = gA(a)
        if (!isInk(g) || g.top <= last.bottom || g.bottom >= last.top) continue
        if (lettersIn(g.u) > 0) {
          word = true
          break
        }
        said.push(a)
      }
      if (!word) trail.push(...said)
    }
    // (ONE OWNER PER INK: an author's member whose source writes pieces after its name that own no ink — llncs's `\inst{1}`, a
    // class's `\textsuperscript{…}`, `\inst{…}\orcidID{…}`, an `\IEEEauthorrefmark` list —, set past the end mark where a front
    // unit's marks state no point between them (marks.ts: no mark of a piece after a front unit's last text): what TeX set
    // there is those pieces' ink, never a trail of no piece beside them, which left each piece stating no ink and no text, and
    // the typesetter, which cannot tell a piece TeX set nothing for from one whose ink was not found, refused the member
    // `unproven`: every name of the block drawn in the original, whatever the translator gave (2604.10456v1's eleven). The run
    // is the first piece's ink, a crop of TeX's own setting drawn where the translation sets that piece; each other piece of
    // the run is stated empty (El.text '', phase 6), its ink in the first's, so that the run is drawn once, in TeX's order,
    // wherever a translation sets the pieces and whatever their order. The run is what TeX painted there, its boxes too (an
    // ORCID icon `\orcidlink` draws, no glyph, before a class's mark: 2610.20451v1's "Davide Usseglio", the icon then REVTeX's
    // "2"). Where the source writes no such piece the sequence is the member's trail, an element of no piece, its boxes with
    // its glyphs. One owner either way, and one claim, which the ownership refuses whole where a box of it is another's)
    const pieces = AUTHOR_KINDS.has(mem.kind) ? runOf(w, mem) : []
    const owner = pieces[0] ?? TRAIL
    const taken =
      (trail.length > 0 || boxes.length > 0) &&
      claims.take(mem, {
        els: new Map(trail.length ? [[owner, trail]] : []),
        elBoxes: new Map(boxes.length ? [[owner, boxes.map(([ap, ai]): [number, number] => [ap, ai])]] : []),
        elBoxesB: new Map(boxes.length ? [[owner, boxes.map(([, , p, x]): [number, number] => [p, x])]] : []),
      })
    if (!taken) continue
    for (const id of pieces.slice(1)) runShared.add(`${mem.unit}|${id}`)
    // (the gap TeX set before a trail of no piece the glue rule read (`sep`), past a word's: from the member's own ink's end to
    // where the kept ink begins, its leftmost box or its first glyph. Read once, here: the run's first piece is laid where the
    // translation sets it, glued there as a piece is)
    const g0 = trail.length ? gA(trail[0] as number) : undefined
    const gap = Math.min(g0?.x0 ?? Number.POSITIVE_INFINITY, ...boxes.map(([, i]) => bx[4 * i] as number)) - boxEnd
    const wide = gap > WORD_GAP * Math.max(g0?.size ?? 0, last.size)
    if (wide && !pieces.length && call < 0) trailSep.set(mem.ord, r2(gap))
  }
  assign(w, 'trailSep', trailSep)
  assign(w, 'runShared', runShared)
}

/** a member's last glyph `end` (A's) and its last line: the band across every glyph of its own text on that glyph's baseline on
 *  its page (TeX sets one line's text on one baseline, read on the engine's hundredth), and that text's size and baseline as a
 *  line's scripts are read against (ink-units.ts lineTextOf). Read off the last glyph alone, a comma after a name, whose ink
 *  stands at the baseline, left the marks TeX raised right after it off the line: REVTeX's "Ann Lee,¹,*", kept where TeX set
 *  them, which fenced the next name's join and its row's run (a blank before the last name) */
function lineOf(w: Work, mem: Member, end: number) {
  const { gA, pageA } = w.ix
  const g = gA(end)
  let top = g.top,
    bottom = g.bottom
  const own: { size: number; y: number }[] = []
  for (const a of mem.text) {
    if (pageA[a] !== pageA[end]) continue
    const x = gA(a)
    if (r2(x.y) !== r2(g.y) || !isInk(x)) continue
    top = Math.max(top, x.top)
    bottom = Math.min(bottom, x.bottom)
    own.push(x)
  }
  // (a plain glyph of its coordinates: a page glyph's are read by getters, which a spread does not copy (glyph.ts))
  return { last: { x0: g.x0, x1: g.x1, y: g.y, size: g.size, top, bottom }, text: lineTextOf(own) }
}

/** a unit's pieces in the source's order, a group's inside where it stands: its texts, its elements and nested units */
function flatOf(content: readonly Piece[], out: Piece[] = []): Piece[] {
  for (const p of content) {
    if (p.t === 'span') flatOf(p.content, out)
    else out.push(p)
  }
  return out
}

/**
 * The pieces a member's trail is the ink of, in the source's order: those its unit's source writes after its last text and
 * after the last piece that owns ink, each of a class drawn from its ink (INKED_CLASSES) that owns no glyph and no box of its
 * own, is not stated to set nothing (the instrument's `empty`) and was not set before the unit's start (`outside`); a piece of
 * no ink of its own (a space, a switch) passed over. None where the source writes no such piece: the trail is then ink of no
 * piece (a class's separator, a mark of the class's own lists), and stays the member's trail
 */
function runOf(w: Work, mem: Member): string[] {
  const unit = w.units[mem.unit]
  if (!unit) return []
  const { emptyPiece, outsidePiece } = w.ix
  const classOf = new Map(unit.classes ?? [])
  const seq = flatOf(unit.content)
  const run: string[] = []
  for (let k = seq.length - 1; k >= 0; k--) {
    const p = seq[k]!
    if (p.t === 'text') {
      if (/\S/.test(p.s)) break
      continue
    }
    if (p.t !== 'el' && p.t !== 'unit') continue
    if ((mem.els.get(p.id)?.length ?? 0) > 0 || (mem.elBoxes.get(p.id)?.length ?? 0) > 0) break
    const key = `${mem.unit}|${p.id}`
    const stated = classOf.get(p.id)?.cls ?? (p.t === 'unit' ? 'note-mark' : p.kind)
    if (!INKED_CLASSES.has(stated) || emptyPiece.has(key) || outsidePiece.has(key)) continue
    run.unshift(p.id)
  }
  return run
}
