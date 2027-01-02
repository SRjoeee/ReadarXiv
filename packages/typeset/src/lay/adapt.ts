// The adapter: a part's member (Placed) made the composition's prepared member, its setting through the unit rules from the
// facts the part states: U.blocks (blocks2 over the member's lines: each Line a rectangle and its line facts, KEPT lines
// kept, TeX's \lineskip, where TeX's forced breaks and the paragraphs it opened end its lines: U.breaks' maps, the
// reading's), U.decor (decorBefore and decorAfter: the alignment stated, the label's ink, the room beside its lines
// Room.side, the row kept after it, the displays set with the short skip), U.params (the size the style states, the edges
// its lines' PINNED flags and Room.next state, a CJK cell's bands over the page's rules), and, within its flow, the shared
// row it starts on and the row it leaves (Placed.join, the members before and after it). The reading and the tokens
// (U.elements to U.marks, B.tokens to B.measure) are not adapted here: the caller hands them in (`Reading`), the gate's
// runner the recorded ones (the tap's), so that a difference the runner finds is a fact of the setting's. A member the
// stage does not set says why (`stop`), never silently.
import type { Placed } from '@readarxiv/format'
import { classifyFont } from '../breaker/font-names.ts'
import { wordSegmenter, wordsOf } from '../breaker/words.ts'
import { type NumberCrop, numberCrop } from '../fit/numbered.ts'
import type { FitBlock, FitParams, Stay, Tokens } from '../fit/types.ts'
import type { Row, RowLine, RunRow } from '../shared/row-start.ts'
import type { RuleParams } from '../types.ts'
import { blocks as blocksOf, type LineInfo, measureOf, ON_BASE, ONE_EDGE } from '../unit/blocks.ts'
import type { Breaks } from '../unit/breaks.ts'
import {
  carriedCrop,
  type DecorLabel,
  decorAfter,
  decorBefore,
  INK_UNIT_KINDS,
  type KeptRow,
  type ShortSkip,
  type Side,
  widen,
} from '../unit/decor.ts'
import { cropOfBox } from '../unit/crops.ts'
import { floatMember, params, unitSizeOf } from '../unit/params.ts'
import { type Rect, rectKey, rectKeyNoX0 } from '../util.ts'
import type { FlowMember } from './flow.ts'

type Line = Placed['lines'][number]
const KEPT = 1,
  PINNED = 2,
  SHORTSKIP = 4

/** a trail's crop's element index (Tok.crop.k): no piece's (a piece's is its index, 0 up), never a label's (none) */
const TRAIL_K = -1
/** an end mark's crop's element index, the one the prepare claimed after the unit's end point (El.end): no piece's */
const END_K = -2

/** what the reading (L5) and the tokens (L7) decided of the member, handed in until the adapter makes them */
export type Reading = {
  tokens: Tokens
  /** the label drawn anew in the target (U.label's relabel or head), its text; null where it stays the original's */
  labelDrawn: string | null
  /** the label is the member's own laying's to take (lay/entry.ts, the one decision its reading follows too): carried to a
   *  centred line's start, moved as a heading's number; else it stays where TeX set it (a name before the member, a label
   *  the add-on keeps in its text's group) */
  relabels: boolean
  /** a name leads the member (U.lead) */
  lead: boolean
  /** the CJK body face's size correction (B.faces), U.params' trackStart reads it */
  cjkSize: number | undefined
  /** the kept regions (runs of KEPT lines, in order) the translation passes (U.breaks' referenced): what its tokens block to */
  referenced: ReadonlySet<number>
  /** U.breaks' maps (lay/read.ts: TeX's forced breaks and paragraphs paired with the row), which number the regions
   *  `referenced` names; absent where the reading is not the part's (the gate's runner hands recorded tokens), and a member
   *  whose part states a break or a paragraph point is then not set */
  breaks?: Pick<Breaks, 'regionOf' | 'breakAt' | 'joinAt' | 'paraAt'>
  /** the tokens are the unit's own (lay/read.ts): the adapter sets a carried label's crop before them, which recorded tokens
   *  handed in already hold */
  own?: boolean
}
export type AdaptInput = {
  m: Placed
  /** the member before it in its flow, and after it (their shared rows: Placed.join) */
  before: Placed | null
  after: Placed | null
  /** whether the member after it will be laid (admitted: it has a row and no prepare's reason) */
  afterOpen: boolean
  R: RuleParams
  /** the call's measure and patterns, as the fit reads them (FitParams) */
  measure: FitParams['measure']
  patterns: FitParams['patterns']
  /** the page's rules (A's, the add-on manifest's: Room.band's source) */
  rulesOf: (page: number) => readonly number[] | null | undefined
  lineskip: readonly [number, number] | null
  reading: Reading
  /** the middle of the free paper it shares on its baseline with a member that may widen into it too, left and right
   *  (sharedPaper; NaN where it shares none) */
  shared?: readonly [number, number]
  /** the line of TeX's it shares whole with the members beside it, set centred, flush right or flush left (rowLinesOf) */
  line?: Omit<RowLine, 'left' | 'right'>
  /** the target's language (Rules.target), whose words a merged cell the lay fills is broken between (breaker/words.ts); absent,
   *  such a cell is filled as before */
  to?: string
}
type Adapted = { member: FlowMember } | { stop: string }

/** a line's rectangle, the key the reading holds it by: across its ink, and up and down a band of its size from its
 *  baseline, BELOW under it and ABOVE over it, to a hundredth (the line's top and bottom, its fonts' boxes, are its `exact`
 *  facts, which the \lineskip rule reads) */
const BELOW = 0.215,
  ABOVE = 0.683
const r2 = (v: number) => Math.round(v * 100) / 100
/** a line's size: the median of its main glyphs' sizes as the prepare states it (Line's 11th field), else the member's */
const sizeOf = (l: Line, m: Placed): number => (l[10] as number | undefined) ?? m.style.size
export const rectOf = (l: Line, m: Placed): Rect => {
  const [x0, x1] = m.kind === 'cell' ? cellExtent(l, m) : [l[2], l[3]]
  return [l[0], r2(x0), r2(l[4] - BELOW * sizeOf(l, m)), r2(x1), r2(l[4] + ABOVE * sizeOf(l, m))]
}
/**
 * A table cell's own room on a line, where its column's box is not its room (columnRoomOf: the part states none, or it is laid
 * otherwise): what TeX set on it, its glyphs' advances (the line's x0 and x1) and its
 * elements' ink on its baseline, which an italic letter's overhang takes past its advance (2610.17024v1 p14's cells "p=5 n=20
 * …": the p's ink at 149.79, its line's advances from 150.42).
 * A room of the advances alone is that much narrower than the ink, and a translation opening with that p would be set a step
 * under the original's size. A centred cell's stays
 * centred where TeX centred its line, its advances' middle (TeX's column class, Placed.align), as wide as its own ink needs
 * (2602.23285v2 p19's "Top-τ", the τ's ink 0.74 pt past its line's end). A held line's is its own
 */
