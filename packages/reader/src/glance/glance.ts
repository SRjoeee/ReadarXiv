// The glance (prototype, behind Host.glance, off where the host gives none): while a cold open waits for its layer, the page
// the reader is at in the right pane shows arXiv's page with its blocks laid again in the translation, as the final page will
// be, so that the reader reads a page and not a blank. A page, once the right pane has drawn it and the reader has it in view,
// is read off its own text (read.ts), its blocks sent to the host's glance (our server, never a third party from the browser),
// laid by the reader's own typesetter, and drawn in an overlay of its slot: each laid block's lines covered by the
// page without its text (white until that is painted), its translation drawn, its formulas cut from the page's drawing. Before it
// is drawn it checks itself (standing): a block whose lines would fall on another block's, or on a line that stays the
// original's, stays the original's.
//
// The glance goes on or is stopped, and nothing else. It goes on while the document is in the foreground and the right pane
// shows the translation (reader.ts `glanceMay`, the one word this module is told: `run`), and asks only of a page with no
// final page to come (`may`). What was drawn is no matter of either: it stands until its final page does. Stopped, no page is begun, asked or asked again, none is told as read and no timer waits; an ask on
// its way ends by itself, its answer kept (it is charged already), and what is drawn stands. Going on again, it starts from
// the page the reader is at then: that page at once, any other in view once it has stayed there its time anew. It ends with
// another target, or with the reader (`dispose`).
//
// Every time is kept as a moment, never as a timer alone: when a page has stayed long enough, when a page refused may be asked
// again, when any page may be. One timer is set, at the next of them, and everything is judged anew then (`step`), as at each
// event; so a stop loses nothing, and a refusal's time runs on through it. Stopped is no failure: a page whose work a stop
// ended is begun again, never held as one with nothing to draw.
//
// Work is begun for a page in view alone, whichever page of the paper it is, and for none ahead of the reader: the page at
// the reader's (the stack's `main`) as the glance goes on, any other once it has stayed in view `stayMs` without a break (a
// page scrolled past is read and asked nothing). A page begun that leaves the view keeps an ask on its way and what comes
// of it; one not asked yet is let go unasked, its task ended, and begun again when it has stayed in view again.
//
// A page's glance is its slot's cover (stack.ts `coverOf`), and the stack alone says when it comes, stands and goes: made in
// the task arXiv's page's pixels are in the slot, it stands whatever draws the page under it, gives way, fading, to its final
// page in place under it alone, and comes back whole where that page is taken back. This module reads and lays each page once an opening of the original (a page of the original opened again
// is read again from that opening's own text), and draws it when the stack asks. A failure of any of it leaves arXiv's page,
// told nothing.
//
// Every character of a glance is drawn in its own face from the first frame it is seen in, and no face of it changes while it
// stands: a page is drawn only once its lay waits for no face (the typesetter lays no unit before every face of its runs is
// ready, B.cover; a slice is ready only once it is in the document, served.ts `addIn`), and a glance asks no face after that.
//
// A page laid of the rows held, while it was not to be asked (its final page to come, its settings changed), says whether it
// lacked an answer (`lacks`; none is one). It is laid again once it may be asked, though another page's ask has brought the
// answer since; what is drawn of it stands until then.
// Whose a page is is said by the document of its opening, the glance itself (one target's), its number and its task: a task
// writes the page only while the page is still its own, and a page laid is named to the stack whatever else is so.
//
// A reader has one ask of its glance on its way at a time: of the pages read and waiting for their turn in view, the one
// the reader is at first, then the others in their order (no ask on its way is given up for a page read after it). What a
// refusal means is the host's to say (GlanceRefusal), never read off its words. One of the page for a while (the server
// busy) is asked again at the time the host says and not before, with no act of the reader's, while the page is in view: the
// page waits out of the one place, which the ask of a page not asked yet takes meanwhile (a page asked before waits behind
// the reader's own). What a page lacks is
// read at its turn: a block another page was answered for meanwhile is not asked again, and a page that lacks nothing asks
// nothing. A page is asked PAGE_ASKS times a visit at most, whatever the opening and however often the reader comes back to
// it. One of the page for good leaves arXiv's page; one of every page (the visitor's allowance spent, no leave to ask) ends every page's wait and begins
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
// What became of each page is told as it happens (`note`, where the reader gives one: its record of the visit, read off the
// page as the probe's moments): a step's name and its counts, never a word of the page. `p<n>.in1`, `.out1` (its slot come
// into view and gone from it, the first three times); `.px.view` (drawn and in view long enough: the page begun), or
// `.skip.nodoc` (so and not begun: no original); `.read.nolist` (no list of its drawing to read its glyphs off: the page went
// as it was begun, and is begun again), `.read.noface` (a face of it not there: begun again as well); `.read.b<blocks>.u<units>` or
// `.read.none`; `.ask.held` (every unit answered already), `.ask.gone`, `.ask.spent` (not asked: its opening gone, its asks of the visit spent), `.wait` (behind another page's
// ask), `.ask.away`, `.ask.stopped`, `.ask.paused` (let go unasked: out of view, every page refused, the glance stopped); `.ask<i>.u<units>` (its
// i-th ask of the visit sent), `.ans<i>.ok<rows>of<units>`, `.err<i>.<s<status>|timeout|net>.<after<ms>|never>` with `.all`
// where every page is refused; `.faces` (answered, its faces waited for), `.laid.m<blocks>.x<taken out by the check>`, or `.nolay.stopped`,
// `.nolay.faces<n>`, `.nolay.none`, with `.x<taken out>`; `.shown.b<blocks>` (a line of it on the page), or `.draw.turned`,
// `.draw.failed`; `.ground` (the page without its text in its covers, at each drawing), or `.noground` (it could not be, or its
// cover went first); `.final` (a page of
// the layer shown in its slot, glanced or not).
import type { OutPiece, Row, Unit } from '@readarxiv/format'
import type { OPS, PageViewport, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { kindShown, sameClasses } from '../compose/classes.ts'
import { type Ink, type Lay, type Laid, layAhead, type Page } from '../compose/page.ts'
import {
  cropGrid,
  cropsFor,
  cropsOf,
  detailCropsFor,
  dropAll,
  dropCanvas,
  holeOf,
  roundOf,
  svgOf,
} from '../compose/paint.ts'
import type { Served } from '../compose/served.ts'
import { decidedFor } from '../compose/text-rendering.ts'
import { ownedClock } from '../stack/clock.ts'
import type { Stack } from '../stack/stack.ts'
import { BARE_SCALE, type Box, bareOf, legible, onto, redrawn } from './glyphs.ts'
import { between, type Block, blocksOfPage, partOf, widened } from './read.ts'
import type { L } from './table.ts'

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
  /** the reader's root, which says how its translations' text is rendered */
  root: HTMLElement
  /** the right pane's slots */
  stack: Stack
  /** the original, once open */
  doc(): PDFDocumentProxy | null
  /** PDF.js's names of what it draws, by which a drawn page's glyphs are read */
  ops: typeof OPS
  /** the served faces, and the typesetter over their measure, once its patterns are read */
  served: Served
  lay: Promise<Lay>
  ask: GlanceAsk
  lang(): string
  /** the reader's settings of what is shown translated */
  classes(): Parameters<typeof kindShown>[1]
  /** whether page n may be asked of the host: no final page of it is to come, as the reader knows */
  may(n: number): boolean
  /** how long a page stays in view, without a break, before it is begun (the visit's first page at the reader's is begun
   *  at once): a page scrolled past costs nothing */
  stayMs: number
  /** a page's glance before its reader, a turn after it is so: drawn, on the page the reader is at (the stack's `main`: a
   *  page's foot of no word at the view's edge is none they have read), while the glance runs; told once a drawing of an
   *  opening, only where the original it was drawn over is still the one open (the session takes the word back with that
   *  original: machine.ts `panes.glanced`) */
  told?(n: number): void
  /** a step of a page's glance, for the reader's record of the visit (`p<n>.<step>`: the header's list); none: nothing kept */
  note?(step: string): void
}
/** blocks laid, and where they cover their originals */
type Layer = { members: Laid[]; covers: Box[] }
/** a page's glance: its page laid, of the blocks its self-check lets stand: those that can be read on white (`now`), and the
 *  others, which wait for their ground (`late`); the original, and the steps of its text (`gone`), which that ground is
 *  painted without; the settings it was read by (`by`); whether it has been drawn (`drawn`), and its reader has had a translation of
 *  it before them (`told`); `again`: in the place of another glance of the page. It is kept for the visit, and so holds no node and no canvas: those are a
 *  drawing's own, its slot's while it stands there and nobody's after */
