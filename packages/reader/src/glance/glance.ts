// The glance (prototype, behind Host.glance, off where the host gives none): while a cold open waits for its layer, the page
// the reader is at in the right pane shows arXiv's page with its blocks laid again in the translation, as the final page will
// be, so that the reader reads a page and not a blank. A page, once the right pane has drawn it and the reader has it in view,
// is read off its own text (read.ts), its blocks sent to the host's glance (our server, never a third party from the browser),
// laid by the reader's own typesetter, and drawn in an overlay of its slot: each laid block's lines covered by the
// page without its text (white until that is painted), its translation drawn, its formulas cut from the page's drawing. Before it
// is drawn it checks itself (standing): a block whose lines would fall on another block's, or on a line that stays the
// original's, stays the original's.
//
// The glance goes on or is stopped, and nothing else. It goes on while the document is in the foreground, the browser online and
// the right pane shows the translation (reader.ts `glanceMay`, the one word this module is told: `run`), and asks only of a page
// with no final page to come (`may`). What was drawn is no matter of either: it stands until its final page does. Stopped, no page
// is begun, asked or asked again, none is told as read and no timer waits; an ask on its way ends by itself, its answer kept (it
// is charged already), and what is drawn stands. Going on again, it starts from the page the reader is at then: that page at once,
// any other in view once it has stayed there its time anew. It ends with the reader (`dispose`).
//
// Another language, or another choice of what to translate (`asked`), makes every page anew, from the answers held in that
// language first; what is drawn of a page stands until that has something to read, and a block it has nothing for keeps the
// translation it had, in the language it had. Only a kind of text put back to the original goes, at once. An ask on its way in the
// language before goes on, its answer kept under that language: the reader may come back to it.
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
// the task arXiv's page's pixels are in the slot, it stands whatever draws the page under it, gives way to its final page or to
// another glance of the page once that is whole, and comes back where the final page is taken back. This module reads each page
// once an opening of the original (a page of the original opened again is read again from that opening's own text), lays it once a
// language and choice, and draws it when the stack asks. A failure of any of it leaves what the page shows, told nothing.
//
// Every character of a glance is drawn in its own face from the first frame it is seen in, and no face of it changes while it
// stands: a page is drawn only once its lay waits for no face (the typesetter lays no unit before every face of its runs is
// ready, B.cover; a slice is ready only once it is in the document, served.ts `addIn`), and a glance asks no face after that.
//
// A page laid of the rows held, while it was not to be asked (its final page to come, its settings changed), says whether it
// lacked an answer (`lacks`; none is one). It is laid again once it may be asked, though another page's ask has brought the
// answer since; what is drawn of it stands until then.
// Whose a page is is said by the document of its opening, its number and its task (another language's is another): a task
// writes the page only while the page is still its own, and a page laid is named to the stack whatever else is so.
//
// A reader has one ask of its glance on its way at a time in a language: of the pages read and waiting for their turn in view, the one
// the reader is at first, then the others in their order (no ask on its way is given up for a page read after it). What a
// refusal means is the host's to say (GlanceRefusal), never read off its words. One of the page for a while (the server
// busy) is asked again at the time the host says and not before, with no act of the reader's, while the page is in view: the
// page waits out of the one place, which the ask of a page not asked yet takes meanwhile (a page asked before waits behind
// the reader's own). What a page lacks is
// read at its turn: a block another page was answered for meanwhile is not asked again, and a page that lacks nothing asks
// nothing. A page is asked PAGE_ASKS times a visit at most, whatever the opening and however often the reader comes back to
// it. One of the page for good leaves arXiv's page; one of every page (the visitor's allowance spent, no leave to ask) ends every page's wait and begins
// none until its time, never where it names none; the pages drawn stand. An ask with no answer in ASK_MS is the page's, asked again
// a second later. One the network failed, nothing said at all, is no word of the page and none of its asks: every page waits, twice
// as long after each in a row, until one is answered or the glance goes on again. An answer that leaves units out is an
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
// ask), `.ask.away`, `.ask.stopped`, `.ask.paused`, `.ask.asked` (let go unasked: out of view, every page refused, the glance stopped, another
// language or choice asked for); `.ask<i>.u<units>` (its
// i-th ask of the visit sent), `.ans<i>.ok<rows>of<units>`, `.err<i>.<s<status>|timeout|net>.<after<ms>|never>` with `.all`
// where every page is refused; `.faces` (answered, its faces waited for), `.laid.m<blocks>.x<taken out by the check>`, or `.nolay.stopped`,
// `.nolay.faces<n>`, `.nolay.none`, with `.x<taken out>`; `.shown.b<blocks>` (a line of it on the page), or `.draw.turned`,
// `.draw.failed`; `.ground` (the page without its text in its covers, at each drawing), or `.noground` (it could not be, or its
// cover went first); `.final` (a page of
// the layer shown in its slot, glanced or not).
import type { Row, Unit } from '@readarxiv/format'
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
import { BARE_SCALE, type Box, bareOf, onto, redrawn } from './glyphs.ts'
import { between, type Block, blocksOfPage, type L, legible, partOf, widened } from './read.ts'

