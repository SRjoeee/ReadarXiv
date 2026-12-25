// The glance (prototype, behind Host.glance, off where the host gives none): while a cold open waits for its layer, the page
// the reader is at in the right pane shows arXiv's page with its blocks laid again in the translation, as the final page will
// be, so that the reader reads a page and not a blank. A page, once the right pane has drawn it and the reader has it in view,
// is read off its own text (read.ts), its blocks sent to the host's glance (our server, never a third party from the browser),
// laid by the reader's own typesetter, and drawn in an overlay of its slot: each laid block's lines covered in white, its
// translation drawn, its formulas cut from the page's drawing. Before it is drawn it checks itself (badOf): a block whose
// lines would fall on another block's, or over ink of the page that still shows (a figure's words translated over its
// drawing), stays the original's.
//
// Work is begun for a page in view alone, whichever page of the paper it is, and for none ahead of the reader: the visit's
// first page at the reader's (the stack's `main`) at once, any other once it has stayed in view `stayMs` without a break (a
// page scrolled past is read and asked nothing). A page begun that leaves the view keeps an ask on its way and what comes
// of it; one not asked yet that is out of view when its turn comes, or back in it for less than `stayMs`, is let go unasked,
// its task ended, and begun again when it has stayed in view again.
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
// A page of an opening is in one state (`At`): not begun (no entry), worked on by one task, laid, or with nothing to draw.
// Whose a page is is said by the document of its opening, the glance itself (one target's), its number and its task: a task
// writes the page only while the page is still its own, and a page laid is named to the stack whatever else is so.
//
// A reader has one ask of its glance on its way at a time: of the pages read and waiting for their turn in view, the one
// the reader is at first, then the others in their order (no ask on its way is given up for a page read after it). What a
// refusal means is the host's to say (GlanceRefusal), never read off its words. One of the page for a while (the server
// busy) is asked again at the time the host says, with no act of the reader's, while the page is in view and the glance
// wanted: the page waits out of the one place, which the ask of a page not asked yet takes meanwhile (a page asked before
// waits behind the reader's own), and a page out of view when its time comes is let go as any other. What a page lacks is
// read at its turn: a block another page was answered for meanwhile is not asked again, and a page that lacks nothing asks
// nothing. A page is asked PAGE_ASKS times a visit at most, whatever the opening and however
// often the reader comes back to it. One of the page for good
// leaves arXiv's page; one of every page (the visitor's allowance spent, no leave to ask) ends every page's wait and begins
// none until its time, never where it names none; the pages drawn stand. An ask that failed with nothing said (the
// network's failure, no answer in ASK_MS) is the page's, asked again a second later. An answer that leaves units out is an
// answer: those units are not asked again in the visit, their blocks stay arXiv's, and a page may so have a few blocks of
// its glance, or none.
//
// An original opened again leaves of the opening before the asks counted, a refusal of every page (it is the visitor's, not
// the file's) and the answers by their content. Its pages that waited are let go, and a wait one of them was told is
// dropped: the page of the new opening asks when it has stayed, and is told by the server itself if that is busy still (an ask
// refused before an engine is charged nothing, and is one of the page's six). An ask of it on its way keeps the one place
// until it is answered or its ASK_MS are over (a host that gives it up with its signal): a page of the new opening with
// units to ask waits behind it, has what it brings of the same content, and has no glance where its final page comes first.
//
// A pane out of sight, whatever put it there, is no end of the glance: none of its pages is begun or asked, and once it is
// back on screen (`look`) the pages in view are taken anew, the one at the reader's at once.
//
// With the layer in (`rest`) every clock of the glance is stopped and none is started: a refusal's may be hours. What is
// drawn stands until its final page takes its place, and an ask on its way is left to end by itself, not given up (its
// server gives back what it holds as it ends). `dispose` gives that up too (`gone`), and nothing is asked, laid or drawn
// from then on.
//
// What became of each page is told as it happens (`note`, where the reader gives one: its record of the visit, read off the
// page as the probe's moments): a step's name and its counts, never a word of the page. `p<n>.in1`, `.out1` (its slot come
// into view and gone from it, the first three times); `.px.view` (drawn and in view long enough: the page begun), or
// `.skip.nodoc`, `.skip.unwanted`, `.skip.spent` (so and not begun: no original, the glance wanted no more, its asks of the
// visit spent); `.read.b<blocks>.u<units>` or `.read.none`; `.ask.held` (every unit
// answered already), `.ask.gone` (not asked: the glance wanted no more, its opening gone), `.wait` (behind another page's
// ask), `.ask.away`, `.ask.stopped` (let go unasked at its turn: out of view, every page refused); `.ask<i>.u<units>` (its
// i-th ask of the visit sent), `.ans<i>.ok<rows>of<units>`, `.err<i>.<s<status>|timeout|net>.<after<ms>|never>` with `.all`
// where every page is refused; `.faces` (answered, its faces waited for), `.laid.m<blocks>`, or `.nolay.unwanted`,
// `.nolay.faces<n>`, `.nolay.none`; `.shown.b<blocks>.x<taken out>` (first drawn), or `.draw.none.x<taken out>`,
// `.draw.turned`; `.final` (a page of the layer shown in its slot, glanced or not).
import type { Row, Unit } from '@readarxiv/format'
import type { PageViewport, PDFDocumentProxy } from 'pdfjs-dist'
import { type Lay, type Laid, layAhead, type Page } from '../compose/page.ts'
import { svgOf } from '../compose/paint.ts'
import type { Served } from '../compose/served.ts'
import { ownedClock } from '../stack/clock.ts'
import type { Stack } from '../stack/stack.ts'
import { type Block, blocksOfPage, partOf } from './read.ts'