type Laid1 = {
  page: Page
  now: Layer
  late: Layer
  original: PDFPageProxy
  gone: ReadonlySet<number>
  by: ReturnType<GlanceDeps['classes']>
  drawn?: boolean
  told?: boolean
  again?: boolean
}
/** a page's work, its own (a page begun again is another's): its turn to ask waited for, what lets it go on or go unasked */
type Task = { turn?: { go(by: AbortController): void; drop(why: symbol): void } }
/** a page of an opening: the work on it now (`task`: read, asked, laid), what is laid of it, and whether the host had no answer
 *  yet for a unit of it as that was (`lacks`; none told: let go before). One laid of the rows held while it was not to be asked
 *  is laid again when it may be, its glance standing meanwhile, whichever page's ask brings what it lacked */
type At = { task?: Task; lacks?: boolean; laid?: Laid1 }
/** a page let go undone: its turn come to nothing, the glance stopped, its opening gone; no failure of it, the page to be begun
 *  again */
const LET_GO = Symbol('let go')
/** a translation comes over its original in this fade */
const FADE: [Keyframe[], number] = [[{ opacity: 0 }, { opacity: 1 }], 240]

/** the glances of a visit, drawn for the pages the reader has in view. `run` is the one signal they go by, stopped until it is
 *  told: on, their work goes on from the page the reader is at then; off, none is begun, asked or told, no clock is left, and
 *  what is drawn stands (told again as it is, it judges anew: the reader is at another page). `dispose` ends them (another
 *  target, the reader closed) */
