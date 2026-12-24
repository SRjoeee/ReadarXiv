// The glance (prototype, behind Host.glance, off where the host gives none): while a cold open waits for its layer, the right
// pane's first pages show arXiv's page with its blocks laid again in the translation, as the final page will be, so that the
// reader reads a page and not a blank. Each of the first GLANCE_PAGES pages, once the right pane has drawn it, is read off its
// own text (read.ts), its blocks sent to the host's glance (our server, never a third party from the browser), laid by the
// reader's own typesetter, and drawn in an overlay of its slot: each laid block's lines covered in white, its translation drawn,
// its formulas cut from the page's drawing. Before it is drawn it checks itself (badOf): a block whose lines would fall on
// another block's, or over ink of the page that still shows (a figure's words translated over its drawing), stays the
// original's.
//
// A page's glance is its slot's cover (stack.ts `coverOf`), and the stack alone says when it comes, stands and goes: made in
// the task arXiv's page's pixels are in the slot, it stands whatever draws the page under it, gives way, fading, to its final
// page in place under it or to arXiv's page where the layer leaves the page as it is, and comes back whole where that page
// is taken back. This module reads and lays each page once an opening of the original (a page of the original opened again
// is read again from that opening's own text), and draws it when the stack asks. A failure of any of it leaves arXiv's page,
// told nothing.
//
// Every character of a glance is drawn in its own face from the first frame it is seen in, and no face of it changes while it
// stands: a page is drawn only once its lay waits for no face (the typesetter lays no unit before every face of its runs is
// ready, B.cover; a slice is ready only once it is in the document, served.ts `addIn`), and a glance asks no face after that.
//
// A reader has one ask of its glance on its way at a time: of the pages read and waiting for their turn, the one in view
// first, then the others in their order (no ask on its way is given up for a page in view read after it left). A page
// refused is asked once more at the time the host says (a refusal's `afterMs`), one whose ask failed with nothing said (the
// network's failure, no answer in ASK_MS) a second later; given up if that fails too, where the host says no time at all
// (`afterMs` null: refused for good), or a time longer than an answer is waited for (over ASK_MS): arXiv's page stays. An
// answer that leaves units out is an answer: those units are not asked again in the visit, their blocks stay arXiv's, and
// a page may so have a few blocks of its glance, or none. An ask of the opening before, on its way when the original is
// opened again, keeps the one place until it is answered or its ASK_MS are over (a host that gives it up with its signal):
// a page of the new opening with units to ask waits behind it, and has no glance where its final page comes first.
// Everything a glance does in time hangs on one signal (`gone`): `dispose` gives up the ask on its way and ends the wait
// to ask again, no clock of it left, and nothing of it is asked, laid or drawn from then on.
//
// What became of each page is told as it happens (`note`, where the reader gives one: its record of the visit, read off the
// page as the probe's moments): a step's name and its counts, never a word of the page. `p<n>.in1`, `.out1` (its slot come
// into view and gone from it, the first three times); `.px.view` or `.px.near` (its pixels in the slot, the page begun), or
// `.skip.cap`, `.skip.nodoc`, `.skip.unwanted` (drawn and not begun: past GLANCE_PAGES, no original, the glance wanted no
// more); `.read.b<blocks>.u<units>` or `.read.none`; `.ask.held` (every unit answered already), `.ask.gone` (not asked: the
// glance wanted no more, its opening gone), `.wait` (behind another page's ask); `.ask<i>.u<units>` (sent),
// `.ans<i>.ok<rows>of<units>`, `.err<i>.<s<status>|timeout|net>.<after<ms>|never>`; `.faces` (answered, its faces waited
// for), `.laid.m<blocks>`, or `.nolay.unwanted`, `.nolay.faces<n>`, `.nolay.none`; `.shown.b<blocks>.x<taken out>` (first
// drawn), or `.draw.none.x<taken out>`, `.draw.turned`; `.final` (a page of the layer shown in its slot, glanced or not).
import type { Row, Unit } from '@readarxiv/format'
import type { PageViewport, PDFDocumentProxy } from 'pdfjs-dist'
import { type Lay, type Laid, layAhead, type Page } from '../compose/page.ts'
import { svgOf } from '../compose/paint.ts'
import type { Served } from '../compose/served.ts'
import type { Stack } from '../stack/stack.ts'
import { type Block, blocksOfPage, partOf } from './read.ts'

