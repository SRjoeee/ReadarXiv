// A fill behind a group's text and a frame round it (docs/PDF-READER.md §18.128): color.sty's `\colorbox` and `\fcolorbox`, the
// kernel's `\fbox` and `\framebox`, a paper's macro around one. Each is an `\hbox` of the group's text: a fill of the box
// painted before the text (`\fboxsep` round it), or a frame of four rules round it (`\fboxrule` thick, outside the padding), or
// both. No glyph holds the fill or the frame, and the unit's text claims neither (own.ts lineRulesOf: a fill is thicker than a
// rule, a frame's rules frame each other), so the box stayed A's ink while the group's words were erased: on a translated page
// it stood where TeX set it, over other translated words. A box is stated with its group (SpanAt.box) and claimed with the
// unit's text (Member.textBoxes: erased with it, drawn again round its translation by the typesetter) only where it is the
// group's beyond doubt, read off A's ink alone:
// - the group's glyphs are its text's (its letters as aligned, group-style.ts groupLettersOf, with their edges) and its
//   elements' that locate states drawn anew on one line (El.ink: one segment, no `keep`), each at that extent on that line's
//   baseline: TeX's box is an `\hbox` of the group's content, a formula as much as a word, so a group of a formula alone
//   (`\colorbox{…}{$k$}`) is read by the formula's extent, one of a formula and a word from the formula's start to the word's
//   end. Before, a formula was no glyph of the group's: the first group had none, the second a box holding a glyph not its
//   own, and either box stayed where TeX set it, under the laid line's other words;
// - the group's glyphs stand on one line of one page, and the unit has text outside the group (a box round the unit's whole
//   text is its frame, frames.ts, and stays the page's as before); not in a table's cell (a `\cellcolor` and the table's rules
//   cannot be told from a group's box by the ink: geometry.ts reads none there);
// - a FILL: a closed path the page fills in a colour a reader sees (frames.ts, `seen`), opaque (locate.ts paintsOf: a
//   translucent fill drawn again would be drawn opaque), whose path is a rectangle, its segments along its box's edges (the
//   typesetter draws a rectangle: a rounded badge, a circle stays the page's), painted after the glyph before the
//   group's first and before that glyph (TeX paints the box's fill, then its text); two of them, the second inside the first a
//   rule's width (no more than RULE_EM of the size) from it on every side: `\fcolorbox`'s frame colour and its background;
// - a FRAME: four thin rules (each no thicker than RULE_EM of the size, as a rule of the text's lines) painted between the glyph
//   before the group's first and the glyph after its last, two level and two upright of one thickness and one known colour,
//   closing a rectangle (corners meeting within its thickness); round a fill where there is one, that fill against its inner
//   edge. A rule filled is its box, in its fill's colour; a rule stroked (pdfTeX strokes a thin rule: `\fbox`'s, `\fcolorbox`'s
//   frame) is its true extent, the stroke's centre line widened by half its width (locate.ts paintsOf, BoxPaint.edge: the PDF's
//   definition of a stroke, not the box the ink reads, which a butt cap's end does not reach), in its stroke's colour; a dashed
//   or curved stroke, pieces with a gap between them, a stroke under a transform that scales across and along differently, is
//   no rule. Only rules that can be a side of a box round the group's text are compared, each side looked up by its position;
// - the box holds every glyph of the group (its advance box along its baseline, its ink's band) and no other glyph of the page
//   (by its ink's middle);
//   Its anchors are its letters and those elements alike: its edges (a parenthesis round a formula, `($x$)`) read from the
//   first and the last of either (group-rules.ts distinctGroups), and what such an element paints (an overbar, a fraction's
//   bar, drawn again with its element) the group's;
// - nothing else painted between the glyph before the group and the glyph after it (an annotation aside) within a rule's width
//   of the box: what the reading does not read as the box's (a dashed frame, a rounded one, a shadow) would stand round
//   nothing once the box is drawn round the translation. A ground the box stands on (a fill of a known colour holding it whole,
//   wider than a rule on a side at least: the unit's background) is no such thing, and stays; nor is a box holding a glyph
//   outside the group (the next group's highlight beside it: it stays as it is, or moves with its own group).
// Stated in PDF units at the group's size on A, from the group's first glyph's start and its last glyph's end, and from its
// baseline, with the room between the group's ink and the box's top and bottom: the typesetter reserves the box's sides on the
// line at either end of each laid piece of its run and draws the box there, its height never less than the run's ink with that
// room over and under it. Missing acceptable, wrong never: a box not so read states nothing, is claimed by nobody and
// stays as before. Pure arithmetic over a page; an original module (no port statement).
import { isLetterOrDigit } from '@readarxiv/text'
import type { DocPage } from '../doc.ts'
import { RULE_EM } from '../own/own.ts'
import type { PaintedFrame } from './frames.ts'
import { distinctGroups, type GroupEdges, WORD_GAP_EM } from './group-rules.ts'
import type { BoxPaint, GroupBox } from './work.ts'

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
/** what the reading reads of a page: its glyphs, boxes and their order (DocPage), its closed fills that hold text (frames.ts
 *  framesOnPage, `held`), the colour each box is painted in and a stroke's true extent (`paints`, locate.ts paintsOf), and
 *  whether a box is a member's already */
