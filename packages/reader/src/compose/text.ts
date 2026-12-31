// A laid page's text layer (docs/PDF-READER.md §11.11; what is hidden and what is text read by the same groups): arXiv's
// text content of the page in content-stream order, the items under a group that is off dropped and the member's
// laid items put at its first dropped item, so that selection, the browser's find and a screen reader meet one copy of the text,
// in reading order (I8). Built by PDF.js's own TextLayerBuilder (its handling of a drag and of a copy):
//
// - a crop's text is the original's text under its source, moved to where the crop is drawn (a formula's text where its ink is
//   drawn); a crop with none under it carries its own plain text. A crop cut between two glyphs (a URL the typesetter broke
//   over lines) takes, in each part, the characters under that part's source, whatever items PDF.js gave the URL as: its text
//   read once, whole, in order; one none of whose glyphs is read (its element's copy text is empty: an icon) carries none;
// - a run laid along a direction (a figure text the original sets turned) is placed turned, its matrix its direction, where it
//   is drawn (the original's own turned text stays out of the layer: the left's layer has it);
// - a kept item the stream sets between two of one member's dropped items (a display the unit keeps, a float set inside its
//   run) goes inside the member's block, before the first of its lines below it or on its line to its right;
// - between two sources a copy breaks the line where they stand on two lines and gets a space where they stand apart on one;
//   a translated paragraph's lines are joined as one;
// - the page's own items that abut on one baseline at one size are one item, and a layer holds at most TEXT_ITEMS_MAX items
//   (past it a line's neighbours are merged);
// - the layer is the paper's language (`en`), each translated span the target's.
//
// Which group an item is under: PDF.js's text content reports our `/OC /<prop> BDC` as a marked content of tag OC with no name
// (pdf.worker.mjs 6.3.289: its id is an MCID only), and splits its items at every BDC and EMC, so that every item lies in one run
// of one group, and a run is one group's ink, drawn or hidden whole (docs/PDF-READER.md §19.9 "The wrap": a run of ours closes at
// any marked content, so it holds none). So an OC run that holds marked content is the page's own optional content, never ours:
// its items are kept and each run inside it is read on its own (1706.03762v7 pp. 13-15, a figure's own `/OC` around 60 of ours).
// A run of ours is the group its items stand on: each item's middle along its own direction, on its baseline, against a unit's
// elements' and label's ink before its lines (an element lies inside its line), with half a point to spare; exact ownership makes
// them disjoint. Each item, not the run's middle, since a run may span several of its member's lines and its middle stand on none.
// Its items on two units' boxes: no one unit's run, kept whole; between one unit's groups, the one under most of its characters.
// Measured over the 87 corpus papers' 2,328 pages against the name the operator list gives each BDC (2026-11-07): of our 206,794
// runs with text, 205,968 given their group, 793 their unit with another of its groups (a raised mark beside its element's ink),
// 1 another unit, 32 none, none on two units; the 5 runs holding marked content all the page's own. (The add-on naming each run,
// a `/axt:<ord>.<page>.<g> BMC` inside it, would put the name in the text content itself: asked of the prepare.)
import type { Placed } from '@readarxiv/format'
import type { PageViewport, PDFPageProxy } from 'pdfjs-dist'
import type { Kit } from '../pdfjs/kit.ts'
import type { Faces } from './faces.ts'
import type { Box, Ink, Item, Laid, Page } from './page.ts'
import { faceScale } from './paint.ts'

/** PDF.js's text content of a page, and a text item of it */
export type TextContent = Awaited<ReturnType<PDFPageProxy['getTextContent']>>
export type TextItem = Extract<TextContent['items'][number], { str: string }>
type Marked = { type: string; tag?: string | null }
type Entry = TextItem | Marked
const isText = (e: Entry): e is TextItem => typeof (e as TextItem).str === 'string'
const EPS = 0.5
/** the items a page's layer takes at most, a count of text items (layer-proto/textlayer.mjs TEXT_ITEMS_MAX): past it a
 *  line's neighbours are merged (PDF-READER §11.11); a ruling, unmeasured */
export const TEXT_ITEMS_MAX = 2000
/** the paper's language, on the text layer (docs/PDF-READER.md §13) */
const SOURCE_LANG = 'en'
/** how far past a crop's source the middle of a text item of its may stand, PDF units (an item's box is its font's, not its
 *  ink's) */
const PAD = 0.6
/** CJK and other scripts written with no space between words (a line break of a translation adds none) */
const NO_SPACE: readonly [number, number][] = [
  [0x2e80, 0x9fff],
  [0xac00, 0xd7af],
  [0xf900, 0xfaff],
  [0xff00, 0xffef],
  [0x3000, 0x303f],
]
const noSpace = (ch: string) => {
  const c = ch.codePointAt(0) ?? 0
  return NO_SPACE.some(([a, b]) => c >= a && c <= b)
}

