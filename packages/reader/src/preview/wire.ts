// The previews made over a reader (link previews, phase 1): what the preview layer reads, from what the reader holds. A chunk of
// its own, imported once the composer is made (never on the first paint's path). Nothing new is fetched from anywhere but our
// own storage: a target's page part, which the reader fetches anyway on reaching that page, asked at the pointer's first entry
// on a link to it (the dwell is its head start; a reader who never hovers costs nothing), and kept
// for the session as every part is.
//
// - Targets: the head's (preview/targets.ts), read anew with each head.
// - A link's bracket: on the left and on a right page not laid, by its box in its page's part (Link.owner: one owner's one
//   element, the numbers of one \cite); on a laid right page, Page.links' owner and piece; the line its box stands on, for a
//   superscript's foot.
// - A citation's card: the cited paper the citation file ties to the reference's unit (phase 2: docs/PDF-READER.md §20.8), else
//   the reference's own text (preview/reference-text.ts) of the member the target names, with what its entry links to on A
//   (its page's part's links, preview/entry-links.ts), nothing fetched for them. The file (preview/cites.ts) is asked
//   beside the reference page's part, at the first entry on a citation of the session; a card waits for it at most
//   CITE_WAIT_MS from the entry once the part is in hand, then shows the reference's text, never swapped while it stands.
// - An arXiv address in the reference list: the card of its reference's cited paper, where the address's id is
//   that paper's arXiv id; nothing else (its click opens it as any link out).
// - A crop: preview/crop.ts over the composer's lay and region, and arXiv's drawing of a region: the left's own canvas where it
//   is drawn at the crop's scale or finer, else a fresh drawing of the region by PDF.js on the original's document.
// - Labels (S-R-33): the accessible names of a crop and of its kept panel and sheet, from the member's label as A prints it.
import { type Head, headNumberOf, type Part, type Placed, type Target, type Unit } from '@readarxiv/format'
import { R } from '@readarxiv/ui'
import type { Composer } from '../compose/composer.ts'
import type { Box } from '../compose/page.ts'
import type { Panes, Side } from '../panes/panes.ts'
import type { Clock } from '../stack/clock.ts'
import { PDF_TO_CSS } from '../stack/stack.ts'
import { arxivIdOf, type Cite, decodedAddress } from '@readarxiv/format/cites'
import { cardOf, metaOf, SEARCH_URL } from './card.ts'
import { cropContent } from './crop.ts'
import { entryLinks } from './entry-links.ts'
import { createKeep } from './keep.ts'
import { CARD_W, CROP_PAD, EDGE_PX } from './place.ts'
import { type Bracket, createPreviews, type PreviewContent, type PreviewLink, type Previews } from './previews.ts'
import { memberOf, queryOf, referenceText } from './reference-text.ts'
import { createSheet } from './sheet.ts'
import { targetsOf } from './targets.ts'
import { previewWords } from './words.ts'

export { citesFileOf } from './cites.ts'

/** the longest a card waits for the citation file once its reference's part is in hand, from the pointer's entry, ms [start]:
 *  past it the card is the reference's own text, and the next show of the link uses the file */
export const CITE_WAIT_MS = 400

export interface WireOptions {
  root: HTMLElement
  panes: Panes
  clock: Clock
  composer(): Composer | null
  head(): Head | null
  part(n: number): Promise<Part | null>
  units(): readonly Unit[] | null
  /** the citation file's entries by reference unit, once a session (null: none named, not readable, or failed; absent: no
   *  reader of the file, every card the reference's own text) */
  cites?(): Promise<ReadonlyMap<string, Cite> | null>
  /** the address of the host's reader of an arXiv paper (absent: arXiv's abstract page) */
  paperAddress?(arxivId: string): string
  jump(o: {
    side: Side
    dest: string | unknown[]
    keyboard: boolean
    origin: { side: Side; page: number; box: [number, number, number, number] } | null
  }): void
  open(url: string): void
}

/** a destination's key (JSON of PDF.js's dest) read back to what the reader's one jump is given: a name, or an explicit array */
const destValue = (key: string): string | unknown[] => {
  try {
    const d = JSON.parse(key)
    if (typeof d === 'string' || Array.isArray(d)) return d
  } catch {
    /* as written */
  }
  return key
}
const overlap = (a: { left: number; top: number; right: number; bottom: number }, b: typeof a) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))

