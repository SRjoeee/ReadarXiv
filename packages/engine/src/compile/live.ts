// The paper's pipeline before any compile (docs/PDF-READER.md §19.3): a paper's files opened into its units (openPaper), and
// the files the prepare compiles from them — the mark probe (probeFiles), the marked original (originalFiles, markedPreamble) —
// with the readings of a compile (ranThrough, stoppedShort, listsMissing, notFound). No translation is set by TeX here: the
// layer draws the translation over our base page, and the web's rows hold it.
import { analyze } from '../source/paper-meta.ts'
import { paperNames, theoremNames } from '../source/paper-names.ts'
import {
  ASK_TEX,
  askable,
  askOf,
  looksAhead,
  CALL_TEX,
  carrySamples,
  CARRY_END_TEX,
  CARRY_TEX,
  classNamesTex,
  DVI_LAYOUT_TEX,
  inkSamples,
  LAYOUT_CLASSES,
  LAYOUT_TEX,
  LAYOUT_TEX_REDUCED,
  layoutMarking,
  leadSamples,
  literalNames,
  markProbeTex,
  POINTS_TEX,
  POINTS_TEX_REDUCED,
  probeSamples,
  STATEMENTS_TEX,
  refKeysOf,
  refsTex,
  regionsTex,
} from '../marks/marks.ts'
import {
  documentBounds,
  DVI_MARK_DEF,
  dviEngine,
  inMemory,
  jobName,
  lastTexLog,
  latin1,
  latin1Bytes,
  loadProject,
  MARK_DEF,
  markUnits,
  patch,
  phPiece,
  texFilesOf,
  texText,
} from '../source/latex-front.ts'
import { completeLog, END_TEX, unbalancedUnits } from './guard.ts'
import type { CompleteGiven, MarkClass, Switches } from '../marks/marks.ts'
import type { Fsys, SourceUnit, UnitSpan } from '../source/latex-front.ts'
import type { UnitLines } from './tex-errors.ts'

/** a compile as the host answers it (the box's, the web runner's, the TeX page's): whether TeX ran, its PDF, the aux and .bbl of
 *  its last pass, its log, its time, its error, the hosts it asked of the network, its passes, the files it wrote, the host's
 *  limit it met where the host says one */
export interface Compiled {
  ok: boolean
  pdf?: Uint8Array | null
  aux?: string | null
  bbl?: string | null
  log?: string
  ms?: number
  error?: string
  network?: string[]
  passes?: number
  files?: Map<string, Uint8Array>
  limit?: string
}
/** what a compile is asked: the main file, the engine, whether to run TeX again, whether to run BibTeX (null: the host's
 *  choice), the files to write over the paper's, a draft, the files written back, the date the source is set at */
export interface CompileRequest {
  main: string
  engine: string
  rerun: boolean
  bibtex: boolean | null
  overrides: Map<string, Uint8Array>
  draft?: boolean
  files?: boolean
  sourceDate?: number
}
/** the paper opened (openPaper): its files, what arXiv would compile, the project read, its units and the facts beside them,
 *  its structural names and its theorem names */
export type Paper = ReturnType<typeof openPaper>
/** the units whose source LaTeX copies as written and sets again elsewhere (the source reader's kinds), where askPlan asks
 *  nothing: a heading's argument, which the .toc holds and every paper that has a contents list sets there, which the running
 *  heads set again on the pages after it (\markboth, \markright) and hyperref's .out makes a bookmark of. An ask writes nothing
 *  into those copies (in a moving argument it expands to nothing), but what was held under TeX is a caption's copies alone. A
 *  caption's argument is asked (round fb10): its copies, the .lof's or the .lot's entry and the title nameref keeps for its
 *  label, are set again only where a paper sets a list of figures or tables or names the caption, and those were held under
 *  every engine and both pinned years (lab/pdf/spikes/ask-cases.mjs: a caption shorter than its line and longer, which LaTeX
 *  measures and sets again, asked once; a short entry; a table's; a figure*; a float page; the caption and subcaption
 *  packages; hyperref with nameref; the lists set): the files the same bytes, the text where it stood, the answer right */
const COPIED: ReadonlySet<string> = new Set(['heading'])
/** where the ink probe's asks stand in a paper's units (askPlan): by unit index, each ask's piece (its index among the unit's
 *  pieces, its source and which of the unit's placeholders of that source it is) and the ask's TeX; and the samples asked, by
 *  their ask's index */
export type AskPlan = {
  at: Map<number, { k: number; src: string; nth: number; ask: string }[]>
  asked: string[]
}
/**
 * Where the ink probe asks each of `samples` where the document uses it (F15, PDF-READER §18.80; the loop's
 * first pass, compile/paper.ts markedOfPaper `asks`): right before its first use in a unit of the paper's own, in the order the
 * units stand, that is safe to ask at. Not in a unit nested in another (it is written inside its outer one, whose use is asked),
 * a heading's argument (COPIED), an algorithm float's body (the front end's `pseudocode`); not a sample whose own
 * groups or conditionals do not close in it (marks.ts askable), nor one whose source spans lines (its copy would move every line
 * after it); not right after a piece that may read it as its argument, past white space (marks.ts looksAhead:
 * `\\urldef\\tempurl`), a later use asked then
 */
export function askPlan(project: Paper['project'], samples: readonly string[]): AskPlan {
  const want = new Set(samples)
  const plan: AskPlan = { at: new Map(), asked: [] }
  const code = new Set(project.pseudocode ?? [])
  project.units.forEach((u, i) => {
    if (u.nested || !u.file || COPIED.has(u.kind) || code.has(i)) return
    const seen = new Map<string, number>()
    u.pieces.forEach((p, k) => {
      if (p.t !== 'ph') return
      const nth = seen.get(p.src) ?? 0
      seen.set(p.src, nth + 1)
      // (nor one whose source spans lines: its copy in the ask would move every line after it, and TeX's \inputlineno with them,
      // which the marks write to the .aux, 2501.14787v1's `\axt@dpseen`: a pass more)
      if (!want.has(p.src) || !askable(p.src) || p.src.includes('\n')) return
      let j = k - 1
      while (j >= 0 && u.pieces[j]!.t === 'text' && !/\S/.test(u.pieces[j]!.s ?? '')) j--
      if (j >= 0 && looksAhead(u.pieces[j])) return
      want.delete(p.src)
      const at = plan.at.get(i) ?? plan.at.set(i, []).get(i)!
      at.push({ k, src: p.src, nth, ask: askOf(plan.asked.length, p.src) })
      plan.asked.push(p.src)
    })
  })
  return plan
}
/** a marked unit with its asks (originalFiles `asks`): each ask right before its piece (the `nth` placeholder of that source) and
 *  before the marks of ours that open it (a placeholder whose source begins `\\axt`), so that no mark is parted from its piece */