/** the pages a glance is drawn for, at most: the first ones, which a cold open's reader reads first */
const GLANCE_PAGES = 3
/** an ask's answer is waited for this long (the server answers with what came after 8 s) */
const ASK_MS = 20_000
/** a page whose ask failed with nothing said is asked again this long after (the server's own figure for a slot taken) */
const AGAIN_MS = 1_000
/** the host's glance: the rows of the units it answers (a unit it answers none for stays the original's: one its server
 *  takes no more of in an ask). A throw is a failure: a refusal carries `afterMs`, when to ask again (the server's
 *  Retry-After) or null (never: an ask it will not take); any other throw is the network's */
export type GlanceAsk = (units: readonly Unit[], page: number, signal: AbortSignal) => Promise<readonly Row[]>
export interface GlanceDeps {
  /** the right pane's slots */
  stack: Stack
  /** the original, once open */
  doc(): PDFDocumentProxy | null
  /** the served faces, and the typesetter over their measure, once its patterns are read */
  served: Served
  lay: Promise<Lay>
  ask: GlanceAsk
  lang(): string
  /** whether a glance not drawn yet is still to be: not once the layer is in (its faces' demands let go, so that the final
   *  page's never wait behind them) */
  wanted(): boolean
  /** a page's glance first drawn, a turn after the stack has put it in place: told only where the original it was drawn
   *  over is still the one open (the session takes the word back with that original: machine.ts `panes.glanced`) */
  told?(n: number): void
  /** a step of a page's glance, for the reader's record of the visit (`p<n>.<step>`: the header's list); none: nothing kept */
  note?(step: string): void
}
/** a page's glance: its page laid, and the blocks its self-check took out at its first drawing (none before it: every drawing
 *  of it after shows the same blocks) */
type Laid1 = { page: Page; blocks: Block[]; bad?: Set<number> }

type R = [x0: number, y0: number, x1: number, y1: number]

/** the glances of a visit, drawn as the right pane draws its first pages; `dispose` takes them all off (another target, the
 *  translation hidden, the reader closed) */