function cellExtent(l: Line, m: Placed): [number, number] {
  let x0 = l[2],
    x1 = l[3]
  if (l[9] & KEPT) return [x0, x1]
  const band = 0.4 * sizeOf(l, m)
  for (const [, e] of m.els ?? [])
    for (const k of e.ink)
      if (k[0] === l[0] && Math.abs(k[5] - l[4]) < band && k[1] < l[3] && k[3] > l[2]) {
        x0 = Math.min(x0, k[1])
        x1 = Math.max(x1, k[3])
      }
  if (m.align !== 'c') return [x0, x1]
  const mid = (l[2] + l[3]) / 2,
    half = Math.max(mid - x0, x1 - mid)
  return [mid - half, mid + half]
}
/**
 * A table cell's room in its column (Room.column: its column's box widened by the column's share of the blank beside it, never
 * past its own side; docs/PDF-READER.md §18.13, and for a cell of several lines §18.75): the room each of
 * its lines is laid in, in its column's alignment (its class: Placed.align; a cell of several lines its box so, its lines in the
 * box by Placed.inner: FitBlock.box), at the largest size not over the original's that fits every line, the same room at every
 * size (no step down in its own ink's width first, no room opening only where it is clipped at its floor: X.further's 'widen').
 * Undefined where the part states none (a part made before, a column whose box is not established, a paragraph cell's), for a
 * cell with a held line or lines on two pages, and where ink not its own stands inside the room on its line (its Room.side short
 * of an edge of it: a mark TeX set in its entry past a space; the engine never states a room past a side that reaches the box,
 * so this is a side short of the box): each laid in its own room as before
 */
function columnRoomOf(m: Placed): readonly [number, number] | undefined {
  const c = m.room.column
  const l = m.lines[0]
  // (a cell of several lines too, every line its: the lines of a box TeX set in the cell, one unit (§18.75), each laid in the
  // cell's room in its column whichever line it is, so that no cell is drawn smaller for having become one unit; a paragraph
  // cell states no column. Its lines on one page; none held)
  if (m.kind !== 'cell' || !c || !l || m.lines.some((x) => x[0] !== l[0] || x[9] & KEPT)) return undefined
  const side = m.room.side
  if (side && (side[0] > c[0] + 0.01 || side[1] < c[1] - 0.01)) return undefined
  return c
}
/** a label on a row of its own (Label: no line of the member's, its own line's alignment): IEEEtran's "TABLE I" */
export const labelOwnRow = (lb: Placed['label']): boolean => !!lb && lb.line === undefined && lb.align !== undefined
/** the label as U.decor reads it: its parts' ink as its characters, the first and the last reaching its ink's own ends (decor
 *  reads every glyph of the label: a bracket before its name, "(a)", that no part names, is its ink's all the same) */
function labelOf(m: Placed, drawn: string | null): (DecorLabel & { chars: NonNullable<DecorLabel['chars']> }) | null {
  const lb = m.label
  if (!lb) return null
  const size = lb.style?.size ?? m.style.size
  const parts = [lb.name, lb.num, lb.punct].filter((x) => x !== undefined) as [string, number[]][]
  const chars = (parts.length ? parts : [['', lb.ink] as [string, number[]]]).map(([text, ink]) => ({
    ch: text,
    x0: ink[1]!,
    x1: ink[3]!,
    page: ink[0]!,
    yb: ink[5]!,
    size,
  }))
  const onInk = chars.filter((c) => c.page === lb.ink[0])
  if (onInk.length) {
    const first = onInk.reduce((a, c) => (c.x0 < a.x0 ? c : a)),
      last = onInk.reduce((a, c) => (c.x1 > a.x1 ? c : a))
    first.x0 = Math.min(first.x0, lb.ink[1])
    last.x1 = Math.max(last.x1, lb.ink[3])
  }
  return {
    x1: Math.max(...chars.map((c) => c.x1)),
    text: parts.map(([t]) => t).join(''),
    chars,
    ...(drawn !== null ? { drawn } : {}),
  }
}

/**
 * The free paper two members share on one baseline (two authors set side by side; a table cell's own widening reads its side
 * alone, half way to the glyph beside it, the adapter's cellSideOf): where a line's Room.side stops at another
 * member's ink on its baseline (within 0.4 of the smaller size) and that one's stops at its own, both may widen into the paper
 * between, and each takes its half, neither widening over the other's text, as two figure texts on one line share it (half
 * the line to each one's band). Not between a member and the one it shares a row with (Placed.join, a name's bound member:
 * set as one row). By ord, [left, right] the middle of the paper on each side, NaN where it shares none
 */
export function sharedPaper(flows: readonly (readonly Placed[])[], page: number): Map<number, [number, number]> {
  const rowOf = new Set<string>()
  for (const flow of flows)
    for (let k = 1; k < flow.length; k++)
      if (flow[k]!.join || flow[k - 1]!.bound) rowOf.add(`${flow[k - 1]!.ord}|${flow[k]!.ord}`)
  const ls = flows
    .flat()
    .flatMap((m) =>
      m.kind === 'figure' || !m.room.side
        ? []
        : m.lines.filter((l) => l[0] === page && !(l[9] & KEPT)).map((l) => ({ m, l, side: m.room.side! })),
    )
  const out = new Map<number, [number, number]>()
  const at = (ord: number) => out.get(ord) ?? out.set(ord, [Number.NaN, Number.NaN]).get(ord)!
  for (const a of ls)
    for (const b of ls) {
      if (a.m === b.m || a.l[3] > b.l[2] + 0.01) continue
      if (Math.abs(a.l[4] - b.l[4]) >= 0.4 * Math.min(sizeOf(a.l, a.m), sizeOf(b.l, b.m))) continue
      if (Math.abs(a.side[1] - b.l[2]) > 0.02 || Math.abs(b.side[0] - a.l[3]) > 0.02) continue
      if (rowOf.has(`${a.m.ord}|${b.m.ord}`) || rowOf.has(`${b.m.ord}|${a.m.ord}`)) continue
      const mid = (a.l[3] + b.l[2]) / 2
      const A = at(a.m.ord),
        B = at(b.m.ord)
      A[1] = Number.isFinite(A[1]) ? Math.min(A[1], mid) : mid
      B[0] = Number.isFinite(B[0]) ? Math.max(B[0], mid) : mid
    }
  return out
}

