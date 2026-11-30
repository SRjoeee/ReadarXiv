// A crop: a figure, a table, a display, a section's head and first lines, a note, cut from that pane's own page (PDF-READER
// §20.7). Its region (PDF units on A) is the head's target box, and on a laid right page that box widened by the
// drawn extent of every member laid there whose lines on A stand inside it (a float's translated caption, its figure texts, a
// note: what the translation draws, never only the original's box). The left's crop is arXiv's drawing (the left's own canvas
// where it is drawn, else a fresh drawing of the region); the right's is in one language, as the reader would see that place on
// arriving there now: where every page the target stands on is laid (the composer's `lay`, as a page coming near is laid,
// however far), the laid pages' drawing (its `region`, which reads the page's drawing wherever it stands: in view, parked off
// the view, or drawn for the read where it is not, and draws the box anew at a scale past that drawing's pixels); where any of
// them is not (its translation not arrived), the original whole, as the left cuts it. Decided once a crop, never swapped while
// it is open (a kept panel's redraws included). A section's window runs on to the next page and fades at its foot (the one
// fade); a figure, a table or a display never fades. Its two parts are joined as one column would hold them (the seam): each
// holds its lines whole as the pane draws them, and the part after stands under the part before at the distance TeX keeps
// between those two lines in one column. Drawn at the page's own scale, widened past the card up to the pane less its
// margins, smaller where it would not fit; on the page's own paper (it is a cut of the page), dimmed as the page is. Null where
// it cannot be drawn: no preview, the jump stays (never a doubtful one).
import type { Part, Placed, Target } from '@readarxiv/format'
import type { Box, Page } from '../compose/page.ts'
import type { Side } from '../panes/panes.ts'
import { PDF_TO_CSS } from '../stack/stack.ts'
import type { PreviewContent, PreviewWords } from './previews.ts'

/** the sheet's crop: up to this much of the page's own scale, at most this share of the window's height [approved, P5
 *  app.js:915] */
export const SHEET_SCALE = 1.7
export const SHEET_CROP_H = 0.52
/** how far past a target's box a member's line on A may stand and still be inside it, PDF units: the format's grid */
const GRID = 0.01

export interface Region {
  page: number
  box: Box
  next?: [number, Box]
  /** a section's window that runs on: the white between its two parts, PDF units (none: they touch) */
  seam?: number
  fade: boolean
}

type ALine = Placed['lines'][number]
/** where a line stands, as its target's box is stated (docs/PDF-READER.md §20.3): across, TeX's measure for it where the box's
 *  across is a measure (a heading's window, a display: a line's ink may overhang it, a W at its left), else its ink (a float, a
 *  reference, a note: their boxes are their ink's); and its baseline. Its fonts' box is no measure of it here: the head states a
 *  float's box by its ink, and a caption's last line with no descender has its baseline on the box's foot and its fonts' box
 *  past it (read by its fonts' box, such a caption is left out of its crop) */
const placeOf = (l: ALine, measured: boolean): Box => (measured ? [l[7], l[4], l[8], l[4]] : [l[2], l[4], l[3], l[4]])
const inside = (a: Box, b: Box) =>
  a[0] >= b[0] - GRID && a[1] >= b[1] - GRID && a[2] <= b[2] + GRID && a[3] <= b[3] + GRID
const union = (a: Box, b: Box): Box => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
]

/** what a region reads of page n: its laid Page where the crop is drawn from the laid pages (null: drawn as the original) and
 *  its part */
export type RegionPage = (n: number) => { laid: Page | null; part: Part | null }

/** a line at a seam as its pane draws it: its baseline, its member, the member's lowest (highest) baseline of A in the part,
 *  and the baselines its member draws in the part (a laid member's own lines there; A's where it is drawn as the original) */
type Edge = { y: number; m: Placed; a: number; ys: number[] }

/** one part of a region (page n, box `box`) as its pane draws it: widened on a laid page by the extent of each member laid
 *  there whose every line on A on that page stands inside it; at its seam (`seam`: its foot for the part before, its head for the
 *  part after), out to what the lines of each member standing in it draw there, each by its own: on a laid page each laid
 *  line of the member in the part's across (not past its far edge) by its extent (`Laid.lineExtents`), never the member's
 *  one box, which spans both columns where it goes on in the next on the same page; else the fonts' box of each of its lines of
 *  A standing inside it. With the line so drawn standing lowest in it (its head's: highest) */
