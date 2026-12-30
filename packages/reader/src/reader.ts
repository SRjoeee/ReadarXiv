// openReader: a reader in `root` for one paper, over a host that gives the
// network, where arXiv's bytes are read first, the preferences, and optionally the rows made here. Everything else is the
// reader's own and the same in both hosts: the byte store, PDF.js and its workers, the v2 client, the objects, composing, the
// highlight. A reader owns all it makes (no state outside a reader): its marks are on `root`, its sheets and faces in it, its
// timers on its clock; `close()` lets everything go and empties `root`.
//
// The session is the machine (session/machine.ts), run by the runtime; each resource's handler here makes the real thing: the
// original (its ranged source, its document, the panes), the link (the follow), the open, the layer's code (its chunk, imported
// after the first page drawn in a pane shown, or 1.5 s), the composed document (the add-on by ranges over the same store, its
// groups, composing switched on), the rows (the server's objects, or the host's translate), the timers. The first range of the
// original is asked before openReader returns.
import {
  BOUNDS,
  FormatError,
  type Head,
  type Part,
  read,
  type Row,
  type Target,
  type Unit,
  type Units,
} from '@readarxiv/format'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { composedSource } from './bytes/composed.ts'
import { type Origin, type ProvenSource, provenSource } from './bytes/proven.ts'
import { openRanged } from './bytes/ranged.ts'
import { type Fetch, type OriginalSource, type RangeRefusal, rangeSource, readsCounted } from './bytes/source.ts'
import { CHUNK, type ChunkStore, chunkStore } from './bytes/store.ts'
import type { Composer, RowsSource } from './compose/composer.ts'
import type { FaceTable } from './compose/faces.ts'
import type { Highlight } from './compose/highlight.ts'
import type { createSelection, SelectionPaint } from './compose/selection.ts'
import { type Lay, layAhead, type Rows } from './compose/page.ts'
import { membersOnPage } from './compose/turn.ts'
import { CATALOGUE_WORDS, type Words } from './compose/words.ts'
import { GLANCE } from './glance/built.ts'
import type { Glance, GlanceCame, GlanceHas } from './glance/glance.ts'
import { extentOf, type Measures, measuresOf } from './panes/fit.ts'
import { createPanes, type Display, type Panes, type Side, type Zoom } from './panes/panes.ts'
import { type Kit, loadKit, type PdfBuild } from './pdfjs/kit.ts'
import { follow, objectStore, open, Refused, segOf } from './session/client.ts'
import { type Contents, createContents, type OutlineEntry } from './session/contents.ts'
import {
  againOf,
  backoff,
  type Comes,
  comes,
  type Doc,
  dirOf,
  displayOf,
  type Effect,
  init,
  type LayerWhy,
  lookSaid,
  lostOf,
  type ObjectAt,
  type OriginalWhy,
  type PaperRef,
  type Prefs,
  type Ref,
  type RowsStop,
  type RowsWhy,
  type State,
  targetOf,
  translationShown,
  wanted,
} from './session/machine.ts'
import { abstractPage, htmlVersionOf, originalPdfOf, TRANSLATE_HASH, titleOf, VIEWER_HASH } from './session/paper.ts'
import {
  anchorOf,
  contextOf,
  keep,
  missingOf,
  type PaperContext,
  ranked,
  heldOn,
  bare,
  shownAsOriginal,
  stopOf,
  toldWait,
} from './session/rows.ts'
import { createJumps, type HostHistory, type Light } from './session/jumps.ts'
import { createOneJump, type JumpLights, type JumpPanes } from './session/one-jump.ts'
import { targetsOf } from './preview/targets.ts'
import { createRuntime, type Handlers, type Runtime } from './session/runtime.ts'
import { ownedClock } from './stack/clock.ts'
import { createScheduler } from './stack/scheduler.ts'
import { selecting } from './stack/stack.ts'
import { bandPaint, DEFAULTS } from './prefs.ts'
import { TYPESET_TARGETS } from './compose/targets.ts'
import { addSheets } from './styles.ts'

export { DEFAULTS }
export type { OutlineEntry, PaperContext }

/** a translation result as the host's translate yields it (packages/translate's Result: format's Row) */
export type Result = Row

/**
 * The host's store of the preferences. A read, and each landing a watch tells, is one of three: the values stored; nothing
 * stored (the host's defaults, given as values); or `null`, stored and unreadable (the values in use stay, the settings said
 * unreadable until a readable landing: S-R-21)
 */
export interface PrefStore {
  read(): Promise<Prefs | null>
  write(patch: Partial<Prefs>): Promise<void>
  watch(listener: (p: Prefs | null) => void): () => void
}
export interface Host {
  fetch: Fetch
  /** where the original is read before any head: arXiv's address (the extension: the tab's own PDF), or our server's copy (a
   *  path of our server: the website's) */
  original(ref: string): string
  /** our server's copy of the original whose SHA-256 is `sha256`, at an address that names those bytes (our server keeps a
   *  file arXiv remade at the address of its digest, the first copy where it was): asked once a head is read, `sha256` the one
   *  it states for the original and `ref` the paper's id with the version it was made for, for every source of the original
   *  then opened where the host names no origins (the re-open after a mismatch; a re-open where `original` is our server's).
   *  None (a host written before it): our copy at the address that names the paper alone, as before */
  copy?(ref: string, sha256: string): string
  /** where arXiv's bytes are read when the host's network cannot see Content-Range or ETag (a page's script across origins):
   *  its origins in order, read by the proven source (bytes/proven.ts), every chunk proven against the head; none: the
   *  original at `original(ref)` by ranges, as the extension reads it. Once a head is read the host is given its digest of the
   *  original (and `ref` the version it was made for) for the sources then opened: its own server's origin names it (the
   *  bytes of that digest), never arXiv's */
  origins?(ref: string, sha256?: string): readonly Origin[]
  /** a chunk that proved on no origin, told once a visit with the catalog it was read under: the host's server's verdict
   *  ('changed': the file was remade; the layer is let go and the document asked again; 'same' or null: nothing) */
  unproven?(at: { catalog: Ref; chunk: number }): Promise<'changed' | 'same' | null>
  prefs: PrefStore
  /** rows made here: one Result per unit, as each settles, the units in the order they are wanted (the page in view's first, then
   *  ahead before behind); a later call (the units a new reading place waits on) goes first. `context`: the paper's title and
   *  abstract, for a translator whose replies depend on them */
  translate?(
    units: readonly Unit[],
    target: string,
    o: { signal: AbortSignal; context?: PaperContext },
  ): AsyncIterable<Result>
  /** the glance's translations (prototype, glance/glance.ts): a cold open's pages in view, their blocks of arXiv's text as units,
   *  translated by the host's server, never a third party asked from the browser. A refusal is thrown as the glance's
   *  `GlanceRefusal` (glance/glance.ts): when its like may be asked again, the server's own statement,
   *  which the reader acts on; any other throw is the network's. An answer in part names what is left and when it is to be asked for
   *  (`GlanceCame`). None: no glance: its own chunk is never
   *  asked and no translation is asked for it (what the main chunk gained for it runs and changes nothing drawn; the chunks
   *  it shares with the layer are asked when the layer asks them). A host's build without the glance (glance/built.ts
   *  `GLANCE`) has nothing of it, whatever is given here */
  glance?(
    units: readonly Unit[],
    o: { paper: string; page: number; target: string; signal: AbortSignal },
  ): Promise<readonly Result[] | GlanceCame>
  /** the page's history, the reader's jumps' to add to (session/window-history.ts `windowHistory`: PDF-READER §11.9 "The way
   *  back"); none: the jumps are the reader's alone (the capsule and a scroll back go back, the browser's Back does not) */
  history?: HostHistory
  /** the absolute address of this host's reader of an arXiv paper (a citation card's title: PDF-READER §20.8; the reader's
   *  opener takes http and https alone): the website's `/abs/<id>` on its own origin, the extension arXiv's PDF page with
   *  `#readarxiv`; absent: arXiv's abstract page */
  paperAddress?(arxivId: string): string
}

export type Command =
  | { do: 'set'; prefs: Partial<Prefs> }
  | { do: 'zoom'; to: Zoom }
  | { do: 'zoomBy'; factor: number }
  /** a step of a wheel's pinch over a side (§6.8), about `at` (two fingers are the panes' own) */
  | { do: 'pinch'; side: Side; factor: number; at: [number, number] }
  /** a page gone to; `jump`, a page typed (the pill's field): one of the reader's jumps, with its way back; the pill's arrows
   *  are none */
  | { do: 'page'; side: Side; page: number; jump?: true }
  /** one jump back (the capsule's press) */
  | { do: 'back' }
  | { do: 'unit'; id: number }
  /** a contents entry (its `id`) gone to on both sides, a line of room above its heading; else its page. `focus`: the focus
   *  given to its page on the side read where that side holds a target for it (panes focusPage), the host's own place for it
   *  kept where it holds none */
  | { do: 'heading'; id: number; focus?: boolean }
  | { do: 'lead'; side: Side }
  | { do: 'narrow'; on: boolean }
  | { do: 'retry' }
  /** the original held on screen for now, whatever display is chosen, or let go (a host's rule: the website's narrow window
   *  while the paper is made, a refusal for now with nothing laid): never written, and not a choice, so the run the display
   *  chosen engages goes on; the reader's own choice of a display ends it */
  | { do: 'hold'; on: boolean }
  /** arXiv's own PDF opened by the browser in a tab of its own, for it to stream and save (`paper.pdf`): never read through
   *  the reader */
  | { do: 'original' }

export interface ReaderState {
  /** `title`: the PDF's own, else arXiv's abstract page's ('' until known, never put back); `html`: arXiv's HTML version with
   *  the hash that translates it, once the bilingual version cannot be had (null: none, or not asked); `pdf`: arXiv's PDF */
  paper: { id: string; version: number | null; title: string; html: string | null; pdf: string }
  prefs: Prefs
  settings: { s: 'reading' | 'landed' | 'unreadable'; refused: number }
  /** `self` (here and on a refusal and a failed run): the session asks again by itself, at its time or once the network is back,
   *  none of the reader's doing, so no retry is offered for it (machine.ts againOf, PDF-READER §8.1). `lost`: not to be had as far as
   *  they are told, asked for again or not (machine.ts lostOf) */
  original:
    | { s: 'opening'; loaded: number; total: number; lost?: true }
    | { s: 'open'; pages: number; ours: boolean }
    | { s: 'failed'; why: OriginalWhy; self?: true; lost?: true }
  layer:
    | { s: 'none' }
    /** `stage`: the prepare's as our server's record names it, null before the first (the progress line's place: status.ts) */
    | { s: 'preparing'; stage: string | null }
    /** `stopped`: our server's look stopped, or paused from one of the session's own asks to the next, while the view lacks what
     *  its work would bring (rows.ts toldWait): its cause, our server's time, whether the session asks again by itself (the
     *  network's is `network`) */
    | {
        s: 'ready'
        laid: number
        total: number
        asOriginal: number
        stopped?: { why: LayerWhy; retryAt: number | null; self?: true }
      }
    | { s: 'refused'; why: LayerWhy; retryAt: number | null; self?: true }
  /** the rows of the target. Their counts are the view's, one statement (session/rows.ts viewOf): the units of the layer shown
   *  that the toggles show translated (`total`), those with a translation held (`got`), those with a row that is none (`lost`);
   *  0 of 0 before any layer's units are read; while a new layer's are not, the count of the layer before. `waits`: one of them
   *  still to come from a run under way, or from our server's work for the view (its prepare running, a need asked: rows.ts
   *  runOf), rows ended meanwhile told as arriving (none for rows read of a run done with nothing more to come, a run that
   *  restates rows held, or one on units of a layer not shown yet) */
  rows: {
    target: string
    from: 'server' | 'here'
    /** the units a page laid so far draws as arXiv's though their row was accepted, by the cause its member states (the prepare's,
     *  the lay's: rows.ts heldAsOriginal); none where there is none. State alone: nothing told of it */
    original?: Record<string, number>
  } & (
    | { s: 'none' }
    | { s: 'arriving'; got: number; total: number; lost: number; waits: boolean }
    /** `stopped`: why the units lost got no translation (the service's word: the run stopped short), null where none was */
    | { s: 'complete'; got: number; total: number; lost: number; stopped: RowsStop | null }
    /** `retryAt`: when a retry is due, where the translator named a wait (a retry before it asks nothing) */
    | { s: 'failed'; why: RowsWhy; got: number; total: number; lost: number; retryAt?: number | null; self?: true }
  )
  view: {
    display: Display
    sync: { on: boolean; available: boolean }
    scale: number
    zoom: Zoom | null
    narrow: boolean
    sides: Record<Side, { page: number; pages: number }>
    /** the contents: the paper's headings, their levels, pages, numbers and titles (translated once their rows are in) */
    outline: readonly OutlineEntry[]
    /** a jump to go back from (the capsule stands while it is so); absent, none */
    back?: boolean
    /** what each page in view has to read of what is asked for (PageHas), in their order; none before the panes have any. The original
     *  alone shown: `kept` once a page is drawn */
    pages: readonly PageHas[]
  }
  /** whether a final page comes to one in view, and when (session/machine.ts `comes`), null where each has its own or is to have none;
   *  `retry` also where a part of the reader that a quick translation is made with could not be had, which the page loaded again mends */
  comes: Comes
  /** our server's document followed, its stream lost while the browser is online and asked again, nothing heard since (the
   *  website says "reconnecting") */
  reconnecting: boolean
  /** the network failed (the browser offline, or an ask's fetch rejected, and nothing heard since) while the view waits on our
   *  server for a translation it counts: told whatever is on screen, the session asking again by itself once it is back
   *  (machine.ts linkSaid, PDF-READER §8.1). A view that waits for nothing is told nothing */
  network: boolean
  /** `lost`: a face the translation is set in could not be had (an answer no ask would mend, or a failure met twice), its
   *  passages the original's with the served faces (one that failed for now until it comes: compose/served.ts `heal`), drawn
   *  in their fallback with a host's own (compose/faces.ts), until the page is loaded again; kept for the visit (the chrome
   *  says so once, for every host: UI.md S-R-28, chrome/events.ts); null while none is */
  faces: 'lost' | null
  crashed: boolean
  /** the reader could not start, and that was its end (`cannotStart`, PDF-READER §11.5): it has closed itself, nothing more is
   *  asked, laid or told, and what mends it is another reader. `crashed` is true with it; a crash that ended nothing has none */
  ended?: boolean
}
/** what a page in view has to read of what is asked for: its final page, or what stays in its place; else what its glance has
 *  (glance/glance.ts GlanceHas), `none` where it has none and the page waits for its final one alone */
