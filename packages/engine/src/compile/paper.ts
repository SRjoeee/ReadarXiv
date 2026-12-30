// A paper's layout marks in one call: what the instrument (instrument/instrument.ts) reads from the marked original, made
// by one implementation for every host, the server's and the extension's.
//
// The order, and why:
//   1. the mark probe (live.ts probeFiles `marks`), compiled in one pass: its log holds the paper's own switch (TeX's
//      answers to the mark probe, readMarkProbe), the macros that set no ink (readInkProbe), the text the others and the
//      units' leads set (readInkTexts), whether each babel name's own text holds a lowercase letter (readNameProbe) and the paper's
//      \lineskip and \lineskiplimit (readSkipProbe). Read from its log alone: the probe has no
//      body and so no pages,
//      and a compiler need not call that a success
//   2. the marked original (live.ts originalFiles with `lines` and the layout marks of every class), marked with those
//      answers, compiled in full: its marks are where each marked piece stands, so it must be marked as the instrument will
//      read it (its files carry the switch). With `converge` (Q1, the pass loop: convergeThenMark
//      below), one pass at a time, the first a draft and every later one the final pass's files in full, until a pass writes
//      back the files it was given: that pass is the marks' PDF and log and the base page at once
//   3. its PDF opened by the caller, and read once (instrumentOf) with the compile's last pass's log, the paper's
//      units and PDF.js's operator codes (markedOfPaper stops before it: the marked original and what reads it, for a host
//      that reads it elsewhere, the page pass a page at a time), so that each marked piece's own ink is read from its operator lists: the marks
//      in memory (the instrument takes them as they are: no file is written and read back) and the unit marks the left is
//      anchored by (their words read from the same pages)
// The compile and the opening are the caller's (a native TeX Live and PDF.js in Node, the TeX page and a worker in a
// browser), so that this imports neither PDF.js nor a `node:*` module.
import { jobName, lastTexLog, latin1, latin1Bytes, normalizePath, texText } from '../source/latex-front.ts'
import {
  askPlan,
  completeLog,
  DRAFT_OPTION,
  markedPreamble,
  NO_DRIVER_GROUP,
  openPaper,
  originalFiles,
  probeFiles,
  ranThrough,
  reducedFiles,
  stoppedShort,
} from './live.ts'
import { bundleUnitsOf } from '../instrument/units.ts'
import { isMemoryError } from '../memory.ts'
import {
  auxUnits,
  contextUnits,
  copiesOutOfPlace,
  cutCopyUnits,
  engineUnknown,
  preambleUnits,
  errorCount,
  errorUnits,
  firstError,
  limitOf,
  ownErrors,
  pagesOfLog,
  reachedEnd,
  texLiveOf,
  texRan,
  unbalancedUnits,
  unmarkedFiles,
  whyText,
} from './guard.ts'
import { DRIVER_OUTPUT_MARK, driverLostInk, driverOutputGiven, driverOutputTruncated, markTextOf } from './base.ts'
import {
  completeCalled,
  inkSamples,
  carrySamples,
  readDisplayProbe,
  LAYOUT_CLASSES,
  mergeUses,
  probeSamples,
  readInkAnswers,
  readMarkProbe,
  readNameProbe,
  readSkipProbe,
  NAME_MARK_FILE,
  useAnswersOf,
  withoutAsks,
  withoutNameMarks,
} from '../marks/marks.ts'
import type { Complete, MarkClass, Switches, UseAnswers } from '../marks/marks.ts'
import type { NameKey } from '../marks/names.ts'
import type { Fsys } from '../source/latex-front.ts'
import type { AskPlan, Compiled, CompileRequest, Paper, Spans } from './live.ts'

// ---------------------------------------------------------------- the types of the marked compile
/** the host's limit a compile met, as a refusal names it (the web's `limit`, the TeX page's timeout, the budget's) */
export type RefusalLimit = string
/** the loop's record (convergeThenMark): its draft and full passes, whether one settled, why it fell back to a `rerun` request */
export interface ConvergeRecord {
  drafts: number
  marked: number
  settled: boolean
  fallback?: 'no-files' | 'draft-failed' | 'aux-jobs' | 'bib-missing' | 'files-bound' | 'pass-failed' | 'no-draft-line'
}
/** a check of the layout guard's that failed */
export type GuardCheck = 'preamble' | 'braces' | 'ran' | 'pages' | 'end' | 'aux' | 'text' | 'errors'
/** what the layout guard did (markedOfPaper `guard`): its compiles past the marked original's, the units left unmarked, the
 *  names marked or not, the checks that failed, its judgement where it made one */
export interface GuardRecord {
  extra: number
  unmarked: number[]
  names: boolean
  failed: GuardCheck[]
  judged?: string
  /** a marked request died and every marked request from it on was reduced (`reduce`, DESIGN §16's Q2) */
  reduced?: true
}
/** the unmarked original's verdict (ownVerdict): what a host's handover to another TeX Live tree is decided by. `long`, present
 *  only where true: it ran through with more pages than arXiv's, the base page asked */
export interface OwnVerdict {
  ran: boolean
  short: boolean
  long?: true
  limit: string | null
  tree: string | null
}
/** the final pass (finalPass): the base page, or why there is none */
export type FinalPass = { pdf: Uint8Array; log: string } | { refused: 'final'; why: string; limit?: RefusalLimit }
/** why a paper has no marked original */
export type MarkedRefusal = 'probe' | 'compile' | 'texlive' | 'engine' | 'marks'
/** why madeBibliography made no .bbl */
export type BibliographyKept =
  | 'shipped'
  | 'none'
  | 'biblatex'
  | 'bib-missing'
  | 'engine'
  | 'compile'
  | 'no-files'
  | 'aux-jobs'
  | 'biber'
  | 'no-bbl'
  | 'moved'
  | 'entries'
/** the host's compile, what it is asked of a paper's compiler and the compilers it runs */
type Host = {
  compile(req: CompileRequest): Promise<Compiled>
  compilerOf?: (() => Promise<string | null>) | null
  engines?: readonly string[] | null
}
/** markedOfPaper's options */
export interface MarkedCompileOptions {
  compile(req: CompileRequest): Promise<Compiled>
  /** the marked compile as the pass loop (DESIGN §16's Q1, convergeThenMark): its first settled full pass is B and the log. The
   *  prepare's (compiled.ts compiledOf); without it, the marked original is one `rerun` request */
  converge?: boolean
  /** a marked request that died (it did not run through, TeX ran, no host limit stopped it, its log states no error of TeX's)
   *  asked once more without the optional classes' points (Q2), every marked request from then on with them left out, the
   *  guard's record saying so (`reduced`). The prepare's (compiled.ts compiledOf); without it, a request that died stands */
  reduce?: boolean
  /** with `converge`: the files a compile of the paper before the marked one wrote (the bibliography's pass, madeBibliography
   *  `files`), carried into the loop's pass 1 as a pass's files are carried to the next (DESIGN §16, Q1's option (i):
   *  its aux and lists a pass less to settle where they hold the bibliography's); without `converge`, not read */
  carried?: ReadonlyMap<string, Uint8Array> | null
  /** the statements the marked compile makes where this asks (live.ts originalFiles `statements`,
   *  marks.ts STATEMENTS_TEX), in every marked request. The prepare's (compiled.ts compiledOf) */
  statements?: boolean
  /** with `converge`: the ink probe asks each of the paper's macros where the document first uses it, in the loop's first pass
   *  (a draft, never the settled pass: convergeThenMark), and what TeX answered there replaces the probe's answer for every
   *  later request, the marked files made again where it moved one (F15, PDF-READER §18.80). The prepare's
   *  (compiled.ts compiledOf); without `converge`, not read */
  asks?: boolean
  compileBudgetMs?: number | null
  filesBound?: { count: number; bytes: number } | null
  OPS?: Record<string, number>
  pages?: number | (() => number | null | Promise<number | null>) | null
  engines?: readonly string[] | null
  tried?: readonly string[] | null
  final?: boolean
  sourceDate?: number | (() => number | null | Promise<number | null>) | null
  textOf?: ((pdf: Uint8Array) => Promise<string[] | null>) | null
  compilerOf?: (() => Promise<string | null>) | null
}
/** what the marked original is read with (instrumentOf's `options`; the units and the operator codes aside): its engine, its
 *  classes, the probe's answers, the paper's complete macros */
export type MarkedOptions = {
  engine: string
  classes: readonly MarkClass[]
  switches: Switches
  inkless: string[]
  texts: [source: string, text: string][]
  decorated: [source: string, text: string][]
  names: Partial<Record<NameKey, 0 | 1>>
  lineskip: [lineskip: number, limit: number] | null
  complete: Complete | null
  apart: string[]
  /** the text each macro sets where the document uses it, TeX stating every glyph as itself (the loop's first pass's asks:
   *  marks.ts readAskTexts): what the reading states of an element whose ink nothing on the page bounds; absent, none */
  told?: [source: string, text: string][]
}
/** the marked original (markedOfPaper), or why there is none; each stage's time, the loop's and the guard's records; the mark
 *  probe's log its answers were read from (`probeLog`, the raw log a host stores beside the instrument) */
export type Marked =
  | {
      pdf: Uint8Array
      log: string
      options: MarkedOptions
      ms: Record<string, number>
      cm?: ConvergeRecord
      guard?: GuardRecord
      base?: FinalPass
      probeLog: string
    }
  | {
      refused: MarkedRefusal
      why?: string
      limit?: RefusalLimit
      own?: OwnVerdict
      ms: Record<string, number>
      cm?: ConvergeRecord
      guard?: GuardRecord
    }
/** a compile's evidence for the guard's checks (markedOfPaper's `evidence`), and an attempt's units and names */
type Evidence = {
  c: Compiled | null
  files: Map<string, Uint8Array> | null
  spans: Spans
  ran: boolean
  pages: number | null
  short: boolean
  long: boolean
  aux: Set<number>
  text: boolean
  textUnits: Set<number>
  errors: number
  unmarked?: Set<number>
  named?: boolean
}
/** the unmarked original's compile (markedOfPaper's `original`) */
type Attempt = Evidence & { unmarked: Set<number>; named: boolean }
type OwnCompile = {
  c: Compiled | null
  ran: boolean
  pages: number | null
  short: boolean
  long: boolean
  ended: boolean
  errors: number
  own: Set<string>
}