/**
 * The paragraphs of TeX's that several members of a flow fill whole, set centred or flush right (RowLine), by ord: each member
 * after the first on the line the one before ends (Placed.join on its baseline), its lines TeX's next lines of the paragraph,
 * one under the other; nothing of the page between two of them there but the second's own label, which goes with it (what
 * stays there would stay inside the run: a join kept by other ink, the one's Room.side not reaching the other); no name among
 * them (S.names sets a babel name on its own, or as the lead of the member it binds), no cell nor figure text (set in boxes of
 * their own). Its alignment is TeX's: the one its members' own marks state (Placed.align where `read` holds no 'align'), all
 * alike; a member made on A (an ink unit: text TeX set that no unit owns, amsart's "AND" between two names) states none of
 * TeX's for the line and takes the line's. A line TeX set justified needs nothing: its members run on from its first one's start
 * already (S.rowStart). One TeX set flush left (`left`, the lay's; docs/PDF-READER.md §18.60) is a run from its start too: laid
 * member by member, each member's room ended at the next one's label or text (Room.side), though that moves with the next member,
 * laid from this one's end, and the first name shrank where the line had room after its last (2609.20976v1 p1, JCAP's names at
 * 0.9). The parity's verdict asks without it: a flush-left line's members are judged by their starts and gaps, which is the
 * line's reading already. Its rows are TeX's lines, each from its first glyph's start (a member's label's,
 * where it stands first on it) to its last one's end: IJCAI's names, one centred paragraph over three lines, each \and's comma
 * the next name's label, a name over two lines (2611.00342v1 p1). A paragraph of several lines is the run's whole, nothing of
 * the page before its first member nor after its last on their lines
 */
export function rowLinesOf(
  flows: readonly (readonly Placed[])[],
  o: { left?: boolean } = {},
): Map<number, Omit<RowLine, 'left' | 'right'>> {
  const out = new Map<number, Omit<RowLine, 'left' | 'right'>>()
  const onRow = (a: Placed, b: Placed) => {
    const l = a.lines.at(-1),
      f = b.lines[0]
    return !!b.join && !!l && !!f && l[0] === f[0] && Math.abs(l[4] - f[4]) < 0.05
  }
  // (its label standing on its first line, before its text)
  const labelFirst = (m: Placed): number[] | null => {
    const lb = m.label,
      l = m.lines[0]
    if (!lb || !l) return null
    const on = lb.line !== undefined ? lb.line === 0 : lb.ink[0] === l[0] && Math.abs(lb.ink[5] - l[4]) < 0.05
    return on ? lb.ink : null
  }
  // (a join kept by something of the page other than the member's own label: the ink beside the one before stops short of the
  // label, and the ink beside the member short of the one before's end, both as Room.side states them, to the part's hundredth)
  const keptOther = (a: Placed, b: Placed) => {
    if (!b.join?.[1]) return false
    const lb = labelFirst(b),
      end = a.lines.at(-1)?.[3]
    if (!lb || end === undefined) return true
    return !((b.room.side && b.room.side[0] >= end - 0.01) || (a.room.side && a.room.side[1] <= lb[1]! + 0.01))
  }
  const ink = new Set(INK_UNIT_KINDS)
  for (const flow of flows)
    for (let k = 0; k < flow.length; ) {
      let j = k
      while (j + 1 < flow.length && onRow(flow[j]!, flow[j + 1]!)) j++
      const row = flow.slice(k, j + 1)
      k = j + 1
      if (row.length < 2) continue
      if (
        row.some(
          (m, q) =>
            m.why ||
            m.kind === 'name' ||
            m.kind === 'cell' ||
            m.kind === 'figure' ||
            (q > 0 && keptOther(row[q - 1]!, m)),
        )
      )
        continue
      const told = row.filter((m) => !ink.has(m.kind) && !(m.read ?? []).includes('align')).map((m) => m.align)
      const align = told[0]
      if ((align !== 'c' && align !== 'r' && !(o.left && align === 'l')) || told.some((a) => a !== align)) continue
      // (its rows: the first member's lines, then each member's lines after its first, each TeX's next line under the one before)
      const rows: RunRow[] = []
      let lines = true
      for (const [q, m] of row.entries())
        m.lines.forEach((l, i) => {
          const at = q > 0 && i === 0 ? rows.at(-1)! : undefined
          if (!at) {
            const up = rows.at(-1)
            if (up && (l[0] !== up.page || l[4] > up.baseline - 0.05)) lines = false
            rows.push({ page: l[0], baseline: l[4], x0: l[2], x1: l[3] })
          } else {
            at.x0 = Math.min(at.x0, l[2])
            at.x1 = Math.max(at.x1, l[3])
          }
          const lb = i === 0 ? labelFirst(m) : null
          if (lb) rows.at(-1)!.x0 = Math.min(rows.at(-1)!.x0, lb[1]!)
        })
      if (!lines) continue
      // (a paragraph of several lines is the run's whole: nothing of the page before its first member on its first line nor after
      // its last one on its last line, as their Room.side states it, to their column's edge. Its lines are laid anew, its members'
      // text moving from one to another: beside ink that stays there it would take or lose text under it. 2608.16117v1 p1's
      // places, another flow's after them on their last line. One line keeps its members on it, its middle TeX's: as before)
      const a = row[0]!,
        z = row.at(-1)!
      if (
        rows.length > 1 &&
        !(
          a.room.side &&
          a.room.side[0] <= a.lines[0]![7] + 0.01 &&
          z.room.side &&
          z.room.side[1] >= z.lines.at(-1)![8] - 0.01
        )
      )
        continue
      const line = { ords: row.map((m) => m.ord), align, rows } as const
      for (const m of row) out.set(m.ord, line)
    }
  return out
}