export interface BoxPage {
  page: DocPage
  held: readonly PaintedFrame[]
  paints: ReadonlyMap<number, BoxPaint> | undefined
  taken: (b: number) => boolean
}

/** two edges are one where they differ by less than this (PDF units): the PDF's rounding of numbers */
const SAME = 0.05

type Rect = [x0: number, y0: number, x1: number, y1: number]
/** a thin rule painted with the group: its box index, its rectangle, whether it is level, its thickness and colour */
type Rule = { b: number; r: Rect; level: boolean; t: number; colour: number }

/**
 * Each group's box (GroupBox) by its open piece id, with the page's boxes it is painted with (their indices on its page), where
 * the module's rule reads one. `glyphs`, the member's text glyphs and its groups' elements' (each at its element's extent on
 * its line's baseline) in stream order; `groups`, each group's letters (positions in `glyphs`: group-style.ts groupLettersOf);
 * `els`, each group's elements' glyphs (positions in `glyphs`), any depth inside it; `edges`, each group's characters at
 * either end its anchors are not (group-rules.ts groupEdgesOf); `pageOf`, what the reading reads of an A page (1-based);
 * `elPaint`, the boxes those elements own ([page, index]: an overbar, a fraction's bar), the group's as its elements are;
 * `souls`, the ids of the unit's soul groups (SOUL_TEXT), whose ground inside a group's box is the box's content as an element's
 * paint is: the fills painted between the glyph before such a group's first and its last, holding no glyph outside it (the
 * pieces groupGroundsOf reads: `\colorbox{…}{\hl{…}}`, whose `\hl` the reading took for an element before soul's calls were
 * groups, its rectangles its paint), returned with the box (`inside`): the soul group's reading states and claims them where it
 * reads its ground, and they are claimed with the box where it does not (a ground no reader sees on the box's own colour),
 * erased with the box they stood on, never left where the box is drawn no more
 */