export function glance(d: GlanceDeps): { dispose(): void } {
  /** each page's glance (null: being read, or nothing of it to draw), of one opening of the original (`of`, its document):
   *  the pages of another opening are read anew from its own text, and none read from one document is put over another.
   *  Nothing but the page read says two openings show the same page: PDF.js's fingerprint is a file's first ID, or its
   *  first bytes, and two files of other pages may share it (the tab's file and our copy, after a mismatch) */
  let pages = new Map<number, Laid1 | null>()
  let of: PDFDocumentProxy | null = null
  /** the host's answer for each unit asked (null: it answered none), kept for the glance: a unit's id is of its content
   *  (format's unitId), so a block read again from another opening is asked again only where its words are others */
  const rows = new Map<string, Row | null>()
  /** the glance's end: what its asks, its lays and its drawings hang on */
  const gone = new AbortController()
  const live = () => !gone.signal.aborted && d.wanted()
  /** the pages read and waiting to be asked, each with what lets it go on; whether an ask is on its way */
  const waiting = new Map<number, () => void>()
  let asking = false
  const note = (n: number, step: string) => d.note?.(`p${n}.${step}`)
  /** the slots watched for the record: each page's comings into view and goings from it, counted (the first three told) */
  const watched = new Map<Element, { n: number; ins: number; in: boolean }>()
  const seen =
    d.note && typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((es) => {
          for (const e of es) {
            const w = watched.get(e.target)
            if (!w || w.in === e.isIntersecting) continue
            w.in = e.isIntersecting
            if (w.in) w.ins++
            if (w.ins <= 3) note(w.n, `${w.in ? 'in' : 'out'}${w.ins}`)
          }
        })
      : null
  const watch = (n: number) => {
    const el = seen && d.stack.page(n)
    if (!el || watched.has(el)) return
    watched.set(el, { n, ins: 0, in: false })
    seen.observe(el)
  }
  // (a page of the layer shown in a slot: the glance's end there, and the one moment a page with none has)
  const unshown = d.note ? d.stack.on('shown', ({ n, key }) => key.startsWith('laid:') && note(n, 'final')) : null
  const pass = () => {
    const [n] = [...waiting.keys()].sort((a, b) => Number(d.stack.inView(b)) - Number(d.stack.inView(a)) || a - b)
    if (asking || n === undefined) return
    asking = true
    waiting.get(n)?.()
    waiting.delete(n)
  }
  /** the host's rows with page n's units in: those it has not answered asked of it at the page's turn, once, and once more
   *  where that failed; nothing asked once the page is no longer `here` (the glance not wanted, its opening gone). A page
   *  takes its place among those waiting only while it is `here` (they are kept by their number, which a page of the
   *  opening before shares with this opening's: one read late would take the turn of the page that waits), and none where
   *  the host has answered all of it already */
  async function rowsOf(units: readonly Unit[], n: number, here: () => boolean): Promise<typeof rows> {
    const todo = () => units.filter((u) => !rows.has(u.id))
    if (!here() || !todo().length) {
      note(n, here() ? 'ask.held' : 'ask.gone')
      return rows
    }
    if (asking) note(n, 'wait')
    await new Promise<void>((go) => {
      waiting.set(n, go)
      pass()
    })
    try {
      for (let first = true, asked = todo(); asked.length; first = false, asked = todo()) {
        const i = first ? 1 : 2
        if (!here()) {
          note(n, 'ask.gone')
          throw new Error('glance: not wanted')
        }
        // (given up with the glance, or where no answer has come in ASK_MS)
        const late = new AbortController()
        let timer = setTimeout(() => late.abort(), ASK_MS)
        try {
          note(n, `ask${i}.u${asked.length}`)
          const got = await d.ask(asked, n, AbortSignal.any([gone.signal, late.signal]))
          for (const u of asked) rows.set(u.id, got.find((r) => r.id === u.id) ?? null)
          note(n, `ans${i}.ok${asked.filter((u) => rows.get(u.id)?.ok).length}of${asked.length}`)
        } catch (e) {
          // (a refusal with no time said is for good; a wait longer than an answer's is no time to ask again at either:
          // the final page comes first)
          const said = (e as { afterMs?: unknown } | null)?.afterMs
          const after = said === undefined ? AGAIN_MS : typeof said === 'number' && said >= 0 ? said : Infinity
          // (the record's: the status the host says its refusal had, else whether no answer came in time, or none at all)
          const status = (e as { status?: unknown } | null)?.status
          const what = typeof status === 'number' ? `s${status}` : late.signal.aborted ? 'timeout' : 'net'
          note(n, `err${i}.${what}.${after === Infinity ? 'never' : `after${after}`}`)
          if (!first || !here() || after > ASK_MS) throw e
          // (the refused ask's limit stopped before the wait, and the wait over with the glance: one clock at most, none
          // left behind a glance taken off)
          clearTimeout(timer)
          await new Promise<void>((f) => {
            timer = setTimeout(f, after)
            gone.signal.addEventListener('abort', () => f(), { once: true })
          })
        } finally {
          clearTimeout(timer)
        }
      }
    } finally {
      asking = false
      pass()
    }
    return rows
  }
  /** page n's cover for the stack: the page read and laid once an opening of the original (the stack asked for its cover
   *  again when it is, and for nothing else: `covers`, never `refresh`), then drawn at each asking, over the pixels the
   *  slot holds then */
  d.stack.coverOf = (n, drawn) => {
    const doc = d.doc()
    if (doc !== of) {
      // (another opening, or none: the pages of the one before are no page of this one; what was still asked for them
      // writes no page, tells nothing, and takes no turn of its own)
      pages = new Map()
      of = doc
    }
    watch(n)
    // (a page drawn and not begun says why, once: past the pages a glance is drawn for, no original, wanted no more)
    const off = pages.has(n) || !drawn ? null : n > GLANCE_PAGES ? 'cap' : !doc ? 'nodoc' : !live() ? 'unwanted' : ''
    if (off) note(n, `skip.${off}`)
    if (off === '' && doc) {
      note(n, `px.${d.stack.inView(n) ? 'view' : 'near'}`)
      const mine = pages.set(n, null)
      void layPage(
        d,
        doc,
        n,
        rowsOf,
        () => live() && d.doc() === doc,
        (step) => note(n, step),
      ).then(
        (l) => {
          mine.set(n, l)
          // (a page with nothing to draw has no word for the stack)
          if (l) d.stack.covers(n)
        },
        () => {},
      )
    }
    const l = pages.get(n)
    if (!l) return null
    return (canvas, vp) => {
      if (vp.rotation % 360 || !canvas.width) {
        note(n, 'draw.turned')
        return null
      }
      const first = !l.bad
      const laid = l.page.members.filter((m) => m.state === 'laid')
      l.bad ??= badOf(laid, l.blocks, canvas, vp)
      // (a page its check leaves no block of has no glance: nothing made or put over it, no fade, nothing told of a
      // translation to read; the check's word of it kept as of any page)
      const page = { ...l.page, members: laid.filter((m) => !l.bad?.has(m.ord)) }
      if (!page.members.length) {
        note(n, `draw.none.x${l.bad.size}`)
        return null
      }
      const el = draw(page, l.blocks, canvas, vp, d)
      if (first) {
        note(n, `shown.b${page.members.length}.x${l.bad.size}`)
        // (its text and its formulas come in one fade at the first drawing of this read of the page: once an opening of the
        // original, with something of it to draw. Told a turn later: the stack is putting it in place, and nothing of its
        // own is to be asked from within that; never of an original let go by then)
        el.animate([{ opacity: 0 }, { opacity: 1 }], 240)
        queueMicrotask(() => d.doc() === doc && d.told?.(n))
      }
      return el
    }
  }
  // (the pages the pane drew before the glance's code came, each asked for once, the one in view read first: its ask is
  // the first where its read is the first to end)
  for (let n = 1; n <= GLANCE_PAGES; n++) if (d.stack.inView(n)) d.stack.covers(n)
  for (let n = 1; n <= GLANCE_PAGES; n++) if (!d.stack.inView(n)) d.stack.covers(n)
  return {
    dispose() {
      gone.abort()
      seen?.disconnect()
      unshown?.()
      d.stack.coverOf = null
      d.stack.covers()
    },
  }
}