export function glance(d: GlanceDeps): { run(on: boolean): void; setClasses(): void; dispose(): void } {
  let running = false
  /** each page of one opening of the original (`of`, its document): the pages of another opening are read anew from its
   *  own text, and none read from one document is put over another. Nothing but the page read says two openings show the
   *  same page: PDF.js's fingerprint is a file's first ID, or its first bytes, and two files of other pages may share it
   *  (the tab's file and our copy, after a mismatch) */
  let pages = new Map<number, At>()
  let of: PDFDocumentProxy | null = null
  /** the settings the pages are read by; what was laid by those before stands where it stands until its page's own is laid, and
   *  is never drawn again: that is laid of what the host has answered, for a page not to be asked too */
  let by = d.classes()
  const stale = (n: number) => (pages.get(n)?.laid ?? { by }).by !== by
  /** the host's answer for each unit asked (null: it answered none), kept for the glance: a unit's id is of its content
   *  (format's unitId), so a block read again from another opening is asked again only where its words are others */
  const rows = new Map<string, Row | null>()
  /** the asks sent of each page in the visit, whatever the opening */
  const asks = new Map<number, number>()
  // (the moments, kept as moments whatever stops meanwhile: `clock.now()`)
  /** the moment each page in view has stayed long enough to be begun, counted from its coming into view or the glance's
   *  going on, whichever is later */
  const stay = new Map<number, number>()
  /** the moment a page of this opening refused for a while may be asked again, kept once it is past */
  const notYet = new Map<number, number>()
  /** the moment any page may be asked again, every page refused (Infinity: not in this visit) */
  let notBefore = 0
  /** the ask on its way, given up with the glance or where no answer has come in ASK_MS; null: none */
  let asking: AbortController | null = null
  /** the one timer of what waits, at the next of those moments (the ask on its way has its own, its ASK_MS) */
  let alarm = 0
  const clock = ownedClock()
  const note = (n: number, step: string) => d.note?.(`p${n}.${step}`)
  /** whether page n may be begun now, or asked at its turn */
  const ready = (n: number) =>
    running && (d.may(n) ? notBefore <= clock.now() && (stay.get(n) ?? Infinity) <= clock.now() : stale(n))
  /** whether page n is to be begun, or begun again: ready, with nobody at it, and not laid of all its answers */
  const due = (n: number) => {
    const at = pages.get(n)
    return ready(n) && !at?.task && at?.lacks !== false
  }
  /** whether work of page n of the opening of `doc` goes on */
  const live = (n: number, doc: PDFDocumentProxy) => running && (d.may(n) || stale(n)) && d.doc() === doc
  /** page n's turn given up, its task ended */
  const letGo = (n: number, task: Task, why: string) => {
    note(n, `ask.${why}`)
    task.turn?.drop(LET_GO)
    task.turn = undefined
  }
  /**
   * Everything judged anew, at each event and at the next moment something waits for: the pages that wait their turn and are
   * ready no more let go unasked, the pages ready and not begun begun, the one place given, the page the reader is at told.
   * The place, where it is free, is the page's the reader is at first, then the others' in their order. A page refused waits
   * for its moment, and so does any page refused before while the reader's own waits for its moment (what refuses the two is
   * mostly one engine's state: the reader's page is the first asked when it ends, and the server is sent one page's asks
   * meanwhile, not each page's). A page the stack tells in view still and that stands there no more is passed over: the
   * stack's word of it is on its way, late where a pane is back on screen at another place
   */
  const step = () => {
    clock.clear(alarm)
    const now = clock.now()
    const why = (n: number) => (!running || !d.may(n) ? 'paused' : notBefore > now ? 'stopped' : 'away')
    for (const [n, { task }] of pages) if (task?.turn && !ready(n)) letGo(n, task, why(n))
    if (!running) return
    // (its cover judged again, which begins it: a page drawn before it was ready has no drawing to be begun at)
    for (const n of [...stay.keys()]) if (due(n)) d.stack.covers(n)
    const main = d.stack.main()
    const early = (n: number) => (notYet.get(n) ?? 0) > now
    const [next] = [...pages]
      .flatMap(([n, { task }]) => (task?.turn ? [{ n, task }] : []))
      .filter(({ n }) => !early(n) && !(early(main) && notYet.has(n)) && d.stack.stands(n))
      .sort((a, b) => Number(b.n === main) - Number(a.n === main) || a.n - b.n)
    if (next && !asking) {
      asking = new AbortController()
      next.task.turn?.go(asking)
      next.task.turn = undefined
    }
    const laid = pages.get(main)?.laid
    const doc = of
    // (a translation is before its reader once a line of it hangs on the page: something in the drawing its slot has)
    if (laid && !laid.told && d.stack.page(main)?.querySelector('[data-axt-glance] > *') && d.doc() === doc) {
      laid.told = true
      // (a turn later: the stack may be putting it in place, and nothing of its own is to be asked from within that)
      queueMicrotask(() => d.doc() === doc && d.told?.(main))
    }
    const ahead = Math.min(...[notBefore, ...stay.values(), ...notYet.values()].filter((x) => x > now))
    if (ahead < Infinity) alarm = clock.later(step, Math.min(Math.ceil(ahead - now), 2 ** 31 - 1))
  }
  /** each page's comings into view, counted (the record's: the first three told with their goings) */
  const ins = new Map<number, number>()
  const seen = (n: number, on: boolean) => {
    const i = (ins.get(n) ?? 0) + Number(on)
    ins.set(n, i)
    if (i && i <= 3) note(n, `${on ? 'in' : 'out'}${i}`)
    if (!on) stay.delete(n)
    else if (running && !stay.has(n)) stay.set(n, clock.now() + d.stayMs)
    step()
  }
  // (a page of the layer shown in a slot: the glance's end there, and the one moment a page with none has)
  const unshown = d.note ? d.stack.on('shown', ({ n, key }) => key.startsWith('laid:') && note(n, 'final')) : null
  /** what a refused ask of page n of the opening of `doc` leaves to do, by the host's word of it (`e`, the throw), its moment
   *  kept: LET_GO where the page is to be asked again, now that it is told when; else the throw the page ends with */
  function refused(e: unknown, n: number, i: number, late: boolean, doc: PDFDocumentProxy): unknown {
    const r = (e ?? {}) as Partial<GlanceRefusal>
    // (nothing said of a time: the network's failure, or no answer in ASK_MS)
    const after =
      r.afterMs === undefined ? AGAIN_MS : typeof r.afterMs === 'number' && r.afterMs >= 0 ? r.afterMs : null
    const all = r.scope === 'all'
    const what = typeof r.status === 'number' ? `s${r.status}` : late ? 'timeout' : 'net'
    note(n, `err${i}.${what}.${after === null ? 'never' : `after${after}`}${all ? '.all' : ''}`)
    const until = after === null ? Infinity : clock.now() + after
    // (every page's, the visitor's: those that wait are let go and none is begun until its moment, this page among them)
    if (all) notBefore = until
    else if (d.doc() !== doc) return LET_GO
    else if (after === null || i >= PAGE_ASKS) return e
    else notYet.set(n, until)
    return LET_GO
  }
  /** the host's rows with page n's units in: those it has not answered asked of it at the page's turn, and again while it is
   *  refused for a while, none where the host has answered all of it already. Throws LET_GO where the page is let go: unasked at
   *  its turn, or its opening gone */
  async function rowsOf(units: readonly Unit[], n: number, at: At, doc: PDFDocumentProxy): Promise<typeof rows> {
    const todo = () => units.filter((u) => !rows.has(u.id))
    if (!todo().length) note(n, 'ask.held')
    while (todo().length && d.may(n)) {
      // (read late, its opening gone: it takes no turn)
      if (d.doc() !== doc) {
        note(n, 'ask.gone')
        throw LET_GO
      }
      if (asking) note(n, 'wait')
      const late = await new Promise<AbortController>((go, drop) => {
        at.task = { turn: { go, drop } }
        step()
      })
      try {
        // (read at its turn: what it lacked as it began to wait may have been answered for another page since)
        const asked = todo()
        if (!asked.length || !d.may(n)) {
          note(n, 'ask.held')
          break
        }
        const i = (asks.get(n) ?? 0) + 1
        // (its asks spent and an answer lacking still: the page is left; what is held needs none, whichever ask brought it)
        if (i > PAGE_ASKS) {
          note(n, 'ask.spent')
          throw new Error('glance: asks spent')
        }
        asks.set(n, i)
        const timer = clock.later(() => late.abort(), ASK_MS)
        try {
          note(n, `ask${i}.u${asked.length}`)
          const got = await d.ask(asked, n, late.signal)
          for (const u of asked) rows.set(u.id, got.find((r) => r.id === u.id) ?? null)
          note(n, `ans${i}.ok${asked.filter((u) => rows.get(u.id)?.ok).length}of${asked.length}`)
        } catch (e) {
          const then = refused(e, n, i, late.signal.aborted, doc)
          if (then !== LET_GO || !ready(n) || !live(n, doc)) throw then
        } finally {
          clock.clear(timer)
        }
      } finally {
        asking = null
        step()
      }
    }
    at.lacks = todo().length > 0
    return rows
  }
  /** page n of the opening of `doc` begun: read, asked and laid by a task of its own, which writes the page only while the
   *  page is still its own. What is laid of it already stands meanwhile, and after where no other comes of it */
  function begin(n: number, doc: PDFDocumentProxy) {
    const mine = pages
    const at: At = { task: {}, lacks: false, laid: mine.get(n)?.laid }
    mine.set(n, at)
    void layPage(
      d,
      doc,
      n,
      (units) => rowsOf(units, n, at, doc),
      () => live(n, doc),
      (x) => note(n, x),
    )
      .then((l) => {
        if (mine.get(n) !== at || !(l || stale(n))) return
        // (the one before it off, and its own put in its place: one task, nothing of the original seen between)
        const again = !!at.laid
        at.laid = undefined
        if (again) d.stack.covers(n)
        if (!l) return
        at.laid = { ...l, by, again }
        d.stack.covers(n)
      })
      // (let go: to be read again; failed, or refused for good: nothing more is asked of it)
      .catch((e) => {
        at.lacks = e === LET_GO ? undefined : false
      })
      .finally(() => {
        at.task = undefined
        // (what it was laid without may be asked by now)
        if (at.lacks && due(n)) d.stack.covers(n)
      })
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
      for (const [m, { task }] of pages) if (task?.turn) letGo(m, task, 'gone')
      pages = new Map()
      of = doc
      notYet.clear()
    }
    if (drawn && due(n)) {
      // (a page drawn, ready and not begun says why: no original)
      if (!doc) note(n, 'skip.nodoc')
      else {
        note(n, 'px.view')
        begin(n, doc)
      }
    }
    const l = pages.get(n)?.laid
    if (!l) return null
    return (canvas, vp, signal) => {
      if (l.by !== by) return null
      if (vp.rotation % 360 || !canvas.width) {
        note(n, 'draw.turned')
        return null
      }
      // (the stack's own task: whatever fails of a glance here, a device out of room for a canvas first, is no cover, and the
      // stack goes on to the page's final one)
      try {
        const el = draw(
          l,
          canvas,
          vp,
          d,
          (x) => note(n, x),
          signal,
          () => queueMicrotask(step),
        )
        l.drawn = true
        return el
      } catch {
        note(n, 'draw.failed')
        return null
      }
    }
  }
  // (the pages in view as the glance's code comes, then each page as it comes into view and goes from it)
  for (let n = 1; n <= d.stack.pages; n++) if (d.stack.inView(n)) seen(n, true)
  const unview = d.stack.on('view', ({ n, on }) => seen(n, on))
  /** the settings may be others (`classes`): every page anew by those now, the ones in view first; what is answered is held, what
   *  is under way writes nothing */
  const setClasses = () => {
    if (sameClasses(by, d.classes())) return
    by = d.classes()
    for (const [n, { task, laid }] of pages) {
      if (task?.turn) letGo(n, task, 'classes')
      pages.set(n, { laid })
    }
    step()
  }
  const run = (on: boolean) => {
    if (on && !running) {
      // (from the page the reader is at, at once, though the stack may not have told it in view yet; the others stay their
      // time anew, those of a place left among them until the stack tells them gone)
      const now = clock.now()
      for (let n = 1; n <= d.stack.pages; n++) if (d.stack.inView(n)) stay.set(n, now + d.stayMs)
      if (d.stack.main()) stay.set(d.stack.main(), now)
    }
    running = on
    step()
  }
  return {
    run,
    setClasses,
    dispose() {
      run(false)
      asking?.abort()
      clock.dispose()
      unview()
      unshown?.()
      d.stack.coverOf = null
      d.stack.covers()
    },
  }
}

