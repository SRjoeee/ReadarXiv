// The lines TeX drew under or through a group's text (docs/PDF-READER.md §18.126): ulem.sty's `\uline` (and its `\emph` under
// its default `\ULforem`), the kernel's `\underline`, a paper's macro around one of them or around ulem's `\uuline` or `\sout`
// (which, named in the text, are elements of the source reader's, kept the original's, and no group). Each is a rule TeX paints on the group's own lines, which the unit claims and erases with its text (own.ts
// lineRulesOf, Member.textBoxes): no glyph holds it, so a translation drawn in its place drew the text without it. A line is
// stated with its group (SpanAt.rules) only where it is the group's beyond doubt, read off A's ink alone: on EVERY line the
// group's glyphs stand on, one unbroken run of rules at that offset from the baseline, beginning where the group's first glyph
// on the line begins and ending where its last one ends (ulem's leaders, a box's rule, overlapping or abutting pieces: one
// run). So none is stated where the run is broken (ulem's `\dashuline`; its `\dotuline`, `\uwave` and `\xout` draw glyphs, no
// rule), where it runs past the group's text (a line two groups share; a table's rule under a row; a group inside an
// underlined one), where it stops short of it (a group holding an underlined one), where it is thick (soul's `\hl`, a box
// behind the text: no rule of the line's, lineRulesOf), or where the group is part of a word (its text abuts a letter before
// or after it: which translated characters stand for that part no reading tells). A fraction's bar is its formula's ink, no
// rule of the text's. Missing acceptable, wrong never: a line not stated stays as before (erased with the text where the
// unit claims it, its translation drawn without it). Where several groups hold the same glyphs (`\href{…}{\uline{…}}`), which of
// them TeX's line belongs to no reading of A tells: by convention the outermost carries it, once, and the groups inside it, whose
// translation is drawn inside its run, carry none. Its colour is the rule's own painted colour: a filled rule's fill, a stroked
// rule's stroke (pdfTeX strokes a thin rule, in the colour LaTeX's drivers set for strokes and fills alike; TeX's rule takes the
// colour current where the line's command runs, not the colour of the text set inside it: `\underline{\textcolor{red}{…}}`,
// red letters over a black line), stated where some glyph of the group is not set in it; nothing more where every glyph is, or
// where the reading knows no one colour of its pieces.
import { type Piece, texTypedMarks } from '@readarxiv/format'
import { isLetterOrDigit } from '@readarxiv/text'
import { RULE_EM } from '../own/own.ts'

/** a glyph of the member's text as the reading takes it: its character, page, advance box along its baseline, baseline, size */
export interface RuleGlyph {
  u: string
  page: number
  x0: number
  x1: number
  y: number
  size: number
  /** its fill, 0xRRGGBB (-1 none; absent, not read) */
  fill?: number
}
/** a painted box of the member's text (Member.textBoxes): page, x0, y0, x1, y1 (PDF units, y up), and the colour it is
 *  painted in where the reading knows one (0xRRGGBB: a filled path's fill, a stroked path's stroke, locate.ts paintsOf;
 *  absent, none known) */
export type RuleBox = readonly [page: number, x0: number, y0: number, x1: number, y1: number, colour?: number]
/** a line drawn under or through a group's text: its middle's distance below the baseline (negative: above it, a stroke
 *  through) and its thickness, PDF units at the group's size on A */
export type GroupRule = [offset: number, thickness: number]

/** a group's characters before its first anchor and after its last, spaces aside, as its text in the source holds them
 *  (`\emph{… Long Papers)}`: its closing parenthesis). Its anchors are its letters and digits, and, where the reader reads
 *  them (`anchored`: group-boxes.ts, an element drawn anew on one line), its elements: the alignment that finds a group's
 *  glyphs (group-style.ts groupLettersOf) matches letters and digits alone, and an element's glyphs are its own, so these
 *  stand under the group's line as no glyph of its */
export type GroupEdges = { lead: string; trail: string }
/** each group's edges (GroupEdges) by its open piece id, off the unit's content; `textOf`, an element's text where it is
 *  text (its class's); `anchored`, whether an element of no such text is an anchor of the groups holding it */