/** an item read across as a line: no rotation, skew or mirror, not of a vertical face */
const upright = (it: TextItem, c: TextContent) => {
  const [a, b, cc, d] = it.transform as number[]
  const style = (c.styles as Record<string, { vertical?: boolean }>)[it.fontName]
  return b === 0 && cc === 0 && (a as number) > 0 && (d as number) > 0 && !style?.vertical
}
/** an item's size: the height of its matrix, across its own direction (a turned item's too: [0, s, −s, 0] is of size s) */
const sizeOf = (it: TextItem) => {
  const [a, b, c, d] = it.transform as number[]
  return Math.hypot(c as number, d as number) || Math.hypot(a as number, b as number) || 1
}
/** an item's direction on the page: its matrix's first column, a unit vector */
const dirOf = (it: TextItem): [number, number] => {
  const [a, b] = it.transform as number[]
  const s = Math.hypot(a as number, b as number) || 1
  return [(a as number) / s, (b as number) / s]
}
/** the band of the page's height an index of its boxes is cut in, PDF units */
const BAND = 16
/** where an item stands: the middle of its advance along its own direction, on its baseline (a turned figure word's too) */
function placeOf(it: TextItem): [number, number] {
  const [a, b, , , e, f] = it.transform as number[]
  const s = Math.hypot(a as number, b as number) || 1
  return [(e as number) + ((a as number) / s) * (it.width / 2), (f as number) + ((b as number) / s) * (it.width / 2)]
}
/** the boxes a page's runs stand on, of the members given, indexed once a page by bands of its height: a point asks only the
 *  boxes across its band, in their order (every unit's elements' ink, then its label's, then its lines), so that placing a page's
 *  items is linear in them. The group (member's ord and bit) under a point, or null */
function placesOf(page: number, members: Map<number, Placed>): (x: number, y: number) => [number, number] | null {
  type Box = { x0: number; y0: number; x1: number; y1: number; g: [number, number] }
  const boxes: Box[] = []
  for (const m of members.values())
    for (const [, el] of m.els ?? [])
      for (const i of el.ink) if (i[0] === page) boxes.push({ x0: i[1], y0: i[2], x1: i[3], y1: i[4], g: [m.ord, 2] })
  for (const m of members.values()) {
    const li = m.label?.ink
    if (li && li[0] === page) boxes.push({ x0: li[1], y0: li[2], x1: li[3], y1: li[4], g: [m.ord, 4] })
  }
  for (const m of members.values())
    for (const l of m.lines) if (l[0] === page) boxes.push({ x0: l[2], y0: l[6], x1: l[3], y1: l[5], g: [m.ord, 1] })
  const bands = new Map<number, Box[]>()
  for (const b of boxes)
    for (let k = Math.floor((b.y0 - EPS) / BAND); k <= Math.floor((b.y1 + EPS) / BAND); k++) {
      const at = bands.get(k)
      if (at) at.push(b)
      else bands.set(k, [b])
    }
  return (x, y) => {
    for (const b of bands.get(Math.floor(y / BAND)) ?? [])
      if (x >= b.x0 - EPS && x <= b.x1 + EPS && y >= b.y0 - EPS && y <= b.y1 + EPS) return b.g
    return null
  }
}
/** the group a run of ours is under: of the one unit its items stand on, the group under most of its characters, an element's
 *  or label's before its lines at a tie; null where they stand on none, or on two units' boxes (no one unit's run to drop: kept) */
function groupOf(run: TextItem[], at: (x: number, y: number) => [number, number] | null): [number, number] | null {
  const chars = new Map<number, { g: [number, number]; n: number }>()
  let ord: number | null = null
  for (const it of run) {
    const n = it.str.trim().length
    if (!n) continue
    const g = at(...placeOf(it))
    if (!g) continue
    if (ord === null) ord = g[0]
    else if (g[0] !== ord) return null
    const c = chars.get(g[1]) ?? { g, n: 0 }
    c.n += n
    chars.set(g[1], c)
  }
  let best: { g: [number, number]; n: number } | null = null
  for (const c of chars.values()) if (!best || c.n > best.n || (c.n === best.n && best.g[1] === 1)) best = c
  return best?.g ?? null
}

/** whether an item stands under an ink of the page, PAD to spare: its middle, or, of a crop cut between two glyphs, its line */
const isUnder = (it: TextItem, [, x0, y0, x1, y1]: Ink, cut = 0): boolean => {
  const [cx, y] = placeOf(it),
    cy = y + 0.3 * sizeOf(it)
  return cy >= y0 - PAD && cy <= y1 + PAD && (!!cut || (cx >= x0 - PAD && cx <= x1 + PAD))
}
const holds = ([, x0, y0, x1, y1]: Ink, [, a, b, c, d]: Ink) => a >= x0 && b >= y0 && c <= x1 && d <= y1
/**
 * The items of a crop's source among the dropped items of its member (each item's middle inside the source's ink), moved by
 * the crop's map to where it is drawn: x from the crop's place, the source's baseline on the line's. A part of a crop cut
 * between two glyphs (`cut`: 1 its left edge, 2 its right; a URL the typesetter broke over lines) takes each item's characters
 * whose place stands in it, each at the middle of its share of the item's advance (equal advance across the item: a text item
 * states its advance whole, not its characters'), with no margin at a cut edge: PDF.js may give the whole URL as one item, whose
 * middle stands in one part alone, and every character is then one part's, in order
 */