/** an ask's answer is waited for this long (the server answers with what came after 8 s) */
const ASK_MS = 20_000
/** a page whose ask failed with nothing said is asked again this long after */
const AGAIN_MS = 1_000
/** the asks of one page in a visit, at most. The longest wait a server of ours makes of itself is a slot of its engines'
 *  gate that no request gives back, its own again after 15 s, and it says when to come by doubling (the website's
 *  global-gate.ts: at 0, 1, 2, 4, 8 and 15 s): six asks see that wait out, an engine's cooldown takes two. An ask refused
 *  before an engine is sent the page is charged nothing; one an engine failed is, and is told to come 5 s later */
const PAGE_ASKS = 6
/** the host's glance: the rows of the units it answers (a unit it answers none for stays the original's: one its server
 *  takes no more of in an ask). A throw is a failure: a refusal is thrown as a GlanceRefusal, what the host's server
 *  states of it; any other throw is the network's */
export type GlanceAsk = (units: readonly Unit[], page: number, signal: AbortSignal) => Promise<readonly Row[]>
/** a refusal of the host's glance, as its throw carries it: the reader acts on these, never on the refusal's words */
export interface GlanceRefusal {
  /** when its like may be asked again, ms from now; null: not in this visit */
  afterMs: number | null
  /** what is refused: the page asked (so where none is said), or every page of the visit */
  scope?: 'page' | 'all'
  /** the answer's status, for the reader's record of the visit alone */
  status?: number
}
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
  /** whether the pane is on screen: none of its pages is begun or asked while its reader looks at the original alone. The
   *  stack's `inView` does not say it: an IntersectionObserver tells nothing more once its root has no box (Chromium's
   *  and WebKit's), so the pages in view as the pane went stay so. The owner has the pages looked at anew (`look`) once
   *  the pane is back on screen: the pages let go meanwhile are begun then */
  shown(): boolean
  /** how long a page stays in view, without a break, before it is begun (the visit's first page at the reader's is begun
   *  at once): a page scrolled past costs nothing */
  stayMs: number
  /** a page's glance first before its reader, a turn after the stack has it so (drawn while the pane is out of sight or the
   *  page out of view, it is told as they have it in view): told only where the original it was drawn over is still the one
   *  open (the session takes the word back with that original: machine.ts `panes.glanced`) */
  told?(n: number): void
  /** a step of a page's glance, for the reader's record of the visit (`p<n>.<step>`: the header's list); none: nothing kept */
  note?(step: string): void
}
/** a page's glance: its page laid, the blocks its self-check took out at its first drawing (none before it: every drawing
 *  of it after shows the same blocks), and, once drawn, whether its reader has had it before them (told) */