/** an ask's answer is waited for this long (the server answers with what came after 8 s) */
const ASK_MS = 20_000
/** a page whose ask failed with nothing said is asked again this long after */
const AGAIN_MS = 1_000
/** and longer each time no answer at all comes, to AGAIN_MS times 2 to this */
const LOST_MOST = 5
/** the asks of one page in a visit and a language, at most (the network's failures aside). The longest wait a server of ours makes of itself is a slot of its engines'
 *  gate that no request gives back, its own again after 15 s, and it says when to come by doubling (the website's
 *  global-gate.ts: at 0, 1, 2, 4, 8 and 15 s): six asks see that wait out, an engine's cooldown takes two. An ask refused
 *  before an engine is sent the page is charged nothing; one an engine failed is, and is told to come 5 s later */
const PAGE_ASKS = 6
/** the host's glance: the rows of the units it answers (a unit it answers none for stays the original's: one its server
 *  takes no more of in an ask). A throw is a failure: a refusal is thrown as a GlanceRefusal, what the host's server
 *  states of it; any other throw is the network's */
export type GlanceAsk = (
  units: readonly Unit[],
  page: number,
  lang: string,
  signal: AbortSignal,
) => Promise<readonly Row[]>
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
  /** the served faces, and a language's typesetter over their measure, once its patterns are read */
  served: Served
  lay(lang: string): Promise<Lay>
  ask: GlanceAsk
  lang(): string
  /** the reader's settings of what is shown translated */
  classes(): Parameters<typeof kindShown>[1]
  /** whether page n may be asked of the host: no final page of it is to come, as the reader knows */
  may(n: number): boolean
  /** how long a page stays in view, without a break, before it is begun (the visit's first page at the reader's is begun
   *  at once): a page scrolled past costs nothing */
  stayMs: number
  /** a page's glance before its reader, a turn after it is so: in its slot, on the page the reader is at (the stack's `main`: a
   *  page's foot of no word at the view's edge is none they have read), while the glance runs; told once a lay of an
   *  opening, only where the original it was drawn over is still the one open (the session takes the word back with that
   *  original: machine.ts `panes.glanced`) */
  told?(n: number): void
  /** a step of a page's glance, for the reader's record of the visit (`p<n>.<step>`: the header's list); none: nothing kept */
  note?(step: string): void
}
/** a page of an opening as it is read, once: the original, its blocks and all its lines, and the steps of its text (`gone`), which
 *  the ground of its covers is painted without */
