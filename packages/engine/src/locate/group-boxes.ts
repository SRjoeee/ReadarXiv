// A fill behind a group's text and a frame round it (docs/PDF-READER.md §18.128): color.sty's `\colorbox` and `\fcolorbox`, the
// kernel's `\fbox` and `\framebox`, a paper's macro around one. Each is an `\hbox` of the group's text: a fill of the box
// painted before the text (`\fboxsep` round it), or a frame of four rules round it (`\fboxrule` thick, outside the padding), or
// both. No glyph holds the fill or the frame, and the unit's text claims neither (own.ts lineRulesOf: a fill is thicker than a
// rule, a frame's rules frame each other), so the box stayed A's ink while the group's words were erased: on a translated page
// it stood where TeX set it, over other translated words. A box is stated with its group (SpanAt.box) and claimed with the
// unit's text (Member.textBoxes: erased with it, drawn again round its translation by the typesetter) only where it is the
// group's beyond doubt, read off A's ink alone:
// - the group's glyphs stand on one line of one page, and the unit has text outside the group (a box round the unit's whole
//   text is its frame, frames.ts, and stays the page's as before); not in a table's cell (a `\cellcolor` and the table's rules
//   cannot be told from a group's box by the ink: geometry.ts reads none there);
// - a FILL: a closed path the page fills in a colour a reader sees (frames.ts, `seen`), painted after the glyph before the
//   group's first and before that glyph (TeX paints the box's fill, then its text); two of them, the second inside the first a
//   rule's width (no more than RULE_EM of the size) from it on every side: `\fcolorbox`'s frame colour and its background;
// - a FRAME: four thin boxes (each no thicker than RULE_EM of the size, as a rule of the text's lines) painted between the glyph
//   before the group's first and the glyph after its last, two level and two upright of one thickness and one known fill,
//   closing a rectangle (corners meeting within its thickness); round a fill where there is one, that fill against its inner
//   edge;
// - the box holds every glyph of the group (its advance box along its baseline, its ink's band) and no other glyph of the page
//   (by its ink's middle);
// - nothing else painted between the glyph before the group and the glyph after it (an annotation aside) within a rule's width
//   of the box: a frame whose rules are stroked is not read (pageInk reads no stroke's colour), and a fill inside it drawn round
//   the translation would leave the frame standing round nothing. A ground the box stands on (a fill of a known colour holding
//   it whole, wider than a rule on a side at least: the unit's background) is no such thing, and stays.
// Stated in PDF units at the group's size on A, from the group's first glyph's start and its last glyph's end, and from its
// baseline: the typesetter draws the box round its translation's run on each line it is laid on, its height never less than the
// run's ink with the same padding. Missing acceptable, wrong never: a box not so read states nothing, is claimed by nobody and
// stays as before. Pure arithmetic over a page; an original module (no port statement).
import type { DocPage } from '../doc.ts'
import { RULE_EM } from '../own/own.ts'
import type { PaintedFrame } from './frames.ts'
import { type GroupEdges, groupGlyphsOf } from './group-rules.ts'

/** a glyph of the member's text as the reading takes it: its character, page, page-local index, advance box along its baseline,
 *  baseline, size and its ink's band */
export interface BoxGlyph {
  u: string
  page: number
  j: number
  x0: number
  x1: number
  y: number
  size: number
  top: number
  bottom: number
}
/** a group's box as SpanAt.box states it: its outer edges from the group's text (`left` from its first glyph's start, `right`
 *  from its last glyph's end, `up` over its baseline, `down` under it; PDF units at its size on A), its fill's colour where it
 *  has one, and its frame's rule (thickness, colour) where it has one */
export interface GroupBox {
  left: number
  right: number
  up: number
  down: number
  fill?: number
  rule?: [thickness: number, colour: number]
}
/** what the reading reads of a page: its glyphs, boxes and their order (DocPage), its closed fills that hold text (frames.ts
 *  framesOnPage, `held`), the colour of each box it fills (`fills`, locate.ts fillsOf), and whether a box is a member's already */
export interface BoxPage {
  page: DocPage
  held: readonly PaintedFrame[]
  fills: ReadonlyMap<number, number> | undefined
  taken: (b: number) => boolean
}

/** two edges are one where they differ by less than this (PDF units): the PDF's rounding of numbers */
const SAME = 0.05

type Rect = [x0: number, y0: number, x1: number, y1: number]

/**
 * Each group's box (GroupBox) by its open piece id, with the page's boxes it is painted with (their indices on its page), where
 * the module's rule reads one. `groups`, each group's glyphs (positions in `glyphs`, the member's text glyphs in stream order:
 * group-style.ts groupLettersOf); `edges`, each group's characters at either end its letters are not (group-rules.ts
 * groupEdgesOf); `pageOf`, what the reading reads of an A page (1-based)
 */