function partOf(
  n: number,
  box: Box,
  measured: boolean,
  at: RegionPage,
  seam: 'foot' | 'head' | null,
): { box: Box; edge: Edge | null; low: number; drawnFoot: number } {
  const { laid, part } = at(n)
  let b: Box = [...box] as Box
  const placed = new Map<number, Placed>()
  for (const flow of part?.flows ?? []) for (const m of flow) placed.set(m.ord, m)
  const laidOf = new Map((laid?.members ?? []).map((m) => [m.ord, m]))
  if (laid)
    for (const m of laid.members) {
      const p = placed.get(m.ord)
      if (m.state !== 'laid' || !m.extent || !p) continue
      const ls = p.lines.filter((l) => l[0] === n)
      if (ls.length && ls.every((l) => inside(placeOf(l, measured), box))) b = union(b, m.extent)
    }
  // (`low`: the lowest baseline of A standing in it; `drawnFoot`: the foot of the lowest line drawn there)
  let low = Number.POSITIVE_INFINITY,
    drawnFoot = Number.POSITIVE_INFINITY
  if (!seam) return { box: b, edge: null, low, drawnFoot }
  const foot = seam === 'foot'
  const beyond = (y: number) => (foot ? y > box[3] + GRID : y < box[1] - GRID)
  let edge: Edge | null = null
  for (const m of placed.values()) {
    const ls = m.lines.filter((l) => l[0] === n && inside(placeOf(l, measured), box))
    if (!ls.length) continue
    const a = foot ? Math.min(...ls.map((l) => l[4])) : Math.max(...ls.map((l) => l[4]))
    low = Math.min(low, ...ls.map((l) => l[4]))
    const lm = laidOf.get(m.ord)
    // (what the member draws at the seam: a laid member its own lines in the part, each by its extent; else A's lines)
    const drawn: [number, number][] =
      lm?.state === 'laid' && lm.lineExtents
        ? lm.lines.flatMap(([y, x0, x1], i): [number, number][] => {
            const e = lm.lineExtents?.[i]
            return e && x1 > box[0] && x0 < box[2] && !beyond(y) ? [[y, foot ? e[1] : e[3]]] : []
          })
        : ls.map((l): [number, number] => [l[4], foot ? l[6] : l[5]])
    for (const [y, e] of drawn) {
      if (foot) b[1] = Math.min(b[1], e)
      else b[3] = Math.max(b[3], e)
      drawnFoot = Math.min(drawnFoot, e)
      if (!edge || (foot ? y < edge.y : y > edge.y)) edge = { y, m, a, ys: drawn.map(([q]) => q) }
    }
  }
  return { box: b, edge, low, drawnFoot }
}

/** a member's own pitch in a part as its pane draws it: the least distance between two of its baselines there, null where it
 *  draws one line or none */
const pitchOf = (ys: number[]): number | null => {
  const s = [...ys].sort((p, q) => q - p)
  let d: number | null = null
  for (let i = 1; i < s.length; i++)
    if (s[i - 1]! - s[i]! > GRID) d = Math.min(d ?? Number.POSITIVE_INFINITY, s[i - 1]! - s[i]!)
  return d
}

/**
 * A target's region as its crop draws it: its box on A (and the next page's for a heading that runs on), widened on a laid page
 * by the extent of each member laid there whose every line on A on that page stands inside the box (`at`: each page's
 * committed Page where the crop is drawn from the laid pages, and its part). A heading's window that runs on is joined as one
 * column (docs/PDF-READER.md §20.7, the seam): its part before holds its lines down to what they draw, its part after from
 * what its first lines draw, and between them the white that leaves the line after the seam under the line before it at the
 * distance one column of that pane would set between them, less what the two parts hold under and over those two baselines,
 * never under nothing. The member going
 * on: its own pitch as the pane draws it (a laid member's lines on either side of the seam, else its lead on A). A new
 * paragraph: the separation where the member before ends (Room.sep, else its lead), from its last baseline on A, since the
 * next member's first line stands where A sets it on either pane (the typesetter lays a member from its own first line)
 */