/** the layout guard's compiles past the marked original's, at most, the unmarked original's among them */
const GUARD_EXTRA = 2

/** the compilers of arXiv's routes a host may name for a paper (guard.ts compilerOfPdf): TeX Live's LaTeX formats on pdfTeX
 *  (latex, pdflatex), XeTeX (xelatex) and LuaTeX (lualatex), as its fmtutil.cnf names them */
const COMPILERS: ReadonlySet<string | null> = new Set(['latex', 'pdflatex', 'xelatex', 'lualatex'])
/** a package that names no compiler has one guessed from its files (paper-meta.ts analyze); arXiv's PDF says how it was made —
 *  compilerOfPdf, the host's `compilerOf` —, and that is the compiler of every compile and of the marks the probe is written
 *  with: the paper's meta is set to it before the first. Any failure of the host's but a failed allocation leaves the guess */
async function compilerAsked(paper: Paper, compilerOf: Host['compilerOf']): Promise<void> {
  if (!paper.meta?.compilerGuessed || typeof compilerOf !== 'function') return
  try {
    const said = await compilerOf()
    if (COMPILERS.has(said)) Object.assign(paper.meta, { compiler: said, compilerGuessed: false, compilerFrom: 'pdf' })
  } catch (e) {
    if (isMemoryError(e)) throw e
  }
}

/** why madeBibliography would make no .bbl of a paper before any compile (`shipped`, `none`, `biblatex`, `bib-missing`), or null:
 *  it asks its pass. For a host that orders its steps by it (the web's prepare decides the paper's tree before the pass, so that
 *  the .bbl is the tree's that compiles it) */
export function bibliographyKept(
  paper: Paper,
): Extract<BibliographyKept, 'shipped' | 'none' | 'biblatex' | 'bib-missing'> | null {
  if (paper.meta.bbl) return 'shipped'
  const named = paper.project.bibliography ?? []
  if (!named.length) return 'none'
  if (paper.meta.biblatex) return 'biblatex'
  if (named.some((n) => !paper.fsys.read(normalizePath(n.endsWith('.bib') ? n : `${n}.bib`)))) return 'bib-missing'
  return null
}
/** an entry's unit (source/latex-front.ts bibliography: one unit an entry) */
const ENTRY = 'reference'
/** the \\bibitem a .bbl BibTeX wrote holds: one at the start of each entry's first line, as every style writes it */
const bibitemsOf = (bytes: Uint8Array): number => (texText(bytes).match(/^[ \t]*\\bibitem(?![A-Za-z@])/gm) ?? []).length
const BIBITEM_LINE = /^[ \t]*\\bibitem(?![A-Za-z@])/m
/**
 * The bibliography BibTeX makes of a paper that ships none (PDF-READER §19.13: a .bbl the
 * compile makes is a shipped one): where the walk met \\bibliography{…} (the front end's `bibliography`), the package holds no
 * job's .bbl and loads no biblatex, and every .bib it names is the package's, one pass of the unmarked original (guard.ts
 * unmarkedFiles) as a draft, with the bibliography step (`bibtex`: BibTeX on the job's aux, as the loop's first pass asks it), its
 * files asked. Its `<job>.bbl`, a thebibliography, is the job's .bbl the paper is opened with again (live.ts openPaper): its
 * entries are units after every other (source/latex-front.ts entriesLast), and every compile after this one reads it as a shipped
 * one (`meta.bbl`: written back marked, no BibTeX run over it). The paper's other units must be the same with it and without:
 * every unit before the entries, and the paper's names after them, the bundle's byte for byte (bundleUnitsOf), else the paper
 * stays as it was. Gives { paper, made: { path, bytes }, ms } with the entries, else { kept, ms } with why there are none:
 * `shipped` (the package holds the job's .bbl), `none` (no \\bibliography), `biblatex` (biber's data is no text), `bib-missing`
 * (a .bib it names is not the package's: latexmk -norc runs no BibTeX then, and nor does the marked compile), `engine` (the
 * host runs no such compiler), `compile` (the pass did not run through, or the host threw), `no-files` (none returned),
 * `aux-jobs` (biblatex's jobs, more than one: bibStepOf), `biber` (the pass wrote a .bcf), `no-bbl` (no thebibliography, one of
 * no \\bibitem, or one arXiv's converter does not make), `moved` (another unit changed with it), `entries` (an entry the paper opened again reads past its end, over another \\bibitem: 2610.21770v1's entry whose \\href holds a URL's `%3F`, which the
 * front end read as a comment and TeX does not, ran over the 18 entries after it, and marked so their citations were undefined). `compilerOf`, as
 * markedOfPaper's: asked before the pass, and the paper opened again keeps what it said. `files`, beside the .bbl, every file the
 * pass wrote, which the marked compile's pass loop carries into its pass 1 (markedOfPaper `carried`). Never throws but a failed allocation
 */
export async function madeBibliography(
  paper: Paper,
  { compile, compilerOf = null, engines = null }: Host,
): Promise<
  | { paper: Paper; made: { path: string; bytes: Uint8Array }; files: Map<string, Uint8Array>; ms: number }
  | { kept: BibliographyKept; ms: number }
> {
  const t0 = performance.now()
  const done = <R extends object>(r: R) => ({ ...r, ms: Math.round(performance.now() - t0) })
  const { main } = paper.project,
    job = jobName(main)
  const before = bibliographyKept(paper)
  if (before) return done({ kept: before })
  await compilerAsked(paper, compilerOf)
  const engine = paper.meta.compiler!
  if (Array.isArray(engines) && !engines.includes(engine)) return done({ kept: 'engine' })
  let c: Compiled | null = null
  try {
    c = await compile({
      main,
      engine,
      rerun: false,
      bibtex: true,
      overrides: unmarkedFiles(paper),
      draft: true,
      files: true,
    })
  } catch (e) {
    if (isMemoryError(e)) throw e
  }
  if (!ranThrough(c)) return done({ kept: 'compile' })
  if (!c!.files) return done({ kept: 'no-files' })
  const step = bibStepOf(c!.files, main)
  if (step === 'aux-jobs') return done({ kept: 'aux-jobs' })
  if (bibMissing(c!.files, main, paper.fsys)) return done({ kept: 'bib-missing' })
  if (step === 'none') return done({ kept: 'no-bbl' })
  if (c!.files.has(`${job}.bcf`)) return done({ kept: 'biber' })
  const bytes = c!.files.get(`${job}.bbl`)
  if (!bytes || !/\\begin\s*\{thebibliography\}/.test(texText(bytes)) || !/\\bibitem(?![A-Za-z@])/.test(texText(bytes)))
    return done({ kept: 'no-bbl' })
  const path = `${job}.bbl`
  let again: Paper
  try {
    again = openPaper(
      new Map([...paper.fsys.list().map((p): [string, Uint8Array] => [p, paper.fsys.read(p)!]), [path, bytes]]),
    )
  } catch (e) {
    if (isMemoryError(e)) throw e
    return done({ kept: 'moved' })
  }
  // (the units before the entries and the names after them, the bundle's as they were; the entries every one of kind ENTRY)
  const was = bundleUnitsOf(paper),
    now = bundleUnitsOf(again),
    n = paper.units.length,
    k = again.units.length - n
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  if (
    k <= 0 ||
    !same(now.slice(0, n), was.slice(0, n)) ||
    !same(now.slice(n + k), was.slice(n)) ||
    !again.units.slice(n).every((u) => u.kind === ENTRY)
  )
    return done({ kept: 'moved' })
  if (
    paper.units.some(
      (u, i) => u.file !== again.units[i]!.file || u.start !== again.units[i]!.start || u.end !== again.units[i]!.end,
    )
  )
    return done({ kept: 'moved' })
  // (no entry the front end reads past its end: one that holds another \\bibitem BibTeX wrote, at a line's start, has taken the next
  // entries in, and marked so, their \\bibitem do not define their citations. An entry of no words — a web address and a year
  // alone, ACM's `\\bibinfo{booktitle}{\\emph{\\url{…}}}` — is no unit, and the others are the bibliography's all the same:
  // 2608.25210v2's four such kept its 64 entries English)
  const text = texText(bytes)
  if (
    k > bibitemsOf(bytes) ||
    again.units.slice(n).some((u) => u.file === path && BIBITEM_LINE.test(text.slice(u.start, u.end)))
  )
    return done({ kept: 'entries' })
  Object.assign(again.meta, {
    compiler: paper.meta.compiler,
    compilerGuessed: paper.meta.compilerGuessed,
    ...(paper.meta.compilerFrom ? { compilerFrom: paper.meta.compilerFrom } : {}),
  })
  return done({ paper: again, made: { path, bytes }, files: c!.files })
}

