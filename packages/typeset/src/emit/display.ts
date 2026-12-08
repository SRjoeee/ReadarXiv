// D.display (Laid.lines): a laid unit's lines on a page as it is drawn, each line's runs of one face and its crops, in the
// line's order: the runs a line is drawn in (lineRuns), where a run draws its text (runEdge), what each run draws (its size,
// its raise, its fill, its slant; a crop's copy text over it) and where a crop is laid (its ink's top on the line, its width
// the item's, scaled by the line's scale). The SVG markup and the device pixels are the painter's; this is what they draw,
// in PDF units on A.
import { boxOfToken, type Face, relOf, type TBox, type TRules, type Token } from '../breaker/tokens.ts'
import { fontString } from '../breaker/measure.ts'
import { charsOf, clustersOf } from '../breaker/script.ts'
import type { FitState, LaidItem, LaidLine, Layout } from '../fit/types.ts'
import type { FaceId, Item } from '../types.ts'
import { tokenBox } from './sentences.ts'

/** the least kern after a word that copies as a space, em of the line's size */
const COPY_SPACE_EM = 0.25

/** a line's own fit where the unit's runs were laid apart (X.runs: `seg`), else the unit's */
type Seg = { f: number; scale: number; state: FitState }
const segOf = (line: LaidLine, L: Layout): Seg => (line.seg as Seg | undefined) ?? L

/** a run of lineRuns: one face, its text, where it starts (or each character's place, `chars`), its tracking, its items */
export type TextRun = {
  face: Face
  chars: boolean
  sup: boolean
  color: string | undefined
  text: string
  xs: number[]
  track?: number
  /** each item drawn in it: its index on the line and the UTF-16 offset of its text in the run's */
  items: [number, number][]
  sc?: number
  /** its size over the line's (its tokens' group's, TStyle.rel) */
  rel?: number
}
export type LineRun = TextRun | { crop: number }

/** a face as the drawing tells two apart */
const faceKey = (face: Face) => `${face.family}|${face.weight}|${face.style}|${face.caps ? 1 : 0}`
type T = Token & { hyphenated?: boolean }
/** a CJK token of one grapheme cluster of several code points (B.tokens cuts a CJK run between clusters): drawn as a run of its
 *  own (lineRuns) */
const clusterToken = (t: Token): boolean =>
  t.cls === 'cjk' && !t.sup && typeof t.s === 'string' && t.s.length > 1 && [...t.s].length > 1 && charsOf(t.s) === 1

/**
 * A laid line's runs in order: single CJK characters of one face share a run, each at its own place; a word
 * flows in its face from its own place with the words glued to it (never across a boxed group's side, LaidItem.sides: the room
 * the breaker reserved there is the box's); a space is copied with the text before it; the line's last
 * Latin word, and a word explicit glue of a space's width or more follows, copy a space after them; a crop is a run of its own
 */