export function groupBoxesOf(
  groups: ReadonlyMap<string, readonly number[]>,
  glyphs: readonly BoxGlyph[],
  edges: ReadonlyMap<string, GroupEdges>,
  pageOf: (page: number) => BoxPage | null,
): [id: string, box: GroupBox, page: number, boxes: number[]][] {
  const out: [string, GroupBox, number, number[]][] = []
  const shown = (q: number) => /\S/.test(glyphs[q]?.u ?? '')
  const seen = new Set<string>()
  for (const [id, qs] of groups) {
    if (!qs.length || seen.has(qs.join())) continue
    seen.add(qs.join())
    const own = [...groupGlyphsOf(qs, glyphs, edges.get(id))].filter(shown).sort((a, b) => a - b)
    if (!own.length) continue
    // ---- its glyphs on one line of one page, and text of the unit's outside it
    const g0 = glyphs[own[0]!]!
    const size = Math.max(...own.map((q) => glyphs[q]!.size))
    if (own.some((q) => glyphs[q]!.page !== g0.page || Math.abs(glyphs[q]!.y - g0.y) >= 0.5 * size)) continue
    const mine = new Set(own)
    if (!glyphs.some((_, q) => shown(q) && !mine.has(q))) continue
    const P = pageOf(g0.page)
    if (!P) continue
    const pg = P.page
    const js = own.map((q) => glyphs[q]!.j)
    const jF = Math.min(...js),
      jL = Math.max(...js)
    const text: Rect = [
      Math.min(...own.map((q) => glyphs[q]!.x0)),
      Math.min(...own.map((q) => glyphs[q]!.bottom)),
      Math.max(...own.map((q) => glyphs[q]!.x1)),
      Math.max(...own.map((q) => glyphs[q]!.top)),
    ]
    const local = new Set(js)
    // (a rectangle that holds the group's glyphs and no other glyph of the page, by its ink's middle)
    const holds = (r: Rect): boolean => {
      if (!(r[0] <= text[0] + SAME && r[2] >= text[2] - SAME && r[1] <= text[1] + SAME && r[3] >= text[3] - SAME))
        return false
      return pg.glyphs.every((g, j) => {
        if (local.has(j) || g.blank || g.unseen) return true
        const mx = (g.ix0 + g.ix1) / 2,
          my = (g.top + g.bottom) / 2
        return !(mx > r[0] && mx < r[2] && my > r[1] && my < r[3])
      })
    }
    const boxOf = (b: number): Rect => [
      pg.boxes[4 * b]!,
      pg.boxes[4 * b + 1]!,
      pg.boxes[4 * b + 2]!,
      pg.boxes[4 * b + 3]!,
    ]
    // (the boxes painted between the glyph before the group's first and that glyph, and between it and the glyph after its last)
    const before = [jF > 0 ? pg.boxAt[jF - 1]! : 0, pg.boxAt[jF]!] as const
    const round = [before[0], jL + 1 < pg.glyphs.length ? pg.boxAt[jL + 1]! : pg.kinds.length] as const
    // ---- its fills: seen closed fills of a known colour, painted right before its text, holding it and no other
    const fills = P.held
      .filter(
        (f) =>
          f.b >= before[0] &&
          f.b < before[1] &&
          f.seen &&
          !f.stroke &&
          P.fills?.get(f.b) !== undefined &&
          !P.taken(f.b) &&
          holds(boxOf(f.b)),
      )
      .sort((a, b) => a.b - b.b)
    if (fills.length > 2) continue
    // ---- its frame: four thin rules of one thickness and one known fill, closing a rectangle round it
    const thin = RULE_EM * size
    const rules: { b: number; r: Rect; level: boolean; t: number }[] = []
    for (let b = round[0]; b < round[1]; b++) {
      if ((pg.kinds[b] as number) < 0 || P.fills?.get(b) === undefined || P.taken(b)) continue
      const r = boxOf(b)
      const w = r[2] - r[0],
        h = r[3] - r[1]
      if (h <= thin && w >= 2 * h) rules.push({ b, r, level: true, t: h })
      else if (w <= thin && h >= 2 * w) rules.push({ b, r, level: false, t: w })
    }
    const frames: { rect: Rect; t: number; colour: number; boxes: number[] }[] = []
    const level = rules.filter((x) => x.level),
      upright = rules.filter((x) => !x.level)
    const near = (a: number, b: number, t: number) => Math.abs(a - b) <= t + SAME
    for (const lo of level)
      for (const hi of level) {
        if (hi.r[1] <= lo.r[1] || !near(lo.r[0], hi.r[0], lo.t) || !near(lo.r[2], hi.r[2], lo.t)) continue
        for (const le of upright)
          for (const ri of upright) {
            if (ri.r[0] <= le.r[0]) continue
            const rect: Rect = [lo.r[0], lo.r[1], lo.r[2], hi.r[3]]
            const t = lo.t
            const four = [lo, hi, le, ri]
            if (four.some((x) => Math.abs(x.t - t) >= SAME)) continue
            const colour = P.fills!.get(lo.b)!
            if (four.some((x) => P.fills!.get(x.b) !== colour)) continue
            if (!near(le.r[0], rect[0], t) || !near(ri.r[2], rect[2], t)) continue
            if (
              !near(le.r[1], rect[1], t) ||
              !near(ri.r[1], rect[1], t) ||
              !near(le.r[3], rect[3], t) ||
              !near(ri.r[3], rect[3], t)
            )
              continue
            if (!holds(rect)) continue
            frames.push({ rect, t, colour, boxes: four.map((x) => x.b) })
          }
      }
    if (frames.length > 1) continue
    const frame = frames[0]
    // ---- the box: its fill, its frame, or both as one
    let outer: Rect
    let fill: number | undefined
    let rule: [number, number] | undefined
    const claimed: number[] = []
    if (fills.length === 2) {
      // (\fcolorbox: the frame's colour filled, the background's fill inside it a rule's width from it on every side)
      if (frame) continue
      const [a, b] = [boxOf(fills[0]!.b), boxOf(fills[1]!.b)]
      const t = b[0] - a[0]
      if (!(t > 0 && t <= thin) || [a[3] - b[3], b[1] - a[1], a[2] - b[2]].some((d) => Math.abs(d - t) >= SAME))
        continue
      outer = a
      fill = P.fills!.get(fills[1]!.b)!
      rule = [t, P.fills!.get(fills[0]!.b)!]
      claimed.push(fills[0]!.b, fills[1]!.b)
    } else if (fills.length === 1) {
      const f = boxOf(fills[0]!.b)
      fill = P.fills!.get(fills[0]!.b)!
      claimed.push(fills[0]!.b)
      outer = f
      if (frame) {
        // (a frame round the fill: the fill against its inner edge)
        const t = frame.t,
          r = frame.rect
        if ([f[0] - r[0], f[1] - r[1], r[2] - f[2], r[3] - f[3]].some((d) => Math.abs(d - t) >= SAME)) continue
        outer = r
        rule = [t, frame.colour]
        claimed.push(...frame.boxes)
      }
    } else if (frame) {
      outer = frame.rect
      rule = [frame.t, frame.colour]
      claimed.push(...frame.boxes)
    } else continue
    const box: GroupBox = {
      left: r2(text[0] - outer[0]),
      right: r2(outer[2] - text[2]),
      up: r2(outer[3] - g0.y),
      down: r2(g0.y - outer[1]),
      ...(fill !== undefined ? { fill } : {}),
    }
    if (rule) {
      if (r2(rule[0]) <= 0) continue
      box.rule = [r2(rule[0]), rule[1]]
    }
    if (box.left < 0 || box.right < 0) continue
    // (nothing else painted with the group touches its box, an annotation aside: a frame the reading does not read, its rules
    // stroked, would stand round nothing once the fill is drawn round the translation)
    const near2 = (r: Rect) =>
      r[0] <= outer[2] + thin && r[2] >= outer[0] - thin && r[1] <= outer[3] + thin && r[3] >= outer[1] - thin
    // (a ground it stands on: a fill of a known colour holding the box whole, wider than a frame's rule on a side at least, the
    // unit's or the page's background, which stays)
    const ground = (b: number, r: Rect) =>
      P.fills?.get(b) !== undefined &&
      r[0] <= outer[0] &&
      r[1] <= outer[1] &&
      r[2] >= outer[2] &&
      r[3] >= outer[3] &&
      Math.max(outer[0] - r[0], outer[1] - r[1], r[2] - outer[2], r[3] - outer[3]) > thin
    let alone = true
    for (let b = round[0]; b < round[1] && alone; b++) {
      if ((pg.kinds[b] as number) === -1 || claimed.includes(b)) continue
      const r = boxOf(b)
      if (near2(r) && !ground(b, r)) alone = false
    }
    if (!alone) continue
    out.push([id, box, g0.page, claimed.sort((a, b) => a - b)])
  }
  return out
}

const r2 = (v: number) => Math.round(v * 100) / 100
