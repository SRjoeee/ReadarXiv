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
// whose final page is not on its way (`may`). What was drawn is no matter of either: it stands until its final page does. Stopped, no page
// is asked or asked again, none is told as read and no timer waits; an ask on its way ends by itself, its answer kept (it
// is charged already), and what is drawn stands. Going on again, it starts from the page the reader is at then: that page at once,
// any other in view once it has stayed there its time anew. It ends with the reader (`dispose`).
//
// Another language, or another choice of what to translate (`asked`), makes every page anew. What is answered is used at once,
// whatever stops the asks: a page read whose every unit is held is laid with none. A page changes whole: what it shows stands until
// the page in that language is drawn, and for good where that language has nothing for it, or an answer is lacking. Only a kind of
// text put back to the original goes, at once, and so does a page laid that nobody has seen yet. An ask on its way in the language
// before goes on, its answer kept under that language: the reader may come back to it.
//
// Every time is kept as a moment, never as a timer alone: when a page has stayed long enough, when a page may be asked again. One
// timer is set, at the next of them, and everything is judged anew then (`step`), as at each
// event; so a stop loses nothing, and the time a page is told runs on through it. Stopped is no failure: a page whose work a stop
// ended is begun again, never held as one with nothing to draw.
//
// Work is begun for a page in view alone, whichever page of the paper it is, and for none ahead of the reader: the page at
// the reader's (the stack's `main`) as the glance goes on, any other once it has stayed in view `stayMs` without a break (a
// page scrolled past is read and asked nothing). A page begun that leaves the view keeps an ask on its way and what comes
// of it; one not asked yet is let go unasked, its task ended, and begun again when it has stayed in view again.
//
// A page's glance is a cover of the original in its slot (stack.ts `CoverContent`), named here (`cover`) and put there, changed and
// taken off by the stack alone, as any picture of the page: made in the task arXiv's page's pixels are in the slot, it stands
// whatever draws the page under it, gives way to its final page or to another glance of the page once that is whole, and comes back
// where the final page is taken back. What the slot has taken is the page's glance from then on (`At.laid`). This module reads each page
// once an opening of the original (a page of the original opened again is read again from that opening's own text), lays it once a
// language and choice, and draws it when the stack asks. A failure of any of it leaves what the page shows, told nothing.
//
// Every character of a glance is drawn in its own face from the first frame it is seen in, and no face of it changes while it
// stands: a page is drawn only once its lay waits for no face (the typesetter lays no unit before every face of its runs is
// ready, B.cover; a slice is ready only once it is in the document, served.ts `addIn`), and a glance asks no face after that.
//
// A page laid of the rows held says whether it lacks an answer (`lacks`; none is one): it was not to be asked (its final page to come,
// its settings changed), or its ask had not all of them. It is laid again once it may be asked, though another page's ask has brought
// the answer since; what is drawn of it stands until then.
// Whose a page is is said by the document of its opening, its number and its task (another language's is another): a task
// writes the page only while the page is still its own, and a page laid is named to the stack whatever else is so.
//
// A reader has one ask of its glance on its way at a time in a language: of the pages read and waiting for their turn in view, the one
// the reader is at first, then the others in their order (no ask on its way is given up for a page read after it). What a page lacks is
// read at its turn: a block another page was answered for meanwhile is not asked again, and a page that lacks nothing asks nothing.
// What an ask comes to is a row, a time, or neither, unit by unit: a unit it has a row for is translated; one it says is left is
// asked again when it says; one it says nothing of gets no translation, is not asked again in the visit, and its block stays arXiv's.
// What it has is drawn at once.
//
// Each page keeps its own time (`Wait`), and no page's is another's: a page the reader comes to is asked at once, so that what our
// server keeps of it is had whatever a page before was told (a limit reached). An ask that brought nothing, whoever failed (the host's
// refusal, the network, no answer in ASK_MS), is asked again when the host says, and no sooner than a second on, twice as long after
// each in a row, AGAIN_MOST_MS at most; however often, with no act of the reader's, while the page is in view. That time of ours is
// let go as the glance goes on again (the browser online, the tab shown); the host's is not. One refused with no time (`null`) is not
// asked again. The time is of the page's opening, language and choice: another of these asks at once, and is told by the server itself.
//
// What a page has to read as it stands is one word (`has`), the reader's to say: its translation, one to come and when, or none.
//
// An original opened again leaves of the opening before the answers alone, by their content. Its pages that waited are let go. An ask of
// it on its way keeps the one place until it is answered or its ASK_MS are over (a host that gives it up with its signal): a page of the
// new opening with units to ask waits behind it, has what it brings of the same content, and has no glance where its final page comes first.
//
// What became of each page is told as it happens (`note`, where the reader gives one: its record of the visit, read off the
// page as the probe's moments): a step's name and its counts, never a word of the page. `p<n>.in1`, `.out1` (its slot come
// into view and gone from it, the first three times); `.px.view` (drawn and in view long enough: the page begun), or
// `.skip.nodoc` (so and not begun: no original); `.read.nolist` (no list of its drawing to read its glyphs off: the page went
// as it was begun, and is begun again), `.read.noface` (a face of it not there: begun again as well); `.read.b<blocks>.u<units>` or
// `.read.none`; `.ask.held` (every unit answered already), `.ask.gone` (not asked: its opening gone), `.wait` (behind another page's
// ask), `.ask.away`, `.ask.paused`, `.ask.asked` (let go unasked: out of view, the glance stopped, another language or choice asked
// for); `.ask<i>.u<units>` (its i-th ask of the visit sent), `.ans<i>.ok<rows>of<units>`, with `.left<units>.after<ms>` where some are
// to be asked again, `.err<i>.<s<status>|timeout|net>.<after<ms>|never>`; `.faces` (answered, its faces waited for),
// `.laid.m<blocks>.x<taken out by the check>`, or `.nolay.stopped`,
// `.nolay.faces<n>`, `.nolay.none`, with `.x<taken out>`; `.shown.b<blocks>` (a line of it on the page), or `.draw.turned`,
// `.draw.failed`; `.ground` (the page without its text in its covers, at each drawing), or `.noground` (it could not be, or its
// cover went first); `.final` (a page of
// the layer shown in its slot, glanced or not).
import type { OutPiece, Row, Unit } from '@readarxiv/format'
import type { OPS, PageViewport, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { kindShown, sameClasses } from '../compose/classes.ts'
import { type Ink, type Lay, type Laid, layAhead, type Page } from '../compose/page.ts'
import { cropGrid, cropsFor, detailCropsFor, dropAll, dropCanvas, holeOf, roundOf, svgOf } from '../compose/paint.ts'
import type { Served } from '../compose/served.ts'
import { decidedFor } from '../compose/text-rendering.ts'
import { ownedClock } from '../stack/clock.ts'
import type { CoverContent, Stack } from '../stack/stack.ts'
import { BARE_SCALE, type Box, bareOf, legible, onto, redrawn } from './glyphs.ts'
import { between, type Block, blocksOfPage, partOf, widened } from './read.ts'
import type { L } from './table.ts'

/** an ask's answer is waited for this long (the server answers with what came after 8 s) */
const ASK_MS = 20_000
/** a page is asked again no sooner than this after an ask that brought nothing, twice as long after each in a row, and the longest */
const AGAIN_MS = 1_000
const AGAIN_MOST_MS = 120_000
/** a wait no longer than this is not said: the page's translation comes (the session's own measure: machine.ts `comes`) */
const SAID_MS = 60_000
/** what an ask came to: the rows of the units it answers; and of the others those to be asked again (`left`, their places in the
 *  units asked), `afterMs` from now (none said: at once). One that is in neither gets no translation, and stays the original's */
export interface GlanceCame {
  rows: readonly Row[]
  left?: readonly number[]
  afterMs?: number
}
/** the host's glance: what came of it, or the rows alone, nothing left. A throw is a failure: a refusal is thrown as a GlanceRefusal,
 *  what the host's server states of it; any other throw is the network's */
export type GlanceAsk = (
  units: readonly Unit[],
  page: number,
  lang: string,
  signal: AbortSignal,
) => Promise<readonly Row[] | GlanceCame>
/** a refusal of the host's glance, as its throw carries it: the reader acts on these, never on the refusal's words */
export interface GlanceRefusal {
  /** when its like may be asked again, ms from now; null: not in this visit */
  afterMs: number | null
  /** (what was refused, the page asked or every page: read no more, each page having its own time) */
  scope?: 'page' | 'all'
  /** the answer's status, for the reader's record of the visit alone */
  status?: number
}
/** what a page has to read as it stands: its translation drawn (`quick`); nothing to translate (`kept`: what it has is what the
 *  reader leaves the original's; `scan`: no line of text, on it or on any page read so far); one that comes (`soon`), or that is
 *  asked for again at a moment, ms on the wall's clock; or none to come */
export type GlanceHas = 'quick' | 'kept' | 'scan' | 'soon' | 'none' | number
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
  /** whether page n may be asked of the host: no final page of it is there or on its way, as the reader knows */
  may(n: number): boolean
  /** how long a page stays in view, without a break, before it is begun (the visit's first page at the reader's is begun
   *  at once): a page scrolled past costs nothing */
  stayMs: number
  /** a page's glance before its reader, a turn after it is so: in its slot, on the page the reader is at (the stack's `main`: a
   *  page's foot of no word at the view's edge is none they have read), while the glance runs; told once a lay of an
   *  opening, only where the original it was drawn over is still the one open (the reader's record of the visit) */
  told?(n: number): void
  /** what a page in view has to read (`has`) is another word now */
  changed?(): void
  /** a step of a page's glance, for the reader's record of the visit (`p<n>.<step>`: the header's list); none: nothing kept */
  note?(step: string): void
}
/** a page of an opening as it is read, once: the original, its blocks and all its lines, and the steps of its text (`gone`), which
 *  the ground of its covers is painted without */
