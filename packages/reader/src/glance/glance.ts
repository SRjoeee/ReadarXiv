// The glance (prototype, behind Host.glance, off where the host gives none): while a cold open waits for its layer, the page
// the reader is at in the right pane shows arXiv's page with its blocks laid again in the translation, as the final page will
// be, so that the reader reads a page and not a blank. A page, once the right pane has drawn it and the reader has it in view,
// is read off its own text (read.ts), its blocks sent to the host's glance (our server, never a third party from the browser),
// laid by the reader's own typesetter, and drawn in an overlay of its slot: each laid block's lines covered in white, its
// translation drawn, its formulas cut from the page's drawing. Before it is drawn it checks itself (badOf): a block whose
// lines would fall on another block's, or over ink of the page that still shows (a figure's words translated over its
// drawing), stays the original's.
//
// The glance goes on or is stopped, and nothing else. It goes on while three things hold at once: the document is in the
// foreground, the right pane shows the translation, and no layer is in (reader.ts `glanceMay` joins them, the one word this
// module is told: `run`). Stopped, no page is begun, asked or asked again, none is told as read and no timer waits; an ask on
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
// where every page is refused; `.faces` (answered, its faces waited for), `.laid.m<blocks>`, or `.nolay.stopped`,
// `.nolay.faces<n>`, `.nolay.none`; `.shown.b<blocks>.x<taken out>` (first drawn), or `.draw.none.x<taken out>`,
// `.draw.turned`; `.final` (a page of the layer shown in its slot, glanced or not).
import type { Row, Unit } from '@readarxiv/format'
import type { OPS, PageViewport, PDFDocumentProxy } from 'pdfjs-dist'
import { kindShown, sameClasses } from '../compose/classes.ts'
import { type Lay, type Laid, layAhead, type Page } from '../compose/page.ts'
import { svgOf } from '../compose/paint.ts'
import type { Served } from '../compose/served.ts'
import { decidedFor } from '../compose/text-rendering.ts'
import { ownedClock } from '../stack/clock.ts'
import type { Stack } from '../stack/stack.ts'
import type { Box } from './glyphs.ts'
import { between, type Block, blocksOfPage, type L, partOf, widened } from './read.ts'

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
/** a page's glance: its page laid, the blocks its self-check took out at its first drawing (none before it: every drawing
 *  of it after shows the same blocks), and, once drawn, whether its reader has had it before them (told); `again`: in the
 *  place of the page's glance by other settings */
type Laid1 = { page: Page; blocks: Block[]; lines: L[]; bad?: Set<number>; told?: boolean; again?: boolean }
/** a page's work, its own (a page begun again is another's): its turn to ask waited for, what lets it go on or go unasked */
type Task = { turn?: { go(by: AbortController): void; drop(why: symbol): void } }
/** a page of an opening: worked on by `task` (read, asked, laid), laid, or read with nothing of it to draw (no block, no lay,
 *  refused for good). No entry: not begun, or let go to be begun again */
type At = { task: Task } | { laid: Laid1 } | { none: true }
/** a page let go undone: its turn come to nothing, the glance stopped, its opening gone; no failure of it, the page to be begun
 *  again */