function movedOf(dropped: Dropped[], src: Ink, k: number, x: number, y: number, cut = 0): TextItem[] {
  const [, x0, , x1, , base] = src
  const lo = x0 - (cut & 1 ? 0 : PAD),
    hi = x1 + (cut & 2 ? 0 : PAD)
  const out: TextItem[] = []
  for (const it of dropped) {
    if (!it.str.trim() || !(it.of === undefined ? isUnder(it, src, cut) : it.of && holds(src, it.of))) continue
    const [a, , , d, e, f] = it.transform as number[]
    let str = it.str,
      left = e as number,
      width = it.width
    if (cut) {
      const chars = Array.from(it.str)
      const step = it.width / chars.length
      const inside = (i: number) => {
        const c = (e as number) + step * (i + 0.5)
        return c >= lo && (cut & 2 ? c < hi : c <= hi)
      }
      const i0 = chars.findIndex((_, i) => inside(i))
      if (i0 < 0) continue
      let i1 = i0 + 1
      while (i1 < chars.length && inside(i1)) i1++
      str = chars.slice(i0, i1).join('')
      left = (e as number) + step * i0
      width = step * (i1 - i0)
      if (!str.trim()) continue
    }
    out.push({
      ...it,
      str,
      transform: [(a as number) * k, 0, 0, (d as number) * k, x + (left - x0) * k, y + ((f as number) - base) * k],
      width: width * k,
      height: it.height * k,
      hasEOL: false,
    })
  }
  return out
}

/** a string's advance in a CSS font at 100 px (a run's face's: Faces.fontOf) at a size (PDF units: the size is in them) */
export type Measure = (s: string, font: string, size: number) => number

/** a laid item's text as the member's laid text on its page counts it (selection.ts rangeBands): a run's string, a crop's copy
 *  text, or one character (U+FFFC, the object replacement character) for a crop that has none, so that every crop stands in
 *  the text it is drawn in */
export const unitsOf = (it: Item): string => it.s || ('src' in it ? '￼' : '')

/**
 * Where a laid item draws its text (paint.ts svgOf), PDF units along its line: the edge before its UTF-16 unit `u`, and its
 * drawn end at `u` its length. A run: its characters' own places `dx` where the typesetter gives them (a run of single
 * characters: compressed punctuation, a justified line's slack), else each advance its face's at its drawn size (faceScale)
 * with its tracking after each character; its end, its last character's place and that character's advance (the typesetter's
 * own rule for what a run draws: lay/extent.ts runFrame). A unit inside a character (a surrogate pair's second) stands at its
 * character's place. A crop: an equal advance across its drawn box, over its text as unitsOf counts it
 */
export function edgeAt(it: Item, u: number, measure: Measure, faces: Pick<Faces, 'fontOf'>): number {
  if ('src' in it) {
    const n = unitsOf(it).length
    return it.x + ((it.src[3] - it.src[1]) * it.k * Math.min(Math.max(u, 0), n)) / n
  }
  const s = it.s
  let v = Math.min(Math.max(u, 0), s.length)
  const low = (k: number) => {
    const c = s.charCodeAt(k)
    return c >= 0xdc00 && c <= 0xdfff
  }
  if (v > 0 && v < s.length && low(v)) v--
  const font = faces.fontOf(it.face),
    size = it.size * faceScale(it.face),
    track = it.track ?? 0
  const before = s.slice(0, v)
  const cps = [...before].length
  if (it.dx?.length) {
    const at = it.dx[cps]
    if (v < s.length && at !== undefined) return it.x + at
    const chars = [...s]
    const last = Math.min(chars.length, it.dx.length) - 1
    return it.x + (it.dx[last] as number) + measure(chars.slice(last).join(''), font, size) + track
  }
  return it.x + measure(before, font, size) + track * cps
}

/** which characters of a member's laid text on the page a text item's (span's) characters are: from its UTF-16 unit `at`, `n`
 *  of them, member `ord`'s units from `from`, `len` of them (a crop's original text moved where it is drawn holds other
 *  characters than the crop's copy text: one stands for the other, in proportion) */
export type Owner = [at: number, n: number, ord: number, from: number, len: number]

/** an item a member's laid text takes the place of; `of`, where its page's reader knows it, the ink it is of, a formula's or a label's as
 *  the part states it (null: none, a word), which a crop takes whole: one PDF.js tells is told by where it stands (isUnder) */
type Dropped = TextItem & { of?: Ink | null }
/** a page's text in its reading order: an entry that is kept, or the items of a run that member `ord`'s laid text takes the place of.
 *  `held`, where its page's reader knows an entry to be held inside a member's text: whose, and which of its lines it stands before */
export type Held = { ord: number; before(l: { y: number; x0: number; x1: number }): boolean }
export type Piece = { kind: 'kept'; e: Entry; held?: Held | undefined } | { kind: 'run'; ord: number; items: Dropped[] }

/** the text content of a laid page: A's, its runs under a group that is off dropped, each member's laid items in their place
 *  (laidOver's) */
