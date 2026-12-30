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
// Each unit of a page keeps its own state in the visit, by the language and by all it is (read.ts: its id is of its kind and its content, each
// mark and formula in its place): the host's row for it; none to come (null); or when it may be asked again (`Wait`). Nothing else is kept
// of an ask, and the rest is read off these. What is asked is what the pages in view have with neither an answer nor a time to
// wait for. What is drawn of a page is what the language asked for has of it, in part as whole, and arXiv's page for the rest. What
// is said of a page (`has`) is said of that language alone.
//
// Another language, or another choice of what to translate (`asked`), makes every page anew. What a page shows stands until the
// first answer in that language: what there is of it takes its place then, and arXiv's page where no more is to come; where each unit
// is only to be asked again later, it stands until one is answered. Only a kind of text put back to the original goes at once, and so
// does a page laid that nobody has seen yet. What is answered is used at once, whatever stops the asks. An ask on its way in the
// language before goes on, its answer kept under that language: the reader may come back to it.
//
// Every time is kept as a moment, never as a timer alone: when a page has stayed long enough, when a page may be asked again. One
// timer is set, at the next of them, and everything is judged anew then (`step`), as at each
// event; so a stop loses nothing, and the time a unit is told runs on through it. Stopped is no failure: a page whose lay a stop
// ended is laid again, never held as one with nothing to draw.
//
// Work is begun for a page in view alone, whichever page of the paper it is, and for none ahead of the reader: the page at
// the reader's (the stack's `main`) as the glance goes on, any other once it has stayed in view `stayMs` without a break (a
// page scrolled past is read and asked nothing). A page that leaves the view keeps an ask on its way and what comes of it; one not
// asked yet is asked when it has stayed in view again.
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
// Whose a page is is said by the document of its opening, its number and what is asked for (another language's is another): what is
// begun of a page writes it only while it is still that one, and a page laid is named to the stack whatever else is so.
//
// A reader has one ask of its glance on its way at a time in a language: of the pages in view with units to ask, the one the
// reader is at first, then the others in their order (no ask on its way is given up for another page). A unit another page was answered
// for is not asked again; one another page was told to wait for is, once, as a host may hold it for this one; and a page that lacks
// nothing asks nothing. What an ask comes to is a row, a time, or neither, unit by unit: one
// it says nothing of gets no translation, is not asked again in the visit, and its block stays arXiv's. An ask holds as much as the
// host takes, and what it took none of is left with no time to wait for: so a page is asked until each of its units is told something, and
// what is held of its last is had whatever its first are told (a day's limit reached).
//
// An ask that brought nothing, whoever failed (the host's refusal, the network, no answer in ASK_MS), is made again when the host says,
// and no sooner than the session's own pace has it (machine.ts `backoff`), each in a row counted; however often, with no act of the
// reader's, while the page is in view. That time of ours is let go as the glance goes on again (the browser online, the tab shown); the
// host's is not. One refused with no time (`null`) is not made again.
//
// What a page has to read as it stands is one word (`has`), the reader's to say: its translation, one to come and when, or none.
//
// An original opened again leaves of the opening before what is known of each unit alone. An ask of it on its way keeps the one place
// until it is answered or its ASK_MS are over (a host that gives it up with its signal): a page of the new opening with units to ask
// waits behind it, has what it brings of the same content, and has no glance where its final page comes first.
//
// What became of each page is told as it happens (`note`, where the reader gives one: its record of the visit, read off the
// page as the probe's moments): a step's name and its counts, never a word of the page. `p<n>.in1`, `.out1` (its slot come
// into view and gone from it, the first three times); `.px.view` (drawn and in view long enough: the page begun), or
// `.skip.nodoc` (so and not begun: no original); `.read.nolist` (no list of its drawing to read its glyphs off: the page went
// as it was begun, and is begun again), `.read.noface` (a face of it not there: begun again as well); `.read.b<blocks>.u<units>` or
// `.read.none`; `.ask<i>.u<units>` (its i-th ask of the visit sent), `.ans<i>.ok<rows>of<units>`, with `.left<units>.after<ms>` where
// some are to be asked again, the first of them then, `.err<i>.<s<status>|timeout|net>.<after<ms>|never>`; `.faces` (laid of what is
// answered, its faces waited for), `.laid.m<blocks>.x<taken out by the check>`, or `.nolay.stopped`,
// `.nolay.faces<n>`, `.nolay.none`, with `.x<taken out>`; `.shown.b<blocks>` (a line of it on the page), or `.draw.nopixels`
// (its slot's canvas let go meanwhile), `.draw.failed`; `.ground` (the page without its text in its covers, at each drawing), or `.noground` (it could not be, or its
// cover went first); `.words` (its text to select, copy and find is over it), or `.words.failed` (none is told where its picture went first); `.final` (a page of
// the layer shown in its slot, glanced or not).
import type { OutPiece, Row, Unit } from '@readarxiv/format'
import type { OPS, PageViewport, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { kindShown, sameClasses } from '../compose/classes.ts'
import { type Ink, type Lay, type Laid, layAhead, type Page } from '../compose/page.ts'
import { cropGrid, cropsFor, detailCropsFor, dropAll, dropCanvas, holeOf, roundOf, svgOf } from '../compose/paint.ts'
import type { createSelection } from '../compose/selection.ts'
import type { Served } from '../compose/served.ts'
import { decidedFor } from '../compose/text-rendering.ts'
import type { Kit } from '../pdfjs/kit.ts'
import { backoff, SAID_MS } from '../session/machine.ts'
import { type Clock, ownedClock } from '../stack/clock.ts'
import { atRest, type CoverContent, inHand, type Stack } from '../stack/stack.ts'
import { BARE_SCALE, type Box, bareOf, legible, onto, redrawn, seenAt } from './glyphs.ts'
import { between, type Block, blocksOfPage, partOf, widened } from './read.ts'
import type { L } from './table.ts'

/** an ask's answer is waited for this long (the server answers with what came after 8 s) */
const ASK_MS = 20_000
/** when a unit may be asked again: ms from now (0: at once), and that moment on the wall's clock where the host's server names it, which is
 *  what a reader is told */
export interface GlanceWhen {
  afterMs: number
  at?: number | undefined
}
/** what an ask came to: the rows of the units it answers; and of the others those to be asked again, each by its place in the units asked
 *  and at its own time. One that is in neither gets no translation, and stays the original's */
export interface GlanceCame {
  rows: readonly Row[]
  left?: readonly ({ unit: number } & GlanceWhen)[]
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
  at?: number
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
  /** when a pane last scrolled, by the browser's clock: the words of a glance are laid once both stand */
  scrolledAt(): number
  /** the original, once open */
  doc(): PDFDocumentProxy | null
  /** PDF.js's names of what it draws, by which a drawn page's glyphs are read */
  ops: typeof OPS
  /** PDF.js's own builder of a text layer, as the final pages have theirs */
  kit: Pick<Kit, 'viewer'>
  /** the paint of the reader's selection, for the words just laid (selection.ts, which they bring) */
  paints(make: typeof createSelection): void
  /** the served faces, and a language's typesetter over their measure, once its patterns are read */
  served: Served
  lay(lang: string): Promise<Lay>
  ask: GlanceAsk
  lang(): string
  /** the reader's settings of what is shown translated */
  classes(): Parameters<typeof kindShown>[1]
  /** whether page n may be asked of the host: no final page of it is there or on its way, as the reader knows */
  may(n: number): boolean
  /** whether a final version may come yet, as the reader knows: of the first page's small print it leaves in English what is its
   *  authors', which no page tells, and what is read in translation is not to go back to English */
  final(): boolean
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
/** a time waited for: `until`, no sooner than the host `said`, both the clock's; `at`, `until` on the wall's; `idle`, how many tries in a
 *  row have brought nothing */
type Wait = { until: number; said: number; at: number; idle: number }
/** a page of an opening, as it is asked for now: whether it is being read or laid (`busy`); what is read of it; how many of its units had
 *  an answer as it was last laid (`of`; Infinity: it cannot be read or laid); the lay its slot has taken (`laid`, drawn again from where
 *  the page comes back) and the one that is to take its place (`next`, seen by nobody); `late`: a face of it did not come, when it is laid
 *  again; `failed`: its glance could not be drawn, the last time it was to be */
type At = {
  busy?: boolean
  read?: Read1
  of?: number | undefined
  laid?: Laid1 | undefined
  next?: Laid1 | undefined
  late?: Wait | undefined
  failed?: boolean
}
/** whether the reader's settings leave no kind of `b` the original's (an author's words only while a final version may come) */
const shown = (b: Block, d: GlanceDeps) =>
  b.of.every((kind) => kindShown(kind, d.classes()) || (kind === 'author' && !d.final()))
/** a lay let go undone, the glance stopped or its page another's by then: no failure of it, the page to be laid again */
const LET_GO = Symbol('let go')
/** a page whose faces did not all come: laid again as a unit whose ask brought nothing is asked again */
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
  /** what the visit holds in a language: of each unit, by its id, the host's row or that there is none to come (null), on whatever page
   *  it was asked; else, by the page that asked and its id, when that page may ask again (the host's word on one page is none on another);
   *  the ask on its way, given up with the glance or where no answer has come in ASK_MS; and its typesetter */
  type Lang = {
    units: Map<string, Row | null>
    waits: Map<string, Wait>
    asking: AbortController | null
    lay: Promise<Lay>
  }
  const langs = new Map<string, Lang>()
  const held = (to: string): Lang => {
    const has = langs.get(to) ?? { units: new Map(), waits: new Map(), asking: null, lay: d.lay(to) }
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
  /** the units of page n as it is read, in the language now: those `answered`, each with its row or none (null); those that `lack` an
   *  answer, each with its wait where the page was told one; and whether the `most` of them is translated, by their words: a line it
   *  shares with another page is not a page's translation */
  const known = (n: number, read: Read1) => {
    const answered = new Map<string, Row | null>()
    const lack: { unit: Unit; wait: Wait | undefined }[] = []
    const { units, waits } = held(lang)
    let rest = 0
    for (const unit of unitsOf(read, d)) {
      const row = units.get(unit.id)
      rest += (row?.ok ? -1 : 1) * JSON.stringify(unit.content).length
      if (row === undefined) lack.push({ unit, wait: waits.get(`${n}.${unit.id}`) })
      else answered.set(unit.id, row)
    }
    return { answered, lack, most: rest <= 0 }
  }
  /** whether page n may be asked of the host now: it has stayed in view, and its final page is not on its way */
  const askable = (n: number) => running && d.may(n) && (stay.get(n) ?? Infinity) <= clock.now()
  /** whether `at`, page n of the opening of `doc`, is laid: it is still that page, and has a glance or may have one */
  const live = (n: number, at: At, doc: PDFDocumentProxy | null) =>
    pages.get(n) === at && d.doc() === doc && (!!at.laid || (running && d.may(n)))
  /** whether page n is to be read, or laid of what is answered: more than as it was last laid, a translation or all there is to come. Not
   *  while a unit of it is yet to be asked for the first time: it is laid of what that brings */
  const due = (n: number) => {
    const at = pages.get(n)
    if (at?.busy || at?.of === Infinity) return false
    if (!at?.read) return askable(n)
    const { answered, lack } = known(n, at.read)
    return (
      answered.size > (at.of ?? -1) &&
      (!lack.length || [...answered.values()].some((x) => x?.ok)) &&
      lack.every((x) => x.wait) &&
      (at.late?.until ?? 0) <= clock.now() &&
      live(n, at, of)
    )
  }
  /** the original open now, the pages those of its opening. Of another, or of none, a page of the one before is no page: what was
   *  still asked for them writes no page and tells nothing */
  const opened = () => {
    const doc = d.doc()
    if (doc !== of) pages = new Map()
    of = doc
    return doc
  }
  /** page n as it is read and no more: `laid` its glance meanwhile, or none */
  const anew = (n: number, laid?: Laid1) => {
    const { read } = pages.get(n) ?? {}
    pages.set(n, { ...(read ? { read } : {}), laid })
  }
  /** what page n has to read as it stands */
  const has = (n: number): GlanceHas => {
    const at = pages.get(n)
    const { read, laid, next } = at ?? {}
    const mine = laid?.lang === lang ? laid : null
    const drawn = !!mine && !!d.stack.covering(n)?.startsWith(mine.key)
    const { lack, most } = read ? known(n, read) : { lack: [], most: false }
    if (drawn && most) return 'quick'
    // (nothing of it to translate: a page with no line is one of a scan where none read so far has any)
    if (read && !read.blocks.some((b) => shown(b, d)))
      return read.lines.length || [...pages.values()].some((x) => x.read?.lines.length) ? 'kept' : 'scan'
    const waits = lack.map((x) => x.wait).sort((a, b) => (a?.until ?? 0) - (b?.until ?? 0))
    if (waits[0] && waits[0].until - clock.now() > SAID_MS) return waits[0].at
    // (not begun, or to be asked or drawn; one that could not be read is no page begun: it is as it is next drawn)
    const comes = at?.busy || at?.late || next || (mine && !drawn) || (d.may(n) && (lack.length || !at))
    return comes && !at?.failed && at?.of !== Infinity ? 'soon' : 'none'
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
   * Everything judged anew, at each event and at the next moment something waits for: the pages ready read, or laid of what is answered;
   * the one place given; the page the reader is at told. The place, where it is free, is the page's the reader is at first, then the
   * others' in their order. A page the stack tells in view still and that stands there no more is passed over: the
   * stack's word of it is on its way, late where a pane is back on screen at another place. `also`: a page just answered, laid though the
   * reader has left it
   */
  const step = (also?: number) => {
    clock.clear(alarm)
    const now = clock.now()
    const doc = opened()
    // (once arXiv's page is in its slot; one drawn, ready and not begun says why: no original)
    for (const n of new Set([...stay.keys(), ...(also ? [also] : [])]))
      if (due(n) && d.stack.pixels(n)) {
        if (!pages.get(n)?.read) note(n, doc ? 'px.view' : 'skip.nodoc')
        if (doc) begin(n, doc)
      }
    tell()
    if (!running) return
    const main = d.stack.main()
    /** what each page in view that can be laid lacks */
    const lacks = [...stay.keys()].flatMap((n) => {
      const at = pages.get(n)
      return at?.read && at.of !== Infinity ? [{ n, at, read: at.read, lack: known(n, at.read).lack }] : []
    })
    const [next] = lacks
      .map(({ lack, ...x }) => ({ ...x, units: lack.flatMap((l) => ((l.wait?.until ?? 0) <= now ? [l.unit] : [])) }))
      .filter(({ n, units }) => units.length && askable(n) && d.stack.pixels(n) && d.stack.stands(n))
      .sort((a, b) => Number(b.n === main) - Number(a.n === main) || a.n - b.n)
    if (next && !held(lang).asking) void ask(next.n, next.at, next.read, next.units)
    const laid = pages.get(main)?.laid
    if (laid && !laid.told && d.stack.covering(main)?.startsWith(laid.key)) {
      laid.told = true
      // (a turn later: the stack may be putting it in place, and nothing of its own is to be asked from within that)
      queueMicrotask(() => d.doc() === doc && d.told?.(main))
    }
    const times = lacks.flatMap(({ at, lack }) => [at.late?.until ?? 0, ...lack.map((x) => x.wait?.until ?? 0)])
    const ahead = Math.min(...[...stay.values(), ...times].filter((x) => x > now))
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
    d.stack.on('drawn', () => step()),
    d.stack.on('shown', ({ n, key }) => {
      // (a page of the layer: the glance's end there, its picture and what was to come of one gone, what is answered kept; and the one
      // moment a page with none has)
      if (key.startsWith('laid:')) {
        note(n, 'final')
        return anew(n)
      }
      const at = pages.get(n)
      if (!at || !key.startsWith('glance:')) return
      // (its slot has taken it: it is the page's from now, the one before it no more)
      if (at.next && key.startsWith(at.next.key)) [at.laid, at.next] = [at.next, undefined]
      note(n, `shown.b${at.laid?.blocks.length}`)
      queueMicrotask(() => step())
    }),
  ]
  /** a wait as the host says it, and of ours where so many tries in a row (`idle`) have brought nothing (machine.ts `backoff`) */
  const waitOf = ({ afterMs, at }: GlanceWhen, idle: number): Wait => {
    const said = clock.now() + afterMs
    const until = Math.max(said, idle && clock.now() + backoff(idle))
    return { until, said, at: at ?? Date.now() + until - clock.now(), idle }
  }
  /** `units` of page n (`at`, as it is `read`) asked of the host in the language now, given up where no answer comes: what is known of each
   *  is what it says of it */
  async function ask(n: number, at: At, read: Read1, units: Unit[]) {
    const to = lang
    const its = held(to)
    const by = new AbortController()
    its.asking = by
    const i = (sent.get(n) ?? 0) + 1
    sent.set(n, i)
    note(n, `ask${i}.u${units.length}`)
    const timer = clock.later(() => by.abort(), ASK_MS)
    // (while the answer comes, the faces its Latin will be set in: those a lay of the blocks' own words waits for)
    const [doc, own] = [of, units.map(({ id, content }) => [id, { id, ok: true, content, by: '' } as Row] as const)]
    const { part } = partIn(d, n, read)
    its.lay.then((lay) => facesOf(d, lay, part, new Map(own), () => live(n, at, doc))).catch(() => {})
    /** `asked` to be asked again: how the record tells the first of them. Each is once more in a row told to wait, but where the host has
     *  only taken no more than the others (`some`: it said more of those) */
    const later = (asked: { unit: Unit; when: GlanceWhen }[], some = false) => {
      const waits = asked.map(({ unit, when }) => {
        const key = `${n}.${unit.id}`
        const wait = waitOf(when, some && !when.afterMs ? 0 : 1 + (its.waits.get(key)?.idle ?? 0))
        its.waits.set(key, wait)
        return wait.until
      })
      return `after${Math.round(Math.min(...waits) - clock.now())}`
    }
    try {
      // (a turn later: nothing is asked from within the stack's own task)
      await null
      const came = await d.ask(units, n, to, by.signal)
      const { rows, left = [] } = (Array.isArray(came) ? { rows: came } : came) as GlanceCame
      const none = units.flatMap((unit, k) => {
        const [row, when] = [rows.find((r) => r.id === unit.id), left.find((x) => x.unit === k)]
        if (!row && when) return [{ unit, when }]
        its.units.set(unit.id, row ?? null)
        return []
      })
      const some = none.length < units.length || none.some((x) => x.when.afterMs)
      const more = none.length ? `.left${none.length}.${later(none, some)}` : ''
      note(n, `ans${i}.ok${rows.filter((r) => r.ok).length}of${units.length}${more}`)
    } catch (e) {
      // (nothing said of when: the network's failure, or no answer in time. No time, or a word that is none: for good)
      const { afterMs = 0, at, status } = (e ?? {}) as Partial<GlanceRefusal>
      const again = typeof afterMs === 'number' && afterMs >= 0
      const what = typeof status === 'number' ? `s${status}` : by.signal.aborted ? 'timeout' : 'net'
      if (!again) for (const { id } of units) its.units.set(id, null)
      note(n, `err${i}.${what}.${again ? later(units.map((unit) => ({ unit, when: { afterMs, at } }))) : 'never'}`)
    } finally {
      clock.clear(timer)
      its.asking = null
      step(n)
    }
  }
  /** page n of the opening of `doc` read, or, read already, laid of what is answered now, which takes the place of what its slot has: a
   *  translation, or arXiv's page where there is none */
  function begin(n: number, doc: PDFDocumentProxy) {
    const at = pages.get(n) ?? {}
    pages.set(n, at)
    at.busy = true
    const reading = async () => {
      const read = await readPage(d, doc, n, (x) => note(n, x))
      if (read) at.read = read
    }
    const laying = async (read: Read1) => {
      const rows = known(n, read).answered
      const [to, lay] = [lang, held(lang).lay]
      // (its names alone are no translation of a page that has more)
      const some = !rows.size || [...rows.values()].some((x) => x?.ok)
      const o = { lang: to, lay, rows, live: () => live(n, at, doc), note: (x: string) => note(n, x) }
      const l = some ? await layPage(d, n, read, o) : null
      at.of = rows.size
      at.late = undefined
      const was = at.next ?? at.laid
      // (one that comes out the same is the picture that stands)
      if (pages.get(n) !== at || l?.key === was?.key) return
      at.next = l ?? undefined
      if (!l) at.laid = undefined
      d.stack.refresh(n)
    }
    void (at.read ? laying(at.read) : reading())
      .catch((e) => {
        if (e === LATE) at.late = waitOf({ afterMs: 0 }, (at.late?.idle ?? 0) + 1)
        // (failed: nothing more is asked of it)
        else if (e !== LET_GO) at.of = Infinity
      })
      .finally(() => {
        at.busy = false
        if (at.read && pages.get(n) === at) step()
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
        return draw(l, some, d, clock, (x) => note(n, x), at).then(drawn, () => {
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
    for (const at of pages.values()) at.of = undefined
    step()
  })
  if (healed) offs.push(healed)
  /** the language or the settings may be others: every page anew by those now, the ones in view first. What its slot has taken stands
   *  until what it is laid of in those takes its place, but the kinds put back to the original, which go now; one nobody has seen is
   *  let go */
  const asked = () => {
    if (lang === d.lang() && sameClasses(by, d.classes())) return
    lang = d.lang()
    by = d.classes()
    for (const [n, { laid }] of pages) {
      const blocks = laid?.blocks.filter(({ b }) => shown(b, d)) ?? []
      anew(n, laid && blocks.length ? laidOf({ ...laid, blocks }) : undefined)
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
      const waits = [...langs.values()].flatMap((x) => [...x.waits.values()])
      for (const x of [...waits, ...[...pages.values()].map((at) => at.late)]) if (x) x.until = x.said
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

/** a page as it is drawn, read; null where it went as it was begun, and its list or its faces with it: to be begun again once drawn */
async function readPage(d: GlanceDeps, doc: PDFDocumentProxy, n: number, note: (step: string) => void) {
  const [original, layers] = await Promise.all([doc.getPage(n), doc.getOptionalContentConfig()])
  const { blocks, lines, gone, things, lacks } = blocksOfPage(original, d.ops, layers)
  if (lacks) {
    note(`read.no${lacks}`)
    return null
  }
  const read: Read1 = { original, blocks, lines, gone, things }
  const some = blocks.filter((b) => shown(b, d)).length
  note(some ? `read.b${some}.u${unitsOf(read, d).length}` : 'read.none')
  return read
}

/** what of a page read is laid: the blocks the reader's settings leave none of the original's, and their part (what they leave the
 *  original's on the final page is so here: a translation never goes back to English) */
const partIn = (d: GlanceDeps, n: number, read: Read1) => {
  const blocks = read.blocks.filter((b) => shown(b, d))
  return { blocks, part: partOf(n, blocks, read.lines, read.things) }
}
type Rows = ReadonlyMap<string, Row | null>
/** the rows a lay takes from `rows` (a unit the host answered none for has none: it stays the original's) */
const from = (rows: Rows) => ({ get: (id: string) => rows.get(id) ?? undefined, done: true })
/** the faces a lay over `rows` waits for, asked while it is wanted (`live`), and how the reader's text is drawn, the final pages' too */
const facesOf = (d: GlanceDeps, lay: Lay, part: Parameters<Lay>[0], rows: Rows, live: () => boolean) => {
  void decidedFor(d.root, d.served.faces)
  return layAhead(lay, part, from(rows), (fs, wanted) => d.served.faces.ready(fs, wanted), live)
}

/** a page read, laid of the `rows` answered once their faces are in; null where nothing of it is laid. Throws LET_GO where it is wanted
 *  no more (`live`), LATE where a face of it did not come */
async function layPage(
  d: GlanceDeps,
  n: number,
  read: Read1,
  o: { lang: string; lay: Promise<Lay>; rows: Rows; live(): boolean; note(step: string): void },
): Promise<Laid1 | null> {
  const { live, note } = o
  const { lines } = read
  const { blocks, part } = partIn(d, n, read)
  if (!blocks.length) return null
  // (a turn later: the stack's task it may be begun in asks nothing)
  const lay = await o.lay
  const rows = new Map(o.rows)
  // (a formula on lines of its own stays where the page has it: a translation that has two of them the other way about says
  // of each what the other is)
  for (const b of blocks) {
    const kept = b.els.flatMap(([id, e]) => (e.keep ? [id] : []))
    const row = 'unit' in b ? rows.get(b.unit.id) : null
    if (row?.ok && `${elsIn(row.content).filter((id) => kept.includes(id))}` !== `${kept}`) rows.set(row.id, null)
  }
  note('faces')
  await facesOf(d, lay, part, rows, live)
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
  const math = new Set(blocks.flatMap((b) => [...b.math.keys()]))
  const words = lines.flatMap((l) => l.runs.filter((r) => r.at.length && !math.has(r)))
  return laidOf({ read, page: { ...page, inks: words.map((r): Ink => [n, ...r.ink, 0]) }, lang: o.lang, blocks: mine })
}

/** some blocks of a page's glance: their originals covered, their translations over that, and their formulas' crops on a canvas. The
 *  covers are white as it is drawn, and take the page without its text once that is painted: a translation never waits for what it
 *  stands on, but one in a colour white does not show, and one that takes the place of another (`over`). That page is this drawing's
 *  own, given up with it. None (null) where its slot has no pixels to cut from, or it is in need of a ground that could not be painted
 *  (elsewhere the covers stay white) */
async function draw(
  l: Laid1,
  blocks: Set1[],
  d: GlanceDeps,
  clock: Clock,
  note: (step: string) => void,
  { signal, over }: { signal: AbortSignal; over: boolean },
): Promise<HTMLElement | null> {
  const n = l.page.page
  const { original, lines, gone } = l.read
  const scale = d.stack.viewport(n)?.scale
  if (!scale || !d.stack.pixels(n)?.width) {
    note('draw.nopixels')
    return null
  }
  const vp = seenAt(original, scale)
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
  // (its words to select, copy and find, once its reader has it before them and the panes stand: no picture waits for them, nor does
  // the code of the first)
  let begun = false
  const words = async (slot: Element) => {
    const { wordsOn } = await import('./words.ts')
    // (nor while the original's, which they take the place of, are in their reader's hand)
    const theirs = () => slot.querySelector('.page > .textLayer')
    await atRest(() => (inHand(theirs()) ? clock.now() : d.scrolledAt()), clock, signal)
    // (none on a picture on its way out, another in its place; one scrolled past is told of again as it comes back)
    begun = !el.inert && d.stack.inView(n)
    if (!begun) return
    await wordsOn(el, { ...l, page, blocks }, vp, d, signal)
    if (signal.aborted) return
    // (the original's go out of the page with this, styles.ts, and not before; the focus, had they it, to the page itself)
    if (theirs()?.contains(document.activeElement)) d.stack.focus(n)
    el.dataset.axtGlance = 'words'
    note('words')
  }
  const off = d.stack.on('area', ({ n: of }) => {
    if (begun || of !== n || el.inert || !el.parentElement) return
    begun = true
    words(el.parentElement).catch(() => signal.aborted || note('words.failed'))
  })
  signal.addEventListener('abort', off)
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
  const now = () => ({ from: d.stack.pixels(n), vp: seenAt(original, d.stack.viewport(n)?.scale ?? 1) })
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
  // (its size in the page's units, which are not points on every page: /UserUnit, in the page's own scale already)
  const [x0, y0, x1, y1] = vp.viewBox as Box
  const [w, h] = [(under.width * (x1 - x0)) / own.width, (under.height * (y1 - y0)) / own.height]
  under.style.setProperty('--axt-crops-w', `calc(var(--total-scale-factor) * ${w}px)`)
  under.style.setProperty('--axt-crops-h', `calc(var(--total-scale-factor) * ${h}px)`)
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