/** the page read, its blocks asked of the host at the page's turn (`rowsOf`) and laid once their faces are in; null where
 *  nothing of it is laid, or the page is no longer `live` (the glance not wanted, its opening of the original gone) */
async function layPage(
  d: GlanceDeps,
  doc: PDFDocumentProxy,
  n: number,
  rowsOf: (units: readonly Unit[], n: number, here: () => boolean) => Promise<ReadonlyMap<string, Row | null>>,
  live: () => boolean,
  note: (step: string) => void,
): Promise<Laid1 | null> {
  const { blocks, lines } = await blocksOfPage(await doc.getPage(n))
  if (!blocks.length) {
    note('read.none')
    return null
  }
  const part = partOf(n, blocks, lines)
  // (each unit asked once: two blocks of the same content share its answer; a page of names alone asks nothing. A refusal is
  // the page's, taken where it is awaited)
  const units = [...new Map(blocks.flatMap((b) => ('unit' in b ? [[b.unit.id, b.unit] as const] : []))).values()]
  note(`read.b${blocks.length}.u${units.length}`)
  const got = rowsOf(units, n, live)
  got.catch(() => {})
  const lay = await d.lay
  /** the rows a lay takes from `rows` (a unit the host answered none for has none: it stays the original's) */
  const from = (rows: ReadonlyMap<string, Row | null>) => ({
    get: (id: string) => rows.get(id) ?? undefined,
    done: true,
  })
  /** the faces a lay over `rows` waits for, asked while `wanted` */
  const faces = (rows: ReadonlyMap<string, Row | null>, wanted: () => boolean) =>
    layAhead(lay, part, from(rows), (fs, w) => d.served.faces.ready(fs, w), wanted)
  // (while the answer comes, the faces its Latin will be set in: those a lay of the blocks' own words waits for)
  let answered = false
  const own = units.map((u) => [u.id, { id: u.id, ok: true, content: u.content, by: '' } as Row] as const)
  void faces(new Map(own), () => !answered && live())
  const rows = await got.finally(() => {
    answered = true
  })
  note('faces')
  if (live()) await faces(rows, live)
  if (!live()) {
    note('nolay.unwanted')
    return null
  }
  const page = lay(part, from(rows))
  const laid = page.members.filter((m) => m.state === 'laid').length
  note(page.wait.faces.length ? `nolay.faces${page.wait.faces.length}` : laid ? `laid.m${laid}` : 'nolay.none')
  return !page.wait.faces.length && laid ? { page, blocks } : null
}