type Read1 = { original: PDFPageProxy; blocks: Block[]; lines: L[]; gone: ReadonlySet<number> }
/** a block laid in a language, and whether it can be read on white, or waits for its ground (`late`) */
type Set1 = { b: Block; m: Laid; lang: string; late: boolean }
/** a page's glance: what is laid of it, by blocks, of the latest language each has a translation in; whether it has been in its
 *  slot (`drawn`) and is now (`on`), and its reader has had it before them (`told`). It is kept for the visit, and so holds no
 *  node and no canvas: those are a drawing's own, its slot's while it stands there and nobody's after */
type Laid1 = { read: Read1; page: Page; blocks: Set1[]; drawn?: boolean; on?: boolean; told?: boolean }
/** a page's work, its own (a page begun again is another's): its turn to ask waited for, what lets it go on or go unasked */
type Task = { turn?: { go(by: AbortController): void; drop(why: symbol): void } }
/** a page of an opening, as it is asked for now: the work on it (`task`: read, asked, laid), what is read and laid of it, and what
 *  came of that work: all there is to come, or what the host has answered so far (`lacks`; none: not done, or let go). One done of
 *  the rows held while it was not to be asked is done again when it may be, its glance standing meanwhile, whichever page's ask
 *  brings what it lacked */
type At = { task?: Task; read?: Read1; laid?: Laid1; done?: 'all' | 'lacks' }
/** whether the reader's settings leave no kind of `b` the original's */
const shown = (b: Block, d: GlanceDeps) => b.of.every((kind) => kindShown(kind, d.classes()))
/** a glance by what a reader sees of it: two of the same are one picture */
const said = (l: Laid1 | undefined) => JSON.stringify(l?.blocks.map(({ m, lang }) => [lang, m]))
/** a page let go undone: its turn come to nothing, the glance stopped, its opening gone; no failure of it, the page to be begun
 *  again */
const LET_GO = Symbol('let go')
/** a translation comes over its original in this fade (its start held before it begins too: Chrome may name a start a frame
 *  ahead, and showed it whole in that one) */
const FADE = [[{ opacity: 0 }, { opacity: 1 }], { duration: 240, fill: 'backwards' }] as const satisfies [
  Keyframe[],
  KeyframeAnimationOptions,
]

/** the glances of a visit, drawn for the pages the reader has in view. `run` is the one signal they go by, stopped until it is
 *  told: on, their work goes on from the page the reader is at then; off, none is begun, asked or told, no clock is left, and
 *  what is drawn stands (told again as it is, it judges anew: the reader is at another page). `asked`: the language or what to
 *  translate may be another. `dispose` ends them (the reader closed) */
