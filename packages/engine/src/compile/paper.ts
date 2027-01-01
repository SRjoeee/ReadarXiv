// A paper's marked compile in one call, made by one implementation for every host: its marked original, whose marks the instrument
// (instrument/instrument.ts) reads, and the base page, one PDF.
//
// The order, and why:
//   1. the mark probe (live.ts probeFiles), compiled in one pass: its log holds TeX's answers about the paper's own macros,
//      which the marked files are written with. Read from its log alone: the probe has no body and so no pages, and a compiler
//      need not call that a success
//   2. the marked original (live.ts originalFiles), one pass at a time, the first a draft and every later one in full, until a
//      pass writes back the files it was given: that pass is the marks' PDF, their log and the base page at once
//   3. it is the paper where TeX came to the document's end with arXiv's pages. Where it did not, it is written once more
//      without the marks on the lines TeX's errors name, and compiled the same way, with no ask, no babel name marked and its
//      own bitmaps, the pixel written for each in the first compile (live.ts BLANK_BITMAPS) being ours too. Where that is not
//      the paper either, the paper is refused, and the host may compile it on another TeX Live tree (handoverOf)
// The compile and the opening are the caller's (a native TeX Live and PDF.js in Node, the TeX page and a worker in a
// browser), so that this imports neither PDF.js nor a `node:*` module.
import { jobName, lastTexLog, latin1, latin1Bytes, normalizePath, texText } from '../source/latex-front.ts'
import { askPlan, BLANK_PNG, blankOf, finalMainOf, openPaper, originalFiles, probeFiles, ranThrough } from './live.ts'
import { bundleUnitsOf } from '../instrument/units.ts'
import { isMemoryError } from '../memory.ts'
import { END_TEX, errorLines, firstError, limitOf, pagesOfLog, texLiveOf, texRan, whyText, wrotePdf } from './guard.ts'
import { DRIVER_OUTPUT_MARK, driverLostInk, driverOutputGiven, driverOutputTruncated } from './base.ts'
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
/** a refused paper's verdict, by which a host hands it to another TeX Live tree (handoverOf): whether its marked original ran
 *  through, whether with fewer or more pages than arXiv's, and the tree's year */
export interface OwnVerdict {
  ran: boolean
  short: boolean
  long?: true
  tree: string | null
}
/** the base page, or why there is none */
export type FinalPass = { pdf: Uint8Array; log: string } | { refused: 'final'; why: string }
/** why a paper has no marked original */
export type MarkedRefusal = 'probe' | 'compile' | 'engine'
/** why madeBibliography made no .bbl */
export type BibliographyKept =
  | 'shipped'
  | 'none'
  | 'biblatex'
  | 'bib-missing'
  | 'engine'
  | 'compile'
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
/** markedOfPaper's options: what the host gives it. `pages`, arXiv's page count, and `sourceDate`, the day arXiv's PDF was made on
 *  (seconds since the epoch), each asked once; any failure of the host's to give one but a failed allocation leaves it unknown */
export interface MarkedCompileOptions {
  compile(req: CompileRequest): Promise<Compiled>
  /** the files the bibliography's pass wrote (madeBibliography `files`), carried into the first pass: a pass less to settle */
  carried?: ReadonlyMap<string, Uint8Array> | null
  pages?: Told
  engines?: readonly string[] | null
  tried?: readonly string[] | null
  sourceDate?: Told
  /** the host's bound on the files one compile is handed over the marked ones; none: no bound */
  filesBound?: { count: number; bytes: number } | null
  compilerOf?: (() => Promise<string | null>) | null
}
type Told = number | (() => number | null | Promise<number | null>) | null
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
/** the marked original (markedOfPaper), or why there is none; each stage's time; the mark probe's log its answers were read from
 *  (`probeLog`, the raw log a host stores beside the instrument); the units left unmarked, where any were (`unmarked`) */