function withAsks(u: SourceUnit, asks: readonly { src: string; nth: number; ask: string }[]): SourceUnit {
  const pieces = [...u.pieces]
  for (const a of asks) {
    let n = -1,
      at = -1
    for (let k = 0; k < pieces.length; k++) {
      const p = pieces[k]!
      if (p.t === 'ph' && p.src === a.src && ++n === a.nth) {
        at = k
        break
      }
    }
    if (at < 0) continue
    while (at > 0 && pieces[at - 1]!.t === 'ph' && /^\\axt/.test((pieces[at - 1] as { src: string }).src)) at--
    pieces.splice(at, 0, phPiece(a.ask))
  }
  return { ...u, pieces }
}
/** what originalFiles writes into `spans`: the main file's head of ours (`skip`), the TeX in that head that defines the marks
 *  (`marks`, marksTex), and each unit's lines and bytes, when asked */
export type Spans = { skip?: number; marks?: string; lines?: () => UnitLines<SourceUnit>[] }
/**
 * The TeX that defines every mark the marking writes, as the marked original's head holds it and the mark probe over the marked
 * preamble takes it: MARK_DEF's unit marks, LAYOUT_TEX (`layout`, its full or reduced form) and the head's parts after it
 * (`then`: the statements, the asks), each followed by its DVI form under `latex` (`dvi`), CALL_TEX where a unit states an
 * author's call (`called`), after LAYOUT_TEX whose \axt@set it uses, and CARRY_TEX where the marking writes a carrier, the
 * opening mark of a piece first in the paragraph TeX resumes after a display (`carried`), after LAYOUT_TEX whose marks it wraps,
 * its paragraph end (CARRY_END_TEX) before LAYOUT_TEX, so that it runs before every para/end hook of ours
 */
const marksTex = (dvi: boolean, layout: string, called: boolean, then = '', carried = false): string =>
  MARK_DEF +
  (dvi ? DVI_MARK_DEF : '') +
  (carried ? CARRY_END_TEX : '') +
  layout +
  then +
  (dvi ? DVI_LAYOUT_TEX : '') +
  (called ? CALL_TEX : '') +
  (carried ? CARRY_TEX : '')
/** originalFiles' options */
export type OriginalOptions = {
  spans?: Spans | null
  layout?: readonly MarkClass[] | null
  switches?: Switches | null
  inkless?: readonly string[] | null
  complete?: CompleteGiven | null
  apart?: readonly string[] | null
  /** with `layout`: the pieces TeX's display probe said open no display (readDisplayProbe over carrySamples), the only ones a
   *  carrier stands before (marks.ts CARRY_TEX); none: no carrier */
  quiet?: readonly string[] | null
  unmarked?: ReadonlySet<number> | null
  names?: boolean
  transcode?: boolean
  reduced?: boolean
  statements?: boolean
  /** with `layout`: the ink probe's asks where the document uses each sample (askPlan; the loop's first pass, compile/paper.ts
   *  markedOfPaper `asks`), ASK_TEX in the head; none, or none asked: the bytes as before */
  asks?: AskPlan | null
}

/** Whether a compile's last TeX pass stopped short of the document's end: TeX's fatal errors — an emergency stop (a
 *  file that ended inside an argument, a line asked of no terminal, the job ended with no \\end), its capacity
 *  exceeded, a hundred errors, its own confusion. Whatever PDF it left is part of the paper: XeTeX ships the pages it set
 *  before the stop, and xdvipdfmx makes them a PDF (pdfTeX writes none). A compiler that answers with any PDF it made —
 *  the gates' native one, latexmk -f in nonstop mode — gave 2608.16117's Chinese final, three pages of forty, as set
 *  (its comment never ended: source/latex-front.ts LINE_ENVS); the TeX page's BusyTeX halts on a TeX error, and gives none */
export const stoppedShort = (log: string | null | undefined): boolean =>
  /^(?:! Emergency stop\.|! TeX capacity exceeded, sorry|\(That makes 100 errors; please try again\.\)|! This can't happen|! I can't go on meeting you like this)/m.test(
    lastTexLog(log),
  )
/**
 * Whether a compile ran through, the one test of a compile's success wherever a PDF or a log of it is taken (the marked
 * original and the pass loop's passes, compile/paper.ts): TeX ran (`ok`), and its last pass
 * neither stopped short (stoppedShort) nor ended before the document's end — every compile carries END_TEX, and only a
 * pass that comes to it logs it (completeLog). A pass halted at a TeX error writes no such line, whatever the
 * compiler made of it: a TeX page that took a halted pass's status for a success gave 2610.02069's final as the 18 pages
 * set before the halt, its bibliography empty, every citation "(?, ?)", and the run stored it as whole; a
 * marked original taken on its PDF alone gave 2610.20713's layout from the 7 pages of 15 TL2025 set before its hundredth
 * error. Whether it gave a PDF is the caller's to ask: a draft gives none
 */
export const ranThrough = (c: Compiled | null | undefined): boolean =>
  !!c?.ok && !stoppedShort(c.log) && completeLog(c.log)
/** DRAFT's first line, graphicx's draft option alone: the final pass of the marked original (paper.ts markedOfPaper
 *  `base`) is its files with this line made NO_DRIVER_GROUP, one line, so that no line of them moves */