export type PageHas = 'final' | GlanceHas
export interface Reader {
  state(): ReaderState
  subscribe(listener: () => void): () => void
  do(c: Command): void
  /** the PDF download (export/, its own chunk): a file of `form` made from what the reader holds, its parts in order; `progress`
   *  told its share (0–1), `signal` the reader's cancel. It rejects where the paper has no layer and rows to make one of, or a
   *  part cannot be had (an ExportRefusal 'aborted' where cancelled) */
  export(
    form: 'translation' | 'side-by-side',
    o: { signal: AbortSignal; progress: (share: number) => void },
  ): Promise<Uint8Array[]>
  probe(): Readonly<Record<string, number | string | boolean | null>>
  close(): void
}

/** what lays a page: the reader's own typesetter where a host gives none (the typesetter's layPage over the rule set's rules, the
 *  served faces and the reader's Metrics: compose/typeset.ts, served.ts); a host's own where it gives one (the e2e's fixture
 *  lay), with the faces its pages name. Given an engine without `lay`, nothing is laid and every page stays arXiv's */
export interface Engine {
  lay?: (parts: (n: number) => Promise<Part | null>, pages: number) => Promise<Lay> | Lay
  faces?: FaceTable
  /** what a page not laid is drawn from (way a: the original document; way b: the composed one) */
  unlaid?: 'original' | 'composed'
  /** the target languages the typesetter sets (BCP 47); another holds the original for the visit (rows failed `target`) until
   *  a language it sets is chosen. None: every target */
  targets?: readonly string[]
}

const PAPER = /^((?:[a-z-]+(?:\.[A-Z]{2})?\/\d{7})|(?:\d{4}\.\d{4,5}))(?:v(\d+))?$/
/** the wash's two variables, which the reader writes on its root for the band chosen (prefs.ts bandPaint) */
const BAND_VARS = ['--axt-hl-color', '--axt-hl-mix'] as const
/** how long a new reading place stands before its units are asked first (a scroll's pages passed over ask nothing) */
const NEAR_MS = 150
/** how long a page stays in view before its glance is begun (glance/glance.ts `stayMs`; the visit's first page at the
 *  reader's is begun at once): long enough that a page scrolled past asks nothing, short beside the answer's own time */
const GLANCE_STAY_MS = 300
/** the times its code is asked for in a visit */
const GLANCE_TRIES = 3
/** what the build gives glance/built.ts's `GLANCE`, read here at the glance's import alone (`glanceSoon`) */
declare const __AXT_GLANCE__: boolean | undefined
/** the probe's crops cut for a detail canvas: how many, and the last one's page, ms, pixels and its sources' pixels (§11.8) */
const detailProbe = (c: Composer | null): Record<string, number> => ({
  'detail.cuts': c?.details().length ?? 0,
  ...Object.fromEntries(
    Object.entries(c?.details().at(-1) ?? {}).map(([k, v]) => [`detail.${k}`, Math.round(v * 10) / 10]),
  ),
})

/**
 * The original's source for one of the session's tickets: a host's origins read by the proven source, every one of them and no
 * facts (before the head the left pane alone takes its chunks), and after a mismatch (`pin`) those after the first (one origin:
 * that one again) with the head's facts, whose own mismatch is a chunk that proved on no origin (`unproven`: what it returns
 * is called once the refusal is told); none, the original at the host's address by ranges, as the extension reads it, and our
 * copy after a mismatch. `head` is the head of the layer the session holds (layerHead), none before it is read: never the
 * reader's last head read. Once a head is read, our copy is asked by the digest it states for the original, with the paper's id
 * and the version the head was made for, wherever the host forms that address (`Host.copy`, the origins it names for it): the
 * re-open, and a re-open of a host whose original is our copy; a host that forms none, our copy after a mismatch at the address
 * that names the paper alone. `refused` is told `byDigest` where the source reads our copy at the address of a digest
 */
function originalSourceOf(
  host: Host,
  ref: string,
  o: {
    /** the host's fetch, the documents' reads counted through it (readsCounted) */
    fetch: Fetch
    pin: boolean
    head: Head | null
    paper: PaperRef
    store: ChunkStore
    signal: AbortSignal
    keepReading: () => boolean
    onProgress: (loaded: number) => void
    refused: (e: RangeRefusal, byDigest?: boolean) => void
    unproven: (e: RangeRefusal) => () => void
  },
): { source: OriginalSource; url: string; proven: ProvenSource | null } {
  const { head, paper } = o
  const d = head ? { ref: `${paper.id}v${paper.version ?? head.paper.version}`, sha256: head.original.sha256 } : null
  const listed = (d ? host.origins?.(d.ref, d.sha256) : host.origins?.(ref)) ?? null
  const common = {
    fetch: o.fetch,
    store: o.store,
    signal: o.signal,
    keepReading: o.keepReading,
    onProgress: o.onProgress,
  }
  if (!listed?.length) {
    const first = o.pin ? null : host.original(ref)
    // (our copy, after a mismatch or where the original is it: by the head's digest where the host forms that address; a host
    // that forms none, at the one that names the paper alone, as before)
    const copy = (o.pin || first?.startsWith('/')) && d && host.copy ? host.copy(d.ref, d.sha256) : null
    const url = copy ?? first ?? `/api/v2/o/arxiv/${segOf(paper, paper.version ?? head?.paper.version ?? 1)}.pdf`
    const refused = (e: RangeRefusal) => o.refused(e, copy !== null)
    return { source: rangeSource({ ...common, url, own: url.startsWith('/'), refused }), url, proven: null }
  }
  const list = o.pin && listed.length > 1 ? listed.slice(1) : listed
  const proven = provenSource({
    ...common,
    origins: list,
    facts: o.pin && head ? { bytes: head.original.bytes, chunks: head.original.chunks } : null,
    refused: (e) => {
      const tell = e.kind === 'digest' && o.pin ? o.unproven(e) : null
      o.refused(e)
      tell?.()
    },
  })
  return { source: proven, url: (list[0] as Origin).url, proven }
}

/** the pages the right has in view */
const inView = (right: Panes['right'] | undefined) =>
  Array.from({ length: right?.pages ?? 0 }, (_, i) => i + 1).filter((n) => right?.inView(n))

/** each origin's counts summed over a visit's proven sources (a host's counters of where its original came from):
 *  `original.<name>.asks|bytes|proven`, and `.left` the first fault any of them left it for (null: none) */
function originCounts(list: readonly ProvenSource[]): Record<string, number | string | null> {
  const out: Record<string, number | string | null> = {}
  for (const p of list)
    for (const [name, c] of Object.entries(p.proven.origins)) {
      for (const k of ['asks', 'bytes', 'proven'] as const) {
        const key = `original.${name}.${k}`
        out[key] = ((out[key] as number | undefined) ?? 0) + c[k]
      }
      const left = `original.${name}.left`
      if (out[left] === undefined || out[left] === null) out[left] = c.left
    }
  return out
}