export function laidText(
  content: TextContent,
  page: Page,
  members: Map<number, Placed>,
  faces: Faces,
  measure: Measure,
): ReturnType<typeof laidOver> & { dropped: number } {
  const laid = new Map(page.members.flatMap((m) => (m.state === 'laid' && m.off ? [[m.ord, m] as const] : [])))
  const { stream, dropped } = streamOf(content, page, laid, members)
  return { dropped, ...laidOver(content, stream, page, laid, faces, measure) }
}

/** A's stream, its runs read: each entry kept, or a run dropped (`dropped`, their items counted) under one member's group that is off */
function streamOf(
  content: TextContent,
  page: Page,
  laid: ReadonlyMap<number, Laid>,
  members: Map<number, Placed>,
): { stream: Piece[]; dropped: number } {
  const here = new Map([...members].filter(([ord]) => laid.has(ord)))
  const at = placesOf(page.page, here)
  // (an element that states a copy text of nothing, an icon's: what PDF.js reads there, by the glyph's code, is no text)
  const isUnread = (m: Placed | undefined, it: TextItem) =>
    m?.els?.some(([, el]) => el.copy === '' && el.ink.some((i) => i[0] === page.page && isUnder(it, i)))
  const stream: Piece[] = []
  const entries = content.items as Entry[]
  let dropped = 0
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i] as Entry
    // (rotated and vertical text, an axis label turned a quarter, is left out of the layer: the left's layer has it,
    // PDF-READER §11.11, "Not in v1")
    if (isText(e) && !upright(e, content)) continue
    if (isText(e) || e.type !== 'beginMarkedContentProps' || e.tag !== 'OC') {
      stream.push({ kind: 'kept', e })
      continue
    }
    // (the run's items, to the next marked content: its EMC for a run of ours; any other, the page's own, kept, the items and runs
    // inside it read in turn)
    let j = i + 1
    const run: TextItem[] = []
    for (; j < entries.length && isText(entries[j] as Entry); j++) run.push(entries[j] as TextItem)
    const ours = (entries[j] as Marked | undefined)?.type === 'endMarkedContent'
    const g = ours ? groupOf(run, at) : null
    const m = g ? laid.get(g[0]) : undefined
    if (m && g && m.off & g[1]) {
      dropped += run.length
      stream.push({ kind: 'run', ord: m.ord, items: run.filter((it) => !isUnread(here.get(m.ord), it)) })
      i = j
      continue
    }
    stream.push({ kind: 'kept', e })
  }
  return { stream, dropped }
}

/** the text content of a page's `stream`, each `laid` member's items in the place of its runs, in the faces of `content`;
 *  `translated` the indices (among its text items) of the translation's items, which carry the target's language; `owners`,
 *  for each text item, the characters of a member's laid text on the page it holds (none for the page's own: kept); `scales`,
 *  for each text item, the scale across its span's text is laid at (a translated one's: its width over its text's advance by
 *  `measure`; none for the page's own, PDF.js's); `classes`, a translated run's face's class for its span (its weight, style and
 *  small capitals as drawn); `text`, what its layer's spans hold of the Page, for the selection's paint (textLayerOf,
 *  layerText) */