export function lineRuns(line: LaidLine, L: Layout): LineRun[] {
  const out: LineRun[] = []
  const LS = segOf(line, L)
  let run: TextRun | null = null
  const flush = () => {
    if (run) {
      out.push(run)
      run = null
    }
  }
  const items = line.items as (LaidItem & { kern?: number })[]
  items.forEach((it, n) => {
    const t = it.t as T
    if (t.crop) {
      flush()
      out.push({ crop: n })
      return
    }
    if (t.space) {
      const r = run as TextRun | null
      if (r) {
        r.items.push([n, r.text.length])
        r.text += ' '
        if (r.chars) r.xs.push(it.x!)
      }
      return
    }
    const s = t.s ?? ''
    // (a CJK token of one code point joins a run of characters each at its own place; a token of one grapheme cluster of several
    // code points (B.tokens: a decomposed Hangul syllable, a kana and its voiced mark, a character and its selector) is a run of its
    // own at its own place, glued to nothing, its text drawn whole: a run of characters places each code point, which would draw
    // the cluster apart, and a run glued of several would lose the spacing the breaker sets between them (a justified CJK line's
    // slack, its squeeze))
    const single = t.cls === 'cjk' && [...s].length === 1 && !t.sup
    const cur = run as TextRun | null
    const sameFace =
      !!cur &&
      faceKey(cur.face) === faceKey(t.face!) &&
      cur.face.oblique === t.face!.oblique &&
      cur.sup === !!t.sup &&
      cur.color === t.st?.color &&
      cur.sc === t.sc &&
      (cur.rel ?? 1) === relOf(t)
    if (single) {
      if (!sameFace || !cur!.chars) {
        flush()
        run = { face: t.face!, chars: true, sup: false, color: t.st?.color, text: '', xs: [], items: [] }
        if (relOf(t) !== 1) run.rel = relOf(t)
      }
      const r = run as unknown as TextRun
      r.items.push([n, r.text.length])
      r.text += s
      r.xs.push(it.x!)
    } else {
      const prev = items[n - 1] as (LaidItem & { kern?: number }) | undefined
      const glued =
        !!cur &&
        !cur.chars &&
        sameFace &&
        !prev?.t.space &&
        !prev?.t.kern &&
        !prev?.kern &&
        !prev?.sides?.[1] &&
        !it.sides?.[0] &&
        prev?.t.cls === t.cls &&
        !t.brk &&
        !clusterToken(t) &&
        !(prev && clusterToken(prev.t))
      if (!glued) {
        flush()
        run = {
          face: t.face!,
          chars: false,
          sup: !!t.sup,
          color: t.st?.color,
          text: '',
          xs: [it.x!],
          track: t.sup ? 0 : t.cls === 'cjk' ? LS.state.track : LS.state.trackLatin,
          items: [],
        }
        if (t.sc) run.sc = t.sc
        if (relOf(t) !== 1) run.rel = relOf(t)
      }
      const r = run as unknown as TextRun
      r.items.push([n, r.text.length])
      r.text += s
    }
    const r = run as unknown as TextRun
    if (n === items.length - 1 && t.cls === 'latin' && !t.hyphenated) r.text += ' '
    else if (n < items.length - 1 && !r.chars && ((it.kern ?? 0) >= COPY_SPACE_EM * LS.f || t.fill)) r.text += ' '
    // (TeX's infinite glue after it, Token.fill: the line's room stands there (B.place), so what follows is a run of its own at
    // its own place, never glued to this one; a word run copies a space, as for wide explicit glue)
    if (n < items.length - 1 && t.fill) flush()
  })
  flush()
  return out
}

/**
 * Where a run draws its text: the x of the edge before its UTF-16 offset `at`, from its start, the width of
 * the text before it in its face at the size it is drawn (`w100`, a run's width at 100 px) and its tracking after each
 * character; a run of single characters has each at its own place, after its last the item's slot's end
 */
export function runEdge(
  run: TextRun,
  at: number,
  line: LaidLine,
  L: Layout,
  w100: (s: string, face: Face) => number,
): number {
  if (run.chars) {
    const cps = [...run.text.slice(0, at)].length
    if (cps < run.xs.length) return run.xs[cps]!
    const [n] = run.items.at(-1)!
    const it = line.items[n]!
    return it.x! + it.w
  }
  const before = run.text.slice(0, at)
  const LF = segOf(line, L).f,
    f = LF * (run.sup ? 0.62 : 1) * (run.sc ?? 1) * (run.rel ?? 1)
  // (the tracking after each character a reader sees before the edge, a grapheme cluster, as the breaker measures it (tokW) and
  // the drawing's letter spacing sets it)
  return (
    run.xs[0]! +
    (w100(before, run.face) * f) / 100 +
    (run.track ? run.track * LF * (run.rel ?? 1) * charsOf(before) : 0)
  )
}