export const DRAFT_OPTION = '\\PassOptionsToPackage{draft}{graphicx}'
/** The final pass's first line, in DRAFT_OPTION's place: graphicx's drivers for pdfTeX and LuaTeX made to include a PDF as
 *  arXiv's do. pdftex.def 1.2d and luatex.def 1.2f (graphics-def 8d691483be) write a
 *  transparency group, /Group<</S/Transparency/K false/I false>>, on every PDF page they include; arXiv's TeX Live 2025, frozen
 *  with no tlmgr update (info.arxiv.org), holds pdftex.def 1.2c and luatex.def 1.2d, which write none, and the
 *  pinned tree's are the later ones. With the group every figure form of ours differs from arXiv's, so that the delta copies
 *  none of them (2610.30034v1 shipped its whole 5.46 MB base, 0.20 MB as a delta without it; 2610.30875v1 3.73 MB, 0.30 MB),
 *  and poppler draws the figures' lines heavier than arXiv's PDF. Each hook runs once its driver is read and, where the driver
 *  has the switch (\Gread@transgroupfalse defined), makes the include's \Gread@transgrouptrue its \Gread@transgroupfalse: the
 *  final pass is then the compile of the driver with no group, byte for byte. Where the driver has none (TeX Live 2023's) or
 *  is another (XeTeX's xetex.def, the DVI drivers under `latex`), nothing is defined and nothing changes. A name in \csname
 *  needs no \makeatletter, which this line runs before. The marked compile keeps the drivers as they are: its pages are read
 *  for their marks and never shipped, and a group sits in a figure's form, where it moves no mark */
export const NO_DRIVER_GROUP = ['pdftex.def', 'luatex.def']
  .map(
    (def) =>
      `\\AddToHook{file/${def}/after}{\\ifcsname Gread@transgroupfalse\\endcsname\\expandafter\\let\\csname Gread@transgrouptrue\\expandafter\\endcsname\\csname Gread@transgroupfalse\\endcsname\\fi}`,
  )
  .join('')
/** The rest of the final pass's first line where its PDF is read for positions alone (paper.ts `blank`), for pdfTeX: a blank
 *  pixel written in the place of each bitmap \includegraphics sets. pdfTeX decodes and compresses again, in every full pass, a
 *  PNG that is interlaced or holds an alpha, a gamma, a colour space or a background colour. pdftex.def reads a picture's size
 *  with \pdfimage's primitive, keeps the \pdfrefximage that sets it in a macro of the file's name and options, and trims,
 *  clips, scales and turns that macro; TeX writes only what a \pdfrefximage set. So the driver's own reading runs first, over
 *  the paper's own file, and then its macro is made to set BLANK_PNG at the width and height it read. No file of the paper's
 *  changes: what a paper itself asks of one (\pdffilesize, a hash, its bytes) is answered as before. Left as they are:
 *    - a macro that is not the driver's own (\ifx: a paper's or a package's), and a driver without \Gin@attr@hash;
 *    - a PDF under a bitmap's name (its colour depth is 0), whose glyphs are read; a bitmap of one bit, as the pixel is, and
 *      so the pixel itself where a picture is set again;
 *    - a JPEG where the driver does not read one as it reads a PNG (a pdftex.def of the paper's own);
 *    - a picture set by another way in (\pgfimage, a \pdfximage of the paper's).
 *  TeX holds open the file of every picture it has read and not written. \immediate writes the pixel, and closes its file, where
 *  it is read; the paper's own picture, read and never set, stays open to the pass's end. So it does in a draft pass whose
 *  pictures are frames (graphicx's draft option sets one after the picture's size is read), and a host that has the files for
 *  that draft has them here, but for the pixel's own and the PDF's. A draft that sets its pictures all the same (graphicx's
 *  final option, a picture's draft=false), closing them page by page, or that never reads them (nccpic's) says nothing of it: a
 *  full pass that dies of too many, as of anything else, is asked again without these lines (reducedFiles) */
