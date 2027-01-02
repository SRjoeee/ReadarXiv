// The prepare (DESIGN §16, "The prepare's two halves"). `prepare(take, host)` is the package's one entry, which the box and
// the lab call alike, so that what the lab makes of a paper is what the box makes, through this door: a paper's source files
// and arXiv's PDF (A) in, the bundle's objects out, the front half (front.ts prepareFront) then the back half, each object
// handed to the host as it is made. What the host gives it is its own: the source unpacked, the compile, PDF.js, zlib and
// pdf-lib, the TeX engines and trees it runs, where each object goes.
// prepareBack(instrument, originalPdf), the back half: arXiv's PDF read once (read.ts), B's ownership carried onto it (align,
// locate), arXiv's runs wrapped (wrap), and the bundle's objects made (bundle), yielded as each is made: the units first, then
// each page's part, the add-on, the head last; then a tally of what was done and how long each step took.
import { type Head, sha256Hex, write } from '@readarxiv/format'
import { align, type Mapping } from './align/align.ts'
import { type BundleObject, bundle } from './bundle/bundle.ts'
import type { Doc } from './doc.ts'
import {
  type FrontHalf,
  originalFactsOf,
  type PreparePdfJs,
  type PrepareStage,
  prepareFront,
  type Refusal,
  treeOf,
} from './front.ts'
import { type Before, blankPage, joinedHead, laterPackages, standAfter, standsPast, toldTwoWays } from './documents.ts'
import { HostFailure, handoverOf } from './compile/paper.ts'
import type { Compiled, CompileRequest } from './compile/live.ts'
import { classesOf } from './instrument/instrument.ts'
import type { Instrument } from './instrument.ts'
import { type DestPoint, destinationsOf, destKeysOf } from './locate/dests.ts'
import { type Located, type LocateOptions, locate } from './locate/locate.ts'
import { isMemoryError } from './memory.ts'
import { INSTRUMENT_OBJECTS, PrepareRefusal, type OriginalFacts, type StoredInstrument, short } from './plan.ts'
import { type PdfJs, type ReadPage, type Recovered, readPdf } from './read.ts'
import { type AlignFacts, alignReader, type PdfLib } from './remove.ts'
import { concat } from './section.ts'
import { type AddOn, type WrapPageA, wrap, wrapPageOf } from './wrap/wrap.ts'

export interface PrepareDeps {
  pdfjs: PdfJs
  /** PDF.js's document options (cMaps, standard fonts, its worker) */
  pdfOptions?: Record<string, unknown>
  PL: PdfLib
  deflate: (b: Uint8Array) => Uint8Array
  /** bytes inflated, no more than `limit` + 1 of them (the remover's and the wrap's); a failed allocation thrown as it came
   *  (memory.ts isMemoryError), never read again another way: the back half lets it through as the paper's */
  inflate: (b: Uint8Array, limit: number) => Uint8Array
  paper: { id: string; version: number }
  /** the prepare's identity: the digest of the engine build, the source, A and the TeX tree */
  made: string
  /** a clock for the tally (none: no times) */
  now?: () => number
  /** what the front half reads of an ink unit's pieces (its elements' classes: the instrument adapter's classesOf), for the units
   *  locate makes on A; none: their elements carry the kinds alone */
  classesOf?: LocateOptions['classesOf']
  /** keep what is read (the lab's proofs and reviews): A's pages in the tally's `pagesA`, and the instrument's ink. Not kept (the
   *  box), each is let go once located: A's raw pages as locate's ink step reads them, A's Doc and B's (the instrument's `ink`,
   *  its pages emptied, and its owners) once locate has ended, so that the wrap and the bundle run without them */
  keep?: boolean
  /** the paper's documents before this one (documents.ts): the pages they stand on are blank to it, and what it makes is numbered
   *  and told after theirs */
  before?: Before
}

export type Tally = {
  kind: 'tally'
  /** each step's time; `dests` A's destinations resolved (locate/dests.ts), between the read and the alignment */
  ms: Record<'read' | 'dests' | 'align' | 'locate' | 'wrap' | 'bundle', number>
  pages: number
  located: Located['stats']
  wrap: { refused?: string; pagesRefused: number; groups: number }
  /** what PDF.js recovered from while B and A were read (the head's `recovered`); none where nothing was */
  recovered?: NonNullable<Head['recovered']>
  /** the intermediate results, for the lab's dumps and proofs (the box drops them); A's pages only where they were kept */
  mapping: Mapping
  /** every destination of A's links as resolved on A (locate/dests.ts), by its key: the lab's measure of where each lands */
  dests: ReadonlyMap<string, DestPoint | null>
  locatedAll: Located
  addOn: AddOn | { refused: string; why: string }
  pagesA?: ReadPage<AlignFacts>[]
}