export function groupBoxesOf(
  groups: ReadonlyMap<string, readonly number[]>,
  glyphs: readonly BoxGlyph[],
  edges: ReadonlyMap<string, GroupEdges>,
  pageOf: (page: number) => BoxPage | null,
  els: ReadonlyMap<string, readonly number[]> = new Map(),
  elPaint: ReadonlyMap<string, readonly (readonly [number, number])[]> = new Map(),
  souls: ReadonlySet<string> = new Set(),
): [id: string, box: GroupBox, page: number, boxes: number[], inside: number[]][] {
  const out: [string, GroupBox, number, number[], number[]][] = []
  const shown = (q: number) => /\S/.test(glyphs[q]?.u ?? '')
  // (a group whose glyphs are those of a group before it, read once: group-rules.ts distinctGroups)
  for (const [id, all] of distinctGroups(groups, glyphs, edges, els)) {
    const own = [...all].filter(shown).sort((a, b) => a - b)
    if (!own.length) continue
    // ---- its glyphs on one line of one page, and text of the unit's outside it
    const g0 = glyphs[own[0]!]!
    // (its size read one glyph at a time: a group holds as many glyphs as its text, past any bound on a call's arguments; once
    // they stand on one line, they are a line's)
    const size = own.reduce((a, q) => Math.max(a, glyphs[q]!.size), 0)
    if (own.some((q) => glyphs[q]!.page !== g0.page || Math.abs(glyphs[q]!.y - g0.y) >= 0.5 * size)) continue
    const mine = new Set(own)
    if (!glyphs.some((_, q) => shown(q) && !mine.has(q))) continue
    const P = pageOf(g0.page)
    if (!P) continue
    const pg = P.page
    // (a box's colour where the page fills it, where it strokes it alone)
    const fillOf = (b: number): number | undefined => {
      const p = P.paints?.get(b)
      return p && !p.stroked ? p.colour : undefined
    }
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
    // (whether a rectangle holds a glyph of the page outside the group, by its ink's middle)
    const holdsOther = (r: Rect): boolean =>
      pg.glyphs.some((g, j) => {
        if (local.has(j) || g.blank || g.unseen) return false
        const mx = (g.ix0 + g.ix1) / 2,
          my = (g.top + g.bottom) / 2
        return mx > r[0] && mx < r[2] && my > r[1] && my < r[3]
      })
    // (a rectangle that holds the group's glyphs and no other glyph of the page)
    const holds = (r: Rect): boolean =>
      r[0] <= text[0] + SAME &&
      r[2] >= text[2] - SAME &&
      r[1] <= text[1] + SAME &&
      r[3] >= text[3] - SAME &&
      !holdsOther(r)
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
          fillOf(f.b) !== undefined &&
          !P.taken(f.b) &&
          rectangle(f.segs, f.box) &&
          holds(boxOf(f.b)),
      )
      .sort((a, b) => a.b - b.b)
    // (color.sty's `\colorbox` paints one fill, its `\fcolorbox` two, the frame's colour and the background inside it: more
    // than two is no box of the kernel's or color.sty's)
    if (fills.length > 2) continue
    // ---- its frame: four thin rules of one thickness and one known colour, closing a rectangle round it; a filled rule where
    // its box is, a stroked one where its true extent is (BoxPaint.edge: one straight solid line, its centre line widened by half
    // its width), a stroke of another shape (a dash, a curve) none
    const thin = RULE_EM * size
    const rules: Rule[] = []
    for (let b = round[0]; b < round[1]; b++) {
      const paint = P.paints?.get(b)
      if ((pg.kinds[b] as number) < 0 || !paint || P.taken(b)) continue
      const r: Rect | undefined = paint.stroked ? (paint.edge ? [...paint.edge] : undefined) : boxOf(b)
      if (!r) continue
      const w = r[2] - r[0],
        h = r[3] - r[1]
      if (h <= thin && w >= 2 * h) rules.push({ b, r, level: true, t: h, colour: paint.colour })
      else if (w <= thin && h >= 2 * w) rules.push({ b, r, level: false, t: w, colour: paint.colour })
    }
    const frames: { rect: Rect; t: number; colour: number; boxes: number[] }[] = []
    const near = (a: number, b: number, t: number) => Math.abs(a - b) <= t + SAME
    // (only a rule that can be a side of a box holding the group's text is a candidate, each side by where it stands against the
    // text (`k`, the room the comparisons below allow: its thickness, which the four share within SAME, and their SAMEs): a
    // level one across the text, under its ink (the bottom) or over it (the top); an upright one along its height, before it
    // (the left) or after it (the right). What a rectangle of four of them must meet, so that the rules painted with the group
    // elsewhere (a grid between two glyphs, a figure's axes) are never compared. Each side then looked up by its position from
    // the bottom's: sorted along it, a window of `near` read by halving)
    const k = (x: Rule) => x.t + 3 * SAME
    const across = (x: Rule) => x.r[0] <= text[0] + k(x) && x.r[2] >= text[2] - k(x)
    const along = (x: Rule) => x.r[1] <= text[1] + k(x) && x.r[3] >= text[3] - k(x)
    const bottoms = rules.filter((x) => x.level && x.r[1] <= text[1] + SAME && across(x))
    const tops = rules.filter((x) => x.level && x.r[3] >= text[3] - SAME && across(x)).sort((a, b) => a.r[0] - b.r[0])
    const lefts = rules.filter((x) => !x.level && x.r[0] <= text[0] + k(x) && along(x)).sort((a, b) => a.r[0] - b.r[0])
    const rights = rules.filter((x) => !x.level && x.r[2] >= text[2] - k(x) && along(x)).sort((a, b) => a.r[2] - b.r[2])
    /** the rules of `list` (sorted by edge `e`) whose edge `e` is within `t + SAME` of `v` */
    const window = (list: readonly Rule[], e: 0 | 2, v: number, t: number): Rule[] => {
      let lo = 0,
        hi = list.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (list[mid]!.r[e] < v - t - SAME) lo = mid + 1
        else hi = mid
      }
      const out: Rule[] = []
      for (let q = lo; q < list.length && list[q]!.r[e] <= v + t + SAME; q++) out.push(list[q]!)
      return out
    }
    search: for (const lo of bottoms) {
      const t = lo.t
      for (const hi of window(tops, 0, lo.r[0], t)) {
        if (hi.r[1] <= lo.r[1] || !near(lo.r[2], hi.r[2], t)) continue
        const rect: Rect = [lo.r[0], lo.r[1], lo.r[2], hi.r[3]]
        for (const le of window(lefts, 0, rect[0], t))
          for (const ri of window(rights, 2, rect[2], t)) {
            if (ri.r[0] <= le.r[0]) continue
            const four = [lo, hi, le, ri]
            if (four.some((x) => Math.abs(x.t - t) >= SAME)) continue
            const colour = lo.colour
            if (four.some((x) => x.colour !== colour)) continue
            if (
              !near(le.r[1], rect[1], t) ||
              !near(ri.r[1], rect[1], t) ||
              !near(le.r[3], rect[3], t) ||
              !near(ri.r[3], rect[3], t)
            )
              continue
            if (!holds(rect)) continue
            frames.push({ rect, t, colour, boxes: four.map((x) => x.b) })
            // (two frames round it: none is the group's, and no more need be found)
            if (frames.length > 1) break search
          }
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
      fill = fillOf(fills[1]!.b)!
      rule = [t, fillOf(fills[0]!.b)!]
      claimed.push(fills[0]!.b, fills[1]!.b)
    } else if (fills.length === 1) {
      const f = boxOf(fills[0]!.b)
      fill = fillOf(fills[0]!.b)!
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
    // (the room over and under the group's ink, read off the box against it, apart from its room at the sides: a
    // `\framebox[w]` round a short word widens the sides alone)
    const box: GroupBox = {
      left: r2(text[0] - outer[0]),
      right: r2(outer[2] - text[2]),
      up: r2(outer[3] - g0.y),
      down: r2(g0.y - outer[1]),
      pad: [Math.max(0, r2(outer[3] - text[3])), Math.max(0, r2(text[1] - outer[1]))],
      ...(fill !== undefined ? { fill } : {}),
    }
    if (rule) {
      if (r2(rule[0]) <= 0) continue
      box.rule = [r2(rule[0]), rule[1]]
    }
    if (box.left < 0 || box.right < 0) continue
    // (nothing else painted with the group touches its box, an annotation aside: what the reading does not read as the box's
    // (a frame of a dash, of curves, of a colour it does not know; a shadow) would stand round nothing once the box is drawn
    // round the translation. A box that holds a glyph outside the group is no part of its box (the next group's highlight
    // beside it, `\hlA{one}\hlB{two}`): it stays as it is, or moves with its own group)
    const near2 = (r: Rect) =>
      r[0] <= outer[2] + thin && r[2] >= outer[0] - thin && r[1] <= outer[3] + thin && r[3] >= outer[1] - thin
    // (a ground it stands on: a fill of a known colour holding the box whole, wider than a frame's rule on a side at least, the
    // unit's or the page's background, which stays)
    const ground = (b: number, r: Rect) =>
      fillOf(b) !== undefined &&
      r[0] <= outer[0] &&
      r[1] <= outer[1] &&
      r[2] >= outer[2] &&
      r[3] >= outer[3] &&
      Math.max(outer[0] - r[0], outer[1] - r[1], r[2] - outer[2], r[3] - outer[3]) > thin
    // (what an element of the group paints is the group's: drawn again with its element, no veto)
    const inner = new Set((elPaint.get(id) ?? []).filter(([p]) => p === g0.page).map(([, b]) => b))
    // (and so is the ground of a soul group inside it: its fills between the glyph before its first and its last, holding no
    // glyph outside that group)
    const inside = new Set<number>()
    for (const sid of souls) {
      if (sid === id) continue
      const [got] = distinctGroups(
        new Map([[sid, groups.get(sid) ?? []]]),
        glyphs,
        edges,
        new Map([[sid, els.get(sid) ?? []]]),
      )
      const sq = got ? [...got[1]].filter(shown) : []
      if (!sq.length || !sq.every((q) => all.has(q) && glyphs[q]!.page === g0.page)) continue
      const sj = new Set(sq.map((q) => glyphs[q]!.j))
      const sF = Math.min(...sj),
        sL = Math.max(...sj)
      for (let b = sF > 0 ? pg.boxAt[sF - 1]! : 0; b < pg.boxAt[sL]!; b++) {
        if (fillOf(b) === undefined) continue
        const r = boxOf(b)
        const other = pg.glyphs.some((g, j) => {
          if (sj.has(j) || g.blank || g.unseen) return false
          const mx = (g.ix0 + g.ix1) / 2,
            my = (g.top + g.bottom) / 2
          return mx > r[0] && mx < r[2] && my > r[1] && my < r[3]
        })
        if (!other) inside.add(b)
      }
    }
    let alone = true
    for (let b = round[0]; b < round[1] && alone; b++) {
      if ((pg.kinds[b] as number) === -1 || claimed.includes(b) || inner.has(b) || inside.has(b)) continue
      const r = boxOf(b)
      if (near2(r) && !ground(b, r) && !holdsOther(r)) alone = false
    }
    if (!alone) continue
    out.push([
      id,
      box,
      g0.page,
      claimed.sort((a, b) => a - b),
      [...inside].filter((b) => !claimed.includes(b)).sort((a, b) => a - b),
    ])
  }
  return out
}