const LET_GO = Symbol('let go')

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
  /** the settings the pages are read by; what was laid by those before, each shown until its page's own is laid */
  let by = d.classes()
  const before = new Map<number, Laid1>()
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
  const ready = (n: number) => running && notBefore <= clock.now() && (stay.get(n) ?? Infinity) <= clock.now()
  /** whether work of the opening of `doc` goes on */
  const live = (doc: PDFDocumentProxy) => running && d.doc() === doc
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
    const why = !running ? 'paused' : notBefore > now ? 'stopped' : 'away'
    for (const [n, at] of pages) if ('task' in at && at.task.turn && !ready(n)) letGo(n, at.task, why)
    if (!running) return
    // (its cover judged again, which begins it: a page drawn before it was ready has no drawing to be begun at)
    for (const n of [...stay.keys()]) if (ready(n) && !pages.has(n)) d.stack.covers(n)
    const main = d.stack.main()
    const early = (n: number) => (notYet.get(n) ?? 0) > now
    const [next] = [...pages]
      .flatMap(([n, at]) => ('task' in at && at.task.turn ? [{ n, task: at.task }] : []))
      .filter(({ n }) => !early(n) && !(early(main) && notYet.has(n)) && d.stack.stands(n))
      .sort((a, b) => Number(b.n === main) - Number(a.n === main) || a.n - b.n)
    if (next && !asking) {
      asking = new AbortController()
      next.task.turn?.go(asking)
      next.task.turn = undefined
    }
    const at = pages.get(main)
    const doc = of
    if (at && 'laid' in at && at.laid.told === false && d.doc() === doc) {
      at.laid.told = true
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
  async function rowsOf(units: readonly Unit[], n: number, task: Task, doc: PDFDocumentProxy): Promise<typeof rows> {
    const todo = () => units.filter((u) => !rows.has(u.id))
    if (!todo().length) note(n, 'ask.held')
    while (todo().length) {
      // (read late, its opening gone: it takes no turn)
      if (d.doc() !== doc) {
        note(n, 'ask.gone')
        throw LET_GO
      }
      if (asking) note(n, 'wait')
      const late = await new Promise<AbortController>((go, drop) => {
        task.turn = { go, drop }
        step()
      })
      try {
        // (read at its turn: what it lacked as it began to wait may have been answered for another page since)
        const asked = todo()
        if (!asked.length) {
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
          if (then !== LET_GO || !ready(n) || !live(doc)) throw then
        } finally {
          clock.clear(timer)
        }
      } finally {
        asking = null
        step()
      }
    }
    return rows
  }
  /** page n of the opening of `doc` begun: read, asked and laid by a task of its own, which writes the page only while the
   *  page is still its own */
  function begin(n: number, doc: PDFDocumentProxy) {
    const mine = pages
    const at: At = { task: {} }
    mine.set(n, at)
    const write = (x: At | null, read = false) => {
      if (mine.get(n) !== at) return
      // (the one before it off, and its own put in its place below: one task, nothing of the original seen between)
      const again = read && before.delete(n)
      if (again) d.stack.covers(n)
      if (x) mine.set(n, x)
      else mine.delete(n)
      // (a page with nothing to draw has no word for the stack)
      if (!x || !('laid' in x)) return
      x.laid.again = again
      d.stack.covers(n)
    }
    void layPage(
      d,
      doc,
      n,
      (units) => rowsOf(units, n, at.task, doc),
      () => live(doc),
      (x) => note(n, x),
    ).then(
      (l) => write(l ? { laid: l } : { none: true }, true),
      (e) => write(e === LET_GO ? null : { none: true }),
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
      for (const [m, at] of pages) if ('task' in at && at.task.turn) letGo(m, at.task, 'gone')
      pages = new Map()
      before.clear()
      of = doc
      notYet.clear()
    }
    const at = pages.get(n)
    if (!at && drawn && ready(n)) {
      // (a page drawn, ready and not begun says why: no original)
      if (!doc) note(n, 'skip.nodoc')
      else {
        note(n, 'px.view')
        begin(n, doc)
      }
    }
    const l = at && 'laid' in at ? at.laid : before.get(n)
    if (!l) return null
    return (canvas, vp) => {
      if (vp.rotation % 360 || !canvas.width) {
        note(n, 'draw.turned')
        return null
      }
      const first = !l.bad
      const laid = l.page.members.filter((m) => m.state === 'laid')
      l.bad ??= badOf(laid, l, canvas, vp)
      // (a page its check leaves no block of has no glance: nothing made or put over it, no fade, nothing told of a
      // translation to read; the check's word of it kept as of any page)
      const page = { ...l.page, members: laid.filter((m) => !l.bad?.has(m.ord)) }
      if (!page.members.length) {
        note(n, `draw.none.x${l.bad.size}`)
        return null
      }
      const el = draw(page, l, canvas, vp, d)
      if (first) {
        note(n, `shown.b${page.members.length}.x${l.bad.size}`)
        // (its text and its formulas come in one fade at the first drawing of this read of the page: once an opening of the
        // original, with something of it to draw)
        if (!l.again) el.animate([{ opacity: 0 }, { opacity: 1 }], 240)
        l.told = false
        queueMicrotask(step)
      }
      return el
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
    for (const [n, at] of pages)
      if ('laid' in at) before.set(n, at.laid)
      else if ('task' in at && at.task.turn) letGo(n, at.task, 'classes')
    pages.clear()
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
): Promise<Laid1 | null> {
  const { blocks: all, lines, lacks } = blocksOfPage(await doc.getPage(n), d.ops)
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
  const part = partOf(n, blocks, lines)
  // (each unit asked once: two blocks of the same content share its answer; a page of names alone asks nothing. A refusal is
  // the page's, taken where it is awaited)
  const units = [...new Map(blocks.flatMap((b) => ('unit' in b ? [[b.unit.id, b.unit] as const] : []))).values()]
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
  const rendered = decidedFor(d.root, d.served.faces)
  const rows = await got
  note('faces')
  await Promise.all([faces(rows), rendered])
  if (!live()) {
    note('nolay.stopped')
    throw LET_GO
  }
  const page = lay(part, from(rows))
  const laid = page.members.filter((m) => m.state === 'laid').length
  note(page.wait.faces.length ? `nolay.faces${page.wait.faces.length}` : laid ? `laid.m${laid}` : 'nolay.none')
  return !page.wait.faces.length && laid ? { page, blocks, lines } : null
}

/** the glance of `page` (the laid page's blocks the self-check lets stand): one SVG, their originals covered in white
 *  and their translations over it, and their formulas' crops on a canvas */
function draw(page: Page, of: Laid1, canvas: HTMLCanvasElement, vp: PageViewport, d: GlanceDeps): HTMLElement {
  const el = document.createElement('div')
  el.className = 'axt-over'
  el.dataset.axtGlance = ''
  el.style.zIndex = '1'
  const [x0, y0, x1, y1] = vp.viewBox as Box
  el.style.setProperty('--axt-frame-w', `calc(var(--total-scale-factor) * ${x1 - x0}px)`)
  el.style.setProperty('--axt-frame-h', `calc(var(--total-scale-factor) * ${y1 - y0}px)`)
  const svg = svgOf(page, vp, d.served.faces, d.lang())
  // (one white path under every text, so that no block's cover stands on another's translation: boxes drawn the same way round,
  // so that their union is filled)
  const cover = document.createElementNS(svg.namespaceURI, 'path')
  const own = page.members.map((m) => of.blocks[m.ord] as Block)
  const stay = inkBeside(of.lines, own)
  const boxes = own.flatMap((b) => coversOf(b, stay))
  cover.setAttribute('d', boxes.map(([a, b, c, e]) => `M${a - x0} ${y1 - e}H${c - x0}V${y1 - b}H${a - x0}Z`).join(''))
  cover.setAttribute('fill', '#fff')
  svg.prepend(cover)
  el.append(svg, cropsOf(page.page, page.members, canvas, vp))
  return el
}

/** what the translation of block `b` is drawn over: the ink of each of its lines, down to the next line's (the leading between
 *  two lines is the block's too), and of each of its elements, a hair wider (page points, y up) where the ink of a line that
 *  stays the original's (`stay`) leaves room */
const coversOf = (b: Block, stay: readonly Box[]): Box[] =>
  [
    ...b.lines.map(({ ink: [x0, y0, x1, y1] }, i): Box => [x0, Math.min(y0, b.lines[i + 1]?.ink[3] ?? y0), x1, y1]),
    ...b.els.flatMap(([, e]) => e.ink.map((i): Box => [i[1], i[2], i[3], i[4]])),
  ].map((box) => widened(box, stay, 0.7))
/** the ink of the lines that stay the original's where the blocks `own` are drawn */
function inkBeside(lines: L[], own: Block[]): Box[] {
  const gone = new Set(own.flatMap((b) => b.lines))
  return lines.filter((l) => !gone.has(l)).flatMap((l) => l.runs.filter((r) => r.at.length).map((r) => r.ink))
}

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
        if (ex <= sx || ey <= sy) continue
        // (each crop brings the white round its ink: of two that meet, where lines are set close, the ink of both stays)
        ctx.globalCompositeOperation = 'darken'
        ctx.drawImage(src, sx, sy, ex - sx, ey - sy, tx, ty, (ex - sx) * it.k, (ey - sy) * it.k)
      }
  return c
}