export type Marked =
  | {
      pdf: Uint8Array
      log: string
      options: MarkedOptions
      ms: Record<string, number>
      unmarked?: number[]
      base: FinalPass
      probeLog: string
    }
  | {
      refused: MarkedRefusal
      why?: string
      own?: OwnVerdict
      ms: Record<string, number>
    }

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
 * job's .bbl and loads no biblatex, and every .bib it names is the package's, one pass of the paper's own
 * source as a draft, with the bibliography step (`bibtex`: BibTeX on the job's aux, as the loop's first pass asks it), its
 * files asked. Its `<job>.bbl`, a thebibliography, is the job's .bbl the paper is opened with again (live.ts openPaper): its
 * entries are units after every other (source/latex-front.ts entriesLast), and every compile after this one reads it as a shipped
 * one (`meta.bbl`: written back marked, no BibTeX run over it). The paper's other units must be the same with it and without:
 * every unit before the entries, and the paper's names after them, the bundle's byte for byte (bundleUnitsOf), else the paper
 * stays as it was. Gives { paper, made: { path, bytes }, ms } with the entries, else { kept, ms } with why there are none:
 * `shipped` (the package holds the job's .bbl), `none` (no \\bibliography), `biblatex` (biber's data is no text), `bib-missing`
 * (a .bib it names is not the package's: latexmk -norc runs no BibTeX then, and nor does the marked compile), `engine` (the
 * host runs no such compiler), `compile` (the pass did not run through),
 * `aux-jobs` (biblatex's jobs, more than one: bibStepOf), `biber` (the pass wrote a .bcf), `no-bbl` (no thebibliography, one of
 * no \\bibitem, or one arXiv's converter does not make), `moved` (another unit changed with it), `entries` (an entry the paper opened again reads past its end, over another \\bibitem: 2610.21770v1's entry whose \\href holds a URL's `%3F`, which the
 * front end read as a comment and TeX does not, ran over the 18 entries after it, and marked so their citations were undefined). `compilerOf`, as
 * markedOfPaper's: asked before the pass, and the paper opened again keeps what it said. `files`, beside the .bbl, every file the
 * pass wrote, which the marked compile's pass loop carries into its pass 1 (markedOfPaper `carried`). Throws a HostFailure and a failed
 * allocation, and nothing else
 */
export async function madeBibliography(
  paper: Paper,
  { compile: host, compilerOf = null, engines = null }: Host,
): Promise<
  | { paper: Paper; made: { path: string; bytes: Uint8Array }; files: Map<string, Uint8Array>; ms: number }
  | { kept: BibliographyKept; ms: number }
> {
  const t0 = performance.now(),
    compile = judged(host)
  const done = <R extends object>(r: R) => ({ ...r, ms: Math.round(performance.now() - t0) })
  const { main } = paper.project,
    job = jobName(main)
  const before = bibliographyKept(paper)
  if (before) return done({ kept: before })
  await compilerAsked(paper, compilerOf)
  const engine = paper.meta.compiler!
  if (Array.isArray(engines) && !engines.includes(engine)) return done({ kept: 'engine' })
  const c = await compile({
    main,
    engine,
    rerun: false,
    bibtex: true,
    // (graphicx's draft as the marked original has it, a frame in each image's place; END_TEX, by which the pass is known to have
    // come to the document's end; both on one line before the paper's first)
    overrides: new Map([
      [main, latin1Bytes(`\\PassOptionsToPackage{draft}{graphicx}${END_TEX}${latin1(paper.fsys.read(main)!)}`)],
    ]),
    draft: true,
    files: true,
  })
  if (!ranThrough(c)) return done({ kept: 'compile' })
  const files = c.files!,
    step = bibStepOf(files, main)
  if (step === 'aux-jobs') return done({ kept: 'aux-jobs' })
  if (bibMissing(files, main, paper.fsys)) return done({ kept: 'bib-missing' })
  if (step === 'none') return done({ kept: 'no-bbl' })
  if (files.has(`${job}.bcf`)) return done({ kept: 'biber' })
  const bytes = files.get(`${job}.bbl`)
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
  return done({ paper: again, made: { path, bytes }, files })
}

