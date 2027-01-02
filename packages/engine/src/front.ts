// The prepare's front half (DESIGN §16, "The prepare's two halves"), which the package's one entry (prepare.ts `prepare`) runs
// before the back half: the paper opened, its bibliography made where TeX must make it, the source's units handed out before
// any compile of the marks, the marked compile with its final pass (B), and the instrument stated over B
// (instrument/instrument.ts instrumentOf), a paper in which TeX sets no text of its own refused `no-source` there; or, given the
// instrument's five stored objects of a compile of the same original,
// the instrument made again from them with no TeX. With what it is given: arXiv's PDF's facts (originalFactsOf) and the TeX
// tree (treeOf). What decides the five objects a prepare stores is compiled.ts's compiledOf (the paper opened, a stored
// instrument taken or not, the bibliography, the marked compile with every argument it is given) and plan.ts's (the plan
// written and read back): a host that keys the stored instrument by the code its compile side runs names them there, never
// prepareFront, whose readers of what is stored (instrumentOf, the units, which compiledOf is handed as a function) stay out
// of the key. The orchestration of the two halves is prepare.ts's.
import { BOUNDS, type PrepareStage as FormatStage, type Unit, unitId, write } from '@readarxiv/format'
import { compiledOf } from './compiled.ts'
import type { OwnVerdict } from './compile/paper.ts'
import { analyze } from './source/paper-meta.ts'
import { bundleUnitsOf } from './instrument/units.ts'
import type { Compiled, CompileRequest, Paper } from './compile/live.ts'
import { contentOf, elementKindOf, entryOf, instrumentOf, unitFactsOf } from './instrument/instrument.ts'
import { creationEpochOf, type PdfLike } from './compile/base.ts'
import { inMemory } from './source/latex-front.ts'
import { texLiveOfPdf } from './compile/guard.ts'
import type { Instrument } from './instrument.ts'
import { bySentence } from './locate/words.ts'
import { setsTextOfItsOwn } from './align/align.ts'
import type { OriginalFacts, PrepareWhy, StoredInstrument } from './plan.ts'
import type { PdfDocument, PdfJs } from './read.ts'

/** a paper refused, with the reason and a line of detail */
export interface Refusal {
  why: PrepareWhy
  detail: string
}
/** the stages a prepare tells, in their order (`@readarxiv/format`'s PREPARE_STAGES past the source's fetch) */
export type PrepareStage = Exclude<FormatStage, 'fetching'>

/** PDF.js as a prepare reads every document with it: A and B as the back half reads them (read.ts), and what the front half
 *  asks of A (its facts) */
export interface PreparePdfJs extends PdfJs {
  getDocument(src: Record<string, unknown>): { promise: Promise<PdfDocument & PdfLike>; destroy(): Promise<void> }
}

/** what the front half is given */
export interface FrontInput {
  files: Map<string, Uint8Array>
  /** the TeX tree the paper is compiled on (its year) */
  tree: string
  original: OriginalFacts
  compile(q: CompileRequest): Promise<Compiled>
  stored: StoredInstrument | null
  /** the source's units as Units objects, before any compile of the marks */
  units(objects: Uint8Array[]): Promise<void>
  stage(s: PrepareStage): void
  note(name: string, data: unknown): void
  engines: readonly string[]
  pdfjs: PreparePdfJs
  documentOptions: Record<string, unknown>
  /** the host's bound on the files one compile is given back to carry (compiled.ts CompiledInput `filesBound`) */
  filesBound?: { count: number; bytes: number } | null
  /** the served trees TeX refused the paper's own source on earlier in this prepare (compiled.ts CompiledInput `tried`) */
  tried?: readonly string[]
}
/** the front half's end: the instrument, with its five objects where TeX made them; or why there is none, with the marked
 *  original's verdict where its refusal names one (compiled.ts CompiledResult `own`) */
