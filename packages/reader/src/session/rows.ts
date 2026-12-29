// The rows made here (docs/PDF-READER.md §11.10): the paper's own names first (§19.14), then the units nearest the page in
// view (the units that page and the next wait on), then ahead before behind, a unit behind the reading place counted twice as
// far; the paper's title and abstract as an LLM's context; a retry asking for the units with no row alone (those translated
// are held). Pure: the reader gives it the units, the rows held and the reading place.
import { type Row, toggleKind, type Unit } from '@readarxiv/format'
import { kindShown } from '../compose/classes.ts'
import { committed, hides, type Page } from '../compose/page.ts'
import type { Prefs } from '../prefs.ts'
import { plainOf } from './contents.ts'
import type { ReaderState } from '../reader.ts'
import { againOf, goesOn, type Look, linkSaid, lookSaid, needsOf, type RowsStop, type State } from './machine.ts'

/** the paper's context, as a translator whose replies depend on it reads it (packages/translate's PaperContext) */
export interface PaperContext {
  title?: string
  abstract?: string
}
/** where the abstract is cut: it travels with every batch, and a long one is wasted tokens (R core/extractor/context.ts) */
export const ABSTRACT_MAX_CHARS = 1200

/** the paper's title (as the reader knows it) and abstract (its units of kind `abstract`, joined, cut at a word) for an LLM */
export function contextOf(units: readonly Unit[], title: string): PaperContext {
  const a = units
    .filter((u) => u.kind === 'abstract')
    .map((u) => plainOf(u.content))
    .filter(Boolean)
    .join(' ')
  const clip = (s: string) =>
    s.length <= ABSTRACT_MAX_CHARS ? s : `${s.slice(0, ABSTRACT_MAX_CHARS).replace(/\s+\S*$/, '')}...`
  return { ...(title ? { title } : {}), ...(a ? { abstract: clip(a) } : {}) }
}

/**
 * The units in the order they are asked for: the paper's own names (units of kind `name`, which no page waits on and every
 * theorem head of their name reads: PDF-READER §19.14) first, so that the first
 * batch carries them; then those `near` names (the units the page in view and the next wait on), in their own order; then by
 * their distance from the reading place (`anchor`, an index into `units`: the first near unit's, else the page's share of the
 * paper), ahead before behind, a unit behind counted twice as far
 */
export function ranked<U extends { id: string; kind?: string }>(
  units: readonly U[],
  near: ReadonlySet<string>,
  anchor: number,
): U[] {
  const rank = (i: number, u: U) => {
    if (u.kind === 'name') return -1
    if (near.has(u.id)) return 0
    const d = i - anchor
    return d >= 0 ? 1 + d : 1 - 2 * d
  }
  return units
    .map((u, i) => [rank(i, u), i, u] as const)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map((x) => x[2])
}
/** the reading place as an index into `units`: the first unit near names, else page `page`'s share of `pages` */
export function anchorOf(
  units: readonly { id: string }[],
  near: ReadonlySet<string>,
  page: number,
  pages: number,
): number {
  let at = -1
  if (near.size) at = units.findIndex((u) => near.has(u.id))
  return at >= 0 ? at : Math.floor(((Math.max(1, page) - 1) / Math.max(1, pages)) * units.length)
}

/** the units still to ask for: those with no row, or a row that is not a translation (a retry asks again for the rest only) */
export const missingOf = <U extends { id: string }>(units: readonly U[], held: ReadonlyMap<string, Row>): U[] =>
  units.filter((u) => !held.get(u.id)?.ok)

/** a row taken into those held: a translation is never replaced by a failure (a near call's and the first call's of one unit) */
export function keep(held: Map<string, Row>, r: Row): boolean {
  const had = held.get(r.id)
  if (had?.ok && !r.ok) return false
  held.set(r.id, r)
  return true
}
/** why the units held with no translation got none (the run stopped short): the service's word, the most telling of them
 *  (unconfigured, then unavailable, then refused; an abort is no word), null where none was lost */