type Read1 = { original: PDFPageProxy; gone: ReadonlySet<number> } & Pick<
  ReturnType<typeof blocksOfPage>,
  'blocks' | 'lines' | 'things'
>
/** a block laid, and whether it can be read on white, or waits for its ground (`late`) */
type Set1 = { b: Block; own: Own; m: Laid; late: boolean }
/** a page laid in a language, whole: `key` says which picture it is, two of the same being one; whether its reader has had it
 *  before them (`told`). It is kept for the visit, and so holds no node and no canvas: those are a drawing's own, its slot's while it
 *  stands there and nobody's after */
type Laid1 = { read: Read1; page: Page; lang: string; blocks: Set1[]; key: string; told?: boolean }
const laidOf = (l: Omit<Laid1, 'key'>): Laid1 => ({ ...l, key: `glance:${l.lang}:${l.blocks.map((x) => x.m.ord)};` })
/** a page's work, its own (a page begun again is another's): its turn to ask waited for, what lets it go on or go unasked */
type Task = { turn?: { go(by: AbortController): void; drop(why: symbol): void } }
/** when a page may be asked again: `until`, and no sooner than the host `said`, both the clock's (Infinity: not in this visit); `at`,
 *  `until` on the wall's; and how many of its asks in a row have brought nothing (`idle`) */