const meet = (a: Box, b: Box) =>
  Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
/** the page's dark pixels a line may stand over, at most, in square points (the third sample's bound) */
const SHOWN_MAX = 13.3

/** the blocks that may not be drawn, read off the laid page and the page's own pixels before anything is: a block with a line on
 *  a ground that is not white, which its cover would show as a white patch; a block whose cover would stand over the ink of
 *  a line that stays the original's; a block whose line would stand over another block's (the one of fewer characters
 *  goes), or over the page's ink where no block that stays covers it (the original showing through, a figure's drawing
 *  under its label). A block that goes uncovers its original, so the blocks that stay
 *  are read again until none goes: no line left stands over more than SHOWN_MAX of ink that shows, by the pixels of its
 *  band at this drawing's scale (a fainter mark, or ink beside the band, is not seen) */
function badOf(laid: Laid[], of: Laid1, canvas: HTMLCanvasElement, vp: PageViewport): Set<number> {
  const bad = new Set<number>()
  // (read once: the canvas may be the GPU's, and each read of it waits for the GPU)
  const { width } = canvas
  const data = canvas.getContext('2d')?.getImageData(0, 0, width, canvas.height).data
  if (!data) return bad
  /** where a pixel stands in them, one past the page's side nowhere: read as dark, as one over its head or under its foot */
  const at = (x: number, y: number) => (x < 0 || x >= width ? Number.NaN : 4 * (y * width + x))
  const k = width / vp.width
  const perPoint = width / ((vp.viewBox[2] as number) - (vp.viewBox[0] as number))
  /** a box of the page in the canvas's pixels */
  const px = ([x0, y0, x1, y1]: Box): Box => {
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
    }
  })
  /** whether the page has a colour under a line, not white: under more than a fifth of its words' width, told by columns of
   *  pixels, one in three, by the whole pixel over a word's ink and the one under it: neither is white (a table's rule is at one of
   *  them; between the two stand the letters, whose grey edges leave small type next to no white at one pixel a point) */
  const coloured = (l: L) => {
    let [columns, seen] = [0, 0]
    for (const r of l.runs) {
      if (!r.at.length) continue
      const [x0, y0, x1, y1] = px([r.ink[0], r.ink[1] - 0.7, r.ink[2], r.ink[3] + 0.7])
      const lit = (x: number, y: number) => {
        const o = at(x, y)
        return Math.min(data[o] as number, data[o + 1] as number, data[o + 2] as number) > 247
      }
      for (let x = Math.round(x0); x < Math.round(x1); x += 3, seen++)
        if (!(lit(x, Math.floor(y0)) || lit(x, Math.ceil(y1) - 1))) columns++
    }
    return columns > 0.2 * seen
  }
  for (const m of laid) if ((of.blocks[m.ord] as Block).lines.some(coloured)) bad.add(m.ord)
  for (let was = -1; was < bad.size; ) {
    was = bad.size
    const kept = all.filter((b) => !bad.has(b.ord))
    const own = kept.map((b) => of.blocks[b.ord] as Block)
    const stay = inkBeside(of.lines, own)
    const boxes = own.map((b) => coversOf(b, stay))
    const covers = boxes.flat().map(px)
    /** the page's dark pixels in a box that no cover stands on */
    const shown = ([x0, y0, x1, y1]: Box) => {
      const [x, y, w, h] = [Math.floor(x0), Math.floor(y0), Math.ceil(x1 - x0), Math.ceil(y1 - y0)]
      // (the covers that meet the box, and no other's sides asked of each pixel)
      const near = covers.filter((r) => r[0] <= x + w && r[2] >= x && r[1] <= y + h && r[3] >= y)
      let dark = 0
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          const o = at(x + i, y + j)
          if ((data[o] as number) + (data[o + 1] as number) + (data[o + 2] as number) > 420) continue
          if (!near.some((r) => x + i >= r[0] && x + i <= r[2] && y + j >= r[1] && y + j <= r[3])) dark++
        }
      return dark
    }
    for (const [i, b] of kept.entries()) {
      const over = boxes[i]?.some((c) => stay.some((s) => Math.max(...between(c, s)) < -0.2))
      const under = kept.some(
        (o) =>
          (o.n > b.n || (o.n === b.n && o.ord < b.ord)) &&
          b.lines.some((p) => o.lines.some((q) => meet(p, q) > 0.15 * Math.min(meet(p, p), meet(q, q)))),
      )
      if (over || under || b.lines.some((r) => shown(r) > SHOWN_MAX * perPoint ** 2)) bad.add(b.ord)
    }
  }
  return bad
}