export const BLANK_BITMAPS = [
  '\\makeatletter\\def\\axt@bitmap#1{\\axt@read{#1}\\edef\\axt@made{\\pdfrefximage\\the\\pdflastximage}',
  '\\expandafter\\ifx\\csname#1 image\\Gin@attr@hash\\endcsname\\axt@made\\ifnum\\pdflastximagecolordepth>\\@ne',
  '\\immediate\\pdfximage width\\csname#1 width\\Gin@attr@hash\\endcsname height\\csname#1 height\\Gin@attr@hash\\endcsname{axt-blank.png}',
  '\\expandafter\\xdef\\csname#1 image\\Gin@attr@hash\\endcsname{\\pdfrefximage\\the\\pdflastximage}\\fi\\fi}',
  '\\AddToHook{file/pdftex.def/after}{\\ifdefined\\Gin@attr@hash\\ifx\\Gread@jpg\\Gread@png\\let\\Gread@jpg\\axt@bitmap\\fi',
  '\\let\\axt@read\\Gread@png\\let\\Gread@png\\axt@bitmap\\fi}\\makeatother',
].join('')
/** the file BLANK_BITMAPS sets, at the package's root, where TeX runs: one grey pixel of one bit */
export const BLANK_PNG: readonly [string, Uint8Array] = [
  'axt-blank.png',
  latin1Bytes(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABAQAAAAA3bvkkAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==')),
]
/** images as frames of their own size (graphicx's draft), each frame's corners marked — g<n>a and g<n>b at its left and
 *  right ends on its baseline, g<n>t at its top right, n counting \includegraphics in the order TeX runs them — so that
 *  the reader lays the left's figure over its frame (session.mjs leftFor). A transformed include (\rotatebox or
 *  \resizebox around it, angle=) turns or scales its frame and not the marks, whose rectangle then has the size of no
 *  figure on the left, and the reader leaves that frame as it is */
const DRAFT = `${[
  DRAFT_OPTION,
  '\\makeatletter\\AddToHook{package/graphics/after}{\\newcount\\axt@g\\let\\axt@setfile\\Gin@setfile%',
  '\\def\\Gin@setfile#1#2#3{\\leavevmode\\global\\advance\\axt@g\\@ne\\axtmark{g\\the\\axt@g a}\\axt@setfile{#1}{#2}{#3}%',
  '\\axtmark{g\\the\\axt@g b}\\rlap{\\raise\\Gin@req@height\\hbox{\\axtmark{g\\the\\axt@g t}}}}}\\makeatother',
].join('\n')}\n`
/** where the main file's \\begin{document} stands as TeX finds it (source/latex-front.ts documentBounds: none in a comment, a
 *  definition or a filecontents), -1 where it has none: what goes before the document goes there */
const beginDocument = (text: string): number => documentBounds(text).begin
/** an aux's lines of one command, those whose braces close on the line: a line cut short would stop TeX reading the
 *  aux it is given */
const auxLines = (aux: string | null | undefined, command: string): string =>
  (aux ?? '')
    .split('\n')
    .filter((l) => l.startsWith(`\\${command}{`) && closed(l))
    .join('\n')
const closed = (line: string): boolean => {
  let depth = 0
  for (const c of line.replace(/\\./g, ''))
    if (c === '{') depth++
    else if (c === '}' && --depth < 0) return false
  return depth === 0
}
/** the lists a pass writes at its end from an aux's \@writefile{<ext>}{<entry>} lines (LaTeX's \enddocument), by
 *  extension: \tableofcontents's toc, \listoffigures' lof, \listoftables' lot, any list a package keeps so (backref's
 *  brf) — each line's entry, in order */
const listsOf = (aux: string | null | undefined): Map<string, string> => {
  const out = new Map<string, string>()
  for (const [, ext, entry] of auxLines(aux, '@writefile').matchAll(/^\\@writefile\{(\w+)\}\{(.*)\}$/gm))
    out.set(ext!, `${out.get(ext!) ?? ''}${entry}\n`)
  return out
}
/** TeX writes its log in lines of 79 characters at most, a warning about a long key over two: joined again (a line of
 *  79 of its own is joined to the next too, so what is looked for in it is not anchored to a line's start) */
const unwrapped = (log: string): string => log.replace(/^(.{79})\n/gm, '$1')
/** whether a pass set a contents list from nothing: one its aux writes (listsOf) whose file the pass did not find
 *  (LaTeX's \@input: "No file <job>.<ext>."), as a pass does that was given no aux of its own —
 *  the list set empty, every unit after it early by its height. `main`, the project's main file (the job's name) */
export const listsMissing = (r: { log?: string; aux?: string | null }, main: string): boolean => {
  const log = unwrapped(lastTexLog(r.log))
  return [...listsOf(r.aux).keys()].some((ext) => log.includes(`No file ${jobName(main)}.${ext}.`))
}
/** the files a compile's last pass looked for and did not find, as LaTeX's \@input says it ("No file <name>.": a list,
 *  the bibliography, the index; biblatex's bibliography says so too) */
export const notFound = (log: string | null | undefined): Set<string> =>
  new Set([...unwrapped(lastTexLog(log)).matchAll(/No file (\S+?)\.(?=\s|$)/g)].map((m) => m[1]!))

/** a paper's files (Map path → bytes) → what the pipeline works on: its units, and beside them which of them are written inside a
 *  float (`inFloat`, their indices, latex-front.ts loadProject's), each caption's float type (`floatTypes`, [index, type]), the
 *  units of an algorithm float's body (`pseudocode`, their indices), each table block's text cells (`tableBlocks`, R4: a cell's
 *  units by their indices, or `name`) and the order TeX sets them in where it is not theirs
 *  (`texOrder`, their indices in that order, or null: an author block's later units and the bibliography's entries are numbered
 *  after the rest, source/latex-front.ts entriesLast). No unit is kept here: which units are kept as written is decided
 *  later, from these facts (instrument/instrument.ts unitFactsOf, PDF-READER §18.72) */
export function openPaper(files: ReadonlyMap<string, Uint8Array>) {
  const fsys = inMemory(files)
  const meta = analyze(fsys)
  if (!meta.main) throw new Error('no main file')
  const project = loadProject(fsys, meta.main, { tables: true })
  // (the structural names its TeX prints that no package names in every target: units of their own in the bundle, after its
  // source's, sent to the translator once: source/paper-names.ts, bundleUnitsOf)
  const texts = texFilesOf(fsys, meta.main),
    names = paperNames(texts)
  // (the printed names of its theorem-like environments among them, the label forms of its heads: own/own.ts ownOf's
  // `names`)
  return {
    fsys,
    meta,
    project,
    units: project.units,
    inFloat: project.inFloat,
    floatTypes: project.floatTypes ?? [],
    pseudocode: project.pseudocode ?? [],
    tableBlocks: project.tableBlocks ?? [],
    texOrder: project.texOrder ?? null,
    names,
    theoremNames: theoremNames(texts),
  }
}

/**
 * The definitions a paper's .bbl makes for itself (`<job>.bbl`, the one TeX reads: shipped or made, compile/paper.ts
 * madeBibliography), in the lines before its first entry (`\\bibitem`, harvard's `\\harvarditem`), in their order, as the styles
 * write them: a `\\providecommand` (an elsarticle .bbl's `\\providecommand{\\DOIprefix}{doi:}`); a `\\newcommand`, set as a
 * `\\providecommand` (alpha's `\\etalchar`: where the paper defined it before, the .bbl's \\newcommand is an error and the paper's
 * stands); a conditional that defines what is undefined, whole, both its branches (natbib's
 * `\\expandafter\\ifx\\csname natexlab\\endcsname\\relax\\def\\natexlab#1{#1}\\fi`, and its
 * `\\expandafter\\ifx\\csname urlstyle\\endcsname\\relax \\providecommand{\\doi}[1]{doi: #1}\\else \\providecommand{\\doi}{…\\Url}\\fi`,
 * whose two \\doi TeX tells apart by whether the paper loads url; Springer's `\\ifx \\bisbn \\undefined \\def \\bisbn #1{…}\\fi`);
 * `\\@ifundefined{X}{…}{…}`, whole; and a `\\def` or `\\let` of its own, set only where its name is undefined (MNRAS's `\\mn@doi`,
 * REVTeX's `\\let\\auto@bib@innerbib\\@empty`), so that no definition of the paper's is replaced before the body's samples. TeX
 * reads them where \\bibliography stands, so the mark probe, set right after \\begin{document}, knew none of the entries' own
 * macros: their calls an error there, no answer and no text (2010.11929v2's `\\doi{…}`, 2608.25210v2's `\\natexlab{a}`). Read as
 * TeX reads the .bbl: a comment (an unescaped `%` to its line's end) taken out with its line's end and the next line's leading
 * blanks, so that neither a commented-out definition nor a brace in a comment counts; and one read under `\\makeatletter` given
 * in it again, `@` a letter as it was there. Anything else of the head (a length, a \\renewcommand, which
 * would replace the paper's own, a group, whose definitions are its own) is passed over. '' where the paper has no .bbl, or none
 */
export function bblProvides(fsys: Fsys, main: string): string {
  const path = `${jobName(main)}.bbl`
  if (!fsys.list().includes(path)) return ''
  const text = uncommentedTex(texText(fsys.read(path)!)),
    end = text.search(/\\(?:bibitem|harvarditem)(?![A-Za-z@])/)
  const head = end < 0 ? text : text.slice(0, end),
    out: string[] = []
  /** `re` (sticky) matched at `i`, or null */
  const at = (re: RegExp, i: number): RegExpExecArray | null => {
    re.lastIndex = i
    return re.exec(head)
  }
  /** where `@` is a letter in the head: after a \\makeatletter, before the \\makeatother after it */
  const letters = (i: number) => {
    const a = head.lastIndexOf('\\makeatletter', i),
      o = head.lastIndexOf('\\makeatother', i)
    return a >= 0 && a > o
  }
  const put = (i: number, tex: string) => out.push(letters(i) ? `\\makeatletter${tex}\\makeatother ` : tex)
  /** the end past the balanced group that opens at `i` (white space before it passed over), or -1 where there is none or it
   *  runs off the head */
  const group = (i: number) => {
    i += at(BLANKS, i)![0].length
    if (head[i] !== '{') return -1
    for (let j = i, depth = 0; j < head.length; j++) {
      if (head[j] === '\\') j++
      else if (head[j] === '{') depth++
      else if (head[j] === '}' && --depth === 0) return j + 1
    }
    return -1
  }
  /** the end past the conditional that opens at `i`, at its matching \\fi (the primitive conditionals nested in it counted), or -1:
   *  also where a word that may be a conditional of a package's or a \\newif's (\\ifpdf, \\if@foo) stands in it before its end, whose
   *  \\fi no reading of the head alone tells from the guard's, the block then passed over head by head */
  const conditional = (i: number) => {
    // biome-ignore lint/suspicious/noAssignInExpressions: each conditional's match taken in the loop's test (the module's own form)
    for (let depth = 0, m: RegExpExecArray | null; (m = at(IF_FI, i)); i = m.index + m[0].length) {
      if (m[1] === 'fi') {
        if (--depth === 0) return m.index + m[0].length
      } else if (m[1] !== undefined) depth++
      else if (m[2]?.startsWith('if')) return -1
    }
    return -1
  }
  for (let i = 0, m: RegExpExecArray | null, e: number; i < head.length; i = e) {
    // biome-ignore lint/suspicious/noAssignInExpressions: each reading's match and end taken in its test (the module's own form)
    if ((m = at(COMMAND, i)) && (e = group(i + m[0].length)) > 0)
      put(i, `\\providecommand${m[1]}${head.slice(i + m[0].length - m[2]!.length, e)}`)
    // biome-ignore lint/suspicious/noAssignInExpressions: the reading's match and end taken in its test (the module's own form)
    else if (at(CONDITIONAL, i) && (e = conditional(i)) > 0) {
      // (one that defines nothing, or replaces a definition, passed over whole)
      const body = head.slice(i, e)
      if (DEFINES.test(body) && !RENEWS.test(body)) put(i, body)
      // biome-ignore lint/suspicious/noAssignInExpressions: the reading's match and end taken in its test (the module's own form)
    } else if ((m = at(IFUNDEFINED, i)) && (e = [0, 1, 2].reduce((j) => (j > 0 ? group(j) : j), i + m[0].length)) > 0)
      put(i, head.slice(i, e))
    // biome-ignore lint/suspicious/noAssignInExpressions: the reading's match and end taken in its test (the module's own form)
    else if ((m = at(DEF, i)) && (e = group(i + m[0].length)) > 0)
      put(i, `\\ifx${m[1]}\\undefined${head.slice(i, e)}\\fi `)
    // biome-ignore lint/suspicious/noAssignInExpressions: the reading's match and end taken in its test (the module's own form)
    else if ((m = at(LET, i))) put(i, `\\ifx${m[1]}\\undefined${head.slice(i, (e = i + m[0].length))}\\fi `)
    // (anything else: a group passed over whole, a control sequence or a character one at a time)
    else if (head[i] === '{') e = ((g) => (g > 0 ? g : head.length))(group(i))
    else e = i + (at(TOKEN, i)?.[0].length ?? 1)
  }
  return out.join('')
}
const BLANKS = /\s*/y
// biome-ignore format: its flags as the module writes them (the formatter would sort them, another literal)
const TOKEN = /\\(?:[A-Za-z@]+|.)/ys
/** a \\providecommand or \\newcommand up to its body: [1] its star, [2] its name, arity and default */
// biome-ignore format: its flags as the module writes them (the formatter would sort them, another literal)
const COMMAND =
  /\\(?:provide|new)command(\*?)(\s*(?:\{\s*\\(?:[A-Za-z@]+|.)\s*\}|\\(?:[A-Za-z@]+|.))\s*(?:\[\s*\d\s*\]\s*)?(?:\[[^\]]*\]\s*)?)(?=\{)/ys
/** a conditional on whether a name is defined: natbib's \\expandafter\\ifx\\csname, `\\ifx\\X\\undefined`, amsplain's `\\ifx\\undefined\\X`, e-TeX's */
const CONDITIONAL =
  /\\expandafter\s*\\ifx\s*\\csname|\\ifx\s*\\(?:[A-Za-z@]+|.)\s*\\(?:undefined|relax|@undefined)(?![A-Za-z@])|\\ifx\s*\\(?:undefined|@undefined)\s*\\(?:[A-Za-z@]+|.)|\\if(?:defined|csname)(?![A-Za-z@])/y
/** the next primitive conditional ([1] `if…`) or \\fi ([1] `fi`), or any other control sequence passed over ([2] its word) */
// (the conditionals: TeX's seventeen and e-TeX's three, \ifdefined, \ifcsname and \iffontchar, every one a primitive)
// biome-ignore format: its flags as the module writes them (the formatter would sort them, another literal)
const IF_FI =
  /[^\\]*\\(?:(if(?:x|cat|num|dim|odd|vmode|hmode|mmode|inner|void|hbox|vbox|eof|true|false|case|defined|csname|fontchar)?|fi)(?![A-Za-z@])|([A-Za-z@]+)|.)/ys
const DEFINES = /\\(?:providecommand|newcommand|[gex]?def|let)(?![A-Za-z@])/
const RENEWS = /\\renewcommand(?![A-Za-z@])/
const IFUNDEFINED = /\\@ifundefined(?![A-Za-z@])/y
/** a \\def (\\gdef, \\edef, \\xdef) up to its body: [1] its name (not a \\csname's, whose name is no token to test); the parameter text
 *  after it */
// biome-ignore format: its flags as the module writes them (the formatter would sort them, another literal)
const DEF =
  /\\[gex]?def(?![A-Za-z@])\s*(\\(?!csname(?![A-Za-z@]))(?:[A-Za-z@]+|.))[^{}\\]*(?:\\(?:[A-Za-z@]+|.)[^{}\\]*)*?(?=\{)/ys
/** a \\let: [1] its name, then an optional `=` and the one token it is let to */
// biome-ignore format: its flags as the module writes them (the formatter would sort them, another literal)
const LET = /\\let(?![A-Za-z@])\s*(\\(?!csname(?![A-Za-z@]))(?:[A-Za-z@]+|.))\s*=?\s*(?:\\(?:[A-Za-z@]+|.)|[^\s\\{}])/ys
/** a TeX source with its comments taken out as TeX reads them: from an unescaped `%` (an even number of backslashes before it) to
 *  its line's end, that line's end and the next line's leading blanks with it (TeX skips the blanks a line begins with) */
const uncommentedTex = (t: string): string => t.replace(/(?<!\\)((?:\\\\)*)%[^\n]*(?:\n[ \t]*)?/g, '$1')
/** the mark probe's file: the layout marks' TeX (MARK_DEF, LAYOUT_TEX), the preamble and, after \begin{document}, the mark probe
 *  (marks/marks.ts markProbeTex: what the paper's own citation and footnote commands do with a mark and with what
 *  follows them), whose answers (readMarkProbe, over `probeSamples(paper.units, paper.project.complete)`) are the paper's own switch, and what
 *  each of its macros sets (readInkProbe, over `inkSamples(paper.units)`; and its units' leads, last: leadSamples); under
 *  `latex` (source/latex-front.ts dviEngine), each
 *  followed by its DVI marks (DVI_MARK_DEF, marks/marks.ts DVI_LAYOUT_TEX), so that the probe asks TeX about the marks the DVI
 *  compile sets */
export function probeFiles(
  paper: Paper,
  { preamble = null }: { preamble?: { text: string; marks: string } | null } = {},
): Map<string, Uint8Array> {
  const { fsys, project } = paper
  // (the main file as the front end reads it, its line ends TeX's: read raw, a lone-CR preamble's first comment hid its
  // \begin{document}, and the probe was the whole document and a second one)
  const text = texText(fsys.read(project.main)!)
  const at = beginDocument(text)
  const probe = `${bblProvides(fsys, project.main)}${markProbeTex(probeSamples(project.units, project.complete), inkSamples(project.units), leadSamples(project.units), carrySamples(project.units))}`
  return new Map([
    [
      project.main,
      latin1Bytes(
        `${probeHead(paper, preamble)}${END_TEX}${preamble !== null ? preamble.text : text.slice(0, at)}\\begin{document}${probe}\\end{document}\n`,
      ),
    ],
  ])
}
/** the mark probe's head: the TeX that defines the marks (marksTex), the class names' wraps; over the marked preamble
 *  (`preamble`), the marked original's own marksTex, so that every mark that preamble carries is defined as the marked compile
 *  defines it */
const probeHead = ({ fsys, meta }: Paper, preamble: { marks: string } | null): string =>
  (preamble ? preamble.marks : marksTex(dviEngine(meta?.compiler), LAYOUT_TEX, false)) + classNamesTex(texsOf(fsys))
/** the text of each of the paper's TeX files (a class's own name it calls: marks/marks.ts classNamesTex) */
const texsOf = (fsys: Fsys): string[] =>
  fsys
    .list()
    .filter((p) => /\.(?:tex|ltx)$/i.test(p))
    .map((p) => latin1(fsys.read(p) ?? new Uint8Array()))
/**
 * The paper's preamble as the marked original writes it, for the mark probe (probeFiles `preamble`): the main file's text up to its
 * \begin{document} with the layout marks (originalFiles `layout`), every class marked as no probe's
 * answer takes one off, `complete` as the marked original's, no babel name wrapped, a unit whose writing changes its file's brace
 * balance written as the paper's own (guard.ts unbalancedUnits) — so that TeX reads the units the preamble holds, marked,
 * where the marked compile will, before it: a class's command that reads its argument as data raises its errors at our marks
 * there (2610.37668v1's myarxiv `\author`, a name's initials taken through a `\csname`). With the TeX of the marked original's
 * head that defines the marks (`marks`: originalFiles' marksTex, which the probe takes for its own, so that every mark the
 * preamble carries is defined as in the marked compile, an author's call's CALL_TEX among them), the line of the probe's main
 * file it begins on (`first`: the probe's head before it) and its last (`last`). Null where no unit of the main file stands in
 * its preamble: the probe is the paper's own preamble's, byte for byte as before
 */
export function markedPreamble(
  paper: Paper,
  { complete = null }: { complete?: CompleteGiven | null } = {},
): { text: string; marks: string; first: number; last: number } | null {
  const { project } = paper
  // (no unit of the main file before its \begin{document} as the front end read it: nothing to write)
  const own = project.files?.get(project.main)
  if (typeof own === 'string') {
    const end = beginDocument(own)
    if (!project.units.some((u) => u.file === project.main && u.start < end)) return null
  }
  const write = (unmarked: ReadonlySet<number> | null) => {
    const sp: Spans = {}
    return {
      files: originalFiles(paper, {
        layout: LAYOUT_CLASSES,
        complete,
        names: false,
        ...(unmarked?.size ? { unmarked } : {}),
        spans: sp,
      }),
      sp,
    }
  }
  let { files, sp } = write(null)
  const balance = unbalancedUnits(paper, files, sp.lines!(), sp.skip!)
  if (balance.units.size) ({ files, sp } = write(balance.units))
  const text = latin1(files.get(project.main)!),
    body = text.slice(sp.skip),
    at = beginDocument(body)
  if (!sp.lines!().some((x) => x.file === project.main && x.from !== undefined && x.from - sp.skip! < at)) return null
  const preamble = body.slice(0, at),
    marks = sp.marks!
  const first = (probeHead(paper, { marks }) + END_TEX).split('\n').length
  return { text: preamble, marks, first, last: first + preamble.replace(/\n$/, '').split('\n').length - 1 }
}

/** the original with unit marks, as its own engine sets it (images as frames change no place on the page). `spans`, an object, gets
 *  `lines()`: each unit's lines and bytes in the files as written ({ file, unit, first, last, from, to }), worked out when
 *  asked — where the paper's own errors stand (compile/guard.ts). With
 *  `layout`, a list of classes (marks/marks.ts), the layout marks too: the units marked by layoutMarking, each
 *  placeholder of those classes and each cell and heading, and LAYOUT_TEX after MARK_DEF; `spans` names the paper's own
 *  units; `switches`, the paper's own switch (marks/marks.ts readMarkProbe: TeX's answers to the mark probe), the
 *  marks taken off where TeX said they change what follows, and where it gave no answer; without `switches`, the marks
 *  as before; `inkless`, the paper's macros TeX said set no ink (readInkProbe), given no mark; `complete`, the paper's macros
 *  that read nothing past their arguments (marks/marks.ts completeCalled), and `apart`, those whose box TeX began with no
 *  character (readInkApart), as layoutMarking takes them; and a babel name a style
 *  writes literally wrapped as the macro's text is (marks/marks.ts literalNames). Without `layout`, the bytes as
 *  before. With `layout`, the layout guard's two remedies (compile/guard.ts): `unmarked`, unit indices each written as
 *  the paper's own bytes (patch `asSource`: no mark, no layout mark, no span), and `names` false, no babel name marked
 *  (none wrapped literally, LAYOUT_TEX's \axt@nmall made \relax on LAYOUT_TEX's own line: NAMES_OFF).
 *  Neither given: the bytes as before. Under `latex` (source/latex-front.ts dviEngine: arXiv's DVI compiler), MARK_DEF and
 *  LAYOUT_TEX each followed by its DVI marks (DVI_MARK_DEF, marks/marks.ts DVI_LAYOUT_TEX: xdvipdfmx's specials where pdfTeX
 *  writes no PDF), on the lines they follow: no line of the paper moves; every other engine's bytes as before. `transcode`
 *  (off with `layout`: the layout compile, its pass loop's passes, our base page): a file of a declared Latin-1 family encoding
 *  that is not UTF-8 (project.transcode) is written as the paper's own bytes, under the paper's own \\usepackage[…]{inputenc},
 *  as every other file is. On, patch writes it as UTF-8, which only a translation of the source could have (this switches no
 *  inputenc option): 2610.20581's latin1 source, transcoded under its own inputenc, set each é as Ã© and each no-break
 *  space in math as a \\^ error, 74 errors and a page more than arXiv's. On by default without `layout`.
 *  `reduced` (with `layout`: a reduced marked compile, DESIGN §16's Q2): no TeX of an optional class of points
 *  (marks/marks.ts POINT_CLASSES, LAYOUT_TEX_REDUCED), on the one line it stands on, so that no line moves; without `layout` the
 *  bytes as before. `statements` (with `layout`: the prepare's marked compile, compiled.ts compiledOf): the
 *  separations, measures, forced breaks and whole-page brackets of marks.ts STATEMENTS_TEX, right after the layout marks
 *  on their line, none in a reduced compile (they state no ownership and no text); off, the bytes as before */
export function originalFiles(
  { fsys, project: read, meta }: Paper,
  {
    spans = null,
    layout = null,
    switches = null,
    inkless = null,
    complete = null,
    apart = null,
    quiet = null,
    unmarked = null,
    names = true,
    transcode = !layout,
    reduced = false,
    statements = false,
    asks = null,
  }: OriginalOptions = {},
): Map<string, Uint8Array> {
  // (the paper's own bytes: patch transcodes no file)
  const project = !transcode && read.transcode?.size ? { ...read, transcode: new Set<string>() } : read
  const base = markUnits(project.units)
  const raw: UnitSpan[] | null = spans ? [] : null
  let out: Map<string, Uint8Array>,
    patched: Map<string, Uint8Array> | null = null,
    called = false,
    carried = false
  if (layout) {
    const laid = layoutMarking(project.units, layout, { switches, inkless, complete, apart, quiet })
    // (the asks, where given, in the marked units: each before its piece and the marks that open it, the marks as they were)
    const asked = asks?.asked.length ? asks : null
    const of = new Map<SourceUnit, SourceUnit>()
    const marked = asked
      ? {
          units: laid.units.map((u, i) => {
            const a = asked.at.get(i)
            if (!a) return u
            const v = withAsks(u, a)
            of.set(v, u)
            return v
          }),
          mark: (u: SourceUnit) => laid.mark(of.get(u) ?? u),
        }
      : laid
    const paperOf = new Map(marked.units.map((c, i) => [c, project.units[i]]))
    // (an author's call the source states, \axtcall: its definition in the head, CALL_TEX)
    called = marked.units.some((u) => !!marked.mark(u)?.call)
    // (a carrier the marking writes, \axtpmd: its TeX in the head, CARRY_TEX)
    carried = marked.units.some((u) =>
      u.pieces.some((p) => p.t === 'ph' && /^(?:\\protect)?\\axtpmd\{/.test(p.src ?? '')),
    )
    const asSource = unmarked
      ? (new Set([...unmarked].map((i) => marked.units[i]).filter(Boolean)) as Set<SourceUnit>)
      : null
    out = patch({ ...project, units: marked.units }, { mark: marked.mark, spans: raw, asSource })
    for (const x of raw ?? []) {
      x.unit = paperOf.get(x.unit) ?? x.unit
      if (x.outer) x.outer = paperOf.get(x.outer) ?? x.outer
    }
    // (the files as patch wrote them, the units' bytes in them, before the names' wraps below move what follows a wrap)
    patched = spans ? new Map(out) : null
    // a babel name a style writes literally in the construct its macro names (marks/marks.ts literalNames), in any of the
    // package's style, class and source files (the main file's preamble), wrapped as the macro's own text is: no line
    // of any file gains or loses a line
    if (names)
      for (const path of fsys.list()) {
        // (a file TeX reads as source, as guard.ts reads one: latex.ltx's .tex, cls, sty and its own .ltx)
        if (!/\.(?:sty|cls|tex|ltx)$/i.test(path)) continue
        const bytes = out.get(path) ?? fsys.read(path)
        if (!bytes) continue
        const text = latin1(bytes),
          at = path === project.main ? beginDocument(text) : text.length
        const wrapped = literalNames(text.slice(0, at))
        if (wrapped !== text.slice(0, at)) out.set(path, latin1Bytes(wrapped + text.slice(at)))
      }
  } else {
    out = patch(project, { mark: base, spans: raw })
    patched = spans ? new Map(out) : null
  }
  const dvi = dviEngine(meta?.compiler)
  // (with `layout`, each reference's item and its name asked of TeX at the document's end: marks.ts refsTex, none for a paper with
  // no reference, whose bytes stay as they were)
  const marks = layout
    ? marksTex(
        dvi,
        reduced ? LAYOUT_TEX_REDUCED : LAYOUT_TEX,
        called,
        (statements && !reduced ? STATEMENTS_TEX : '') + (asks?.asked.length ? ASK_TEX : ''),
        carried,
      )
    : MARK_DEF + (dvi ? DVI_MARK_DEF : '')
  const head =
    DRAFT +
    marks +
    (layout
      ? (names ? classNamesTex(texsOf(fsys)) : NAMES_OFF) +
        regionsTex(project.codeEnvs, project.codeBodies) +
        refsTex(refKeysOf(project.units))
      : '') +
    END_TEX
  out.set(project.main, latin1Bytes(head + latin1(out.get(project.main)!)))
  // (`skip`: the main file's head of ours, before the paper's first byte; `marks`, the TeX in it that defines the marks)
  if (spans) {
    let found: UnitLines<SourceUnit>[] | null = null
    spans.skip = head.length
    spans.marks = marks
    spans.lines = () => (found ??= unitLines(raw!, patched!, out, project.main, head.length))
  }
  return out
}
/** a marked request's files reduced (DESIGN §16's Q2; compile/paper.ts markedOfPaper `reduce`): its main file's points'
 *  TeX without the optional classes' (POINTS_TEX_REDUCED in POINTS_TEX's place) and without the statements after them (the bytes
 *  originalFiles `reduced` writes), a full pass's without BLANK_BITMAPS and the pixel it sets, so that it writes the paper's own
 *  bitmaps; every other file, the carried ones among them, as it is; a main file of no layout marks as it is */
export function reducedFiles(files: ReadonlyMap<string, Uint8Array>, main: string): Map<string, Uint8Array> {
  const out = new Map(files),
    bytes = files.get(main)
  out.delete(BLANK_PNG[0])
  if (bytes) {
    const text = latin1(bytes).replace(BLANK_BITMAPS, '').split(POINTS_TEX).join(POINTS_TEX_REDUCED)
    // (and the statements after the layout marks, which state no ownership and no text: originalFiles writes none reduced)
    const statements = LAYOUT_TEX_REDUCED + STATEMENTS_TEX
    out.set(main, latin1Bytes(STATEMENTS_TEX ? text.split(statements).join(LAYOUT_TEX_REDUCED) : text))
  }
  return out
}
/** the babel names' marks off (originalFiles `names` false): NAMES_TEX's wrapper (\axt@nmall, which begindocument/end and
 *  babel's afterextras call) made \relax, so that no name macro is wrapped. On LAYOUT_TEX's line: no line of the paper moves */
const NAMES_OFF = '\\makeatletter\\let\\axt@nmall\\relax\\makeatother'

/**
 * Each unit's range as patch wrote it, found again in the file as written — this function's edits (the preamble's additions)
 * come after patch, and leave the units' bytes as they are —, in order from the last one's end, as the lines it stands on
 * (1-based) and its bytes: { file, unit, first, last, from, to }; a nested unit where it stands in the unit it is written in
 * (`outer`, found before it). The main file is searched past the TeX put before the paper (`skip` bytes); a unit not found
 * again is left out
 */
function unitLines(
  raw: readonly UnitSpan[],
  patched: ReadonlyMap<string, Uint8Array>,
  out: ReadonlyMap<string, Uint8Array>,
  main: string,
  skip: number,
): UnitLines<SourceUnit>[] {
  const byFile = new Map<string, UnitSpan[]>()
  for (const x of raw) (byFile.get(x.file) ?? byFile.set(x.file, []).get(x.file)!).push(x)
  const found: UnitLines<SourceUnit>[] = []
  for (const [file, list] of byFile) {
    const was = latin1(patched.get(file)!),
      now = latin1(out.get(file) ?? patched.get(file)!)
    let cursor = file === main ? skip : 0,
      line = 1,
      counted = 0
    const lineAt = (k: number) => {
      for (; counted < k; counted++) if (now.charCodeAt(counted) === 10) line++
      return line
    }
    const breaks = (from: number, to: number) => {
      let n = 0
      for (let i = from; i < to; i++) if (now.charCodeAt(i) === 10) n++
      return n
    }
    const outers = new Map<SourceUnit, { from: number; was: number; first: number }>()
    for (const x of list) {
      if (x.outer) {
        const o = outers.get(x.outer)
        if (!o) continue
        const from = o.from + (x.from - o.was),
          to = from + (x.to - x.from),
          first = o.first + breaks(o.from, from)
        found.push({ file, unit: x.unit, first, last: first + breaks(from, to - 1), from, to, post: x.post ?? 0 })
        continue
      }
      const bytes = was.slice(x.from, x.to),
        k = now.indexOf(bytes, cursor)
      if (k < 0 || !bytes) continue
      cursor = k + bytes.length
      const at = { file, unit: x.unit, first: lineAt(k), last: lineAt(cursor - 1), from: k, to: cursor }
      outers.set(x.unit, { from: k, was: x.from, first: at.first })
      found.push(at)
    }
  }
  return found
}
export { auxLines, closed }