/** a run of text as it is drawn: an Item, with what the drawing sets beside it (its raise, tracking, slant) */
export type TextItem = Extract<Item, { face: FaceId }> & {
  /** a superscript's raise over the baseline (0.36 of the line's size) */
  rise?: number
  /** an oblique face's slant, degrees (its points skewed about the baseline) */
  slant?: number
}
/** a crop as it is drawn: an Item, with its width on the line (the item's) */
type CropItem = Extract<Item, { src: unknown }> & { w: number }
type DisplayItem = TextItem | CropItem
export type DisplayLine = [y: number, x0: number, x1: number, items: DisplayItem[]]

/** a run's own fill as the drawing writes it (svgOfUnit fillAttr: a fill as it is); a colour that is no fill names none, so the run
 *  takes the layer's ink: the reader's sheet's, the PDF's own black (docs/PDF-READER.md §11.8), or CJK_INK for a CJK run */
const fillOf = (c: string | undefined) =>
  c !== undefined && /^#[0-9a-f]{6}$/.test(c) ? Number.parseInt(c.slice(1), 16) : undefined

/** the ink of a CJK run that names no fill of its own: the approved prototype's ink, 92 % of black at full coverage. The one
 *  exception to the PDF's black (docs/PDF-READER.md §11.8): the translation's CJK text at that weight, its Latin, digits and
 *  formulas in the PDF's black */
export const CJK_INK = 0x141414

/**
 * A page's laid lines inked: a run of the CJK class (`cjk`, the breaker's class of a character, script.ts cjkClassRe under the
 * rules' cjkQuotes: every character of the run but white space is Han, kana, Hangul, Bopomofo, a CJK mark or a full-width form,
 * or a curly quote, dash, ellipsis or middle dot where the rules set those as CJK's: the characters the breaker sets in the
 * target's CJK face) that names no fill of its own takes CJK_INK; every other run and every crop as it is. Each line's runs are
 * of one class already (lineRuns, a name's and a figure text's runs by script), so the class of its characters is the class it
 * was set in
 */
export function inkLines<L extends readonly [number, number, number, readonly Item[]]>(
  lines: readonly L[],
  cjk: RegExp,
): L[] {
  // (each character a reader sees, a grapheme cluster (script.ts clustersOf), classed by its first code point, as the breaker
  // classes it: a character and its variation selector, a kana and its voiced mark, are the CJK character's)
  const isCjk = (s: string) => {
    let any = false
    for (const g of clustersOf(s)) {
      const ch = g.length === 1 ? g : String.fromCodePoint(g.codePointAt(0)!)
      if (/\s/u.test(ch)) continue
      if (!cjk.test(ch)) return false
      any = true
    }
    return any
  }
  return lines.map((l) => {
    const items = l[3]
    if (!items.some((it) => !('src' in it) && it.fill === undefined && isCjk(it.s))) return l
    return [
      l[0],
      l[1],
      l[2],
      items.map((it) => (!('src' in it) && it.fill === undefined && isCjk(it.s) ? { ...it, fill: CJK_INK } : it)),
    ] as unknown as L
  })
}

/**
 * D.display: the unit's laid lines on page `page`, in its layout's order: each line's baseline, its extent (x0 to x0 + used)
 * and its items. A text run's `size` is the size its face is measured at (Metrics: the FaceId is the
 * face at 100 px with its size correction), a superscript's 0.62 of the line's and small capitals' their share; a crop's
 * `src` its ink on its page with its baseline, `k` the line's scale, `piece` its element (`label` for a label's)
 */