export function glance(d: GlanceDeps): { run(on: boolean): void; asked(): void; dispose(): void } {
  let running = false
  /** each page of one opening of the original (`of`, its document): the pages of another opening are read anew from its
   *  own text, and none read from one document is put over another. Nothing but the page read says two openings show the
   *  same page: PDF.js's fingerprint is a file's first ID, or its first bytes, and two files of other pages may share it
   *  (the tab's file and our copy, after a mismatch) */
  let pages = new Map<number, At>()
  let of: PDFDocumentProxy | null = null
  /** what the pages are asked for in */
  let lang = d.lang()
  let by = d.classes()
  /** whether page n was laid of what was asked for before, and not yet by what is now: it is laid of what the host has answered,
   *  for a page not to be asked too */
  const stale = (n: number) => {
    const at = pages.get(n)
    return !!at?.laid && !at.done
  }
  /** what the visit holds in a language: the host's answer for each unit asked (null: it answered none; a unit's id is of its
   *  content, format's unitId, so a block read again from another opening is asked again only where its words are others), the
   *  asks sent of each page, whatever the opening, the ask on its way, given up with the glance or where no answer has come in
   *  ASK_MS, and its typesetter */
  type Lang = {
    rows: Map<string, Row | null>
    asks: Map<number, number>
    asking: AbortController | null
    lay: Promise<Lay>
  }
  const langs = new Map<string, Lang>()
  const held = (to: string): Lang => {
    const has = langs.get(to) ?? { rows: new Map(), asks: new Map(), asking: null, lay: d.lay(to) }
    langs.set(to, has)
    return has
  }
  // (the moments, kept as moments whatever stops meanwhile: `clock.now()`)
  /** the moment each page in view has stayed long enough to be begun, counted from its coming into view or the glance's
   *  going on, whichever is later */
  const stay = new Map<number, number>()
  /** the moment a page of this opening refused for a while may be asked again, kept once it is past */
  const notYet = new Map<number, number>()
  /** the moment any page may be asked again, every page refused (Infinity: not in this visit) */
  let notBefore = 0
  /** the asks that failed in a row with no answer at all, the network's, and the moment another may go for it */
  let lost = { n: 0, until: 0 }
  /** the one timer of what waits, at the next of those moments (the ask on its way has its own, its ASK_MS) */
  let alarm = 0
  const clock = ownedClock()
  const note = (n: number, step: string) => d.note?.(`p${n}.${step}`)
  /** whether page n may be begun now, or asked at its turn */
  const ready = (n: number) =>
    running && (d.may(n) ? Math.max(notBefore, lost.until, stay.get(n) ?? Infinity) <= clock.now() : stale(n))
  /** whether page n is to be begun, or begun again: ready, with nobody at it, and not laid of all its answers */
  const due = (n: number) => {
    const at = pages.get(n)
    return ready(n) && !at?.task && at?.done !== 'all'
  }
  /** whether `at`'s work, of page n of the opening of `doc`, goes on: the page is still its own */
  const live = (n: number, at: At, doc: PDFDocumentProxy) =>
    running && pages.get(n) === at && (d.may(n) || stale(n)) && d.doc() === doc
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
    const why = (n: number) =>
      !running || !d.may(n) ? 'paused' : Math.max(notBefore, lost.until) > now ? 'stopped' : 'away'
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
    const at = next && held(lang)
    if (at && !at.asking) {
      at.asking = new AbortController()
      next.task.turn?.go(at.asking)
      next.task.turn = undefined
    }
    const laid = pages.get(main)?.laid
    const doc = of
    if (laid?.on && !laid.told && d.doc() === doc) {
      laid.told = true
      // (a turn later: the stack may be putting it in place, and nothing of its own is to be asked from within that)
      queueMicrotask(() => d.doc() === doc && d.told?.(main))
    }
    const ahead = Math.min(...[notBefore, lost.until, ...stay.values(), ...notYet.values()].filter((x) => x > now))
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
  /** what a refused ask of page n in `to` leaves to do, by the host's word of it (`e`, the throw), its moment
   *  kept (of a page still its own, `mine`): LET_GO where the page is to be asked again, now that it is told when; else the throw the page ends with */
  function refused(e: unknown, n: number, i: number, late: boolean, to: string, mine: boolean): unknown {
    const r = (e ?? {}) as Partial<GlanceRefusal>
    // (nothing said at all: the network's failure, whatever it was asked for. It is none of the page's asks, and the next, any
    // page's, is longer in coming each time, until one is answered or the glance goes on again)
    const silent = r.afterMs === undefined && r.status === undefined && !late
    const after = silent
      ? AGAIN_MS * 2 ** Math.min(lost.n, LOST_MOST)
      : r.afterMs === undefined
        ? AGAIN_MS
        : typeof r.afterMs === 'number' && r.afterMs >= 0
          ? r.afterMs
          : null
    const all = r.scope === 'all'
    const what = typeof r.status === 'number' ? `s${r.status}` : late ? 'timeout' : 'net'
    note(n, `err${i}.${what}.${after === null ? 'never' : `after${after}`}${all ? '.all' : ''}`)
    const until = after === null ? Infinity : clock.now() + after
    if (silent) {
      held(to).asks.set(n, i - 1)
      lost = { n: lost.n + 1, until }
      return LET_GO
    }
    // (every page's, the visitor's: those that wait are let go and none is begun until its moment, this page among them)
    if (all) notBefore = until
    else if (!mine) return LET_GO
    else if (after === null || i >= PAGE_ASKS) return e
    else notYet.set(n, until)
    return LET_GO
  }
  /** the host's rows in `to`, the language page n is asked for in, with its units in: those it has not answered asked of it at the
   *  page's turn, and again while it is refused for a while, none where the host has answered all of it already. Throws LET_GO
   *  where the page is let go: unasked at its turn, its opening gone, another language asked */
  async function rowsOf(units: readonly Unit[], n: number, at: At, doc: PDFDocumentProxy, to: string) {
    const its = held(to)
    const { rows, asks } = its
    const todo = () => units.filter((u) => !rows.has(u.id))
    if (!todo().length) note(n, 'ask.held')
    while (todo().length && d.may(n)) {
      // (read late, its opening gone or another language asked: it takes no turn)
      if (d.doc() !== doc || pages.get(n) !== at) {
        note(n, 'ask.gone')
        throw LET_GO
      }
      if (its.asking) note(n, 'wait')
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
          const got = await d.ask(asked, n, to, late.signal)
          lost = { n: 0, until: 0 }
          for (const u of asked) rows.set(u.id, got.find((r) => r.id === u.id) ?? null)
          note(n, `ans${i}.ok${asked.filter((u) => rows.get(u.id)?.ok).length}of${asked.length}`)
        } catch (e) {
          const then = refused(e, n, i, late.signal.aborted, to, d.doc() === doc && pages.get(n) === at)
          if (then !== LET_GO || !ready(n) || !live(n, at, doc)) throw then
        } finally {
          clock.clear(timer)
        }
      } finally {
        its.asking = null
        step()
      }
    }
    return { rows, lacks: todo().length > 0 }
  }
  /** page n of the opening of `doc` begun: read, asked and laid by a task of its own, which writes the page only while the
   *  page is still its own. What is laid of it already stands meanwhile, and after where no other comes of it */
  function begin(n: number, doc: PDFDocumentProxy) {
    const { read, laid } = pages.get(n) ?? {}
    const at: At = { task: {}, read, laid }
    const to = lang
    pages.set(n, at)
    let lacks = false
    void layPage(d, doc, n, at, {
      lang: to,
      lay: held(to).lay,
      rowsOf: async (units) => {
        const got = await rowsOf(units, n, at, doc, to)
        lacks = got.lacks
        return got.rows
      },
      live: () => live(n, at, doc),
      note: (x) => note(n, x),
    })
      .then((l) => {
        at.done = lacks ? 'lacks' : 'all'
        // (one that comes out the same is the picture that stands)
        if (pages.get(n) !== at || !l || said(l) === said(at.laid)) return
        at.laid = l
        d.stack.covers(n)
      })
      // (let go: to be read again; failed, or refused for good: nothing more is asked of it)
      .catch((e) => {
        at.done = e === LET_GO ? undefined : 'all'
      })
      .finally(() => {
        at.task = undefined
        // (what it was laid without may be asked by now)
        if (at.done === 'lacks' && pages.get(n) === at && due(n)) d.stack.covers(n)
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
    return {
      of: l,
      draw({ pixels, viewport, signal, over }, put) {
        const no = (why: string) => {
          note(n, why)
          put(null)
        }
        if (viewport.rotation % 360 || !pixels.width) return no('draw.turned')
        // (its text and its formulas come in one fade the first time it stands over its original: once a lay of an opening)
        const there = (el: HTMLElement) => {
          note(n, `shown.b${l.blocks.length}`)
          if (!l.drawn && !over) el.animate(...FADE)
          l.drawn = l.on = true
          queueMicrotask(step)
        }
        signal.addEventListener('abort', () => {
          l.on = false
        })
        // (the stack's own task: whatever fails of a glance here, a device out of room for a canvas first, is no cover, and the
        // stack goes on to the page's final one)
        try {
          draw(
            l,
            pixels,
            viewport,
            d,
            (x) => note(n, x),
            signal,
            over,
            (el) => put(el, () => el && there(el)),
          )
        } catch {
          no('draw.failed')
        }
      },
    }
  }
  // (the pages in view as the glance's code comes, then each page as it comes into view and goes from it)
  for (let n = 1; n <= d.stack.pages; n++) if (d.stack.inView(n)) seen(n, true)
  const unview = d.stack.on('view', ({ n, on }) => seen(n, on))
  /** the language or the settings may be others: every page anew by those now, the ones in view first. What is answered is held, by
   *  its language, an ask on its way too; what is laid stands until its page has another to read, but the kinds put back to the
   *  original, which go now */
  const asked = () => {
    if (lang === d.lang() && sameClasses(by, d.classes())) return
    lang = d.lang()
    by = d.classes()
    for (const [n, { task, read, laid }] of pages) {
      if (task?.turn) letGo(n, task, 'asked')
      const blocks = laid?.blocks.filter(({ b }) => shown(b, d)) ?? []
      pages.set(n, { read, laid: laid && blocks.length < laid.blocks.length ? { ...laid, blocks } : laid })
      if (!blocks.length) (pages.get(n) as At).laid = undefined
    }
    step()
    d.stack.covers()
  }
  const run = (on: boolean) => {
    if (on && !running) {
      // (from the page the reader is at, at once, though the stack may not have told it in view yet; the others stay their
      // time anew, those of a place left among them until the stack tells them gone)
      const now = clock.now()
      for (let n = 1; n <= d.stack.pages; n++) if (d.stack.inView(n)) stay.set(n, now + d.stayMs)
      if (d.stack.main()) stay.set(d.stack.main(), now)
      lost = { n: 0, until: 0 }
    }
    running = on
    step()
  }
  return {
    run,
    asked,
    dispose() {
      run(false)
      for (const { asking } of langs.values()) asking?.abort()
      clock.dispose()
      unview()
      unshown?.()
      d.stack.coverOf = null
      d.stack.covers()
    },
  }
}

/** a page as it is drawn, read. Throws LET_GO where it went as it was begun, and its list or its faces with it: no page with nothing
 *  to draw, but one to be begun again once drawn */
async function readPage(d: GlanceDeps, doc: PDFDocumentProxy, n: number, note: (step: string) => void): Promise<Read1> {
  const [original, layers] = await Promise.all([doc.getPage(n), doc.getOptionalContentConfig()])
  const { blocks, lines, gone, lacks } = blocksOfPage(original, d.ops, layers)
  if (!lacks) return { original, blocks, lines, gone }
  note(`read.no${lacks}`)
  throw LET_GO
}

/** the page read (once an opening: `at.read`), its blocks asked of the host at the page's turn (`rowsOf`) and laid once their faces
 *  are in, what stands of it already kept where no other comes of a block; null where nothing of it is laid. Throws LET_GO where
 *  its work goes on no more (`live`): the page is begun again once it may be, and has the rows answered meanwhile */
async function layPage(
  d: GlanceDeps,
  doc: PDFDocumentProxy,
  n: number,
  at: At,
  o: {
    lang: string
    lay: Promise<Lay>
    rowsOf(units: readonly Unit[]): Promise<ReadonlyMap<string, Row | null>>
    live(): boolean
    note(step: string): void
  },
): Promise<Laid1 | null> {
  const { live, note } = o
  // (a turn later where it is read already: the stack's task it is begun in asks nothing)
  const read = await (at.read ?? readPage(d, doc, n, note))
  at.read = read
  const { lines } = read
  // (what the reader's settings leave the original's on the final page is so here: a translation never goes back to English)
  const blocks = read.blocks.filter((b) => shown(b, d))
  if (!blocks.length) {
    note('read.none')
    return null
  }
  const part = partOf(n, blocks, lines)
  // (each unit asked once: two blocks of the same content share its answer; a page of names alone asks nothing. A refusal is
  // the page's, taken where it is awaited)
  const units = [...new Map(blocks.flatMap((b) => ('unit' in b ? [[b.unit.id, b.unit] as const] : []))).values()]
  note(`read.b${blocks.length}.u${units.length}`)
  const got = o.rowsOf(units)
  got.catch(() => {})
  const lay = await o.lay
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
  const rows = await got
  note('faces')
  await faces(rows)
  if (!live()) {
    note('nolay.stopped')
    throw LET_GO
  }
  const page = lay(part, from(rows))
  const laid = page.members.flatMap((m): Set1[] => {
    const b = blocks[m.ord]
    if (m.state !== 'laid' || !b) return []
    // (its place in the page as read, whatever is asked for)
    const ord = read.blocks.indexOf(b)
    return [{ b, m: { ...m, ord }, lang: o.lang, late: !legible(part.flows[m.ord]?.[0]?.style.fill) }]
  })
  const mine = page.wait.faces.length ? [] : standing(laid, lines)
  note(
    page.wait.faces.length
      ? `nolay.faces${page.wait.faces.length}`
      : `${mine.length ? `laid.m${mine.length}` : 'nolay.none'}.x${laid.length - mine.length}`,
  )
  if (!mine.length) return null
  // (a block it has none for keeps the translation it had)
  const was = (at.laid?.blocks ?? []).filter(({ b }) => !mine.some((x) => x.b === b))
  // (every letter that is no formula's, whatever its line or its face: none is cut along with one, paint.ts cropsOf)
  const math = new Set(blocks.flatMap((b) => b.math))
  const words = lines.flatMap((l) => l.runs.filter((r) => r.at.length && !math.has(r)))
  return {
    read,
    page: { ...page, inks: words.map((r): Ink => [n, ...r.ink, 0]) },
    blocks: was.length ? standing([...mine, ...was], lines) : mine,
  }
}

/** the glance of a page: its originals covered, their translations over it, and their formulas' crops on a canvas. The covers are
 *  white as it is drawn, and take the page without its text once that is painted: a translation never waits for what it
 *  stands on, but one in a colour white does not show, whose original stands until then. Where that could not be painted, the
 *  covers stay white and those originals stay. That page is this drawing's own, given up with it (`stop`). It is given to its
 *  slot (`put`) once a translation of it can be read; `over` another glance of the page, once all of it can, its ground and its
 *  formulas in: none (null) where it cannot, and the one before it stands.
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
  stop: AbortSignal,
  over: boolean,
  put: (el: HTMLElement | null) => void,
): void {
  // (given up by the stack, or by itself where its formulas cannot be had)
  const given = new AbortController()
  const signal = AbortSignal.any([stop, given.signal])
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
  const { blocks } = l
  const { original, lines, gone } = l.read
  const stay = inkBeside(
    lines,
    blocks.map((x) => x.b),
  )
  const pageWith = (some: Set1[]): Page => ({ ...l.page, members: some.map((x) => x.m) })
  /** the covers of some of its blocks, and what is over them: a drawing a language */
  const layerOf = (some: Set1[]) => {
    if (!some.length) return null
    const covers = some.flatMap((x) => coversOf(x.b, stay))
    const words = [...new Set(some.map((x) => x.lang))].map((lang) =>
      svgOf(pageWith(some.filter((x) => x.lang === lang)), vp, d.served.faces, lang),
    )
    return { under: underOf(covers, vp), words }
  }
  const after = over ? [] : blocks.filter((x) => x.late)
  const first = blocks.filter((x) => !after.includes(x))
  const now = layerOf(first)
  const late = layerOf(after)
  const fades = !l.drawn && !!now
  const pageOf = async () => ({ render: (how) => redrawn(original, how) }) as PDFPageProxy
  /** what its formulas are to be cut for, as last told: the blocks that are hung, the canvas the slot shows and its place there,
   *  and the part of it in view */
  let want = { page: pageWith(first), from: canvas, vp, seen: null as Box | null }
  /** what they are cut for: the whole page's (`base`) from that canvas, and those of a part of it drawn anew over them (`at`,
   *  device pixels at `scale`) */
  let had: typeof want | null = null
  let base: HTMLCanvasElement | null = null
  let fine: { scale: number; at: Box; el: HTMLCanvasElement } | null = null
  let busy = false
  /** whether they have been cut, and its ground settled */
  let cutOnce = false
  let ground = false
  const offer = () => {
    if (over ? cutOnce && ground : el.firstChild) put(el)
  }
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
      cutOnce = true
      offer()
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
      put(null)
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
    if (late) dropCanvas(late.under)
  })
  // (the covers of all under every translation)
  const hang = (layer: typeof now) => {
    if (!layer) return
    el.prepend(layer.under)
    el.append(...layer.words)
  }
  hang(now)
  told({})
  offer()
  void bareOf(original, gone, signal, (bare) => {
    // (on its way out: it goes as it stands, its formulas too)
    if (el.inert) return
    for (const under of [now?.under, late?.under]) {
      // (in the covers' own pixels: where the page is white under its text, none of them changes)
      const ctx = under?.getContext('2d')
      if (!ctx) continue
      ctx.globalCompositeOperation = 'source-atop'
      ctx.drawImage(bare, 0, 0)
    }
    if (!late) return
    hang(late)
    if (cropsOf(pageWith(after), { x: 1, y: 1 }).length) told({ page: pageWith(blocks) })
    // (as the rest did where that is there already)
    if (fades) for (const x of [late.under, ...late.words]) x.animate(...FADE)
  }).then(
    () => {
      note('ground')
      ground = true
      offer()
    },
    () => {
      note('noground')
      if (signal.aborted) return
      ground = true
      // (what cannot be read without it stays the original's, or as the glance before has it)
      if (over ? blocks.some((x) => x.late) : !now) put(null)
      else offer()
    },
  )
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