/** the page read, its blocks asked of the host at the page's turn (`rowsOf`) and laid once their faces are in; null where
 *  nothing of it is laid. Throws LET_GO where its work goes on no more (`live`): the page is begun again once it may be, and
 *  has the rows answered meanwhile */
async function layPage(
  d: GlanceDeps,
  doc: PDFDocumentProxy,
  n: number,
  rowsOf: (units: readonly Unit[]) => Promise<ReadonlyMap<string, Row | null>>,
  live: () => boolean,
  note: (step: string) => void,
): Promise<Omit<Laid1, 'by'> | null> {
  const [original, layers] = await Promise.all([doc.getPage(n), doc.getOptionalContentConfig()])
  const { blocks: all, lines, gone, things, lacks } = blocksOfPage(original, d.ops, layers)
  // (the page went as it was begun, and its list or its faces with it: no page with nothing to draw, but one to be begun again
  // once drawn)
  if (lacks) {
    note(`read.no${lacks}`)
    throw LET_GO
  }
  // (what the reader's settings leave the original's on the final page is so here: a translation never goes back to English)
  const blocks = all.filter((b) => b.of.every((kind) => kindShown(kind, d.classes())))
  if (!blocks.length) {
    note('read.none')
    return null
  }
  const part = partOf(n, blocks, lines, things)
  // (each unit asked once: two blocks of the same content share its answer; a page of names alone asks nothing. A refusal is
  // the page's, taken where it is awaited. Prose first: a host takes so much of a page and no more, in this order)
  const first = [...blocks.filter((b) => !b.of.length), ...blocks.filter((b) => b.of.length)]
  const units = [...new Map(first.flatMap((b) => ('unit' in b ? [[b.unit.id, b.unit] as const] : []))).values()]
  note(`read.b${blocks.length}.u${units.length}`)
  const got = rowsOf(units)
  got.catch(() => {})
  const lay = await d.lay
  /** the rows a lay takes from `rows` (a unit the host answered none for has none: it stays the original's) */
  const from = (rows: ReadonlyMap<string, Row | null>) => ({
    get: (id: string) => rows.get(id) ?? undefined,
    done: true,
  })
  /** the faces a lay over `rows` waits for, asked while its work goes on */
  const faces = (rows: ReadonlyMap<string, Row | null>) =>
    layAhead(lay, part, from(rows), (fs, wanted) => d.served.faces.ready(fs, wanted), live)
  // (while the answer comes, the faces its Latin will be set in: those a lay of the blocks' own words waits for; wanted still
  // once it is in, since the lay below may wait for the same ones), and how the reader's text is drawn, the final pages' too)
  const own = units.map((u) => [u.id, { id: u.id, ok: true, content: u.content, by: '' } as Row] as const)
  void faces(new Map(own))
  void decidedFor(d.root, d.served.faces)
  const rows = new Map(await got)
  // (a formula on lines of its own stays where the page has it: a translation that has two of them the other way about says
  // of each what the other is)
  for (const b of blocks) {
    const kept = b.els.flatMap(([id, e]) => (e.keep ? [id] : []))
    const row = 'unit' in b ? rows.get(b.unit.id) : null
    if (row?.ok && `${elsIn(row.content).filter((id) => kept.includes(id))}` !== `${kept}`) rows.set(row.id, null)
  }
  note('faces')
  await faces(rows)
  if (!live()) {
    note('nolay.stopped')
    throw LET_GO
  }
  const page = lay(part, from(rows))
  const laid = page.members.filter((m) => m.state === 'laid')
  const stands = page.wait.faces.length ? [] : standing(laid, blocks, lines)
  const members = stands.map((b) => b.m)
  note(
    page.wait.faces.length
      ? `nolay.faces${page.wait.faces.length}`
      : `${members.length ? `laid.m${members.length}` : 'nolay.none'}.x${laid.length - members.length}`,
  )
  if (!members.length) return null
  const taken = new Map(stands.map((b) => [b.m, b.own]))
  const stay = inkBeside(lines, [...taken.values()])
  // (every letter that is no formula's, whatever its line or its face: none is cut along with one, paint.ts cropsOf)
  const math = new Set(blocks.flatMap((b) => b.math))
  const words = lines.flatMap((l) => l.runs.filter((r) => r.at.length && !math.has(r)))
  const layer = (members: Laid[]): Layer => ({
    members,
    covers: members.flatMap((m) => coversOf(taken.get(m) as Own, stay)),
  })
  const now: Laid[] = []
  const late: Laid[] = []
  for (const m of members) (legible(part.flows[m.ord]?.[0]?.style.fill) ? now : late).push(m)
  return {
    page: { ...page, members, inks: words.map((r): Ink => [n, ...r.ink, 0]) },
    now: layer(now),
    late: layer(late),
    original,
    gone,
  }
}