export function stopOf(units: readonly { id: string }[], held: ReadonlyMap<string, Row>): RowsStop | null {
  const RANK = { unconfigured: 3, unavailable: 2, refused: 1, aborted: 0 } as const
  let best: RowsStop | null = null
  for (const u of units) {
    const r = held.get(u.id)
    if (!r || r.ok || r.why.kind === 'aborted') continue
    if (!best || RANK[r.why.kind] > RANK[best.kind]) best = r.why
  }
  return best
}
/** whether a page asked near the view is shown as arXiv's by the rule, settled and never laid (PDF-READER §11.8, the `layer`
 *  events' `original`): no part lays a line on it (the head names none), or it was laid with nothing of its own */
export function shownAsOriginal(part: string | null | undefined, page: Page | null): boolean {
  return part === null || (!!page && committed(page) && !hides(page))
}
/** the one word of whether a page has no final version: it is shown as arXiv's by that rule, and not because all of it is to stay so
 *  by the reader's choice (`left`), beside what the paper keeps (`kept`), which is its final version. Its glance stands for it, as in
 *  a paper with no layer */
export function bare(part: string | null | undefined, page: Page | null): boolean {
  const of = ((part && page?.members) || []).map((m) => m.state)
  return shownAsOriginal(part, page) && !(of.includes('left') && of.every((s) => s === 'left' || s === 'kept'))
}
/** a member's state that is no translation held drawn as the original: laid; the reader's toggle (`left`); the paper's own keep
 *  (`kept`); a page still waiting; `none`, no row, or a member another page lays (a paragraph's lines past its page's end) */
const NOT_HELD: ReadonlySet<string> = new Set(['laid', 'left', 'kept', 'waiting', 'none'])
/**
 * The units a committed page draws as arXiv's though their row was accepted (PDF-READER §18.117), counted once each by the cause
 * its member states: the prepare's (`unlocated`, `unwrapped`, `page`) or the lay's (`unfit`, `unproven`, a face, …). The rows'
 * count (viewOf) calls them got and the page count (shownAsOriginal) only sees whole pages: told beside `lost`, state alone.
 * `member` the part's member by ord (its unit id, `text`); a row that is none or failed is lost, counted there, not here
 */
export function heldAsOriginal(
  pages: Iterable<Page>,
  member: (ord: number) => { text?: unknown } | null,
  held: ReadonlyMap<string, Row>,
): Record<string, number> {
  const seen = new Set<string>(),
    out: Record<string, number> = {}
  for (const page of pages) {
    if (!committed(page)) continue
    for (const m of page.members) {
      if (NOT_HELD.has(m.state)) continue
      const id = member(m.ord)?.text
      if (typeof id !== 'string' || seen.has(id) || !held.get(id)?.ok) continue
      seen.add(id)
      out[m.state] = (out[m.state] ?? 0) + 1
    }
  }
  return out
}
/** heldAsOriginal over the pages the composer laid in its generation now, pages 1..`pages`, read from the composer itself: a
 *  page settled as arXiv's (nothing of its own hidden) is laid and never committed, so no event of commits holds it; a commit of
 *  the generation before, shown muted until this one's, is not what the reader shows of this generation */
export function heldOn(
  composer: {
    page(n: number): Page | null
    laid(n: number): Page | null
    muted(n: number): boolean
    member(ord: number): { text?: unknown } | null
  },
  pages: number,
  held: ReadonlyMap<string, Row>,
): Record<string, number> {
  const now: Page[] = []
  for (let n = 1; n <= pages; n++) {
    const p = composer.page(n)
    if (p && !(composer.muted(n) && p === composer.laid(n))) now.push(p)
  }
  return heldAsOriginal(now, (o) => composer.member(o), held)
}
/** the run the view's rows come from, as the session states it: `own`, one that may bring rows is under way (the host's translate;
 *  our server's run of the target running or to start, as the document read for it says; one that failed and is asked again now,
 *  its open under way or due at once: `asking`); `ahead`, none of these, rows that arrive or ended while our server still has work
 *  for the view; `live`, the system still works for this reader by itself (goesOn: our server's look on, or stopped for a cause
 *  the session goes on from; rows made here, the host's); `run`, work (own or ahead) that goes on (live). `failed`, it ended
 *  failed and nothing asks it again now (a unit shown with no translation then is a passage that failed, whether a row says so
 *  or none came). A failure the session asks again at once is no failure to tell: the reader waits for the run it asks
 *  (PDF-READER §8.1) */
