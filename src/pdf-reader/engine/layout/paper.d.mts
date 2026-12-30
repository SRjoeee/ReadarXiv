// paper.mjs's types: a paper's layout marks in one call
import type { Compiled, CompileRequest, Paper } from '../pipeline/live.mjs'
import type { LayoutMarks, MarkedOptions, UnitMarks } from './marks.mjs'

/** markedOfPaper's options (the package's compile/paper.ts): what the host gives it */
export interface MarkedCompileOptions {
  compile(req: CompileRequest): Promise<Compiled>
  /** the files the bibliography's pass wrote (madeBibliography `files`), carried into the first pass. Absent or null: none */
  carried?: ReadonlyMap<string, Uint8Array> | null
  /** the host's bound on the files of one compile, { count, bytes } (the web's 256 and 8 MiB), which the files the passes carry
   *  are held to: past it the call throws a HostFailure of the limit `files`. Absent: unlimited */
  filesBound?: { count: number; bytes: number } | null
  /** arXiv's page count, or a function asked once for it (a promise of it too); absent, null or not a page count: no page check */
  pages?: number | (() => number | null | Promise<number | null>) | null
  /** the compilers the host runs; a paper of another is refused before any compile ('engine') */
  engines?: readonly string[] | null
  /** the TeX Live years the host compiled the paper on before this box's tree, in order ('2023'), which TeX's refusal names before
   *  the box's year. Absent, null or empty: the box's year alone */
  tried?: readonly string[] | null
  /** the day every compile after the probe is made on, seconds since the epoch (CompileRequest `sourceDate`; arXiv's PDF's
   *  day, its /CreationDate or else its XMP's: base.mjs creationEpochOf), or a function asked once for it after the probe. Absent, null, or not such a
   *  number: the host's clock */
  sourceDate?: number | (() => number | null | Promise<number | null>) | null
  /** the compiler arXiv's PDF says made it (guard.mjs compilerOfPdf), asked once before the probe where the package names none
   *  (`paper.meta.compilerGuessed`): `latex`, `pdflatex`, `xelatex` or `lualatex` becomes the paper's compiler (`meta.compiler`,
   *  `compilerFrom` 'pdf'); null, another word, or a failure leaves the guess. Absent: the guess stands */
  compilerOf?: (() => Promise<string | null>) | null
}
/** the base page: the PDF the marks are read from and its log (lastTexLog), or why it is none ('final': a special of the page
 *  dvipdfmx could not draw) */
export type FinalPass = { pdf: Uint8Array; log: string } | { refused: 'final'; why: string }
/** the refused marked original's verdict (`own`), what handoverOf reads: whether it ran through, whether with fewer pages than
 *  arXiv's or more (`long`, present only where true), and the TeX Live year its engine's banner names, null where it names none */
export interface OwnVerdict { ran: boolean; short: boolean; long?: true; tree: string | null }
/** why a paper has no marked original: its probe left no log; TeX did not come to the document's end with arXiv's pages, with the
 *  marks on the lines its errors name and without; the host runs no such compiler */
export type MarkedRefusal = 'probe' | 'compile' | 'engine'

/** what stopped the host's compile (the package's compile/paper.ts): a limit of its own, by its name; a signal; it threw (`cause`); no
 *  TeX ran; what TeX wrote did not come back */
export type HostFault = { why: 'limit'; limit: string } | { why: 'signal'; signal: string } | { why: 'threw' | 'no-tex' | 'no-files' }
/** a failure of the host's compile, thrown to the host: it says nothing of the paper */
export declare class HostFailure extends Error {
  readonly name: 'HostFailure'
  readonly fault: HostFault
  constructor(fault: HostFault, message: string, options?: ErrorOptions)
}