/** the glance of a page: its originals covered, their translations over it, and their formulas' crops on a canvas. The covers are
 *  white as it is drawn, and take the page without its text once that is painted: a translation never waits for what it
 *  stands on, but one in a colour white does not show, whose original stands until then. Where that could not be painted, the
 *  covers stay white and those originals stay. That page is this drawing's own, given up with it (`signal`). `hung` hears of
 *  each layer put on the page, at once or later: a page all of whose translations wait has none before it, and says so.
 *
 *  Its formulas are arXiv's page's own pixels, cut by the final page's hand (paint.ts): from the canvas its slot shows, again as
 *  that is drawn at another scale, and where PDF.js's cap leaves it coarser than the screen, those in view and a quarter of it
 *  round them from the page drawn anew there at the screen's own, in the scheduler's turn */
function draw(
  l: Laid1,
  canvas: HTMLCanvasElement,
  vp: PageViewport,
  d: GlanceDeps,
  note: (step: string) => void,
  over: AbortSignal,
  hung: () => void,
): HTMLElement {
  // (given up by the stack, or by itself where its formulas cannot be had)
  const given = new AbortController()
  const signal = AbortSignal.any([over, given.signal])
  const el = document.createElement('div')
  el.className = 'axt-over'
  el.dataset.axtGlance = ''
  el.style.zIndex = '1'
  const [x0, y0, x1, y1] = vp.viewBox as Box
  el.style.setProperty('--axt-frame-w', `calc(var(--total-scale-factor) * ${x1 - x0}px)`)
  el.style.setProperty('--axt-frame-h', `calc(var(--total-scale-factor) * ${y1 - y0}px)`)
  // (its box the frame too, not the page's, floored: the formulas drawn anew lie in it by shares of the frame)
  el.style.width = 'var(--axt-frame-w)'
  el.style.height = 'var(--axt-frame-h)'
  const layersOf = ({ members, covers }: Layer) =>
    members.length ? [[underOf(covers, vp), svgOf({ ...l.page, members }, vp, d.served.faces, d.lang())] as const] : []
  const now = layersOf(l.now)
  const late = layersOf(l.late)
  const pageOf = async () => ({ render: (how) => redrawn(l.original, how) }) as PDFPageProxy
  /** what its formulas are to be cut for, as last told: the blocks that are hung, the canvas the slot shows and its place there,
   *  and the part of it in view */
  let want = { page: { ...l.page, members: l.now.members }, from: canvas, vp, seen: null as Box | null }
  /** what they are cut for: the whole page's (`base`) from that canvas, and those of a part of it drawn anew over them (`at`,
   *  device pixels at `scale`) */
  let had: typeof want | null = null
  let base: HTMLCanvasElement | null = null
  let fine: { scale: number; at: Box; el: HTMLCanvasElement } | null = null
  let busy = false
  /** the part to be drawn anew now: none where the slot's canvas is as sharp as the screen, or `has` holds all that is in view */
  const lacks = (has: typeof fine) => {
    const { from, vp, seen } = want
    const dpr = devicePixelRatio
    if (!base || !seen || from.width > 0.99 * vp.width * dpr) return null
    const [x0, y0, x1, y1] = seen.map((v) => Math.round(v * dpr)) as Box
    const scale = vp.scale * dpr
    if (has?.scale === scale && has.at[0] <= x0 && has.at[1] <= y0 && has.at[2] >= x1 && has.at[3] >= y1) return null
    const more = Math.round((y1 - y0) / 4)
    const at: Box = [x0, Math.max(0, y0 - more), x1, Math.min(Math.round(vp.height * dpr), y1 + more)]
    const px = [at[2] - at[0], at[3] - at[1]] as const
    return { scale, at, area: { left: at[0] / dpr, top: at[1] / dpr, width: px[0] / dpr, height: px[1] / dpr, px } }
  }
  /** the one place they are cut: what is to be against what stands, before a cut and after it. One that comes late is let go, and
   *  the next is by the latest told. None once the canvas they are cut from is let go (the final page in its place, the cover on
   *  its way out): they stand as they are */
  const fit = async (): Promise<void> => {
    const { page, from, vp } = want
    if (signal.aborted || !from.width) return
    if (had?.page !== page || had.from !== from) {
      const mine = want
      had = mine
      const round = roundOf(from.closest<HTMLElement>('.page'))
      const [w, h] = cropGrid(vp, { sx: 1, sy: 1 }, round).css
      const scale = { sx: from.width / w, sy: from.height / h }
      const next = await cropsFor(page, pageOf, vp, null, scale, signal, round, from).catch((e) => {
        // (what stands is of those before: cut anew as they are next told)
        if (had === mine) had = null
        throw e
      })
      if (signal.aborted || had !== mine) return next ? dropCanvas(next) : undefined
      for (const was of [base, fine?.el]) if (was) dropCanvas(was)
      ;[base, fine] = [next, null]
      if (next) el.append(next)
    }
    if (busy || !lacks(fine)) return
    busy = true
    let asked = want
    const draw = async () => {
      asked = want
      const [to, of, { page, vp }] = [lacks(fine), base, asked]
      const el = to && (await detailCropsFor(page, pageOf, vp, null, to.area, signal))
      return el && of && { ...to, el, of, hole: holeOf(to.area, vp) }
    }
    const next = await d.stack.turn(page.page, d.stack.showing(page.page) ?? '', signal, draw).catch(() => null)
    busy = false
    // (none drawn: asked for again where another part is to be meanwhile, else as the page is next looked at)
    if (!next) return want === asked ? undefined : fit()
    if (signal.aborted || !want.from.width || next.of !== base || lacks(next)) {
      dropCanvas(next.el)
      return fit()
    }
    next.of.style.clipPath = next.hole
    if (fine) dropCanvas(fine.el)
    fine = next
    el.append(next.el)
  }
  // (in the task it is drawn in; a page that cannot have its formulas stays arXiv's)
  const told = (now: Partial<typeof want>) => {
    want = { ...want, ...now }
    fit().catch(() => {
      note('draw.failed')
      if (had || base) return
      el.remove()
      given.abort()
    })
  }
  const off = d.stack.on('area', ({ n, seen: [x0, y0, x1, y1], pixels }) => {
    const vp = d.stack.viewport(n)
    if (n !== l.page.page || !pixels || !vp) return
    // (what is on the page of it: no drawing reaches past the page's edge to hold more)
    told({
      from: pixels,
      vp,
      seen: [Math.max(0, x0), Math.max(0, y0), Math.min(vp.width, x1), Math.min(vp.height, y1)],
    })
  })
  signal.addEventListener('abort', off)
  signal.addEventListener('abort', () => {
    dropAll(el)
    for (const [under] of late) dropCanvas(under)
  })
  told({})
  // (the covers of all under every translation)
  const hang = ([under, over]: (typeof now)[number]) => {
    el.prepend(under)
    el.append(over)
    note(`shown.b${l.page.members.length}`)
    hung()
  }
  now.forEach(hang)
  // (its text and its formulas come in one fade at the first drawing of this read of the page, those that wait for their ground
  // as they come: once an opening of the original, with something of it to draw)
  const first = !l.drawn && !l.again
  const fade = (x: Element) => first && x.animate(...FADE)
  fade(el)
  void bareOf(l.original, l.gone, signal, (bare) => {
    // (on its way out over the final page: it goes as it stands, its formulas too)
    if (!want.from.width) return
    for (const [under] of [...now, ...late]) {
      // (in the covers' own pixels: where the page is white under its text, none of them changes)
      const ctx = under.getContext('2d') as CanvasRenderingContext2D
      ctx.globalCompositeOperation = 'source-atop'
      ctx.drawImage(bare, 0, 0)
    }
    late.forEach(hang)
    if (cropsOf({ ...l.page, members: l.late.members }, { x: 1, y: 1 }).length) told({ page: l.page })
    late.flat().forEach(fade)
  }).then(
    () => note('ground'),
    () => note('noground'),
  )
  return el
}