export function groupEdgesOf(
  content: readonly Piece[],
  textOf: (el: Extract<Piece, { t: 'el' }>) => string | undefined,
  anchored: (el: Extract<Piece, { t: 'el' }>) => boolean = () => false,
): Map<string, GroupEdges> {
  const out = new Map<string, GroupEdges>()
  // (an anchored element stands in the group's text as one character of its own: `\colorbox{…}{($x$)}` has its parentheses
  // at its edges, round the formula)
  const EL = '￼'
  const anchor = (c: string) => c === EL || [...c].some(isLetterOrDigit)
  const walk = (list: readonly Piece[]): string =>
    list
      .map((p) => {
        if (p.t === 'text') return p.s
        if (p.t === 'el') return textOf(p) ?? (anchored(p) ? EL : '')
        if (p.t !== 'span') return ''
        const s = walk(p.content)
        const chars = [...s].filter((c) => /\S/u.test(c))
        const a = chars.findIndex(anchor)
        const b = chars.findLastIndex(anchor)
        if (a >= 0) out.set(p.id, { lead: chars.slice(0, a).join(''), trail: chars.slice(b + 1).join('') })
        return s
      })
      .join('')
  walk(content)
  return out
}

/** two glyphs of a word stand closer than this share of their size: half TeX's narrowest interword space (cmr10's 3.33 pt
 *  less its 1.11 pt shrink, 0.22 em), above any kern TeX sets between two letters of a word */
export const WORD_GAP_EM = 0.11
/** two offsets or two thicknesses are one where they differ by less than this (PDF units): the PDF's rounding of numbers */
const SAME = 0.05

interface Line {
  page: number
  y: number
  size: number
  x0: number
  x1: number
  first: number
  last: number
}

/**
 * The lines TeX drew under or through each group of a member's text: by the group's open piece id, its rules (offset,
 * thickness), stated where every line of the group holds them as the group's (the module's rule), and their colour where some
 * glyph of the group is not set in it. `groups`, each group's glyphs (positions in `glyphs`, the member's text glyphs in stream
 * order), in the order group-style.ts groupLettersOf gives them: a group before every group it holds; `boxes`, the member's
 * text's painted boxes; `edges`, each group's characters at either end its letters are not (groupEdgesOf)
 */