type Wait = { until: number; said: number; at: number; idle: number }
/** a page of an opening, as it is asked for now: the work on it (`task`: read, asked, laid), what is read of it, the lay its slot has
 *  taken (`laid`, drawn again from where the page comes back) and the one that is to take its place (`next`, seen by nobody), and
 *  what came of that work: all there is to come, or what the host has answered so far (`lacks`; none: not done, or let go). One done
 *  of the rows held is done again when it may be asked (`wait`), its glance standing meanwhile, whichever page's ask
 *  brings what it lacked; so is one a face of which did not come (`late`), once its time has. `failed`: its glance could not be drawn,
 *  the last time it was to be */
type At = {
  task?: Task
  read?: Read1
  laid?: Laid1
  next?: Laid1
  done?: 'all' | 'lacks' | 'late'
  wait?: Wait
  failed?: boolean
}
/** whether the reader's settings leave no kind of `b` the original's */
const shown = (b: Block, d: GlanceDeps) => b.of.every((kind) => kindShown(kind, d.classes()))
/** a page let go undone: its turn come to nothing, the glance stopped, its opening gone; no failure of it, the page to be begun
 *  again */
const LET_GO = Symbol('let go')
/** a page whose faces did not all come: laid again as one whose ask brought nothing is asked again */
const LATE = Symbol('late')
/** the units of a page's blocks, but those the reader's settings leave the original's: each once, two blocks of the same content
 *  sharing its answer */
const unitsOf = (read: Read1, d: GlanceDeps) => [
  ...new Map(
    [...read.blocks.filter((b) => !b.of.length), ...read.blocks.filter((b) => b.of.length)].flatMap((b) =>
      'unit' in b && shown(b, d) ? [[b.unit.id, b.unit] as const] : [],
    ),
  ).values(),
]
/** the glances of a visit, drawn for the pages the reader has in view. `run` is the one signal they go by, stopped until it is
 *  told: on, their work goes on from the page the reader is at then; off, none is begun, asked or told, no clock is left, and
 *  what is drawn stands (told again as it is, it judges anew: the reader is at another page). `cover`: what is to lie over page n's
 *  original, for the content the stack is given. `has`: what page n has to read. `asked`: the language or what to translate may be another. `dispose` ends them
 *  (the reader closed) */