/**
 * A paper's marked original, the layout marks' stages 1 and 2 without the reading: the marked compile's PDF, its
 * last pass's log and the options instrumentOf reads it with (`engine`, `classes`, the probe's answers; the units and the
 * operator codes are the reader's), with each stage's time, or why there is none ({ refused, why }) with the times of the
 * stages that ran. The caller reads it (compiled.ts compiledOf, then front.ts instrumentOf). Never throws: a throw of the
 * guard's own skips its brace check, or after the compile takes the marked original unguarded (one that ran through with a
 * PDF, else the compile's refusal); a failed allocation goes on as itself.
 *
 * The marked original must be the paper (the layout guard, guard.ts; PDF-READER §19.6). Before its compile, the units
 * TeX's errors stand at where the mark probe read the main file's preamble as the marked original writes it are left unmarked
 * (live.ts markedPreamble, guard.ts preambleUnits: 'preamble', the probe then asked again over the paper's own preamble for its
 * answers), and a unit whose writing changes its file's brace balance outside comments and verbatim is (unbalancedUnits; our other
 * edits unbalancing a file: the name marks off). After it, every check must hold: it ran through (live.ts ranThrough); its
 * page count is arXiv's (`pages`, where the host gives it: a number, or a function asked once for it; with several toplevel
 * sources, `meta.toplevels`, at most arXiv's: the first file's pages are arXiv's first); it came to LaTeX's end of the document
 * (guard.ts reachedEnd), or the unmarked original does not come to it either (`ended`); no auxiliary file it wrote holds a
 * mark of ours where no text is set (auxUnits), unless TeX shows what it did with each (copiesOutOfPlace: the compile otherwise
 * the paper's, its log naming every destination set twice), and no file it wrote holds a class's verbatim copy of our source
 * cut inside a mark of ours (cutCopyUnits: cas-common's abstract, whose copy lost our line probe's name); its TeX errors are no more than the unmarked original's (an unmarked compile
 * only where it has any). A paper whose marked original passes costs no compile more. On a check that fails, the units the
 * evidence blames are left unmarked and the marked original compiled again, at most GUARD_EXTRA compiles in all, the
 * unmarked original's among them, none where `compileBudgetMs` (the host's budget across every compile of the paper, as
 * the loop's: its wall less 1.2 times the longest compile so far) cannot hold one:
 *   - TeX that never ran (no engine banner) or a host's limit is no mark's fault: refused at once ('engine' where the host
 *     names the engine unknown, else 'compile': a host's own failure, its cap on a compile's result)
 *   - errors or its end alone (it ran through to arXiv's pages, nothing out of place): the unmarked original compiled; errors
 *     no more than its, and an end like its, are the paper's own and the marked original stands; else the units its other
 *     errors stand in unmarked (errorUnits less ownErrors), or, none, those whose marks TeX's context shows it reading at the errors (contextUnits:
 *     each error's innermost level that shows a mark of ours, the mark nearest before its place; none where a name mark shows),
 *     or, none, the name marks off; one that still ends early is refused
 *   - a mark out of place (strong evidence): those units, and those its errors stand in, unmarked (passing, the latter
 *     marked again where a compile is left: the smaller remedy, kept where it passes with no more errors); failing, the name
 *     marks off too
 *   - else (it did not run through, or its pages are not arXiv's): the units its errors stand in, and the units at the line
 *     TeX ignored all text after (or, none, those of contextUnits, as above), unmarked with the name marks off; passing, the units marked again with the names off where
 *     a compile is left (the smaller remedy, kept where it passes with no more errors: 2610.21288's name marks alone); failing, the unmarked
 *     original compiled, whose failure is TeX's ('texlive' where the paper declares another TeX Live year than the box's,
 *     'engine', 'compile'), else ours ('marks')
 * An attempt that passes is the marked original; where none does, the best that ran through to arXiv's page count or more
 * (fewest checks failed, then errors; the earliest) stands, judged by the page pass and the carry like any; none that ran
 * through: refused, with why. With the base page asked (`final`), none of more pages than arXiv's stands, the page pass
 * refusing a base page of another page count: the unmarked original tells whose fault it is ('compile' where it has other
 * pages than arXiv's too, else 'marks'), with no final pass made. `engines`, where the host gives the compilers it runs: a paper of another is refused before
 * any compile ('engine'). `guard` records what the guard did, where it did anything: { extra, unmarked, names, failed,
 * judged? }
 *
 * A refusal after the unmarked original was compiled names its verdict, `own` (ownVerdict): what the host's handover to
 * another TeX Live tree is decided by (handoverOf). `tried`, where the host gives it: the TeX Live years the paper's own
 * source was compiled on before this box's tree, in order; TeX's refusal names them before the box's ("on TeX Live 2023 or
 * 2025"), and is 'texlive' only where the paper declares a year none of them is (none given: the box's year alone)
 *
 * Our compile as the base page (docs/route/design.md §3.1 and §3.3): `final` (default on) asks every marked
 * compile for the files it wrote, and once one stands makes the final pass over it (finalPass): the result's `base`, { pdf,
 * log } or { refused: 'final', why }, the base page the layout is made over once its marks are checked against the draft's
 * (base.ts finalCheck). `sourceDate` (seconds since the epoch, or a function asked once for it, after the probe): every
 * compile after the probe is asked on that day (CompileRequest `sourceDate`: arXiv's PDF's day, its /CreationDate or else its
 * XMP's, base.ts creationEpochOf, so that \today is arXiv's). `textOf(pdf)`, where the host gives it: each page's text of a compile's PDF, in
 * which no mark of ours may stand as text (base.ts markTextOf; 'text' in the guard's record): a mark printed is out of place
 * as one in an auxiliary file is, its units left unmarked and the paper compiled again within GUARD_EXTRA, else 'marks'
 */