export function runOf(s: State): {
  run: boolean
  own: boolean
  ahead: boolean
  live: boolean
  failed: boolean
  asking: boolean
} {
  const r = s.rows
  const tg = s.docFor === r.target ? s.doc?.targets[r.target] : null
  const asking = r.s === 'failed' && againOf(s).rows === 'now'
  const own =
    asking ||
    (r.s === 'arriving' && (s.here || (tg !== null && (!tg || tg.state === 'running' || tg.state === 'none'))))
  const ahead = !own && (r.s === 'arriving' || r.s === 'complete') && aheadOf(s)
  const live = s.here || goesOn(s)
  return { run: (own || ahead) && live, own, ahead, live, failed: r.s === 'failed' && !asking, asking }
}
/**
 * Our server's work for the view without the reader's acting, as the document read for the target states it (PDF-READER §6.6,
 * §8; never a time): its prepare running (`prepare.state`: a layer lands at its end, and the target's
 * run over its units follows, started by our server on units it has not run (its recent run), or asked by this
 * session's open, needsOf); or a need of the visit (needsOf: the prepare of a stale `layer`, the target `done` on other `units`
 * than the layer's) that the session asks: its open under way, or not yet asked with no wait named for it. The target's attempt
 * covers the layer where its `units` are the layer's own (needsOf's comparison by digest). Whether that work goes on is the
 * look's alone (runOf `live`, goesOn), one test for every clause. Rows made here: the host's run alone
 */
function aheadOf(s: State): boolean {
  const d = s.doc
  if (s.here || !d || s.docFor !== s.rows.target) return false
  if (d.prepare.state === 'running') return true
  return needsOf(s).some(
    (n) => (s.open.t !== null && s.open.for.includes(n.id)) || (n.at === null && !s.open.asked.includes(n.id)),
  )
}
/** what the view shown has of the translation, and whether it waits for more (PDF-READER §6.6, §8) */
interface ViewRows {
  /** some unit of the layer shown has no translation held while a run that may bring it is under way */
  waits: boolean
  /** the units of the layer shown translated under the toggles (`total`), those of them with a translation held (`got`) and those
   *  that failed (`lost`: a row that is none, or, the run ended failed, no translation at all): one statement over one set, so
   *  got + lost <= total, and got never falls while the layer shown and the toggles stay (rows held are only added to, a
   *  translation never replaced by a failure: `keep`) */
  got: number
  total: number
  lost: number
}
/**
 * The translation as the view shown waits for it: the units of the layer it shows that the paper does not keep and the toggles
 * show translated (`kindShown`: a toggle shows or hides what was made, so its units count where it shows them), counted by the
 * rows held for them. It waits while one of them has no translation and a run that may bring it is under way (`run`: our
 * server's target running or to start, or more to come while its prepare runs or a need is asked, the host's translate); no
 * units read yet, it waits while nothing of the translation is laid (a first open's run: the units come with the head). Rows
 * read of a run done (a stored translation), and a run that restates rows the view holds or works on units of a layer it does
 * not show yet, leave it waiting for none
 */