export interface Glance {
  run(on: boolean): void
  cover(n: number): CoverContent | null
  has(n: number): GlanceHas
  asked(): void
  dispose(): void
}
export function glance(d: GlanceDeps): Glance {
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
  /** what the visit holds in a language: the host's answer for each unit asked (null: it has none; a unit's id is of its
   *  content, format's unitId, so a block read again from another opening is asked again only where its words are others), the
   *  ask on its way, given up with the glance or where no answer has come in ASK_MS, and its typesetter */
  type Lang = {
    rows: Map<string, Row | null>
    asking: AbortController | null
    lay: Promise<Lay>
  }
  const langs = new Map<string, Lang>()
  const held = (to: string): Lang => {
    const has = langs.get(to) ?? { rows: new Map(), asking: null, lay: d.lay(to) }
    langs.set(to, has)
    return has
  }
  // (the moments, kept as moments whatever stops meanwhile: `clock.now()`)
  /** the moment each page in view has stayed long enough to be begun, counted from its coming into view or the glance's
   *  going on, whichever is later */
  const stay = new Map<number, number>()
  /** the one timer of what waits, at the next of those moments (the ask on its way has its own, its ASK_MS) */
  let alarm = 0
  const clock = ownedClock()
  const note = (n: number, step: string) => d.note?.(`p${n}.${step}`)
  /** the asks sent of each page in the visit, counted (the record's) */
  const sent = new Map<number, number>()
  /** the moment page n may be asked: once it has stayed, and what an ask of it was told is over */
  const ready = (n: number) => Math.max(stay.get(n) ?? Infinity, pages.get(n)?.wait?.until ?? 0)
  /** whether page n may be asked of the host now */
  const askable = (n: number) => running && d.may(n) && ready(n) <= clock.now()
  /** whether page n is laid with nothing asked: every unit of it answered in the language now, whatever stops
   *  the glance; or, read in another choice and not to be asked in this one, of those that are */
  const inHand = (n: number) => {
    const { read, laid, done } = pages.get(n) ?? {}
    if (!read || !(laid || (running && d.may(n)))) return false
    return (!d.may(n) && !done) || unitsOf(read, d).every((u) => held(lang).rows.has(u.id))
  }
  /** whether page n, in view, is to be begun, or begun again: with nobody at it, and not laid of all its answers */
  const due = (n: number) => {
    const at = pages.get(n)
    return stay.has(n) && !at?.task && at?.done !== 'all' && (askable(n) || (at?.done !== 'late' && inHand(n)))
  }
  /** whether `at`'s work, of page n of the opening of `doc`, goes on: the page is still its own */
  const live = (n: number, at: At, doc: PDFDocumentProxy) =>
    pages.get(n) === at && d.doc() === doc && (!!at.laid || (running && d.may(n)))
  /** the original open now, the pages those of its opening. Of another, or of none, a page of the one before is no page: what was
   *  still asked for them writes no page, tells nothing, and takes no turn of its own (those that waited are let go) */
  const opened = () => {
    const doc = d.doc()
    if (doc === of) return doc
    for (const [n, { task }] of pages) if (task?.turn) letGo(n, task, 'gone')
    pages = new Map()
    of = doc
    return doc
  }
  /** page n's turn given up, its task ended */
  const letGo = (n: number, task: Task, why: string) => {
    note(n, `ask.${why}`)
    task.turn?.drop(LET_GO)
    task.turn = undefined
  }
  /** page n as it is read and no more, what was under way of it let go: `laid` its glance meanwhile, or none */
  const anew = (n: number, why: string, laid?: Laid1) => {
    const { task, read } = pages.get(n) ?? {}
    if (task?.turn) letGo(n, task, why)
    pages.set(n, { read, laid })
  }
  /** what page n has to read as it stands */
  const has = (n: number): GlanceHas => {
    const { read, laid, next, wait, done, task, failed } = pages.get(n) ?? {}
    const mine = laid?.lang === lang ? laid : null
    if (mine && !!d.stack.covering(n)?.startsWith(mine.key) && most(mine.read)) return 'quick'
    // (nothing of it to translate: a page with no line is one of a scan where none read so far has any)
    if (read && !read.blocks.some((b) => shown(b, d)))
      return read.lines.length || [...pages.values()].some((x) => x.read?.lines.length) ? 'kept' : 'scan'
    const ms = (wait?.until ?? 0) - clock.now()
    if (wait && ms > SAID_MS) return ms < Infinity ? wait.at : 'none'
    if (task || (!failed && (next || (mine && done === 'all')))) return 'soon'
    // (not begun, or to be begun again; one that could not be read is no page begun: it is as it is next drawn)
    return !failed && done !== 'all' && d.may(n) && (read || !pages.has(n)) ? 'soon' : 'none'
  }
  /** whether the most of what a page read has to translate is answered, by its words: a line it shares with another page is not its
   *  translation */
  const most = (read: Read1) => {
    const units = unitsOf(read, d)
    const size = (all: Unit[]) => all.reduce((k, u) => k + JSON.stringify(u.content).length, 0)
    return 2 * size(units.filter((u) => !held(lang).rows.has(u.id))) <= size(units)
  }
  /** what the pages in view have, as last told */
  let said = ''
  const tell = () => {
    const now = `${[...stay.keys()].map((n) => `${n}.${has(n)}`)}`
    if (now === said) return
    said = now
    d.changed?.()
  }
  /**
   * Everything judged anew, at each event and at the next moment something waits for: the pages that wait their turn and are
   * ready no more let go unasked, the pages ready and not begun begun, the one place given, the page the reader is at told.
   * The place, where it is free, is the page's the reader is at first, then the others' in their order. A page the stack tells in view
   * still and that stands there no more is passed over: the
   * stack's word of it is on its way, late where a pane is back on screen at another place
   */
  const step = () => {
    clock.clear(alarm)
    const now = clock.now()
    const doc = opened()
    for (const [n, { task }] of pages)
      if (task?.turn && !askable(n)) letGo(n, task, !running || !d.may(n) ? 'paused' : 'away')
    // (once arXiv's page is in its slot; one drawn, ready and not begun says why: no original)
    for (const n of [...stay.keys()])
      if (due(n) && d.stack.pixels(n)) {
        note(n, doc ? 'px.view' : 'skip.nodoc')
        if (doc) begin(n, doc)
      }
    tell()
    if (!running) return
    const main = d.stack.main()
    const [next] = [...pages]
      .flatMap(([n, { task }]) => (task?.turn ? [{ n, task }] : []))
      .filter(({ n }) => d.stack.stands(n))
      .sort((a, b) => Number(b.n === main) - Number(a.n === main) || a.n - b.n)
    const at = next && held(lang)
    if (at && !at.asking) {
      at.asking = new AbortController()
      next.task.turn?.go(at.asking)
      next.task.turn = undefined
    }
    const laid = pages.get(main)?.laid
    if (laid && !laid.told && d.stack.covering(main)?.startsWith(laid.key)) {
      laid.told = true
      // (a turn later: the stack may be putting it in place, and nothing of its own is to be asked from within that)
      queueMicrotask(() => d.doc() === doc && d.told?.(main))
    }
    const ahead = Math.min(...[...stay.keys()].map(ready).filter((x) => x > now))
    if (ahead < Infinity) alarm = clock.later(step, Math.min(Math.ceil(ahead - now), 2 ** 31 - 1))
  }
  /** each page's comings into view, counted (the record's: the first three told with their goings) */
  const ins = new Map<number, number>()
  const seen = (n: number, on: boolean) => {
    const i = (ins.get(n) ?? 0) + Number(on)
    ins.set(n, i)
    if (i && i <= 3) note(n, `${on ? 'in' : 'out'}${i}`)
    if (!on) stay.delete(n)
    else if (!stay.has(n)) stay.set(n, clock.now() + d.stayMs)
    step()
  }
  const offs = [
    // (a page's pixels come into its slot: it may be what it waited for, or the first word of another opening)
    d.stack.on('drawn', ({ n }) => {
      opened()
      if (due(n)) step()
    }),
    d.stack.on('shown', ({ n, key }) => {
      // (a page of the layer: the glance's end there, its picture and what was to come of one gone, what is answered kept; and the one
      // moment a page with none has)
      if (key.startsWith('laid:')) {
        note(n, 'final')
        return anew(n, 'paused')
      }
      const at = pages.get(n)
      if (!at || !key.startsWith('glance:')) return
      // (its slot has taken it: it is the page's from now, the one before it no more)
      if (at.next && key.startsWith(at.next.key)) [at.laid, at.next] = [at.next, undefined]
      note(n, `shown.b${at.laid?.blocks.length}`)
      queueMicrotask(step)
    }),
  ]
  /** when a page may be asked again after an ask: `ms` on, as the host says (null: not in this visit); and by ours where it brought
   *  nothing (AGAIN_MS), so many of the page's in a row (`idle`) */
  const waitOf = (ms: number | null, idle: number): Wait => {
    const said = clock.now() + (ms ?? Infinity)
    const until = Math.max(said, idle && clock.now() + Math.min(AGAIN_MS * 2 ** (idle - 1), AGAIN_MOST_MS))
    return { until, said, at: Date.now() + until - clock.now(), idle }
  }
  /** the host's rows in `to`, the language page n is asked for in, and whether they lack an answer for its units: those it has not
   *  answered asked of it at the page's turn, once, none where it has answered all of them already. Throws LET_GO where the page is
   *  let go unasked: at its turn, its opening gone, another language asked */
  async function rowsOf(units: readonly Unit[], n: number, at: At, doc: PDFDocumentProxy, to: string) {
    const its = held(to)
    const { rows } = its
    const todo = () => units.filter((u) => !rows.has(u.id))
    if (!todo().length) note(n, 'ask.held')
    else if (d.may(n)) {
      // (read late, its opening gone or another language asked: it takes no turn)
      if (d.doc() !== doc || pages.get(n) !== at) {
        note(n, 'ask.gone')
        throw LET_GO
      }
      if (its.asking) note(n, 'wait')
      const by = await new Promise<AbortController>((go, drop) => {
        at.task = { turn: { go, drop } }
        step()
      })
      // (read at its turn: what it lacked as it began to wait may have been answered for another page since)
      const asked = todo()
      if (asked.length && d.may(n)) await ask(asked, n, at, to, by)
      else note(n, 'ask.held')
      its.asking = null
      step()
    }
    return { rows, lacks: todo().length > 0 }
  }
  /** `asked` asked of the host for page n in `to`, given up by `by` where no answer comes: what it has kept, and the page's next
   *  time (`Wait`) */
  async function ask(asked: Unit[], n: number, at: At, to: string, by: AbortController) {
    const { rows } = held(to)
    const i = (sent.get(n) ?? 0) + 1
    sent.set(n, i)
    const idle = (at.wait?.idle ?? 0) + 1
    const after = ({ until }: Wait) => (until < Infinity ? `after${Math.round(until - clock.now())}` : 'never')
    const timer = clock.later(() => by.abort(), ASK_MS)
    note(n, `ask${i}.u${asked.length}`)
    try {
      const came = await d.ask(asked, n, to, by.signal)
      const { rows: got, left = [], afterMs = 0 } = (Array.isArray(came) ? { rows: came } : came) as GlanceCame
      for (const [k, u] of asked.entries()) {
        const row = got.find((r) => r.id === u.id)
        if (row || !left.includes(k)) rows.set(u.id, row ?? null)
      }
      const lacks = asked.filter((u) => !rows.has(u.id)).length
      at.wait = lacks ? waitOf(afterMs, lacks < asked.length ? 0 : idle) : undefined
      const more = at.wait ? `.left${lacks}.${after(at.wait)}` : ''
      note(n, `ans${i}.ok${asked.filter((u) => rows.get(u.id)?.ok).length}of${asked.length}${more}`)
    } catch (e) {
      const { afterMs, status } = (e ?? {}) as Partial<GlanceRefusal>
      // (nothing said of when: the network's failure, or no answer in time; a word that is no time: for good)
      at.wait = waitOf(afterMs === undefined ? 0 : typeof afterMs === 'number' && afterMs >= 0 ? afterMs : null, idle)
      const what = typeof status === 'number' ? `s${status}` : by.signal.aborted ? 'timeout' : 'net'
      note(n, `err${i}.${what}.${after(at.wait)}`)
    } finally {
      clock.clear(timer)
    }
  }
  /** page n of the opening of `doc` begun: read, asked and laid by a task of its own, which writes the page only while the
   *  page is still its own. What its slot has stands meanwhile, and after where no other comes of it */
  function begin(n: number, doc: PDFDocumentProxy) {
    const at: At = { ...pages.get(n), task: {}, done: undefined }
    const to = lang
    pages.set(n, at)
    let lacks = false
    void layPage(d, doc, n, at, {
      lang: to,
      lay: held(to).lay,
      rowsOf: async (units) => {
        const got = await rowsOf(units, n, at, doc, to)
        lacks = got.lacks
        // (nothing of it yet: no page laid of what it has besides, its names alone)
        return lacks && !units.some((u) => got.rows.get(u.id)?.ok) ? null : got.rows
      },
      live: () => live(n, at, doc),
      note: (x) => note(n, x),
    })
      .then((l) => {
        at.done = lacks ? 'lacks' : 'all'
        const was = at.next ?? at.laid
        // (one that comes out the same is the picture that stands; and one that lacks an answer takes the place of none read in
        // another language: a page changes whole)
        if (pages.get(n) !== at || !l || l.key === was?.key || (lacks && was && was.lang !== to)) return
        at.next = l
        d.stack.refresh(n)
      })
      // (let go: to be read again; failed: nothing more is asked of it)
      .catch((e) => {
        at.done = e === LET_GO ? undefined : e === LATE ? 'late' : 'all'
        if (e === LATE) at.wait = waitOf(0, (at.wait?.idle ?? 0) + 1)
      })
      .finally(() => {
        at.task = undefined
        // (what it was laid without may be asked by now)
        if (at.done && at.done !== 'all' && pages.get(n) === at) step()
        else tell()
      })
  }
  /** what is to lie over page n's original: over nothing, the lay its slot had, or what of it can be read before its ground is
   *  painted; then the one that is to take its place */
  const cover = (n: number): CoverContent | null => {
    opened()
    const { laid, next } = pages.get(n) ?? {}
    const bare = !d.stack.covering(n)
    const l = bare ? (laid ?? next) : (next ?? laid)
    if (!l) return null
    const first = bare ? l.blocks.filter((x) => !x.late) : []
    const some = first.length ? first : l.blocks
    return {
      kind: 'cover',
      key: some.length < l.blocks.length ? `${l.key}first` : l.key,
      // (whatever fails of a glance, a device out of room for a canvas first, is no cover, and what the slot has stands)
      over: (at) => {
        const drawn = (el: HTMLElement | null) => {
          const its = pages.get(n)
          if (its && !at.signal.aborted) its.failed = !el
          tell()
          return el
        }
        return draw(l, some, d, (x) => note(n, x), at).then(drawn, () => {
          note(n, 'draw.failed')
          return drawn(null)
        })
      },
    }
  }
  // (the pages in view as the glance's code comes, then each page as it comes into view and goes from it)
  for (let n = 1; n <= d.stack.pages; n++) if (d.stack.inView(n)) seen(n, true)
  offs.push(d.stack.on('view', ({ n, on }) => seen(n, on)))
  const healed = d.served.faces.healed?.(() => {
    for (const at of pages.values()) if (at.done === 'all') at.done = 'lacks'
    step()
  })
  if (healed) offs.push(healed)
  /** the language or the settings may be others: every page anew by those now, the ones in view first. What is answered is held, by
   *  its language, an ask on its way too; what its slot has taken stands until its page has another, but the kinds put back to the
   *  original, which go now; one nobody has seen is let go */
  const asked = () => {
    if (lang === d.lang() && sameClasses(by, d.classes())) return
    lang = d.lang()
    by = d.classes()
    for (const [n, { laid }] of pages) {
      const blocks = laid?.blocks.filter(({ b }) => shown(b, d)) ?? []
      anew(n, 'asked', laid && blocks.length ? laidOf({ ...laid, blocks }) : undefined)
    }
    step()
    d.stack.refresh()
  }
  const run = (on: boolean) => {
    if (on && !running) {
      // (from the page the reader is at, at once, though the stack may not have told it in view yet; the others stay their
      // time anew, those of a place left among them until the stack tells them gone)
      const now = clock.now()
      for (let n = 1; n <= d.stack.pages; n++) if (d.stack.inView(n)) stay.set(n, now + d.stayMs)
      if (d.stack.main()) stay.set(d.stack.main(), now)
      for (const { wait } of pages.values()) if (wait) wait.until = wait.said
    }
    running = on
    step()
  }
  return {
    run,
    cover,
    has,
    asked,
    dispose() {
      stay.clear()
      run(false)
      for (const { asking } of langs.values()) asking?.abort()
      clock.dispose()
      for (const off of offs) off()
      pages.clear()
      d.stack.refresh()
    },
  }
}