export function regionOf(t: Target, at: RegionPage): Region {
  const [, kind, page, , box] = t
  const measured = kind === 'heading' || kind === 'display'
  const runs = t.length === 7
  const before = partOf(page, box, measured, at, runs ? 'foot' : null)
  if (!runs) return { page, box: before.box, fade: kind === 'heading' }
  const after = partOf(t[5], t[6], measured, at, 'head')
  let seam = 0
  const L = before.edge,
    F = after.edge
  if (L && F) {
    const head = after.box[3] - F.y
    const going = F.m.ord === L.m.ord
    // (the member going on, whose translation left its last slot of A at the part's foot empty (a shorter translation, laid on
    // over the break): that slot is its own original, erased, and one column holds no blank line there; the part ends at the
    // foot of its lowest drawn line)
    if (going && L.a <= before.low + GRID && L.y > L.a + GRID && before.drawnFoot > before.box[1])
      before.box[1] = before.drawnFoot
    seam = going
      ? (pitchOf(L.ys) ?? pitchOf(F.ys) ?? L.m.lead) - (L.y - before.box[1]) - head
      : (L.m.room.sep ?? L.m.lead) - (L.a - before.box[1]) - head
    seam = Math.max(0, seam)
  }
  return { page, box: before.box, next: [t[5], after.box], seam, fade: true }
}

/** what a crop reads of the reader */
export interface CropDeps {
  /** the panes' scale now (the zoom: CSS px a CSS px of the page at scale 1) */
  scale(): number
  composer(): {
    lay(n: number, signal: AbortSignal): Promise<Page | null>
    region(n: number, box: Box, scale: number, signal: AbortSignal): Promise<HTMLElement | null>
    generation(): number
    laid(n: number): Page | null
    muted(n: number): boolean
  } | null
  part(n: number): Promise<Part | null>
  /** arXiv's drawing of a region of page n at a scale (the left's own canvas, else a fresh drawing); null where none can be had */
  original(n: number, box: Box, scale: number, signal: AbortSignal): Promise<HTMLElement | null>
  words(): PreviewWords
  /** the target's label (S-R-33), its crop's name */
  label(t: Target): string
}

/** a crop's content for a target on a pane: kept by a click or Enter where it is a preview, a plain cut in the sheet. `due`: the
 *  moment the preview is shown (the dwell's end; none: at once) */
export async function cropContent(
  t: Target,
  o: {
    side: Side
    max: { width: number; height: number }
    sheet: boolean
    signal: AbortSignal
    due?: Promise<unknown> | null
  },
  d: CropDeps,
): Promise<PreviewContent | null> {
  // (each page the target stands on: its part on either pane, whose lines tell a seam; on the right laid where it can be, as a
  // page coming near is laid, its region read once it is (the extents are its lay's). One language, never later for a page
  // being laid: where every page is laid now, the laid pages' drawing; else the original whole is made beside the lays, and
  // the moment the card is shown takes the translation where every page is laid and its drawing made by then, else the
  // original. The lays go on until the card goes, so that the next hover finds their pages laid)
  const pages = [...new Set([t[2], ...(t.length === 7 ? [t[5]] : [])])]
  const c = o.side === 'right' ? d.composer() : null
  const gen = c?.generation()
  const parts = Promise.all(pages.map(async (n) => [n, await d.part(n).catch(() => null)] as const))
  const lays = new AbortController()
  const stop = () => lays.abort()
  o.signal.addEventListener('abort', stop, { once: true })
  const laid = new Map<number, Page>()
  const all = new Promise<boolean>((done) => {
    if (!c) return done(false)
    for (const n of pages)
      void c
        .lay(n, lays.signal)
        .catch(() => null)
        .then((p) => (p ? laid.set(n, p).size === pages.length && done(true) : done(false)))
  })
  const part = new Map(await parts)
  const made = async (by: typeof c) => (o.signal.aborted ? null : cropOf(t, o, d, by, laid, part, gen))
  if (!c || pages.every((n) => c.laid(n) && !c.muted(n))) {
    const content = await made((await all) ? c : null)
    stop()
    return content
  }
  const original = made(null)
  const got: { decided?: boolean; translated?: PreviewContent | null } = {}
  void all.then(async (ok) => {
    if (ok && !got.decided) got.translated = await made(c)
  })
  await Promise.race([o.due, new Promise((go) => o.signal.addEventListener('abort', go, { once: true }))])
  got.decided = true
  const content = got.translated ?? (await original)
  if (!content) stop()
  return content && { ...content, dispose: stop }
}