/** the glance of `page` (the laid page's blocks the self-check lets stand): each a group of one SVG (its original covered in
 *  white, its translation over it) and its formulas' crops on a canvas */
function draw(page: Page, blocks: Block[], canvas: HTMLCanvasElement, vp: PageViewport, d: GlanceDeps): HTMLElement {
  const el = document.createElement('div')
  el.className = 'axt-over'
  el.dataset.axtGlance = ''
  el.style.zIndex = '1'
  const [x0, y0, x1, y1] = vp.viewBox as R
  el.style.setProperty('--axt-frame-w', `calc(var(--total-scale-factor) * ${x1 - x0}px)`)
  el.style.setProperty('--axt-frame-h', `calc(var(--total-scale-factor) * ${y1 - y0}px)`)
  const svg = svgOf(page, vp, d.served.faces, d.lang())
  for (const g of svg.querySelectorAll<SVGGElement>('g[data-axt-ord]')) {
    // (one white path of the block's covers, under its text: boxes drawn the same way round, so that their union is filled)
    const cover = document.createElementNS(svg.namespaceURI, 'path')
    const boxes = coversOf(blocks[Number(g.dataset.axtOrd)] as Block).filter(([a, b, c, e]) => c > a && e > b)
    cover.setAttribute('d', boxes.map(([a, b, c, e]) => `M${a - x0} ${y1 - e}H${c - x0}V${y1 - b}H${a - x0}Z`).join(''))
    cover.setAttribute('fill', '#fff')
    g.prepend(cover)
  }
  el.append(svg, cropsOf(page.page, page.members, canvas, vp))
  return el
}

/** what a block's translation is drawn over: each line's band down to the next line's (the leading between two lines is the
 *  block's too: a script set off its line stands there) and its elements' ink, a hair wider (page points, y up) */
const coversOf = (b: Block): R[] =>
  [
    ...b.lines.map((l, i): R => {
      const next = b.lines[i + 1]
      return [
        l.x0,
        Math.min(l.base - 0.26 * l.size, next ? next.base + 0.8 * next.size : Infinity),
        l.x1,
        l.base + 0.8 * l.size,
      ]
    }),
    ...b.els.flatMap(([, e]) => e.ink.map((i): R => [i[1], i[2], i[3], i[4]])),
  ].map(([cx0, cy0, cx1, cy1]) => [cx0 - 0.7, cy0 - 0.7, cx1 + 0.7, cy1 + 0.7])

/** each element's crop cut from the slot's canvas (the original, as drawn) to where its item stands, on a canvas of the same
 *  pixels: the final page's crops' class, so the sheet's (styles.ts `axt-crops`: over the page darkening it, and on dimmed
 *  pages inverted with the page and lightening it; a blend of its own here left a dimmed page's formulas unseen) */