type Laid1 = { page: Page; blocks: Block[]; bad?: Set<number>; told?: boolean }
/** a page of an opening: worked on by `task` (read, asked, laid: a page begun again is another task's), laid, or read with
 *  nothing of it to draw (no block, no lay, refused for good). No entry: not begun, or let go to be begun again */
type At = { task: object } | { laid: Laid1 } | { none: true }
/** a page let go unasked at its turn: no failure of it, the page to be begun again */
const LET_GO = Symbol('let go')

type R = [x0: number, y0: number, x1: number, y1: number]

/** the glances of a visit, drawn for the pages the reader has in view; `look` takes those pages anew, as the pane is back on
 *  screen; `rest` ends their work and leaves what is drawn (the
 *  layer in: no clock is left, the pages waiting are let go, an ask on its way ends by itself and is not used); `dispose`
 *  takes them all off (another target, the reader closed) */
export function glance(d: GlanceDeps): { look(): void; rest(): void; dispose(): void } {
  /** each page of one opening of the original (`of`, its document): the pages of another opening are read anew from its
   *  own text, and none read from one document is put over another. Nothing but the page read says two openings show the
   *  same page: PDF.js's fingerprint is a file's first ID, or its first bytes, and two files of other pages may share it
   *  (the tab's file and our copy, after a mismatch) */
  let pages = new Map<number, At>()
  let of: PDFDocumentProxy | null = null
  /** the host's answer for each unit asked (null: it answered none), kept for the glance: a unit's id is of its content
   *  (format's unitId), so a block read again from another opening is asked again only where its words are others */
  const rows = new Map<string, Row | null>()
  /** the visit's, whatever the opening: the asks sent of each page, and whether every page is refused (until its time, or
   *  for the visit) */
  const asks = new Map<number, number>()
  let stopped = false
  /** the pages of this opening refused for a while: each its clock until its time, 0 from then on */
  const notYet = new Map<number, number>()
  /** the glance's end: what its asks, its lays and its drawings hang on; and its clocks */
  const gone = new AbortController()
  const clock = ownedClock()
  const later = (f: () => void, ms: number) => clock.later(f, Math.min(ms, 2 ** 31 - 1))
  const live = () => !gone.signal.aborted && d.wanted()
  /** the pages read and waiting to be asked, each with what lets it go on (`go`) or lets it go unasked (`drop`); whether
   *  an ask is on its way */
  const waiting = new Map<number, { go(): void; drop(): void }>()
  let asking = false
  const note = (n: number, step: string) => d.note?.(`p${n}.${step}`)
  /** page n waiting its turn let go unasked, its task ended */
  const letGo = (n: number, why: string) => {
    note(n, `ask.${why}`)
    const w = waiting.get(n)
    waiting.delete(n)
    w?.drop()
  }
  /** each page's comings into view, counted (the record's: the first three told with their goings), from the pages in view
   *  as the glance begins */
  const ins = new Map<number, number>()
  /** the pages in view: one that has stayed long enough to be begun (true), or the stay it is in (its own mark, gone with
   *  the page's going from the view); and whether the first page at the reader's, of the visit or since the pane is back on
   *  screen, is still to come */
  const stay = new Map<number, true | object>()
  let first = true
  const seen = (n: number, on: boolean) => {
    const i = (ins.get(n) ?? 0) + Number(on)
    ins.set(n, i)
    if (i && i <= 3) note(n, `${on ? 'in' : 'out'}${i}`)
    stay.delete(n)
    if (on) stays(n)
  }
  const stays = (n: number) => {
    const stayed = () => {
      stay.set(n, true)
      // (its cover judged again, which begins it: a page drawn before it came into view, or let go while it was away, has
      // no drawing to be begun at)
      d.stack.covers(n)
    }
    if (first && d.stack.main() === n) {
      first = false
      stayed()
    } else if (d.stayMs > 0) {
      const mine = {}
      stay.set(n, mine)
      later(() => stay.get(n) === mine && stayed(), d.stayMs)
    } else stayed()
  }
  const look = () => {
    first = true
    for (let n = 1; n <= d.stack.pages; n++) if (d.stack.inView(n)) stays(n)
  }
  /** page n's glance `l` stands in its slot, over the original `doc`: told where its reader has it before them, once */
  const stands = (n: number, l: Laid1, doc: PDFDocumentProxy | null) => {
    if (l.told || !d.shown() || !d.stack.inView(n)) return
    l.told = true
    queueMicrotask(() => d.doc() === doc && d.told?.(n))
  }
  // (a page of the layer shown in a slot: the glance's end there, and the one moment a page with none has)
  const unshown = d.note ? d.stack.on('shown', ({ n, key }) => key.startsWith('laid:') && note(n, 'final')) : null
  /** the one place given to a page that waits, if it is free: the page the reader is at first, then the others in view in
   *  their order. A page whose time has not come waits on, and so does a page refused before while the reader's own waits
   *  for its time (what refuses the two is mostly one engine's state: the reader's page is the first asked when it ends,
   *  and the server is sent one page's asks meanwhile, not each page's); one whose time has come out of view is let go
   *  unasked, and every page is where they are all refused */
  const pass = () => {
    if (asking) return
    for (const n of [...waiting.keys()])
      if (stopped || !(notYet.get(n) || (d.shown() && stay.get(n) === true))) letGo(n, stopped ? 'stopped' : 'away')
    const main = d.stack.main()
    const behind = !!notYet.get(main)
    const [n] = [...waiting.keys()]
      .filter((m) => !notYet.get(m) && !(behind && notYet.has(m)))
      .sort((a, b) => Number(b === main) - Number(a === main) || a - b)
    if (n === undefined) return
    asking = true
    waiting.get(n)?.go()
    waiting.delete(n)
  }
  /** what a refused ask of page n leaves to do, by the host's word of it (`e`, the throw): true where the page is to wait
   *  for its time and its turn again; else the throw the page ends with */
  function refused(e: unknown, n: number, i: number, late: boolean, here: () => boolean): true | unknown {
    const r = (e ?? {}) as Partial<GlanceRefusal>
    // (nothing said of a time: the network's failure, or no answer in ASK_MS)
    const after =
      r.afterMs === undefined ? AGAIN_MS : typeof r.afterMs === 'number' && r.afterMs >= 0 ? r.afterMs : null
    const all = r.scope === 'all'
    const what = typeof r.status === 'number' ? `s${r.status}` : late ? 'timeout' : 'net'
    note(n, `err${i}.${what}.${after === null ? 'never' : `after${after}`}${all ? '.all' : ''}`)
    if (!(all ? live() : here())) return e
    if (all) {
      // (every page's: those that wait are let go and none is begun until its time, this page among them)
      stopped = true
      if (after !== null)
        later(() => {
          stopped = false
          d.stack.covers()
        }, after)
      return LET_GO
    }
    if (after === null || i >= PAGE_ASKS) return e
    const until = later(() => {
      notYet.set(n, 0)
      pass()
    }, after)
    notYet.set(n, until)
    return true
  }
  /** the host's rows with page n's units in: those it has not answered asked of it at the page's turn, and again while it
   *  is refused for a while (`refused`); nothing asked once the page is no longer `here` (the glance not wanted, its
   *  opening gone). A page takes its place among those waiting only while it is `here` (they are kept by their number,
   *  which a page of the opening before shares with this opening's: one read late would take the turn of the page that
   *  waits), and none where the host has answered all of it already. Throws LET_GO where the page is let go unasked */
  async function rowsOf(units: readonly Unit[], n: number, here: () => boolean): Promise<typeof rows> {
    const todo = () => units.filter((u) => !rows.has(u.id))
    if (!here() || !todo().length) {
      note(n, here() ? 'ask.held' : 'ask.gone')
      return rows
    }
    while (todo().length) {
      if (asking) note(n, 'wait')
      await new Promise<void>((go, drop) => {
        waiting.set(n, { go, drop: () => drop(LET_GO) })
        pass()
      })
      try {
        if (!here()) {
          note(n, 'ask.gone')
          throw new Error('glance: not wanted')
        }
        // (read at its turn: what it lacked as it began to wait may have been answered for another page since)
        const asked = todo()
        if (!asked.length) {
          note(n, 'ask.held')
          break
        }
        const i = (asks.get(n) ?? 0) + 1
        asks.set(n, i)
        // (given up with the glance, or where no answer has come in ASK_MS)
        const late = new AbortController()
        const timer = later(() => late.abort(), ASK_MS)
        try {
          note(n, `ask${i}.u${asked.length}`)
          const got = await d.ask(asked, n, AbortSignal.any([gone.signal, late.signal]))
          for (const u of asked) rows.set(u.id, got.find((r) => r.id === u.id) ?? null)
          note(n, `ans${i}.ok${asked.filter((u) => rows.get(u.id)?.ok).length}of${asked.length}`)
        } catch (e) {
          const then = refused(e, n, i, late.signal.aborted, here)
          if (then !== true) throw then
        } finally {
          clock.clear(timer)
        }
      } finally {
        asking = false
        pass()
      }
    }
    return rows
  }
  /** page n of the opening of `doc` begun: read, asked and laid by a task of its own, which writes the page only while the
   *  page is still its own */
  function begin(n: number, doc: PDFDocumentProxy) {
    const task = {}
    const mine = pages.set(n, { task })
    const own = () => {
      const at = mine.get(n)
      return !!at && 'task' in at && at.task === task
    }
    void layPage(
      d,
      doc,
      n,
      rowsOf,
      () => live() && d.doc() === doc,
      (step) => note(n, step),
    ).then(
      (l) => {
        if (!own()) return
        mine.set(n, l ? { laid: l } : { none: true })
        // (a page with nothing to draw has no word for the stack)
        if (l) d.stack.covers(n)
      },
      (e) => {
        if (!own()) return
        // (let go unasked: begun again once it has stayed in view again)
        if (e === LET_GO) mine.delete(n)
        else mine.set(n, { none: true })
      },
    )
  }
  /** page n's cover for the stack: the page read and laid once an opening of the original (the stack asked for its cover
   *  again when it is, and for nothing else: `covers`, never `refresh`), then drawn at each asking, over the pixels the
   *  slot holds then */
  d.stack.coverOf = (n, drawn) => {
    const doc = d.doc()
    if (doc !== of) {
      // (another opening, or none: the pages of the one before are no page of this one; what was still asked for them
      // writes no page, tells nothing, and takes no turn of its own: those that waited are let go, and what refused one
      // of them for a while was said of that ask, no word of this opening's page)
      pages = new Map()
      of = doc
      for (const id of notYet.values()) clock.clear(id)
      notYet.clear()
      for (const m of [...waiting.keys()]) letGo(m, 'gone')
    }
    const at = pages.get(n)
    if (!at && drawn && stay.get(n) === true && d.shown()) {
      // (a page drawn, in view long enough and not begun says why: no original, wanted no more, its asks spent; none is
      // begun while every page is refused: no word)
      const off = !doc ? 'nodoc' : !live() ? 'unwanted' : (asks.get(n) ?? 0) >= PAGE_ASKS ? 'spent' : ''
      if (off) note(n, `skip.${off}`)
      else if (doc && !stopped) {
        note(n, 'px.view')
        begin(n, doc)
      }
    }
    if (!at || !('laid' in at)) return null
    const l = at.laid
    if (l.told === false) stands(n, l, doc)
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
        l.told = false
        stands(n, l, doc)
      }
      return el
    }
  }
  // (the pages in view as the glance's code comes, the pane's drawing of them done or not, then each page as it comes
  // into view and goes from it)
  for (let n = 1; n <= d.stack.pages; n++) if (d.stack.inView(n)) seen(n, true)
  const unview = d.stack.on('view', ({ n, on }) => seen(n, on))
  const rest = () => {
    clock.dispose()
    for (const n of [...waiting.keys()]) letGo(n, 'gone')
  }
  return {
    look,
    rest,
    dispose() {
      rest()
      gone.abort()
      unview()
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