/** arXiv's PDF read as the back half reads it: its pages as locate and the wrap take them (a lab's proofs read them again so, where
 *  prepareBack did not keep them); `rawGlyphs` false, each page's raw glyphs let go once its Doc page is made (prepareBack's,
 *  where it keeps nothing: locate and the wrap read the Doc's glyphs) */
export function readArxiv(
  pdfjs: PdfJs,
  original: Uint8Array,
  options: Record<string, unknown> = {},
  rawGlyphs = true,
): Promise<{ doc: Doc; pages: ReadPage<AlignFacts>[]; info: Record<string, unknown> | null; recovered: Recovered }> {
  return readPdf(pdfjs, original, {
    options,
    rawGlyphs,
    turned: true,
    // (every path's lines: the figure texts locate makes on A read a figure's lines where B's pictures and forms say it is one)
    shapesAll: true,
    // (its images: one painted after a figure's text covers it where every sample paints, as on the page a reader is shown)
    images: true,
    extra: (OPS) => alignReader(OPS),
    annotations: true,
    // (each font's own map: a glyph it gives no Unicode of is no reading of its text)
    mapped: true,
  })
}

export async function* prepareBack(
  ins: Instrument,
  original: Uint8Array,
  deps: PrepareDeps,
): AsyncGenerator<BundleObject | Tally> {
  const now = deps.now ?? (() => 0)
  const t0 = now()
  const { before } = deps
  if (before) standAfter(ins, before.pages)
  // (read, align and locate in a function of their own, whose frame ends with them: what they read is let go there, unless kept,
  // and nothing of the wrap's or the bundle's holds it. Nulled inside one running function, it would stay reachable)
  const p = await placedOf(ins, original, deps, now)
  const { located, mapping, times } = p
  // (a paper none of whose pages holds a unit of the source placed on it: its compiled document is not the one arXiv's PDF shows
  // (a package of two documents no file includes, our compile the one whose path comes first, a template), every unit of it a
  // content difference, and what a reader would get is every page's text read from its ink with no TeX behind it. Refused as a
  // paper with no source, as front.ts refuses one whose TeX sets no text of its own: decided here, where the placement is known,
  // before any object of the bundle is made (PDF-READER §19.12))
  if (!placesSourceUnit(ins, located))
    throw new PrepareRefusal(
      'no-source',
      "no unit of the source is placed on any page of arXiv's PDF: the document compiled is not the one arXiv's PDF shows",
    )
  // (a later document's section follows those before it: the add-on so far stays as it is)
  const addOn = await wrap(before ? concat([original, before.addOn]) : original, located, p.wrapPages, deps)
  const t4 = now()
  // (what PDF.js recovered from while it read B (the instrument's) and A: the head states it)
  const recovered: NonNullable<Head['recovered']> = []
  for (const [doc, r] of [
    ['B', ins.recovered],
    ['A', p.recovered],
  ] as const)
    for (const [site, n, first] of r ?? []) recovered.push([doc, site, n, first])
  for (const x of bundle({
    ins,
    located,
    addOn,
    original,
    paper: { ...deps.paper, pages: p.pages },
    made: deps.made,
    ...(recovered.length ? { recovered } : {}),
    before: before?.told,
  }))
    yield x
  const t5 = now()
  yield {
    kind: 'tally',
    ms: {
      read: times.t1 - t0,
      dests: times.t1d - times.t1,
      align: times.t2 - times.t1d,
      locate: times.t3 - times.t2,
      wrap: t4 - times.t3,
      bundle: t5 - t4,
    },
    pages: p.pages,
    located: located.stats,
    wrap:
      'refused' in addOn
        ? { refused: addOn.refused, pagesRefused: 0, groups: 0 }
        : { pagesRefused: [...addOn.pages.values()].filter((x) => !x.ok).length, groups: addOn.groups.size },
    ...(recovered.length ? { recovered } : {}),
    mapping,
    dests: p.dests,
    locatedAll: located,
    addOn,
    ...(p.pagesA ? { pagesA: p.pagesA } : {}),
  }
}

/** whether a unit of the source is placed on a page of arXiv's PDF: a member located of one of the instrument's units, no babel
 *  name's occurrence (a word TeX generates, which says nothing of whose document a page is) */