/** U.blocks, U.decor and U.params over a member's stated facts; with the rows it shares in its flow */
export function adapt(i: AdaptInput): Adapted {
  const { m, R } = i
  if (m.why) return { stop: m.why }
  if (!m.lines.length) return { stop: 'no lines' }
  const read = i.reading.breaks
  if (
    !read &&
    (m.els?.some(([, e]) => e.ends || e.opens !== undefined) || m.spans?.some(([, x]) => x.opens !== undefined))
  )
    return { stop: 'breaks (U.breaks not adapted)' }
  const lines = m.lines
  const rects = lines.map((l) => rectOf(l, m))
  // (a cell whose room in its column the part states: that every line's room; U.breaks' maps, keyed by each line's own
  // rectangle as the reading read it, carried onto the room's, so that a forced break whose next line opens a region of its own
  // (a lead read off the page: no pitch, U.breaks breakAt) still ends its line there, §18.75)
  const column = columnRoomOf(m)
  const moved = new Map<string, string>()
  if (column)
    for (const [j, r] of rects.entries()) {
      rects[j] = [r[0], r2(column[0]), r[2], r2(column[1]), r[4]]
      moved.set(rectKey(r), rectKey(rects[j]!))
    }
  const carried = <V>(map: Map<string, V> | null): Map<string, V> | null =>
    map && moved.size ? new Map([...map].map(([k, v]) => [moved.get(k) ?? k, v])) : map
  const br = read && {
    regionOf: carried(read.regionOf)!,
    breakAt: carried(read.breakAt)!,
    joinAt: carried(read.joinAt)!,
    paraAt: read.paraAt && moved.size ? new Set([...read.paraAt].map((k) => moved.get(k) ?? k)) : read.paraAt,
  }
  // (each line's frame: its run of lines on one page and column)
  const frames: number[] = []
  lines.forEach((l, j) => {
    const p = lines[j - 1]
    frames.push(j && p && p[0] === l[0] && p[1] === l[1] ? frames[j - 1]! : j ? frames[j - 1]! + 1 : 0)
  })
  const lineInfo = new Map<string, LineInfo>()
  lines.forEach((l, j) => {
    const info: LineInfo = {
      baseline: l[4],
      size: sizeOf(l, m),
      top: l[5],
      bottom: l[6],
      exact: true,
      file: true,
      j,
      frame: frames[j]!,
      m0: l[7],
    }
    lineInfo.set(rectKey(rects[j]!), info)
    lineInfo.set(rectKeyNoX0(rects[j]!), info)
  })
  // (the KEPT lines: a display's rows, a held line; each run of them a region, as U.breaks numbers them where no forced
  // break opens one; the reading's numbering where it hands U.breaks' maps)
  const keepKeys = lines.flatMap((l, j) => (l[9] & KEPT ? [rectKey(rects[j]!)] : []))
  const regionOf = new Map<string, number>()
  let region = -1
  lines.forEach((l, j) => {
    if (!(l[9] & KEPT)) return
    if (!(j && lines[j - 1]![9] & KEPT)) region++
    regionOf.set(rectKey(rects[j]!), region)
  })
  const kind = m.kind as string
  const fixed = m.fixed ?? 0
  const labelKept = !!m.label && !!(fixed & 4)
  // (the reading's decision, not read again here: a member's own label is not one a name stands before)
  const relabels = i.reading.relabels
  // (a label on a line of its own is laid as a row of its own (entry.ts labelRowOf): no line of the member's starts at it)
  const label = labelOwnRow(m.label) ? null : labelOf(m, i.reading.labelDrawn)
  // (a label drawn anew is the first line's: its rectangle starts at the label. But a label TeX hung beside its
  // text, every text line of the member starting at one x past the label's end and the label at the measure's start (the
  // caption package's `hang`, \hangindent its label box's width, the label and its separator: 2609.36054v2 p3's "Figure 1." at
  // 47, its text's lines at 95.61, 3.94 pt after it), hangs its text by TeX's own rule at the drawn label's width: the label at
  // its place, the space TeX set after it (`hangGap`), every text line from there to its right edge (docs/PDF-READER.md
  // §18.29). Widened to the label, the block's edge would be the label's and every line after the first would run under it)
  let hang: number | undefined
  let hangGap = 0
  if (label?.drawn) {
    const r0 = rects[0]!,
      lx0 = Math.min(...label.chars.map((c) => c.x0))
    if (lx0 < r0[1] - 0.5 && label.chars.every((c) => c.page === r0[0])) {
      const text = lines.filter((l) => !(l[9] & KEPT))
      const hung =
        !!m.label &&
        text.length > 1 &&
        text.every((l) => Math.abs(l[2] - text[0]![2]) <= 0.01) &&
        text[0]![2] > m.label.ink[3] &&
        Math.abs(m.label.ink[1] - lines[0]![7]) <= 0.01
      // (and where TeX states the hang, read from its statement (docs/PDF-READER.md §18.94, H1 (a)): the later text lines of the
      // first line's frame stand at the left measure the first of them states (Line[7]), that measure right of the first
      // line's; the first line's text begins at it and the label at the first line's measure start; each within what a line's
      // ink differs by under one measure (ONE_EDGE: a protruded first glyph, 2610.20266v1 p1's abstract 0.31 left of what TeX
      // states, which the ink test reads to 0.01 and misses). A later line standing at a measure of its own more than ONE_EDGE
      // away fails it: a shape that changes again; one nearer is the same edge by that tolerance. \@hangfrom: the label box
      // hung from the measure's start, \hangindent its width, \hangafter 1. The space TeX set after the label, from its ink's end
      // to the stated hang)
      const f0 = lines[0]!
      const later = text.filter((l) => l !== f0 && l[0] === f0[0] && l[1] === f0[1])
      const M = later[0]?.[7]
      const tol = ONE_EDGE * sizeOf(f0, m)
      const stated =
        !hung &&
        !!m.label &&
        text[0] === f0 &&
        M !== undefined &&
        later.every((l) => Math.abs(l[2] - M) <= ONE_EDGE * sizeOf(l, m)) &&
        M > f0[7] + tol &&
        Math.abs(f0[2] - M) <= tol &&
        f0[2] > m.label.ink[3] &&
        Math.abs(m.label.ink[1] - f0[7]) <= tol
      if (hung && m.label) {
        hang = lx0
        hangGap = text[0]![2] - m.label.ink[3]
      } else if (stated && m.label) {
        hang = lx0
        hangGap = (M as number) - m.label.ink[3]
      } else rects[0] = [r0[0], lx0, r0[2], r0[3], r0[4]]
    }
  }
  const centred = m.align === 'c'
  const before = decorBefore({
    kind,
    byCell: kind === 'cell' ? centred : null,
    luCentred: kind === 'cell' ? undefined : centred,
    label,
    relabels,
    labelKept,
    labelShown: relabels,
    rects,
  })
  const pages = [...new Set(lines.map((l) => l[0]))]
  const blocks = blocksOf({
    rects: before.rects,
    keep: keepKeys.length ? new Set(keepKeys) : null,
    lineInfo,
    regionOf: br ? br.regionOf : keepKeys.length ? regionOf : null,
    referenced: br || keepKeys.length ? new Set(i.reading.referenced) : null,
    breakAt: br?.breakAt ?? null,
    joinAt: br?.joinAt ?? null,
    paraAt: br?.paraAt ?? null,
    lineskip: i.lineskip,
    centred: before.centredFlag,
    // (TeX's \baselineskip where the part states it: Placed.lead, read off the lines where 'lead' is read)
    pitch: (m.read ?? []).includes('lead') ? null : m.lead,
    // (a first line TeX may have set apart from its later lines' edge: a member set justified or flush left, docs/PDF-READER.md
    // §18.94; a centred and a flush-right member's edge its leftmost line's, as before)
    apart: m.align === 'j' || m.align === 'l',
  }) as FitBlock[]
  // (the label's hang: on the block of the member's first line, whose first slot starts at the label, its text at the hang's end)
  if (hang !== undefined && blocks[0] && blocks[0].page === rects[0]![0] && !blocks[0].centred) {
    blocks[0].hang = hang
    blocks[0].hangGap = hangGap
  }
  // (a cell of several lines in its room: its box set there by its class, its lines in the box by their own, as TeX set them:
  // B.place's boxLines, §18.75)
  if (column && lines.length > 1) {
    const cls = m.align === 'r' ? 'r' : m.align === 'c' ? 'c' : 'l'
    for (const b of blocks) b.box = { cls, inner: m.inner ?? cls }
  }
  // (the room each block but a cell's may borrow under it, from TeX's facts alone (docs/PDF-READER.md §18.11): a block that
  // ends a run of its text lines the part states the room under (Room.runs) takes the lines down to TeX's text block bottom,
  // the next ink staying TeX's paragraph separation (Room.sep, \baselineskip and \parskip) under the lowest one's baseline.
  // A part that states no run or no separation, nothing: no tuned clearance and no reading of the page's pixels stand in for
  // TeX's)
  const runs = m.room.runs
  const sep = m.room.sep
  // (a float's member: the free part of its room, the shrink TeX's glue states in the gap under it (Room.gap[2]), which
  // its fit takes before its leading closes (docs/PDF-READER.md §18.90, U.params floatOrder): never past the least where the part
  // states one (Room.sep: within `free`), else never past TeX's text block bottom; none from a gap that states no shrink, and none
  // from the skip after a title set in the line (`runin`: no separation under its block, the horizontal skip beside it)
  const gap = m.room.gap
  const shrink = floatMember(kind) && gap && gap[0] !== 'runin' ? gap[2] : 0
  if (runs && kind !== 'cell' && (sep !== undefined || shrink > 0))
    for (const b of blocks) {
      const r = b.rects.at(-1) as Rect
      const j = (lineInfo.get(rectKey(r)) ?? lineInfo.get(rectKeyNoX0(r)))?.j
      const e = j === undefined ? undefined : runs.find((x) => x[0] === j)
      if (!e) continue
      if (sep !== undefined) {
        b.free = r2(Math.max(0, Math.min(e[2], e[1] - sep)))
        // (and the two depths apart, which the borrow past TeX's bottom reads before a step down the sizes: §18.37)
        b.toFoot = r2(e[2])
        b.toInk = r2(e[1] - sep)
      }
      if (shrink > 0) b.glue = r2(Math.max(0, Math.min(shrink, sep !== undefined ? (b.free as number) : e[2])))
    }
  // (the ink that stays beside its lines, no member's (Room.stays: a mark TeX set after a space, a frame's rule; a QED box in a
  // part made before its end mark was stated, El.end): on the block that holds
  // the line it stood beside, on that line's side of it, which every slot of the block reaching it keeps off (B.slots), a line
  // borrowed under it too. Not a cell's: its room is its walls')
  // (and a line of the member's own that stays, KEPT, on a text line's baseline and beside it: ink that stays there as a stay's
  // does, which the line's slot keeps off. A figure text laid as a paragraph holds such a stretch of the original's at a line's
  // start, the rest of the line PINNED after it, and the slot of that baseline, the block's measure, laid its line over the
  // stretch: two texts printed over each other (a wrapper's pages, a TeX page's figure of an embedded text))
  const stays = kind === 'cell' ? [] : (m.room.stays ?? [])
  const keptBeside = (j: number): Stay[] => {
    const l = lines[j]!
    if (kind === 'cell' || l[9] & KEPT) return []
    return lines.flatMap((k, i): Stay[] => {
      if (i === j || !(k[9] & KEPT) || k[0] !== l[0] || Math.abs(k[4] - l[4]) >= ON_BASE) return []
      if (k[2] < l[3] && k[3] > l[2]) return []
      const right = k[2] >= l[3]
      return [{ right, x0: k[2], y0: k[6], x1: k[3], y1: k[5], gap: right ? k[2] - l[3] : l[2] - k[3] }]
    })
  }
  const stayOf = (j: number) => [
    ...stays
      .filter((k) => k[0] === j)
      .map((k): Stay => {
        const right = k[1] >= lines[j]![3]
        return { right, x0: k[1], y0: k[2], x1: k[3], y1: k[4], gap: right ? k[1] - lines[j]![3] : lines[j]![2] - k[3] }
      }),
    ...keptBeside(j),
  ]
  if (stays.length || lines.some((l) => l[9] & KEPT))
    for (const b of blocks) {
      const own = b.rects.flatMap((r) => {
        const j = (lineInfo.get(rectKey(r as Rect)) ?? lineInfo.get(rectKeyNoX0(r as Rect)))?.j
        return j === undefined ? [] : stayOf(j)
      })
      if (own.length) b.stays = own
    }
  // (its size: the style's, where the prepare read it off its text; else the median of its lines' bands over 0.894. In a CJK
  // target smaller where its base is set in small capitals: the tokens' base (baseOf over the row's groups), else its style's
  // (its face's, or faked ones where most of its letters that can tell are, Style.caps), as unitSizeOf reads it)
  const fromText = !(m.read ?? []).includes('size:lines')
  const heights = rects.map((r) => r[4] - r[2]).sort((a, b) => a - b)
  const base = (i.reading.tokens as { base?: { caps?: boolean } }).base
  const caps = base ? !!base.caps : !!m.style.caps || (!!m.style.design && classifyFont(m.style.design).caps)
  const s =
    (fromText ? unitSizeOf({ orig: { size: m.style.size, st: { caps } } }, R) : undefined) ??
    (heights[heights.length >> 1] as number) / 0.894
  // (the row kept after it, its room there ending where TeX ended its text on it: ink stays between the two on their shared
  // line (the next member's join says so), or the next member is not laid (`afterOpen` false: no row, a row refused, unproven,
  // left by the reader's option, kept by the paper) and its own text stays on the row where TeX set it, TeX's separation
  // before it. A room run on to the row's end would draw this member's translation over that text (docs/PDF-READER.md §18.97))
  const last = lines.at(-1)!
  const after = i.after
  // (a shared row's size, here and below: its line's (the Line's size field), which keptAfter and S.share read as the row's
  // band. Where the next member is not laid, no label of it goes with a member laid from this one's end: what stays is the
  // page's, `byLabel` false)
  const kept: KeptRow | null = after?.join?.[1]
    ? { page: last[0], baseline: last[4], x1: last[3], size: sizeOf(last, m), byLabel: !!after.label }
    : after?.join && !i.afterOpen
      ? { page: last[0], baseline: last[4], x1: last[3], size: sizeOf(last, m), byLabel: false }
      : null
  // (the displays set with the short skip: under each SHORTSKIP line, the member's display element there)
  const displays = (m.els ?? []).filter(([, e]) => e.kind === 'display').flatMap(([, e]) => e.ink)
  const shortSkips: ShortSkip[] = []
  lines.forEach((l, j) => {
    if (!(l[9] & SHORTSKIP)) return
    const d = displays.find((k) => k[0] === l[0] && k[4] < l[6])
    if (d) shortSkips.push({ page: d[0]!, x0: d[1]!, x1: d[3]!, top: d[4]!, bottom: d[2]!, line: j })
  })
  // (a single line's room to widen into: its column, TeX's measure m0..m1; the ink beside it where Room.side stops short of
  // the column, half its size off)
  const sideOf = (b: FitBlock): Side | undefined => {
    // (its line by its rectangle, or, where a label drawn anew moved the rectangle's start, by the rest of it: as U.blocks reads it)
    const r0 = b.rects[0] as Rect
    const side = m.room.side,
      j = (lineInfo.get(rectKey(r0)) ?? lineInfo.get(rectKeyNoX0(r0)))?.j
    const l = j === undefined ? undefined : lines[j]
    if (!l) return undefined
    // (no side stated: a member across columns, whose lines' sides the one interval cannot hold; its line runs to its column)
    if (!side) return { column: [l[7], l[8]], left: [], right: [] }
    const half = 0.5 * (b.sizes?.[0] ?? m.style.size)
    // (the paper it shares with a member beside it: its half, the other half the other member's, sharedPaper)
    const [sl, sr] = i.shared ?? [Number.NaN, Number.NaN]
    // (and the ink that stays beside it, a rule or an image too (Room.stays), which Room.side, the glyphs', does not stop at)
    const st = stayOf(j!)
    return {
      column: [l[7], l[8]],
      left: [
        ...(side[0] > l[7] + 0.01 ? [side[0] + half] : []),
        ...(Number.isFinite(sl) ? [sl] : []),
        ...st.filter((k) => !k.right).map((k) => k.x1 + Math.min(half, k.gap)),
      ],
      right: [
        ...(side[1] < l[8] - 0.01 ? [side[1] - half] : []),
        ...(Number.isFinite(sr) ? [sr] : []),
        ...st.filter((k) => k.right).map((k) => k.x0 - Math.min(half, k.gap)),
      ],
    }
  }
  const firstX0 = m.label ? lines[0]![2] : undefined
  const decor = decorAfter(blocks, {
    kind,
    // (the paper's title and its front matter, the part's: no section heading's rules)
    title: !!m.title,
    front: !!m.front,
    luFlush: m.align === 'l' ? 'left' : m.align === 'r' ? 'right' : null,
    label,
    firstX0,
    s,
    lead: i.reading.lead,
    labelHides: before.labelHides,
    firstPage: rects[0]![0],
    firstX: before.rects[0]?.[1],
    side: (b) => sideOf(b),
    kept,
    shortSkips,
    lineInfo,
  })
  // (a cell's single lines widened over the paper beside them, its fit's further step where it is clipped in its own ink's
  // width at its floor (X.further's 'widen'), its room half way to the glyph beside it, another cell's text or a number's
  // (two cells sharing paper take half each), a quarter of its size off a wall (Room.wall: its column's rule, a neighbour's
  // fill), to its column's edge where nothing stands before it; null where none grows. None for a cell laid in its column's
  // box (columnRoomOf): its room is that box at every size, and X.further shrinks it there)
  const cellSideOf = (b: FitBlock): Side | undefined => {
    const r0 = b.rects[0] as Rect
    const j = (lineInfo.get(rectKey(r0)) ?? lineInfo.get(rectKeyNoX0(r0)))?.j
    const l = j === undefined ? undefined : lines[j]
    if (!l) return undefined
    const side = m.room.side
    if (!side) return { column: [l[7], l[8]], left: [], right: [] }
    const quarter = 0.25 * (b.sizes?.[0] ?? m.style.size),
      wall = m.room.wall ?? 0
    return {
      column: [l[7], l[8]],
      left: side[0] > l[7] + 0.01 ? [wall & 1 ? side[0] + quarter : (side[0] + l[2]) / 2] : [],
      right: side[1] < l[8] - 0.01 ? [wall & 2 ? side[1] - quarter : (side[1] + l[3]) / 2] : [],
    }
  }
  let wide: FitBlock[] | null = null
  if (kind === 'cell' && !column) {
    const grown = blocks.map((b) => {
      const w = { ...b }
      widen(w, cellSideOf(w))
      return w
    })
    if (grown.some((w, k) => w.x0 < blocks[k]!.x0 - 1e-9 || w.x1 > blocks[k]!.x1 + 1e-9)) wide = grown
  }
  const edges = {
    first: !(lines[0]![9] & PINNED),
    last: !(last[9] & PINNED),
    below: m.room.next ?? Number.POSITIVE_INFINITY,
  }
  const up = params({
    kind,
    blocks,
    s,
    P: R as never,
    label: label ? { ...(label.drawn ? { drawn: label.drawn } : {}) } : null,
    edges,
    rulesOf: i.rulesOf,
    cjkSize: i.reading.cjkSize,
    lineskip: i.lineskip,
    // (one that runs on a row another member opens is no heading on its own: its lines stay under that row)
    heading: decor.heading && !(i.before && m.join),
    numbered: decor.numbered,
  })
  // (a merged cell the lay fills (docs/PDF-READER.md §18.75): a cell of several lines TeX
  // ended every one of but its last at a forced break of its text (El.ends of a break, El.brk: its lines its text's rows, none
  // wrapped by TeX, as a paragraph cell's are), whose reading takes none of its forced breaks (U.breaks statedBreaks: a reply
  // that sets its break at its start or its end, or drops it, opens no line: breakAt and joinAt empty), so that the breaker
  // fills its lines itself, in its column's room or in their own. They end between words of the target's text, by the
  // platform's own segmentation (breaker/words.ts: Intl.Segmenter of the target, where the platform has one), where a size
  // sets them so: the same rooms, the one size, the same search for it, each size's states between words first and then as
  // before (fit/walk.ts triesOf; §18.75: the size never gives way to whole words). A reply that keeps
  // a break between its lines is laid as before, the break where it states it)
  const ended = new Set((m.els ?? []).flatMap(([, e]) => (e.brk && e.ends ? [e.ends[0]] : [])))
  const rows = m.kind === 'cell' && lines.length > 1 && lines.slice(0, -1).every((_, j) => ended.has(j))
  const seg = rows && read && !read.breakAt.size && !read.joinAt.size && i.to !== undefined ? wordSegmenter(i.to) : null
  const P = {
    ...(R as object),
    ...up.P,
    measure: i.measure,
    patterns: i.patterns,
    ...(seg ? { words: true } : {}),
    // (a cell of an m or a b column: its laid lines stood in its row where TeX stands them, X.stand, §18.92)
    ...(m.stand ? { stand: m.stand } : {}),
  } as FitParams
  // (a numbered heading's number moved with its lines where it is the heading's own to take; one that stays where TeX set it
  // (a name kept before it) keeps the heading on its first line, after it: X.numbered with no crop, no X.lastLines)
  const numberCropOf: NumberCrop | null =
    decor.numbered && relabels && label ? numberCrop(label.chars, label.text, blocks[0]!) : null
  // (the row it starts on, shared with the member before: that member's last line, TeX's separation before its text)
  const b = i.before
  const bl = b?.lines.at(-1)
  const rowStart =
    b && bl && m.join
      ? {
          row: {
            id: b.ord,
            page: bl[0],
            baseline: bl[4],
            x0: bl[2],
            x1: lines[0]![2] - m.join[0],
            size: sizeOf(bl, b),
          } as Row,
          carried: decor.carried,
          // (its label on the row: where the part says it stands on its first line, which is the row (Label.line: a mark raised
          // over the row is the row's); a part made before states no line: its baseline the row's, as before)
          ownLabel:
            m.label &&
            (m.label.line !== undefined
              ? m.label.line === 0
              : m.label.ink[0] === bl[0] && Math.abs(m.label.ink[5] - bl[4]) < 0.05)
              ? [0, m.label.ink[0], m.label.ink[1], m.label.ink[5], m.label.ink[3], m.label.ink[4], m.label.ink[2]]
              : null,
          keptBetween: () => !!m.join![1],
          x: lines[0]![2],
          // (its label's crop, where the tokens are its own: the crop as a carried label's, set by the row's baseline)
          ...(i.reading.own && label
            ? {
                label: {
                  crop: (baseline: number) => {
                    const c = carriedCrop(label, { page: lines[0]![0], B: [baseline] }, firstX0, s, [baseline])
                    return { ...c, ownLabel: true } as unknown as FlowMember['tokens'][number]
                  },
                  head: edges.first,
                },
              }
            : {}),
        }
      : undefined
  const fl = after?.lines[0]
  // (a label carried to its first line's start: its own ink's crop before the unit's own tokens, the line's own glyphs'
  // baselines its own)
  let tokens = seg ? wordsOf(i.reading.tokens, seg) : i.reading.tokens
  if (i.reading.own && decor.carried && label && blocks[0]) {
    const own = lines
      .filter((l) => l[0] === blocks[0]!.page)
      .slice(0, 1)
      .map((l) => l[4])
    const c = carriedCrop(label, blocks[0], firstX0, s, own)
    tokens = Object.assign([c as unknown as (typeof tokens)[number], ...tokens], {
      base: (tokens as { base?: unknown }).base,
    }) as typeof tokens
  }
  // (its trail, the ink TeX set glued after its last glyph that no unit owns (El.trail: a class's marks and separator after a
  // name, a \thanks mark): cut from where TeX set it and drawn right after its own tokens' last, glued to it as TeX set it, so
  // that the member after it on the row is laid from its end and no hole stands where the original's longer text was (2604.14228v3)
  const trail = i.reading.own ? (m.els ?? []).find(([, e]) => e.trail && !e.end && e.ink.length === 1) : undefined
  if (trail && tokens.length) {
    const [p, x0, y0, x1, y1, base] = trail[1].ink[0]!
    // (on the line TeX set it on, its member's last (El.trail): a crop's baseline is its line's (crops.ts), so that a mark raised
    // over the name stands as far over the translation; its ink's own is its glyphs', which raised marks alone hold off the line,
    // and drawn by it they stood on the line: 2610.10069v1 p1's daggers, 1706.03762v7 p1's star)
    const on = lines.findLast((l) => l[0] === p)
    const box = cropOfBox({ x0, x1, bottom: y0, top: y1, baseline: on ? on[4] : base })
    const crop = {
      mode: 'crop' as const,
      page: p,
      ...box,
      text: trail[1].copy ?? '',
      k: TRAIL_K,
      // (its segment's box on the baseline the crop is set by: B.break's cropExtent reads its extent over and under it, which
      // TeX's \lineskip rule reads; a box with no baseline gave the line no extent at all, and the rule never opened it: §18.86)
      gap: { box: { x0, x1, bottom: y0, top: y1, baseline: box.baseline } },
    }
    // (one TeX set past a word's gap (El.sep, §18.59: an author's mark after `\hspace` or `\,`, a postal code after a space)
    // that far after the translation's end, at its scale: the kern after the last token, as an `\hspace` element's (tokens.ts
    // kernOn), so that no line breaks there and the crop is glued after it; after a space the translation ends with, none. The
    // gap holds whatever TeX set in it, the unit's own skip at its end too (1706.03762v7's `\hspace{1.7mm}`, an element whose kern
    // the last token carries): the gap is laid in its place, not after it, or the ‡ stood 8.85 pt after the star for TeX's 3.22)
    const sep = trail[1].sep ?? 0
    const t = tokens.at(-1)!
    const before = sep > 0 && !t.space ? { ...t, kernW: (100 * sep) / s, kernEnd: true as const } : t
    tokens = Object.assign(
      [
        ...tokens.slice(0, -1),
        before,
        { crop, cw: box.crop[2] - box.crop[0], glue: true, w100: 0 } as unknown as (typeof tokens)[number],
      ],
      {
        base: (tokens as { base?: unknown }).base,
      },
    ) as typeof tokens
  }
  // (its end mark (El.end, docs/PDF-READER.md §18.52): ink TeX pushed to the end of the
  // unit's last line after its text, amsthm's QED box. It belongs to the end of the translation, wherever that ends: its crop the
  // last token, set at the end of the line the text ends on, as far from that line's right edge as TeX set it from its own
  // (`pad`, its rectangle's right edge to the slot's on the line TeX set it on), on that line where the text ends the keep-off
  // distance before it (`gap`, TeX's own distance and half an em at most: B.slots' rule for ink that stays), else on a line of its
  // own (breaker/break.ts). Left where TeX set it, a translation a line longer stood it beside a line mid-paragraph (2610.40645v1-ja
  // p12 t80), one a line shorter alone under the text. The prepare's claim after the unit's end point, no piece's, is drawn as its
  // own crop; the author's own mark (`\qed` written in the text, an element of the unit's) is set so where the translation ends
  // with it, and drawn where the translation sets it otherwise)
  const endEl = i.reading.own ? (m.els ?? []).find(([, e]) => e.end && e.ink.length === 1) : undefined
  if (endEl && tokens.length) {
    const [p, x0, y0, x1, y1] = endEl[1].ink[0]!
    // (the line TeX set it on: the member's last on its page, its text line; its block's rectangle of it, by its rest where a
    // label drawn anew moved its start, as U.blocks reads it)
    const j = lines.findLastIndex((l) => l[0] === p && !(l[9] & KEPT))
    const l = lines[j]
    const lineOfRect = (r: Rect) => (lineInfo.get(rectKey(r)) ?? lineInfo.get(rectKeyNoX0(r)))?.j
    const b = l ? blocks.find((q) => q.rects.some((r) => lineOfRect(r as Rect) === j)) : undefined
    if (l && b) {
      const k = b.rects.findIndex((r) => lineOfRect(r as Rect) === j)
      const right = measureOf(b, l[4], k)[1]
      const box = cropOfBox({ x0, x1, bottom: y0, top: y1, baseline: l[4] })
      // (TeX's own distance from the line's text to it, where its line's extent leaves it out; else none stated: the bound. `pad`
      // from the line's right edge to its rectangle's, at the original's size: the breaker and the placement set it at the fit's
      // scale, as the crop is drawn, so that its ink stands where TeX set it, scaled: §18.87)
      const endMark = { pad: right - box.crop[2], gap: x0 > l[3] ? x0 - l[3] : Number.POSITIVE_INFINITY }
      const piece = Number(endEl[0])
      if (Number.isInteger(piece)) {
        // (the author's mark: its token where the translation ends with it)
        let q = tokens.length - 1
        while (q >= 0 && tokens[q]!.space) q--
        const t = tokens[q]
        if (t?.crop && (t.crop as { k?: number }).k === piece)
          tokens = Object.assign([...tokens.slice(0, q), { ...t, glue: false, endMark }], {
            base: (tokens as { base?: unknown }).base,
          }) as typeof tokens
      } else {
        const crop = {
          mode: 'crop' as const,
          page: p,
          ...box,
          text: endEl[1].copy ?? '',
          k: END_K,
          // (on its line's baseline, as the trail's: §18.86)
          gap: { box: { x0, x1, bottom: y0, top: y1, baseline: box.baseline } },
        }
        tokens = Object.assign(
          [...tokens, { crop, cw: box.crop[2] - box.crop[0], w100: 0, endMark } as unknown as (typeof tokens)[number]],
          { base: (tokens as { base?: unknown }).base },
        ) as typeof tokens
      }
    }
  }
  // (the line of TeX's it shares whole, laid as one run (lay/flow.ts layLine), with the room its own line may take beside it,
  // as U.decor's widen reads it (sideOf): the run's left its first member's, its right its last one's. None where its label
  // stays where TeX set it (neither drawn anew nor carried as its crop, nor going with it on the row as S.rowStart's crop: a
  // flush-left follower's mark, §18.60): its text would leave it)
  const own = i.line && blocks[0] ? sideOf(blocks[0]) : undefined
  const goesWith = !!rowStart?.ownLabel && !!rowStart.label
  const lineOf: RowLine | undefined =
    i.line && own && !(label && !label.drawn && !decor.carried && !goesWith)
      ? {
          ...i.line,
          left: Math.max(own.column[0], ...own.left),
          right: Math.min(own.column[1], ...own.right),
        }
      : undefined
  const member: FlowMember = {
    ord: m.ord,
    kind,
    pages,
    tokens,
    blocks,
    s,
    P,
    clear: up.clear,
    rulesOf: i.rulesOf,
    numbered: decor.numbered,
    numberCrop: numberCropOf,
    onLeadOf: null,
    kept,
    follower:
      after && after.join && fl
        ? {
            id: after.ord,
            open: i.afterOpen,
            row: { page: last[0], baseline: last[4] },
            first: { page: fl[0], x1: fl[3] },
          }
        : null,
    shareRow: after?.join ? { page: last[0], baseline: last[4], size: sizeOf(last, m) } : null,
    wide,
    ...(rowStart ? { rowStart } : {}),
    ...(lineOf ? { line: lineOf } : {}),
    // (a run-in title, TeX's gap under it `runin` (\@sect's test), alone on its last row: its lines are the first of the
    // paragraph after it. One whose text joins it on its row (the part's join, `after.join`) has that paragraph there; a unit
    // under that row is a new paragraph)
    ...(m.room?.gap?.[0] === 'runin' && !after?.join ? { runin: true } : {}),
  }
  return { member }
}