export function displayLines(L: Layout, page: number): DisplayLine[] {
  const out: DisplayLine[] = []
  for (const line of L.lines) {
    if (line.page !== page) continue
    const seg = segOf(line, L),
      LF = seg.f
    const items: DisplayItem[] = []
    for (const run of lineRuns(line, L)) {
      if ('crop' in run) {
        const it = line.items[run.crop]!
        const c = it.t.crop as {
          page: number
          crop: number[]
          baseline: number
          text?: string
          k?: number
          of?: number
          cut?: 1 | 2 | 3
          gap?: { box?: { x0: number; x1: number; top: number; bottom: number } } | null
        }
        // (its own ink, the box its rectangle was cut from: its element's ink on its line, or the part of it it draws, inside
        // its own brackets where the translation sets its own round it; a label's crop states none, lay/clips.ts)
        const own = c.gap?.box
        items.push({
          s: c.text ?? '',
          x: it.x!,
          src: [c.page, c.crop[0]!, c.crop[1]!, c.crop[2]!, c.crop[3]!, c.baseline],
          k: seg.scale,
          piece: c.k !== undefined ? String(c.k) : 'label',
          ...(c.cut ? { cut: c.cut } : {}),
          ...(own ? { ink: [[own.x0, own.bottom, own.x1, own.top]] } : {}),
          // (a label carried to the end of the name before: its owner's, lay/flow.ts)
          ...(typeof c.of === 'number' ? { of: c.of } : {}),
          w: it.w,
        })
        continue
      }
      const item: TextItem = {
        s: run.text,
        x: run.xs[0]!,
        face: fontString(run.face, 100),
        size: LF * (run.sup ? 0.62 : 1) * (run.sc ?? 1) * (run.rel ?? 1),
      }
      const fill = fillOf(run.color)
      if (fill !== undefined) item.fill = fill
      if (run.chars && run.xs.length > 1) item.dx = run.xs.map((x) => x - run.xs[0]!)
      if (run.sup) item.rise = LF * 0.36
      if (!run.chars && run.track) item.track = run.track * LF * (run.rel ?? 1)
      if (run.face.oblique) {
        item.skew = 1
        item.slant = run.face.oblique
      }
      items.push(item)
    }
    out.push([line.baseline, line.x0, line.x0 + (line.used ?? 0), items])
  }
  return out
}

/** a group's box drawn round its translation's run on a line: its outer rectangle on the page (PDF units, y up), its fill
 *  (0xRRGGBB) where it has one, drawn behind the text, and its frame's rule (thickness, 0xRRGGBB) where it has one, drawn inside
 *  the rectangle's edge */
export type DrawnBox = {
  x0: number
  y0: number
  x1: number
  y1: number
  fill?: number
  rule?: [thickness: number, colour: number]
}

/**
 * The fills behind and the frames round a group's text (SpanAt.box: `\colorbox`, `\fcolorbox`, `\fbox`), drawn round its
 * translation on page `page`: on each laid line, one box per run of the group's items in the line's order (its text, its spaces
 * between them, its elements drawn as crops), white space at either end aside. TeX's box is an `\hbox`, which no line breaks;
 * where the typesetter breaks the run (it is longer than the line), each laid piece is boxed whole (the lead's ruling A1 of
 * 2026-12-08). Across, from its first item's start less `left` to its last one's end plus `right`: the room the breaker
 * reserved on the line at the piece's two ends (breaker/break.ts sidesOf), so that the box stands between its neighbours. Up
 * and down, from the baseline, the box as TeX measured it (`up`, `down`), never less than the run's own drawn ink (each item's
 * box as the page's table holds it, sentences.ts tokenBox: a crop's drawn ink, a text token's band; a translation's ideographs
 * reach higher than the original's letters) with the room TeX left over and under its text's ink (`pad`), apart from the room at
 * its sides (a fixed-width `\framebox` widens its sides alone). Every length in ems of the size the run is drawn at (`left` at
 * its first item's, `right` at its last one's, as the breaker reserves them), so that it scales as its text does. None for a
 * line set along a direction
 */