/** these covers in white, on a canvas of the page's place: where the crops lie and dimmed with the page as they are, but with no
 *  blend of theirs */
function underOf(covers: Box[], vp: PageViewport): HTMLCanvasElement {
  const own = vp.clone({ scale: BARE_SCALE })
  const under = document.createElement('canvas')
  under.width = own.width
  under.height = own.height
  under.className = 'axt-crops'
  under.style.mixBlendMode = 'normal'
  under.style.setProperty('--axt-crops-w', `calc(var(--total-scale-factor) * ${under.width / BARE_SCALE}px)`)
  under.style.setProperty('--axt-crops-h', `calc(var(--total-scale-factor) * ${under.height / BARE_SCALE}px)`)
  const ctx = under.getContext('2d') as CanvasRenderingContext2D
  ctx.fillStyle = '#fff'
  // (one path: no edge between two boxes that meet)
  ctx.beginPath()
  for (const [a, b, c, e] of covers.map((box) => onto(own, box))) ctx.rect(a, b, c - a, e - b)
  ctx.fill()
  return under
}

/** the elements of a translation, in its order */
const elsIn = (all: readonly OutPiece[]): string[] =>
  all.flatMap((p) => (p.t === 'span' ? elsIn(p.content) : p.t === 'el' ? [p.id] : []))