export function laidOver(
  content: Omit<TextContent, 'items'>,
  stream: readonly Piece[],
  page: Page,
  laid: ReadonlyMap<number, Laid>,
  faces: Faces,
  measure: Measure,
): {
  content: TextContent
  inserted: number
  translated: number[]
  owners: (Owner[] | null)[]
  scales: (number | null)[]
  classes: (string | null)[]
  text: Omit<LayerText, 'spans'>
} {
  const styles: Record<string, { fontFamily: string; ascent: number; descent: number; vertical: boolean }> = {
    ...(content.styles as Record<string, { fontFamily: string; ascent: number; descent: number; vertical: boolean }>),
  }
  /** each translated font name's face: the CSS font its runs are measured in (Faces.fontOf) and the class they are drawn in */
  const measured: Record<string, { font: string; cls: string | null }> = {}
  // ---- each member's block: its lines' items, a crop's the original's text under its source moved, else its own text
  const droppedOf = new Map<number, Dropped[]>()
  const firstAt = new Map<number, number>(),
    lastAt = new Map<number, number>()
  stream.forEach((p, i) => {
    if (p.kind !== 'run') return
    droppedOf.set(p.ord, [...(droppedOf.get(p.ord) ?? []), ...p.items])
    if (!firstAt.has(p.ord)) firstAt.set(p.ord, i)
    lastAt.set(p.ord, i)
  })
  /** the translation's items (the target's language), and each block's items by its member (its source: a translated item,
   *  or the original's text a crop moved there) */
  const translatedSet = new Set<TextItem>()
  const src = new Map<TextItem, number>()
  /** the characters of its member's laid text each item holds (laidText's `owners`); and a translated item's space's advance
   *  where a copy's space is added after it (its face's at its drawn size, as its own characters are measured) */
  const own: Own = { owners: new Map(), space: new Map() }
  /** the parts of a crop cut between two glyphs (a URL broken over lines) that open at the cut, and those that end at it */
  const cutOpens = new Set<TextItem>(),
    cutEnds = new Set<TextItem>()
  type Line = { y: number; x0: number; x1: number; items: TextItem[] }
  const linesOf = (m: Laid): Line[] => {
    const out: Line[] = []
    /** the member's laid text on the page so far (unitsOf), each item's place in it */
    let at = 0
    for (const [y, x0, x1, items] of m.lines) {
      const xs: TextItem[] = []
      items.forEach((it: Item) => {
        const from = at
        at += unitsOf(it).length
        // (a part of a crop cut between two glyphs, a URL broken over lines: the parts' text read as one, no space where the
        // line breaks between them)
        const cut = 'src' in it ? (it.cut ?? 0) : 0
        const mark = (t: TextItem) => {
          if (cut & 1) cutOpens.add(t)
          if (cut & 2) cutEnds.add(t)
        }
        if ('src' in it) {
          const moved = it.src[0] === page.page ? movedOf(droppedOf.get(m.ord) ?? [], it.src, it.k, it.x, y, cut) : []
          if (moved.length) {
            // (the crop's characters shared among its moved items in proportion to theirs, in order)
            const len = unitsOf(it).length
            const all = moved.reduce((n, t) => n + t.str.length, 0) || 1
            let c = 0
            for (const t of moved) {
              src.set(t, m.ord)
              mark(t)
              const a = from + Math.floor((len * c) / all)
              c += t.str.length
              own.owners.set(t, [[0, t.str.length, m.ord, a, Math.max(1, from + Math.ceil((len * c) / all) - a)]])
            }
            xs.push(...moved)
            return
          }
        }
        if (!it.s) return
        const face = 'face' in it ? it.face : null
        const size = 'size' in it ? it.size : it.k * (it.src[4] - it.src[2] || 1)
        const family = face ? faces.familyOf(face) : 'sans-serif'
        const font = `axt-${face ?? 'crop'}`
        styles[font] ??= { fontFamily: family, ascent: 0.8, descent: -0.2, vertical: false }
        // (the face a run is measured in, its weight, style and small capitals as its class draws it; a crop's own text in the
        // generic face its span is laid out in)
        measured[font] ??= {
          font: face ? faces.fontOf(face) : `100px ${family}`,
          cls: face ? faces.classOf(face) : null,
        }
        // (a run's span as wide as the run is drawn (paint.ts svgOf, edgeAt): from its first character's place to its last
        // one's end, its characters' own places where the typesetter gives them (compressed punctuation, a justified line's
        // slack), else its face at its size with its size correction and its tracking after each character, as the layout
        // measured it (docs/PDF-READER.md §18.48); the span's text scaled to it by the same measure (laidText's `scales`)
        const width = edgeAt(it, it.s.length, measure, faces) - it.x
        // (a run set along a direction, a figure text the original sets turned: its matrix turned with it, at its place along its
        // line from the line's origin, so that PDF.js's layer turns its span as it is drawn, selected and copied there)
        const dir = 'dir' in it ? it.dir : undefined
        const t: TextItem = {
          str: it.s,
          dir: 'ltr',
          transform: dir
            ? [
                size * dir[0],
                size * dir[1],
                -size * dir[1],
                size * dir[0],
                x0 + (it.x - x0) * dir[0],
                y + (it.x - x0) * dir[1],
              ]
            : [size, 0, 0, size, it.x, y],
          width,
          height: size,
          fontName: font,
          hasEOL: false,
        }
        translatedSet.add(t)
        mark(t)
        src.set(t, m.ord)
        // (a run set along a direction is the layer's own boxes' to paint, selection.ts: none of its member's laid text)
        if (!dir) own.owners.set(t, [[0, it.s.length, m.ord, from, it.s.length]])
        if (face) own.space.set(t, () => measure(' ', faces.fontOf(face), size * faceScale(face)))
        xs.push(t)
      })
      if (xs.length) out.push({ y, x0, x1, items: xs })
    }
    // (a translated paragraph's lines joined as one: a space at a line's end between two words of a script that spaces them;
    // none inside a crop cut over the two lines, read as one)
    for (let i = 0; i + 1 < out.length; i++) {
      const a = (out[i] as Line).items.at(-1) as TextItem,
        b = (out[i + 1] as Line).items[0] as TextItem
      if (cutEnds.has(a) && cutOpens.has(b)) continue
      const ca = a.str.at(-1) ?? '',
        cb = b.str[0] ?? ''
      if (!/\s/.test(ca) && !/\s/.test(cb) && ca !== '-' && !noSpace(ca) && !noSpace(cb))
        (out[i] as Line).items[(out[i] as Line).items.length - 1] = withStr(a, `${a.str} `, translatedSet, src, own)
    }
    return out
  }
  // ---- a kept item between two of one member's dropped items: inside its block, before the first of its lines below it or on
  // its line to its right (in its column: the line's slot across)
  const into = new Map<number, Map<number, TextItem[]>>() // ord → line index → kept items before it
  const after = new Map<number, TextItem[]>() // ord → kept items after its block
  const moved = new Set<number>() // stream indices taken into a block
  const blocks = new Map<number, Line[]>()
  for (const ord of firstAt.keys()) {
    const m = laid.get(ord) as Laid
    const ls = linesOf(m)
    blocks.set(ord, ls)
    const a = firstAt.get(ord) as number,
      b = lastAt.get(ord) as number
    for (let i = a + 1; i < b; i++) {
      const p = stream[i] as Piece
      if (p.kind !== 'kept' || !isText(p.e) || moved.has(i) || (p.held && p.held.ord !== ord)) continue
      const it = p.e
      const [, , , , e, f] = it.transform as number[]
      const sz = sizeOf(it)
      const li = ls.findIndex(
        p.held?.before ??
          ((l) =>
            (l.y < (f as number) - 0.5 * sz && (e as number) >= l.x0 - EPS && (e as number) <= l.x1 + EPS) ||
            (Math.abs(l.y - (f as number)) <= 0.5 * sz && l.x0 >= (e as number) - EPS)),
      )
      moved.add(i)
      if (li < 0) after.set(ord, [...(after.get(ord) ?? []), it])
      else {
        const at = into.get(ord) ?? new Map<number, TextItem[]>()
        at.set(li, [...(at.get(li) ?? []), it])
        into.set(ord, at)
      }
    }
  }
  // ---- the content in the stream's order, each member's block at its first dropped item
  const out: Entry[] = []
  let inserted = 0
  const put = new Set<number>()
  const putBlock = (ord: number) => {
    if (put.has(ord)) return
    put.add(ord)
    const ls = blocks.get(ord) ?? linesOf(laid.get(ord) as Laid)
    const at = into.get(ord)
    ls.forEach((l, i) => {
      for (const k of at?.get(i) ?? []) out.push(k)
      for (const t of l.items) {
        out.push(t)
        inserted++
      }
    })
    for (const k of after.get(ord) ?? []) out.push(k)
  }
  stream.forEach((p, i) => {
    if (p.kind === 'kept') {
      if (!moved.has(i)) out.push(p.e)
      return
    }
    if (firstAt.get(p.ord) === i) putBlock(p.ord)
  })
  // (a member none of whose runs was found in the content: its items at the end, so that its words are read)
  for (const ord of laid.keys()) if (!put.has(ord)) putBlock(ord)
  // ---- the breaks between sources, the page's own pieces merged, the cap
  const texts = breaks(out, translatedSet, src, own)
  const merged = merge(texts, translatedSet, src, TEXT_ITEMS_MAX, own)
  const { translated, owners, scales, classes } = spansOf(merged, translatedSet, own, measured, measure)
  return {
    content: { ...content, items: merged as TextContent['items'], styles: styles as TextContent['styles'] },
    inserted,
    translated,
    owners,
    scales,
    classes,
    text: { page, owners, edge: (it, u) => edgeAt(it, u, measure, faces) },
  }
}