export function displayBoxes(L: Layout, page: number): DrawnBox[] {
  const out: DrawnBox[] = []
  for (const line of L.lines) {
    if (line.page !== page) continue
    const LF = segOf(line, L).f
    let run: { b: TBox; x0: number; x1: number; size: number; last: number; top: number; bottom: number } | null = null
    const end = () => {
      if (!run) return
      const { b, size } = run
      const y1 = line.baseline + Math.max(b.up * size, run.top - line.baseline + b.pad[0] * size),
        y0 = line.baseline - Math.max(b.down * size, line.baseline - run.bottom + b.pad[1] * size)
      out.push({
        x0: run.x0 - b.left * size,
        y0,
        x1: run.x1 + b.right * run.last,
        y1,
        ...(b.fill !== undefined ? { fill: b.fill } : {}),
        ...(b.rule ? { rule: [b.rule[0] * size, b.rule[1]] as [number, number] } : {}),
      })
      run = null
    }
    for (const it of line.items) {
      const t = it.t
      const b = boxOfToken(t)
      if (!b || it.x === undefined || (it as { dir?: unknown }).dir) {
        end()
        continue
      }
      if (run && run.b.id !== b.id) end()
      if (t.space || (t.s !== undefined && !/\S/.test(t.s))) continue
      // (its slot on the line, as the breaker placed it: a mark's shift aside, breaker/place.ts placeItems)
      const x0 = it.x - (it.shift ?? 0),
        x1 = x0 + (it.w ?? 0)
      const ink = tokenBox(it, line, L)
      const top = ink?.top ?? line.baseline,
        bottom = ink?.bottom ?? line.baseline
      const size = LF * relOf(t)
      if (run) {
        run.x1 = Math.max(run.x1, x1)
        run.last = size
        run.top = Math.max(run.top, top)
        run.bottom = Math.min(run.bottom, bottom)
      } else run = { b, x0, x1, size, last: size, top, bottom }
    }
    end()
  }
  return out
}

/** a line drawn under or through a group's translation: its rectangle on the page (PDF units, y up) and its fill (0xRRGGBB;
 *  none: the layer's ink, the PDF's black) */
export type DrawnRule = [x0: number, y0: number, x1: number, y1: number, fill?: number]

/**
 * The lines TeX drew under or through a group's text (SpanAt.rules), drawn under its translation on page `page`: on each laid
 * line, one rectangle per run of the group's items in the line's order (its text, its spaces between them, its elements drawn
 * as crops), from its first item's start to its last one's end, white space at either end aside; at each of the group's offsets
 * below the baseline and thicknesses, in ems of the size the run is drawn at (the line's size, the group's share of it), so
 * that they scale as its text does; in the colour the part states of them (SpanAt.ruleColour: TeX's rule takes the colour current
 * where the line's command runs, which a colour set inside it does not change), else in the fill its text names, else none. None for a
 * line set along a direction. TeX's own: ulem.sty draws its line under every line its argument is broken over, and xeCJK's
 * xeCJKfntef.sty sets ulem's commands over CJK text the same way, at the depth ulem reads off the font
 */
export function displayRules(L: Layout, page: number): DrawnRule[] {
  const out: DrawnRule[] = []
  for (const line of L.lines) {
    if (line.page !== page) continue
    const LF = segOf(line, L).f
    let run: { r: TRules; x0: number; x1: number; size: number; fill: number | undefined } | null = null
    const end = () => {
      if (!run) return
      for (const [o, t] of run.r.em) {
        const mid = line.baseline - o * run.size,
          h = t * run.size
        const y0 = mid - h / 2
        out.push([run.x0, y0, run.x1, y0 + h, ...(run.fill !== undefined ? [run.fill] : [])] as DrawnRule)
      }
      run = null
    }
    for (const it of line.items) {
      const t = it.t
      const r = (t.crop ? t.rules : t.st?.rules) as TRules | undefined
      if (!r || it.x === undefined || (it as { dir?: unknown }).dir) {
        end()
        continue
      }
      if (run && run.r.id !== r.id) end()
      // (white space at either end of the run aside: a space opens no line, and one before the next item is kept)
      if (t.space || (t.s !== undefined && !/\S/.test(t.s))) continue
      const x1 = it.x + (it.w ?? 0)
      if (run) run.x1 = Math.max(run.x1, x1)
      else run = { r, x0: it.x, x1, size: LF * relOf(t), fill: r.colour ?? fillOf(t.st?.color) }
    }
    end()
  }
  return out
}