export async function markedOfPaper(
  paper: Paper,
  {
    compile,
    converge = false,
    reduce = false,
    carried = null,
    statements = false,
    asks = false,
    compileBudgetMs = null,
    filesBound = null,
    pages = null,
    engines = null,
    tried = null,
    final: wantFinal = true,
    sourceDate = null,
    textOf = null,
    compilerOf = null,
  }: MarkedCompileOptions,
): Promise<Marked> {
  const ms: Record<string, number> = {}
  /** what a stage of ours threw, for the refusal it ends in */
  let threw = ''
  /** a stage, timed; null where it fails or throws, but a failed allocation, which goes on as itself (the run's, never the paper's) */
  const stage = async <T>(name: string, run: () => Promise<T>): Promise<T | null> => {
    const t0 = performance.now()
    try {
      return await run()
    } catch (e) {
      if (isMemoryError(e)) throw e
      threw = `: ${(e as { message?: unknown } | null)?.message ?? e}`
      return null
    } finally {
      ms[name] = Math.round(performance.now() - t0)
    }
  }
  await compilerAsked(paper, compilerOf)
  const { main } = paper.project,
    engine = paper.meta.compiler!
  if (Array.isArray(engines) && !engines.includes(engine))
    return {
      refused: 'engine',
      why: `the paper is compiled by ${engine ?? 'no named engine'}, which the host does not run`,
      ms,
    }
  // (each compile's wall as the host counts it, its `ms`, else as long as it took here — what the host's compile budget is
  // spent by: the loop's passes and the guard's compiles —, and the last one's)
  const wall = { spent: 0, last: 0, longest: 0 }
  /** whether the host's budget holds one more compile as long as the longest so far, and a fifth (none given: always) */
  const budgetLeft = () =>
    compileBudgetMs === null || compileBudgetMs === undefined || compileBudgetMs - wall.spent >= 1.2 * wall.longest
  // (the day every compile after the probe is made on, asked once before the marked original's: `sourceDate`; and each answer's
  // request, which the final pass is made of)
  let date: number | null = null
  const requestOf = new WeakMap<Compiled, CompileRequest>()
  const asked = async (req: CompileRequest): Promise<Compiled> => {
    const t0 = performance.now(),
      q = date === null ? req : { ...req, sourceDate: date },
      c = await compile(q)
    wall.last = c?.ms ?? performance.now() - t0
    wall.spent += wall.last
    wall.longest = Math.max(wall.longest, wall.last)
    if (c && typeof c === 'object') requestOf.set(c, q)
    return c
  }
  /** the mark text the host's `textOf` reads on a compile's pages (docs/route/design.md §3.3, check 2; base.ts markTextOf), null
   *  where it reads none: no host's, or a failure of its own (but a failed allocation) */
  const markText = async (pdf: Uint8Array | null | undefined) => {
    if (typeof textOf !== 'function' || !pdf?.length) return null
    try {
      const pages = await textOf(pdf)
      return Array.isArray(pages) ? markTextOf(pages) : null
    } catch (e) {
      if (isMemoryError(e)) throw e
      return null
    }
  }
  // (the paper's macros that read nothing past their arguments, from their definitions: the front end's, those its units call)
  const complete = completeCalled(paper.units, paper.project?.complete)
  // (the preamble as the marked original writes it, where a unit of the main file stands in it: live.ts markedPreamble. A throw
  // of its own leaves the probe the paper's own preamble)
  let preamble: ReturnType<typeof markedPreamble> = null
  try {
    preamble = markedPreamble(paper, { complete })
  } catch (e) {
    if (isMemoryError(e)) throw e
    preamble = null
  }
  const probe = await stage('probe', async () => {
    // (the font probe's request: one pass, no bibliography)
    const ask = (pre: ReturnType<typeof markedPreamble>) =>
      asked({
        main,
        engine,
        rerun: false,
        bibtex: false,
        overrides: probeFiles(paper, pre ? { preamble: pre } : {}),
      })
    let c: Compiled | null = await ask(preamble),
      blamed = new Set<number>()
    if (preamble) {
      // (TeX's errors at our marks where it read the marked preamble name their units, left unmarked before the marked compile
      // (guard.ts preambleUnits), TeX stopped there or not; then, or where that probe stopped before its body wrote a row (TeX
      // stopped in the preamble), the probe asked again over the paper's own preamble, whose answers no error of ours came before.
      // One that stopped in its body, in a sample of its own, stopped where the paper's own preamble's stops: its body is that
      // one's, and so are its rows)
      const past = !!c && ((completeLog(c.log) && !stoppedShort(c.log)) || /^LAYOUT-PROBE /m.test(lastTexLog(c.log)))
      blamed = c ? preambleUnits(c.log, paper.units.length, preamble) : new Set()
      if (!past || blamed.size) c = await ask(null)
    }
    const log = lastTexLog(c?.log)
    if (!log) return null
    // (the texts of the macros and of the units' leads, asked last: live.ts probeFiles)
    // (the body's and the entries' answers, as every reader takes them: marks/marks.ts readInkAnswers)
    const { inkless, texts, decorated, apart } = readInkAnswers(log, paper.units)
    return {
      switches: readMarkProbe(log, probeSamples(paper.units, paper.project?.complete)),
      inkless,
      // (the pieces the display probe set with no display: the only ones a carrier stands before, marks.ts carrySamples)
      quiet: readDisplayProbe(log, carrySamples(paper.units)),
      texts,
      decorated,
      names: readNameProbe(log),
      lineskip: readSkipProbe(log),
      apart,
      blamed,
      log,
    }
  })
  if (!probe)
    return { refused: 'probe', why: whyText(threw ? `the probe threw${threw}` : 'the probe left no log of TeX'), ms }
  // (the day the marked original and its final pass are compiled on: the host's, asked once; any failure of the host's but a
  // failed allocation leaves the compiles on the host's clock)
  if (sourceDate !== null && sourceDate !== undefined) {
    try {
      const d = typeof sourceDate === 'function' ? await sourceDate() : sourceDate
      if (Number.isSafeInteger(d) && d! >= 0) date = d
    } catch (e) {
      if (isMemoryError(e)) throw e
    }
  }
  const { switches, texts, decorated, names, lineskip, apart, quiet, blamed, log: probeLog } = probe
  /** the macros the marking gives no point: the probe's, then, where the loop's first pass asked where the document uses them,
   *  those answers taken (`asks`: mergeUses) */
  let inkless = probe.inkless
  /** the asks' texts (marks.ts readAskTexts), where the loop's first pass asked */
  let told: [string, string][] = []
  const cm = converge ? { drafts: 0, marked: 0, settled: false } : null
  /** the loop's settled pass (convergeThenMark): asked in full with the final pass's main file, it is the base page itself */
  const settled = new WeakSet<Compiled>()
  /** the result, with the loop's record where it ran */
  const result = (r: Marked): Marked => (cm ? { ...r, cm } : r)
  const job = jobName(main),
    count = paper.units.length
  /** the bibliography the loop's first pass settled (bibStepOf `main`: its .bbl, `none`: no file), which no later request makes
   *  again; null: none settled */
  const bib: { bbl: Map<string, Uint8Array> | null } = { bbl: null }
  /** a `rerun` request (latexmk's every pass) for a paper's files: the marked original's, the loop's fallback, the guard's
   *  attempts, the unmarked original, each with the one bibliography step the paper has */
  const everyPass = (own: Map<string, Uint8Array>, written = wantFinal): CompileRequest => ({
    main,
    engine,
    rerun: true,
    bibtex: paper.meta.bbl || bib.bbl ? false : null,
    overrides: bib.bbl ? new Map([...bib.bbl, ...own]) : own,
    ...(written ? { files: true } : {}),
  })
  /** whether a marked request died and the paper's marked requests are reduced from it on (`reduce`: markedAsk) */
  let reduced = false
  /** the marked original's files, the units of `unmarked` as the paper's own and the babel names marked or not; reduced (no
   *  optional class's points) once a marked request died */
  const filesOf = (unmarked: ReadonlySet<number>, named: boolean, spans: Spans, plan: AskPlan | null = null) =>
    originalFiles(paper, {
      layout: LAYOUT_CLASSES,
      switches,
      inkless,
      complete,
      apart,
      quiet,
      ...(unmarked.size ? { unmarked } : {}),
      ...(named ? {} : { names: false }),
      ...(reduced ? { reduced: true } : {}),
      ...(statements ? { statements: true } : {}),
      ...(plan ? { asks: plan } : {}),
      spans,
    })
  // (before the compile: the units the probe's preamble blamed (`preamble`); each unit's writing against its source's braces; our
  // other edits unbalancing a file, no names)
  const before = (): { unmarked: Set<number>; failed: GuardCheck[] } => ({
    unmarked: new Set(blamed),
    failed: blamed.size ? ['preamble'] : [],
  })
  const g: { extra: number; unmarked: Set<number>; failed: GuardCheck[]; names: boolean; judged?: string } = {
    extra: 0,
    ...before(),
    names: true,
  }
  // (a throw of the check's own skips it: the marked original as unchecked; the files written in the compile's stage then, whose
  // throw is the compile's refusal)
  let spans: Spans = {},
    files: Map<string, Uint8Array> | null = null
  try {
    const sp: Spans = {},
      f = filesOf(g.unmarked, true, sp)
    const balance = unbalancedUnits(paper, f, sp.lines!(), sp.skip)
    if (balance.units.size || balance.other) {
      g.failed.push('braces')
      g.unmarked = new Set([...blamed, ...balance.units])
      g.names = !balance.other
      files = filesOf(g.unmarked, g.names, spans)
    } else {
      spans = sp
      files = f
    }
  } catch (e) {
    if (isMemoryError(e)) throw e
    Object.assign(g, before())
    g.names = true
    spans = {}
    files = null
  }
  /** whether a compile is the engine's own death: it did not run through, TeX ran, no host's limit stopped it, and its log
   *  states no error of TeX's (errorCount 0: 2610.30769v1's pdfTeX at a shipout, with more of our points in its lists) */
  const died = (c: Compiled | null) => !!c && !ranThrough(c) && texRan(c.log) && !limitOf(c) && errorCount(c.log) === 0
  /**
   * A marked request (the loop's passes, its fallback, the `rerun` request, the guard's remedies, the final pass), asked. With
   * `reduce`, one that died is asked once more with its files reduced (live.ts reducedFiles: the optional classes' points left
   * out, the files carried with it as they were), where the budget holds one; from then on every marked request of the paper is
   * reduced (filesOf), the marked original's files made again so (what the guard reads them by). Once: a reduced request that
   * dies is judged as it is. Without `reduce`, `asked` as it is
   */
  const markedAsk = async (req: CompileRequest): Promise<Compiled> => {
    const c = await asked(req)
    if (!reduce || reduced || !died(c) || !budgetLeft()) return c
    reduced = true
    if (files) {
      const sp: Spans = {}
      files = filesOf(g.unmarked, g.names, sp)
      spans = sp
    }
    return asked({ ...req, overrides: reducedFiles(req.overrides, main) })
  }
  const marked = await stage('compile', async () => {
    files ??= filesOf(g.unmarked, g.names, spans)
    // (the asks the loop's first pass carries, where the option asks for them and a sample has a use to ask at)
    const plan = cm && asks ? askPlan(paper.project, inkSamples(paper.units)) : null
    /** the answers the first pass gave where the document uses each macro: taken over the probe's, the marked files made again
     *  where one moved, as every later request then reads them (the passes, the guard's attempts, the fallback, the final pass) */
    const answered = (uses: UseAnswers) => {
      told = uses.texts ?? []
      const merged = mergeUses(inkless, uses)
      if (merged.length === inkless.length && merged.every((x, i) => x === inkless[i])) return
      inkless = merged
      const sp: Spans = {}
      files = filesOf(g.unmarked, g.names, sp)
      spans = sp
    }
    if (cm)
      return convergeThenMark(paper, markedAsk, () => files!, cm, {
        wall,
        budget: compileBudgetMs,
        bound: filesBound,
        everyPass,
        bib,
        settled,
        seed: carried,
        asks: plan?.asked.length
          ? { files: () => filesOf(g.unmarked, g.names, {}, plan), asked: plan.asked, answered }
          : null,
      })
    // (every pass, the bibliography's step as the paper needs it; one that did not run through (ranThrough) is no marked
    // original, whatever PDF it left — 2610.20713's, TL2025's 7 pages of 15 before its hundredth error; with the files it wrote,
    // which the final pass is made over)
    return markedAsk(everyPass(files))
  })
  // (`decorated`, the texts TeX set beside a decoration of their own (readInkDecorated): the instrument's alone, no marks file's)
  const options: MarkedOptions = {
    engine,
    classes: LAYOUT_CLASSES,
    switches,
    inkless,
    texts,
    decorated,
    names,
    lineskip,
    complete,
    apart,
    ...(told.length ? { told } : {}),
  }
  const record = (): GuardRecord => ({
    extra: g.extra,
    unmarked: [...g.unmarked].sort((a, b) => a - b),
    names: g.names,
    failed: g.failed,
    ...(g.judged ? { judged: g.judged } : {}),
    ...(reduced ? { reduced: true as const } : {}),
  })
  const guarded = (r: Marked): Marked => result(g.failed.length || reduced ? { ...r, guard: record() } : r)
  if (!marked)
    return guarded({
      refused: 'compile',
      why: whyText(`the compile threw${threw}`),
      ms,
    })
  /** the unmarked original's verdict, once it was compiled (ownVerdict): a refusal names it, as `own` */
  let verdict: OwnVerdict | null = null
  /** the unmarked original's compile, where it ran through to arXiv's pages: what a marked one's errors and its end are judged by */
  let own: OwnCompile | null = null
  /** whether a marked compile that ran through came to the paper's end: LaTeX's own (guard.ts reachedEnd), or wherever the paper's
   *  own source ends, where it does not come to LaTeX's either */
  const ended = (c: Compiled | null) => reachedEnd(c?.log) || own?.ended === false
  const owned = (r: Marked): Marked => (verdict ? { ...r, own: verdict } : r)
  // (a throw of the guard's own after the compile: the last remedy that passed the checks stands, else the marked original as
  // before the guard, one that ran through with a PDF — with the base page asked, not one of more pages than arXiv's, as the
  // guard's own rule (`stands`); a remedy that passed never is one —, else the compile's refusal)
  let standing = null as Attempt | null
  /** arXiv's page count, once the checks asked the host for it (null: not given, or not asked yet) */
  let N: number | null = null
  /** the compile the marked original is (its evidence: the answer `c` and its files), once one stands: the final pass's */
  let accepted: { c: Compiled | null; files: Map<string, Uint8Array> | null } | null = null
  const made = await (async () => {
    try {
      return await checked()
    } catch (e) {
      if (isMemoryError(e)) throw e
      g.judged = whyText(`the layout guard failed: ${(e as { message?: unknown } | null)?.message ?? e}`)
      if (standing) {
        g.unmarked = standing.unmarked
        g.names = standing.named
        accepted = standing
        return guarded({ pdf: standing.c!.pdf!, log: lastTexLog(standing.c!.log), options, ms, probeLog })
      }
      if (ranThrough(marked) && marked!.pdf?.length && ended(marked)) {
        const M = pagesOfLog(marked!.log)
        if (wantFinal && N !== null && M !== null && M > N)
          return guarded(
            owned({
              refused: 'compile',
              why: whyText(`the marked original has ${M} pages, arXiv's PDF ${N}; ${g.judged}`),
              ms,
            }),
          )
        accepted = { c: marked!, files }
        return guarded({ pdf: marked!.pdf, log: lastTexLog(marked!.log), options, ms, probeLog })
      }
      return guarded(
        owned({
          refused: 'compile',
          why: whyText(`the marked original did not run through to the paper's end; ${g.judged}`),
          ms,
        }),
      )
    }
  })()
  if (!('pdf' in made) || !wantFinal) return made
  // (the final pass may be the request that died: the guard's record then says the paper is reduced)
  const base = await finalPass(accepted)
  return reduced && !made.guard?.reduced ? { ...made, guard: record(), base } : { ...made, base }

  /**
   * The final pass (docs/route/design.md §3.1): the files of the compile that stands with graphicx's draft option's line
   * made NO_DRIVER_GROUP's (one line for one: no line moves), over what that compile wrote — its aux, bibliography, lists and
   * index, the job's own outputs aside — and in place of none of its own files, one pass of the paper's compiler with no
   * bibliography step, on the marked original's day. Within the compile budget, as the guard's compiles are (a compile as
   * long as the longest so far, and a fifth). The marks are read from the draft; this pass is the base page, its marks where
   * the draft has them (base.ts finalCheck, the host's to ask): { pdf, log }, or { refused: 'final', why }. The line includes
   * a PDF figure as arXiv's TeX Live 2025 does (its pdftex.def 1.2c: live.ts NO_DRIVER_GROUP), with no transparency group of
   * the driver's (graphics-def 8d691483be came after it): our figure forms are then arXiv's, which the delta copies, and drawn
   * as arXiv's are. The marked compile is left as it is, so that its marks and the units read from it are what they were. The
   * loop's settled pass (`converge`, convergeThenMark) was itself asked with this main file in full over the files it wrote
   * back, so it is the base page, judged by the same checks (baseOf), and no pass is made after it
   */
  async function finalPass(
    e: { c: Compiled | null; files: Map<string, Uint8Array> | null } | null,
  ): Promise<FinalPass> {
    const t0 = performance.now()
    const out = (r: FinalPass) => {
      ms.final = Math.round(performance.now() - t0)
      return r
    }
    const no = (why: string, limit: RefusalLimit | null = null) =>
      out({ refused: 'final', why: whyText(why), ...(limit ? { limit } : {}) })
    if (e?.c && settled.has(e.c)) return baseOf(e.c)
    const req = e?.c ? requestOf.get(e.c) : null
    if (!req || !(e!.files instanceof Map)) return no("the marked original's compile is not known")
    if (!(e!.c!.files instanceof Map)) return no('the marked compile returned no files to make the final pass over')
    if (!budgetLeft()) return no('no compile left within the compile budget', 'budget')
    const head = finalMainOf(e!.files.get(main))
    if (!head) return no("the marked original's main file does not begin with graphicx's draft option")
    const outputs = outputsOf(job),
      over = new Map()
    for (const [p, b] of [...req.overrides, ...e!.c!.files])
      if (e!.files.has(p) || !outputs.test(p)) over.set(p, e!.files.get(p) ?? b)
    over.set(main, head)
    let c: Compiled | null = null
    try {
      // (over a compile made before the paper's marked requests were reduced, reduced as every one after it)
      c = await markedAsk({
        main,
        engine,
        rerun: false,
        bibtex: false,
        overrides: reduced ? reducedFiles(over, main) : over,
      })
    } catch (x) {
      if (isMemoryError(x)) throw x
      return no(`the final pass threw: ${(x as { message?: unknown } | null)?.message ?? x}`)
    }
    if (ranThrough(c) && c.pdf?.length)
      return ended(c) ? out(baseOf(c)) : no('the final pass ends before the paper does')
    const limit = c ? limitOf(c) : null
    if (limit) return no(`the final pass was stopped by the host's ${limit} limit`, limit)
    if (!c || !texRan(c.log)) return no(`the final pass ran no TeX${firstLine(c) ? `: ${firstLine(c)}` : ''}`)
    const err = firstError(c.log)
    return no(`the final pass did not run through${err ? `: ${err}` : ''}`)
  }

  /** a pass that ran through with a PDF, asked as the final pass is, as the base page: { pdf, log }, or why it is none. Under
   *  `latex` the DVI is drawn by dvipdfmx, and arXiv's by dvips and ps2pdf: a special dvipdfmx could not draw, a PSTricks
   *  picture's, is ink our page lacks and arXiv's has. The host gives the driver's terminal after TeX's log, behind its own line
   *  (base.ts DRIVER_OUTPUT_MARK); where it gives none, or cut it, what the driver could not draw is not known: no base page */
  function baseOf(c: Compiled): FinalPass {
    const no = (why: string): FinalPass => ({ refused: 'final', why: whyText(why) })
    if (engine === 'latex' && !driverOutputGiven(c.log))
      return no(
        `the host gave no output of the final pass's dvipdfmx: its log lacks the line \`${DRIVER_OUTPUT_MARK}\``,
      )
    if (engine === 'latex' && driverOutputTruncated(c.log))
      return no("the host's dvipdfmx output was cut: its special failures cannot be checked")
    const lost = engine === 'latex' ? driverLostInk(c.log) : null
    if (lost?.count) {
      const [page, what] = lost.samples[0]!
      return no(
        `the final pass's dvipdfmx could not draw ${lost.count} special${lost.count === 1 ? '' : 's'} of the page (${page ? `page ${page}: ` : ''}${what})`,
      )
    }
    return { pdf: c.pdf!, log: lastTexLog(c.log) }
  }

  /** the checks after the compile, and the remedies */
  async function checked(): Promise<Marked> {
    // arXiv's page count, asked once where the host gives it (N, the result's too: a throw after it is judged by it)
    if (pages !== null && pages !== undefined) {
      // (any failure of the host's but a failed allocation leaves the page check out: N null)
      try {
        const n = typeof pages === 'function' ? await pages() : pages
        if (Number.isInteger(n) && n! > 0) N = n
      } catch (e) {
        if (isMemoryError(e)) throw e
      }
    }
    const several = (paper.meta.toplevels ?? 1) > 1
    /** what a compile shows of the checks: ran through, its pages against arXiv's (`short` fewer, where a paper of one toplevel
     *  source; `long` more), the units named by marks out of place — in an auxiliary file, or printed as text on its pages
     *  (`text`: the pages whose text the host's `textOf` reads a mark of ours in, base.ts markTextOf; its units with the aux's) —,
     *  its TeX errors */
    const evidence = async (c: Compiled | null, f: Map<string, Uint8Array> | null, sp: Spans): Promise<Evidence> => {
      const ran = ranThrough(c) && !!c?.pdf?.length,
        M = c ? pagesOfLog(c.log) : null
      const shown = ran ? await markText(c.pdf) : null
      const short = ran && N !== null && M !== null && M < N && !several,
        long = ran && N !== null && M !== null && M > N
      const text = shown ? shown.pages.length > 0 : false,
        errors = c ? errorCount(c.log) : 0
      // (a mark a file it wrote holds, judged by what TeX did with it where the compile shows it: guard.ts copiesOutOfPlace; its
      // pages' text read, so that no mark printed is known, not assumed: no `textOf`, or one that failed, shows nothing; and a mark of
      // ours a class's verbatim copy of our source cut, whatever else the compile shows: guard.ts cutCopyUnits)
      const aux = ran
        ? new Set<number>([
            ...copiesOutOfPlace(auxUnits(c, count, job), {
              clean: shown !== null && !short && !long && !text && errors === 0,
              log: c.log,
            }),
            ...cutCopyUnits(c, f, count),
          ])
        : new Set<number>()
      return {
        c,
        files: f,
        spans: sp,
        ran,
        pages: M,
        short,
        long,
        aux,
        text,
        textUnits: new Set(shown ? [...shown.units].filter((u) => u < count) : []),
        errors,
      }
    }
    /** whether it stands: ran through, arXiv's pages, nothing out of place, the paper's end, and no errors (or no more than the
     *  paper's own) */
    const fits = (e: Evidence) => e.ran && !e.short && !e.long && e.aux.size === 0 && !e.text
    const clean = (e: Evidence) => fits(e) && ended(e.c) && (e.errors === 0 || (own !== null && e.errors <= own.errors))
    const failedOf = (e: Evidence): GuardCheck[] => [
      ...(e.ran ? [] : (['ran'] as const)),
      ...(e.short || e.long ? (['pages'] as const) : []),
      ...(e.ran && !ended(e.c) ? (['end'] as const) : []),
      ...(e.aux.size ? (['aux'] as const) : []),
      ...(e.text ? (['text'] as const) : []),
      ...(e.errors ? (['errors'] as const) : []),
    ]
    const done = (e: Evidence) => {
      accepted = e
      return guarded({ pdf: e.c!.pdf!, log: lastTexLog(e.c!.log), options, ms, probeLog })
    }
    // (a why without the log's control characters, within WHY_MAX)
    const refuse = (r: { refused: MarkedRefusal; why?: string; limit?: RefusalLimit }) =>
      guarded(owned({ ...r, ...(r.why === undefined ? {} : { why: whyText(r.why) }), ms }))
    const e0 = await evidence(marked, files, spans)
    if (clean(e0)) return done(e0)
    g.failed.push(...failedOf(e0))
    const t0 = performance.now()
    const timed = (r: Marked) => {
      ms.guard = Math.round(performance.now() - t0)
      return r
    }
    // a compile TeX never ran, or one a host's limit stopped, is no mark's fault: no compile mends it
    if (!e0.ran) {
      const limit = limitOf(marked)
      if (limit)
        return refuse({
          refused: 'compile',
          why: `the marked original was stopped by the host's ${limit} limit`,
          limit,
        })
      // (`engine` where the host names the engine unknown; any other answer TeX never ran in, a host's own failure or its cap on
      // a compile's result, the compile's)
      if (!texRan(marked!.log))
        return refuse({
          refused: engineUnknown(marked) ? 'engine' : 'compile',
          why: `the ${engine} compile ran no TeX${firstLine(marked) ? `: ${firstLine(marked)}` : ''}`,
        })
    }
    /** whether the host's budget holds one more compile, within GUARD_EXTRA */
    const afford = () => g.extra < GUARD_EXTRA && budgetLeft()
    /** the marked original again, `unmarked` left the paper's own and the names marked or not: its evidence */
    const attempt = async (unmarked: Set<number>, named: boolean): Promise<Attempt> => {
      g.extra++
      let sp: Spans = {},
        f = filesOf(unmarked, named, sp)
      let c: Compiled | null = null
      // (a failed allocation is the run's, never the paper's refusal)
      try {
        const was = reduced
        c = await markedAsk(everyPass(f))
        // (asked again reduced: read by the reduced files, which are those it was given)
        if (reduced && !was) {
          sp = {}
          f = filesOf(unmarked, named, sp)
        }
      } catch (e) {
        if (isMemoryError(e)) throw e
      }
      const r = { ...(await evidence(c, f, sp)), unmarked, named }
      // (one that passes the checks stands if a later step of the guard throws)
      if (clean(r)) standing = r
      return r
    }
    /** the unmarked original (unmarkedFiles), compiled as the marked one is: whether it ran through, its pages, its errors */
    const original = async (): Promise<OwnCompile> => {
      g.extra++
      let c: Compiled | null = null
      try {
        c = await asked(everyPass(unmarkedFiles(paper), false))
      } catch (e) {
        if (isMemoryError(e)) throw e
      }
      const ran = ranThrough(c) && !!c?.pdf?.length,
        M = c ? pagesOfLog(c.log) : null
      const u = {
        c,
        ran,
        pages: M,
        short: ran && N !== null && M !== null && M < N && !several,
        long: ran && N !== null && M !== null && M > N,
        ended: reachedEnd(c?.log),
        errors: c ? errorCount(c.log) : 0,
        own: c ? ownErrors(c.log) : new Set<string>(),
      }
      if (u.ran && !u.short) own = u
      verdict = ownVerdict(u, wantFinal)
      return u
    }
    /** the attempt taken: its units and names the guard's record */
    const take = (e: Evidence) => {
      if (e !== e0) {
        g.unmarked = e.unmarked!
        g.names = e.named!
      }
      return timed(done(e))
    }
    /** of attempts that ran through to arXiv's page count or more, the one that fails the fewest checks, then has the fewest
     *  errors (the earliest of equals): judged by the page pass and the carry like any. With the base page asked (`final`),
     *  none of more pages than arXiv's (`long`): the page pass refuses a base page of another page count whatever the carry
     *  (docs/route/design.md §3.3), so the unmarked original is compiled instead of the final pass, and tells whose fault
     *  it is (2610.20581: a marked original of 34 pages, arXiv's 33, taken, and the final pass spent on it) */
    const best = (list: readonly Evidence[]) => {
      let b: Evidence | null = null
      for (const e of list) if (stands(e) && (!b || rank(e) < rank(b))) b = e
      return b
    }
    const stands = (e: Evidence) => e.ran && !e.short && !(wantFinal && e.long) && ended(e.c)
    const rank = (e: Evidence) => (e.aux.size || e.text ? 2e9 : 0) + (e.long ? 1e9 : 0) + e.errors
    const union = (...sets: Iterable<number>[]) => {
      const out = new Set<number>()
      for (const s of sets) for (const x of s) out.add(x)
      return out
    }
    const blamedBy = (e: Evidence, own: ReadonlySet<string> | null = null) =>
      e.c && texRan(e.c.log) ? errorUnits(paper, e.c.log, e.files!, e.spans.lines!(), own) : new Set<number>()
    /** the units an attempt's errors blame: those their lines of input stand in (blamedBy), else, where they stand in none, those
     *  TeX's context shows it reading (guard.ts contextUnits) — before the names off, the remedy of no unit blamed */
    const weakOf = (e: Evidence, own: ReadonlySet<string> | null = null): number[] => {
      const lines = [...blamedBy(e, own)].filter((i) => !g.unmarked.has(i))
      return lines.length || !e.c || !texRan(e.c.log)
        ? lines
        : [...contextUnits(e.c.log, count, own)].filter((i) => !g.unmarked.has(i))
    }
    /** TeX's own failure, as the unmarked original shows it: the category and why, every tree tried named (the host's
     *  `tried`, then the box's); 'texlive' where the paper declares a year none of them is */
    const texs = (u: OwnCompile): { refused: MarkedRefusal; why: string; limit?: RefusalLimit } => {
      if (!u.c) return { refused: 'compile', why: "the paper's own source: the compile threw" }
      const limit = limitOf(u.c)
      if (limit)
        return { refused: 'compile', why: `the paper's own source was stopped by the host's ${limit} limit`, limit }
      if (!texRan(u.c.log))
        return {
          refused: engineUnknown(u.c) ? 'engine' : 'compile',
          why: `the ${engine} compile of the paper's own source ran no TeX${firstLine(u.c) ? `: ${firstLine(u.c)}` : ''}`,
        }
      const what = !u.ran ? 'does not run through' : `has ${u.pages} pages, arXiv's PDF ${N}`,
        err = firstError(u.c.log) ?? (u.ran ? null : 'TeX states no error, and its log has no closing line'),
        said = err ? `: ${err}` : ''
      const ours = texLiveOf(u.c.log),
        declared = paper.meta.tlVersion ?? null,
        cls = paper.meta.documentclass ? ` (${paper.meta.documentclass})` : ''
      const trees = treesOf(tried, ours),
        on = trees.join(' or ')
      if (declared && ours && !trees.includes(String(declared)))
        return {
          refused: 'texlive',
          why: `the paper${cls} declares TeX Live ${declared}; on TeX Live ${on} its own source ${what}${said}`,
        }
      if (declared && trees.length > 1)
        return {
          refused: 'compile',
          why: `the paper${cls} declares TeX Live ${declared}; its own source ${what} on TeX Live ${on}${said}`,
        }
      return { refused: 'compile', why: `the paper's own source${cls} ${what}${on ? ` on TeX Live ${on}` : ''}${said}` }
    }
    const whatOf = (e: Evidence) =>
      !e.ran
        ? 'does not run through'
        : e.short || e.long
          ? `has ${e.pages} pages, arXiv's PDF ${N}`
          : ended(e.c)
            ? 'is not the paper'
            : 'ends before the paper does'
    /** the marked original refused as ours ('marks'), or, where nothing told whose fault it is (the unmarked original not
     *  compiled), as the compile's */
    const why = (e: Evidence, more: string) => {
      const err = e.c ? firstError(e.c.log) : null
      return `the marked original ${whatOf(e)}${err ? ` (${err})` : ''}, ${more}`
    }
    const ours = (e: Evidence, more: string): { refused: MarkedRefusal; why: string } => ({
      refused: 'marks',
      why: why(e, more),
    })
    // (asked where no compile is left: the budget's, where it is the budget that holds none, rather than the guard's own count)
    const untold = (e: Evidence, more: string): { refused: MarkedRefusal; why: string; limit?: RefusalLimit } => ({
      refused: 'compile',
      why: why(e, `${more}; the paper's own source was not compiled`),
      ...(budgetLeft() ? {} : { limit: 'budget' }),
    })
    /** no attempt stands, the last with `remedy`: TeX's failure where the paper's own source (`u`) fails here too (of other pages
     *  than arXiv's: TeX's, where the base page is asked), ours where it makes the paper, untold where it was not compiled */
    const fail = (u: OwnCompile | null, remedy: string): Marked => {
      const nor = remedy ? `nor with ${remedy}` : ''
      if (!u) return timed(refuse(untold(e0, nor)))
      if (!u.ran || u.short || (wantFinal && u.long)) return timed(refuse(texs(u)))
      return timed(refuse(ours(e0, `${nor && `${nor}, `}where the paper's own source makes ${u.pages ?? 'its'} pages`)))
    }

    if (!afford()) {
      g.judged = 'no compile left'
      return stands(e0) ? timed(done(e0)) : timed(refuse(untold(e0, 'and no compile was left to mend it')))
    }
    // errors or its end alone: the paper's own, or the marks'
    if (fits(e0)) {
      const u = await original()
      if (!u.ran || u.short) {
        g.judged = "the paper's own source does not make arXiv's pages here"
        return stands(e0) ? take(e0) : fail(u, '')
      }
      if (clean(e0)) {
        g.judged = "the paper's own source does the same"
        return take(e0)
      }
      if (!afford()) {
        g.judged = 'no compile left'
        return stands(e0) ? take(e0) : fail(u, '')
      }
      const blamed = weakOf(e0, u.own)
      const kept = best([e0, await attempt(union(g.unmarked, blamed), blamed.length ? g.names : false)])
      return kept ? take(kept) : fail(u, blamed.length ? `units ${blamed.join(', ')} unmarked` : 'the name marks off')
    }
    const strong = [...union(e0.aux, e0.textUnits)].filter((i) => !g.unmarked.has(i)),
      weak = weakOf(e0)
    /** an attempt that fits, or the best beside it (`also`), its errors and its end judged against the unmarked original's where a
     *  compile is left */
    const judged = async (e1: Evidence, also: readonly Evidence[], remedy: string) => {
      let u: OwnCompile | null = null
      if (!clean(e1)) {
        if (afford()) u = await original()
        else g.judged = 'no compile left'
      }
      const kept = best([e0, e1, ...also])
      return kept ? take(kept) : fail(u, remedy)
    }
    if (strong.length) {
      // a mark of ours out of place: those units (and those the errors stand in) unmarked, then the names off too
      const e1 = await attempt(union(g.unmarked, strong, weak), g.names)
      const remedy = `units ${[...e1.unmarked].join(', ')} unmarked`
      if (fits(e1)) {
        if (weak.length && afford()) {
          // (the smaller remedy, where it holds, its errors no more than the first's: the units the errors' lines blamed marked
          // again, the marks out of place's not)
          const e2 = await attempt(union(g.unmarked, strong), g.names)
          if (fits(e2) && e2.errors <= e1.errors) return judged(e2, [e1], remedy)
        }
        return judged(e1, [], remedy)
      }
      const e2 = afford() && g.names ? await attempt(e1.unmarked, false) : null
      if (e2 && fits(e2) && e2.errors) g.judged = 'no compile left'
      const kept = best(e2 ? [e0, e1, e2] : [e0, e1])
      return kept ? take(kept) : timed(refuse(ours(e0, `nor with ${remedy}${e2 ? ' and the name marks off' : ''}`)))
    }
    // it did not run through, or its pages are not arXiv's: the units its errors stand in and the name marks, both off (none
    // to take off: the unmarked original tells whose fault it is)
    if (!weak.length && !g.names) return fail(await original(), '')
    const remedy = weak.length ? `units ${weak.join(', ')} unmarked and the name marks off` : 'the name marks off'
    const e1 = await attempt(union(g.unmarked, weak), false)
    if (fits(e1)) {
      if (weak.length && afford()) {
        // (the smaller remedy, where it holds, its errors no more than the first's: the units marked again, the names off)
        const e2 = await attempt(g.unmarked, false)
        if (fits(e2) && e2.errors <= e1.errors) return judged(e2, [e1], remedy)
      }
      return judged(e1, [], remedy)
    }
    const kept = best([e0, e1])
    if (kept) return take(kept)
    return fail(afford() ? await original() : null, remedy)
  }
}