const placesSourceUnit = (ins: Instrument, located: Located): boolean =>
  located.members.some((m) => m.located && m.unit >= 0 && m.unit < ins.units.length && m.name === undefined)

/** arXiv's PDF read once (read.ts) and B's ownership carried onto it (align, locate); what the wrap and the bundle read of it (each
 *  page's wrap facts, the page count), and, kept, its pages. Unless kept, its raw pages are locate's (taken: each let go as its
 *  ink step has read it), and its Doc and the instrument's ink end with this function (B's pages emptied, and its owners) */
async function placedOf(
  ins: Instrument,
  original: Uint8Array,
  deps: PrepareDeps,
  now: () => number,
): Promise<{
  located: Located
  mapping: Mapping
  dests: ReadonlyMap<string, DestPoint | null>
  wrapPages: (WrapPageA | null)[]
  pages: number
  pagesA: ReadPage<AlignFacts>[] | null
  recovered: Recovered
  times: { t1: number; t1d: number; t2: number; t3: number }
}> {
  const keep = deps.keep === true
  // (A's raw glyphs let go page by page unless kept: locate and the wrap read the Doc's; the lab's proofs and reviews read raw ones)
  const read = await readArxiv(deps.pdfjs, original, deps.pdfOptions, keep)
  const t1 = now()
  // (every destination A's links name, resolved on A once (locate/dests.ts): where each lands is locate's last phase)
  const dests = await destinationsOf(
    deps.pdfjs,
    original,
    destKeysOf(read.pages.map((p) => p.annotations)),
    deps.pdfOptions,
  )
  const t1d = now()
  for (const [i, pg] of read.pages.slice(0, deps.before?.pages ?? 0).entries()) {
    read.doc.pages[i] = blankPage(read.doc.pages[i]!)
    pg.raw = null
    pg.annotations = null
  }
  const owners = new Int32Array(ins.ink.pages.reduce((n, p) => n + p.glyphs.length, 0)).fill(-1)
  let o = 0
  ins.ink.pages.forEach((pg, p) => {
    const ow = ins.glyphs[p]
    for (let j = 0; j < pg.glyphs.length; j++) owners[o + j] = ow ? (ow.unit[j] as number) : -1
    o += pg.glyphs.length
  })
  const mapping = align(ins.ink, read.doc, { owners })
  const t2 = now()
  // (what the wrap reads of A's pages, made before locate takes them: each glyph's (n, k), its boxes' kinds, its facts)
  const wrapPages = read.pages.map(wrapPageOf)
  // (A's pages as pageInk read them: given to locate, which makes the ink units, kept blocks and figure texts there (ink.ts), and,
  // unless they are kept, takes them: nothing else holds them then)
  const raws = read.pages.map((pg) => pg.raw)
  if (!keep) for (const pg of read.pages) pg.raw = null
  const located = locate(ins, read.doc, mapping, {
    annotations: read.pages.map((p) => p.annotations),
    pages: raws,
    take: !keep,
    classesOf: deps.classesOf,
    dests,
    ...(deps.before ? { membersBefore: deps.before.members } : {}),
    ...(deps.now ? { now: deps.now } : {}),
  })
  const t3 = now()
  // (B's ink and its owners: read by align and locate alone; the bundle reads the instrument's units and TeX's statements)
  if (!keep) {
    ins.ink.pages.length = 0
    ins.glyphs.length = 0
    ins.boxes.length = 0
    if (ins.turned) ins.turned.length = 0
  }
  return {
    located,
    mapping,
    dests,
    wrapPages,
    pages: read.doc.pages.length,
    pagesA: keep ? read.pages : null,
    recovered: read.recovered,
    times: { t1, t1d, t2, t3 },
  }
}

/** the most pages arXiv's PDF may have: a paper past it is refused `too-large` as soon as its page count is read, before its
 *  tree is decided and before anything is compiled, nothing of it made. A budget, unmeasured: the value the engine's first
 *  layout reader held a document's pages to, kept as it was; nothing states why 10,000. The head of a paper of this many pages,
 *  two numbered headings on each and its titles' texts as many as their room holds, is within its bound (format's BOUNDS.head;
 *  tests/head-bound.test.ts); one with a great many headings or link targets besides is not held to it here */
export const PAGES_MAX = 10_000

/** what a prepare is handed, once: the source's files, A and, where a compile of the same original made them, the instrument's
 *  five objects (TeX does not run then) */