/** each text item of a laid page's content, as its span is made: whether it is the translation's (its index among the text items
 *  in `translated`), the characters of a member's laid text it holds, its scale across and its face's class (laidText's) */
function spansOf(
  merged: Entry[],
  translatedSet: Set<TextItem>,
  own: Own,
  measured: Record<string, { font: string; cls: string | null }>,
  measure: Measure,
): { translated: number[]; owners: (Owner[] | null)[]; scales: (number | null)[]; classes: (string | null)[] } {
  const translated: number[] = []
  const owners: (Owner[] | null)[] = []
  const scales: (number | null)[] = []
  const classes: (string | null)[] = []
  let k = 0
  for (const e of merged) {
    if (!isText(e)) continue
    if (translatedSet.has(e)) translated.push(k)
    owners.push(own.owners.get(e) ?? null)
    // (a translated span's scale across: its width over its text's advance in its face at its size (the span's font size is its
    // matrix's height), by the measure its width is made of, laid out in the text rendering the drawing is: never PDF.js's own
    // canvas measure, made in a text rendering of its own, which a system that lays a web font out on whole-pixel advances
    // there sets apart from the span's; docs/PDF-READER.md §11.11)
    const face = translatedSet.has(e) ? measured[e.fontName] : undefined
    const natural = face ? measure(e.str, face.font, Math.hypot(e.transform[2] ?? 0, e.transform[3] ?? 0)) : 0
    scales.push(natural > 0 && e.str.trim() ? e.width / natural : null)
    // (and its span laid out in the face its run is drawn in: the class's weight, style and small capitals, beside the family
    // PDF.js gives it)
    classes.push(face?.cls ?? null)
    k++
  }
  return { translated, owners, scales, classes }
}

/** what laidText knows of its items as it makes them anew: the characters of a member's laid text each holds, and a translated
 *  item's space's advance */
type Own = { owners: Map<TextItem, Owner[]>; space: Map<TextItem, () => number> }
/** an item with another text or line end (its translation's mark, its source and its characters carried); a space added after
 *  a translated item widens it by the space's advance, so that PDF.js, scaling the span's text to its width, leaves its
 *  characters where they are drawn */