const r2 = (v: number) => Math.round(v * 100) / 100

/** a line of a group's glyphs: its page, baseline, size, extent along it, ink up and down, its first and last glyph (positions in
 *  `glyphs`) and its glyphs' least and greatest page-local index */
type GroundLine = {
  page: number
  y: number
  size: number
  x0: number
  x1: number
  top: number
  bottom: number
  first: number
  last: number
  jF: number
  jL: number
}

/**
 * soul's ground under each of a member's soul groups (docs/PDF-READER.md §18.128): `\hl` sets its argument a syllable at a time,
 * and before each syllable paints a filled rectangle of the ground's colour as wide as the syllable and its overlap past either
 * end (soul-ori.sty v3.1, \SOUL@ulunderline: leaders of a rule from \SOUL@uldp under the baseline to \SOUL@ulht over it, the
 * syllable boxed after it), and under each space between its words one as wide as the space (\SOUL@uleveryspace); a hyphen
 * where it breaks a word, its own. No glyph holds a space's piece, and the unit's text claims none of them (each thicker than a
 * rule of the text's lines, own.ts lineRulesOf). By the group's open piece id (`groups`, each soul group's letters; `glyphs`,
 * `edges`, `pageOf`, `els` as groupBoxesOf's), each with its statement and the boxes claimed with it ([page, index]):
 * - its pieces: on each line of the group's glyphs, the boxes painted between the glyph before its first there and its last
 *   there, filled in a known colour (locate.ts paintsOf: opaque), no member's, thicker than a rule of the line's (RULE_EM: a thin
 *   one is a line of the group's, group-rules.ts, and the text's), across the line's extent and its ink's band, holding no glyph
 *   of the page outside the group (the next group's own ground, `\hl{a}~\hl{b}`, stays its own), not the page's background,
 *   and holding no other such box of the line inside it: soul paints its rectangles side by side, never one over another, so
 *   such a box is a panel round the ground (`\colorbox{…}{\hl{…}}`, `\fcolorbox`'s), the box's (groupBoxesOf, which reads
 *   the ground inside it as its content), neither claimed here nor read for the ground's colour or run;
 * - stated as a fill of the group's box (GroupBox: no side, no frame; up and down from the baseline, its room over and under
 *   the group's ink) where on EVERY line its pieces are one unbroken run from the group's first glyph there to its last, of one
 *   colour, at one offset from the baseline on every line, the band holding the baseline; a reader sees it (some piece holding
 *   a glyph is a seen frame, frames.ts); and the group is no part of a word (no letter or digit against its first or last glyph
 *   on a line, group-rules.ts's reading);
 * - claimed with the unit's text, erased with it, wherever some piece holding a glyph is seen: its statement made or not. A
 *   ground no reader sees (white on the white page) is claimed by nobody and states nothing, as the page showed nothing there.
 *   Missing acceptable, wrong never: a seen ground not stated is erased with the words it stood under, never left under
 *   translated words; its decoration is not drawn.
 */