/** the lines a laid block takes from the page, in the order they stand one under another, and its formulas: its text's, and its
 *  label's where the typesetter has moved it or named it anew (Laid.off, its label's group) */
type Own = { lines: L[]; els: Block['els'] }
function ownOf(m: Laid, blocks: Block[]): Own {
  const b = blocks[m.ord] as Block
  const label = m.off & 4 && b.label ? [b.label.line] : []
  return { lines: [...label, ...b.lines], els: b.els.filter(([, e]) => !e.keep) }
}
/** what a translation is drawn over: the ink of each of its lines, down to the next line's where that stands under it (the
 *  leading between two lines is the block's too), and of each of its elements, a hair wider (page points, y up) where the ink
 *  of a line that stays the original's (`stay`) leaves room */
const coversOf = (b: Own, stay: readonly Box[]): Box[] =>
  [
    ...b.lines.flatMap(({ ink: [x0, y0, x1, y1], held }, i): Box[] => {
      const next = b.lines[i + 1]
      return held ? [] : [[x0, next && !next.held && next.ink[3] < y1 ? Math.min(y0, next.ink[3]) : y0, x1, y1]]
    }),
    ...b.els.flatMap(([, e]) => e.ink.map((i): Box => [i[1], i[2], i[3], i[4]])),
  ].map((box) => widened(box, stay, 1.5))