export function viewOf(o: {
  /** the units of the layer shown, once read; while a new layer's are not, the units last read (the layer before it, whose
   *  pages the panes show until the new one lays: its count holds, never 0 of 0 for a moment); null before any, or no layer */
  units: readonly { id: string; kind: string; of?: string; kept?: boolean }[] | null
  classes: Prefs['classes'] | null
  held: ReadonlyMap<string, Row>
  /** a layer is shown (the session's ready) */
  shown: boolean
  /** a page of the layer laid */
  laid: boolean
  /** a run that may bring rows is under way */
  run: boolean
  /** that run is our server's work ahead alone (runOf `ahead`): with no units read, nothing says the view lacks anything yet */
  ahead?: boolean
  /** the run ended failed (runOf) */
  failed?: boolean
}): ViewRows {
  if (!o.shown) return { waits: false, got: 0, total: 0, lost: 0 }
  if (!o.units) return { waits: o.run && !o.ahead && !o.laid, got: 0, total: 0, lost: 0 }
  let got = 0,
    lost = 0,
    total = 0
  for (const u of o.units) {
    if (u.kept || !kindShown(toggleKind(u), o.classes)) continue
    total++
    const r = o.held.get(u.id)
    if (r?.ok) got++
    else if (r || o.failed) lost++
  }
  return { waits: o.run && got < total, got, total, lost }
}

/** the rows as the reader tells them (ReaderState `rows`, reader.ts): none; failed, where nothing asks the run again now; complete,
 *  where the view waits for nothing more; else arriving, with the view's count and whether it waits: a run under way, a failed one
 *  asked again at once, or rows that ended while more comes for the view (runOf), the one wait the chrome tells (events.ts). Rows
 *  that ended with our server's work ahead and nothing counted yet (the units not read) are not told ended: their end (and the
 *  line's whole length that comes with it) is told once the count says the view lacks nothing */
export function rowsTold(s: State, view: ViewRows, run: ReturnType<typeof runOf> = runOf(s)): ReaderState['rows'] {
  const r = s.rows
  const told = { target: r.target, from: s.here ? ('here' as const) : ('server' as const) }
  const count = { got: view.got, total: view.total, lost: view.lost }
  if (r.s === 'none') return { ...told, s: 'none' }
  if (r.s === 'failed' && !run.asking)
    return {
      ...told,
      s: 'failed',
      why: r.why,
      ...count,
      retryAt: r.retryAt,
      ...(againOf(s).rows !== null ? { self: true as const } : {}),
    }
  if (r.s === 'complete' && !view.waits && !(run.ahead && run.live && view.total === 0))
    return { ...told, s: 'complete', ...count, stopped: r.stopped }
  return { ...told, s: 'arriving', ...count, waits: view.waits }
}

/**
 * The view's wait as the reader tells it (reader.ts stateOf; the whole-visit tests read the same): what the view shown lacks of
 * what our server's work would bring (viewOf over the run's work), waited for while the system still works for this reader by
 * itself (runOf `live`: PDF-READER §8.1), the rows as told (rowsTold), our server's link as the count's word for it
 * (linkSaid), and, over a layer shown, our server's look stopped or paused while the view lacks what that work would bring
 * (`stopped`: its cause, its time, whether the session asks again by itself), so that its cause is said there as where no
 * layer is shown: over the count while the session goes on by itself (the queue, the rate; the network is `network`'s,
 * linkSaid), the wait over where it will not (the limit, our server out of reach: §8.1)
 */
export function toldWait(
  s: State,
  o: Omit<Parameters<typeof viewOf>[0], 'run' | 'ahead' | 'failed'>,
): {
  rows: ReaderState['rows']
  stopped: Look | null
  reconnecting: boolean
  network: boolean
} {
  const run = runOf(s)
  const lacks = viewOf({ ...o, run: run.own || run.ahead, ahead: run.ahead, failed: run.failed })
  const view = { ...lacks, waits: lacks.waits && run.live }
  const look = lacks.waits && !s.here ? lookSaid(s) : null
  return {
    rows: rowsTold(s, view, run),
    stopped: look && look.why !== 'network' ? look : null,
    ...linkSaid(s, view.waits),
  }
}