/** the files a compile of job `job` writes that are its own outputs, never the next pass's inputs: its PDF, its DVI or XDV, its
 *  log, SyncTeX's, latexmk's and BibTeX's records */
const outputsOf = (job: string): RegExp =>
  new RegExp(
    `^${job.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.(?:pdf|dvi|xdv|log|blg|synctex(?:\\.gz)?|fls|fdb_latexmk)$`,
  )
/** a compile's first line of what it said, where TeX said nothing: its error, else its log's */
const firstLine = (c: Compiled | null): string =>
  String(c?.error ?? c?.log ?? '')
    .split('\n')
    .find((l) => l.trim())
    ?.trim()
    .slice(0, 120) ?? ''

/** a TeX Live year as a refusal and the handover name it ('2023'), else null */
const yearOf = (y: unknown): string | null =>
  y === null || y === undefined ? null : /^\d{4}$/.test(String(y)) ? String(y) : null
/** the TeX Live years a refusal of TeX's names: the host's `tried`, in order, then the box's, each once */
const treesOf = (tried: readonly unknown[] | null | undefined, ours: unknown): string[] => [
  ...new Set([...(Array.isArray(tried) ? tried : []), ours].map(yearOf).filter((y) => y !== null)),
]
/** the unmarked original's verdict (paper.d.mts OwnVerdict), as a host's handover reads it (handoverOf): whether it ran
 *  through (live.ts ranThrough, with a PDF), whether it did with fewer pages than arXiv's (`pages` given, one toplevel
 *  source), whether with more where the base page is asked (`final`: `long`, present only then, so that the verdict says TeX
 *  failed exactly where the guard refuses as TeX's), the host's limit it met (limitOf), and the TeX Live year its engine's
 *  banner names (null where TeX never ran or the compile threw) */