export interface PrepareInputs {
  files: Map<string, Uint8Array>
  original: Uint8Array
  stored: StoredInstrument | null
}

/** what the host gives a prepare: the paper, the TeX tree it runs and the ones it serves, the prepare's identity, the TeX
 *  engines it runs, PDF.js with the options every document is opened with, zlib and pdf-lib; and where what is made goes */
export interface PrepareHost extends Pick<PrepareDeps, 'PL' | 'deflate' | 'inflate' | 'paper' | 'made' | 'keep'> {
  /** the TeX tree this host compiles on (its year), the ones a host serves, and the one a paper that names none is compiled on;
   *  `tried`, the served trees TeX refused this paper's own source on earlier in this prepare, in order (the host's hand-over):
   *  a paper decided on one of them is compiled on this host's tree, and TeX's refusal here names them before it */
  tree: { year: string; served: readonly string[]; fallback: string; tried?: readonly string[] }
  /** the TeX engines the host runs, as a paper names them (openPaper's meta.compiler) */
  engines: readonly string[]
  /** the host's bound on the files one compile is given back to carry ({ count, bytes }: its one answer's), which the marked
   *  compile's pass loop holds what it carries to (compiled.ts CompiledInput `filesBound`); none: no bound */
  filesBound?: { count: number; bytes: number } | null
  pdfjs: PreparePdfJs
  /** PDF.js's document options, every document read with them */
  documentOptions: Record<string, unknown>
  /** the source's files, handed once before the first compile, where the host compiles them elsewhere */
  handFiles?(files: ReadonlyMap<string, Uint8Array>): Promise<void>
  compile(q: CompileRequest): Promise<Compiled>
  stage(s: PrepareStage): void
  /** a Units object of the source's units, before any compile of the marks */
  units(bytes: Uint8Array): Promise<void>
  /** one of the instrument's five objects, where TeX made them */
  instrument(name: keyof StoredInstrument, bytes: Uint8Array): Promise<void>
  /** a bundle object, as the back half makes it */
  object(x: BundleObject): Promise<void>
  /** the add-on and the head the package's first document ends with by itself, before a later one is compiled: the host's to keep, and
   *  to give as the bundle's where the run does not live to its end */
  spare?(x: BundleObject): Promise<void>
  /** all that is left of a bundle of several documents, made, before any of it is handed out: where it is more than the host takes, the
   *  host ends the run here, with what it kept */
  rest?(left: readonly BundleObject[]): void
  /** a record of what was decided or measured (the tree, the bibliography, the stored instrument, the timings): read for the
   *  log alone */
  note(name: string, data: unknown): void
  now(): number
}

/** a prepare's end: the instrument and the back half's tally where the bundle was made; else why not, with the served tree to
 *  hand the paper to where TeX could not make it here (`handover`, paper.ts handoverOf over the served trees not yet
 *  tried); else the tree the paper is compiled on where it is not the host's (nothing compiled) */
export type PrepareEnd =
  | { ok: true; instrument: Instrument; tally: Tally }
  | ({ ok: false; handover?: string } & Refusal)
  | { wrongTree: string }

/** what the front half hands the back half: the instrument and A, the only two things the back half reads; and, where the document
 *  compiled is fewer pages than A and the host keeps its end (`spare`), the package's later documents (documents.ts; its list is
 *  read as the first is asked for) and the front half over one, of the pages of A left to it and those after it */
type Fronted = { instrument: Instrument; original: Uint8Array; later: Later | null }
type Files = PrepareInputs['files']
type Later = { packages: Iterable<Files>; front: (files: Files, pages: number) => ReturnType<FrontHalf> }

/**
 * The prepare: the inputs taken once (`take`), A read for what the front half asks of it, the tree decided (a paper of
 * another tree is answered with it, before any compile), the front half, then the back half, every object handed to the host
 * as it is made. A paper refused is its reason; nothing here throws past it but the host's own faults, its compile's as
 * paper.ts's HostFailure, whose `fault` says which. `take` hands the
 * inputs to the front half alone (frontOf): the source's files and what the front half makes beside the instrument (B among
 * its five objects) are reachable from its frame, which has ended when the back half runs, so that the back half's peak holds
 * A and the instrument alone (DESIGN §16, "What the back half holds"). Nulling a local of a running function would not do: a
 * frame's registers keep what it read. `front` is the package's own (a test hands another to watch the frames)
 */