/**
 * a paper's marked original (the package's compile/paper.ts, its comment the contract): the PDF, its last pass's log and
 * readMarked's options but the units and the operator codes, with the units left unmarked where any were. `ms` times the probe
 * and the compile. A failure of the host's (HostFailure) is no refusal of the paper: it is thrown, and so is a failed allocation
 */
export declare function markedOfPaper(paper: Paper, o: MarkedCompileOptions): Promise<
  | { pdf: Uint8Array; log: string; options: Omit<MarkedOptions, 'units' | 'OPS'>; ms: Record<string, number>; unmarked?: number[]; base: FinalPass; probeLog: string }
  | { refused: MarkedRefusal; why?: string; own?: OwnVerdict; ms: Record<string, number> }
>

/** why madeBibliography made no entries (paper.mjs madeBibliography's comment) */
export type BibliographyKept = 'shipped' | 'none' | 'biblatex' | 'bib-missing' | 'engine' | 'compile' | 'aux-jobs' | 'biber' | 'no-bbl' | 'moved' | 'entries'
/**
 * The bibliography BibTeX makes of a paper that ships none (PDF-READER §19.13): one draft pass of the unmarked original with
 * BibTeX, its files asked, and the paper opened again with the job's .bbl it wrote (`made`, its path and bytes, which the
 * host's every later compile and every opening of the paper must hold as the package's own file), its entries units after
 * every other, every other unit and name the bundle's byte for byte as before; `files`, every file the pass wrote, for markedOfPaper's
 * `carried`; else why not (`kept`) and the paper as it was.
 * `ms`, the call's wall. Throws what markedOfPaper does
 */
/** why madeBibliography would make no .bbl of a paper before any compile, or null where it asks its pass */
export declare function bibliographyKept(paper: Paper): Extract<BibliographyKept, 'shipped' | 'none' | 'biblatex' | 'bib-missing'> | null
export declare function madeBibliography(paper: Paper, o: { compile(req: CompileRequest): Promise<Compiled>; compilerOf?: (() => Promise<string | null>) | null; engines?: readonly string[] | null }): Promise<
  | { paper: Paper; made: { path: string; bytes: Uint8Array }; files: Map<string, Uint8Array>; ms: number }
  | { kept: BibliographyKept; ms: number }
>

/**
 * The host's handover to another TeX Live tree, over a refusal's `own`: the year of the tree to compile the paper on next, or null.
 * Another of `served` (the paper's `declared` year where it is one of them, else the first in `served`'s order), unless this tree
 * is the host's `last`; never on no verdict or one with no year
 */
export declare function handoverOf(own: OwnVerdict | null | undefined, o: { declared?: string | null; served: readonly string[]; last?: boolean }): string | null

/**
 * a paper's layout marks: its marked original read once (readMarked over a document of its PDF and its last pass's log, with the
 * units and OPS): `marks` in memory, as the maker takes them (marksFile writes them as the lab's file, or refuses where they pass
 * the file's bounds), and `unitMarks`, the unit marks the left is anchored by (null: by its text alone). `ms` times each stage. A
 * stage that fails gives { refused } naming it, with the times of the stages that ran: markedOfPaper's, or the marks where `open`
 * or the reading failed. `open` is called once, and its `close` whatever the reading did. The compile and the PDF opening are the
 * caller's (a native TeX Live and PDF.js in Node, the TeX page and a worker in a browser): this module imports neither. Throws
 * what markedOfPaper does
 */
export declare function layoutMarksOfPaper(paper: Paper, o: MarkedCompileOptions & {
  open(pdf: Uint8Array): Promise<{ doc: unknown; close(): Promise<void> }>
  OPS: Record<string, number>
}): Promise<
  | { marks: LayoutMarks; unitMarks: UnitMarks | null; ms: Record<string, number>; base: { pdf: Uint8Array; log: string; check: { marks: number } } | { refused: 'final'; why: string } }
  | { refused: MarkedRefusal | 'marks'; why?: string; own?: OwnVerdict; ms: Record<string, number> }
>