/** the crop of a target drawn from the laid pages (`laidBy`: the composer, its pages `laid`) or as the original (none) */
async function cropOf(
  t: Target,
  o: { max: { width: number; height: number }; sheet: boolean; signal: AbortSignal },
  d: CropDeps,
  laidBy: ReturnType<CropDeps['composer']>,
  laid: ReadonlyMap<number, Page>,
  part: ReadonlyMap<number, Part | null>,
  gen: number | undefined,
): Promise<PreviewContent | null> {
  const r = regionOf(t, (n) => ({ laid: (laidBy && laid.get(n)) ?? null, part: part.get(n) ?? null }))
  const segs: [number, Box][] = [[r.page, r.box], ...(r.next ? [r.next] : [])]
  const seam = r.seam ?? 0
  const w = Math.max(...segs.map(([, b]) => b[2] - b[0])),
    h = segs.reduce((a, [, b]) => a + (b[3] - b[1]), 0) + seam
  if (!(w > 0 && h > 0)) return null
  const k = PDF_TO_CSS
  const own = d.scale() * (o.sheet ? SHEET_SCALE : 1)
  const fit = Math.min(own, o.max.width / (w * k), o.max.height / (h * k))
  if (!(fit > 0)) return null
  // (one CSS px of the page round each segment at the crop's scale: its drawing's antialiased edge, where a line's last pixel
  // falls (a descender drawn to the band's foot), as a page's own crops keep theirs (paint.ts); the scale made to hold it)
  const edge = 1 / (k * fit)
  const scale = Math.min(own, o.max.width / ((w + 2 * edge) * k), o.max.height / ((h + 2 * edge * segs.length) * k))
  const pad = 1 / (k * scale)
  for (const sg of segs) sg[1] = [sg[1][0] - pad, sg[1][1] - pad, sg[1][2] + pad, sg[1][3] + pad]
  // (the seam's white less the pixel each part holds round it at the seam: the crop's own ground between the two parts, CSS px
  // at a scale, less what the part before's box gained in being rounded up to a whole pixel, so that the two lines at the seam
  // stand at their distance; never under nothing)
  const white = Math.max(0, seam - 2 * pad)
  const gap = (at: number) => {
    const h = (segs[0]![1][3] - segs[0]![1][1]) * k * at
    return white > 0 ? Math.max(0, white * k * at - (Math.ceil(h) - h)) : 0
  }
  const label = d.label(t)
  /** the crop at scale `at` from the same segments: null where any of it cannot be drawn */
  const drawAt = async (at: number, signal: AbortSignal): Promise<HTMLElement | null> => {
    // (drawn as it was: from the laid pages of its generation, each laid again where it was let go since (a row stated again
    // otherwise, the keep's bound), as a page coming near is; another generation's never)
    if (laidBy && laidBy.generation() !== gen) return null
    const drawn = await Promise.all(
      segs.map(([p, b]) =>
        laidBy
          ? laidBy
              .lay(p, signal)
              .then((l) => (l ? laidBy.region(p, b, at, signal) : null))
              .catch(() => null)
          : d.original(p, b, at, signal),
      ),
    )
    if (signal.aborted || drawn.some((x) => !x)) return null
    const crop = document.createElement('div')
    crop.className = 'axt-pv-crop'
    crop.setAttribute('role', 'img')
    crop.setAttribute('aria-label', label)
    if (r.fade) crop.dataset.axtFade = ''
    drawn.forEach((el, i) => {
      const [, b] = segs[i]!
      const seg = el as HTMLElement
      seg.classList.add('axt-pv-seg')
      seg.style.width = `${Math.ceil((b[2] - b[0]) * k * at)}px`
      seg.style.height = `${Math.ceil((b[3] - b[1]) * k * at)}px`
      if (i > 0 && gap(at)) seg.style.marginTop = `${gap(at)}px`
      crop.append(seg)
    })
    return crop
  }
  const crop = await drawAt(scale, o.signal)
  if (!crop) return null
  if (o.sheet) {
    const paper = document.createElement('div')
    paper.className = 'axt-pv-paper'
    paper.append(crop)
    return { el: paper, kind: 'crop', label, described: crop }
  }
  const keep = document.createElement('button')
  keep.type = 'button'
  keep.className = 'axt-pv-keep'
  keep.setAttribute('aria-label', d.words().keep(label))
  keep.append(crop)
  // (kept, it zooms by itself (preview/keep.ts): its image's size at a scale, its segments rounded up as drawAt rounds them, and
  // the white at its seam)
  const across = Math.max(...segs.map(([, b]) => b[2] - b[0])) * k,
    down = segs.map(([, b]) => (b[3] - b[1]) * k)
  return {
    el: keep,
    kind: 'crop',
    label,
    described: crop,
    zoom: {
      scale,
      extent: { width: across, height: down.reduce((a, x) => a + x, 0) + white * k },
      segs: segs.length,
      size: (at) => ({
        width: Math.ceil(across * at),
        height: down.reduce((a, x) => a + Math.ceil(x * at), 0) + gap(at),
      }),
      draw: drawAt,
    },
  }
}