const ownVerdict = (u: OwnCompile, final: boolean): OwnVerdict => ({
  ran: u.ran,
  short: u.short,
  ...(final && u.long ? { long: true as const } : {}),
  limit: (u.c ? limitOf(u.c) : null) ?? null,
  tree: u.c && texRan(u.c.log) ? texLiveOf(u.c.log) : null,
})

/**
 * The host's handover to another TeX Live tree (PDF-READER §19.6), over a refusal's `own` (markedOfPaper): the year of
 * the tree to compile the paper on next, or null. Where TeX failed on the paper's own source here (it did not run through,
 * or ran through with another page count than arXiv's: fewer, or more where the base page is asked) and no host's limit
 * stopped it: another of the `served` trees (the paper's `declared` year where it is one of them, else the first), unless
 * this tree is the host's `last`. Never on no verdict (the unmarked original not compiled), ours (it made the pages here,
 * `long` unsaid where no base page is asked), a host's limit, or a verdict with no year (TeX that never ran, a compile
 * that threw: the host's own failure, tried again on the same tree). The tree that makes a paper's layout is then a function
 * of the source and the served trees alone (TeX on a frozen tree is deterministic; no limit enters)
 */
export function handoverOf(
  own: OwnVerdict | null | undefined,
  {
    declared = null,
    served = [],
    last = false,
  }: { declared?: unknown; served?: readonly unknown[]; last?: boolean } = {},
): string | null {
  if (!own || last || own.limit || (own.ran && !own.short && !own.long)) return null
  const here = yearOf(own.tree)
  if (here === null) return null
  const others = treesOf(served, null).filter((y) => y !== here),
    want = yearOf(declared)
  if (!others.length) return null
  return want !== null && others.includes(want) ? want : others[0]!
}