function withStr(
  it: TextItem,
  str: string,
  translated: Set<TextItem>,
  src: Map<TextItem, number>,
  own: Own,
  hasEOL = it.hasEOL,
): TextItem {
  const space = own.space.get(it)
  const wider = space !== undefined && str.length > it.str.length && /^\s+$/.test(str.slice(it.str.length))
  const t = { ...it, str, hasEOL, width: wider ? it.width + space() * (str.length - it.str.length) : it.width }
  if (translated.has(it)) translated.add(t)
  const s = src.get(it)
  if (s !== undefined) src.set(t, s)
  const o = own.owners.get(it)
  if (o) own.owners.set(t, o)
  if (space !== undefined) own.space.set(t, space)
  return t
}
/** between two sources (the original's and a translation's), a line's end where they stand on two lines, a space where they
 *  stand apart on one; within a source its own (PDF.js's hasEOL; a translated paragraph's lines joined as one). Read in the
 *  first's own direction (a turned figure word's: else two quarter-turned labels whose origins share a page y read as one
 *  line, no space between): the second across it off its baseline is another line, along it past its advance (its
 *  `width`, along its direction) apart on one; two of different directions stand on two lines */
function breaks(entries: Entry[], translated: Set<TextItem>, src: Map<TextItem, number>, own: Own): Entry[] {
  const out = entries.slice()
  let prev = -1
  for (let i = 0; i < out.length; i++) {
    const e = out[i] as Entry
    if (!isText(e) || !e.str) continue
    if (prev >= 0) {
      const a = out[prev] as TextItem
      if ((src.get(a) ?? -1) !== (src.get(e) ?? -1) && !a.hasEOL) {
        const [, , , , ae, af] = a.transform as number[]
        const [, , , , be, bf] = e.transform as number[]
        const sz = Math.max(sizeOf(a), sizeOf(e))
        const [ux, uy] = dirOf(a),
          [vx, vy] = dirOf(e)
        const dx = (be as number) - (ae as number),
          dy = (bf as number) - (af as number)
        const along = dx * ux + dy * uy,
          across = dy * ux - dx * uy
        if (Math.abs(ux * vy - uy * vx) > 0.01 || ux * vx + uy * vy < 0 || Math.abs(across) > 0.5 * sz)
          out[prev] = withStr(a, a.str, translated, src, own, true)
        else if (along - a.width > 0.15 * sz && !/\s$/.test(a.str) && !/^\s/.test(e.str))
          out[prev] = withStr(a, `${a.str} `, translated, src, own)
      }
    }
    prev = i
  }
  return out
}
/** the page's own items that abut on one baseline at one size made one (a run PDF.js reads in pieces where its font changes);
 *  past `max` items, a line's neighbours merged whatever their gap */
function merge(
  entries: Entry[],
  translated: Set<TextItem>,
  src: Map<TextItem, number>,
  max: number,
  own: Own,
): Entry[] {
  const join = (list: Entry[], loose: boolean): Entry[] => {
    const out: Entry[] = []
    for (const e of list) {
      const a = out.at(-1)
      if (
        a &&
        isText(a) &&
        isText(e) &&
        !a.hasEOL &&
        a.str &&
        e.str &&
        (src.get(a) ?? -1) === (src.get(e) ?? -1) &&
        translated.has(a) === translated.has(e)
      ) {
        const [aa, ab, , ad, ae, af] = a.transform as number[]
        const [ba, bb, , bd, be, bf] = e.transform as number[]
        const sz = sizeOf(a)
        const one =
          ab === 0 &&
          bb === 0 &&
          Math.abs((af as number) - (bf as number)) <= 0.05 * sz &&
          Math.abs((ad as number) - (bd as number)) <= 0.01 * sz &&
          Math.abs((aa as number) - (ba as number)) <= 0.01 * Math.abs((aa as number) || 1)
        const gap = (be as number) - ((ae as number) + a.width)
        if (one && (loose || (!src.has(a) && gap >= -0.1 * sz && gap <= 0.15 * sz))) {
          const sep = gap > 0.08 * sz && !/\s$/.test(a.str) && !/^\s/.test(e.str) ? ' ' : ''
          const t: TextItem = {
            ...a,
            str: a.str + sep + e.str,
            width: Math.max(a.width, (be as number) + e.width - (ae as number)),
            hasEOL: e.hasEOL,
          }
          if (translated.has(a)) translated.add(t)
          const s0 = src.get(a)
          if (s0 !== undefined) src.set(t, s0)
          // (the two items' characters, the second's after the first's and the space between)
          const oa = own.owners.get(a) ?? [],
            oe = own.owners.get(e) ?? []
          const shift = a.str.length + sep.length
          if (oa.length || oe.length)
            own.owners.set(t, [...oa, ...oe.map(([at, n, ord, from, len]): Owner => [at + shift, n, ord, from, len])])
          out[out.length - 1] = t
          continue
        }
      }
      out.push(e)
    }
    return out
  }
  let out = join(entries, false)
  const count = (l: Entry[]) => l.reduce((n, e) => n + (isText(e) ? 1 : 0), 0)
  if (count(out) > max) out = join(out, true)
  if (count(out) > max) {
    let k = 0
    out = out.filter((e) => !isText(e) || ++k <= max)
  }
  return out
}

