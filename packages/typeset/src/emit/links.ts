// D.links (Page.links): a laid member's links moved with the pieces they are over: matchUnit (an annotation matched to the
// member's pieces, tier by tier: geometry, a citation's key or a destination's name, a url, the order of a kind, the whole
// text), placeUnit with placeText, placeCrop, placePair, keptOf, rangeRecord, spanOf, tooDeep, normed (a matched annotation's
// record over what is drawn of its piece: the drawn characters of a rendering, a crop's own map, a pair's tokens), and the
// annotations' kinds and urls (kindOfAnnot, urlOf). The prepare states each annotation's owner (Part.links' `owner`): a
// member's candidates are the annotations it owns, matched among its pieces.
// A link no member's drawing takes stays at A's boxes (Page.links), the reader's.
import { wordSegmenter } from '../breaker/words.ts'
import type { LaidLine } from '../fit/types.ts'
import type { LineRun, TextRun } from './display.ts'

/** the most work a member's links may spend, a count of point-against-box tests; unmeasured */
const WORK_MAX = 2e7
/** how far a browser's advances may part from the layout's measure, a share of the distance from a run's start (DRIFT_BOUND) */
const DRIFT_BOUND = 0.06

/** an annotation as the match reads it: its target, its glyph points under it (g2), its boxes, its text, its border; `at` its
 *  place in its member's annotations' order on A where the caller states it (lay/links.ts inReading: the PDF's annotation
 *  array need not be in TeX's order); where it does not, its order is its index `i` on its page (by page, then the PDF's
 *  order) */
export type Annot = {
  i: number
  at?: number
  url?: string
  dest?: unknown
  rect?: number[]
  boxes?: number[][]
  ov?: string
  border?: { width: number; rgb: number[]; style: string }
  g2: { key?: string[]; x: number[]; y: number[]; ch: string[] }
}
export type Cand = { q: number; a: Annot }
/** a piece a link may take: its place in the source, its kind and keys, how it is drawn, its rendering's characters and its
 *  segments ([page, x0, baseline, x1, top, bottom] each), the whole text's own characters */
export type Target = {
  ord?: number | null
  k?: number
  pair?: unknown
  kind?: string
  keys?: string[]
  url?: string
  name?: string
  /** the piece's annotations name one target (lay/links.ts): where none of their texts is found among its drawn characters,
   *  they are one link over its whole drawing (placeText) */
  single?: boolean
  /** a word TeX set as written whose annotations name one target (lay/links.ts): one link over its whole drawing */
  word?: boolean
  /** the member's text, not an element (lay/links.ts, a link over a bare word of it): each annotation over its own characters
   *  where they stand in the text's drawn characters exactly once, as whole words; else none (placeText) */
  bare?: boolean
  gap?: ReadonlySet<string> | null
  segs?: readonly (readonly number[])[] | null
  draw?: 'text' | 'crop' | 'pair' | 'whole' | null
  own?: { key: string; page: number; x0: number; x1: number; yb: number }[] | (() => Target['own'])
}
type Tried = { q: number; i: number; why: string }
type Group = { to: Target; annots: (Cand & { tier: string })[] }

const collapse = (s: string) => s.replace(/\s+/gu, ' ').trim()
const inside = (x: number, y: number, b: readonly number[]) => x > b[0]! && x < b[2]! && y > b[1]! && y < b[3]!
const sound = (b: readonly number[]) => b[0]! < b[2]! && b[1]! < b[3]!
const sound4 = sound
const within = (x: number, y: number, s: readonly number[]) =>
  x >= s[1]! - 0.5 && x <= s[3]! + 0.5 && y >= s[5]! - 0.5 && y <= s[4]! + 0.5