/** the loop's bound: the TeX passes it runs at most, its draft and full passes together (latexmk's max_repeat); unsettled
 *  there, the final pass is one more, as it is after a `rerun` request */
const PASSES = 5
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])
/** whether a file a pass wrote is the copy it was given, a babel name's marks aside in the aux and the lists (marks/marks.ts
 *  withoutNameMarks): a mark anywhere else is a difference */
const sameFile = (p: string, a: Uint8Array, b: Uint8Array | null | undefined) =>
  !!b && (sameBytes(a, b) || (NAME_MARK_FILE.test(p) && withoutNameMarks(latin1(a)) === withoutNameMarks(latin1(b))))
const byPath = ([a]: readonly [string, ...unknown[]], [b]: readonly [string, ...unknown[]]) =>
  a < b ? -1 : a > b ? 1 : 0
/** what the bibliography step reads: every aux's \citation, \bibdata and \bibstyle lines (BibTeX's), every .bcf whole (biber's) */
const bibInput = (files: ReadonlyMap<string, Uint8Array>): string =>
  [...files]
    .filter(([p]) => /\.(?:aux|bcf)$/.test(p))
    .sort(byPath)
    .map(
      ([p, b]) =>
        `${p}\n${p.endsWith('.bcf') ? latin1(b) : (latin1(b).match(/^\\(?:citation|bibdata|bibstyle)\{.*$/gm) ?? []).join('\n')}`,
    )
    .join('\n')
/**
 * The bibliography step of a paper that ships no `<job>.bbl`, by what its first pass wrote, as arXiv's converter decides it
 * (github.com/arXiv/submission-tools, tex_to_pdf_converters.py): biblatex's jobs (`aux-jobs` where another aux names a \bibdata:
 * latexmk's, which runs them all); else BibTeX once, on the main job, where its own aux names a style and a .bib that is not
 * REVTeX's list of controls alone (`main`), or no BibTeX (`none`). A \bibdata in another aux (multibib, bibunits, chapterbib, an
 * \include) is no job of arXiv's, and is one of latexmk's. Null where the two do the same: no aux names a \bibdata, or the main
 * one alone and as arXiv's asks it
 */
const bibStepOf = (files: ReadonlyMap<string, Uint8Array>, main: string): 'aux-jobs' | 'main' | 'none' | null => {
  const job = jobName(main),
    auxes = new Map<string, string>()
  for (const [p, b] of files) if (p.endsWith('.aux')) auxes.set(p, latin1(b))
  // (the auxes that name a bibliography, by the line's start: BibTeX's reading)
  const jobs = [...auxes].filter(([, aux]) => /^\\bibdata\{/m.test(aux)),
    others = jobs.some(([p]) => p !== `${job}.aux`),
    mainAux = auxes.get(`${job}.aux`) ?? ''
  if (!jobs.length) return null
  // (the last \bibstyle and \bibdata of the main job's aux, each alone on its line, as arXiv's reads them)
  const own: Record<string, string> = {}
  for (const [, command, named] of mainAux.matchAll(/^\\(bibstyle|bibdata)\{(.*)\}\s*$/gm))
    own[command!] = named!.trim()
  // (biblatex cites BibTeX its control entry, a name no paper sets, and writes biber <job>.bcf)
  if (/^\\citation\{biblatex-control\}/m.test(mainAux) || files.has(`${job}.bcf`)) return others ? 'aux-jobs' : null
  const notes = latin1(files.get(`${job}Notes.bib`) ?? new Uint8Array()).trimEnd()
  if (!own.bibstyle || !own.bibdata || (own.bibdata === `${job}Notes` && notes && !/^(?!@CONTROL)/m.test(notes)))
    return 'none'
  return others ? 'main' : null
}
/** whether a bibliography the pass names has no .bib file in the project nor among the files the pass wrote (a \bibdata name in
 *  the job's aux, a datasource of a .bcf): the bibliography step's tool would run, but latexmk -norc (bibtex_use 1) skips BibTeX
 *  and biber when any .bib is missing, and BibTeX writes an empty thebibliography none of L's passes has. A .bib the pass writes itself is
 *  on the disk latexmk looks at when it decides: REVTeX 4.x writes `<job>Notes.bib` (its notes as entries) and names it in
 *  \bibdata before the paper's own, so every REVTeX paper that ships its .bib and no .bbl read as one that lacks a .bib, its
 *  entries no units and its bibliography text no unit owns (2610.20595v1, 2610.21770v1: their entries cut a column at a time).
 *  Over-broad for a .bib of the TeX tree (IEEEabrv): only the `rerun` request is asked then */
const bibMissing = (files: ReadonlyMap<string, Uint8Array>, main: string, fsys: Fsys): boolean => {
  const names: string[] = []
  for (const [p, b] of files) {
    if (p === `${jobName(main)}.aux`)
      for (const m of latin1(b).matchAll(/^\\bibdata\{([^}]*)\}/gm)) names.push(...m[1]!.split(','))
    else if (p.endsWith('.bcf'))
      for (const m of latin1(b).matchAll(/<bcf:datasource\b[^>]*>([^<]*)</g)) names.push(m[1]!)
  }
  return names
    .map((n) => n.trim())
    .filter(Boolean)
    .some((n) => {
      const bib = normalizePath(n.endsWith('.bib') ? n : `${n}.bib`)
      return !fsys.read(bib) && !files.has(bib)
    })
}

/** the files the loop's first pass wrote with its asks, each holding an ask's wrapper with it taken out (marks.ts withoutAsks:
 *  its own grammar and its sample's tokens, nothing else), the others as they are: what the next pass is handed, so that no
 *  pass reads a wrapper back (it defines no \\axtask) */
const unasked = (files: ReadonlyMap<string, Uint8Array>, asked: readonly string[]): Map<string, Uint8Array> =>
  new Map(
    [...files].map(([p, b]): [string, Uint8Array] => {
      const text = latin1(b)
      if (!text.includes('\\axtask')) return [p, b]
      const r = withoutAsks(text, asked)
      return [p, r.taken ? latin1Bytes(r.text) : b]
    }),
  )

/** the final pass's main file of a marked one (finalPass, the loop's full passes): graphicx's draft option's line made
 *  NO_DRIVER_GROUP's, one line for one, so that no line moves; null where the file does not begin with that line */
const finalMainOf = (bytes: Uint8Array | null | undefined): Uint8Array | null => {
  const text = bytes ? latin1(bytes) : ''
  return text.startsWith(`${DRAFT_OPTION}\n`)
    ? latin1Bytes(`${NO_DRIVER_GROUP}\n${text.slice(DRAFT_OPTION.length + 1)}`)
    : null
}