/**
 * A paper's marked original and base page: the marked compile's last pass, its log and the options instrumentOf reads it with, or
 * why there is none, with the times of the stages that ran. The caller reads it (compiled.ts compiledOf, then front.ts
 * instrumentOf). A HostFailure and a failed allocation go on as themselves; nothing else is thrown.
 *
 * One test says the marked original is the paper: TeX came to the document's end (live.ts ranThrough) with arXiv's pages (with
 * several toplevel sources, at most arXiv's: the first file's pages are arXiv's first). Errors in the log are none: a paper's
 * own are its own, and one of ours that moves no page moves no mark. A mark in a file TeX wrote, or printed as text, is none
 * either: the reader is shown arXiv's page, and ours is read for its places alone.
 *
 * Where it is not, a mark of ours stands where TeX reads no text. Which one, TeX says by the line: the units on the lines its
 * errors name are written as the paper has them, the babel names too, and the paper compiled once more. Where that is not the
 * paper either, it is refused with the last compile's verdict (`own`)
 */
export async function markedOfPaper(
  paper: Paper,
  {
    compile: host,
    carried = null,
    pages = null,
    engines = null,
    tried = null,
    sourceDate = null,
    compilerOf = null,
    filesBound = null,
  }: MarkedCompileOptions,
): Promise<Marked> {
  const ms: Record<string, number> = {},
    compile = judged(host)
  await compilerAsked(paper, compilerOf)
  const { main } = paper.project,
    engine = paper.meta.compiler!
  if (Array.isArray(engines) && !engines.includes(engine))
    return {
      refused: 'engine',
      why: `the paper is compiled by ${engine ?? 'no named engine'}, which the host does not run`,
      ms,
    }
  /** what a stage of ours threw, for the refusal it ends in */
  let threw = ''
  /** a stage, timed; null where it fails or throws, but a failed allocation and a failure of the host's, which go on as themselves
   *  (the run's, never the paper's) */
  const stage = async <T>(name: string, run: () => Promise<T>): Promise<T | null> => {
    const t0 = performance.now()
    try {
      return await run()
    } catch (e) {
      if (isMemoryError(e) || e instanceof HostFailure) throw e
      threw = `: ${(e as { message?: unknown } | null)?.message ?? e}`
      return null
    } finally {
      ms[name] = Math.round(performance.now() - t0) + (ms[name] ?? 0)
    }
  }
  const probe = await stage('probe', async () => {
    const log = lastTexLog(
      (await compile({ main, engine, rerun: false, bibtex: false, overrides: probeFiles(paper) })).log,
    )
    if (!log) return null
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
      log,
    }
  })
  if (!probe)
    return { refused: 'probe', why: whyText(threw ? `the probe threw${threw}` : 'the probe left no log of TeX'), ms }
  const { switches, quiet, texts, decorated, names, lineskip, apart, log: probeLog } = probe,
    complete = completeCalled(paper.units, paper.project?.complete)
  const N = await told(pages),
    date = await told(sourceDate)
  /** the macros the marking gives no point: the probe's, then the first pass's answers, asked where the document uses them */
  let inkless = probe.inkless,
    uses: UseAnswers['texts'] = [],
    unmarked: ReadonlySet<number> = new Set(),
    files = new Map<string, Uint8Array>(),
    spans: Spans = {}
  const asks = askPlan(paper.project, inkSamples(paper.units))
  for (const again of [false, true]) {
    const c = await stage('compile', () =>
      passesOf(paper, (q) => compile(date === null ? q : { ...q, sourceDate: date }), {
        filesOf: (asks) => {
          spans = {}
          files = originalFiles(paper, {
            layout: LAYOUT_CLASSES,
            switches,
            inkless,
            complete,
            apart,
            quiet,
            unmarked,
            names: !again,
            statements: true,
            asks,
            spans,
          })
          return files
        },
        carried: again ? null : carried,
        bound: filesBound,
        blank: !again && engine === 'pdflatex' && paper.fsys.list().some((p) => /\.(?:png|jpe?g)$/i.test(p)),
        asks: again || !asks.asked.length ? null : asks,
        answered: (u) => {
          uses = u.texts ?? []
          inkless = mergeUses(inkless, u)
        },
      }),
    )
    if (!c) return { refused: 'compile', why: whyText(`the compile threw${threw}`), ms }
    const ran = ranThrough(c) && !!c.pdf?.length,
      M = ran && N ? pagesOfLog(c.log) : null,
      short = M !== null && M < N! && (paper.meta.toplevels ?? 1) <= 1,
      long = M !== null && M > N!
    if (ran && !short && !long)
      return {
        pdf: c.pdf!,
        log: lastTexLog(c.log),
        options: {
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
          ...(uses.length ? { told: uses } : {}),
        },
        ms,
        ...(unmarked.size ? { unmarked: [...unmarked] } : {}),
        base: baseOf(c, engine),
        probeLog,
      }
    if (again) {
      const tree = texLiveOf(c.log),
        err = firstError(c.log) ?? (ran ? null : 'TeX states no error, and stops before the end of the document')
      return {
        refused: 'compile',
        why: whyText(
          `on TeX Live ${treesOf(tried, tree).join(' or ')} the paper${paper.meta.documentclass ? ` (${paper.meta.documentclass})` : ''} ${ran ? `makes ${M} pages, arXiv's PDF has ${N}` : 'does not run through'}${err ? `: ${err}` : ''}`,
        ),
        own: { ran, short, ...(long ? { long: true as const } : {}), tree },
        ms,
      }
    }
    unmarked = unitsAt(paper, errorLines(c.log), files, spans.lines!())
  }
  throw new Error('unreachable')
}