export function groupRulesOf(
  groups: ReadonlyMap<string, readonly number[]>,
  glyphs: readonly RuleGlyph[],
  boxes: readonly RuleBox[],
  edges: ReadonlyMap<string, GroupEdges> = new Map(),
): [id: string, rules: GroupRule[], colour?: number][] {
  const out: [string, GroupRule[], number?][] = []
  if (!boxes.length) return out
  const shown = (q: number) => /\S/.test(glyphs[q]?.u ?? '')
  // (two groups holding the same glyphs, one inside the other (`\href{…}{\uline{…}}`): the outermost, the first of them in the
  // reading's order, carries the line; the others none, so the line is stated once and drawn once, under the outermost's run,
  // which holds theirs: distinctGroups)
  for (const [id, own] of distinctGroups(groups, glyphs, edges)) {
    // ---- its lines: its glyphs on one baseline of a page, each with its extent and its first and last glyph
    const lines: Line[] = []
    for (const q of [...own].sort((a, b) => a - b)) {
      if (!shown(q)) continue
      const g = glyphs[q]!
      const l = lines.find((l) => l.page === g.page && Math.abs(l.y - g.y) < 0.5 * Math.max(l.size, g.size))
      if (l) {
        if (g.x0 < l.x0) [l.x0, l.first] = [g.x0, q]
        if (g.x1 > l.x1) [l.x1, l.last] = [g.x1, q]
        l.size = Math.max(l.size, g.size)
      } else lines.push({ page: g.page, y: g.y, size: g.size, x0: g.x0, x1: g.x1, first: q, last: q })
    }
    if (!lines.length) continue
    // ---- part of a word: a letter abutting its first or its last glyph on that glyph's line, outside the group
    const inGroup = own
    const abuts = (q: number, side: -1 | 1) => {
      const g = glyphs[q]!
      for (let k = q + side; k >= 0 && k < glyphs.length; k += side) {
        if (!shown(k)) continue
        const n = glyphs[k]!
        if (inGroup.has(k) || n.page !== g.page || Math.abs(n.y - g.y) >= 0.5 * Math.max(n.size, g.size)) return false
        const gap = side > 0 ? n.x0 - g.x1 : g.x0 - n.x1
        return gap < WORD_GAP_EM * Math.max(n.size, g.size) && [...n.u].some(isLetterOrDigit)
      }
      return false
    }
    if (lines.some((l) => abuts(l.first, -1) || abuts(l.last, 1))) continue
    // ---- each line's runs of rules: the thin boxes on its band, joined where they meet at one offset and thickness
    let rules: GroupRule[] | null = null
    // (the colours of the pieces of the group's runs: undefined, a piece's none known)
    const colours = new Set<number | undefined>()
    for (const l of lines) {
      const runs: { mid: number; t: number; x0: number; x1: number; colours: (number | undefined)[] }[] = []
      const thin = boxes
        .filter(([p, x0, y0, x1, y1]) => {
          const h = y1 - y0
          return (
            p === l.page && h <= RULE_EM * l.size && x1 - x0 >= 2 * h && Math.abs((y0 + y1) / 2 - l.y) < 0.5 * l.size
          )
        })
        .sort((a, b) => a[1] - b[1])
      for (const [, x0, y0, x1, y1, colour] of thin) {
        const mid = (y0 + y1) / 2,
          t = y1 - y0
        // (a piece meets the run where its start is within the line's thickness of the run's end: leaders' pieces overlap, a
        // dash's gap is a dash apart)
        const r = runs.find((r) => Math.abs(r.mid - mid) < SAME && Math.abs(r.t - t) < SAME && x0 <= r.x1 + t)
        if (r) {
          r.x1 = Math.max(r.x1, x1)
          r.colours.push(colour)
        } else runs.push({ mid, t, x0, x1, colours: [colour] })
      }
      // (the group's: from its first glyph's start to its last glyph's end, each within the rule's own thickness: the box the
      // reading takes of a stroked rule is widened by half its thickness on every side (ink.ts), and a stroke's cap may reach
      // half its thickness past its end)
      const ends = runs.filter(
        (r) => Math.abs(r.x0 + r.t / 2 - l.x0) <= r.t + SAME && Math.abs(r.x1 - r.t / 2 - l.x1) <= r.t + SAME,
      )
      // (and no other run meets the group's text on the line: a line shared with what stands beside it, or another group's
      // inside it)
      if (runs.some((r) => !ends.includes(r) && r.x1 > l.x0 && r.x0 < l.x1)) {
        rules = []
        break
      }
      // (a statement the format cannot hold is not made: a line whose thickness is not positive at the part's two decimals
      // (a stroke of width 0, a hairline under 0.005) is no line of the group's, decided here on each line before the lines
      // are compared, so that a group whose other lines hold it at 0.01 states none, the lines differing; it still meets the
      // group's text above, as any run does)
      const kept = ends.filter((r) => r2(r.t) > 0)
      for (const r of kept) for (const c of r.colours) colours.add(c)
      const mine = kept.map((r): GroupRule => [r2(l.y - r.mid), r2(r.t)]).sort((a, b) => a[0] - b[0])
      if (rules === null) rules = mine
      else if (
        rules.length !== mine.length ||
        rules.some(([o, t], k) => Math.abs(o - mine[k]![0]) >= SAME || Math.abs(t - mine[k]![1]) >= SAME)
      ) {
        rules = []
        break
      }
      if (!rules.length) break
    }
    if (!rules?.length) continue
    // (its colour: the one colour every piece of its runs is painted in (a filled rule's fill, a stroked rule's stroke: TeX's
    // rule takes the colour current where its command runs, and LaTeX's colour drivers set both), stated where some glyph of the
    // group is not set in it)
    const [colour] = colours
    const known = colours.size === 1 && colour !== undefined && colour >= 0
    if (known && [...own].some((q) => shown(q) && glyphs[q]!.fill !== colour)) out.push([id, rules, colour])
    else out.push([id, rules])
  }
  return out
}

const r2 = (v: number) => Math.round(v * 100) / 100

/**
 * Each group's glyphs (groupGlyphsOf: its letters and digits, what stands between them, the characters its text holds at either
 * end) by its open piece id, in the reading's order (a group before every group it holds), but a group whose glyphs are those of
 * a group before it: two groups holding the same glyphs, one inside the other (`\href{…}{\uline{…}}`), whose line or box no
 * reading of A tells apart, are read once, as the first. Glyphs, not letters alone: `\emph{(\colorbox{…}{red})}`'s two groups
 * share their letters, and the outer one's parentheses are its own, so the inner one is a group of its own (its fill round its
 * letters alone). `els`, where the caller reads them, each group's elements' glyphs (positions in `glyphs`) by its id: anchors
 * of the group as its letters are (groupGlyphsOf over both: every glyph between them, and its edges read from the first and
 * the last of them, `\colorbox{…}{($x$)}`'s parentheses round its formula), and a group of elements alone
 * (`\colorbox{…}{$k$}`, no letter of its own) read by them, after the groups of letters. The one statement of which groups the
 * lines (groupRulesOf) and the boxes (group-boxes.ts) are read for
 */