/** what the translation of block `b` is drawn over: the ink of each of its lines, down to the next line's (the leading between
 *  two lines is the block's too), and of each of its elements, a hair wider (page points, y up) where the ink of a line that
 *  stays the original's (`stay`) leaves room */
const coversOf = (b: Block, stay: readonly Box[]): Box[] =>
  [
    ...b.lines.map(({ ink: [x0, y0, x1, y1] }, i): Box => [x0, Math.min(y0, b.lines[i + 1]?.ink[3] ?? y0), x1, y1]),
    ...b.els.flatMap(([, e]) => e.ink.map((i): Box => [i[1], i[2], i[3], i[4]])),
  ].map((box) => widened(box, stay, 1.5))
/** the ink of the lines that stay the original's where the blocks `own` are drawn */
function inkBeside(lines: L[], own: Block[]): Box[] {
  const gone = new Set(own.flatMap((b) => b.lines))
  return lines.filter((l) => !gone.has(l)).flatMap((l) => l.runs.filter((r) => r.at.length).map((r) => r.ink))
}

const meet = (a: Box, b: Box) =>
  Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
/** whether one of the lines stands over one of the others */
const falls = (lines: Box[], others: Box[]) =>
  lines.some((p) => others.some((q) => meet(p, q) > 0.15 * Math.min(meet(p, p), meet(q, q))))
/** the blocks that may be drawn, by the laid page alone: none whose cover would stand over the ink of a line that stays the
 *  original's, none with a line that would stand over that ink, or over another block's (the one of fewer characters goes). A
 *  block that goes uncovers its original, so the blocks that stay are read again until none goes */
function standing(laid: Set1[], lines: L[]): Set1[] {
  let kept = laid.map((x) => {
    const { m } = x
    const size = m.fit?.size ?? 10
    return {
      x,
      own: x.b,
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
        !all.some((o) => (o.n > b.n || (o.n === b.n && o.x.m.ord < b.x.m.ord)) && falls(b.lines, o.lines)),
    )
  }
  return kept.map((b) => b.x)
}