/** what the host answers when asked, or null */
async function told(v: Told): Promise<number | null> {
  try {
    const n = typeof v === 'function' ? await v() : v
    return Number.isSafeInteger(n) && n! >= 0 ? n : null
  } catch (e) {
    if (isMemoryError(e)) throw e
    return null
  }
}

/** the units on the lines TeX's errors stop at, in the marked `files` whose line reads as TeX shows it */
function unitsAt(
  paper: Paper,
  errors: ReturnType<typeof errorLines>,
  files: ReadonlyMap<string, Uint8Array>,
  lines: ReturnType<NonNullable<Spans['lines']>>,
): Set<number> {
  const index = new Map(paper.units.map((u, i) => [u, i])),
    texts = [...files].map(([p, b]) => [p, latin1(b).split('\n')] as const),
    out = new Set<number>()
  for (const { line, said } of errors) {
    const read = texts.filter(([, l]) => l[line - 1]?.includes(said)).map(([p]) => p)
    for (const x of lines) if (x.first <= line && x.last >= line && read.includes(x.file)) out.add(index.get(x.unit)!)
  }
  return out
}

/** the last pass as the base page: { pdf, log }, or why it is none. Under `latex` the DVI is drawn by dvipdfmx, and arXiv's by
 *  dvips and ps2pdf: a special dvipdfmx could not draw, a PSTricks picture's, is ink our page lacks and arXiv's has. The host gives
 *  the driver's terminal after TeX's log, behind its own line (base.ts DRIVER_OUTPUT_MARK); where it gives none, or cut it, what the
 *  driver could not draw is not known: no base page */