/**
 * The marked compile as the pass loop (Q1, DESIGN §16; markedOfPaper `converge`): the marked original
 * (`markedNow()`, the files the `rerun` request is given, reduced once a marked request died: Q2, `compile` the request that asks
 * a death again reduced) compiled one pass at a time in the files the passes before it wrote, until
 * a pass writes back the files it was given; that pass is the marks' PDF and log and the base page at once, so that the pass
 * a `rerun` request ends on (latexmk's last, which only witnesses that nothing changed) and the final pass are one pass. Each
 * pass is given the files a `rerun` request's pass of the same number is given, so it writes the files that pass writes, and
 * the settled one what a `rerun` request's final pass is given: the same main file, the same files, the same day. `cm` counts
 * the passes as they run, so that a compile that throws (the stage's refusal) leaves them told
 *   - pass 1 is the marked files as a draft (no PDF), with the bibliography step after it where the paper ships no
 *     bibliography; every later pass is the final pass's files (finalMainOf: graphicx's draft line made NO_DRIVER_GROUP's),
 *     in full, asking the bibliography step only where its input changed since the step last ran (bibInput), and never where
 *     arXiv's converter does less than latexmk (bibStepOf `main`, `none`): the .bbl is then pass 1's, or none, in every later
 *     request (`bib`). Pass 1 asks BibTeX all the same and a .bbl arXiv does not make is dropped after it: the host runs
 *     the step within the pass's request, before anything the pass wrote is known here
 *   - each pass is given every file the passes before it returned (Compiled `files`: every file the host saw written, a
 *     rewrite of the same bytes too; pass 1's with every ask's wrapper a class wrote into one taken out, unasked), the latest
 *     copy of each, in place of the paper's own file of that path; never in place
 *     of one of the pass's own (the marked files: a file TeX rewrote there is the original's copy, which would take the marks
 *     away); a file not returned keeps its bytes
 *   - a full pass whose every returned file has the bytes it was given at that path (sameFile: a babel name's marks aside in
 *     the aux and the lists; a file it was given none of is new) is the fixed point latexmk would stop at: it is recorded
 *     `settled` and stands as the base page (finalPass makes no pass after it). Else the next pass, to PASSES TeX passes in
 *     all; the last one unsettled is the marks', and the final pass is made over the files it wrote (as after a `rerun` request)
 *   - a later pass is not started where the host's compile budget (`budget`, ms of its wall across the probe and the passes)
 *     has less left than 1.2 times the longest pass so far: the last one's PDF is kept, not settled
 *   - the `rerun` request for the marked original (`fallback`, answered as it comes, judged by the guard, and the final
 *     pass is made over it) where pass 1 did not run through (not ok — a limit, the budget spent —, stopped short, no closing
 *     line of TeX's: nonstop mode goes on after an error as latexmk -f does: `draft-failed`), where a pass ran through and
 *     returned no files (a host that cannot, or files past its own bound: `no-files`), where pass 1 asks more than one job of biblatex's
 *     (bibStepOf — no bibliography shipped: `aux-jobs`), which latexmk runs and a one-pass request does not, or names a .bib
 *     the project lacks (bibMissing: latexmk skips the bibliography step then, BibTeX does not: `bib-missing`), where the files the next pass would be given (carried and returned, its own aside) are past the
 *     host's `filesBound` (a host holds one pass's files to it: `files-bound`), and where a full pass did not run through or
 *     gave no PDF (`pass-failed`: the `rerun` request is read by the guard, whose remedies a refusal here would skip). The
 *     marked main file always begins with graphicx's draft line (originalFiles); one that did not is the `rerun` request too
 *     (`no-draft-line`)
 */
async function convergeThenMark(
  paper: Paper,
  compile: (req: CompileRequest) => Promise<Compiled>,
  markedNow: () => Map<string, Uint8Array>,
  cm: ConvergeRecord,
  {
    wall,
    budget,
    bound,
    everyPass,
    bib,
    settled,
    seed = null,
    asks = null,
  }: {
    wall: { spent: number; longest: number }
    budget: number | null | undefined
    bound: { count: number; bytes: number } | null | undefined
    /** the `rerun` request for the marked files (markedOfPaper's) */
    everyPass: (own: Map<string, Uint8Array>) => CompileRequest
    /** the bibliography pass 1 settles, told to every later request (markedOfPaper's) */
    bib: { bbl: Map<string, Uint8Array> | null }
    settled: WeakSet<Compiled>
    seed?: ReadonlyMap<string, Uint8Array> | null
    /** the asks pass 1 carries (markedOfPaper `asks`): its files with them, the samples asked, and what to do with the answers */
    asks?: {
      files: () => Map<string, Uint8Array>
      asked: readonly string[]
      answered: (uses: UseAnswers) => void
    } | null
  },
): Promise<Compiled | null> {
  const { main } = paper.project,
    engine = paper.meta.compiler!,
    shipped = !!paper.meta.bbl
  // (the files a pass before the loop wrote, the bibliography's: carried into pass 1 as a pass's are to the next)
  const carried = new Map<string, Uint8Array>(seed ?? [])
  let passes = 0,
    bibSeen: string | null = null
  /** whether the budget leaves room for one more pass as long as the longest compile so far, the probe's included */
  const affordable = () => budget === null || budget === undefined || budget - wall.spent >= 1.2 * wall.longest
  /** the bytes a pass given `own` had at a path: its own file, else the latest carried, else the paper's */
  const givenAt = (own: ReadonlyMap<string, Uint8Array>, p: string) =>
    own.get(p) ?? carried.get(p) ?? paper.fsys.read(p)
  /** the files of every pass after the first, the final pass's (finalMainOf), of the marked files as they are now (reduced
   *  once a marked request died: markedOfPaper's markedAsk); null where the main file has no draft line */
  let made: [Map<string, Uint8Array>, Map<string, Uint8Array> | null] | null = null
  const fullNow = () => {
    const m = markedNow()
    if (made?.[0] !== m) {
      const head = finalMainOf(m.get(main))
      made = [m, head ? new Map(m).set(main, head) : null]
    }
    return made[1]
  }
  /** a pass (the first a draft of the marked files, every later one the final pass's files in full) and the files it was given
   *  as its own: those it was asked with, or their reduced copies where it died and was asked again so */
  const pass = async (draft: boolean, bibtex: boolean | null, given: Map<string, Uint8Array> | null = null) => {
    passes++
    if (draft) cm.drafts++
    else cm.marked++
    const ownNow = () => given ?? (draft ? markedNow() : fullNow()!)
    const c = await compile({
      main,
      engine,
      rerun: false,
      bibtex,
      overrides: new Map([...carried, ...ownNow()]),
      draft,
      files: true,
    })
    return { c: c ?? null, own: ownNow() }
  }
  /** a pass's files carried to the next, and the bibliography step's input where it ran */
  const take = (c: Compiled, bibtex: boolean | null) => {
    for (const [p, b] of c.files!) carried.set(p, b)
    if (bibtex) bibSeen = bibInput(carried)
  }
  /** whether the files the next pass would be given on top of its own (carried + the pass's returned, at paths other than
   *  `own`'s) are within the host's bound (`bound` { count, bytes }, absent: unlimited): a host holds one pass's files to it,
   *  and a set that grew past it across the passes is a frame outside the protocol */
  const fits = (c: Compiled, own: ReadonlyMap<string, Uint8Array>) => {
    if (!bound) return true
    const held = new Map(carried)
    for (const [p, b] of c.files!) held.set(p, b)
    let count = 0,
      bytes = 0
    for (const [p, b] of held)
      if (!own.has(p)) {
        count++
        bytes += b.length
      }
    return count <= bound.count && bytes <= bound.bytes
  }
  const bibtexNext = () => !shipped && !bib.bbl && bibInput(carried) !== bibSeen
  const fallback = async (why: NonNullable<ConvergeRecord['fallback']>) => {
    cm.fallback = why
    // (one `rerun` request for the marked original, answered as it comes: the guard reads it as it reads one made without the loop)
    return compile(everyPass(markedNow()))
  }
  if (!fullNow()) return fallback('no-draft-line')
  // (pass 1 with the asks where they are given: a draft, never the settled pass; its answers taken before any later request is
  // made; one that does not run through asked again without them, so that the asks cost the loop no fallback)
  const asked = asks ? asks.files() : null
  let { c: first } = await pass(true, !shipped, asked)
  if (asks && asked) {
    if (ranThrough(first)) asks.answered(useAnswersOf(first.log, asks.asked))
    else ({ c: first } = await pass(true, !shipped))
  }
  if (!ranThrough(first)) return fallback('draft-failed')
  // (the files pass 1 wrote, handed on with every ask's wrapper a class wrote into one taken out: what the source had there)
  if (asks && first.files) first = { ...first, files: unasked(first.files, asks.asked) }
  if (!first.files) return fallback('no-files')
  const step = shipped ? null : bibStepOf(first.files, main)
  if (step === 'aux-jobs') return fallback(step)
  // (beside another aux's job, the .bbl is BibTeX's of the main one, as arXiv's is: latexmk would run the other too)
  if (!shipped && step !== 'main' && bibMissing(first.files, main, paper.fsys)) return fallback('bib-missing')
  if (step) {
    const path = `${jobName(main)}.bbl`,
      made = first.files.get(path)
    bib.bbl = new Map(step === 'main' && made ? [[path, made]] : [])
    if (step === 'none') {
      first = { ...first, files: new Map(first.files) }
      first.files!.delete(path)
    }
  }
  if (!fits(first, fullNow()!)) return fallback('files-bound')
  take(first, !shipped)
  let last: Compiled | null = null
  while (passes < PASSES && (!last || affordable())) {
    const bibtex = bibtexNext()
    const { c, own } = await pass(false, bibtex)
    if (!ranThrough(c) || !c.pdf?.length) return fallback('pass-failed')
    if (!c.files) return fallback('no-files')
    last = c
    cm.settled = [...c.files].every(([p, b]) => sameFile(p, b, givenAt(own, p)))
    if (cm.settled) {
      take(c, bibtex)
      settled.add(c)
      break
    }
    if (passes < PASSES && affordable() && !fits(c, own)) return fallback('files-bound')
    take(c, bibtex)
  }
  return last
}