/** what an annotation points to: a citation, a footnote's mark, another destination, a url */
export function kindOfAnnot(a: { url?: string; dest?: unknown }): 'url' | 'cite' | 'note' | 'internal' {
  if (a.url !== undefined) return 'url'
  if (typeof a.dest === 'string' && a.dest.startsWith('cite.')) return 'cite'
  if (typeof a.dest === 'string' && /^Hfootnote\./.test(a.dest)) return 'note'
  return 'internal'
}
/** a URL as the match compares two: TeX's escapes undone, then the WHATWG parser's form; null where it is none (urlOf) */
export function urlOf(arg: unknown): string | null {
  if (typeof arg !== 'string') return null
  try {
    return new URL(arg.replace(/\\([#%_&~$])/g, '$1')).href
  } catch {
    return null
  }
}
const sameTarget = (a: Annot, b: Annot) =>
  a.url !== undefined ? a.url === b.url : b.url === undefined && JSON.stringify(a.dest) === JSON.stringify(b.dest)
const sameBorder = (a: Annot, b: Annot) =>
  !a.border || !b.border
    ? !a.border && !b.border
    : a.border.width === b.border.width &&
      a.border.style === b.border.style &&
      a.border.rgb.every((v, i) => v === b.border!.rgb[i])

/** a member's annotations matched to its pieces, tier by tier */
export function matchUnit({
  cands,
  targets,
  budget = { left: WORK_MAX },
}: {
  cands: readonly Cand[]
  targets: Target[]
  budget?: { left: number }
}): { groups: Group[]; tried: Tried[] } {
  const took = new Map<Target, (Cand & { tier: string })[]>(),
    tried: Tried[] = []
  const add = (T: Target, c: Cand, tier: string) => {
    const g = took.get(T) ?? []
    took.set(T, g)
    g.push({ ...c, tier })
  }
  const left: Cand[] = []
  for (const c of cands) {
    const g = c.a.g2
    let hit: Target | null = null,
      n = 0
    budget.left -= (g.key?.length ?? 0) * targets.length
    if (budget.left < 0) {
      tried.push({ q: c.q, i: c.a.i, why: 'unplaced' })
      continue
    }
    if (g.key?.length) {
      for (const T of targets)
        if (T.gap && g.key.every((key) => T.gap!.has(`${c.q}|${key}`))) {
          hit = T
          n++
        }
      if (!n)
        for (const T of targets) {
          if (!T.segs?.length) continue
          budget.left -= T.segs.length * g.x.length
          if (budget.left < 0) break
          if (g.x.every((x, j) => T.segs!.some((s) => s[0] === c.q && within(x, g.y[j]!, s)))) {
            hit = T
            n++
          }
        }
    }
    if (budget.left < 0) {
      tried.push({ q: c.q, i: c.a.i, why: 'unplaced' })
      continue
    }
    if (n !== 1) {
      left.push(c)
      continue
    }
    if (hit!.draw) add(hit!, c, 'geometry')
  }
  const tookOf = (T: Target, f: (a: Annot) => boolean) => (took.get(T) ?? []).some((x) => f(x.a))
  const done = new Set<Cand>()
  const inSource = (list: Target[]) =>
    list.length > 1 && list.some((T) => !Number.isInteger(T.ord))
      ? null
      : list.slice().sort((a, b) => (a.ord as number) - (b.ord as number))
  const assign = (anns: Cand[], list: Target[], tier: string) => {
    if (!anns.length || !list.length) return
    for (const c of anns) done.add(c)
    const tgts = inSource(list)
    if (!tgts) {
      for (const c of anns) tried.push({ q: c.q, i: c.a.i, why: 'ambiguous' })
      return
    }
    if (anns.length === tgts.length)
      anns.forEach((c, j) => {
        add(tgts[j]!, c, tier)
      })
    else if (tgts.length === 1 && anns.every((c) => sameTarget(c.a, anns[0]!.a)))
      for (const c of anns) add(tgts[0]!, c, tier)
    else for (const c of anns) tried.push({ q: c.q, i: c.a.i, why: 'ambiguous' })
  }
  const drawn = targets.filter((T) => T.draw)
  const group = (m: Map<string, Cand[]>, k: string, c: Cand) => {
    const list = m.get(k) ?? []
    m.set(k, list)
    list.push(c)
  }
  // 2. key
  const byKey = new Map<string, Cand[]>()
  for (const c of left) if (kindOfAnnot(c.a) === 'cite') group(byKey, (c.a.dest as string).slice(5), c)
  for (const [x, anns] of byKey)
    assign(
      anns,
      drawn.filter((T) => T.kind === 'cite' && T.keys?.includes(x) && !tookOf(T, (a) => a.dest === `cite.${x}`)),
      'key',
    )
  const byName = new Map<string, Cand[]>()
  for (const c of left)
    if (
      !done.has(c) &&
      kindOfAnnot(c.a) === 'internal' &&
      typeof c.a.dest === 'string' &&
      drawn.some((T) => T.name === c.a.dest)
    )
      group(byName, c.a.dest, c)
  for (const [name, anns] of byName)
    assign(
      anns,
      drawn.filter((T) => T.name === name && !tookOf(T, (a) => a.dest === name)),
      'key',
    )
  // 3. url
  const byUrl = new Map<string, Cand[]>()
  for (const c of left) if (kindOfAnnot(c.a) === 'url') group(byUrl, urlOf(c.a.url) ?? c.a.url!, c)
  for (const [u, anns] of byUrl)
    assign(
      anns,
      drawn.filter(
        (T) =>
          T.kind === 'url' && T.url === u && !tookOf(T, (a) => a.url !== undefined && (urlOf(a.url) ?? a.url) === u),
      ),
      'url',
    )
  // 4. order
  for (const kind of ['note', 'internal']) {
    const anns = left.filter((c) => !done.has(c) && kindOfAnnot(c.a) === kind)
    assign(
      anns,
      drawn.filter((T) => T.kind === kind && T.name === undefined && !tookOf(T, (a) => kindOfAnnot(a) === kind)),
      'order',
    )
  }
  // 5. whole
  const whole = drawn.find((T) => T.draw === 'whole')
  const rest = whole ? left.filter((c) => !done.has(c)) : []
  if (rest.length && typeof whole!.own === 'function') whole!.own = whole!.own()
  const own = whole?.own as Exclude<Target['own'], () => unknown> | undefined
  if (rest.length && own?.length) {
    const byTarget: Cand[][] = []
    for (const c of rest) {
      const g = byTarget.find((x) => sameTarget(x[0]!.a, c.a))
      if (g) g.push(c)
      else byTarget.push([c])
    }
    budget.left -= own.length * byTarget.length
    const holding =
      budget.left < 0
        ? []
        : byTarget.filter((g) => {
            const under = new Set(g.flatMap((c) => (c.a.g2.key ?? []).map((key) => `${c.q}|${key}`)))
            return own.every((ch) => under.has(ch.key))
          })
    if (holding.length === 1) for (const c of holding[0]!) add(whole!, c, 'whole')
    else for (const g of holding) for (const c of g) tried.push({ q: c.q, i: c.a.i, why: 'ambiguous' })
  }
  return { groups: [...took].map(([to, annots]) => ({ to, annots })), tried }
}

const LETTER = /[\p{L}\p{N}]/u,
  INK = /\S/u,
  MARK = /[\p{M}\p{Lm}\p{Sk}]/u
/** a run of characters as a match finds one in another: letters and digits alone, their marks left out, or every non-space
 *  character; with each UTF-16 unit's character (normed) */
function normed(chars: readonly string[], keep: RegExp) {
  let s = ''
  const at: number[] = []
  const letters = keep === LETTER
  chars.forEach((ch, j) => {
    for (const c of ch.normalize(letters ? 'NFKD' : 'NFKC'))
      if (keep.test(c) && !(letters && MARK.test(c))) {
        s += c
        for (let u = 0; u < c.length; u++) at.push(j)
      }
  })
  return { s, at }
}

/** a laid line with its runs (D.display's lineRuns): a run's items [index on the line, offset in its text], its text */
type Run = TextRun
type RunLine = { line: LaidLine; runs: readonly LineRun[] }
type Edge = (line: LaidLine, run: Run, at: number) => number
type Band = (t: unknown, line: LaidLine) => { top: number; bottom: number }
type D = { ch: string; li: number; run: Run; at: number; end: number; n: number }
type Tok = {
  s?: string
  space?: boolean
  crop?: { k?: number | null; page: number; crop: number[]; baseline: number; text?: string }
  k?: number
  ph?: unknown
  st?: { link?: unknown }
  /** a crop's link group (breaker/tokens.ts Token.link) */
  link?: unknown
  label?: true
}
type LinkRecord = {
  boxes: number[]
  url?: string
  dest?: unknown
  name: string
  moved: true
  order: number
  border?: { width: number; rgb: number[]; style: string }
}
type Placed = {
  page: number
  li: number
  x: number
  rec: LinkRecord
  sources: { annots: [number, number][]; tier: string }
}

const recordOf = (a: Annot, boxes: number[], name: string): LinkRecord => {
  const rec: LinkRecord = {
    boxes,
    ...(a.url !== undefined ? { url: a.url } : { dest: a.dest }),
    name,
    moved: true,
    order: 0,
  }
  if (a.border) rec.border = { width: a.border.width, rgb: [...a.border.rgb], style: a.border.style }
  return rec
}
const tokOf = (line: LaidLine, n: number) => line.items[n]!.t as Tok

function spanOf(line: LaidLine, e0: D, e1: D, edge: Edge, pad: number) {
  const startOf = (run: Run, n: number) => run.items.find(([m]) => m === n)?.[1] ?? 0
  const items = line.items
  const x0 = edge(line, e0.run, e0.at)
  let x1 = edge(line, e1.run, e1.end)
  const t1 = tokOf(line, e1.n),
    s1 = startOf(e1.run, e1.n)
  if (!LETTER.test(t1.s!.slice(e1.end - s1))) {
    const end = edge(line, e1.run, s1 + t1.s!.length)
    let m = e1.n + 1
    while (m < items.length && (items[m]!.t as Tok).space) m++
    if (m >= items.length) x1 = end + pad
    else if (!e1.run.items.some(([k]) => k === m) && items[m]!.x! > end) x1 = items[m]!.x!
    else x1 = end
  }
  return { x0, x1 }
}
/** whether a range's part on a line starts so deep inside a run that flows from its start that the drift the run gathers before
 *  it (DRIFT_BOUND x its distance from the run's start) could carry a glyph across its box's edge: against half its first
 *  character's width. A run whose characters are each drawn at their own place (TextRun `chars`: the drawing sets each one's x,
 *  display.ts `dx`) gathers none: never so (2610.22197v1-zh p18, "Figure 7" in Chinese at the end of a line of 38 placed
 *  characters) */
function tooDeep(line: LaidLine, e0: D, edge: Edge) {
  if (e0.run.chars) return false
  const start = edge(line, e0.run, 0),
    x0 = edge(line, e0.run, e0.at),
    w0 = edge(line, e0.run, e0.end) - x0
  return !(DRIFT_BOUND * Math.abs(x0 - start) < Math.abs(w0) / 2)
}
const spacedApart = (p: D, e: D, lines: readonly RunLine[]) =>
  p.li !== e.li ||
  (p.run === e.run
    ? /\s/.test(e.run.text.slice(p.end, e.at))
    : lines[e.li]!.line.items.slice(p.n + 1, e.n).some((it) => (it.t as Tok).space))
function rangeRecord(entries: readonly D[], lines: readonly RunLine[], edge: Edge, band: Band) {
  if (!entries.length) return null
  const page = lines[entries[0]!.li]!.line.page
  const mine = entries.filter((e) => lines[e.li]!.line.page === page)
  const boxes: number[][] = [],
    lineOf: number[] = []
  for (const li of [...new Set(mine.map((e) => e.li))]) {
    const on = mine.filter((e) => e.li === li),
      { line } = lines[li]!
    const e0 = on[0]!,
      e1 = on.at(-1)!
    if (tooDeep(line, e0, edge)) return null
    let top = Number.NEGATIVE_INFINITY,
      bottom = Number.POSITIVE_INFINITY
    for (const n of new Set(on.map((e) => e.n))) {
      const b = band(line.items[n]!.t, line)
      if (b.top > top) top = b.top
      if (b.bottom < bottom) bottom = b.bottom
    }
    const { x0, x1 } = spanOf(line, e0, e1, edge, 0.25 * (top - bottom))
    const box = [Math.min(x0, x1), bottom, Math.max(x0, x1), top]
    if (sound4(box) && box.every(Number.isFinite)) {
      boxes.push(box)
      lineOf.push(li)
    }
  }
  if (!boxes.length) return null
  let name = ''
  mine.forEach((e, j) => {
    const p = mine[j - 1]
    if (p && spacedApart(p, e, lines)) name += ' '
    name += e.ch
  })
  return { page, li: lineOf[0]!, x: boxes[0]![0]!, boxes: boxes.flat(), lineOf, name: collapse(name) }
}

function placeText(
  to: Target,
  annots: Group['annots'],
  lines: readonly RunLine[],
  edge: Edge,
  band: Band,
  records: Placed[],
  tried: Tried[],
  budget: { left: number },
) {
  // (the characters searched: an element's drawn as text, or, for the member's text (`bare`), every character of its text the
  // drawing sets, no element's and no label's; an annotation of the text not found among them is dropped as no tier took it)
  // (a link group's text is that group's, never a bare word's: a bare link is not laid over another target's group)
  const mine = (t: Tok) =>
    to.bare ? t.ph === undefined && !t.label && t.st?.link === undefined : t.k === to.k && t.ph !== undefined
  const lost = to.bare ? 'unmatched' : 'unplaced'
  const Dc: D[] = []
  lines.forEach(({ line, runs }, li) => {
    for (const run of runs) {
      if ('crop' in run) continue
      for (const [n, at] of run.items) {
        const t = tokOf(line, n)
        if (t.space || t.crop || typeof t.s !== 'string' || !mine(t)) continue
        let o = at
        for (const ch of t.s) {
          Dc.push({ ch, li, run, at: o, end: o + ch.length, n })
          o += ch.length
        }
      }
    }
  })
  if (!Dc.length) {
    for (const c of annots) tried.push({ q: c.q, i: c.a.i, why: lost })
    return
  }
  const ownOf = (c: Cand) => (c.a.ov ? [...c.a.ov] : c.a.g2.ch)
  budget.left -= Dc.length * annots.reduce((n, c) => n + ownOf(c).length + 1, 1)
  if (budget.left < 0) {
    for (const c of annots) tried.push({ q: c.q, i: c.a.i, why: 'unplaced' })
    return
  }
  // (a word TeX set as written, its annotations one link split by TeX's line breaks: over the whole of what is drawn of it)
  if (to.word) {
    placeRanges([{ ds: 0, de: Dc.length - 1, annots: [...annots] }], Dc, lines, edge, band, records, tried)
    return
  }
  const dChars = Dc.map((e) => e.ch)
  const forms = { letters: normed(dChars, LETTER), ink: normed(dChars, INK) }
  const found: { c: Group['annots'][number]; ds: number; de: number }[] = []
  let from = 0
  // (in their order on A: one search, moving forward only, takes each over its own occurrence)
  const sorted = annots.slice().sort((a, b) => a.q - b.q || (a.a.at ?? a.a.i) - (b.a.at ?? b.a.i))
  const formOf = (own: readonly string[]) => {
    const A = normed(own, LETTER)
    return A.s ? { mode: 'letters' as const, A } : { mode: 'ink' as const, A: normed(own, INK) }
  }
  const isLetter = (j: number) => j >= 0 && j < Dc.length && LETTER.test(Dc[j]!.ch)
  const missed: Group['annots'] = []
  // (the member's text: two of its annotations whose characters are the same text are not told apart, and neither is placed)
  // (their own characters, white space aside: "2.1" and "21" are two texts)
  const keyOf = (c: Cand) => normed(ownOf(c), INK).s
  // (the member's text as the drawing sets it: where its words begin and end, and what is drawn between its characters)
  const drawn = to.bare ? drawnText(Dc, lines) : null
  const shared = new Set<string>()
  if (to.bare) {
    const seen = new Set<string>()
    for (const c of sorted) {
      const k = keyOf(c)
      if (seen.has(k)) shared.add(k)
      seen.add(k)
    }
  }
  sorted.forEach((c, n) => {
    const own = ownOf(c),
      { mode, A } = formOf(own)
    const Fm = forms[mode]
    const prev = found.at(-1),
      next = sorted[n + 1]
    const nextS = next && sameTarget(next.a, c.a) ? formOf(ownOf(next)) : null
    // (one search for both: its occurrences as whole words (a letter beside one only where the drawing spaces them apart, or
    // where an annotation of the same target found beside it makes one word of them, a link TeX broke at a hyphen). In an element
    // the first after the one found before it, its order on A; in the member's text, whose translation sets its words in its own
    // order, the only one in all of it, else none: there, where its characters stand twice, which is its own is not known)
    const start = to.bare ? 0 : from
    // (an occurrence's drawn characters, its letters' run with the ink it begins or ends with as its own does)
    const ink = own.filter((ch) => INK.test(ch))
    const first = ink.findIndex((ch) => LETTER.test(ch)),
      last = ink.findLastIndex((ch) => LETTER.test(ch))
    const rangeOf = (x: number) => {
      let ds = Fm.at[x]!,
        de = Fm.at[x + A.s.length - 1]!
      if (mode === 'letters') {
        for (let j = last + 1; j < ink.length && de + 1 < Dc.length && Dc[de + 1]!.ch === ink[j]; j++) de++
        for (let j = first - 1; j >= 0 && ds - 1 >= 0 && Dc[ds - 1]!.ch === ink[j] && ds - 1 >= start; j--) ds--
      }
      return { ds, de }
    }
    // (in the member's text, whose search runs over all of it, an occurrence is its own characters in their order, white space
    // aside: letters and digits alone would find "2.1" in the "21" of "3.21")
    const ownInk = normed(own, INK).s
    const exact = (x: number) => {
      const { ds, de } = rangeOf(x)
      // (nothing else drawn inside it: an element, a crop, a label or a group's text between two of its characters)
      for (let j = ds + 1; j <= de; j++) if (drawn!.item[j]) return false
      return (
        normed(
          Dc.slice(ds, de + 1).map((e) => e.ch),
          INK,
        ).s === ownInk
      )
    }
    const at: number[] = []
    if (A.s && !shared.has(keyOf(c))) {
      let u = Fm.at.findIndex((j) => j >= start)
      if (u < 0) u = Fm.s.length
      for (let x = Fm.s.indexOf(A.s, u); x >= 0; x = Fm.s.indexOf(A.s, x + 1)) {
        const ds = Fm.at[x]!,
          de = Fm.at[x + A.s.length - 1]!
        // (an annotation of the same target found right before it, or starting right after it: TeX's one link split at a line)
        const joinsPrev = !!prev && prev.de === ds - 1 && sameTarget(prev.c.a, c.a)
        const joinsNext = nextS?.mode === 'letters' && Fm.s.startsWith(nextS.A.s, x + A.s.length)
        // (whole words: in the member's text, where Unicode's word boundaries fall in the text as drawn (UAX #29: "3.2.1" one
        // word, 2.1 not at its tail; a Han character beside a Latin word a boundary); inside an element, and where the
        // platform has no segmentation, a letter beside it only where the drawing spaces them apart)
        const r = drawn?.words ? rangeOf(x) : null
        const leftOk = r
          ? drawn!.words!.has(drawn!.off[r.ds]!) || joinsPrev
          : mode !== 'letters' || !isLetter(ds - 1) || spacedApart(Dc[ds - 1]!, Dc[ds]!, lines) || joinsPrev
        const rightOk = r
          ? drawn!.words!.has(drawn!.off[r.de]! + Dc[r.de]!.ch.length) || joinsNext
          : mode !== 'letters' || !isLetter(de + 1) || spacedApart(Dc[de]!, Dc[de + 1]!, lines) || joinsNext
        if (leftOk && rightOk && (!to.bare || exact(x))) {
          at.push(x)
          if (!to.bare || at.length > 1) break
        }
      }
    }
    const s0 = to.bare ? (at.length === 1 ? at[0]! : -1) : (at[0] ?? -1)
    if (s0 < 0) {
      missed.push(c)
      return
    }
    const { ds, de } = rangeOf(s0)
    found.push({ c, ds, de })
    from = de + 1
  })
  // (none of them found: the piece whole where it names one target (`single`) and its annotations are of that one target and one
  // border, each told it by more than the order alone: one annotation over a piece the translation draws in other words, or the
  // annotations TeX split one link into at its line breaks, "Fig-" and "ure 2" under the Chinese for "Figure 2" (2610.22197v1-zh
  // p11); else none)
  const whole =
    !found.length &&
    !!to.single &&
    missed.length > 0 &&
    missed.every((c) => c.tier !== 'order' && sameTarget(c.a, missed[0]!.a) && sameBorder(c.a, missed[0]!.a))
  if (whole) {
    placeRanges([{ ds: 0, de: Dc.length - 1, annots: missed }], Dc, lines, edge, band, records, tried)
    return
  }
  for (const c of missed) tried.push({ q: c.q, i: c.a.i, why: lost })
  const merged: { ds: number; de: number; annots: Group['annots'] }[] = []
  // (in the drawing's order: the member's text's are found wherever the translation sets them, an element's in their order)
  for (const f of to.bare ? [...found].sort((a, b) => a.ds - b.ds) : found) {
    const prev = merged.at(-1)
    if (prev && prev.de + 1 === f.ds && sameTarget(prev.annots[0]!.a, f.c.a) && sameBorder(prev.annots[0]!.a, f.c.a)) {
      prev.de = f.de
      prev.annots.push(f.c)
    } else merged.push({ ds: f.ds, de: f.de, annots: [f.c] })
  }
  placeRanges(merged, Dc, lines, edge, band, records, tried)
}

/**
 * The member's text as the drawing sets it, for the bare tier: for each character searched (`Dc`), whether something else is
 * drawn between it and the one before (`item`: an element, a crop, a label, another group's text), its place in that text
 * (`off`: white space between two characters a space, anything else drawn there U+FFFC), and the places Unicode's word
 * boundaries fall in it (`words`, UAX #29 by the platform's segmentation, breaker/words.ts; null where the platform has none)
 */
function drawnText(Dc: readonly D[], lines: readonly RunLine[]) {
  const draws = (t: Tok) => !!t.crop || (typeof t.s === 'string' && t.s !== '' && !t.space)
  const toks = (li: number, from: number, to?: number) => lines[li]!.line.items.slice(from, to).map((it) => it.t as Tok)
  const item: boolean[] = [],
    off: number[] = []
  let s = ''
  Dc.forEach((b, j) => {
    const a = Dc[j - 1]
    if (a && !(a.li === b.li && a.n === b.n)) {
      const mid =
        a.li === b.li
          ? toks(a.li, a.n + 1, b.n)
          : [
              ...toks(a.li, a.n + 1),
              ...lines.slice(a.li + 1, b.li).flatMap((l) => l.line.items.map((it) => it.t as Tok)),
              ...toks(b.li, 0, b.n),
            ]
      item[j] = mid.some(draws)
      if (item[j]) s += '￼'
      else if (a.li !== b.li || mid.length) s += ' '
    }
    off[j] = s.length
    s += b.ch
  })
  const seg = wordSegmenter('und')
  if (!seg) return { item, off, words: null }
  const words = new Set<number>([0, s.length])
  for (const w of seg.segment(s)) {
    words.add(w.index)
    words.add(w.index + w.segment.length)
  }
  return { item, off, words }
}

/** each range of a piece's drawn characters made a record on each page it is drawn on, its annotations the record's sources */
function placeRanges(
  merged: readonly { ds: number; de: number; annots: Group['annots'] }[],
  Dc: readonly D[],
  lines: readonly RunLine[],
  edge: Edge,
  band: Band,
  records: Placed[],
  tried: Tried[],
) {
  for (const m of merged) {
    // (a range set over two pages, where the lines are a member's on its pages: a record on each, of what each page draws)
    const range = Dc.slice(m.ds, m.de + 1)
    let made = false
    for (const pg of new Set(range.map((e) => lines[e.li]!.line.page))) {
      const r = rangeRecord(
        range.filter((e) => lines[e.li]!.line.page === pg),
        lines,
        edge,
        band,
      )
      if (!r) continue
      made = true
      records.push({
        page: r.page,
        li: r.li,
        x: r.x,
        rec: recordOf(m.annots[0]!.a, r.boxes, r.name),
        sources: { annots: m.annots.map((c) => [c.q, c.a.i]), tier: m.annots[0]!.tier },
      })
    }
    if (!made) for (const c of m.annots) tried.push({ q: c.q, i: c.a.i, why: 'unplaced' })
  }
}

function placeCrop(
  to: Target,
  annots: Group['annots'],
  lines: readonly RunLine[],
  scale: number,
  records: Placed[],
  tried: Tried[],
) {
  // (the crops of the target's piece: its element's, by `k`, or, where the target names none, the label's, whose crop names
  // none either (unit/decor.ts carriedCrop, fit/numbered.ts numberCrop). A word, a space or a control token is no crop,
  // whatever its absent `k` reads as: taken for one, a word beside the label's crop threw here, and the page's lay with it)
  const at: { line: LaidLine; li: number; it: LaidLine['items'][number]; n: number }[] = []
  lines.forEach(({ line }, li) => {
    line.items.forEach((it, n) => {
      const crop = (it.t as Tok).crop
      if (crop !== undefined && crop.k === to.k) at.push({ line, li, it, n })
    })
  })
  for (const c of annots) {
    let first: (typeof at)[number] | null = null
    const box: number[] = []
    for (const x of at) {
      const { line, it } = x,
        r = (it.t as Tok).crop!,
        cr = r.crop
      if (c.q !== r.page || (first && line.page !== first.line.page)) continue
      const sx = it.w / (cr[2]! - cr[0]!)
      const X = (v: number) => it.x! + (v - cr[0]!) * sx,
        Y = (y: number) =>
          line.baseline + (y - r.baseline) * ((line.seg as { scale?: number } | undefined)?.scale ?? scale)
      const drawn = [it.x!, Y(cr[1]!), it.x! + it.w, Y(cr[3]!)]
      const had = box.length
      for (const ar of c.a.boxes?.length ? c.a.boxes : [c.a.rect!]) {
        const b = [
          Math.max(drawn[0]!, X(ar[0]!)),
          Math.max(drawn[1]!, Y(ar[1]!)),
          Math.min(drawn[2]!, X(ar[2]!)),
          Math.min(drawn[3]!, Y(ar[3]!)),
        ]
        if (sound4(b) && b.every(Number.isFinite)) box.push(...b)
      }
      if (box.length > had && !first) first = x
    }
    if (!first) {
      tried.push({ q: c.q, i: c.a.i, why: 'unplaced' })
      continue
    }
    const name = collapse(
      c.a.ov || (annots.length === 1 ? ((at[0]!.it.t as Tok).crop!.text ?? '') : '') || c.a.g2.ch.join(''),
    )
    records.push({
      page: first.line.page,
      li: first.li,
      x: box[0]!,
      rec: recordOf(c.a, box, name),
      sources: { annots: [[c.q, c.a.i]], tier: c.tier },
    })
  }
}

function keptOf(own: NonNullable<Exclude<Target['own'], () => unknown>>, annots: Group['annots'], page: number) {
  const out = { before: [] as number[][], after: [] as number[][], beforeText: '', afterText: '' }
  const ownKeys = new Set(own.map((c) => c.key))
  for (const c of annots) {
    if (c.q !== page) continue
    const g = c.a.g2
    for (const b of c.a.boxes ?? []) {
      let lo = Number.POSITIVE_INFINITY,
        hi = Number.NEGATIVE_INFINITY
      for (const ch of own)
        if (ch.page === page && inside((ch.x0 + ch.x1) / 2, ch.yb, b)) {
          lo = Math.min(lo, ch.x0)
          hi = Math.max(hi, ch.x1)
        }
      if (!(lo < hi)) continue
      let before = '',
        after = ''
      for (let k = 0; k < g.x.length; k++) {
        if (ownKeys.has(`${c.q}|${g.key?.[k]}`) || !inside(g.x[k]!, g.y[k]!, b)) continue
        if (g.x[k]! < lo) before += g.ch[k]
        else if (g.x[k]! > hi) after += g.ch[k]
      }
      if (before && sound([b[0]!, b[1]!, lo, b[3]!])) {
        out.before.push([b[0]!, b[1]!, lo, b[3]!])
        out.beforeText += before
      }
      if (after && sound([hi, b[1]!, b[2]!, b[3]!])) {
        out.after.push([hi, b[1]!, b[2]!, b[3]!])
        out.afterText += after
      }
    }
  }
  return out.before.length || out.after.length ? out : null
}

function placePair(
  to: Target,
  annots: Group['annots'],
  lines: readonly RunLine[],
  edge: Edge,
  band: Band,
  scale: number,
  records: Placed[],
  tried: Tried[],
  budget: { left: number },
) {
  const Dc: D[] = []
  lines.forEach(({ line, runs }, li) => {
    for (const run of runs) {
      if ('crop' in run) continue
      for (const [n, at] of run.items) {
        const t = tokOf(line, n)
        if (t.space || t.crop || typeof t.s !== 'string' || (to.draw !== 'whole' && t.st?.link !== to.pair)) continue
        let o = at
        for (const ch of t.s) {
          Dc.push({ ch, li, run, at: o, end: o + ch.length, n })
          o += ch.length
        }
      }
    }
  })
  // (a group's elements drawn as crops are of its drawing too (their tokens carry the group, breaker/tokens.ts Token.link):
  // each crop's drawn box on its line, as placeCrop draws it, its text the element's; a journal's volume and pages \href set
  // round two numbers, both drawn as A's ink, was a group drawn with nothing of it found, its link dropped)
  const cropsOf: { li: number; n: number; box: number[]; text: string }[] = []
  if (to.draw === 'pair')
    lines.forEach(({ line }, li) => {
      line.items.forEach((it, n) => {
        const t = it.t as Tok
        if (!t.crop || t.link !== to.pair) return
        const r = t.crop,
          cr = r.crop
        const Y = (y: number) =>
          line.baseline + (y - r.baseline) * ((line.seg as { scale?: number } | undefined)?.scale ?? scale)
        const box = [it.x!, Y(cr[1]!), it.x! + it.w, Y(cr[3]!)]
        if (sound4(box) && box.every(Number.isFinite)) cropsOf.push({ li, n, box, text: r.text ?? '' })
      })
    })
  if (annots.some((c) => !sameBorder(c.a, annots[0]!.a))) {
    for (const c of annots) tried.push({ q: c.q, i: c.a.i, why: 'ambiguous' })
    return
  }
  budget.left -= (Dc.length + cropsOf.length) * (annots.length + 1)
  if (budget.left < 0) {
    for (const c of annots) tried.push({ q: c.q, i: c.a.i, why: 'unplaced' })
    return
  }
  const text = Dc.length ? rangeRecord(Dc, lines, edge, band) : null
  const r = cropsOf.length ? withCrops(to.pair, text, cropsOf, lines) : text
  if ((Dc.length && !text) || !r) {
    for (const c of annots) tried.push({ q: c.q, i: c.a.i, why: 'unplaced' })
    return
  }
  const own = to.own as Exclude<Target['own'], () => unknown>
  const kept = to.draw === 'whole' && own ? keptOf(own, annots, r.page) : null
  const boxes = kept ? [...kept.before.flat(), ...r.boxes, ...kept.after.flat()] : r.boxes
  const name = kept ? collapse(`${kept.beforeText} ${r.name} ${kept.afterText}`) : r.name
  records.push({
    page: r.page,
    li: r.li,
    x: r.x,
    rec: recordOf(annots[0]!.a, boxes, name),
    sources: { annots: annots.map((c) => [c.q, c.a.i]), tier: annots[0]!.tier },
  })
}

/** a group's record with its crops: on the page its first item is drawn on (its text's range's, else its first crop's), each line's
 *  box the union of its text's and its crops' there, the lines in their order; its name its items' texts in their order on each
 *  line, a space where the drawing sets one between them */
function withCrops(
  group: unknown,
  text: ReturnType<typeof rangeRecord>,
  crops: readonly { li: number; n: number; box: number[]; text: string }[],
  lines: readonly RunLine[],
) {
  const first = text ? text.lineOf[0]! : crops[0]!.li
  const page = text ? text.page : lines[first]!.line.page
  const byLine = new Map<number, number[]>()
  text?.lineOf.forEach((li, j) => {
    byLine.set(li, text.boxes.slice(4 * j, 4 * j + 4))
  })
  const on = crops.filter((c) => lines[c.li]!.line.page === page)
  for (const c of on) {
    const b = byLine.get(c.li)
    byLine.set(
      c.li,
      b
        ? [
            Math.min(b[0]!, c.box[0]!),
            Math.min(b[1]!, c.box[1]!),
            Math.max(b[2]!, c.box[2]!),
            Math.max(b[3]!, c.box[3]!),
          ]
        : [...c.box],
    )
  }
  const lis = [...byLine.keys()].sort((a, b) => a - b)
  if (!lis.length) return null
  const boxes = lis.flatMap((li) => byLine.get(li)!)
  // (the name: on each line its group's tokens drawn, text and crops, in their order; a space token between two of them a space)
  const cropAt = new Map(on.map((c) => [`${c.li}|${c.n}`, c.text]))
  let name = ''
  for (const li of lis) {
    lines[li]!.line.items.forEach((it, n) => {
      const t = it.t as Tok
      const crop = cropAt.get(`${li}|${n}`)
      if (crop !== undefined) name += crop
      else if (t.space) name += ' '
      else if (!t.crop && typeof t.s === 'string' && t.st?.link === group) name += t.s
    })
    name += ' '
  }
  return { page, li: lis[0]!, x: boxes[0]!, boxes, name: collapse(name) }
}

/**
 * D.links: the records a member's matched annotations make over what is drawn of their pieces: one box a
 * drawn line, in PDF units; `lines` the member's laid lines with their runs (D.display's lineRuns), `edge` a run's edge
 * (D.display's runEdge), `band` a token's band (D.sentences' tokenBand), `scale` the layout's
 */
export function placeUnit({
  groups,
  lines,
  edge,
  band,
  scale,
  budget = { left: WORK_MAX },
}: {
  groups: readonly Group[]
  lines: readonly RunLine[]
  edge: Edge
  band: Band
  scale: number
  budget?: { left: number }
}): { records: Placed[]; tried: Tried[] } {
  const records: Placed[] = [],
    tried: Tried[] = []
  const items = lines.reduce((n, l) => n + l.line.items.length, 0) + 1
  for (const { to, annots } of groups) {
    budget.left -= items * (annots.length + 1)
    if (budget.left < 0) {
      for (const c of annots) tried.push({ q: c.q, i: c.a.i, why: 'unplaced' })
      continue
    }
    if (to.draw === 'crop') placeCrop(to, annots, lines, scale, records, tried)
    else if (to.draw === 'pair' || to.draw === 'whole')
      placePair(to, annots, lines, edge, band, scale, records, tried, budget)
    else placeText(to, annots, lines, edge, band, records, tried, budget)
  }
  return { records, tried }
}