function baseOf(c: Compiled, engine: string): FinalPass {
  const no = (why: string): FinalPass => ({ refused: 'final', why: whyText(why) })
  if (engine === 'latex' && !driverOutputGiven(c.log))
    return no(`the host gave no output of the final pass's dvipdfmx: its log lacks the line \`${DRIVER_OUTPUT_MARK}\``)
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

/**
 * The marked files (`filesOf`) compiled one pass at a time, until a pass writes back the files it was given (sameFile), to PASSES in
 * all: the first a draft, with the bibliography step after it where the paper ships no .bbl; every later one the whole page
 * (finalMainOf), with that step only where its input moved. Gives the last pass's answer, or the first that did not run through.
 *   - a pass is given every file the passes before it returned, the latest copy of each, over the paper's own of that path but
 *     never over one of the marked files (a file TeX rewrote there would take the marks away)
 *   - the first carries the asks, where there are any; with `blank`, every full one writes a blank pixel for each bitmap (live.ts
 *     BLANK_BITMAPS). One that does not run through with either is run again over the input it was given, without it: nothing it
 *     wrote is taken, and nothing is judged by it. For the pixel, whatever kept the pass from running through, that is the same
 *     request but for the hook and the pixel, it takes none of PASSES (a paper whose files never settle is taken at the last of
 *     them), and the paper's one compile more (markedOfPaper) is not spent on it. What the passes before it wrote stays, those
 *     that ran through with the pixel too, and is not promised to be what they write without it: a paper can write its own main
 *     file's digest there
 *   - the bibliography is arXiv's (bibStepOf): BibTeX once, on the main job, or none, as where it says it has no .bib to read
 */
async function passesOf(
  paper: Paper,
  compile: (req: CompileRequest) => Promise<Compiled>,
  o: {
    filesOf: (asks: AskPlan | null) => Map<string, Uint8Array>
    carried: ReadonlyMap<string, Uint8Array> | null
    asks: AskPlan | null
    bound: MarkedCompileOptions['filesBound']
    blank: boolean
    answered: (uses: UseAnswers) => void
  },
): Promise<Compiled> {
  const { main } = paper.project,
    carried = new Map<string, Uint8Array>(o.carried ?? [])
  let { asks, blank } = o,
    own = o.filesOf(asks),
    draft = true,
    bib = !paper.meta.bbl,
    bibSeen: string | null = null,
    c!: Compiled
  for (let k = 0; k < PASSES; k++) {
    const bibtex = bib && (draft || bibInput(carried) !== bibSeen),
      pixel = blank && !draft
    c = await compile({
      main,
      engine: paper.meta.compiler!,
      rerun: false,
      bibtex,
      overrides: new Map([...carried, ...own, ...(pixel ? blankOf(main, own.get(main)!) : [])]),
      draft,
      files: true,
    })
    // (a pass with the pixel that came to the document's end and left no PDF did not: TeX reads its fonts' files after it)
    const ran = ranThrough(c) && (!pixel || !!c.pdf?.length)
    if (!ran && !asks && !pixel) return c
    if (asks) {
      const { asked } = asks
      asks = null
      if (ran) {
        o.answered(useAnswersOf(c.log, asked))
        c = { ...c, files: unasked(c.files!, asked) }
      }
      own = o.filesOf(null)
    }
    if (!ran) {
      if (pixel) k--
      blank &&= !pixel
      continue
    }
    const files = new Map(c.files!)
    if (pixel) files.delete(BLANK_PNG[0])
    if (draft && bib) {
      const said = files.get(`${jobName(main)}.blg`),
        step = said && /^I couldn't open database file /m.test(latin1(said)) ? 'none' : bibStepOf(files, main)
      if (step === 'none') files.delete(`${jobName(main)}.bbl`)
      bib = step !== 'none' && step !== 'main'
    }
    const settled =
      !draft && [...files].every(([p, b]) => sameFile(p, b, own.get(p) ?? carried.get(p) ?? paper.fsys.read(p)))
    for (const [p, b] of files) carried.set(p, b)
    if (o.bound) held(carried, own, o.bound)
    if (bibtex) bibSeen = bibInput(carried)
    if (settled) break
    if (draft) own.set(main, finalMainOf(own.get(main)!))
    draft = false
  }
  return c
}

/** what stopped the host's compile: a limit of the host's, by the name it gives it (Compiled `limit`; FILES_LIMIT, its bound on the
 *  files); a signal, by its name; its compile threw (the failure's `cause` is what it threw); no TeX ran; a file TeX wrote did not
 *  come back */
export type HostFault =
  | { why: 'limit'; limit: string }
  | { why: 'signal'; signal: string }
  | { why: 'threw' | 'no-tex' | 'no-files' }
/** the limit that is the host's bound on the files TeX writes, one compile's (the host says so, Compiled `limit`) and those the
 *  passes carry together (held) alike */
export const FILES_LIMIT = 'files'
/** what the host gave is no pass of TeX's. It says nothing of the paper, so nothing is made of it, no other compile is asked, and
 *  the prepare ends by throwing it to the host, whose `fault` says which failure to answer it as: a limit on what a paper may write
 *  stands for the paper, and time, a signal and a lost file are the machine's */
export class HostFailure extends Error {
  override readonly name = 'HostFailure'
  readonly fault: HostFault
  constructor(fault: HostFault, message: string, options?: ErrorOptions) {
    super(message, options)
    this.fault = fault
  }
}
const limited = (limit: string) =>
  new HostFailure({ why: 'limit', limit }, `the host's ${limit} limit stopped the compile`)
/** the host's compile, each answer judged before anything reads it (HostFailure) */
const judged =
  (compile: Host['compile']): Host['compile'] =>
  async (q) => {
    let c: Compiled
    try {
      c = await compile(q)
    } catch (e) {
      if (isMemoryError(e)) throw e
      const said = (e as { message?: unknown } | null)?.message ?? e
      throw new HostFailure({ why: 'threw' }, `the host's compile threw: ${said}`, { cause: e })
    }
    const limit = limitOf(c)
    if (limit) throw limited(limit)
    if (c.signal) throw new HostFailure({ why: 'signal', signal: c.signal }, `the compile was ended by ${c.signal}`)
    if (!texRan(c.log)) throw new HostFailure({ why: 'no-tex' }, `the ${q.engine} compile ran no TeX: ${firstLine(c)}`)
    if (q.files && ((c.ok && !c.files) || (!q.draft && !c.pdf?.length && wrotePdf(c.log, jobName(q.main)))))
      throw new HostFailure({ why: 'no-files' }, 'the host did not give back what the compile wrote')
    return c
  }
/** the files TeX wrote that the next pass is handed over the marked ones, within the host's bound on one compile's */
function held(
  carried: ReadonlyMap<string, Uint8Array>,
  own: ReadonlyMap<string, Uint8Array>,
  bound: { count: number; bytes: number },
) {
  const extra = [...carried].filter(([p]) => !own.has(p))
  if (extra.length > bound.count || extra.reduce((n, [, b]) => n + b.length, 0) > bound.bytes)
    throw limited(FILES_LIMIT)
}
/** a compile's first line of what it said, where TeX said nothing: its error, else its log's */
const firstLine = (c: Compiled): string =>
  String(c.error ?? c.log ?? '')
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
/**
 * The host's handover to another TeX Live tree (PDF-READER §19.6), over a refusal's `own` (markedOfPaper): the year of the tree to
 * compile the paper on next, or null: another of the `served` trees (the paper's `declared` year where it is one of them, else the
 * first), unless this tree is the host's `last`. Never on no verdict or one with no year. The tree that makes a paper's layout is
 * then a function of the source and the served trees alone (TeX on a frozen tree is deterministic, and a host's failure is no
 * verdict: HostFailure)
 */
export function handoverOf(
  own: OwnVerdict | null | undefined,
  {
    declared = null,
    served = [],
    last = false,
  }: { declared?: unknown; served?: readonly unknown[]; last?: boolean } = {},
): string | null {
  if (!own || last || (own.ran && !own.short && !own.long)) return null
  const here = yearOf(own.tree)
  if (here === null) return null
  const others = treesOf(served, null).filter((y) => y !== here),
    want = yearOf(declared)
  if (!others.length) return null
  return want !== null && others.includes(want) ? want : others[0]!
}

/** the TeX passes the marked files are compiled in at most (latexmk's max_repeat) */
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
 * arXiv runs BibTeX on each, and a request of ours on the main one alone); else BibTeX once, on the main job, where its own aux names a style and a .bib that is not
 * REVTeX's list of controls alone (`main`), or no BibTeX (`none`). A \bibdata in another aux (multibib, bibunits, chapterbib, an
 * \include) is no job of arXiv's. Null where BibTeX is run as any pass asks it: no aux names a \bibdata, or the main one alone and
 * as arXiv's asks it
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
 *  Over-broad for a .bib of the TeX tree (IEEEabrv): its paper's entries stay the original's */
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

/** the files the first pass wrote with its asks, each holding an ask's wrapper with it taken out (marks.ts withoutAsks:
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