export function distinctGroups(
  groups: ReadonlyMap<string, readonly number[]>,
  glyphs: readonly { u: string }[],
  edges: ReadonlyMap<string, GroupEdges>,
  els: ReadonlyMap<string, readonly number[]> = new Map(),
): [id: string, own: Set<number>][] {
  const out: [string, Set<number>][] = []
  const seen = new Set<string>()
  for (const id of new Set([...groups.keys(), ...els.keys()])) {
    const qs = groups.get(id) ?? []
    const inner = els.get(id) ?? []
    if (!qs.length && !inner.length) continue
    // (its anchors in stream order, letters and elements: a group's glyphs are as many as its text, read one at a time)
    const anchors = inner.length ? [...new Set([...qs, ...inner])].sort((a, b) => a - b) : qs
    const own = groupGlyphsOf(anchors, glyphs, edges.get(id))
    const key = [...own].sort((a, b) => a - b).join()
    if (seen.has(key)) continue
    seen.add(key)
    out.push([id, own])
  }
  return out
}

/** an edge's characters as glyphs stand for them, in the source's order: a sequence TeX's text fonts set as one glyph of their
 *  own (format's typed.ts, the one statement of them: the ligatures `` '' -- --- !` ?` and the quotes ` ') is that glyph (`set`)
 *  or, in a face that sets it as typed (the typewriter's), its characters (`typed`); any other character is itself */
function edgeSteps(s: string): { set: string | null; typed: string[] }[] {
  const out: { set: string | null; typed: string[] }[] = []
  const marks = texTypedMarks(s, true)
  for (let i = 0, m = 0; i < s.length; ) {
    const mark = marks[m]?.at === i ? marks[m++] : undefined
    const typed = mark ? [...s.slice(i, i + mark.n)] : [String.fromCodePoint(s.codePointAt(i)!)]
    out.push({ set: mark?.set ?? null, typed })
    i += mark ? mark.n : typed[0]!.length
  }
  return out
}

/**
 * A group's glyphs (positions in `glyphs`, the member's text glyphs in stream order): its letters and digits as aligned (`qs`,
 * group-style.ts groupLettersOf); every glyph between its first and its last in stream order (its punctuation, an element set
 * inside it); and before and after them, the characters its text holds at either end (`edge`, groupEdgesOf), each the glyph
 * next in the stream, as long as they agree. A character is compared as Unicode's compatibility form reads a glyph (NFKC: a
 * letter ligature its letters), and a typed sequence as TeX's text fonts set it (edgeSteps: the glyph TeX made of `` is the
 * opening double quote; before, the two grave accents met no glyph, the group began one glyph late and a fill painted before its
 * quote was outside its paint window)
 */
export function groupGlyphsOf(
  qs: readonly number[],
  glyphs: readonly { u: string }[],
  edge: GroupEdges | undefined,
): Set<number> {
  const shown = (q: number) => /\S/.test(glyphs[q]?.u ?? '')
  const own = new Set<number>()
  for (let q = qs[0]!; q <= qs.at(-1)!; q++) own.add(q)
  const is = (q: number, c: string) => glyphs[q]?.u.normalize('NFKC') === c.normalize('NFKC')
  const extend = (from: number, side: -1 | 1, edge: string) => {
    let k = from + side
    const next = () => {
      while (k >= 0 && k < glyphs.length && !shown(k)) k += side
      return k
    }
    const steps = edgeSteps(edge)
    for (const step of side < 0 ? steps.reverse() : steps) {
      // (the glyph TeX's font sets for it; else its characters as typed, all of them)
      if (step.set !== null && is(next(), step.set)) {
        own.add(k)
        k += side
        continue
      }
      const took: number[] = []
      for (const c of side < 0 ? [...step.typed].reverse() : step.typed) {
        if (!is(next(), c)) return
        took.push(k)
        k += side
      }
      for (const q of took) own.add(q)
    }
  }
  if (edge) {
    extend(qs[0]!, -1, edge.lead)
    extend(qs.at(-1)!, 1, edge.trail)
  }
  return own
}