/** a canvas measure of a string in a family at a size (PDF units: the size is in them), laid out in `rendering` (the overlay's
 *  text rendering, the one the drawing and the text layer are laid out in: text-rendering.ts renderingOf) where the canvas is told
 *  one (CanvasRenderingContext2D.textRendering); a canvas that cannot be told lays it out in its own (docs/PDF-READER.md §11.11) */
export function canvasMeasure(rendering: () => CanvasTextRendering = () => 'auto'): Measure {
  const ctx = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D
  return (s, font, size) => {
    if ('textRendering' in ctx) ctx.textRendering = rendering()
    ctx.font = font
    return (ctx.measureText(s).width / 100) * size
  }
}

/** the text layers made, each one's release: PDF.js's builder keeps a layer in its registry of selection listeners until it is
 *  cancelled */
const cancels = new WeakMap<HTMLElement, () => void>()
/** a text layer let go (its drawing gone): out of PDF.js's registry */
export function releaseText(root: HTMLElement): void {
  for (const div of root.querySelectorAll<HTMLElement>('.textLayer')) {
    const f = cancels.get(div)
    cancels.delete(div)
    try {
      f?.()
    } catch {
      /* PDF.js's own */
    }
  }
}

/** what a laid page's text layer holds, for the selection's paint (selection.ts): the Page it was made of, its spans (one a text
 *  item, in order: PDF.js's own text mapping), the characters of a member's laid text each holds (laidText's `owners`), and
 *  where a laid item draws its text (edgeAt over the reader's measure and faces) */
export type LayerText = {
  page: Page
  spans: readonly HTMLElement[]
  owners: readonly (Owner[] | null)[]
  edge: (it: Item, u: number) => number
  /** where a box of that Page is on its file's page, for a Page that is laid as its reader sees it (a glance's: glyphs.ts `onFile`) */
  onto?: (box: Box) => Box
}
const layerTexts = new WeakMap<HTMLElement, LayerText>()
/** a laid page's text layer's text (textLayerOf's), or undefined for any other element */
export const layerText = (layer: Element): LayerText | undefined => layerTexts.get(layer as HTMLElement)

/** what laidText says of a laid page's spans for its text layer (textLayerOf) */
export type SpansOf = Partial<Pick<ReturnType<typeof laidText>, 'translated' | 'text' | 'scales' | 'classes'>>
/** the text layer of a laid page (PDF.js's TextLayerBuilder over the content laidText made): the paper's language on the layer,
 *  and of its spans (laidText's): the target's on each translated span (`translated`, indices among the text items); `text`, what
 *  its spans hold of the Page (layerText); `scales`, the scale across each span's text is laid at where laidText gives one (a
 *  translated span's, in place of the one PDF.js's own canvas measure gives it); `classes`, a translated run's span's face class */
export async function textLayerOf(
  kit: Pick<Kit, 'viewer'>,
  content: TextContent,
  vp: PageViewport,
  lang: string,
  { translated = [], text, scales = [], classes = [] }: SpansOf = {},
): Promise<HTMLElement> {
  let divs: HTMLElement[] | null = null
  // (the builder's text mapping is its highlighter's: the spans, one a text item, in order)
  const highlighter = {
    setTextMapping(d: HTMLElement[]) {
      divs = d
    },
    enable() {},
    disable() {},
  }
  const pdfPage = {
    streamTextContent: () =>
      new ReadableStream({
        start(c) {
          c.enqueue(content)
          c.close()
        },
      }),
  }
  const Builder = kit.viewer.TextLayerBuilder as unknown as new (o: {
    pdfPage: unknown
    highlighter: unknown
  }) => { div: HTMLElement; render(o: { viewport: PageViewport }): Promise<void>; cancel(): void }
  const builder = new Builder({ pdfPage, highlighter })
  try {
    await builder.render({ viewport: vp })
  } catch (e) {
    builder.cancel()
    throw e
  }
  const div = builder.div
  div.lang = SOURCE_LANG
  // (no Tab stop of its own, as PDF.js gives a page's layer: the right pane's Tab order stays the links')
  div.removeAttribute('tabindex')
  // (an upright page in the overlay's frame: never the slot's box, which PDF.js floors to whole CSS px)
  if (!(vp.rotation % 180)) div.setAttribute('data-axt-frame', '')
  const spans = divs as HTMLElement[] | null
  if (lang && spans) for (const i of translated) if (spans[i]) spans[i].lang = lang
  // (PDF.js's text layer lays a span out at its --scale-x, pdf_viewer.css)
  if (spans) {
    scales.forEach((k, i) => {
      if (k !== null && spans[i]) spans[i].style.setProperty('--scale-x', String(k))
    })
    classes.forEach((c, i) => {
      if (c && spans[i]) spans[i].classList.add(c)
    })
  }
  if (text && spans) layerTexts.set(div, { ...text, spans })
  cancels.set(div, () => builder.cancel())
  return div
}

/** a page's text content with its marked content (its OC runs), as PDF.js gives it */
export const textContentOf = (p: PDFPageProxy): Promise<TextContent> => p.getTextContent({ includeMarkedContent: true })