export async function prepare(
  take: () => PrepareInputs | Refusal,
  host: PrepareHost,
  front: FrontHalf = prepareFront,
): Promise<PrepareEnd> {
  const t0 = host.now()
  const ms: Record<string, number> = {}
  const lap = (k: string) => {
    ms[k] = host.now() - t0
  }
  try {
    const fronted = await frontOf(take, host, front, lap)
    if (!('instrument' in fronted)) return fronted
    const tally = await backOf(fronted, host, lap)
    host.note('timings', {
      ms,
      back: Object.fromEntries(Object.entries(tally.ms).map(([k, v]) => [k, Math.round(v)])),
      pages: tally.pages,
      located: tally.located,
      wrap: tally.wrap,
    })
    return { ok: true, instrument: fronted.instrument, tally }
  } catch (e) {
    if (e instanceof PrepareRefusal) return { ok: false, why: e.why, detail: short(e) }
    if (isMemoryError(e)) return { ok: false, why: 'too-large', detail: `an allocation failed: ${short(e)}` }
    throw e
  }
}

/** the inputs taken, A read, the tree decided, the front half run and the instrument's objects handed out: the paper's end
 *  where it ends here, else the instrument and A */
async function frontOf(
  take: () => PrepareInputs | Refusal,
  host: PrepareHost,
  front: FrontHalf,
  lap: (k: string) => void,
): Promise<Exclude<PrepareEnd, { ok: true }> | Fronted> {
  const input = take()
  if (!('files' in input)) return { ok: false, why: input.why, detail: input.detail }
  const files = input.files
  lap('unpack')
  let facts: OriginalFacts
  try {
    facts = await originalFactsOf(input.original, host)
  } catch (e) {
    if (isMemoryError(e)) throw e
    return { ok: false, why: 'corrupt', detail: `arXiv's PDF cannot be read: ${short(e)}` }
  }
  // (the page bound, at the first point the page count is known: a paper past it is refused before its tree, so that no host
  // of another tree takes it up only to refuse it, and before the source's files are handed to any compile)
  if (facts.pages > PAGES_MAX)
    return { ok: false, why: 'too-large', detail: `arXiv's PDF has ${facts.pages} pages, past ${PAGES_MAX}` }
  lap('original')
  // ---- the tree, once: the paper's own declaration, else arXiv's banner, else the default
  const tree = treeOf({ files, banner: facts.banner, served: host.tree.served, fallback: host.tree.fallback })
  // (a paper decided on a tree TeX refused its own source on, earlier in this prepare: the host's hand-over, compiled here)
  const tried = host.tree.tried ?? []
  host.note('tree', { ...tree, ...(tried.length ? { tried } : {}) })
  if (tree.tree !== host.tree.year && !tried.includes(tree.tree)) return { wrongTree: tree.tree }

  // ---- the front half: the units first, the instrument when TeX ran (the files handed to the host at the first compile)
  let handed = false
  const compile = async (q: CompileRequest): Promise<Compiled> => {
    if (!handed) {
      handed = true
      await host.handFiles?.(files)
      lap('tree')
    }
    return host.compile(q)
  }
  let sentUnits = false
  const asked = {
    tree: host.tree.year,
    compile,
    note: (n: string, d: unknown) => host.note(n, d),
    engines: host.engines,
    pdfjs: host.pdfjs,
    documentOptions: host.documentOptions,
    filesBound: host.filesBound ?? null,
    ...(tried.length ? { tried } : {}),
  }
  const r = await front({
    ...asked,
    files,
    original: facts,
    stored: input.stored,
    units: async (objects) => {
      for (const b of objects) await host.units(b)
      sentUnits = true
      lap('units')
    },
    stage: (s) => host.stage(s),
  })
  if (!r.ok) {
    // (TeX could not make the paper here: the served tree it is handed to next, of those not yet tried; the
    // verdict itself stays here. On the hand-over's run this tree is the one left: none)
    const to = handoverOf(r.own, {
      declared: tree.declared,
      served: host.tree.served.filter((y) => !tried.includes(y)),
    })
    return { ok: false, why: r.why, detail: r.detail, ...(to ? { handover: to } : {}) }
  }
  if (!sentUnits) throw new Error('the front half sent no units')
  lap('front')
  // (the instrument's five objects where TeX ran, in a run that was given none. A host that gives a prepare stored ones keeps
  // what it stored under their key and takes no other in that run, even where the front half did not take them (a plan it
  // cannot read, another original's facts) and TeX ran again: handed out there, they would end the run as the host's fault)
  if (r.made && !input.stored) for (const name of INSTRUMENT_OBJECTS) await host.instrument(name, r.made[name])
  const more = host.spare && r.instrument.ink.pages.length < facts.pages
  const later: Later = {
    packages: laterPackages(files),
    front: (files, pages) =>
      front({ ...asked, files, original: { ...facts, pages }, stored: null, units: async () => {}, stage: () => {} }),
  }
  return { instrument: r.instrument, original: input.original, later: more ? later : null }
}