export function groupGroundsOf(
  groups: ReadonlyMap<string, readonly number[]>,
  glyphs: readonly BoxGlyph[],
  edges: ReadonlyMap<string, GroupEdges>,
  pageOf: (page: number) => BoxPage | null,
  els: ReadonlyMap<string, readonly number[]> = new Map(),
): [id: string, box: GroupBox | null, claims: [page: number, b: number][]][] {
  const out: [string, GroupBox | null, [number, number][]][] = []
  const shown = (q: number) => /\S/.test(glyphs[q]?.u ?? '')
  for (const [id, all] of distinctGroups(groups, glyphs, edges, els)) {
    const own = [...all].filter(shown).sort((a, b) => a - b)
    if (!own.length) continue
    // ---- its lines, as group-rules.ts reads them: its glyphs on one baseline of a page
    const lines: GroundLine[] = []
    for (const q of own) {
      const g = glyphs[q]!
      const l = lines.find((l) => l.page === g.page && Math.abs(l.y - g.y) < 0.5 * Math.max(l.size, g.size))
      if (!l) {
        lines.push({ ...g, first: q, last: q, jF: g.j, jL: g.j })
        continue
      }
      if (g.x0 < l.x0) [l.x0, l.first] = [g.x0, q]
      if (g.x1 > l.x1) [l.x1, l.last] = [g.x1, q]
      l.size = Math.max(l.size, g.size)
      l.top = Math.max(l.top, g.top)
      l.bottom = Math.min(l.bottom, g.bottom)
      l.jF = Math.min(l.jF, g.j)
      l.jL = Math.max(l.jL, g.j)
    }
    // ---- each line's pieces
    const per: { l: GroundLine; P: BoxPage; pieces: { b: number; r: Rect; colour: number }[] }[] = []
    let readable = true
    for (const l of lines) {
      const P = pageOf(l.page)
      if (!P) {
        readable = false
        break
      }
      const pg = P.page
      const local = new Set(own.filter((q) => glyphs[q]!.page === l.page).map((q) => glyphs[q]!.j))
      const W = pg.view[2] - pg.view[0],
        H = pg.view[3] - pg.view[1]
      const pieces: { b: number; r: Rect; colour: number }[] = []
      const from = l.jF > 0 ? pg.boxAt[l.jF - 1]! : 0,
        to = pg.boxAt[l.jL]!
      for (let b = from; b < to; b++) {
        const paint = P.paints?.get(b)
        if ((pg.kinds[b] as number) < 0 || !paint || paint.stroked || P.taken(b)) continue
        const r: Rect = [pg.boxes[4 * b]!, pg.boxes[4 * b + 1]!, pg.boxes[4 * b + 2]!, pg.boxes[4 * b + 3]!]
        const w = r[2] - r[0],
          h = r[3] - r[1]
        if (h <= RULE_EM * l.size && w >= 2 * h) continue
        if (r[2] <= l.x0 || r[0] >= l.x1 || r[3] <= l.bottom || r[1] >= l.top) continue
        if (w >= 0.9 * W && h >= 0.75 * H) continue
        const other = pg.glyphs.some((g, j) => {
          if (local.has(j) || g.blank || g.unseen) return false
          const mx = (g.ix0 + g.ix1) / 2,
            my = (g.top + g.bottom) / 2
          return mx > r[0] && mx < r[2] && my > r[1] && my < r[3]
        })
        if (!other) pieces.push({ b, r, colour: paint.colour })
      }
      // (a box holding another of the line's inside it, within the PDF's rounding, and not held by it in turn: no piece of
      // soul's; two fills of one rectangle hold each other, and neither is a panel round the other)
      const inside = (o: Rect, i: Rect) =>
        o[0] <= i[0] + SAME && o[1] <= i[1] + SAME && o[2] >= i[2] - SAME && o[3] >= i[3] - SAME
      const panel = (x: { r: Rect }) => pieces.some((y) => y !== x && inside(x.r, y.r) && !inside(y.r, x.r))
      per.push({ l, P, pieces: pieces.filter((x) => !panel(x)) })
    }
    if (!readable) continue
    // ---- seen: some piece holding a glyph is a frame a reader sees; none, and nothing is claimed
    const seen = per.some(({ P, pieces }) => pieces.some((x) => P.held.some((f) => f.b === x.b && f.seen)))
    if (!seen) continue
    const claims = per.flatMap(({ l, pieces }) => pieces.map((x): [number, number] => [l.page, x.b]))
    // ---- the statement
    const colours = new Set(per.flatMap(({ pieces }) => pieces.map((x) => x.colour)))
    let band: [up: number, down: number] | null = null,
      stated = colours.size === 1
    for (const { l, pieces } of per) {
      if (!stated) break
      const sorted = [...pieces].sort((a, b) => a.r[0] - b.r[0])
      let x1 = Number.NEGATIVE_INFINITY,
        runs = 0
      for (const x of sorted) {
        if (x.r[0] > x1 + SAME) runs++
        x1 = Math.max(x1, x.r[2])
      }
      const up = Math.max(...pieces.map((x) => x.r[3])) - l.y,
        down = l.y - Math.min(...pieces.map((x) => x.r[1]))
      stated =
        runs === 1 &&
        sorted[0]!.r[0] <= l.x0 + SAME &&
        x1 >= l.x1 - SAME &&
        pieces.every((x) => Math.abs(x.r[3] - l.y - up) < SAME && Math.abs(l.y - x.r[1] - down) < SAME) &&
        up > 0 &&
        down > 0 &&
        (band === null || (Math.abs(band[0] - up) < SAME && Math.abs(band[1] - down) < SAME))
      band ??= [up, down]
    }
    // (part of a word: a letter or a digit against its first or last glyph on a line, outside the group)
    const abuts = (q: number, side: -1 | 1) => {
      const g = glyphs[q]!
      for (let k = q + side; k >= 0 && k < glyphs.length; k += side) {
        if (!shown(k)) continue
        const n = glyphs[k]!
        if (all.has(k) || n.page !== g.page || Math.abs(n.y - g.y) >= 0.5 * Math.max(n.size, g.size)) return false
        const gap = side > 0 ? n.x0 - g.x1 : g.x0 - n.x1
        return gap < WORD_GAP_EM * Math.max(n.size, g.size) && [...n.u].some(isLetterOrDigit)
      }
      return false
    }
    if (stated && band && !lines.some((l) => abuts(l.first, -1) || abuts(l.last, 1))) {
      const inkUp = Math.max(...lines.map((l) => l.top - l.y)),
        inkDown = Math.max(...lines.map((l) => l.y - l.bottom))
      const [colour] = colours
      out.push([
        id,
        {
          left: 0,
          right: 0,
          up: r2(band[0]),
          down: r2(band[1]),
          pad: [Math.max(0, r2(band[0] - inkUp)), Math.max(0, r2(band[1] - inkDown))],
          fill: colour!,
        },
        claims,
      ])
    } else out.push([id, null, claims])
  }
  return out
}