/** the ink of the lines that stay the original's where the blocks `own` are drawn */
function inkBeside(lines: L[], own: Own[]): Box[] {
  const gone = new Set(own.flatMap((b) => b.lines))
  return lines.filter((l) => !gone.has(l)).flatMap((l) => l.runs.filter((r) => r.at.length).map((r) => r.ink))
}

const meet = (a: Box, b: Box) =>
  Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
/** whether one of the lines stands over one of the others: by the place of a character, as wide as the lower of the two is high, or
 *  by a seventh of the smaller where that is less */
const falls = (lines: Box[], others: Box[]) =>
  lines.some((p) =>
    others.some(
      (q) => meet(p, q) > Math.min(0.15 * meet(p, p), 0.15 * meet(q, q), (p[3] - p[1]) ** 2, (q[3] - q[1]) ** 2),
    ),
  )
/** the blocks that may be drawn, by the laid page alone: none whose cover would stand over the ink of a line that stays the
 *  original's, none with a line that would stand over that ink, or over another block's (the one of fewer characters goes). A
 *  block that goes uncovers its original, so the blocks that stay are read again until none goes */
function standing(laid: Laid[], blocks: Block[], lines: L[]): { m: Laid; own: Own }[] {
  let kept = laid.map((m) => {
    const size = m.fit?.size ?? 10
    return {
      m,
      own: ownOf(m, blocks),
      n: m.lines.reduce((n, [, , , items]) => n + items.reduce((c, it) => c + ('s' in it ? it.s.length : 0), 0), 0),
      // (a line's band: its glyphs' body, the accents and the descenders aside)
      lines: m.lines.map(([y, x0, x1]): Box => [x0, y - 0.08 * size, x1, y + 0.67 * size]),
    }
  })
  for (let was = -1; was !== kept.length; ) {
    was = kept.length
    const all = kept
    const stay = inkBeside(
      lines,
      all.map((b) => b.own),
    )
    kept = all.filter(
      (b) =>
        !coversOf(b.own, stay).some((c) => stay.some((s) => Math.max(...between(c, s)) < -0.2)) &&
        !falls(b.lines, stay) &&
        !all.some((o) => (o.n > b.n || (o.n === b.n && o.m.ord < b.m.ord)) && falls(b.lines, o.lines)),
    )
  }
  return kept
}