/** a member's label as A prints it, a target's name (S-R-33); `fallback` where it states none */
export function labelOf(t: Target, m: Placed | null, unit: Unit | null, fallback: string): string {
  const num = m?.label?.num?.[0]?.replace(/^[[(]|[\])]$/g, '').trim()
  const P = R.preview
  switch (t[1]) {
    case 'float': {
      const type = m?.label?.float
      if (num && type === 'figure') return P.figure(num)
      if (num && type === 'table') return P.table(num)
      const own = [m?.label?.name?.[0], m?.label?.num?.[0]].filter(Boolean).join(' ').trim()
      return own || fallback
    }
    case 'heading': {
      const n = headNumberOf(m?.label)
      if (n) return P.section(n)
      const title = unit ? plainText(unit).slice(0, 40) : ''
      return title || fallback
    }
    case 'footnote':
      return num ? P.note(num) : fallback
    case 'reference':
      return num ? P.reference(num) : fallback
    default:
      return /^\(?[\w.-]+\)?$/.test(fallback) ? P.equation(fallback.replace(/^\(|\)$/g, '')) : fallback
  }
}
/** what an address names as arXiv's abstract or PDF page (`/abs/<…>`, `/pdf/<…>`, a closing slash and `.pdf` off), read as the
 *  citation rule reads an address (format's one reading: its escapes decoded once, none where one is malformed anywhere in it);
 *  null where it is no page of arXiv's. The one reading of such an address, for what previews and for the id it names */
function arxivPageOf(url: string): string | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (!/^(www\.|export\.)?arxiv\.org$/i.test(u.hostname)) return null
  const path = decodedAddress(url) === null ? null : decodedAddress(u.pathname)
  if (path === null) return null
  const page = path.replace(/\/$/, '').replace(/\.pdf$/i, '')
  for (const at of ['/abs/', '/pdf/']) if (page.startsWith(at) && page.length > at.length) return page.slice(at.length)
  return null
}
/** whether an address is arXiv's abstract or PDF page of a paper of that id (any version): the page's id, by the one reading of an
 *  arXiv id (arXiv's grammar, a version dropped, an old-style id's subject class dropped as the cite's is: `math.AG/0211159` is
 *  `math/0211159`), equal to the cite's */
export function namesArxiv(url: string, id: string): boolean {
  const page = arxivPageOf(url)
  return page !== null && arxivIdOf(page) === id
}
/** an address arXiv's abstract or PDF page, of some paper: what a link out must be to preview */
const isArxivPage = (url: string): boolean => arxivPageOf(url) !== null
const sameUrl = (a: string, b: string): boolean => {
  try {
    return new URL(a).href === new URL(b).href
  } catch {
    return a === b
  }
}

/** a unit's text pieces, white space collapsed (a heading's title for its name) */
function plainText(u: Unit): string {
  const walk = (ps: Unit['content']): string =>
    ps.map((p) => (p.t === 'text' ? p.s : p.t === 'span' ? walk(p.content) : '')).join('')
  return walk(u.content).replace(/\s+/g, ' ').trim()
}