/** a page as it is drawn, read. Throws LET_GO where it went as it was begun, and its list or its faces with it: no page with nothing
 *  to draw, but one to be begun again once drawn */
async function readPage(d: GlanceDeps, doc: PDFDocumentProxy, n: number, note: (step: string) => void): Promise<Read1> {
  const [original, layers] = await Promise.all([doc.getPage(n), doc.getOptionalContentConfig()])
  const { blocks, lines, gone, things, lacks } = blocksOfPage(original, d.ops, layers)
  if (!lacks) return { original, blocks, lines, gone, things }
  note(`read.no${lacks}`)
  throw LET_GO
}

/** the page read (once an opening: `at.read`), its blocks asked of the host at the page's turn (`rowsOf`; null: none it has rows for
 *  yet) and laid once their faces are in; null where nothing of it is laid. Throws LET_GO where
 *  its work goes on no more (`live`): the page is begun again once it may be, and has the rows answered meanwhile */
async function layPage(
  d: GlanceDeps,
  doc: PDFDocumentProxy,
  n: number,
  at: At,
  o: {
    lang: string
    lay: Promise<Lay>
    rowsOf(units: readonly Unit[]): Promise<ReadonlyMap<string, Row | null> | null>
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
  const part = partOf(n, blocks, lines, read.things)
  // (a page of names alone asks nothing. A page let go is taken where it is awaited)
  const units = unitsOf(read, d)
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
  const has = await got
  if (!has) return null
  const rows = new Map(has)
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
  // (a face lost for now is asked again by itself, for as long as the page is one to be laid; it comes, and the page is laid again)
  const over = () => lay(part, from(rows))
  const [page, lost] = d.served.faces.lostIn?.(over) ?? [over(), []]
  if (lost.length) d.served.faces.heal?.(lost, live)
  const laid = page.members.flatMap((m): Set1[] => {
    const b = blocks[m.ord]
    if (m.state !== 'laid' || !b) return []
    // (its place in the page as read, whatever is asked for)
    const ord = read.blocks.indexOf(b)
    return [{ b, own: ownOf(m, b), m: { ...m, ord }, late: !legible(part.flows[m.ord]?.[0]?.style.fill) }]
  })
  const mine = page.wait.faces.length ? [] : standing(laid, lines)
  note(
    page.wait.faces.length
      ? `nolay.faces${page.wait.faces.length}`
      : `${mine.length ? `laid.m${mine.length}` : 'nolay.none'}.x${laid.length - mine.length}`,
  )
  if (page.wait.faces.length) throw LATE
  if (!mine.length) return null
  // (every letter that is no formula's, whatever its line or its face: none is cut along with one, paint.ts cropsOf)
  const math = new Set(blocks.flatMap((b) => b.math))
  const words = lines.flatMap((l) => l.runs.filter((r) => r.at.length && !math.has(r)))
  return laidOf({ read, page: { ...page, inks: words.map((r): Ink => [n, ...r.ink, 0]) }, lang: o.lang, blocks: mine })
}

/** some blocks of a page's glance: their originals covered, their translations over that, and their formulas' crops on a canvas. The
 *  covers are white as it is drawn, and take the page without its text once that is painted: a translation never waits for what it
 *  stands on, but one in a colour white does not show, and one that takes the place of another (`over`). That page is this drawing's
 *  own, given up with it. None (null) where it cannot be read as it should: turned, or in need of a ground that could not be painted
 *  (elsewhere the covers stay white) */
async function draw(
  l: Laid1,
  blocks: Set1[],
  d: GlanceDeps,
  note: (step: string) => void,
  { signal, over }: { signal: AbortSignal; over: boolean },
): Promise<HTMLElement | null> {
  const n = l.page.page
  const vp = d.stack.viewport(n)
  if (!vp || vp.rotation % 360 || !d.stack.pixels(n)?.width) {
    note('draw.turned')
    return null
  }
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
  signal.addEventListener('abort', () => dropAll(el))
  const { original, lines, gone } = l.read
  const page: Page = { ...l.page, members: blocks.map((x) => x.m) }
  const stay = inkBeside(
    lines,
    blocks.map((x) => x.own),
  )
  const under = underOf(
    blocks.flatMap((x) => coversOf(x.own, stay)),
    vp,
  )
  el.append(under, svgOf(page, vp, d.served.faces, l.lang))
  await formulas(el, page, original, d, note, signal)
  // (its page gone meanwhile, and all it is told of: nothing more of it is begun)
  if (signal.aborted) return null
  // (a part of what there is: the rest comes next, on its ground)
  if (blocks.length < l.blocks.length) return el
  const painted = bareOf(original, gone, signal, (bare) => {
    // (on its way out: it goes as it stands, its formulas too)
    if (el.inert) return
    // (in the covers' own pixels: where the page is white under its text, none of them changes)
    const ctx = under.getContext('2d') as CanvasRenderingContext2D
    ctx.globalCompositeOperation = 'source-atop'
    ctx.drawImage(bare, 0, 0)
  }).then(
    () => {
      note('ground')
      return true
    },
    () => {
      note('noground')
      return false
    },
  )
  const late = blocks.some((x) => x.late)
  return (over || late) && !(await painted) && late ? null : el
}

/** the formulas of a page's glance, on `el`: arXiv's page's own pixels, cut by the final page's hand (paint.ts) from the canvas its
 *  slot shows, again as that is drawn at another scale, and where PDF.js's cap leaves it coarser than the screen, those in view and a
 *  quarter of it round them from the page drawn anew there at the screen's own, in the scheduler's turn. Resolves once they are cut,
 *  in the task it is called in; a page that cannot have them has no glance */
async function formulas(
  el: HTMLElement,
  page: Page,
  original: PDFPageProxy,
  d: GlanceDeps,
  note: (step: string) => void,
  signal: AbortSignal,
): Promise<void> {
  const n = page.page
  const pageOf = async () => ({ render: (how) => redrawn(original, how) }) as PDFPageProxy
  /** what they are to be cut for, as last told: the canvas the slot shows and its place there, and the part of it in view */
  const now = () => ({ from: d.stack.pixels(n), vp: d.stack.viewport(n) as PageViewport })
  let want = { ...now(), seen: null as Box | null }
  /** what they are cut for: the whole page's (`base`) from that canvas (`had`), and those of a part of it drawn anew over them
   *  (`at`, device pixels at `scale`) */
  let had: HTMLCanvasElement | null = null
  let base: HTMLCanvasElement | null = null
  let fine: { scale: number; at: Box; el: HTMLCanvasElement } | null = null
  let busy = false
  /** the part to be drawn anew now: none where the slot's canvas is as sharp as the screen, or `has` holds all that is in view */
  const lacks = (has: typeof fine) => {
    const { from, vp, seen } = want
    const dpr = devicePixelRatio
    if (!base || !from || !seen || from.width > 0.99 * vp.width * dpr) return null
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
    const { from, vp } = want
    if (signal.aborted || !from?.width) return
    if (had !== from) {
      had = from
      const round = roundOf(from.closest<HTMLElement>('.page'))
      const [w, h] = cropGrid(vp, { sx: 1, sy: 1 }, round).css
      const scale = { sx: from.width / w, sy: from.height / h }
      const next = await cropsFor(page, pageOf, vp, null, scale, signal, round, from).catch((e) => {
        // (what stands is of those before: cut anew as they are next told)
        if (had === from) had = null
        throw e
      })
      if (signal.aborted || had !== from) return next ? dropCanvas(next) : undefined
      for (const was of [base, fine?.el]) if (was) dropCanvas(was)
      ;[base, fine] = [next, null]
      if (next) el.append(next)
    }
    if (busy || !lacks(fine)) return
    busy = true
    let asked = want
    const draw = async () => {
      asked = want
      const [to, of] = [lacks(fine), base]
      const el = to && (await detailCropsFor(page, pageOf, asked.vp, null, to.area, signal))
      return el && of && { ...to, el, of, hole: holeOf(to.area, asked.vp) }
    }
    const next = await d.stack.turn(n, d.stack.showing(n) ?? '', signal, draw).catch(() => null)
    busy = false
    // (none drawn: asked for again where another part is to be meanwhile, else as the page is next looked at)
    if (!next) return want === asked ? undefined : fit()
    if (signal.aborted || !want.from?.width || next.of !== base || lacks(next)) {
      dropCanvas(next.el)
      return fit()
    }
    next.of.style.clipPath = next.hole
    if (fine) dropCanvas(fine.el)
    fine = next
    el.append(next.el)
  }
  await fit()
  if (signal.aborted) return
  const off = d.stack.on('area', ({ n: of, seen: [x0, y0, x1, y1] }) => {
    if (of !== n || !d.stack.pixels(n)) return
    const { from, vp } = now()
    // (what is on the page of it: no drawing reaches past the page's edge to hold more)
    want = { from, vp, seen: [Math.max(0, x0), Math.max(0, y0), Math.min(vp.width, x1), Math.min(vp.height, y1)] }
    fit().catch(() => note('draw.failed'))
  })
  signal.addEventListener('abort', off)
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
function ownOf(m: Laid, b: Block): Own {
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
function standing(laid: Set1[], lines: L[]): Set1[] {
  let kept = laid.map((x) => {
    const { m } = x
    const size = m.fit?.size ?? 10
    return {
      x,
      own: x.own,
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