/** the back half as it is, every object handed out as it is made; given the front half's own reading of an ink unit's pieces
 *  (instrument/instrument.ts classesOf: each element's class) */
async function backOf(
  { instrument, original, later }: Fronted,
  host: PrepareHost,
  lap: (k: string) => void,
): Promise<Tally> {
  host.stage('laying-out')
  let first = true
  let tally: Tally | null = null
  const pages = instrument.ink.pages.length
  const deps: PrepareDeps = {
    pdfjs: host.pdfjs,
    pdfOptions: host.documentOptions,
    PL: host.PL,
    deflate: host.deflate,
    inflate: host.inflate,
    paper: host.paper,
    made: host.made,
    now: () => host.now(),
    classesOf,
    ...(host.keep ? { keep: true } : {}),
  }
  const last: BundleObject[] = []
  for await (const x of prepareBack(instrument, original, deps)) {
    if (x.kind === 'tally') {
      tally = x
      continue
    }
    if (first) {
      first = false
      lap('laid')
      host.stage('bundle')
    }
    // (the add-on and the head are the whole paper's, its later documents' too: told last)
    if (x.kind === 'addon' || x.kind === 'head') last.push(x)
    else await host.object(x)
  }
  if (!tally) throw new Error('the back half ended with no tally')
  const all = later ? await withLater(last, tally, pages, later, original, deps, host) : last
  for (const x of all) await host.object(x)
  lap('bundle')
  return tally
}

/** the objects a paper ends with: what its later documents tell, then the add-on and the head of them all, where every one of them is
 *  made and together they are arXiv's pages; else the first's own, `alone`, nothing of the others told. A later document's own
 *  failure (refused, or stopped by a limit on one compile) is so never the paper's; the host's is, and is thrown as it is */
async function withLater(
  alone: BundleObject[],
  first: Tally,
  own: number,
  later: Later,
  original: Uint8Array,
  deps: PrepareDeps,
  host: PrepareHost,
): Promise<BundleObject[]> {
  for (const x of alone) await host.spare?.(x)
  let [addOn, head] = alone
  let located = first.locatedAll
  let pages = own
  const told: BundleObject[] = []
  const refuse = (message: string) => {
    throw new PrepareRefusal('cannot-typeset', message)
  }
  try {
    for (const files of later.packages) {
      if (addOn?.kind !== 'addon' || head?.kind !== 'head') return refuse('no page of the documents before is wrapped')
      if (located.members.some((m) => standsPast(m, pages))) return refuse('a page is two documents')
      // (their members counted and let go: no later document reads them)
      const before = { pages, members: located.members.splice(0).length, addOn: addOn.bytes, told: head.told }
      const r = await later.front(files, first.pages - pages)
      if (!r.ok) throw new PrepareRefusal(r.why, r.detail)
      pages += r.instrument.ink.pages.length
      for await (const x of prepareBack(r.instrument, original, { ...deps, before })) {
        if (x.kind === 'tally') located = x.locatedAll
        else if (x.kind === 'addon') {
          const bytes = concat([addOn.bytes, x.bytes])
          addOn = { ...x, bytes, digest: sha256Hex(bytes) }
        } else if (x.kind === 'head') {
          if (!x.head.addOn) return refuse('no page of a later document is wrapped')
          if (toldTwoWays(head.told, x.told)) return refuse('a unit is another in a document before')
          const whole = joinedHead(head.head, x.head, { digest: addOn.digest, bytes: addOn.bytes.length })
          // (a unit stays as it was first told: what its later places are read against)
          head = { ...x, ...write('head', whole), head: whole, told: new Map([...x.told, ...head.told]) }
        } else told.push(x)
      }
    }
    if (!told.length) return alone
    told.push(addOn!, head!)
    host.rest?.(told)
    host.note('later-documents', { pages })
    return told
  } catch (e) {
    if (!(e instanceof PrepareRefusal || (e instanceof HostFailure && e.fault.why === 'limit'))) throw e
    host.note('later-documents', { refused: e instanceof PrepareRefusal ? e.why : 'limit' })
    return alone
  }
}