export function openReader(
  root: HTMLElement,
  o: {
    host: Host
    paper: string
    visit?: Partial<Pick<Prefs, 'display' | 'target' | 'sync'>>
    engine?: Engine
    words?: Words
    /** the two panes' elements, where the host's chrome renders them (its scrollers): drawn into, never removed; none: the
     *  reader makes `div.axt-pane.left` and `.right` under `root` */
    panes?: { left: HTMLElement; right: HTMLElement }
    /** the PDF.js build the host serves this browser (its modules and its worker: `LEGACY` of `@readarxiv/reader/pdfjs-legacy`
     *  below the modern build's floor, builds.ts `buildFor`); none: the modern build. The choice is the host's */
    pdfjs?: PdfBuild
    /** the PDF object layer the PDF download writes with (`@cantoo/pdf-lib`'s exports), loaded on its press: the host's, as PDF.js
     *  is (both hosts' root manifests pin it); none, no file is made (`export` rejects) */
    pdfLib?: () => Promise<unknown>
  },
): Reader {
  const words = (): Words => o.words ?? CATALOGUE_WORDS
  const m = PAPER.exec(o.paper)
  if (!m) throw new TypeError(`not an arXiv paper: ${o.paper}`)
  const paper: PaperRef = { id: m[1] as string, version: m[2] ? Number(m[2]) : null }
  const ref = `${paper.id}${paper.version ? `v${paper.version}` : ''}`
  const host = o.host
  const clock = ownedClock()
  const store = chunkStore()
  const scheduler = createScheduler()
  const listeners = new Set<() => void>()
  let closed = false
  /**
   * The follows' wakes (docs/PDF-READER.md §11.5): a follow that settles (the last document says nothing runs) waits for
   * one instead of asking again a minute later, 60 asks an hour a settled tab. The wake is the session's own word: an object
   * answered `gone` (the paper's objects replaced) asks the document again, once a catalog. The page shown again, the network
   * back, the back-forward cache and a new target need none: the session ends the follow and starts another, which asks at
   * once (machine.ts, the link). A wake given while no follow waits (its stream still read) is kept for its next wait
   */
  const wakes = new Set<{ due: boolean; go: (() => void) | null }>()
  const woken = new Set<string>()
  const wakeFollows = () => {
    for (const w of wakes) {
      const go = w.go
      w.go = null
      if (go) go()
      else w.due = true
    }
  }
  /**
   * An object of the layer of catalog `digest` answered gone, its head or a part read as its page comes near: the paper's
   * objects replaced (PDF-READER §11.5). The layer let go (machine.ts `object.refused`: no live follow is needed for the
   * document to be asked again, the extension's being none once its layer is final) and the follow that waits woken, once a
   * catalog: a document that still names the same catalog makes no loop of asks
   */
  const layerGone = (digest: string) => {
    rt.input({ i: 'object.refused', digest, why: 'gone' })
    if (woken.has(digest)) return
    woken.add(digest)
    wakeFollows()
  }
  /** when each first moment came, ms from the open (the probe's: the harness's order checks and timings) */
  const t0 = performance.now()
  const moments: Record<string, number> = {}
  const mark = (k: string) => {
    if (!(k in moments)) moments[k] = Math.round(performance.now() - t0)
  }
  // ---- the root: its marks, its sheets, its two panes (the host's, where it gives them: what was in them and in the root
  // before stays, and close takes away only what the reader put there)
  root.classList.add('axt-reader')
  const given = o.panes ?? null
  const left = given?.left ?? document.createElement('div'),
    right = given?.right ?? document.createElement('div')
  const had = new Map<HTMLElement, Set<Element>>(
    [root, left, right].map((el) => [el, new Set(el.children)] as [HTMLElement, Set<Element>]),
  )
  if (!given) {
    left.className = 'axt-pane left'
    right.className = 'axt-pane right'
    root.append(left, right)
  }
  // ---- the one jump (session/one-jump.ts): every jump inside the paper, one entry of the jump stack, over the host's history
  const jumps = createJumps(host.history ? { history: host.history } : {})
  const jumpPanes: JumpPanes = {
    resolve: (d) => panes?.resolve(d) ?? Promise.resolve(null),
    ready: (n, go) => panes?.ready(n, go),
    goTo: (t, x) => panes?.goTo(t, x),
    goToPage: (side, n) => panes?.goToPage(side, n),
    goToRect: (r) => panes?.goToRect(r),
    reading: (side) => panes?.reading(side) ?? null,
    goToPlace: (pl) => panes?.goToPlace(pl),
    inView: (pl, l: Light) => panes?.inView(pl, l && 'box' in l ? { page: l.page, box: l.box } : null) ?? false,
    focusPage: (side, n) => panes?.focusPage(side, n) ?? false,
  }
  /** what a jump lights: the highlight's landing and its reading of a point (none before the layer's code is in) */
  const jumpLights = (): JumpLights | null => {
    const h = highlight
    return h
      ? {
          litAt: (side, n, x, y) => h.litAt(side, n, x, y),
          land: (l) => h.land(l),
          // (called as every jump is about to move the panes: a break in the reading)
          quiet() {
            onBreak?.(true)
            h.quiet()
          },
        }
      : null
  }
  /** the head's targets (link previews: where each destination lands, Head.targets), read anew with each head */
  let targetsHeld: { head: Head | null; map: ReadonlyMap<string, Target> } = { head: null, map: new Map() }
  const targetsNow = () => {
    if (targetsHeld.head !== head) targetsHeld = { head, map: targetsOf(head) }
    return targetsHeld.map
  }
  const oneJump = createOneJump({
    panes: () => (panes ? jumpPanes : null),
    lights: jumpLights,
    jumps,
    narrow: () => root.hasAttribute('data-axt-narrow'),
    target: (dest) => {
      const t = targetsNow().get(JSON.stringify(dest))
      return t ? { kind: t[1], page: t[2], ord: t[3], box: [...t[4]] as [number, number, number, number] } : null
    },
  })
  const offDepth = jumps.onDepth(() => tellSoon())
  /** a frame's look at whether a scroll came back to the place a jump left (one a frame, whatever the scroll events) */
  let spendFrame = 0
  /** when a pane last scrolled, whatever moved it: `rested` is of the driver's own scroll alone, and none comes of a jump or a level */
  let scrolledAt = 0
  // ---- PDF.js, the panes, composing: made once the kit is in (the original's first range does not wait for it)
  const kitReady = loadKit(o.pdfjs ?? {})
  let syncAvailable = false
  /** a face lost this visit (faces.ts, served.ts `lost`): kept, told once whatever comes since */
  let facesLost = false
  let kit: Kit | null = null,
    panes: Panes | null = null,
    composer: Composer | null = null,
    highlight: Highlight | null = null,
    selection: SelectionPaint | null = null,
    previews: import('./preview/previews.ts').Previews | null = null
  /** a text of ours laid on a page: the paint of the reader's selection, one a reader, made with the first there is, a glance's or a final
   *  page's, by the code that lays it */
  const paints = (make: typeof createSelection) => {
    if (selection) selection.again()
    else if (panes && !closed) selection = make({ panes, clock })
  }
  /** the served faces and the reader's Metrics over them, the reader's own typesetter's (no engine of the host's): the visit's,
   *  made by whichever wants them first, the glance or the layer's code, and out of the document, their classes with them, once,
   *  as the reader closes */
  let served: import('./compose/served.ts').Served | null = null
  const narrowNow = () => documentReads > 0
  const lostNow = () => {
    if (facesLost) return
    facesLost = true
    tellSoon()
  }
  const servedOf = (S: typeof import('./compose/served.ts')) =>
    (served ??= S.createServed({ fetch: host.fetch, root, lost: lostNow, narrow: narrowNow }))
  /** the typesetter's chunk, asked with the code; the target its first reads were asked ahead for (warmSoon) */
  let typesetCode: Promise<typeof import('./compose/typeset.ts')> | null = null
  let warmed = ''
  /** the first page's part of the layer read (the first page with one), for its early wave (warmFirst) */
  let firstPart: { catalog: string; part: Part } | null = null
  /** the first page's early tries (warmFirst): of a target and a catalog, done once the page is laid (its lay asks what it
   *  draws) */
  let early = { target: '', catalog: '', rows: 0, done: false }
  /** the faces' waves (the served ones, or a host engine's table's): widened once the original's reads are all in */
  let waves: import('./compose/faces.ts').Faces | null = null
  /** the documents' reads in flight (the original's, and the add-on's the composed document makes), each from its ask until its
   *  body is read, cancelled or failed: while one is, a wave of faces reads WAVE_SLOTS at a time, so that none of them waits
   *  behind a face (compose/faces.ts `narrow`) */
  let documentReads = 0
  const documentFetch = readsCounted(host.fetch, (d) => {
    documentReads += d
    if (documentReads === 0) waves?.widen?.()
  })
  /** the glance, begun once a visit: where the host gives one, a page has no final one to come (`lacks`), a translation is to
   *  be shown and the original's first page is drawn (nothing of the glance is asked before it: the original
   *  comes first). Its chunk, the served faces (the visit's, the composer's own: one set of classes, and the
   *  final page's slices already in where the glance's were; the glance's demands let go once the layer is in, so that the
   *  final page never queues behind them) and the typesetter; a chunk that did not come is asked again, GLANCE_TRIES in all. It ends
   *  where the reader closes, and nowhere else: whatever else stops it is one thing, `glanceMay` false and `glanceRuns` with it */
  let glancing = false
  /** the times its code did not come */
  let codeless = 0
  let glance: Glance | null = null
  let glanceRuns = false
  /** whether page n of the layer waits for rows our server has yet to make, by its document as it is now: some of its own not in,
   *  and every file of them that the document names read */
  const lags = (n: number) => {
    const s = rt.state
    const made = s.doc?.targets[targetOf(s)]?.rows ?? []
    return !s.here && !!composer?.waits(n) && made.every((r) => rowsRead.has(r.sha256))
  }
  /** whether our server has no layer of the paper to name, as far as it has said: its look stopped with no document (its limit, its
   *  capacity) says it too */
  const unmade = (s: State) => (s.doc ? !s.doc.layer : s.link.s === 'stopped')
  /** whether the layer the session holds has no final version of page n (rows.ts `bare`), as it says now: by its head at once where
   *  that names no part, whatever the document says meanwhile of a layer to come, else once the page is laid */
  const without = (n: number) => bare(layerHead()?.parts[n - 1], composer?.page(n) ?? null)
  /** whether page n has no final page to come, by that page alone: the layer has none (`without`), or it `lags`; no layer held and none
   *  made (`unmade`) */
  const lacks = (n: number) => (layerHead() ? without(n) || lags(n) : unmade(rt.state))
  /** the one word of whether the glance goes on: the document in the foreground, the browser online and the translation shown; and of
   *  page n, whether it may be asked */
  const glanceMay = (n?: number) => {
    const s = rt.state
    return s.visible && s.online && translationShown(s) && (!n || lacks(n))
  }
  const glanceGoes = (on: boolean) => {
    // (kept for the glance's coming where its code is not in yet)
    glanceRuns = on
    glance?.run(on)
  }
  function glanceSoon(s: State) {
    // (GLANCE once more, as the build gives it: the bundler takes in a file's imports before it knows another file's constant,
    // and the glance's chunk, asked below, is to be no part of a build without it)
    if (typeof __AXT_GLANCE__ !== 'undefined' && !__AXT_GLANCE__) return
    const ask = host.glance
    // (the visit's record: the layer's coming as the reader has it, and why no glance is begun)
    if (ask && s.doc?.layer) mark('glance.layer')
    const k = kit
    if (glancing || codeless >= GLANCE_TRIES || !ask || !panes || !k || !s.panes.drawn) return
    // (for a page in view; with no layer to be had, before the pane tells one)
    if (!(layerHead() ? inView(panes.right).some(lacks) : unmade(rt.state))) return
    if (!glanceMay()) return mark('glance.none.hidden')
    glancing = true
    mark('glance.begun')
    void Promise.all([import('./glance/glance.ts'), import('./compose/served.ts'), import('./compose/typeset.ts')])
      .then(([G, S, T]) => {
        if (closed || !panes) return
        mark('glance.code')
        const sv = servedOf(S)
        const p = panes
        const classes = () => rt.state.prefs.value.classes
        T.warmTypeset(sv, targetOf(rt.state))
        glance = G.glance({
          root,
          stack: p.right,
          scrolledAt: () => scrolledAt,
          doc: () => p.doc,
          ops: k.lib.OPS,
          kit: k,
          paints,
          served: sv,
          lay: (to) => T.typesetLay({ served: sv, target: () => to, classes }),
          lang: () => targetOf(rt.state),
          classes,
          may: glanceMay,
          final: () => comes(rt.state) !== null && !without(1),
          stayMs: GLANCE_STAY_MS,
          ask: (units, page, target, signal) => ask(units, { paper: ref, page, target, signal }),
          told: (n) => mark(`glance${n}`),
          changed: tellSoon,
          // (the visit's record of each page's glance: the probe's moments `at.glance.p<n>.<step>`, glance.ts)
          note: (step) => mark(`glance.${step}`),
        })
        glance.run(glanceRuns)
      })
      .catch(() => {
        // (asked again a second on, twice as long after each. A browser may answer a module it could not fetch once with the same
        // failure for as long as the page is open: the last one is told, and the reader's retry loads the page again, `mended`)
        codeless++
        clock.later(() => {
          glancing = false
          glanceSoon(rt.state)
        }, backoff(codeless))
        tellSoon()
      })
  }
  /** the scale the panes last told (their `scale` event), null before the first */
  let scaleShown: number | null = null
  // (no kit, or no panes: the reader cannot start, and `ready` comes with none. The kit's refusal is taken by this `then`, and a
  // throw while the panes are made inside it, so a kit that comes is handed on in its own turn, as it always was)
  const ready = kitReady.then((k) => {
    try {
      return mountPanes(k)
    } catch (e) {
      return cannotStart(e)
    }
  }, cannotStart)
  function mountPanes(k: Kit) {
    // (a reader closed while PDF.js was loading makes nothing: no sheet, no pane, no mark on a root it has given back; its kit
    // let go. Everything below waits on `ready` and finds no panes, or its released ticket)
    if (closed) {
      k.destroy()
      return k
    }
    kit = k
    addSheets(root, k.sheet)
    panes = createPanes({
      root,
      left,
      right,
      kit: k,
      scheduler,
      clock,
      pageName: (s, n) => words().pageName(s === 'left' ? 'original' : 'translation', n),
      openExternal: (url) => openExternal(url),
      jump: (j) => void oneJump.link(j),
      text,
      ...(GLANCE ? { cover: (n: number) => glance?.cover(n) ?? null } : {}),
    })
    panes.on('drawn', (e) => {
      if (e.side === 'left' && e.page === 1) mark('leftDrawn')
      if (e.side === 'right' && e.page === 1) mark('rightDrawn')
      // (the session's gate: the reader's first sight, the first page drawn in a pane shown, whichever pane and page. A pane out
      // of the display draws nothing (the left at no width: chrome/reader.css; the right's stack out of it: stack.ts), so the
      // first page drawn is in a pane shown: the left's beside the right, the right's where it is shown alone, in a narrow
      // window or the translation's display, where the gate had waited its whole bound for the left's, 1.5 s)
      if (!rt.state.panes.drawn) {
        rt.input({ i: 'panes.drawn' })
        warmFirst()
      }
    })
    for (const k2 of ['page', 'scale', 'sync', 'display'] as const) panes.on(k2, () => tellSoon())
    for (const k2 of ['shown', 'view'] as const) panes.right.on(k2, () => tellSoon())
    if (GLANCE) panes.right.on('view', () => glanceSoon(rt.state))
    // (the scale shown is the one the panes tell: a pinch's at its commit, its steps telling nothing (§6.8). Read from their
    // viewer instead, the state had kept the scale from before a pinch whose last step told its commit's scale, and the
    // toolbar with it)
    panes.on('scale', (e) => {
      scaleShown = e.scale
    })
    // (whether the sides can scroll together: the original open and its pages laid out on both, as the panes tell it)
    panes.on('sync', (e) => {
      syncAvailable = e.available
    })
    // (the rows made here, the reading place)
    panes.on('page', () => nearSoon())
    // (the page the reader is at may be another: the glance judges anew)
    if (GLANCE) panes.on('page', ({ side }) => side === 'right' && glance?.run(glanceRuns))
    // (a scroll over, or the translation put out of sight: a break in the reading)
    panes.on('rested', ({ side }) => onBreak?.(false, side))
    panes.on('display', () => onBreak?.())
    panes.on('relaid', () => stand())
    // (a scroll back to the place a jump left spends that jump: looked at once a frame)
    panes.on('scrolled', () => {
      scrolledAt = clock.now()
      if (spendFrame || jumps.depth <= 0) return
      spendFrame = clock.frame(() => {
        spendFrame = 0
        oneJump.scrolled()
      })
    })
    return k
  }
  const openExternal = (url: string) => {
    if (!/^(https?|mailto):/.test(url)) return
    window.open(url, '_blank', 'noopener,noreferrer')
  }
  // ---- the rows of the target followed, kept by unit id (content-addressed: no ticket)
  let rows = new Map<string, Row>()
  let rowsTarget = ''
  let rowsDone = false
  /** what is read of the files our server's document names for the target, by their digests */
  const rowsRead = new Map<string, Row[]>()
  /** the translation the rows held are of, as our server's document names it ('': none yet, or rows made here) */
  let rowsBy = ''
  /** our server's rows asked again (PDF-READER §8.1, "Our server's rows, read"): for the run (`run`: the target and the objects
   *  its document names), the tries made since a read of one that had failed last succeeded, and those whose read failed: each
   *  wait the session's own for asking again (machine.ts backoff: a second, doubled to BACKOFF_MAX_MS), counted from none again
   *  once a read of a failed one succeeds or the document names other objects */
  let rowsAgain: { run: string; tries: number; failed: Set<string> } = { run: '', tries: 0, failed: new Set() }
  /** the units the paper keeps as they are (format's Unit.kept), once the head's units are read: never translated, so no page
   *  waits for a row of theirs */
  let keptIds: ReadonlySet<string> = new Set()
  const rowsListeners = new Set<() => void>()
  /** whether our server's document names another translation of the target than the one the rows held are of */
  const another = (d: Doc | null): boolean => {
    const t = d?.targets[rowsTarget]
    return !!t && rowsBy !== '' && t.translator !== rowsBy
  }
  const rowsSource = (): RowsSource => ({
    target: rowsTarget,
    get: (id) => rows.get(id),
    get done() {
      return rowsDone
    },
    kept: (id) => keptIds.has(id),
    on(f) {
      rowsListeners.add(f)
      return () => rowsListeners.delete(f)
    },
  })
  /** other rows in place of those held, the contents' titles with them, and the pages laid again: another target's or another
   *  translation's, none read yet, or a whole translation's (`by`) */
  const rowsAre = (target: string, rs: readonly Row[] = [], by = '') => {
    rows = new Map(rs.map((r) => [r.id, r]))
    rowsTarget = target
    rowsBy = by
    rowsDone = by !== ''
    rowsRead.clear()
    asOriginal.clear()
    if (contents?.clearTexts()) outlineSoon()
    composer?.setLayer(composed ? { part: composed.part, pages: head?.paper.pages ?? 0 } : null, rowsSource())
  }
  /** what waits for a break in the reading (`breakOf`), told whenever there may be one, of a jump, and of the pane at rest */
  let onBreak: ((jump?: boolean, side?: Side) => void) | null = null
  /** where each pane stands, one not shown where the other does: read as a wait for a break begins, and again whenever the panes
   *  are laid for a change of what is shown. Each pane's own: the other is levelled after a rest is told, and not at all where
   *  the two scroll apart */
  let stood: Partial<Record<Side, ReturnType<Panes['reading']>>> = {}
  const stand = () => {
    stood = { left: panes?.reading('left') ?? null, right: panes?.reading('right') ?? null }
  }
  /** the files being made of the translation shown */
  let exporting = 0
  /** a break in the reading, after which the translation read may change (docs/PDF-READER.md §11.5): it is out of sight, a jump,
   *  or a pane at rest a screen or more from where it stood (`stand`); not while text is selected, nor while a file is made of
   *  it. The signal's end ends the wait */
  const breakOf = (signal: AbortSignal) =>
    new Promise<void>((resolve) => {
      stand()
      const look = (jump = false, side?: Side) => {
        if (exporting || selecting()) return
        const unseen = document.hidden || displayOf(rt.state) === 'original'
        const from = side && stood[side]
        if (jump || unseen || (from && !panes?.inView({ ...from, side }, null, 1))) end()
      }
      const end = () => {
        if (onBreak === look) onBreak = null
        resolve()
      }
      onBreak = look
      signal.addEventListener('abort', end, { once: true })
      look()
    })
  const rowsIn = (rs: readonly Row[]) => {
    for (const r of rs) keep(rows, r)
    if (contents?.take(rs)) outlineSoon()
    if (rs.length) warmFirst()
    for (const f of [...rowsListeners]) f()
    // (the view's count is of the rows held: told anew)
    if (rs.length) tellSoon()
  }
  // ---- the head, the parts, the units: objects by digest, each fetched once while wanted (a failure forgotten), held to it;
  // their reads the reader's, let go at its close (one under way then had waited its bound out and been asked once more)
  let head: Head | null = null
  const reads = new AbortController()
  const objects = objectStore({ fetch: host.fetch, signal: reads.signal })
  const objectOf = (r: Ref) => objects.of(r)
  const catalogOf = (): Ref | null => (rt.state.layer.s === 'ready' ? rt.state.layer.catalog : null)
  /** an object whose length the head does not state (a part, by its digest alone): read within its kind's bound, held to its
   *  digest */
  const byDigest = (path: string, sha256: string): Promise<Uint8Array> =>
    objects.ofDigest(path, sha256, BOUNDS.part.bytes)
  /** the parts of one layer (its catalog, the head read from it): page n's, or null where the head names none. One function a
   *  layer, kept while its catalog is the layer's: the composer reads a layer's parts once, and anew for another (Layer.part is
   *  the layer). One function for every layer laid a newer catalog's composed document with the parts of the head before it,
   *  whose members its groups lack, each page then settled as arXiv's for good (on staging, 1706.03762v7 once its catalog
   *  moved: laid 0 and two pages arXiv's for 18 minutes) */
  let layerParts: {
    catalog: string
    part: (n: number) => Promise<Part | null>
    /** the paper's text width read as soon as its layer is, wherever the reader is (§6.8): its first page's part read for its
     *  measures alone, its failure no reaction of the layer's (every fit the page's, as before) */
    text: () => Promise<void>
    /** each page's lines by TeX's measure, as its part read states them (panes/fit.ts): a touch screen's fits read them */
    measures: Map<number, Measures>
  } | null = null
  const partsOf = (c: Ref, h: Head) => {
    if (layerParts?.catalog !== c.sha256) {
      const measures = new Map<number, Measures>()
      const bytesOf = (d: string) => byDigest(`${dirOf(c)}/${d}`, d)
      /** page n's part from its bytes, its measures kept */
      const partAt = async (n: number, bytes: (d: string) => Promise<Uint8Array>) => {
        const d = h.parts[n - 1]
        if (!d) return null
        const part = read('part', await bytes(d), d) as Part
        if (!measures.has(n)) {
          measures.set(n, measuresOf(part))
          if (n === firstPartOf(h)) {
            mark('text')
            if (part) {
              firstPart = { catalog: c.sha256, part }
              warmFirst()
            }
          }
        }
        return part
      }
      layerParts = {
        catalog: c.sha256,
        measures,
        part: async (n) => {
          const part = await partAt(n, (d) =>
            bytesOf(d).catch((e: unknown) => {
              if (e instanceof Refused && e.why === 'gone') layerGone(c.sha256)
              throw e
            }),
          )
          // (the contents' headings placed by the part's members on the page, its frames' turned onto it (membersOnPage): the
          // contents of this layer's alone, by its catalog: its head read again (a retry) is another object of the same)
          if (part && catalogOf()?.sha256 === c.sha256 && contents?.place(membersOnPage(part))) outlineSoon()
          return part
        },
        text: () =>
          partAt(firstPartOf(h), bytesOf).then(
            () => {},
            () => {},
          ),
      }
    }
    return layerParts
  }
  /** the paper's first page that has a part (its text block's, panes/fit.ts), 0 where none has */
  const firstPartOf = (h: Head) => h.parts.findIndex(Boolean) + 1
  /** the paper's text by TeX's measure as the layer now's parts read so far state it, for a touch screen's fits (PDF-READER
   *  §6.8): its block, the extent of its first page with a part's measures; page n's measures */
  const textOf = () => {
    const l = rt.state.layer
    return l.s === 'ready' && l.head && layerParts?.catalog === l.catalog.sha256
      ? { head: l.head, measures: layerParts.measures }
      : null
  }
  const text = {
    block: () => {
      const t = textOf()
      const m = t ? t.measures.get(firstPartOf(t.head)) : null
      return m ? extentOf(m) : null
    },
    measures: (n: number) => textOf()?.measures.get(n) ?? null,
  }
  /** the parts of the layer now, where its head is read */
  const partOf = (n: number): Promise<Part | null> => {
    const l = rt.state.layer
    return l.s === 'ready' && l.head ? partsOf(l.catalog, l.head).part(n) : Promise.resolve(null)
  }
  /** the layer's units, read once a head: the objects its head names, in its order (machine.ts layerUnitsOf), each by its digest
   *  within the Units bound, as the parts are read. The one place the contents' headings, the view's count, the kept units, the
   *  rows made here and their context read units from: never the document's list, which on the website names the source's units
   *  too (the contents listed every heading twice) */
  let unitsHeld: { key: string; units: Promise<Unit[]> } | null = null
  /** the units last read: the view's count reads them (stateOf), the layer shown's once read, the layer's before it meanwhile */
  let unitsRead: readonly Unit[] | null = null
  const unitsOf = (list: readonly ObjectAt[]): Promise<Unit[]> => {
    const key = list.map((r) => r.sha256).join()
    if (unitsHeld?.key !== key) {
      const p = Promise.all(
        list.map(
          async (u) =>
            (read('units', await objects.ofDigest(u.path, u.sha256, BOUNDS.units.bytes), u.sha256) as Units).units,
        ),
      ).then((l) => l.flat())
      unitsHeld = { key, units: p }
      // (the kept units known: a page that waited for theirs alone is laid now)
      p.then(
        (units) => {
          if (closed || unitsHeld?.units !== p) return
          keptIds = new Set(units.filter((u) => u.kept).map((u) => u.id))
          if (keptIds.size) for (const f of [...rowsListeners]) f()
          unitsRead = units
          tellSoon()
        },
        () => {},
      )
      p.catch(() => {
        if (unitsHeld?.units === p) unitsHeld = null
      })
    }
    return unitsHeld.units
  }
  // ---- the contents: told at the head's units and after each change, once a frame
  let contents: Contents | null = null,
    contentsOf = ''
  let outline: readonly OutlineEntry[] = []
  let outlineFrame = 0
  function outlineSoon() {
    if (outlineFrame || closed || !contents) return
    outlineFrame = clock.frame(() => {
      outlineFrame = 0
      if (!contents) return
      outline = contents.entries()
      tellSoon()
    })
  }
  /** the side the reader reads: the one shown (the translation's in its own display, or where the bilingual display shows it
   *  alone in a narrow window) */
  const sideRead = (): Side =>
    displayOf(rt.state) === 'translation' ||
    (displayOf(rt.state) === 'bilingual' && root.hasAttribute('data-axt-narrow'))
      ? 'right'
      : 'left'
  /** the contents of a head made once its units are in (those it names, `units`), the original's own outline matched for the
   *  headings it does not place */
  function contentsFor(h: Head, units: readonly ObjectAt[]) {
    const key = units.map((u) => u.path).join()
    if (contentsOf === key) return
    contentsOf = key
    void unitsOf(units).then(
      (units) => {
        if (closed || contentsOf !== key) return
        const c = createContents(units, h)
        contents = c
        c.take([...rows.values()])
        const doc = original?.doc
        if (doc) void c.outline(doc as never).then((m) => m && contents === c && outlineSoon())
        outlineSoon()
      },
      () => {
        if (contentsOf === key) contentsOf = ''
      },
    )
  }
  /** a contents entry gone to: its first rectangle where a part places it (the part of its page read where it is not yet), a
   *  line of room above it on the side read, the other following; else the page the contents give it. The focus, where asked,
   *  given to its page only while it is where the jump found it: a control the reader moved it to while the part was read
   *  keeps it */
  async function goToHeading(id: number, focus = false) {
    const c = contents
    if (!c || !panes) return
    const holder = root.ownerDocument.activeElement
    // (the place gone from, read at the press: the part read meanwhile moves nothing)
    const from = oneJump.begin()
    let r = c.firstRect(id)
    const page = c.pageOf(id)
    if (!r && page) {
      await partOf(page).catch(() => null)
      r = c.firstRect(id)
    }
    if (closed || !panes) return
    // (the place read and its own pane, which the heading's rectangle, or its page, moves: Back gives that pane its place)
    const at = r?.[0] ?? page
    const go = () => {
      oneJump.heading(from, r, page, c.ordOf(id))
      if (focus && at && root.ownerDocument.activeElement === holder) panes?.focusPage(sideRead(), at)
    }
    if (r) panes.ready(r[0], go)
    else go()
  }
  // ---- the rows made here under way, and the reading place they are asked by
  let making: { units: readonly Unit[]; signal: AbortSignal; asked: Set<string>; run(want: Unit[]): void } | null = null
  let nearPage = 0,
    nearTimer = 0
  /** the units the page read and the next wait on (their laid pages' closures), and the reading place as an index of `units` */
  function nearOf(units: readonly Unit[]) {
    const page = panes?.reading()?.page ?? 1
    const ids = new Set<string>()
    for (const n of [page, page + 1]) for (const id of composer?.page(n)?.wait.rows ?? []) ids.add(id)
    return { page, ids, anchor: anchorOf(units, ids, page, head?.paper.pages ?? 1) }
  }
  /** a new reading place while rows are made here: its units still missing asked again in a call of their own, which the
   *  translator answers first (the units that page waits on, else two pages' worth from the place on) */
  function nearSoon() {
    if (!making || nearTimer || closed) return
    nearTimer = clock.later(() => {
      nearTimer = 0
      const m = making
      if (!m || m.signal.aborted) return
      const near = nearOf(m.units)
      if (near.page === nearPage) return
      nearPage = near.page
      const todo = missingOf(m.units, rows).filter((u) => !m.asked.has(u.id))
      let want = todo.filter((u) => near.ids.has(u.id))
      if (!want.length) {
        const span = Math.max(1, Math.ceil((2 * m.units.length) / Math.max(1, head?.paper.pages ?? 1)))
        want = ranked(todo, near.ids, near.anchor).slice(0, span)
      }
      if (!want.length) return
      for (const u of want) m.asked.add(u.id)
      m.run(want)
    }, NEAR_MS)
  }
  /** the pages near the view the layer shows as arXiv's by the rule (none of theirs laid: no part, or laid with nothing of its
   *  own), told to the host as settled, never as laid; once a page a composed document and target */
  const asOriginal = new Set<number>()
  function asOriginalNow(): number {
    const h = head
    if (!h || !panes || rt.state.layer.s !== 'ready' || !composed) return asOriginal.size
    for (let n = 1; n <= h.paper.pages; n++) {
      if (asOriginal.has(n) || !panes.right.near(n)) continue
      if (shownAsOriginal(h.parts[n - 1], composer?.page(n) ?? null)) asOriginal.add(n)
    }
    return asOriginal.size
  }
  // ---- the original's document, the composed one
  /** `proven`: the proven source, where the host names origins (its whole read is the download's) */
  let original: {
    source: OriginalSource
    doc: PDFDocumentProxy | null
    url: string
    proven: ProvenSource | null
  } | null = null
  /** the proven sources of this visit, in order (their counts the probe's), and whether a chunk that proved on no origin was
   *  told to the host (once a visit) */
  const provens: ProvenSource[] = []
  let unprovenTold = false
  /** a chunk that proved on no origin (the source read after a mismatch refused for its digest): told to the host once a visit,
   *  with the catalog it was read under; its verdict 'changed' lets that layer go and reads the original again, the head made
   *  over the old file let go with it (none of its facts proves the file read now) */
  function tellUnproven(c: Ref | null, e: RangeRefusal) {
    const ask = host.unproven
    if (unprovenTold || !ask || !c) return
    unprovenTold = true
    void Promise.resolve()
      .then(() => ask({ catalog: c, chunk: e.chunk ?? 0 }))
      .then(
        (verdict) => {
          // (a verdict on the layer the session still holds refused under that catalog alone: one that comes after a retry
          // read another catalog leaves that catalog's head, as the session leaves its layer)
          const l = rt.state.layer
          if (closed || verdict !== 'changed') return
          if (l.s !== 'refused' || l.why !== 'mismatch' || l.catalog !== c.sha256) return
          head = null
          rt.input({ i: 'original.changed', catalog: c.sha256 })
        },
        () => {},
      )
  }
  /** the composed document open, with its groups and its own lay: the engine's, made over its parts once its head is read (none
   *  lays nothing). A generation: published whole, by the ticket that made it while it lives, and read only through it */
  let composed: {
    doc: PDFDocumentProxy
    groups: import('./compose/groups.ts').Groups
    lay: Lay
    /** its layer's parts (partsOf) */
    part: (n: number) => Promise<Part | null>
  } | null = null
  const none: Lay = (part) => ({ page: part.page, wait: { rows: [], faces: [] }, members: [], links: [] })
  /** the reader's own typesetter's lay, where the host gives no engine: the rules of the target the rows are of and of the toggles
   *  at each call, the served Metrics (compose/typeset.ts) */
  const typesetOf = async (): Promise<Lay> => {
    const s = served
    if (!s) return none
    const { pastFootOf, typesetLay } = await import('./compose/typeset.ts')
    // (the borrow past TeX's bottom as the website's address sets it for the visit: PDF-READER §18.37's switch)
    const pastFoot = pastFootOf(typeof location === 'undefined' ? null : location)
    return typesetLay({
      served: s,
      target: () => rowsTarget || targetOf(rt.state),
      classes: () => rt.state.prefs.value.classes,
      ...(pastFoot !== undefined ? { pastFoot } : {}),
    })
  }
  /** the paper's title: its PDF's Info Title (arXiv's margin stamp is none), else the abstract page's (one request a visit,
   *  asked again by the next open where it could not be read); the first known stays */
  const abstract = abstractPage(host.fetch, ref)
  async function titleFrom(doc: PDFDocumentProxy, signal: AbortSignal) {
    if (rt.state.title) return
    const meta = await doc.getMetadata().catch(() => null)
    let title = titleOf(meta?.info)
    if (!title) title = await abstract()
    if (!signal.aborted && title) rt.input({ i: 'paper.title', title })
  }

  // (each handler reads the session's state of `rt`: the runtime acquires nothing until it is made and started, below)
  /** the head of the layer the session holds (none before it is read, none for a layer not ready): the one the original's source
   *  takes its facts and its copy's address from, and its document is proven against once open; never the reader's last head
   *  read, which a newer catalog, a retry or a refusal leaves behind */
  const layerHead = (): Head | null => {
    const l = rt.state.layer
    return l.s === 'ready' ? l.head : null
  }
  const handlers: Handlers = {
    original(spec, t, emit, signal) {
      let opened = false,
        told1 = -2,
        told2 = -1
      // (the bytes come in as the progress line shows them: told by hundredths of the file, once its length is known)
      const onProgress = (loaded: number) => {
        const total = source.bound?.total ?? 0
        const at = total ? Math.floor((100 * loaded) / total) : -1
        if (at === told1 && total === told2) return
        told1 = at
        told2 = total
        emit({ i: 'original.progress', t, loaded, total })
      }
      const refused = (e: RangeRefusal, byDigest = false) =>
        emit(
          // (a 404 to the address that names the head's digest: those bytes not to be had, never the paper not there)
          e.kind === 'digest' || (e.kind === 'missing' && byDigest)
            ? { i: 'original.mismatch', t }
            : {
                i: 'original.failed',
                t,
                // (no such file at its address: the paper is not there, a host's own page to show; ReaderState says it)
                why: e.kind === 'missing' ? 'not-found' : e.kind === 'bytes' ? 'unreadable' : 'network',
              },
        )
      const { source, url, proven } = originalSourceOf(host, ref, {
        fetch: documentFetch,
        pin: spec.pin,
        head: layerHead(),
        paper,
        store,
        signal,
        keepReading: () => opened,
        onProgress,
        refused,
        // (the catalog the chunk was read under, taken before the refusal lets the layer go)
        unproven: (e) => {
          const c = catalogOf()
          return () => tellUnproven(c, e)
        },
      })
      if (proven) provens.push(proven)
      original = { source, doc: null, url, proven }
      // (the first range out at once, before PDF.js is in: the open's first read takes it from the store; to the file's last
      // byte where the source knows a length shorter than a chunk, as the open asks it)
      source.read(0, source.bound ? Math.min(CHUNK, source.bound.total) : CHUNK).catch(() => {})
      let task: ReturnType<typeof openRanged> | null = null
      void ready.then(async (k) => {
        if (!k || signal.aborted) return
        // (this ticket's worker lost before its first message, let go already (kit.ts `options`), or its making thrown: no
        // document comes, and PDF.js never ends its wait for one, so the loss is told here, to this ticket alone. Before any of
        // the original's workers has spoken, the reader cannot start; after, the original failed as the network fails it, read
        // again a second on. A ticket let go hears nothing more: its document settling in the turn that let it go is not taken)
        const lost = (e: unknown) =>
          !signal.aborted && (k.started ? emit({ i: 'original.failed', t, why: 'network' }) : cannotStart(e))
        try {
          task = openRanged(k.lib as never, source, { options: k.options('original', lost) })
          const doc = await task.promise
          if (signal.aborted) return
          opened = true
          // (the worker of an original let go before, still left to its destroy, ends now)
          k.opened('original')
          if (original?.source === source) original.doc = doc
          // (a head not read yet proves it once read: the head's read below)
          const h = layerHead()
          if (h) void source.prove(h.original)
          mark('originalOpen')
          emit({ i: 'original.opened', t, pages: doc.numPages, bytes: source.bound?.total ?? 0 })
          void titleFrom(doc, signal)
          if (contents) void contents.outline(doc as never).then((m) => m && outlineSoon())
          await panes?.open(doc)
          composer?.setDocuments({ original: doc, composed: composed?.doc ?? null, groups: composed?.groups ?? null })
        } catch (e) {
          if (!task) return lost(e)
          if (!signal.aborted)
            emit({
              i: 'original.failed',
              t,
              why: (e as Error)?.name === 'InvalidPDFException' ? 'unreadable' : 'network',
            })
        }
      })
      return () => {
        source.abort()
        if (original?.source === source) original = null
        panes?.drop()
        // (its document destroyed on a worker left to it: the original opened again asks a new one at once, never waiting on
        // that destroy, which PDF.js may never end: kit.ts retire)
        if (task) kit?.retire('original', task.destroy())
      }
    },
    link(spec, t, emit, signal) {
      const w: { due: boolean; go: (() => void) | null } = { due: false, go: null }
      wakes.add(w)
      signal.addEventListener('abort', () => wakes.delete(w), { once: true })
      follow({
        fetch: host.fetch,
        paper,
        target: spec.target,
        held: rt.state.doc,
        shown: () => (rowsTarget === spec.target ? rowsBy : ''),
        signal,
        wake: () => {
          if (!w.due) return new Promise<void>((go) => (w.go = go))
          w.due = false
          return Promise.resolve()
        },
        onDoc: (doc) => emit({ i: 'paper', t, doc }),
        onQuiet: () => emit({ i: 'link.quiet', t }),
      }).catch((e) => {
        if (signal.aborted) return
        emit({
          i: 'follow.lost',
          t,
          why: e instanceof Refused ? e.why : 'network',
          afterMs: e instanceof Refused ? e.afterMs : null,
          doc: e instanceof Refused ? e.doc : null,
        })
      })
      return undefined
    },
    open(spec, t, emit, signal) {
      open({ fetch: host.fetch, paper, target: spec.target, signal }).then(
        (a) => emit({ i: 'open.answered', t, doc: a.doc, ...(a.refused ? { refused: a.refused } : {}) }),
        (e) => {
          if (!signal.aborted) emit({ i: 'open.failed', t, why: e instanceof Refused ? e.why : 'network' })
        },
      )
      return undefined
    },
    html(_spec, t, emit) {
      // our server's word first, where it gives one (L5's PaperDoc: after a prepare that cannot be made), before any ask of
      // arXiv's (one a host's network may not make, and a failed ask offers the version)
      const said = rt.state.doc?.prepare.html
      const asked =
        typeof said === 'boolean'
          ? Promise.resolve(said ? `https://arxiv.org/html/${ref}${TRANSLATE_HASH}` : null)
          : htmlVersionOf(host.fetch, ref)
      void asked.then((url) => emit({ i: 'html.answered', t, url }))
      return undefined
    },
    code(_spec, t, emit, signal) {
      // the layer's code: composing and the highlight, a chunk of its own (imported after the first page drawn in a pane shown,
      // or 1.5 s); the reader's own typesetter and its served faces with it, where the host gives no engine. What the composed
      // document's open reads is asked with it, the code's load waiting for none of it: its groups, and the typesetter, whose
      // patterns, faces' index and CJK tables are asked once a translation is to be shown (warmSoon; on staging, asked later,
      // three round trips in a row before composedOpen)
      mark('codeAsked')
      void import('./compose/groups.ts').catch(() => {})
      typesetCode = o.engine ? null : import('./compose/typeset.ts')
      typesetCode?.catch(() => {})
      Promise.all([
        import('./compose/composer.ts'),
        import('./compose/faces.ts'),
        import('./compose/highlight.ts'),
        ready,
        o.engine ? null : import('./compose/served.ts'),
        import('./compose/selection.ts'),
      ]).then(
        async ([C, F, H, k, S, { createSelection }]) => {
          if (!k || signal.aborted || !panes) return
          const faces = S
            ? servedOf(S).faces
            : F.createFaces({
                table: o.engine?.faces ?? {},
                fetch: host.fetch,
                root,
                lost: lostNow,
                narrow: narrowNow,
              })
          if (S) {
            warmSoon(rt.state)
            warmFirst()
          }
          waves = faces
          // (the lay itself is made once the head is read: the composed document's open, whose own it is)
          const lay: Lay = (part, rs) => (composed?.lay ?? none)(part, rs)
          composer = C.createComposer({
            stack: panes.right,
            kit: k,
            faces,
            lay,
            unlaid: o.engine?.unlaid ?? 'original',
            lang: () => targetOf(rt.state),
            links: {
              open: openExternal,
              follow: (d, how) =>
                void oneJump.link({ side: 'right', dest: d, keyboard: how.keyboard, origin: how.origin }),
              unnamed: (to) => words().linkName(to),
            },
            clock,
            root,
            original: (n, settled) => panes?.originalOf(n, settled) ?? null,
            settle: (fn) => panes?.settle(fn),
            aheadGo: () => panes?.letAheadGo(),
            leftDrawing: (n) => panes?.leftDrawing(n) ?? false,
            classes: rt.state.prefs.value.classes,
          })
          composer.on('laid', () => {
            mark('firstLaid')
            early.done = true
            tellLaid()
            paints(createSelection)
          })
          // (a page settled as arXiv's is told no `laid`: the units it holds as the original are told by the state read anew)
          composer.on('settled', () => tellSoon())
          // (a page its rows are not made for yet, its glance meanwhile; one that has no final version, its glance in its place)
          if (GLANCE)
            for (const k of ['waits', 'settled'] as const)
              composer.on(k, () => {
                glanceSoon(rt.state)
                glance?.run(glanceRuns)
              })
          highlight = H.createHighlight({ panes, composer, clock, on: rt.state.prefs.value.highlight.on })
          // (the previews, a chunk of their own: what each link of the paper lands on, shown at the reader's dwell)
          void import('./preview/wire.ts').then(
            (W) => {
              if (signal.aborted || !panes || previews) return
              previews = W.wirePreviews({
                root,
                panes,
                clock,
                composer: () => composer,
                head: () => head,
                part: (n) => partOf(n),
                units: () => unitsRead,
                // (the layer's citation file, read in the previews' chunk at the first hover over a citation)
                cites: W.citesFileOf({
                  ref: () => (rt.state.layer.s === 'ready' ? rt.state.layer.cites : null),
                  object: objectOf,
                }),
                ...(host.paperAddress ? { paperAddress: host.paperAddress.bind(host) } : {}),
                jump: (j) => void oneJump.link(j),
                open: openExternal,
              })
            },
            () => {},
          )
          composer.setDocuments({ original: original?.doc ?? null, composed: null, groups: null })
          mark('code')
          emit({ i: 'code.loaded', t })
        },
        () => emit({ i: 'code.failed', t }),
      )
      return () => {
        previews?.dispose()
        previews = null
        composer?.dispose()
        highlight?.dispose()
        composer = null
        highlight = null
      }
    },
    composed(spec, t, emit, signal) {
      const h = spec.head
      const c = catalogOf()
      if (!h.addOn || !c || !original) {
        emit({ i: 'composed.failed', t })
        return undefined
      }
      // (a range refused, of the add-on or of the original under it: the composed document let go, its pages arXiv's, never a
      // page waiting for ever on a range PDF.js will not get)
      const failed = () => {
        if (!signal.aborted) emit({ i: 'composed.failed', t })
      }
      const addOn = rangeSource({
        fetch: documentFetch,
        url: `/api/v2/o/${dirOf(c)}/${h.addOn.digest}`,
        own: true,
        bound: { total: h.addOn.bytes, etag: null },
        signal,
        refused: failed,
      })
      const src = composedSource(original.source, h.original.bytes, addOn, h.addOn.bytes)
      let task: ReturnType<typeof openRanged> | null = null
      /** this ticket's generation, once published */
      let mine: typeof composed = null
      void ready.then(async (k) => {
        // (let go before this turn: no document opened, no worker asked of the kit after its release)
        if (!k || signal.aborted) return
        task = openRanged(k.lib as never, src, { options: k.options('composed'), refused: failed })
        try {
          const doc = await task.promise
          if (!signal.aborted) k.opened('composed')
          const { groupsOf } = await import('./compose/groups.ts')
          const groups = groupsOf(doc)
          await groups.ready
          // (the lay held here until the ticket is known to live: one made for a document let go, which may come after a
          // newer catalog's, never reaches the composer)
          const part = partsOf(c, h).part
          const lay = o.engine ? (o.engine.lay ? await o.engine.lay(part, h.paper.pages) : none) : await typesetOf()
          if (signal.aborted) return
          mine = { doc, groups, lay, part }
          composed = mine
          asOriginal.clear()
          composer?.setDocuments({ original: original?.doc ?? null, composed: doc, groups })
          composer?.setLayer({ part, pages: h.paper.pages }, rowsSource())
          mark('composedOpen')
          emit({ i: 'composed.opened', t })
        } catch {
          if (!signal.aborted) emit({ i: 'composed.failed', t })
        }
      })
      return () => {
        src.abort()
        // (its own generation taken back; never another ticket's)
        if (composed === mine) {
          composed = null
          composer?.setDocuments({ original: original?.doc ?? null, composed: null, groups: null })
        }
        // (destroyed on a worker left to it, as the original's: kit.ts retire)
        if (task) kit?.retire('composed', task.destroy())
      }
    },
    rows(spec, t, emit, signal) {
      // a retry of the same target keeps every row held, its pages kept, and asks for the missing alone; another target lets the
      // rows before go (the contents' titles with them) and lays the pages again as its rows come
      if (spec.target !== rowsTarget) rowsAre(spec.target)
      else if (!another(rt.state.doc)) {
        // (the same target's rows taken again after their end: a retry, a run our server started again, machine.ts rowsOfDoc. The
        // rows go on, and the pages stand: the composer lays a page again where a row its lay read lands otherwise than it saw
        // it, composer.ts `moved`; a run that restates the rows held lays nothing)
        rowsDone = false
      }
      void (async () => {
        try {
          if (spec.from === 'here' && host.translate) {
            const translate = host.translate.bind(host)
            // the layer's units, those its head names (machine.ts unitsOf: each once), those the paper keeps as they are aside,
            // translated here: the page in view's first, then ahead before behind; a new reading place's asked again first
            // (nearSoon), the paper's title and abstract the context
            const all = await unitsOf(spec.units)
            if (signal.aborted) return
            const units = all.filter((u) => !u.kept)
            const context = contextOf(all, rt.state.title)
            const pending: Row[] = []
            let flushing = 0
            const flush = () => {
              clock.clear(flushing)
              flushing = 0
              if (signal.aborted) return
              if (pending.length) rowsIn(pending.splice(0))
            }
            const take = (r: Row) => {
              pending.push(r)
              if (pending.length >= 16) flush()
              else if (!flushing) flushing = clock.later(flush, 0)
            }
            const nearAc = new AbortController()
            signal.addEventListener('abort', () => nearAc.abort(signal.reason), { once: true })
            const near = nearOf(units)
            nearPage = near.page
            making = {
              units,
              signal: nearAc.signal,
              asked: new Set(),
              run: (want) =>
                void (async () => {
                  try {
                    for await (const r of translate(want, spec.target, { signal: nearAc.signal, context })) {
                      if (nearAc.signal.aborted) return
                      take(r)
                    }
                  } catch {
                    // (a near call's failure is the first call's to tell: it asks for every unit too)
                  }
                })(),
            }
            const order = ranked(missingOf(units, rows), near.ids, near.anchor)
            try {
              for await (const r of translate(order, spec.target, { signal, context })) {
                if (signal.aborted) return
                take(r)
              }
            } finally {
              nearAc.abort()
              if (making?.signal === nearAc.signal) making = null
            }
            if (signal.aborted) return
            flush()
            rowsDone = true
            rowsIn([])
            emit({ i: 'rows.end', t, stopped: stopOf(units, rows) })
            return
          }
          // the server's rows: every ref the documents name for the target, each once read, until its run is done or failed (a
          // run not started, `none`, is no end: the prepare's units or the open start it, machine.ts needsOf; one started again
          // after an end is the machine's to take again, rowsOfDoc). The end is our server's document's and every object it
          // names (PDF-READER §8.1): an object whose read failed is a fault of that
          // read, never the run's end; it is not read, so the next round asks it again; and a run done is complete only once
          // every object its document names is read, one unread asked again at the session's pace (rowsAgain), whatever the
          // units hold meanwhile: the units shown are the toggles' and the units read can be a layer's before, never the end's.
          // Another translation than the whole one held is read behind it (`behind`), nothing of what is read changed, and taken
          // once whole, at a break in the reading, in one step; one than a part held takes its place at once. A task is of one
          // translation: the session lets it go as our server's document names another (machine.ts rowsOfDoc)
          rowsRead.clear()
          const runOf = (d: Doc | null) => {
            const tg = d?.targets[spec.target]
            return `${spec.target} ${tg?.translator} ${(tg?.rows ?? []).map((r) => r.sha256).join()}`
          }
          for (;;) {
            const d = rt.state.doc as Doc | null
            const tg = d?.targets[spec.target]
            const run = runOf(d)
            if (rowsAgain.run !== run) rowsAgain = { run, tries: 0, failed: new Set() }
            let unread = false
            const behind = another(d) && rowsDone
            if (another(d) && !behind) rowsAre(spec.target)
            for (const r of tg?.rows ?? []) {
              if (rowsRead.has(r.sha256)) continue
              const o2 = await objectOf(r)
                .then((b) => JSON.parse(new TextDecoder().decode(b)) as { rows?: Row[] })
                .catch(() => null)
              // (rows that come once the session has let them go, the reader closed while they were read, are not taken, nor is
              // a read of them that failed counted among the next one's)
              if (signal.aborted) return
              if (!o2) {
                unread = true
                rowsAgain.failed.add(r.sha256)
                continue
              }
              rowsRead.set(r.sha256, o2.rows ?? [])
              if (rowsAgain.failed.delete(r.sha256)) rowsAgain.tries = 0
              if (behind) continue
              rowsBy = tg?.translator ?? ''
              rowsIn(o2.rows ?? [])
            }
            // (and a read the close ended is no read that failed: no document is waited for, the abort that wait listens for
            // being past and the session telling no more)
            if (signal.aborted) return
            // (a document held since this round began, heard while it read its objects, is read now, never waited for: the wait
            // below is for the next change, and a follow whose last document says nothing runs asks for no other, so its run's
            // end stayed unread with every row in, arriving for good: 2608.04322v1 on staging)
            if (rt.state.doc !== d) continue
            if (tg && behind && tg.state === 'done') {
              if (unread) await new Promise<void>((go) => clock.later(go, backoff(++rowsAgain.tries)))
              else await breakOf(signal)
              if (signal.aborted) return
              // (an object unread is asked again; other rows of it named meanwhile are read)
              if (unread || runOf(rt.state.doc) !== run) continue
              const rs = tg.rows.flatMap((r) => rowsRead.get(r.sha256) ?? [])
              rowsAre(spec.target, rs, tg.translator)
              rowsIn(rs)
              emit({ i: 'rows.end', t })
              return
            }
            if (tg && (tg.state === 'done' || tg.state === 'failed')) {
              rowsDone = true
              rowsIn([])
              // (a run failed: our server's time for the next, as its document names it, the retry's; one done with an object
              // unread: that object asked again by the rows' own wait, the session's pace)
              emit(
                tg.state === 'failed'
                  ? { i: 'rows.failed', t, why: { kind: 'server', retryAt: tg.retryAt ?? null } }
                  : unread
                    ? { i: 'rows.failed', t, why: { kind: 'unavailable', retryAfterMs: backoff(++rowsAgain.tries) } }
                    : { i: 'rows.end', t },
              )
              return
            }
            await new Promise<void>((resolve, reject) => {
              const off = rt.subscribe(() => {
                off()
                resolve()
              })
              signal.addEventListener(
                'abort',
                () => {
                  off()
                  reject(signal.reason)
                },
                { once: true },
              )
            })
          }
        } catch (e) {
          // (these rows will not come: a page another target still shows goes back to the original's)
          if (!signal.aborted) {
            rowsDone = true
            rowsIn([])
          }
          if (!signal.aborted)
            emit({
              i: 'rows.failed',
              t,
              why:
                (e as { why?: string })?.why === 'unconfigured'
                  ? { kind: 'unconfigured', code: 'no-key' }
                  : { kind: 'unavailable' },
            })
        }
      })()
      return undefined
    },
    timer(spec, t, emit) {
      const id = clock.later(
        () => {
          // (the session's gate opened by its bound, no page drawn before it: the probe's moment)
          if (t === rt.state.gate.timer) mark('gateBound')
          emit({ i: 'time', t, now: Date.now() })
        },
        Math.max(0, spec.at - Date.now()),
      )
      return () => clock.clear(id)
    },
  }
  const effect = (e: Effect) => {
    if (e.e === 'prefs.write') host.prefs.write(e.patch).catch(() => rt.input({ i: 'prefs.refused' }))
  }
  let crashed = false,
    ended = false
  let told: ReaderState | null = null,
    tellFrame = 0
  /**
   * The reader cannot start, and that is its end (PDF-READER §11.5): PDF.js not loaded (its library or its viewer refused), the
   * panes not made (a throw), or the original's worker lost before any of the original's workers has spoken (its script not
   * served, a throw of its constructor). It can do nothing, so it closes itself as its host would. Those listening are told once, of a state that says
   * so already (`ended`, with `crashed`): each by a reaction of its own to `ready`, kept before the close forgets them, so that a
   * throw of one is that host's own and keeps no other from hearing. A reader closed before is told nothing and marks nothing
   */
  function cannotStart(e: unknown) {
    if (closed) return
    for (const f of listeners) void ready.then(() => f())
    ended = crashed = true
    told = null
    console.error('[reader] the reader could not start:', e)
    reader.close()
  }
  const rt: Runtime = createRuntime({
    state: init({
      paper,
      here: !!host.translate,
      quick: GLANCE && !!host.glance,
      defaults: DEFAULTS,
      visit: o.visit,
      targets: o.engine ? (o.engine.targets ?? null) : TYPESET_TARGETS,
      now: Date.now(),
      visible: document.visibilityState !== 'hidden',
      online: navigator.onLine !== false,
    }),
    handlers,
    effect,
    crash: (e) => {
      crashed = true
      console.error('[reader] the session crashed:', e)
      tellSoon()
    },
  })
  // the first state's resources, now that `rt` is held: the original's first, before openReader returns
  rt.start()
  // ---- the objects wanted (the head), and the view following the state
  /** the catalogs whose head is being read: one read at a time, while it is under way (a layer of the same catalog ready again
   *  after a refusal reads its head again: a mark kept for the visit left it with no head for good) */
  const fetching = new Set<string>()
  /** what laying the target reads first, asked ahead (warmTypeset) once a composed translation is to be shown (the display
   *  shows it, the reader sets the target: translationShown), once a target; a visit that shows the original asks none of it */
  /**
   * The first page's faces asked before the composed document opens: its lay (the reader's own typesetter) tried over its part
   * and the rows in as if they had ended, as the composer's own lay of a page waiting for rows reads them (endedView), and the
   * faces each try waits for loaded before the next, until one waits for none. The composer lays the page only once the
   * composed document has opened (its add-on's reads before it, a second at 4G), and asked its slices then: 30 to 40 slices of
   * the CJK face on the samples, page 1's last wait. Once a target, a catalog, a part and the rows in, tried anew as more rows
   * come (a translation's stream; a prepared paper's rows are one object), the tries before let go; never once the page is
   * laid. Not before the reader's first sight (the session's gate: the first page drawn in a pane shown), whose reads it would
   * share the line with: asked before it, 1706.03762's original first page came 0.11 s later at 4G. Its slices share the line
   * as every wave does: WAVE_SLOTS at a time while a document reads
   */
  function warmFirst() {
    const sv = served,
      fp = firstPart,
      s = rt.state
    if (!sv || !typesetCode || !fp || closed || !s.panes.drawn || !translationShown(s)) return
    const target = targetOf(s)
    if (rowsTarget !== target || catalogOf()?.sha256 !== fp.catalog) return
    if (early.target === target && early.catalog === fp.catalog && (early.done || early.rows === rows.size)) return
    const e = { target, catalog: fp.catalog, rows: rows.size, done: false }
    early = e
    const wanted = () => !closed && !e.done && early === e && served === sv && catalogOf()?.sha256 === e.catalog
    const view: Rows = { get: (id) => rows.get(id), done: true, kept: (id) => keptIds.has(id) }
    void typesetOf()
      .then((lay) => layAhead(lay, fp.part, view, (fs, w) => sv.faces.ready(fs, w), wanted))
      .catch(() => {})
  }
  function warmSoon(s: State) {
    const sv = served,
      code = typesetCode
    if (!sv || !code || !translationShown(s)) return
    const target = targetOf(s)
    if (warmed === target) return
    warmed = target
    void code.then(
      (TS) => {
        if (!closed && served === sv) TS.warmTypeset(sv, target)
      },
      () => {},
    )
  }
  const tellLaid = () =>
    rt.input({ i: 'panes.laid', laid: Number(composer?.probe().laidPages ?? 0), total: head?.paper.pages ?? 0 })
  const onState = (s: State) => {
    warmSoon(s)
    if (GLANCE) glanceSoon(s)
    // (the layer's units, once its head is read, those it names: the contents' headings, the view's count, and the rows made here
    // read them from the same objects)
    if (s.layer.s === 'ready' && s.layer.head && wanted(s).length) contentsFor(s.layer.head, wanted(s))
    for (const r of wanted(s)) {
      if (s.layer.s !== 'ready' || r.sha256 !== s.layer.catalog.sha256 || fetching.has(r.sha256)) continue
      fetching.add(r.sha256)
      // (read, the mark let go: the catalog asked again where a layer of it is ready again with no head, a retry after a
      // refusal, the verdict 'changed', an object gone; its bytes the object store's, never asked twice. A head read for a
      // catalog the session has let go meanwhile, or answered after the close, is let go too: never the reader's head, never
      // proven against, its first page's part never asked)
      const held = () => !closed && rt.state.layer.s === 'ready' && rt.state.layer.catalog.sha256 === r.sha256
      objectOf(s.layer.catalog)
        .then((b) => read('head', b, r.sha256) as Head)
        .then(
          (h) => {
            fetching.delete(r.sha256)
            if (!held()) return
            head = h
            mark('head')
            rt.input({ i: 'head', digest: r.sha256, head: h })
            // (the original open proven once the session holds the head: a source tells its refusal within the proof's call, and
            // the re-open that mismatch makes takes its facts from the session's head. A head the session refused (no add-on) is
            // proven against by nothing, and an original its input opened again is proven at its own open)
            if (original?.doc && layerHead() === h) void original.source.prove(h.original)
            // (the paper's text width known as soon as its layer is, wherever the reader is: the first page's part, whose
            // measures it is, asked once, whatever page is in view, after the first sight's gate as every part (the head is read
            // with the code). The object store holds its bytes, so the composer's own read of that page asks nothing again; its
            // failure leaves every fit the page's, as before, and nothing else (§6.8))
            if (rt.state.layer.s === 'ready' && rt.state.layer.head === h)
              void partsOf(rt.state.layer.catalog, h).text()
          },
          (e) => {
            fetching.delete(r.sha256)
            if (!held()) return
            // (an object held to its digest that format's read refuses is no head: the layer's object not its bytes)
            const why =
              e instanceof Refused
                ? (e.why as 'gone' | 'bad' | 'network')
                : e instanceof FormatError
                  ? 'bad'
                  : 'network'
            // (the paper's objects replaced: the document asked again, once a catalog)
            if (why === 'gone') layerGone(r.sha256)
            else rt.input({ i: 'object.refused', digest: r.sha256, why })
          },
        )
    }
    void ready.then(() => {
      // (the display shown: the one chosen, the original where it is held for the visit)
      panes?.setDisplay(displayOf(s))
      panes?.setSync(s.visit.sync ?? s.prefs.value.sync)
      // (side by side swapped, marked on the root with the display, where the sheets read it: the chrome's and the reader's own)
      panes?.setSwapped(s.prefs.value.swapped)
      composer?.setShown(displayOf(s) !== 'original')
      // (what to translate, shown or hidden in place; the highlight's switch; no layer for the paper: every page the original's)
      composer?.setClasses(s.prefs.value.classes)
      if (GLANCE) glance?.asked()
      highlight?.setOn(s.prefs.value.highlight.on)
      panes?.noLayer(s.layer.s === 'refused')
      // (the glance stopped at once, and on again once the panes have their pages back at the reader's place, two frames after
      // a display's change, panes.ts `relayout`)
      if (GLANCE && glanceRuns !== glanceMay()) {
        if (glanceRuns) glanceGoes(false)
        else clock.frame(() => clock.frame(() => !glanceRuns && glanceMay() && glanceGoes(true)))
      } else if (GLANCE) glance?.run(glanceRuns)
    })
    paintBand(s.prefs.value)
    tellSoon()
  }
  /** the band chosen painted (prefs.ts bandPaint): its colour and strength on the root, where the sheet's bands read them on
   *  every pane and page; written where they changed, taken away at the close */
  let painted = ''
  function paintBand(p: Prefs) {
    const paint = bandPaint(p)
    const said = paint ? JSON.stringify(paint) : ''
    if (said === painted || closed) return
    painted = said
    for (const k of BAND_VARS) {
      const v = paint?.[k]
      if (v) root.style.setProperty(k, v)
      else root.style.removeProperty(k)
    }
  }
  const unstate = rt.subscribe(onState)
  onState(rt.state)
  // ---- the preferences and the document's visibility
  host.prefs.read().then(
    (p) => rt.input({ i: 'prefs.read', value: p }),
    () => {},
  )
  const unwatch = host.prefs.watch((p) => rt.input({ i: 'prefs.landed', value: p }))
  const onVisible = () => {
    rt.input({ i: 'env.visible', on: document.visibilityState !== 'hidden' })
    onBreak?.()
  }
  const onOnline = () => rt.input({ i: 'env.online', on: true }),
    onOffline = () => rt.input({ i: 'env.online', on: false })
  // (the page put away into the back-forward cache, and shown from it again: the session put away meanwhile, our server neither
  // followed nor asked, no timer live, and followed anew on return, the panes as they were, PDF-READER §11.5. A pagehide that
  // is not persisted is the host's to close the reader on)
  const onHide = (e: PageTransitionEvent) => {
    if (e.persisted) rt.input({ i: 'env.away', on: true })
  }
  const onShow = (e: PageTransitionEvent) => {
    if (e.persisted) rt.input({ i: 'env.away', on: false })
  }
  document.addEventListener('visibilitychange', onVisible)
  addEventListener('online', onOnline)
  addEventListener('offline', onOffline)
  addEventListener('pagehide', onHide)
  addEventListener('pageshow', onShow)
  // ---- what the host reads
  function tellSoon() {
    if (closed) return
    told = null
    if (tellFrame) return
    tellFrame = clock.later(() => {
      tellFrame = 0
      for (const f of [...listeners]) f()
    }, 0)
  }
  /** a part of the reader a glance is made with could not be had in this visit: its code, or a face */
  const unmended = () => GLANCE && !!host.glance && (codeless >= GLANCE_TRIES || facesLost)
  /** the language of the final page the slot of page n shows, by its picture's key (where it comes from, then its language) */
  const finalIn = (n: number) => /^laid:([^:]+)/.exec(panes?.right.covering(n) ?? panes?.right.showing(n) ?? '')?.[1]
  /** whether page n in view shows its final page, or what stays in its place where one was to be */
  const final = (n: number) => finalIn(n) === targetOf(rt.state) || (!without(n) && !!composer?.settled(n))
  /** `comes` (session/machine.ts), to the pages in view: null where each shows its final page or is to have none, as in a paper with no
   *  layer */
  const comesHere = () => {
    const view = translationShown(rt.state) ? inView(panes?.right) : []
    return !view.length || view.some((n) => !final(n) && !without(n)) ? comes(rt.state) : null
  }
  /** the rows as told, with the units held as the original over the pages the composer laid in its generation now */
  function withHeld(r: ReaderState['rows'], held: ReadonlyMap<string, Row>): ReaderState['rows'] {
    const c = composer
    if (r.s === 'none' || !c) return r
    const original = heldOn(c, head?.paper.pages ?? 0, held)
    return Object.keys(original).length ? { ...r, original } : r
  }
  function stateOf(): ReaderState {
    if (told) return told
    const s = rt.state
    // (what the view shown has of the translation and waits for: the layer's units read (while a new layer's are not, those last
    // read, of the layer whose pages are on screen), counted by the rows held, as the run they come from stands and the system
    // still works for it, and our server's look over it: rows.ts toldWait)
    // (the rows held are the target's once its rows are taken: another's before that)
    const held = rowsTarget === s.rows.target ? rows : new Map<string, Row>()
    const wait = toldWait(s, {
      units: s.layer.s === 'ready' ? unitsRead : null,
      classes: s.prefs.value.classes,
      held,
      shown: s.layer.s === 'ready',
      laid: s.panes.laid > 0,
    })
    const p = panes as Panes | null
    // (its code under way, a page's glance is to come as one begun; none where the slot keeps the final page of another language,
    // since a glance is made of the original's pixels there)
    const quick = (n: number): PageHas =>
      finalIn(n) ? 'none' : (glance?.has(n) ?? (glancing && glanceMay(n) ? 'soon' : 'none'))
    const look = lookSaid(s)
    const again = againOf(s)
    const self = (on: boolean) => (on ? { self: true as const } : {})
    const lost = lostOf(s) ? { lost: true as const } : {}
    told = {
      paper: {
        id: paper.id,
        version: paper.version ?? s.doc?.version ?? head?.paper.version ?? null,
        title: s.title,
        html: s.html.s === 'unknown' ? null : (s.html.url ?? null),
        pdf: originalPdfOf(ref),
      },
      prefs: s.prefs.value,
      settings: { s: s.prefs.s, refused: s.prefs.refused },
      original:
        s.original.s === 'open'
          ? { s: 'open', pages: s.original.pages, ours: s.original.pin }
          : s.original.s === 'failed'
            ? { s: 'failed', why: s.original.why, ...self(again.original), ...lost }
            : { s: 'opening', loaded: s.original.loaded, total: s.original.total, ...lost },
      // (the look stopped, or paused from one of the session's asks to the next, with no layer to show: a 429's wait, the network or
      // our server out of reach, as a passing refusal (lookSaid); over a layer shown, its `stopped` where the view lacks what the
      // work would bring; a prepare under way keeps its units, and rows made from them go on. The layer's pages are its own
      // head's, the session's: none known until it is read, never the head read before, which a retry or a newer catalog leaves)
      layer:
        s.layer.s === 'ready'
          ? {
              s: 'ready',
              laid: s.panes.laid,
              total: s.layer.head?.paper.pages ?? 0,
              asOriginal: asOriginalNow(),
              ...(wait.stopped
                ? { stopped: { why: wait.stopped.why, retryAt: wait.stopped.retryAt, ...self(wait.stopped.self) } }
                : {}),
            }
          : s.layer.s === 'refused'
            ? { s: 'refused', why: s.layer.why, retryAt: s.layer.retryAt, ...self(again.layer) }
            : look
              ? { s: 'refused', why: look.why, retryAt: look.retryAt, ...self(look.self) }
              : s.layer.s === 'preparing'
                ? { s: 'preparing', stage: s.layer.stage }
                : { s: 'none' },
      // (a failed run the session asks again at once, and rows ended while more comes for the view, are the run the reader waits
      // for: told as arriving, rows.ts rowsTold)
      rows: withHeld(wait.rows, held),
      view: {
        display: displayOf(s),
        sync: { on: s.visit.sync ?? s.prefs.value.sync, available: !!p?.doc && syncAvailable },
        scale: scaleShown ?? p?.scale ?? 1,
        zoom: p?.zoom ?? null,
        narrow: root.hasAttribute('data-axt-narrow'),
        sides: {
          left: { page: p?.pageOf('left') ?? 0, pages: p?.right.pages ?? 0 },
          right: { page: p?.pageOf('right') ?? 0, pages: p?.right.pages ?? 0 },
        },
        outline,
        back: jumps.depth > 0,
        pages: translationShown(s)
          ? inView(p?.right).map((n) => (final(n) ? 'final' : quick(n)))
          : s.panes.drawn
            ? ['kept']
            : [],
      },
      comes: comesHere() ?? (unmended() ? 'retry' : null),
      reconnecting: wait.reconnecting,
      network: wait.network,
      faces: facesLost ? 'lost' : null,
      crashed,
      ended,
    }
    return told
  }
  /** a command of the panes, given to them: nothing of a reader closed since it was asked */
  function toPanes(c: Command) {
    const p = panes
    if (closed || !p) return
    if (c.do === 'zoom') p.zoomTo(c.to)
    else if (c.do === 'zoomBy') p.zoomBy(c.factor)
    else if (c.do === 'pinch') p.pinch(c.side, c.factor, c.at)
    else if (c.do === 'page') {
      if (c.jump) oneJump.page(c.side, c.page)
      else p.goToPage(c.side, c.page)
    } else if (c.do === 'back') oneJump.back()
    else if (c.do === 'lead') p.lead(c.side)
    else if (c.do === 'narrow') p.setNarrow(c.on)
    else if (c.do === 'unit') {
      const l = composer?.member(c.id)?.lines[0]
      if (l) p.goToRect([l[0], l[2], l[6], l[3], l[5]])
    } else if (c.do === 'heading') void goToHeading(c.id, c.focus)
  }
  const held: Command[] = []
  /** the commands held, given in order once the panes are made, on one wait however many; one that throws leaves the rest to a
   *  wait of their own, given then as they were before (each had its own) */
  function giveHeld() {
    try {
      while (held.length) toPanes(held.shift() as Command)
    } finally {
      if (held.length) void ready.then(giveHeld)
    }
  }
  const reader: Reader = {
    state: stateOf,
    subscribe(f) {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    do(c) {
      if (closed) return
      if (c.do === 'set') {
        rt.input({ i: 'cmd.set', prefs: c.prefs })
        return
      }
      if (c.do === 'retry') {
        // (nothing of our server's to ask for: what is lacking is the reader's own, which the page has as it is loaded again)
        if (comesHere() === null && unmended()) location.reload()
        else rt.input({ i: 'cmd.retry' })
        return
      }
      if (c.do === 'hold') {
        rt.input({ i: 'cmd.hold', on: c.on })
        return
      }
      if (c.do === 'original') {
        // (the browser's own viewer of arXiv's file, in a tab of its own: no opener, no referrer)
        window.open(`${originalPdfOf(ref)}${VIEWER_HASH}`, '_blank', 'noopener,noreferrer')
        return
      }
      // (a command on the panes before they exist waits for them, and one given while any waits goes behind it: all are given
      // in the order asked, whoever asks, a pane's own callback while they are given included; one by one once the kit has
      // come, and none to a reader closed since. One given while the last held is being given finds none held, and is given
      // at once, inside it)
      if (panes && !held.length) return toPanes(c)
      if (held.push(c) === 1) void ready.then(giveHeld)
    },
    async export(form, x) {
      const h = head,
        c = catalogOf()
      const cmp = composer,
        sv = served,
        k = kit
      if (!o.pdfLib) throw new Error('the host gives no object layer to write a file with')
      if (!h?.addOn || !c || !composed || !cmp || !sv || !k || !original)
        throw new Error('no translation to make a file of yet')
      // (the generation the file is of: the reader's at the press, before any wait)
      const gen = cmp.generation()
      // (a host's origins: the original through the proven source, its chunks proven against the head and the store's first,
      // no ask of an origin of its own; else its address read whole)
      const proven = original.proven
      // (no better translation is taken while the file is made: it would be of another generation)
      exporting++
      try {
        const { exportFromReader } = await import('./export/run.ts')
        return await exportFromReader(
          {
            fetch: host.fetch,
            original: {
              url: original.url,
              bytes: h.original.bytes,
              sha256: h.original.sha256,
              ...(proven ? { read: (signal: AbortSignal) => proven.whole(signal) } : {}),
            },
            addOn: { url: `/api/v2/o/${dirOf(c)}/${h.addOn.digest}`, bytes: h.addOn.bytes, sha256: h.addOn.digest },
            composer: cmp,
            gen,
            lang: targetOf(rt.state),
            served: sv,
            pdfjs: k.lib as never,
            worker: { open: () => k.options('export'), close: () => k.release('export') },
            pdfLib: o.pdfLib,
          },
          form,
          x,
        )
      } finally {
        exporting--
      }
    },
    probe() {
      const s = rt.state
      return {
        original: s.original.s,
        layer: s.layer.s,
        link: s.link.s,
        rows: s.rows.s,
        live: rt.live.size,
        inputs: rt.counts.inputs,
        dropped: rt.counts.dropped,
        workers: kit?.workers ?? 0,
        storeBytes: store.bytes,
        clockDue: clock.due,
        laidPages: (composer?.probe().laidPages as number) ?? 0,
        lays: (composer?.probe().lays as number) ?? 0,
        ...detailProbe(composer),
        lit: highlight?.lit?.id ?? null,
        crashed,
        // (each origin's asks, bytes, chunks proven and the fault it was left for, over the visit's proven sources)
        ...originCounts(provens),
        // (the moments, ms from the open; the open itself, ms from performance's origin, to place them on the page's clock)
        'at.open': Math.round(t0),
        ...Object.fromEntries(Object.entries(moments).map(([k, v]) => [`at.${k}`, v])),
      }
    },
    close() {
      if (closed) return
      closed = true
      if (GLANCE) glance?.dispose()
      selection?.dispose()
      unstate()
      reads.abort()
      unwatch()
      offDepth()
      oneJump.dispose()
      jumps.dispose()
      clock.cancel(spendFrame)
      document.removeEventListener('visibilitychange', onVisible)
      removeEventListener('online', onOnline)
      removeEventListener('offline', onOffline)
      removeEventListener('pagehide', onHide)
      removeEventListener('pageshow', onShow)
      void rt.dispose().then(() => {
        panes?.dispose()
        scheduler.dispose()
        kit?.destroy()
        clock.dispose()
        // (what the reader put in the root and the panes taken away; what the host had there stays)
        for (const [el, kept] of had) for (const c of [...el.children]) if (!kept.has(c)) c.remove()
        root.classList.remove('axt-reader')
        for (const a of ['data-axt-pdf-mode', 'data-axt-narrow', 'data-axt-swapped']) root.removeAttribute(a)
        if (GLANCE) root.removeAttribute('data-axt-layer-text')
        for (const k of BAND_VARS) root.style.removeProperty(k)
      })
      // (the faces, once what drew text in them has gone: the visit's, or the table's of a host's own engine)
      ;(served?.faces ?? waves)?.dispose()
      listeners.clear()
    },
  }
  return reader
}