export type FrontResult =
  | { ok: true; instrument: Instrument; made: StoredInstrument | null }
  | ({ ok: false; own?: OwnVerdict } & Refusal)
export type FrontHalf = (input: FrontInput) => Promise<FrontResult>

/** what arXiv's PDF says (its page count, its day, its banner's year), read once from one document of the host's options */
export async function originalFactsOf(
  original: Uint8Array,
  host: { pdfjs: PreparePdfJs; documentOptions: Record<string, unknown> },
): Promise<OriginalFacts> {
  const task = host.pdfjs.getDocument({ ...host.documentOptions, data: original.slice() })
  try {
    const doc = await task.promise
    return { pages: doc.numPages, day: await creationEpochOf(doc), banner: await texLiveOfPdf(doc) }
  } finally {
    await task.destroy().catch(() => {})
  }
}

/** the TeX tree a paper is compiled on, decided once, before anything else: its own declaration (00README's
 *  texlive_version) where a host serves it, else the year arXiv's banner names where the paper declares none and a host
 *  serves it, else the default */
export interface TreeDecision {
  tree: string
  why: 'readme' | 'banner' | 'default'
  declared: string | null
}
export function treeOf(o: {
  files: Map<string, Uint8Array>
  banner: string | null
  served: readonly string[]
  fallback: string
}): TreeDecision {
  const v: unknown = analyze(inMemory(o.files)).tlVersion
  const declared = v === null || v === undefined ? null : String(v)
  if (declared !== null && o.served.includes(declared)) return { tree: declared, why: 'readme', declared }
  if (declared === null && o.banner !== null && o.served.includes(o.banner))
    return { tree: o.banner, why: 'banner', declared }
  return { tree: o.fallback, why: 'default', declared }
}

/** Units objects of `units` as the bundle cuts them (bundle.ts unitWindows: each window under the Units bound) */
export function unitsObjects(units: Unit[]): Uint8Array[] {
  const out: Uint8Array[] = []
  let cur: Unit[] = []
  let bytes = 32
  const cap = BOUNDS.units.bytes - 4096
  for (const u of units) {
    const n = JSON.stringify(u).length * 3
    if (cur.length && bytes + n > cap) {
      out.push(write('units', { format: 1, units: cur }).bytes)
      cur = []
      bytes = 32
    }
    cur.push(u)
    bytes += n
  }
  if (cur.length) out.push(write('units', { format: 1, units: cur }).bytes)
  return out
}

/** the paper's source units and its names as the instrument makes them (instrumentOf's first two loops: the
 *  same content, the same id, kept by its own unitFactsOf), each once, before any compile of the marks: what a translator
 *  reads first. Each states what the bundle's unit will state of it and the source tells already, so that what is asked of a
 *  translator on these is what is asked on the bundle's units: an element's kind (elementKindOf: a tie a space, a forced break
 *  a break), `sentences` where the bundle lights it by sentence (bundle.ts: `!kept && bySentence(kind, figure)`; a source
 *  unit is no figure's text), and `entry` for a bibliography's entry (instrument.ts entryOf: the tags wire cuts it at its
 *  blocks, its twin's wire). A reference's name is the marked compile's (readRefNames over its log) and a command's element's
 *  `text` arXiv's page's (bundle.ts statedOf): neither can be told here */