function cropsOf(n: number, members: Laid[], src: HTMLCanvasElement, vp: PageViewport): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = src.width
  c.height = src.height
  c.className = 'axt-crops'
  const ctx = c.getContext('2d') as CanvasRenderingContext2D
  const k = src.width / vp.width
  const P = (x: number, y: number) => vp.convertToViewportPoint(x, y).map((v) => v * k) as [number, number]
  for (const m of members)
    for (const [y, , , items] of m.lines)
      for (const it of items) {
        if (!('src' in it) || it.src[0] !== n) continue
        const [, a, b, cc, dd, base] = it.src
        const [sx, sy] = P(a, dd),
          [ex, ey] = P(cc, b),
          [tx, ty] = P(it.x, y + (dd - base) * it.k)
        if (ex > sx && ey > sy) ctx.drawImage(src, sx, sy, ex - sx, ey - sy, tx, ty, (ex - sx) * it.k, (ey - sy) * it.k)
      }
  return c
}

const meet = (a: R, b: R) =>
  Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
/** the page's dark pixels a line may stand over, at most, in square points (the third sample's bound) */
const SHOWN_MAX = 13.3

/** the blocks that may not be drawn, read off the laid page and the page's own pixels before anything is: a block whose line
 *  would stand over another block's (the one of fewer characters goes), or over the page's ink where no block that stays covers
 *  it (the original showing through, a figure's drawing under its label). A block that goes uncovers its original, so the
 *  blocks that stay are read again until none goes: no line left stands over more than SHOWN_MAX of ink that shows, by
 *  the pixels of its band at this drawing's scale (a fainter mark, or ink beside the band, is not seen) */
function badOf(laid: Laid[], blocks: Block[], canvas: HTMLCanvasElement, vp: PageViewport): Set<number> {
  const bad = new Set<number>()
  const cx = canvas.getContext('2d', { willReadFrequently: true })
  if (!cx) return bad
  const k = canvas.width / vp.width
  const perPoint = canvas.width / ((vp.viewBox[2] as number) - (vp.viewBox[0] as number))
  /** a box of the page in the canvas's pixels */
  const px = ([x0, y0, x1, y1]: R): R => {
    const [a, b] = vp.convertToViewportPoint(x0, y1)
    const [c, d] = vp.convertToViewportPoint(x1, y0)
    return [a * k, b * k, c * k, d * k]
  }
  const all = laid.map((m) => {
    const size = m.fit?.size ?? 10
    return {
      ord: m.ord,
      n: m.lines.reduce((n, [, , , items]) => n + items.reduce((c, it) => c + ('s' in it ? it.s.length : 0), 0), 0),
      // (a line's band: its glyphs' body, the accents and the descenders aside)
      lines: m.lines.map(([y, x0, x1]) => px([x0, y - 0.08 * size, x1, y + 0.67 * size])),
      covers: coversOf(blocks[m.ord] as Block).map(px),
    }
  })
  for (let was = -1; was < bad.size; ) {
    was = bad.size
    const kept = all.filter((b) => !bad.has(b.ord))
    const covers = kept.flatMap((b) => b.covers)
    /** the page's dark pixels in a box that no cover stands on */
    const shown = ([x0, y0, x1, y1]: R) => {
      const [x, y, w, h] = [Math.floor(x0), Math.floor(y0), Math.ceil(x1 - x0), Math.ceil(y1 - y0)]
      if (w <= 0 || h <= 0) return 0
      const data = cx.getImageData(x, y, w, h).data
      let dark = 0
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          const o = (j * w + i) * 4
          if ((data[o] as number) + (data[o + 1] as number) + (data[o + 2] as number) > 420) continue
          if (!covers.some((r) => x + i >= r[0] && x + i <= r[2] && y + j >= r[1] && y + j <= r[3])) dark++
        }
      return dark
    }
    for (const b of kept) {
      const under = kept.some(
        (o) =>
          (o.n > b.n || (o.n === b.n && o.ord < b.ord)) &&
          b.lines.some((p) => o.lines.some((q) => meet(p, q) > 0.15 * Math.min(meet(p, p), meet(q, q)))),
      )
      if (under || b.lines.some((r) => shown(r) > SHOWN_MAX * perPoint ** 2)) bad.add(b.ord)
    }
  }
  return bad
}