export function wirePreviews(o: WireOptions): Previews {
  const { panes } = o
  let held: { head: Head | null; map: ReadonlyMap<string, Target> } = { head: null, map: new Map() }
  const targets = () => {
    const h = o.head()
    if (held.head !== h) held = { head: h, map: targetsOf(h) }
    return held.map
  }
  let unitMap: { list: readonly Unit[] | null; by: Map<string, Unit> } = { list: null, by: new Map() }
  const unitOf = (id: string): Unit | null => {
    const list = o.units()
    if (unitMap.list !== list) unitMap = { list, by: new Map((list ?? []).map((u) => [u.id, u])) }
    return unitMap.by.get(id) ?? null
  }
  const memberAt = async (t: Target): Promise<{ part: Part | null; m: Placed | null }> => {
    const part = await o.part(t[2]).catch(() => null)
    const m = part?.flows.flat().find((x) => x.ord === t[3]) ?? null
    return { part, m }
  }
  /** the queries of the cards made (the sheet's search, where SEARCH_URL is set) */
  const queries = new Map<string, string>()

  // ---------------------------------------------------------------- a box of a page on the screen
  const screenOf = (side: Side, page: number, b: Box) => {
    const el = panes.pageElement(side, page)
    const r = el ? panes.boxOf(side, page, b) : null
    if (!el || !r) return null
    const p = el.getBoundingClientRect()
    const left = p.left + el.clientLeft + r.left,
      top = p.top + el.clientTop + r.top
    return { left, top, right: left + r.width, bottom: top + r.height }
  }

  // ---------------------------------------------------------------- a link's bracket
  async function bracket(l: PreviewLink): Promise<Bracket> {
    const none: Bracket = { key: null, boxes: [], foot: null }
    // (a link out is its own)
    if (l.url !== undefined) return none
    const at = l.el.dataset.axtAt
    if (l.side === 'right' && at !== undefined) {
      const page = o.composer()?.laid(l.page) ?? null
      const own = page?.links[Number(at)]
      if (!page || !own) return none
      const [box, , owner, , piece] = own
      const same = piece
        ? page.links.filter((x) => x[2] === owner && x[4] === piece && 'dest' in x[1]).map((x) => x[0])
        : [box]
      // (the laid line its box stands on: its foot under a raised citation, the line's size under its baseline)
      const m = page.members.find((x) => x.ord === owner)
      const line = m?.lines.find(
        ([y, x0, x1]) => x0 <= box[2] && x1 >= box[0] && Math.abs(y - (box[1] + box[3]) / 2) < 12,
      )
      const size = m?.fit?.size ?? 10
      return {
        key: piece ? `r:${l.page}:${owner}:${piece}` : null,
        boxes: same,
        foot: line ? line[0] - 0.25 * size : null,
      }
    }
    // (PDF.js's own anchor: its annotation in its page's part, by the box it is drawn over)
    const part = await o.part(l.page).catch(() => null)
    if (!part?.links?.length) return none
    const here = part.links.filter((x) => (x.page ?? part.page) === l.page && 'dest' in x.to)
    const r = l.el.getBoundingClientRect()
    const a = { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
    let best: (typeof here)[number] | null = null,
      most = 0
    for (const x of here) {
      const s = screenOf(l.side, l.page, x.box as Box)
      const v = s ? overlap(a, s) : 0
      if (v > most) {
        most = v
        best = x
      }
    }
    if (!best) return none
    const owner = best.owner
    const same =
      owner && owner[1] !== ''
        ? here.filter((x) => x.owner?.[0] === owner[0] && x.owner[1] === owner[1]).map((x) => x.box as Box)
        : [best.box as Box]
    const m = owner ? (part.flows.flat().find((x) => x.ord === owner[0]) ?? null) : null
    const mid = (best.box[1] + best.box[3]) / 2
    const line = m?.lines.find((x) => x[0] === l.page && x[6] <= mid && x[5] >= mid)
    return {
      key: owner && owner[1] !== '' ? `${l.side}:${l.page}:${owner[0]}:${owner[1]}` : null,
      boxes: same,
      foot: line ? line[6] : null,
    }
  }

  // ---------------------------------------------------------------- arXiv's drawing of a region
  async function original(n: number, box: Box, scale: number, signal: AbortSignal): Promise<HTMLElement | null> {
    const frame = panes.frameOf('left', n)
    if (frame?.turn) return null
    const dpr = globalThis.devicePixelRatio || 1
    const w = (box[2] - box[0]) * PDF_TO_CSS * scale,
      h = (box[3] - box[1]) * PDF_TO_CSS * scale
    if (!(w > 0 && h > 0)) return null
    const el = document.createElement('div')
    el.className = 'axt-pv-region'
    const out = document.createElement('canvas')
    out.width = Math.max(1, Math.round(w * dpr))
    out.height = Math.max(1, Math.round(h * dpr))
    el.append(out)
    // (the left's own canvas, where it is drawn at the crop's scale or finer: a copy, no second drawing)
    const div = panes.pageElement('left', n)
    const canvas = div?.querySelector<HTMLCanvasElement>('.canvasWrapper canvas') ?? null
    const r = panes.boxOf('left', n, box)
    if (frame && canvas?.width && div?.getAttribute('data-loaded') === 'true' && r && frame.width > 0) {
      // (its device pixels a PDF unit against the crop's)
      const d = canvas.width / frame.width
      if (d * (frame.width / frame.w) >= scale * PDF_TO_CSS * dpr * 0.999) {
        out
          .getContext('2d')
          ?.drawImage(canvas, r.left * d, r.top * d, r.width * d, r.height * d, 0, 0, out.width, out.height)
        return el
      }
    }
    const doc = panes.doc
    if (!doc) return null
    const page = await doc.getPage(n).catch(() => null)
    if (!page || signal.aborted) return null
    const vp = page.getViewport({ scale: scale * PDF_TO_CSS * dpr })
    const [ax, ay] = vp.convertToViewportPoint(box[0], box[3]) as [number, number],
      [bx, by] = vp.convertToViewportPoint(box[2], box[1]) as [number, number]
    const x0 = Math.min(ax, bx),
      y0 = Math.min(ay, by)
    const ctx = out.getContext('2d', { alpha: false })
    if (!ctx) return null
    const task = page.render({
      canvas: out,
      canvasContext: ctx,
      viewport: vp,
      transform: [1, 0, 0, 1, -x0, -y0],
      annotationMode: 0,
    } as Parameters<typeof page.render>[0])
    const stop = () => task.cancel()
    signal.addEventListener('abort', stop, { once: true })
    try {
      await task.promise
    } catch {
      return null
    } finally {
      signal.removeEventListener('abort', stop)
    }
    return signal.aborted ? null : el
  }

  // ---------------------------------------------------------------- the citation file, in time
  /** the file's entries where they are in hand by CITE_WAIT_MS after `from` (the pointer's entry), else null: the card that
   *  shows then is the reference's own text, and stands */
  const citesIn = (file: Promise<ReadonlyMap<string, Cite> | null>, from: number) =>
    new Promise<ReadonlyMap<string, Cite> | null>((resolve) => {
      const timer = o.clock.later(() => resolve(null), Math.max(0, from + CITE_WAIT_MS - o.clock.now()))
      file.then(
        (m) => {
          o.clock.clear(timer)
          resolve(m)
        },
        () => {
          o.clock.clear(timer)
          resolve(null)
        },
      )
    })
  /** the member that owns a link out on its page: on a laid right page by Page.links' owner, else the owner of the link the
   *  pointer is on among its page's part's links of its address (by the box it is drawn over where the address stands twice);
   *  null where that link has none (a link no member owns is the page's, never a reference's) */
  async function ownerOf(l: PreviewLink & { url: string }): Promise<{ part: Part; m: Placed } | null> {
    const part = await o.part(l.page).catch(() => null)
    if (!part) return null
    const at = l.el.dataset.axtAt
    let ord: number | null = null
    if (l.side === 'right' && at !== undefined) ord = o.composer()?.laid(l.page)?.links[Number(at)]?.[2] ?? null
    else {
      const here = (part.links ?? []).filter(
        (x) => (x.page ?? part.page) === l.page && 'url' in x.to && sameUrl(x.to.url, l.url),
      )
      let best = here.length === 1 ? here[0] : undefined
      if (here.length > 1) {
        const r = l.el.getBoundingClientRect()
        const a = { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
        let most = 0
        for (const x of here) {
          const sb = screenOf(l.side, l.page, x.box as Box)
          const v = sb ? overlap(a, sb) : 0
          if (v > most) {
            most = v
            best = x
          }
        }
      }
      ord = best?.owner?.[0] ?? null
    }
    const m = ord === null ? null : (part.flows.flat().find((x) => x.ord === ord) ?? null)
    return m ? { part, m } : null
  }

  // ---------------------------------------------------------------- what a preview shows
  async function content(x: {
    link: PreviewLink
    target: Target
    sheet: boolean
    max: { width: number; height: number }
    signal: AbortSignal
  }): Promise<PreviewContent | null> {
    const { target: t } = x
    const fallback = x.link.el.getAttribute('aria-label') ?? ''
    const from = o.clock.now()
    // (an arXiv address: its reference's card, the file asked once the link's owner is a reference's member)
    if (x.link.url !== undefined) return paperCard({ ...x, link: { ...x.link, url: x.link.url } }, from)
    // (a citation's file asked at the entry, beside its reference's part)
    const file = t[1] === 'reference' ? (o.cites?.() ?? null) : null
    const { part, m } = await memberAt(t)
    if (x.signal.aborted) return null
    const unit = m && typeof m.text === 'string' ? unitOf(m.text) : null
    const label = labelOf(t, m, unit, fallback || R.linkName.internal)
    if (t[1] === 'reference') {
      if (!part || !unit || !memberOf(part, unit.id)) return null
      const ref = referenceText(unit, part)
      if (!ref?.text) return null
      const cite = file ? ((await citesIn(file, from))?.get(unit.id) ?? null) : null
      if (x.signal.aborted) return null
      const query = queryOf(ref.text, ref.label)
      queries.set(t[0], query)
      const meta = cite ? metaOf(cite, o.paperAddress) : null
      const c = cardOf({
        text: ref.text,
        // (what its entry links to on A, at its words: the member its text is read from, on its page's part)
        links: entryLinks(ref.text, ref.at, memberOf(part, unit.id) as Placed, part),
        search: SEARCH_URL ? SEARCH_URL(query) : null,
        meta,
        sheet: x.sheet,
        words: previewWords(),
        open: o.open,
      })
      return { el: c.el, kind: 'card', label, described: c.described, fit: c.fit, ...(meta ? { href: meta.href } : {}) }
    }
    return cropContent(
      t,
      {
        side: x.link.side,
        max: x.sheet ? x.max : { width: x.max.width - 2 * CROP_PAD, height: x.max.height - 2 * CROP_PAD },
        sheet: x.sheet,
        signal: x.signal,
      },
      {
        scale: () => panes.scale,
        composer: () => o.composer(),
        part: (n) => o.part(n),
        original,
        words: previewWords,
        label: () => label,
      },
    )
  }

  /** an arXiv address in the reference list: its reference's cited paper's card, where the paper's arXiv id is the address's;
   *  the citation file asked only for a link a reference's member owns (an address elsewhere in the paper asks nothing) */
  async function paperCard(
    x: { link: PreviewLink & { url: string }; target: Target; sheet: boolean; signal: AbortSignal },
    from: number,
  ): Promise<PreviewContent | null> {
    if (!o.cites) return null
    const own = await ownerOf(x.link)
    const unit = own && typeof own.m.text === 'string' ? unitOf(own.m.text) : null
    if (x.signal.aborted || !own || !unit || (unit.kind !== 'reference' && unit.kind !== 'inkreferences')) return null
    const map = await citesIn(o.cites(), from)
    if (x.signal.aborted) return null
    const cite = map?.get(unit.id) ?? null
    if (!cite?.arxiv || !namesArxiv(x.link.url, cite.arxiv)) return null
    const meta = metaOf(cite, o.paperAddress)
    const c = cardOf({ text: '', search: null, meta, sheet: x.sheet, words: previewWords(), open: o.open })
    const label = labelOf(x.target, own.m, unit, R.linkName.internal)
    return { el: c.el, kind: 'card', label, described: c.described, fit: c.fit, href: meta.href }
  }

  const jump = (j: {
    side: Side
    dest: string
    keyboard: boolean
    origin: { side: Side; page: number; box: [number, number, number, number] } | null
  }) => o.jump({ ...j, dest: destValue(j.dest) })
  const hoverless = globalThis.matchMedia?.('(hover: none)') ?? null
  return createPreviews({
    root: o.root,
    panes: {
      containerOf: (s) => panes.containerOf(s),
      pageElement: (s, n) => panes.pageElement(s, n),
      boxOf: (s, n, r) => panes.boxOf(s, n, r),
      on: (type, f) => panes.on(type, f),
    },
    targets,
    bracket,
    content,
    clock: o.clock,
    words: previewWords,
    jump,
    open: o.open,
    // (the sheet where the device has no hover, or where the pane shown is narrower than the
    // card with its margins; the popover everywhere else, at any window width)
    narrow: () => {
      if (hoverless?.matches) return true
      const side: Side = panes.display === 'original' ? 'left' : 'right'
      const w = panes.containerOf(side).clientWidth
      return w > 0 && w < CARD_W + 2 * EDGE_PX
    },
    keep: createKeep({ clock: o.clock, words: previewWords }),
    // (an arXiv address: its reference's card where the citation file ties that paper to it; the content decides)
    outTarget: (url) => (isArxivPage(url) ? [url, 'reference', 0, -1, [0, 0, 0, 0]] : null),
    sheet: createSheet({
      root: o.root,
      words: previewWords,
      content,
      jump,
      open: o.open,
      search: (t) => {
        const q = queries.get(t[0])
        return SEARCH_URL && q ? SEARCH_URL(q) : null
      },
    }),
  })
}