export function sourceUnitsOf(paper: Paper): Unit[] {
  const units = paper.units
  const bundle = bundleUnitsOf(paper)
  const facts = unitFactsOf(paper)
  const ids: string[] = []
  const out: Unit[] = []
  const seen = new Set<string>()
  const add = (u: Unit) => {
    if (!seen.has(u.id)) {
      seen.add(u.id)
      out.push(u)
    }
  }
  units.forEach((u, i) => {
    // (a heading whose words are TeX's to print, `printed`: its one text is the source's until the compile, no words to send)
    if (u.printed) return
    const content = contentOf(u.pieces, {
      kindOf: elementKindOf,
      idOfNested: (x) => ids[units.indexOf(x)] ?? null,
    })
    const id = unitId(u.kind, content)
    ids[i] = id
    const kept = facts.kept.has(i)
    add({
      id,
      kind: u.kind,
      content,
      ...(u.depth !== undefined && Number.isInteger(u.depth) ? { depth: u.depth } : {}),
      ...(!kept && bySentence(u.kind) ? { sentences: true as const } : {}),
      ...(kept ? { kept: true as const } : {}),
      // (a bibliography's entry, cut at its blocks on the tags wire, as the instrument states its twin: entryOf)
      ...(entryOf(u) ? { entry: true as const } : {}),
      // (the block its source ties a note to, as the bundle's unit states it: source/latex-front.ts tieNotes)
      ...(u.of ? { of: u.of } : {}),
    })
  })
  // (the paper's names, after its source's units: each a unit of one text piece)
  for (let i = units.length; i < bundle.length; i++) {
    const b = bundle[i]
    if (!b) continue
    const content = contentOf(b[5].flatMap((p) => (p[0] === 0 ? [{ t: 'text', s: p[1] }] : [])))
    add({ id: unitId(b[0], content), kind: b[0], content })
  }
  return out
}

/** The front half: the paper opened, its bibliography made where TeX must make it (or the .bbl the plan kept), the source's
 *  units handed out, the marked compile and its final pass (B) with arXiv's day and page count, and the instrument stated over
 *  B, with its five objects where TeX made them. A stored instrument is taken only for the original it was made with: the
 *  facts of A the marked compile read (its page count, its day, its banner) the same, else the paper is compiled anew */
export async function prepareFront(input: FrontInput): Promise<FrontResult> {
  const c = await compiledOf({
    files: input.files,
    original: input.original,
    stored: input.stored,
    compile: input.compile,
    engines: input.engines,
    stage: (s) => input.stage(s),
    note: (n, d) => input.note(n, d),
    units: (paper) => input.units(unitsObjects(sourceUnitsOf(paper))),
    filesBound: input.filesBound ?? null,
    tried: input.tried ?? null,
  })
  if (!c.ok) return c
  const { paper, finalPdf, log, options, made, probeLog } = c
  input.stage('units')
  // (the mark probe's log, the compile's or the stored one's, handed to its readers in the instrument: `probeLog`)
  const given = {
    paper,
    finalPdf,
    options,
    log,
    ...(probeLog !== null ? { probeLog } : {}),
    pdfjs: input.pdfjs,
    documentOptions: input.documentOptions,
    made: { compiler: paper.meta.compiler ?? 'pdflatex', tree: input.tree, front: 'today' },
  }
  const r = await instrumentOf(given)
  // (the PDF handed on, counted itself: the marked compile's test reads the log's count, which a log may lack. A package of several
  // documents holds ours among arXiv's pages)
  const pages = r.instrument.ink.pages.length,
    N = input.original.pages
  if (pages > N || (pages < N && (paper.meta.toplevels ?? 1) <= 1))
    return { ok: false, why: 'cannot-typeset', detail: `our compile's PDF has ${pages} pages, arXiv's ${N}` }
  // (a paper in which TeX sets no text of its own: the source reader states no unit, and no body or float TeX shipped holds a
  // glyph but a graphic it included (align.ts setsTextOfItsOwn), a "source" that wraps the pages of the authors' PDF. What the back half
  // would make of it is the figure reading's reading of pages of prose, which cannot state their paragraphs, formulas and
  // citations: refused as a paper with no source, its instrument not handed out (PDF-READER §19.12))
  if (!paper.units.length && !setsTextOfItsOwn(r.instrument))
    return {
      ok: false,
      why: 'no-source',
      detail:
        'TeX sets no text of its own: the source states no unit, and its pages hold nothing but graphics it includes',
    }
  return { ok: true, instrument: r.instrument, made }
}