/** whether a closed path (frames.ts PaintedFrame: its segments, x0, y0, x1, y1 each, and its box) is its box: every segment
 *  level or upright along one of the box's four edges, within the PDF's rounding (SAME), and each of the four drawn. The
 *  typesetter draws a box's fill as a rectangle, so a path of another shape (a rounded badge, a circle, a diamond: segments
 *  inside the box, its bounds alone a rectangle; a trace along two edges and back, which paints nothing) is no fill of a
 *  box's, and stays the page's */
function rectangle(segs: ArrayLike<number>, box: readonly [number, number, number, number]): boolean {
  const on = (v: number, a: number) => Math.abs(v - a) < SAME
  // (the edges drawn: bottom, top, left, right)
  const drawn = [false, false, false, false]
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const x0 = segs[i]!,
      y0 = segs[i + 1]!,
      x1 = segs[i + 2]!,
      y1 = segs[i + 3]!
    const level = on(y0, y1) && !on(x0, x1),
      upright = on(x0, x1) && !on(y0, y1)
    if (level && on(y0, box[1])) drawn[0] = true
    else if (level && on(y0, box[3])) drawn[1] = true
    else if (upright && on(x0, box[0])) drawn[2] = true
    else if (upright && on(x0, box[2])) drawn[3] = true
    else if (!on(x0, x1) || !on(y0, y1)) return false
  }
  return drawn.every(Boolean)
}
