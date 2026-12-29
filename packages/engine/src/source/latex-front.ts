// The front end: a LaTeX project → prose units with byte ranges and placeholders → the same project with each unit's
// range replaced by its translation, everything else byte for byte. The approach the evidence favours (exp-freeze-2026-10-07:experiments/pdf-bilingual/REPORT.md §4 and the
// second addendum): patch source ranges in place, mask math, citations, references and unknown commands, send whole
// paragraphs. Not a parser: a scanner that knows which constructs carry prose and treats everything else as opaque.
// Runs the same in Node and in a browser: a project's files come as a file system of two
// operations, Fsys's `list` and `read` (`inMemory` over its files in memory, or a caller's own), and bytes
// are Uint8Arrays.

// ---------------------------------------------------------------- files and bytes
import type { KnownKind } from '@readarxiv/format'
import { edgeMark } from '@readarxiv/text'
import { latin1 } from '../bounded-reads.ts'
import { isMemoryError } from '../memory.ts'
import {
  commandParams,
  environmentParams,
  FRONT_ROLES,
  inOwnCall,
  labelRequestsOf,
  loads,
  noteAttachOf,
  overriddenFallback,
  paperOf,
  paperParams,
  paramsOf,
  readArgs,
  textless,
} from './arg-roles.ts'
import { KERNEL_TEXT_SYMBOLS } from './tables.ts'
import { symbolText, TEXT_SYMBOLS } from './text-symbols.ts'
import { kernelArguments, takesNoArgument } from './tex-args.ts'
import {
  AUX_WORDS,
  BREAK_HINTS,
  DECLARATION_WORDS,
  INK_FREE_SYMBOLS,
  INK_FREE_WORDS,
  MARKLESS_WORDS,
  NEGATIVE_SPACES,
  PREFIX_WORDS,
  SPACE_LENGTHS,
  SPACE_SYMBOLS,
  SPACE_WORDS,
  selectsArgument,
  THIN_SPACES,
  VSPACE_LENGTHS,
  VSPACE_WORDS,
} from './tex-kernel.ts'
import type { Arg as RoleArg, ArgPaper, KeySet, Params } from './arg-roles.ts'

// ---------------------------------------------------------------- the types of what the reader reads and makes
/** a project's files: their names, and a file's bytes by its name (null for one it does not hold) */
export type Fsys = { list(): string[]; read(path: string): Uint8Array | null }
/** a unit's text: its bytes read latin1 (`s`; UTF-8 bytes where `tr`, a translation's), `src` the source's own where they
 *  differ (an accent's letter, a file transcoded); `bared`, where an indent TeX skips stood before it (patch); `opens`, the
 *  layout compile's opening mark before it (marks/marks.ts) */
export type TextPiece = { t: 'text'; s: string; src?: string; tr?: boolean; bared?: boolean; opens?: boolean }
/** what the unit keeps as the source writes it: a command, a formula, a group's edge. `brk`: a forced break of the unit's text,
 *  stated where the piece is made (phPiece) and read wherever a forced break is asked of it (forcedBreak); not enumerable, as an
 *  open piece's `sets` is, so that the unit's JSON, its hash and its marks are as they were. `closes`: where the display a paper's
 *  own macro sets ends in the piece's source, as a spelled display's ends before its `\\end{…}` (Builder.ph, displayArgEnd): the
 *  offset in `src` past which the paper's definition closes it; not enumerable either */
export type PhPiece = {
  t: 'ph'
  src: string
  s?: undefined
  bared?: boolean
  opens?: boolean
  readonly brk?: true
  readonly closes?: number
}
/**
 * How the source reader reads a placeholder whose leading command the paper itself defines (arg-roles.ts paperOf's `own`), by
 * the definition in force where the walk meets the call (Ctx.meanings): `none`, one that takes no parameter, which reads nothing
 * after it; `args`, one that takes a parameter (or a \\def's parameter text), which may read what follows it; `unread`, one the
 * reader does not hold there (defined inside another definition's body, in a branch or a group it cannot settle, by a form it
 * does not read, or later in the paper), whose reading is the name's as if the paper had not defined it. Stated on the piece
 * (Builder.ph, beside the piece's properties: ownReading): the marking reads a name of its no-ink lists so stated by its definition,
 * never by its spelling (marks/marks.ts classOf, LOOKS_AHEAD; PDF-READER §18.122)
 */
export type OwnReading = 'none' | 'args' | 'unread'
/** the reader's statements on its placeholders beside their properties (a piece's own properties are what its unit's JSON, its
 *  hash and every recorded call read): how it reads a command the paper defines (ownReading), and a macro whose meaning opens a
 *  conditional it does not close (opensIf) */
const OWN = new WeakMap<object, OwnReading>(),
  OPENS_IF = new WeakSet<object>()
/** the source reader's reading of a placeholder of a command the paper defines (ownReading), or undefined for any other piece */
export const ownReading = (p: { t?: string } | null | undefined): OwnReading | undefined =>
  p?.t === 'ph' ? OWN.get(p) : undefined
/** a forced break's source: `\\\\`, its star, its optional argument; \\newline; LaTeX's
 *  `\\break`, which ends the line it stands in in a paragraph (PDF-READER §18.77: the marked compile
 *  states where, BREAKS_TEX's point; amsart's `\\hfill\\break\\indent` in 2608.03841v2's addresses) */
export const BREAK_SOURCE = /^\\\\\*?(?:\[[^\]]*\])?$|^\\(?:newline|break)$/
/** a placeholder of the source `src`, stating whether it is a forced break of its unit's text (`brk`, §18.75): where its source
 *  is one (BREAK_SOURCE), and where the walk states it (`brk` true: a paper's row-ending macro inside a grid cell, which ends a
 *  line of the box the cell holds as `\\\\` does there). Every placeholder the reader makes is made here */
export function phPiece(src: string, brk = BREAK_SOURCE.test(src)): PhPiece {
  const p: PhPiece = { t: 'ph', src }
  if (brk) Object.defineProperty(p, 'brk', { value: true })
  return p
}
/**
 * The glue a call of a paper's macro of no argument sets where the macro's body is glue alone (te_preprint.sty's
 * `\\newcommand{\\authorsep}{\\hskip 1.15em \\@plus .4em\\relax}`): that body as TeX reads it, its stretch and shrink (`\\@plus`,
 * `\\@minus`, `plus`, `minus`) and a trailing `\\relax` left out, so that the instrument states the glue's natural width
 * (El.glue) as it does for `\\hskip` written in place; null for any other source or body
 */
export function glueBody(src: string, macros: ReadonlyMap<string, string>): string | null {
  const m = /^\\([A-Za-z@]+)(?:\{\})?$/.exec(src)
  const body = m ? macros.get(m[1]!) : undefined
  if (body === undefined) return null
  // (its shrink, then its stretch: TeX reads `plus` before `minus`, each its own trailing component, `\\@minus` a control word
  // that a run of no backslash cannot reach past)
  const component = /\s*(?:\\@(?:plus|minus)|(?<![A-Za-z@])(?:plus|minus))(?![A-Za-z@])[^\\]*$/
  // (trimmed as TeX reads it: a control space at its end its own token, texTrimEnd)
  const g = texTrimEnd(
    body
      .replace(/\\relax\s*$/, '')
      .replace(component, '')
      .replace(component, '')
      .trimStart(),
  )
  // (glue as TeX appends it: its primitives \hskip and \kern, LaTeX's \hspace, and latex.ltx's \quad, \qquad, \enspace and
  // \thinspace, each defined there as one \hskip or \kern of its width)
  return /^\\(?:hspace\*?|hskip|kern)(?![A-Za-z@])/.test(g) || /^\\(?:quad|qquad|enspace|thinspace)$/.test(g) ? g : null
}
/** the glue a placeholder sets, as the reader stated it where it made the piece (glueBody; not enumerable, so that the unit's
 *  hash, its marks and its JSON are as before) */
export const statedGlue = (p: { t?: string } | null | undefined): string | null =>
  p?.t === 'ph' ? ((p as { glue?: string }).glue ?? null) : null
/**
 * The arguments of a call after the one a pair goes round (`from`, past its closing brace, to the call's end `to`): each a
 * braced group, the next right after it, nothing else between (`\\authorname{Ann Lee}{1,2}`'s `{1,2}`), as [start, end]; null
 * where anything else stands there (an optional argument, white space) or nothing does. Each is a piece of its own, a
 * placeholder the reader states a tail (`tail`, not enumerable): whether TeX prints it, and whether marks inside its braces
 * move nothing, is TeX's answer (marks/marks.ts tailSamples), never the reader's
 */
export function tailGroups(s: string, from: number, to: number): [number, number][] | null {
  const out: [number, number][] = []
  for (let k = from; k < to; ) {
    if (s[k] !== '{') return null
    const e = matchGroup(s, k)
    if (e < 0 || e > to) return null
    out.push([k, e])
    k = e
  }
  return out.length ? out : null
}
/** whether a placeholder is a pair's tail argument, as the reader stated it where it made the piece (tailGroups) */
export const tailPiece = (p: { t?: string } | null | undefined): boolean =>
  p?.t === 'ph' && (p as { tail?: unknown }).tail === true
/** whether a piece is a forced break of its unit's text, as the reader stated it where it made the piece (phPiece) */
export const forcedBreak = (p: { t?: string } | null | undefined): boolean =>
  p?.t === 'ph' && (p as { brk?: unknown }).brk === true
/** whether a piece opens a soul group, as the reader stated it where it made the piece (soulCall): soul scans the group's
 *  argument token by token, and no mark of ours may stand bare in it (marks/marks.ts layoutMarking, patch) */
export const soulOpen = (p: { t?: string } | null | undefined): boolean =>
  p?.t === 'open' && (p as { soul?: unknown }).soul === true
/** a copy of a piece (an object spread takes no property that is not enumerable), stating what the piece states */
function restated<P extends object>(copy: P, of: { t?: string }): P {
  if (forcedBreak(of)) Object.defineProperty(copy, 'brk', { value: true })
  if (soulOpen(of)) Object.defineProperty(copy, 'soul', { value: true })
  const own = ownReading(of)
  if (own) OWN.set(copy, own)
  return copy
}
/** a pair's open (`sets` 0: its command sets its argument and nothing else, identityPair; not enumerable) and its close, by id */
export type OpenPiece = {
  t: 'open'
  id: number
  src: string
  s?: undefined
  sets?: 0
  bared?: boolean
  opens?: boolean
}
export type ClosePiece = { t: 'close'; id: number; src: string; s?: undefined; bared?: boolean; opens?: boolean }
/** a unit written inside another (a footnote in its paragraph), between the source before and after it */
export type NestedPiece<F extends string | null = string> = {
  t: 'nested'
  pre: string
  unit: SourceUnit<F>
  post: string
  s?: undefined
  src?: undefined
  bared?: boolean
  opens?: boolean
}
/** a unit's piece: text, a placeholder, a pair's open or close, a nested unit */
export type SourcePiece<F extends string | null = string> =
  | TextPiece
  | PhPiece
  | OpenPiece
  | ClosePiece
  | NestedPiece<F>
/** a table cell's place in its table's grid (tableGrid): its table, row, first column, the columns it spans, and whether its row
 *  is the header's */
export type CellPlace = { table: number; row: number; col: number; span: number; head: boolean }
/**
 * A unit of the paper's prose as the walk makes it: its file (`F`; none for a macro body's expansion, bodyPieces), its kind,
 * its range in the file's text, its pieces; the displays it sets beyond its marks (`lead`, `trail`, `inner`), the title's, a
 * heading's depth, the author block's (`of`, `ofLabel` until tieLabels reads it), a front unit's, one a macro holds or stores
 * (`held`, `stored`, `once`), one numbered after the rest (`later`, `last`: entriesLast), one written inside another
 * (`nested`), one written in an optional argument's brackets (`bracketed`), a table cell's place (`cell`)
 */
export type SourceUnit<F extends string | null = string> = {
  file: F
  kind: string
  start: number
  end: number
  pieces: SourcePiece<F>[]
  lead?: string
  trail?: string
  inner?: string
  title?: boolean
  depth?: number
  front?: boolean
  held?: boolean
  stored?: boolean
  once?: boolean
  later?: boolean
  last?: boolean
  nested?: boolean
  /** the block its source ties a note to (tieNotes): `author` */
  of?: 'author'
  ofLabel?: string
  bracketed?: boolean
  cell?: CellPlace
  /** a bibliography entry's first unit: its `\\bibitem`'s key, which hyperref names the entry's destination by (`cite.<key>`),
   *  where the argument is characters only (bibKeyOf) */
  key?: string
}
/** the walk's units, of a file or of none */
type WalkFile = string | null
/** a group the scanner read after a command: optional ([…]) or required ({…}), from its bracket or brace to past its close */
type GroupArg = { kind: 'opt' | 'req'; start: number; end: number }
/** a command's argument as commandArgs reads it: a group (GroupArg), with its shape, role and parameter where the role table
 *  knows the command; `inner`, a group of a command given as its last token (\\raise2pt\\hbox{…}) */
type CallArg = {
  kind: 'opt' | 'req' | 'inner'
  start: number
  end: number
  shape?: string
  role?: string
  param?: number
}
/** a command's arguments and their end; `known`, read by the role table */
type CallArgs = { args: CallArg[]; end: number; known?: boolean }
/** a control word TeX acts on where it stands (texCommands) */
type TexCommand = { name: string; at: number; end: number; depth: number; env?: string; inDef: boolean; sure: boolean }
/** a cell of a table's grid (tableGrid): its stretch of the source and its place, its block's first row (`band`) */
export type GridCell = Omit<CellPlace, 'table'> & { start: number; end: number; band: number }
/** the paper's macro (paperMacros): its parameters, the first optional, the one it sets as prose, its body (`def`) and the file
 *  that defines it; one that stores its prose, the range of a body of no parameter, the command its body ends in, its kept
 *  parameters (resolveKeeps), whether its body sets words of its own (setsWords, memo) */
type Macro = {
  params: number
  opt: boolean
  prose: number | undefined
  def: string
  defFile: string
  stores?: true
  body?: { file: string; start: number; end: number }
  then?: string
  keeps?: Map<number, string>
  words?: boolean
  /** where its body ends the paragraph TeX is setting, at its top level (parEndsOf): before its prose argument, after it */
  parBefore?: true
  parAfter?: true
  /** its prose parameters where its body sets SEVERAL, each once and in the order the call writes them (severalProse; no
   *  `prose` then), and what the body sets between each two of them where it stands (resolveParEnds): a paragraph's end
   *  (`parBetween`), a forced break (`breakBetween`), by gap */
  proses?: number[]
  parBetween?: boolean[]
  breakBetween?: boolean[]
  /** of those breaks, the ones at the body's own level, inside no group or environment of its: in an alignment's cell, its row's end */
  breakTop?: boolean[]
  /** where the body sets a space between two of them (besideParams): a space of the unit's text, of no source */
  spaceBetween?: boolean[]
  /** where it sets one before the first of them, after the last (besideParams): a space of the unit's text, of no source, where
   *  the unit's text has none there already */
  spaceEdge?: [boolean, boolean]
  /** the parameter its body hands to a note command (isNoteCommand) and sets nowhere else, where it sets no prose: the call's
   *  argument is that note's text, a unit of its own as the direct call's (noteUnit), `by` the command */
  note?: { n: number; by: string }
  /** its body defined where a group gives `_` or `^` another code (scriptlessIn): read with no script test */
  scriptless?: true
  /** where its body sets ONE prose parameter (`prose`): what it sets beside it (besideProse), read once the paper's macros are
   *  known; null where the call is no pair round its argument (the walk's one placeholder) */
  beside?: Beside | null
}
/** what a macro's body sets beside its one prose parameter, where all of it sets no ink (besideProse): a space at the prose's
 *  edge (`space`: before it, after it), a paragraph's end there (`par`: before it, after it) */
type Beside = { space: [boolean, boolean]; par: [boolean, boolean] }
/** a definition a bibliography's head makes (bibDefinitions) */
type BibDef = { params: number; def: string; opt?: boolean }
/** a table fitted to the line (patch's \\axtfit): its file and range, a tabular*'s body where \\axtstar measures it */
type Fit = { file: WalkFile; start: number; end: number; star?: number }
/** a text cell of a table's block (R4, noteBlocks): its units, or a cell of none that prints text */
type BlockCell = { units: SourceUnit<WalkFile>[]; name?: undefined } | { name: true; units?: undefined }
/** a conditional's branches (conditionalAt) */
type Branches = { thenFrom: number; thenTo: number; elseFrom: number; elseTo: number; end: number }
/** a branch's dry run (probeBranch): whether it sets words, reads anything otherwise than inline, and the calls it counts */
type BranchRun = { words: boolean; struct: boolean; calls: [string, string | undefined][] }
/** the calls of the paper's macros the walk counts (storedBodies) */
type CallCount = { n: number; kinds: Set<string>; from: Map<string, number>; unsure: boolean }
/** those calls by name, and the macro whose body is walked (`within`, '' for running text) */
type Calls = Map<string, CallCount> & { within?: string }
/** a letter the source makes of a command (accentLetter, letterCommand, textCharacter, ifmmodeLetter), and where its source ends */
type Letter = { letter: string; end: number }
/** the walk's context: the paper's tables, what the walk counts and collects, and where a shadow walk differs (probeBranch,
 *  pairsOf, olderUnits, bodyPieces) */
type Ctx = {
  frontRowEnds: Set<string>
  rowEnds: Set<string>
  rowEndsAfter: Map<string, number>
  bbl: string | null
  tables: boolean
  theorems: Set<string>
  envs: Map<string, Params>
  tableWraps: Set<string>
  activeSpaces: boolean
  ownEnvs: Set<string>
  displayEnvs: Set<string>
  fits: Fit[]
  lineEnvs: Set<string>
  /** the accents the paper defines anew, each with whether its definition takes an argument (ownAccents) */
  ownAccents: ReadonlyMap<string, boolean>
  ownLetters: Set<string>
  macros: Map<string, Macro>
  /** the paper's macros of no argument that end a paragraph and set no text (parNamesOf) */
  parNames?: ReadonlySet<string>
  envMacros: Map<string, { side: string; env: string }>
  /** the paper's macros in force where the walk stands, in TeX's order (preambleMeanings, then each definition the walk meets:
   *  noteDefinition), which tell a call that stands for an environment's boundary (boundaryAt); each walked text's definitions
   *  and where TeX surely acts in it (eventsIn), read once */
  meanings?: Meanings
  meaningEvents?: Map<string, ReturnType<typeof eventsIn>>
  ifs: Set<string>
  ifValues: Map<string, boolean>
  ends: Map<WalkFile, Set<number>>
  skipEnvs: Set<string>
  skipped: Record<string, number>
  visit: (rel: string, dirs?: string[], inFloat?: string | false) => void
  dirs: string[]
  bodies: Map<string, string>
  blocks: Map<string, BlockCell[]>
  floats: Set<SourceUnit<WalkFile>>
  bibliography: string[]
  backref: boolean
  quotes: { known: boolean; levels?: readonly (readonly [string, string])[] } | null
  tblrEnvs: Set<string>
  tblrMath: boolean
  ownAuthors?: Map<string, { role: string; param: number }>
  requested?: Set<string>
  visitFront?: (rel: string, dirs?: string[]) => void
  called?: ((name: string, kind: string | undefined, unsure?: boolean) => void) | null
  ended?: boolean
  dry?: { b: Builder; words: boolean; struct: boolean }
  letters?: boolean
  boxesUnread?: boolean
  expanding?: Set<string>
  textMacros?: Map<string, boolean>
  tableCount?: number
  frontCall?: { s: string; end: number }
  bibDefs?: Map<string, BibDef>
  quoteLevel?: number
}
/** an input encoding's decoding of a file's text (INPUT_ENCODINGS) */
type Decoder = (s: string) => string
/** the paper's own environment by its last definition (envDefinitionsOf): an environment's begin and end code, or one a listing
 *  package's definer made (`typeset`: one whose lines that package sets) */
type EnvDef =
  | { begin: string; end: string; listing?: undefined; typeset?: undefined }
  | { listing: true; typeset?: true; begin?: undefined; end?: undefined }
/** what urlPercents reads a file by: the paper's conditionals, its environments read by lines, the commands it defines, its code
 *  environments the walk skips */
/** the parameters a macro body sets (paramUse): as prose, otherwise, typeset where it stands, stored by a definition in it; and
 *  what it puts into a box register (`boxes`, each register's content's use) and the registers it shows in text (`shown`) */
type ParamUse = {
  text: Set<number>
  other: Set<number>
  typeset: Set<number>
  stored: Set<number>
  /** those it hands to a note command (isNoteCommand) as the note's text, by the command */
  note: Map<number, string>
  boxes: { reg: string; inner: ParamUse }[]
  shown: Set<string>
}
/** where a macro keeps a parameter (resolveKeeps): in a macro by its name, or in the one another of its parameters names */
type KeepTarget = { lit: string; param?: undefined } | { param: number; lit?: undefined }
/** a set of names asked of a control word that may be none (tailOf's word before a body's last): such a word is in none */
type NameSet = { has(name: string | null | undefined): boolean }
/** what texCommands reads a text by: its range, the environments TeX reads by lines, the paper's conditionals and their values */
type TexScan = {
  from?: number
  to?: number
  lineEnvs?: ReadonlySet<string> | null
  ifs?: ReadonlySet<string>
  ifValues?: ReadonlyMap<string, boolean> | null
}
/** what goes around a unit when it is written out (markUnits, frontMarks, the layout marks): its start and end marks, what acts on
 *  its paragraph before it (`before`), `whole` around all of it, inside the groups that open and close it, an author's call
 *  stated at `callAt` (CALLED_AT); null for none */
export type UnitMark = {
  start: string
  end: string
  before?: string
  whole?: boolean
  call?: string
  callAt?: number
} | null
/** a unit's range in the bytes patch writes: its file, the top-level unit it is written in (`outer`) and the length of what closes
 *  it there (`post`) for a nested one */
export type UnitSpan = { file: string; unit: SourceUnit; from: number; to: number; post?: number; outer?: SourceUnit }
/** a nested unit's range in the bytes its outer unit is written as (patch's render) */
type Inner = { unit: SourceUnit; from: number; to: number; post: number }
/** what patch reads of a project (loadProject's): its units and files, the files transcoded, the tables fitted, the environments
 *  read by lines */
type PatchProject = {
  units: readonly SourceUnit[]
  files: ReadonlyMap<string, string>
  transcode?: ReadonlySet<string> | null
  fits?: readonly Fit[] | null
  lineEnvs?: ReadonlySet<string> | null
}
/** patch's options (patch) */
type PatchOptions = {
  guardControlWords?: boolean
  mark?: (u: SourceUnit) => UnitMark
  spans?: UnitSpan[] | null
  asSource?: ReadonlySet<SourceUnit> | null
  pastBegin?: boolean
}
/** the families a compile's log names for the roles (FONT_PROBE) */
export type FontProbe = { rm: string; sf: string; tt: string; body: string }
type PercentScan = {
  ifs?: ReadonlySet<string>
  lineEnvs?: ReadonlySet<string> | null
  defined?: KeySet<string> | null
  skipEnvs?: ReadonlySet<string> | null
}
/** unpacked files (a Map of relative path → bytes) as a project's file system */
export function inMemory(map: ReadonlyMap<string, Uint8Array>): Fsys {
  return { list: () => [...map.keys()], read: (p) => map.get(p) ?? null }
}
/** a/./b/../c → a/c: a file as the package holds it (tar.ts untar names each so) and as TeX's file system has it,
 *  whatever spelling named it — one name for one file, so that a file written back replaces it rather than sitting
 *  beside it (2608.08350's \input{./sections/a.tex}: the compile set the English over the translation) */
export const normalizePath = (p: string): string => {
  const out: string[] = []
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') out.pop()
    else out.push(seg)
  }
  return out.join('/')
}
/** the name TeX gives what it writes for a main file, its .aux and .bbl: the file's own name without its extension, in
 *  the package's root, where TeX runs whatever directory the main file is in (arXiv's compile, the TeX page's) */
export const jobName = (main: string): string => main.slice(main.lastIndexOf('/') + 1).replace(/\.[^.]*$/, '')
/** bytes as a string of the same code units (latin1, byte for byte): the scanner's view of a source, the engine's one
 *  (bounded-reads.ts) */
export { latin1 }
/**
 * A source file's bytes as TeX reads its lines: latin1, each line's end an LF. web2c's input_line (texmfmp.c) ends a line
 * at a CR or an LF and takes the LF of a CRLF with its CR, so a CR, an LF or a CRLF is one line's end, and a blank line
 * a paragraph's end whatever the editor wrote. Every rule of the front end reads lines by their LF: a CRLF source's
 * blank lines were none, and 2610.10069v1's introduction (ten paragraphs) and a whole proof (sixteen) were one unit
 * each. A file the front end writes back (patch: its units' marks and translations) is written from this text, with LF,
 * which TeX reads the same. Every other file is copied as it is, a class or a package the front end read among them;
 * the passes live.ts runs over such a copy (literalNames, stripPdftexOption, localizeNames) give the same text on its
 * own line ends as on this one (the 12 CR files of 180 papers, measured 2026-10-20). So do the guard's brace balance and the
 * probe of the main file, which read through this too
 */
export const texText = (bytes: Uint8Array): string => latin1(bytes).replace(/\r\n?/g, '\n')
export const latin1Bytes = (s: string): Uint8Array => {
  const b = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff
  return b
}
const utf8Bytes = (s: string) => new TextEncoder().encode(s)
const bytesOf = (s: string, enc: string) => (enc === 'utf8' ? utf8Bytes(s) : latin1Bytes(s))
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }),
  UTF8_LAX = new TextDecoder()
/** whether a source's text (its bytes read latin1) is UTF-8: a file that is never decodes as UTF-8 (a failed allocation of its
 *  bytes is the paper's, never a file in another encoding) */
const isUtf8Text = (t: string) => {
  try {
    UTF8.decode(latin1Bytes(t))
    return true
  } catch (e) {
    if (isMemoryError(e)) throw e
    return false
  }
}
/**
 * A file's input encoding as its characters: a unit's text is UTF-8 bytes read latin1 (instrument/mt.ts utf8
 * decodes it), so a file that is not UTF-8 has each of its text pieces turned into UTF-8 by the encoding the main file's
 * \\usepackage[…]{inputenc} declares — latin1 its characters as they are, cp1252 (ansinew) Windows' — and by latin1, what
 * pdfTeX reads a byte as, where it declares none or one this table does not hold. Read as UTF-8, 2610.20581's latin1
 * bytes were each a U+FFFD and the translator was sent "Universit Gustave Eiffel". A UTF-8 file is never decoded again
 */
const INPUT_ENCODINGS: Readonly<Record<string, Decoder>> = {
  latin1: (s) => s,
  cp1252: (s) => CP1252.decode(latin1Bytes(s)),
  ansinew: (s) => CP1252.decode(latin1Bytes(s)),
}
const CP1252 = new TextDecoder('windows-1252')
/** the paper's files that are not UTF-8, each with the decoding of its text (loadProject sets it for its walk) */
let decoders: ReadonlyMap<WalkFile, Decoder> = new Map()
/** a source text piece, raw, as the engine's text: its file's characters as UTF-8 bytes read latin1 */
const asEngineText = (file: WalkFile, s: string) => {
  const d = decoders.get(file)
  return d && !ASCII_ONLY.test(s) ? latin1(utf8Bytes(d(s))) : s
}
const ASCII_ONLY = /^[\t\n\r -~]*$/
const concat = (parts: readonly Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

// ---------------------------------------------------------------- what carries prose
/** the sectioning commands and the title: article.cls's \\part, \\section, \\subsection, \\subsubsection, \\paragraph and
 *  \\subparagraph, book.cls's \\chapter, latex.ltx's \\title */
const HEADINGS = new Set([
  'part',
  'chapter',
  'section',
  'subsection',
  'subsubsection',
  'paragraph',
  'subparagraph',
  'title',
])
/** a sectioning command's depth, as LaTeX's article and book classes count it: the reader's contents rank it (outline.ts);
 *  a paragraph heading is not in the contents */
const DEPTH: Readonly<Record<string, number>> = { part: -1, chapter: 0, section: 1, subsection: 2, subsubsection: 3 }
/** the commands whose argument is a unit of its own: latex.ltx's \\caption, \\footnote, \\footnotetext and \\thanks,
 *  subcaption.sty's \\subcaption and \\subcaptionbox, caption.sty's \\captionof, aastex701.cls's \\tablecaption (a
 *  deluxetable's), revtex4-2.cls's \\abstract and \\keywords */
const OWN_UNIT_ARG = new Set([
  'caption',
  'subcaption',
  'subcaptionbox',
  'captionof',
  'tablecaption',
  'footnote',
  'footnotetext',
  'thanks',
  'abstract',
  'keywords',
]) // the argument is a unit of its own
/** a figure's or a table's caption: caption's \\captionof{figure}{…} outside a float, a deluxetable's \\tablecaption{…}
 *  (their text found by the role table, 2608.24961, 2608.12606): latex.ltx's \\caption, subcaption.sty's \\subcaption and
 *  \\subcaptionbox, caption.sty's \\captionof, aastex701.cls's \\tablecaption */
const CAPTIONS = new Set(['caption', 'subcaption', 'subcaptionbox', 'captionof', 'tablecaption'])
/** subfigure.sty's sub-floats, commands of \subfloat's form (\let\subtable\subfigure) */
const SUBFIGURE_STY = new Set(['subfigure', 'subtable'])
/** the front matter's blocks of names and places: their notes (\\thanks, \\footnote) each a footnote of its own
 *  (1706.03762's author block: its footnotes stayed in English, the whole block one opaque command), and the names and
 *  places between them units of their own (frontBlock): the authors' names of kind 'author', the affiliations,
 *  institutions and addresses of kind 'affiliation', both the reader's "names" (the whole block one toggle:
 *  docs/route/orphan-text.md §5, PDF-READER §19.13); the marks, e-mail and web addresses, ORCIDs and spacing
 *  stay. The blocks: latex.ltx's \\author, authblk.sty's \\affil, revtex4-2.cls's and acmart.cls's \\affiliation, llncs.cls's
 *  \\institute, amsart.cls's \\address */
const FRONT_MATTER = new Set(['author', 'affil', 'affiliation', 'institute', 'address'])
/** the author blocks whose text opens with the authors' names (frontBlock's `names`): LaTeX's \\author and its kin of the role
 *  table (FRONT_ROLES' `author`); every other such block — \\affil, \\affiliation, \\institute, \\address, ICML's
 *  \\icmlaffiliation, AAAI's \\affiliations, REVTeX's \\altaffiliation, a \\curraddr — is places throughout */
const FRONT_NAMES = new Set([
  'author',
  'icmlauthor',
  'editor',
  'editors',
  'translator',
  'collaboration',
  'contrib',
  'speaker',
])
/** an author block's role by its command: one that opens with names (FRONT_NAMES), else places (frontBlock) */
const roleOf = (name: string) => (FRONT_NAMES.has(name) ? 'names' : 'places')
/** a unit of an author block: its names (kind 'author') or its places (kind 'affiliation') */
const AUTHOR_KINDS: KeySet<string> = new Set(['author', 'affiliation'])
/** whether a unit is of an author block (AUTHOR_KINDS): what the TeX path sets and keeps as one block, names and places alike */
export const inAuthorBlock = (u: { kind?: string } | null | undefined): boolean => AUTHOR_KINDS.has(u?.kind)
/**
 * A space a paper macro's body sets at its edge, before its call's prose (besideParams' `spaceEdge`, besideProse's `space`): a
 * text piece of the unit's whose source is none, where the unit's text has none there already, one word's space whatever glue
 * TeX sets (besideProse asks it for a word space alone, never a kern); none where the call begins the unit, where TeX, between
 * paragraphs, sets none. What TeX set right before the call
 * decides: a space of the text, or glue; a placeholder that sets something (`$x$`) stands between an earlier space and the
 * call, which then sets its own
 */
function edgeSpaceBefore(b: Builder, at: number) {
  const before = b.cur?.pieces.findLast((p) => p.t === 'text' || (p.t === 'ph' && p.src !== ''))
  const spaced =
    before?.t === 'text' ? /\s$/.test(before.s) : before?.t === 'ph' && (before as { glue?: string }).glue !== undefined
  if (b.cur && !spaced) b.letter(' ', '', at, at)
}
/** one it sets after its prose, at the call's end: where the source after the call has none (edgeSpaceBefore) */
function edgeSpaceAfter(b: Builder, s: string, end: number) {
  if (b.cur && !/^\s/.test(s[end] ?? '')) b.letter(' ', '', end, end)
}
/**
 * A call of a macro of several prose arguments (paperMacros' `proses`: the body sets each once, in the call's order, PDF-READER §18.73): each read
 * as the one prose argument below is, a pair round it in the unit the call stands in or, where it holds a block or the body
 * sets it in an environment of its own, a block of its own; and what the body sets between two of them where it stands: a
 * paragraph's end ends the unit there (where callEndsParagraph reads one), a forced break is a break of the unit's text, a
 * placeholder of no source (the call writes none). No mark stands between two arguments: a unit that begins inside the call
 * (after a paragraph's end or a block) begins inside its argument's braces, walked from there, and must end at its closing
 * brace (the last argument, or a paragraph's end or a block after it); a call whose unit would run on from inside one
 * argument into the next stays one placeholder, as does a call any argument of which is no group. A body that sets words of
 * its own is the call's expansion, below
 * True where the call is read so (the walk goes on after it), false where it stays one placeholder
 */
function walkProses(
  s: string,
  i: number,
  call: NonNullable<ReturnType<typeof macroArgs>>,
  macro: Macro,
  b: Builder,
  ctx: Ctx,
  endText: () => void,
  endUnit: () => void,
): boolean {
  const proses = macro.proses!
  const args = proses.map((n) => call.reqs[n - 1 - (macro.opt ? 1 : 0)])
  const ends = !b.cellMode && b.within !== 'author' && PAR_UNITS.has(b.kind ?? 'para')
  const block = args.map(
    (a, k) =>
      !!a?.group &&
      (holdsBlock(s.slice(a.start + 1, a.end - 1)) ||
        (proseInEnvironment(macro, proses[k]!) && !(b.cellMode && inGridCell(b, s, i)))),
  )
  const cut = args.map((_, k) => k > 0 && ends && !!macro.parBetween?.[k - 1])
  const fresh = (k: number) => k > 0 && (cut[k]! || block[k - 1]!)
  const last = args.length - 1
  // (a break at the body's own level between two pairs of one unit, in an alignment's cell, ends the cell's row)
  const rowEnd = (k: number) =>
    k > 0 && !!macro.breakTop?.[k - 1] && !block[k] && !fresh(k) && b.cellMode && inGridCell(b, s, i)
  if (
    args.every((a) => a?.group) &&
    args.every((_, k) => block[k] || !fresh(k) || k === last || cut[k + 1] || block[k + 1]) &&
    !args.some((_, k) => rowEnd(k))
  ) {
    endText()
    // (a space the body sets at its edge, as one between them: edgeSpaceBefore, edgeSpaceAfter)
    if (macro.spaceEdge?.[0] && !block[0]) edgeSpaceBefore(b, i)
    let at = i
    for (const [k, arg] of args.entries()) {
      const n = proses[k]!
      if (cut[k]) endUnit()
      else if (k > 0 && macro.breakBetween?.[k - 1] && b.cur) b.ph('', at, at, false, true)
      // (a space the body sets between them: a text piece of the unit's whose source is none, as an accent's letter's source
      // is the accent: the call's source is written as it stands, and its text holds the space TeX sets)
      else if (k > 0 && macro.spaceBetween?.[k - 1] && !block[k] && !fresh(k) && b.cur) b.letter(' ', '', at, at)
      if (block[k] || fresh(k)) {
        if (block[k]) endUnit()
        walk(s, arg!.start + 1, arg!.end - 1, b, ctx)
        b.flush()
        at = arg!.end
        continue
      }
      const id = b.open(s.slice(at, arg!.start + 1), at, identityPair(macro, n))
      walk(s, arg!.start + 1, arg!.end - 1, b, ctx)
      // (the arguments after the last prose one, as the one prose argument's: tailGroups. An argument the next one's pair
      // follows in the unit closes with no source, its brace the next pair's open, `}{`: an open of `{` alone is a bare group
      // that carries nothing, written as its content (instrument passThroughOf), where TeX may open a paragraph of the call's
      // (a `\\` under \centering), which nothing would then state)
      const goesOn = k < last && !cut[k + 1] && !block[k + 1],
        tails = k === last ? tailGroups(s, arg!.end, call.end) : null,
        closeTo = goesOn ? arg!.end - 1 : k === last && !tails ? call.end : arg!.end
      b.close(id, s.slice(arg!.end - 1, closeTo), closeTo)
      for (const [a, e] of tails ?? []) b.tail(s.slice(a, e), e)
      at = tails ? call.end : closeTo
    }
    if (macro.spaceEdge?.[1] && !block[last]) edgeSpaceAfter(b, s, call.end)
    return true
  }
  return false
}
/** the note commands: latex.ltx's \\footnote, \\footnotetext and \\thanks, whose text argument is a unit of its own */
const isNoteCommand = (name: string) => name === 'footnote' || name === 'footnotetext' || name === 'thanks'
/**
 * A note's text (a call of a note command, isNoteCommand, from `i` to `e`, its text the group `req`; or a call of the paper's macro that hands its
 * argument to one, paperMacros' `note`): a unit of its own, of kind footnote, rendered inside its paragraph's unit so the two
 * ranges never overlap, and never the title's, even inside it (\\title{A\\thanks{Supported by B}}). `key`, a \\thanks's optional
 * label (elsarticle's)
 */
function noteUnit(
  s: string,
  i: number,
  e: number,
  req: { start: number; end: number },
  name: string,
  key: string | null,
  b: Builder,
  ctx: Ctx,
) {
  const saved = b.kind,
    parent = b.cur,
    before = b.units.length
  const title = b.title,
    depth = b.depth
  b.cur = null
  b.kind = 'footnote'
  b.title = false
  b.depth = undefined
  walk(s, req.start + 1, req.end - 1, b, ctx)
  b.flush()
  b.kind = saved
  b.title = title
  b.depth = depth
  const made = b.units.length - before
  // a \\thanks is the title's or an author's note wherever it is written (revtex takes it after \\author{…}): no
  // mark, as frontNote gives the author block's
  if (name === 'thanks') for (const u of b.units.slice(before)) u.front = true
  // (the author block's where the source ties it there: inside an author command's argument, or a \\thanks on its own the
  // paper's bindings attach to an author, its key elsarticle's optional label; a \\footnote on its own is the body's: tieNotes)
  if (name !== 'footnotetext')
    tieNotes(b.units.slice(before), name, key, b, name === 'thanks' || b.within === 'author' ? b.within : 'body')
  b.cur = parent
  if (parent && made === 1) {
    const inner = b.units[b.units.length - 1]!
    inner.nested = true
    parent.pieces.push({ t: 'nested', pre: s.slice(i, inner.start), unit: inner, post: s.slice(inner.end, e) })
    parent.end = e
  } else if (parent && made === 0) {
    parent.pieces.push(phPiece(s.slice(i, e)))
    parent.end = e
  } else if (parent) b.flush() // a footnote of several paragraphs: the paragraph ends before it
}
/** a call of the paper's macro that hands its argument to a note command (paperMacros' `note`): its argument the note's text,
 *  a unit of its own (noteUnit); false where the argument is no group (the call read as before) */
function noteCall(
  s: string,
  i: number,
  call: NonNullable<ReturnType<typeof macroArgs>>,
  macro: Macro,
  b: Builder,
  ctx: Ctx,
  endText: () => void,
): boolean {
  const arg = call.reqs[macro.note!.n - 1 - (macro.opt ? 1 : 0)]
  if (!arg?.group) return false
  endText()
  noteUnit(s, i, call.end, arg, macro.note!.by, null, b, ctx)
  return true
}
/**
 * The author block a note is tied to by the source (PDF-READER §18.71: text the paper's code ties to the author
 * block follows the names option both ways; a region of its own is body text): a note's unit gets `of: 'author'` where (1) it
 * is written inside the argument of a command the role table names `author` (FRONT_ROLES, LaTeXML's bindings: \\author, \\affil,
 * \\icmlauthor …), at any depth, the innermost such command's argument being the walk's `within` (a \\thanks inside \\title's is
 * the title's: body); or (2) it is written on its own and the paper's bindings attach it to an author (arg-roles.ts
 * noteAttachOf: REVTeX's \\thanks after \\author{…}, acmart's \\authornote; elsarticle's \\cortext[key]{…} where an author
 * command's argument requests its label, \\corref{key}: resolved once the whole source is read, tieLabels). A note of the
 * document (the kernel's \\thanks, amsart's), or one LaTeXML attaches to nothing (a label no author requests), is body
 */
function tieNotes(
  made: SourceUnit<WalkFile>[],
  name: string,
  key: string | null,
  b: Builder,
  outer: string | undefined,
) {
  if (!made.length) return
  if (outer === 'author') {
    for (const u of made) u.of = 'author'
    return
  }
  if (outer !== undefined) return
  const attach = noteAttachOf(name, paper?.bindings ?? null)
  if (attach === 'creator') {
    // (the author before it: an author command's unit made earlier in the source, LaTeXML's default attachment)
    const first = b.units.indexOf(made[0]!)
    if (b.units.slice(0, first < 0 ? b.units.length : first).some((u) => u.kind === 'author' && !u.held))
      for (const u of made) u.of = 'author'
  } else if (attach) for (const u of made) u.ofLabel = `${attach.slice(6)}:${key ?? ''}`
}
/** an author command's argument (frontBlock's, of names): the labels it requests (labelRequestsOf: \\corref{a,b} asks for
 *  `cor:a` and `cor:b`), into `requested`. Read as TeX reads it (texCommands, as the preamble's front matter is): a request in a
 *  comment, in a branch TeX skips (\\iffalse … \\fi, \\iftrue's \\else, a \\newif set false) or in a definition's body is none;
 *  nor is one in a conditional whose branch the source cannot tell (\\ifdefined: `sure`), so that a note is the block's only
 *  where an author surely asks for it (an orphan is body, as LaTeXML drops it). Read in the raw text, \\author{A\\iffalse
 *  \\corref{x}\\fi} would ask for `cor:x` */
function requestsIn(s: string, from: number, to: number, requested: Set<string>, ctx: Ctx) {
  const reqs = labelRequestsOf(paper?.bindings ?? null)
  if (!reqs.size) return
  for (const c of texCommands(s, { from, to, lineEnvs: ctx.lineEnvs, ifs: ctx.ifs, ifValues: ctx.ifValues })) {
    const prefix = reqs.get(c.name)
    if (!prefix || c.inDef || !c.sure) continue
    const arg = /^\s*\{([^{}]*)\}/.exec(s.slice(c.end, to))
    if (arg) for (const k of arg[1]!.split(',')) requested.add(`${prefix}:${k.trim()}`)
  }
}
/** the letters of a text as two labels of a name are compared (LaTeXML's CleanLabel: a creator's `fuzzy` label its name) */
const labelLetters = (t: string) =>
  t
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase()
/** the notes attached by a label (tieNotes' `ofLabel`), once the whole source is read: the author block's where an author
 *  command's argument requests the label (`fuzzy`: where an author's name is the note's key), else body */
function tieLabels(units: SourceUnit<WalkFile>[], requested: ReadonlySet<string>) {
  const names = new Set(units.filter((u) => u.kind === 'author').map((u) => labelLetters(latin1Text(u))))
  for (const u of units) {
    if (u.ofLabel === undefined) continue
    const [prefix, ...rest] = u.ofLabel.split(':'),
      key = rest.join(':')
    if (prefix === 'fuzzy' ? names.has(labelLetters(key)) : requested.has(u.ofLabel)) u.of = 'author'
    delete u.ofLabel
  }
}
/** a unit's text pieces as the source's characters (its UTF-8 bytes read latin1 back as UTF-8) */
const latin1Text = (u: SourceUnit<WalkFile>) => {
  const t = u.pieces
    .filter((p) => p.t === 'text')
    .map((p) => p.s)
    .join('')
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(latin1Bytes(t))
  } catch (e) {
    if (isMemoryError(e)) throw e
    return t
  }
}
/** `f` run with the walk inside the argument of a front matter command of role `role` (the role table's: tieNotes' `within`) */
function inFront<T>(b: Builder, role: string | undefined, f: () => T): T {
  const saved = b.within
  b.within = role
  try {
    return f()
  } finally {
    b.within = saved
  }
}
/** the kind of the units an environment makes, `kind` (a table's cells, an abstract, a theorem), but inside an author block:
 *  there every unit is the block's own, its names or its places as frontBlock cuts them, whatever environment TeX sets it in
 *  (2610.35877v1's `\author{\begin{tabular}{cc} Ayush Mittal & Dhruv Gupta\\ …\end{tabular}}`: its names were table
 *  cells, of the tables' toggle, translated with the author block's off) */
const blockKind = (b: Builder, kind: string | undefined) => (AUTHOR_KINDS.has(b.kind) ? b.kind : kind)
/** commands inside an author block whose argument is a name or a place: IEEEtran's blocks, acmart's parts of an
 *  affiliation. Anything else there — \\email, \\orcid, \\inst{1}, \\textsuperscript — stays as it is. IEEEtran.cls's
 *  \\IEEEauthorblockN and \\IEEEauthorblockA; acmart.cls's \\institution, \\department, \\city, \\state, \\country */
const FRONT_PROSE = new Set([
  'IEEEauthorblockN',
  'IEEEauthorblockA',
  'institution',
  'department',
  'city',
  'state',
  'country',
])
/** the boxes a row of an author block is set in, a line of its own: plain TeX's and LaTeX's \\centerline (\\line{\\hss#1\\hss}),
 *  its argument the row's text, a name or a place (ICLR 2021's `\\author{\\centerline{Alexey Dosovitskiy$^{*,\\dagger}$, …}
 *  \\vspace{1mm}\\\\ … \\centerline{$^*$equal technical contribution, …}\\\\ \\centerline{Google Research, Brain Team}\\\\ …}`,
 *  2010.11929v2: read as one placeholder a row, its block had no unit, and its names, notes and places were one orphan's ink unit,
 *  translated and set in the names' bold). Walked as FRONT_PROSE is, inside an author block alone; elsewhere one placeholder, as
 *  before. Its row is read through it (rowText), so that a row it opens with a mark is a place */
const FRONT_BOXES = new Set(['centerline'])
/** plain TeX's line boxes (ltplain.dtx: \\line is \\hb@xt@\\hsize, \\centerline#1 \\line{\\hss#1\\hss}, \\leftline and \\rightline
 *  alike): their argument the box's content, walked as CONTENT_BOX's (PDF-READER §18.46). \\line is no \\leavevmode: met where no
 *  unit is open, TeX in vertical mode, the box is a line of its own and the text after it begins a paragraph. PIPELINE 29's
 *  walk (olderUnits' shadow, `boxesUnread`) read each as one placeholder, and the shadow reads them so: else the units an author
 *  block's rows are cut into are not `later`, and every unit after the block is numbered again (2010.11929v2) */
const LINE_BOXES = new Set(['centerline', 'leftline', 'rightline'])
/** IEEEtran's blocks, each a group of lines the class sets on its own in a cell of a table: a unit each, so that a
 *  line of names is fitted to its box alone (AUTHOR_WIDE), apart from the places' block and its line breaks; the block of
 *  names (\\IEEEauthorblockN) every line of it names, the block of places (\\IEEEauthorblockA) every line places */
const FRONT_LINES = new Map([
  ['IEEEauthorblockN', 'author'],
  ['IEEEauthorblockA', 'affiliation'],
])
/** import.sty's commands that read a file from a directory, {dir}{file}: whether the directory is the one imported last's */
const IMPORTS = new Map([
  ['import', false],
  ['inputfrom', false],
  ['includefrom', false],
  ['subimport', true],
  ['subinputfrom', true],
  ['subincludefrom', true],
])
/** the boxes of a table's cell whose content argument is the cell's text (the role table's `c`): latex.ltx's \\multicolumn and
 *  \\shortstack, multirow.sty's \\multirow, makecell.sty's \\makecell */
const CELL_BOXES: ReadonlySet<string> = new Set(['multicolumn', 'multirow', 'makecell', 'shortstack'])
/** the inline text commands: latex.ltx's \\textbf, \\textit, \\emph, \\textsl, \\textsc, \\underline, \\textup, \\textrm,
 *  \\textsf, \\textmd and \\textnormal, ulem.sty's \\uline */
const INLINE_TEXT = new Set([
  'textbf',
  'textit',
  'emph',
  'textsl',
  'textsc',
  'underline',
  'textup',
  'textrm',
  'textsf',
  'textmd',
  'textnormal',
  'uline',
])
/** of them, the face commands latex.ltx makes by \\DeclareTextFontCommand (`\\hmode@bgroup … #2\\check@icl ##1\\check@icr
 *  \\egroup`): a group in the line round the text, after which \\maybe@ic's \\sw@slant puts the italic correction before the glue
 *  the text ends in, so that glue stays last; not \\underline (latex.ltx: `$\\@@underline{\\hbox{#1}}$`, a box) nor ulem's \\uline */
const TEXT_FONT: ReadonlySet<string> = new Set([
  'textbf',
  'textit',
  'emph',
  'textsl',
  'textsc',
  'textup',
  'textrm',
  'textsf',
  'textmd',
  'textnormal',
])
/** soul's commands that draw a ground under their argument or a line under or through it, the argument set a syllable at a
 *  time (soul-ori.sty v3.1, which soul.sty v3.1 loads: `\DeclareRobustCommand*\texthl`, `\textul`, `\textst`, and
 *  `\let\hl\texthl`, `\let\ul\textul`, `\let\st\textst`): a text group of their unit where soul sets their argument itself
 *  (soulSets, soulCall); not `\so` nor `\caps`, which space the letters out */
export const SOUL_TEXT: ReadonlySet<string> = new Set(['hl', 'ul', 'st', 'texthl', 'textul', 'textst'])
/** soul's own table of the commands it scans its argument for (soul-ori.sty v3.1, `\SOUL@cmds`): of its
 *  one-argument face commands (type 1, set as `\textbf{\SOUL@do{…}}`, the argument scanned in turn), those the reader reads as a
 *  group of the text anywhere (TEXT_FONT; `\texttt`, `\MakeUppercase` and the rest an element of the reader's, whose marks would
 *  stand bare in soul's scan); and its accents (type 9, put into the word with their letter as one group), the reader's letters
 *  where it makes one of them */
const SOUL_FACES: ReadonlySet<string> = TEXT_FONT,
  SOUL_ACCENTS: ReadonlySet<string> = new Set([
    '`',
    "'",
    '^',
    '"',
    '~',
    '=',
    '.',
    'u',
    'v',
    'H',
    't',
    'c',
    'd',
    'b',
    'r',
  ])
// commands whose last required argument is typeset as it stands — a scaled table, a boxed or coloured phrase, a TikZ
// picture fitted to the column — by how many required arguments they take, that one included. The others (a width,
// an angle, a colour) stay as they are
const CONTENT_BOX = new Map([
  ['resizebox', 3],
  ['scalebox', 2],
  ['adjustbox', 2],
  ['rotatebox', 2],
  ['raisebox', 2],
  ['fbox', 1],
  ['mbox', 1],
  ['framebox', 1],
  ['makebox', 1],
  ['parbox', 2],
  ['colorbox', 2],
  ['fcolorbox', 3],
  ['textcolor', 2],
  ['centerline', 1],
  ['leftline', 1],
  ['rightline', 1],
])
/** the commands of no argument a placeholder of which the marking gives no mark (marks.ts INVISIBLE), by the name the engine
 *  exports: LaTeX's declarations that set no ink (tex-kernel.ts DECLARATION_WORDS) and the spacing, break and page commands of
 *  MARKLESS_WORDS. Whether a command takes an argument is tex-args.ts's (takesNone) */
export const NO_ARG_COMMANDS: ReadonlySet<string> = new Set([...DECLARATION_WORDS, ...MARKLESS_WORDS])
/** booktabs.sty's rules, which take an optional width alone */
const OPT_ONLY = new Set(['toprule', 'midrule', 'bottomrule'])
/** the math environments: latex.ltx's equation, eqnarray, math and displaymath; amsmath.sty's align, alignat, gather,
 *  multline, flalign, subequations; breqn.sty's dmath; IEEEtran.cls's IEEEeqnarray */
const MATH_ENVS =
  /^(equation|align|alignat|gather|multline|flalign|eqnarray|math|displaymath|dmath|IEEEeqnarray|subequations)\*?$/
/** environments whose body is no prose, kept as the paper has it: code, a bibliography's own form, and the drawings, whose body
 *  a package reads with its own parser (TikZ's, PSTricks', xy-pic's: a mark of ours there is a parse error). Which environment
 *  is one shows in no source but by its name, so each is named: xy-pic's `xy` since 2610.21884v1, whose table cells of
 *  `\\ar@{-}(0,0)*++!D{…}` were four cell units, 46 TeX errors at their marks and two compiles of the guard's */
const SKIP_ENVS =
  /^(verbatim|Verbatim|lstlisting|minted|comment|tcblisting|tcboutputlisting|alltt|BVerbatim|LVerbatim|tikzpicture|pgfpicture|forest|array|algorithmic|algorithm2e|thebibliography|bibdiv|biblist|filecontents|picture|asy|pspicture|axis|circuitikz|xy|dot2tex|pythontex|sagesilent)\*?$/
/**
 * Environments TeX reads line by line until a line that holds their \\end: the verbatim kind (the kernel's and
 * verbatim.sty's, fancyvrb's, listings', minted's, moreverb's), filecontents, those of the packages that write their
 * lines out (asy, dot2tex, pythontex, sagetex), and comment.sty's. Nothing of ours may follow their \\begin or their
 * \\end on its line (lineBound): comment.sty ends its environment only at a line that is its \\end and nothing more, and
 * skips the rest of its \\begin's line; verbatim.sty and fancyvrb drop what follows their \\end. 2608.16117's
 * `\\end{comment}\\axtlines{14}` kept its comment open to the end of its file: the marked original failed, and every
 * translation after it. Nor may one go into an argument (FIT_DEF's \\axtfit), which TeX reads whole before the
 * environment could read its lines. The paper's own (lineEnvsOf) are found in its files; acmart's comments
 * (\\specialcomment{acks}, \\excludecomment{CCSXML} …) are listed, since a paper need not ship the class
 */
const LINE_ENVS =
  /^(?:verbatim|Verbatim|BVerbatim|LVerbatim|SaveVerbatim|VerbatimOut|lstlisting|minted|comment|filecontents|tcblisting|tcboutputlisting|verbatimwrite|verbatimtab|boxedverbatim|asy|asydef|dot2tex|pythontex|pycode|pyblock|pyverbatim|sagesilent|sageblock|sagecommandline|acks|CCSXML|printonly|screenonly|anonsuppress)\*?$/
/** the environments of the paper's own that TeX reads by lines (LINE_ENVS), as its files define them — a class it
 *  ships among them (acmart's \\excludecomment{CCSXML}): comment.sty's, fancyvrb's, listings', tcolorbox's and minted's
 *  definitions, and an environment that begins as comment.sty's or a verbatim does (\\newenvironment{x}{\\comment}…,
 *  \\let\\x\\comment) */
const lineEnvsOf = (texts: readonly string[]) => {
  const text = texts.map(uncommented).join('\n'),
    out = new Set<string>()
  // (comment.sty's \excludecomment, \includecomment, \specialcomment, \generalcomment, \processcomment; fancyvrb.sty's
  // \CustomVerbatimEnvironment, \RecustomVerbatimEnvironment, \DefineVerbatimEnvironment; listings.sty's \lstnewenvironment;
  // tcolorbox's \newtcblisting, \renewtcblisting, \…TCBListing, tcblistingscore.code.tex's)
  for (const m of text.matchAll(
    /\\(?:(?:exclude|include|special|general|process)comment|(?:Custom|Recustom|Define)VerbatimEnvironment|lstnewenvironment|(?:new|renew)tcblisting|(?:Declare|New|Renew|Provide)TCBListing)\s*\*?\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/g,
  ))
    out.add(m[1]!.trim())
  // (an environment that begins as comment.sty's comment, latex.ltx's verbatim, fancyvrb.sty's Verbatim, BVerbatim or
  // LVerbatim, listings.sty's lstlisting or minted.sty's minted does: latex.ltx's \newenvironment, TeX's \let)
  for (const m of text.matchAll(
    /\\(?:re)?newenvironment\s*\*?\s*\{([^}]+)\}\s*(?:\[[^\]]*\]\s*)*\{\s*\\(?:comment|verbatim|Verbatim|BVerbatim|LVerbatim|lstlisting|minted)(?![A-Za-z])|\\let\s*\\([A-Za-z]+)\s*=?\s*\\(?:comment|verbatim|Verbatim)(?![A-Za-z])/g,
  ))
    out.add((m[1] ?? m[2])!.trim())
  // minted's \\newminted[name]{lexer}{options}: the environment `name`, else <lexer>code
  for (const m of text.matchAll(/\\newminted\s*(?:\[([^\]]+)\])?\s*\{([^}]+)\}/g))
    out.add(m[1]?.trim() || `${m[2]!.trim()}code`)
  return out
}
/** a display's opening (group 1) and its close (group 2) in an environment's code: a math environment's \\begin or its
 *  command, \\[ or $$ (group 3, either) */
const DISPLAY_NAMES = '(?:equation|align|alignat|gather|multline|flalign|eqnarray|displaymath|dmath|IEEEeqnarray)\\*?'
const DISPLAY_TOKEN = new RegExp(
  String.raw`(\\begin\s*\{\s*${DISPLAY_NAMES}\s*\}|\\${DISPLAY_NAMES}(?![A-Za-z@*])|\\\[)|(\\end\s*\{\s*${DISPLAY_NAMES}\s*\}|\\end${DISPLAY_NAMES}(?![A-Za-z@*])|\\\])|(\$\$)`,
  'g',
)
/** the displays code opens and closes, in order: 1 an opening, -1 a close. TeX's \\\\ and \\$ are no part of one (a
 *  line break's \\\\[2pt] is no \\[) */
const displayTokens = (code: string) =>
  [...code.replace(/\\[\\$]/g, '  ').matchAll(DISPLAY_TOKEN)].map((m) => (m[1] ? 1 : m[2] ? -1 : 0))
/** whether an environment's begin code leaves a display open where it ends, and its end code closes that one before
 *  anything else (a $$ the one or the other, by where it stands) */
const setsDisplay = (begin: string, end: string) => {
  let depth = 0
  for (const d of displayTokens(begin)) depth = Math.max(0, depth + (d || (depth ? -1 : 1)))
  const first = displayTokens(end)[0]
  return depth > 0 && first !== undefined && first !== 1
}
/** the environments of the paper's own that set a display: their begin code opens one that their end code closes
 *  (\\newenvironment{eqsplit}{\\equation\\aligned}{\\endaligned\\endequation}, \\NewDocumentEnvironment{x}{…}{\\[}{\\]}),
 *  by their last definition, as TeX takes it (\\provide… defines nothing a definition before it made). Their body is
 *  math: read as prose, 2310.20360's 89 eqsplit displays were cut into units, whose marks came between a subscript's _
 *  and its operand (\\bfm_\\leavevmode\\axtmark{…}1: "Missing { inserted"). Not one whose begin code sets a display of
 *  its own and closes it, its body the text after it */
const displayEnvsOf = (defs: ReadonlyMap<string, EnvDef>) =>
  new Set([...defs].filter(([, d]) => d.begin !== undefined && setsDisplay(d.begin, d.end)).map(([name]) => name))
/** a listing package's definers of an environment (listings', fancyvrb's, tcolorbox's), its name in group 1; then
 *  minted's \\newminted[name]{lexer}, and a command \\let to a verbatim (\\let\\x\\verbatim, not \\verbatim@font). The definers:
 *  listings.sty's \\lstnewenvironment, fancyvrb.sty's \\DefineVerbatimEnvironment, \\CustomVerbatimEnvironment and
 *  \\RecustomVerbatimEnvironment, tcolorbox's \\newtcblisting, \\renewtcblisting and \\…TCBListing (tcblistingscore.code.tex) */
const LISTING_DEFINERS =
  /\\(?:lstnewenvironment|(?:Define|Custom|Recustom)VerbatimEnvironment|(?:re)?newtcblisting|(?:Declare|New|Renew|Provide)TCBListing)\s*\*?\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/g
const NEWMINTED = /\\newminted\s*(?:\[([^\]]+)\])?\s*\{([^}]+)\}/g
const LET_VERBATIM = /\\let\s*\\([A-Za-z]+)\s*=?\s*\\(?:verbatim|Verbatim)(?![A-Za-z@])/g
/** the definers of an environment: latex.ltx's \\newenvironment, \\renewenvironment and \\New…, \\Renew…, \\Provide…,
 *  \\DeclareDocumentEnvironment; makecmds.sty's \\provideenvironment */
const ENV_DEFINERS =
  /\\(?:(?:re)?newenvironment|provideenvironment|(?:New|Renew|Provide|Declare)DocumentEnvironment)\s*\*?\s*\{([^}]+)\}/g
/**
 * The paper's own environments, by name, as the last of their definitions in its files leaves them, as TeX takes them
 * (\\provide… defines nothing a definition before it made): `{ begin, end }`, the code of one \\newenvironment or an
 * xparse definer made; `{ listing: true }`, one a listing package's definer made (minted's \\newminted{python}{} the
 * environment pythoncode, \\newminted[name]{…} `name`, each with its star) or a \\let to a verbatim. A \\renewenvironment
 * after \\lstnewenvironment{snippet} makes snippet the paper's own again
 */
const envDefinitionsOf = (texts: readonly string[]) => {
  const out = new Map<string, EnvDef>()
  const define = (name: string, def: EnvDef, provide?: boolean) => {
    if (!(provide && out.has(name))) out.set(name, def)
  }
  for (const t of texts.map(uncommented)) {
    const at: [number, () => void][] = []
    for (const m of t.matchAll(LISTING_DEFINERS))
      at.push([m.index, () => define(m[1]!.trim(), { listing: true, typeset: true }, /^\\Provide/.test(m[0]))])
    for (const m of t.matchAll(NEWMINTED)) {
      const name = m[1]?.trim() || `${m[2]!.trim()}code`
      at.push([
        m.index,
        () => {
          define(name, { listing: true, typeset: true })
          define(`${name}*`, { listing: true, typeset: true })
        },
      ])
    }
    for (const m of t.matchAll(LET_VERBATIM)) at.push([m.index, () => define(m[1]!, { listing: true })])
    for (const m of t.matchAll(ENV_DEFINERS)) {
      const doc = m[0].includes('DocumentEnvironment'),
        name = m[1]!.trim()
      let k = skipSpaces(t, m.index + m[0].length)
      // \\newenvironment's [n][default]; a document environment's argument specification, a group
      if (doc) {
        if (t[k] !== '{') continue
        const g = matchGroup(t, k)
        if (g < 0) continue
        k = skipSpaces(t, g)
      } else
        for (let n = 0; n < 2 && t[k] === '['; n++) {
          const e = matchGroup(t, k, '[', ']')
          if (e < 0) break
          k = skipSpaces(t, e)
        }
      if (t[k] !== '{') continue
      const b = matchGroup(t, k),
        k2 = b > 0 ? skipSpaces(t, b) : -1,
        e = t[k2] === '{' ? matchGroup(t, k2) : -1
      if (e > 0)
        at.push([
          m.index,
          () =>
            define(
              name,
              { begin: t.slice(k + 1, b - 1), end: t.slice(k2 + 1, e - 1) },
              /^\\(?:provide|Provide)/.test(m[0]),
            ),
        ])
    }
    for (const [, run] of at.sort((a, b) => a[0] - b[0])) run()
  }
  return out
}
/** the code environments a package defines, whose body the paper's own may open (codeEnvsOf): latex.ltx's verbatim,
 *  fancyvrb.sty's Verbatim, BVerbatim and LVerbatim, listings.sty's lstlisting, minted.sty's minted, alltt.sty's alltt,
 *  tcolorbox's tcblisting (tcblistingscore.code.tex) */
const LISTINGS = new Set([
  'verbatim',
  'Verbatim',
  'BVerbatim',
  'LVerbatim',
  'lstlisting',
  'minted',
  'alltt',
  'tcblisting',
])
/** those whose lines a listing package sets itself, line by line (listings', fancyvrb's and minted's, tcolorbox's over listings):
 *  the layout compile marks their lines by the package's own line hooks, never by the environment's (a box's title or a listing's
 *  caption, set inside the environment, is prose; marks/marks.ts regionsTex): fancyvrb.sty's Verbatim, BVerbatim and
 *  LVerbatim, listings.sty's lstlisting, minted.sty's minted, tcolorbox's tcblisting (tcblistingscore.code.tex) */
const PACKAGE_LINES = new Set(['Verbatim', 'BVerbatim', 'LVerbatim', 'lstlisting', 'minted', 'tcblisting'])
/**
 * The environments a paper defines as code (envDefinitionsOf, by their last definition), whose body stays as the paper
 * has it and is never a unit, as a listing package's own are not (SKIP_ENVS): `code`, one a listing package's definer
 * made or a \\let to a verbatim; one of the paper's own whose begin code opens a code environment — a package's
 * (LISTINGS: \\verbatim, \\begin{Verbatim}), or another of these —; and one whose begin code sets its body as alltt
 * does, in typewriter type with its lines obeyed. Only what the begin code does where it stands: a definition in it
 * (\\def\\code{\\begin{alltt}}, \\newcommand\\code[1]{{\\tt ##1}}) does nothing until it is used (texCommands'
 * `inDef`). `lines`, those of them TeX reads by lines, as the verbatim they open or the listing package that made them
 * (LINE_ENVS): nothing of the reader's on their \\begin's and \\end's lines, their \\end{document} none. 2610.19159's
 * transcripts (\\newenvironment{trajectoryCode}{\\begingroup…\\ttfamily…\\obeylines…}{…}): 832 units of code lines
 * and terminal output sent to the translator, their ASCII punctuation sent back full-width. Not typewriter type alone (a
 * prompt box, whose words are prose: 2608.03063's seqbox) nor lines obeyed alone (verse)
 */
const codeEnvsOf = (defs: ReadonlyMap<string, EnvDef>) => {
  const code = new Set([...defs].filter(([, d]) => d.listing).map(([name]) => name)),
    lines = new Set(code)
  // (`typeset`: those whose lines a listing package sets, one its definer made or one that opens one: PACKAGE_LINES)
  const typeset = new Set([...defs].filter(([, d]) => d.typeset).map(([name]) => name))
  const opened = new Map<string, string[]>()
  for (const [name, d] of defs) {
    if (d.begin === undefined) continue
    const cmds = texCommands(d.begin).filter((c) => !c.inDef),
      has = (n: string) => cmds.some((c) => c.name === n)
    if ((has('ttfamily') || has('tt')) && has('obeylines')) code.add(name)
    opened.set(
      name,
      cmds.flatMap((c) => (c.name !== 'begin' ? [c.name] : c.env ? [c.env, c.env.replace(/\*$/, '')] : [])),
    )
  }
  // an environment that opens one found here is found in turn: until a pass finds none
  for (let found = true; found; ) {
    found = false
    for (const [name, names] of opened) {
      if (!code.has(name) && names.some((n) => LISTINGS.has(n) || code.has(n))) {
        code.add(name)
        found = true
      }
      if (!lines.has(name) && names.some((n) => (LISTINGS.has(n) && LINE_ENVS.test(n)) || lines.has(n))) {
        lines.add(name)
        found = true
      }
      if (!typeset.has(name) && names.some((n) => PACKAGE_LINES.has(n) || typeset.has(n))) {
        typeset.add(name)
        found = true
      }
    }
  }
  return { code, lines, typeset }
}
/** whether `env` is read by lines (LINE_ENVS, or the paper's own `lineEnvs`: by its name, a star in it as defined
 *  (`\\DefineVerbatimEnvironment{Code*}`), or by the name its star is added to) */
const isLineEnv = (env: string, lineEnvs: ReadonlySet<string> | null | undefined) =>
  LINE_ENVS.test(env) || !!lineEnvs?.has(env) || !!lineEnvs?.has(env.replace(/\*$/, ''))
/** whether the line `at` stands on holds, before it, the \\begin or the \\end of an environment read by lines: nothing
 *  of ours goes there (LINE_ENVS) */
const lineBound = (text: string, at: number, lineEnvs: ReadonlySet<string> | null | undefined) => {
  const from = text.lastIndexOf('\n', at - 1) + 1,
    comment = commentsIn(text)
  for (const m of text.slice(from, at).matchAll(/\\(?:begin|end)\s*\{([^}]+)\}/g))
    if (isLineEnv(m[1]!.trim(), lineEnvs) && comment(from + m.index) < 0) return true
  return false
}
/** the text accents: ot1enc.def's and t1enc.def's \\DeclareTextAccent \\', \\`, \\", \\^, \\~, \\=, \\., \\u, \\v, \\H, \\r and
 *  \\DeclareTextCommand \\c, \\d, \\b, t1enc.def's \\k, latex.ltx's \\DeclareTextCommandDefault \\t */
const ACCENTS = new Set(["'", '`', '"', '^', '~', '=', '.', 'u', 'v', 'H', 'c', 'd', 'b', 't', 'r', 'k'])
/** the text accents whose letter goes into its word (accentLetter), by the combining mark each puts on its letter */
const ACCENT_MARKS: Readonly<Record<string, string>> = {
  '`': '\u0300',
  "'": '\u0301',
  '^': '\u0302',
  '~': '\u0303',
  '"': '\u0308',
  c: '\u0327',
  v: '\u030c',
  u: '\u0306',
  H: '\u030b',
  '.': '\u0307',
}
/**
 * The letters those accents make on an ASCII letter (or \\i, \\j) that every way of setting a translation sets as it
 * sets the source's accent: LaTeX's UTF-8 table declares each (utf8enc.dfu, the accent itself under pdfLaTeX, in OT1,
 * T1, T2A and inside CJKutf8's environment alike), and Latin Modern, TeX Gyre (Termes, Heros, Cursor, Pagella) and CMU
 * hold each in every face, upright, bold, italic, sans, mono and small capitals (XeLaTeX with fontspec and xeCJK; a
 * paper's own XeLaTeX font sets the same letter for the source's accent, its TU composite). On TL 2026,
 * measured 2026-10-05: of the 221 letters the ten accents make, 167 are declared, and the fonts lack 22 of those (Ḃ Ḟ Ẏ Ḱ Ẑ Ǩ
 * in either case, and CMU but for its upright roman the cedilla's Ģ Ķ Ļ Ņ Ŗ): 145 letters. Any other accent or letter
 * keeps the accent a placeholder
 */
const SETTABLE = new Set(
  'ÀÁÂÃÄÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝàáâãäçèéêëìíîïñòóôõöùúûüýÿĂăĆćĈĉĊċČčĎďĔĕĖėĚěĜĝĞğĠġĤĥĨĩĬĭİĴĵĹĺĽľŃńŇňŎŏŐőŔŕŘřŚśŜŝŞşŠšŢţŤťŨũŬŭŰűŴŵŶŷŸŹźŻżŽžǍǎǏǐǑǒǓǔǦǧǰǴǵṅỲỳ',
)
/** where the character at s[k] ends, the scanner's view of a source (its bytes read latin1, one code unit a byte): in a UTF-8
 *  file a lead byte with its continuation bytes, one code point, and the combining marks after it (Unicode's \\p{M}) with it,
 *  the base letter and its marks one character as they are drawn; in a file of an 8-bit encoding (`utf8` false) a byte is a
 *  character, as pdfTeX reads it. Cut after its first byte, a letter of UTF-8's two to four bytes decodes to U+FFFD on both
 *  sides of the cut */
function characterEnd(s: string, k: number, to: number, utf8: boolean): number {
  if (!utf8) return k + 1
  const one = (j: number) => {
    let e = j + 1
    if (s.charCodeAt(j) >= 0xc0) while (e < to && (s.charCodeAt(e) & 0xc0) === 0x80) e++
    return e
  }
  let e = one(k)
  while (e < to) {
    const n = one(e)
    if (!/^\p{M}$/u.test(UTF8_LAX.decode(latin1Bytes(s.slice(e, n))))) break
    e = n
  }
  return e
}
/** the letter an accent's argument at s[k] names, as TeX reads it after the accent (spaces skipped): an ASCII letter, or
 *  \\i or \\j — its control word's spaces, and an empty group ending it, with it —, bare or alone in braces; with where
 *  its source ends, or null */
function accentBase(s: string, k: number, to: number): { base: string; end: number } | null {
  k = skipSpaces(s, k)
  if (k < to && /[A-Za-z]/.test(s[k]!)) return { base: s[k]!, end: k + 1 }
  if (s[k] === '\\' && /^[ij](?![A-Za-z@])/.test(s.slice(k + 1, k + 3))) {
    let e = skipSpaces(s, k + 2)
    if (s.startsWith('{}', e)) e += 2
    return e <= to ? { base: s[k + 1]!, end: e } : null
  }
  if (s[k] !== '{') return null
  const e = matchGroup(s, k)
  if (e < 0 || e > to) return null
  const inner = accentBase(s, k + 1, e - 1)
  return inner && skipSpaces(s, inner.end) === e - 1 ? { base: inner.base, end: e } : null
}
/**
 * The letter an accent command makes, read from `end`, past its name: \\~n, \\~{n}, \\v c, \\'\\i, \\'{\\i} → ñ, ñ, č, í, í,
 * where the letter is one Unicode has, every strategy sets it (SETTABLE) and the paper keeps the accent its own (not
 * one of `own`, the accents it defines anew: \\def\\v{\\varphi}); with where its source ends, or null. A letter in its
 * word, the engine reads the word whole: El Ni{\\~n}o went out as `El Ni @d#@e#@f# o southern oscillations`, and came
 * back without the word's end (2610.02069)
 */
function accentLetter(
  s: string,
  end: number,
  name: string,
  to: number,
  own: ReadonlyMap<string, boolean> | null | undefined,
): Letter | null {
  const mark = ACCENT_MARKS[name]
  if (!mark || own?.has(name)) return null
  const arg = accentBase(s, end, to)
  const letter = arg && (arg.base + mark).normalize('NFC')
  return letter && SETTABLE.has(letter) ? { letter, end: arg.end } : null
}
/** the text symbols the source reader reads as characters of a unit's text, each the one character it sets: the kernel's
 *  declared text symbols (tables.ts KERNEL_TEXT_SYMBOLS, generated from the pinned trees' encodings and defaults, held to them by
 *  the release check's `text-symbols`: the dotless \\i and \\j, T1's \\DJ and \\th, TS1's \\textmu and \\texttimes) and the table every
 *  reader of a placeholder reads (text-symbols.ts TEXT_SYMBOLS, whose character stands where both hold a name: they agree), each
 *  only where the paper does not define it (ownLetters): there it is the paper's macro, a placeholder every reader reads as
 *  before (a kernel name, as no symbol), a coloured italic index `\\i` no ı */
export const SOURCE_SYMBOLS: Readonly<Record<string, string>> = Object.freeze({
  ...KERNEL_TEXT_SYMBOLS,
  ...TEXT_SYMBOLS,
})
/** the kernel's letters (SOURCE_SYMBOLS whose character is a letter by Unicode's general category L: \\o, \\ss, \\ae, \\l of Latin
 *  scripts, the dotless \\i and \\j, T1's \\DJ and \\th, TS1's \\textmu), each the one letter it sets, a letter of its word */
const LETTER_COMMANDS: ReadonlyMap<string, string> = new Map(
  Object.entries(SOURCE_SYMBOLS)
    .filter(([k, c]) => /^\\[A-Za-z]+$/.test(k) && /^\p{L}$/u.test(c))
    .map(([k, c]) => [k.slice(1), c]),
)
/**
 * The letter a letter command at s[i] sets (`name`, read from s[i]), as TeX sets it in its word: the spaces after the control
 * word TeX skips, and an empty group ending it, with it — `\\L ukasz`, `\\L{}ukasz`, `Bj\\o rn`, `Stra\\ss e` are Łukasz, Bjørn,
 * Straße —; where the paper does not define the command itself (\\def\\o{\\omega}: ownLetters); with where its source ends, or
 * null.
 * A placeholder would go out as a marker, and a marker a word touches gets a space of ours (planMarkers): 2010.11929v2's
 * `{\\L}ukasz Kaiser` came back as "Ł ukasz Kaiser"
 */
function letterCommand(
  s: string,
  i: number,
  name: string,
  to: number,
  own: ReadonlySet<string> | null | undefined,
  letter: string | undefined = LETTER_COMMANDS.get(name),
): Letter | null {
  if (!letter || own?.has(name) || !s.startsWith(name, i + 1)) return null
  // (from the control word's own end: commandAt's takes a star after it, which none of these has, `Gro\\ss*` a star of the text)
  const word = i + 1 + name.length
  let e = skipSpaces(s, word)
  // (a blank line after it is a paragraph's end, TeX's \\par: none of it the letter's)
  if (s[e] === '\n') e = word
  if (s.startsWith('{}', e)) e += 2
  return e <= to ? { letter, end: e } : null
}
/** the text symbols TeX sets as one character of the text, by name, its character: the front end's own table of them
 *  (SOURCE_SYMBOLS: the kernel's declared ones and text-symbols.ts TEXT_SYMBOLS, each the one character it sets), taken whole,
 *  so that no list of ours grows apart from it (eleven of its symbols were read so, the rest left placeholders: markers that cut
 *  "don\\textquotesingle t", "hole\\textendash{}galaxy", F9 (d)); but `\\_`, which the identifier rule reads (keepIdentifiers), and
 *  the kernel's letters, letters of their word (LETTER_COMMANDS) */
export const TEXT_CHARACTERS: ReadonlyMap<string, string> = new Map(
  Object.keys(SOURCE_SYMBOLS)
    .filter((k) => k !== '\\_' && !LETTER_COMMANDS.has(k.slice(1)))
    .map((k) => [k.slice(1), SOURCE_SYMBOLS[k]!]),
)
/** the characters LaTeX's footnote symbols set in text, as the table holds them (latex.ltx's \\@fnsymbol: \\textasteriskcentered,
 *  \\textdagger, \\textdaggerdbl, \\textsection, \\textparagraph, \\textbardbl; the table's four): a note's mark where it stands as
 *  one (noteMark) */
const NOTE_MARKS: ReadonlySet<string> = new Set(
  ['\\textdagger', '\\textdaggerdbl', '\\textsection', '\\textparagraph'].map((k) => TEXT_SYMBOLS[k]!),
)
/**
 * The character a text symbol at s[i] sets (`name`, read from s[i]), as TeX sets it: a control word's skipped spaces and an empty
 * group ending it with it (`\\textless 5` is "<5"), a control symbol alone (`5\\% of` is "5% of": TeX skips no space after one),
 * an empty group right after it with it; where the paper does not define the command itself (ownLetters); with where its source
 * ends, or null. A placeholder, it went out as a marker, and Microsoft split the term there ("R&D" came back as "D", a verb, then "R&"); as
 * text the translator reads the term; a percent comes back glued as the paper sets it (measured 2026-11-11, Microsoft's Chinese and
 * Japanese on 110 units of the 88 papers, each sent both ways: none refused, 131 of 134 percents glued, every "R&D" one word;
 * over the 88, 1,520 such placeholders in 776 units of 65 papers, and 96 of the textcomp symbols)
 */
function textCharacter(
  s: string,
  i: number,
  name: string,
  to: number,
  own: ReadonlySet<string> | null | undefined,
): Letter | null {
  const char = TEXT_CHARACTERS.get(name)
  if (!char || own?.has(name) || !s.startsWith(name, i + 1)) return null
  if (!/^[A-Za-z]/.test(name)) {
    const e = s.startsWith('{}', i + 2) ? i + 4 : i + 2
    return e <= to ? { letter: char, end: e } : null
  }
  return letterCommand(s, i, name, to, own, char)
}
/** the letter commands and the text characters (textCharacter) a paper's own files define anew (\\renewcommand{\\o}{\\omega},
 *  \\def\\L{\\mathcal{L}}, \\renewcommand{\\textbar}{…}, a \\let, LaTeX's own declarers of a text command: \\DeclareTextCommand{\\i}{OT1}{…}):
 *  there the command is the paper's, and no letter is made of it. Wherever the paper defines a name, the reader does not follow
 *  which definition is in force where (one in a group, a branch, after the call): the name is the paper's throughout */
const ownLetters = (texts: readonly string[]) => {
  const out = new Set<string>()
  // (latex.ltx's \newcommand, \renewcommand, \providecommand, \DeclareRobustCommand and \New…, \Renew…, \Provide…,
  // \Declare…DocumentCommand, its text commands' \DeclareTextCommand, \DeclareTextSymbol, \ProvideTextCommand and their
  // defaults, \UndeclareTextCommand; TeX's \def, \gdef, \edef, \xdef, \let)
  for (const m of texts
    .map(uncommented)
    .join('\n')
    .matchAll(
      /\\(?:(?:(?:re)?newcommand|providecommand)\*?|DeclareRobustCommand\*?|(?:New|Renew|Provide|Declare)DocumentCommand|(?:Declare|Provide|Undeclare)Text(?:Command|Symbol)(?:Default)?|[gex]?def|let)\s*\{?\s*\\([A-Za-z]+(?![A-Za-z@])|[%&#${}])/g,
    ))
    if (LETTER_COMMANDS.has(m[1]!) || TEXT_CHARACTERS.has(m[1]!)) out.add(m[1]!)
  return out
}
/** the accents a paper's own files define anew (\\def\\v{\\varphi}, \\renewcommand{\\H}{\\mathcal{H}}, a package's
 *  \\let\\'…): there the command is the paper's, and no letter is made of it. Each with whether its definition takes an
 *  argument: false where it declares none (\\renewcommand{\\=}{\\textemdash}, \\def\\={…}), true where it declares one or
 *  does not say (\\let, a document command's argument specification) */
const ownAccents = (texts: readonly string[]) => {
  const out = new Map<string, boolean>()
  // (latex.ltx's \newcommand, \renewcommand, \providecommand, \DeclareRobustCommand and \New…, \Renew…, \Provide…,
  // \Declare…DocumentCommand; TeX's \def, \gdef, \edef, \xdef, \let)
  for (const m of texts
    .map(uncommented)
    .join('\n')
    .matchAll(
      /\\((?:re)?newcommand\*?|providecommand\*?|DeclareRobustCommand\*?|(?:New|Renew|Provide|Declare)DocumentCommand|[gex]?def|let)\s*\{?\s*\\([cvuH]|[.'`^~"=])(?![A-Za-z@])\s*\}?\s*(?:\[\s*(\d)\s*\]|(#\d))?/g,
    )) {
    // (\\def states its parameters by #n, a command its count in brackets, none where neither; \\let and a document command do not say)
    const how = m[1]!
    out.set(m[2]!, m[4] ? true : m[3] ? Number(m[3]) > 0 : !/def$|command\*?$/i.test(how) || /Document/.test(how))
  }
  return out
}
// a number with an optional unit; spaces and tabs only, never a line end — the next line is not the command's
const DIMEN = String.raw`[-+]?[ \t]*(?:\d+(?:\.\d*)?|\.\d+)[ \t]*(?:true[ \t]*)?(?:pt|em|ex|cm|mm|in|bp|sp|pc|dd|cc|mu|fill?l?|\\[A-Za-z@]+)?`
// \looseness=-1, \parindent=\z@, \vskip 3pt plus 1fil, \penalty-100: a number, or = followed by a value; and the
// relation of a comparison, \ifdim\lastskip>0pt, \ifnum\value{x}<3
const ASSIGNMENT = new RegExp(
  String.raw`^[ \t]*(?:[=<>][ \t]*(?:${DIMEN}|\\[A-Za-z@]+)|${DIMEN})(?:[ \t]*(?:plus|minus)[ \t]*${DIMEN})*(?![A-Za-z])`,
)
// \hrule height 0.9pt, \vrule width .4pt depth 2pt: a rule's own keywords and sizes
const RULE_SPEC = new RegExp(String.raw`^(?:[ \t]*(?:height|depth|width)[ \t]*${DIMEN})+(?![A-Za-z])`)
/** the tables: latex.ltx's tabular and tabular*, tabularx.sty's, longtable.sty's, tabu.sty's, tabulary.sty's,
 *  supertabular.sty's, xtab.sty's xtabular */
const TABLE_ENVS = /^(tabular|tabularx|tabular\*|longtable|tabu|tabulary|supertabular|xtabular)\*?$/
/** the floats: what TeX sets away from where the source has it, so that a unit written inside one (`inFloat`, whatever holds
 *  it there: a minipage, a subfigure) is no neighbour in the text of the units around it. A longtable breaks across pages where
 *  it stands, and is none */
const FLOAT_ENVS = /^(?:figure\*?|table\*?|wrapfigure|sidewaystable|algorithm|listing)$/
/** a float's type, LaTeX's \@captype in it (the counter its \caption steps, the name its label prints): a starred float's its
 *  own, wrapfig's wrapfigure and rotating's sidewaystable a figure's and a table's. The walk's `inFloat` is it */
const floatTypeOf = (env: string) => env.replace(/\*$/, '').replace(/^(?:wrap|sideways)(?=figure$|table$)/, '')
/** subcaption's environments of a part of a float: their \caption's type is `sub` and their float's (\@captype sub\@captype) */
const SUB_FLOAT_ENVS = /^sub(?:figure|table)$/
/** each caption unit's float type (`floatTypes`, by index), and the units of an algorithm float's body (`pseudocode`): told
 *  beside the units, never on them (a field of a unit is its parent's hash's, as `floats`) */
const CAPTYPES = new WeakMap<SourceUnit<WalkFile>, string>(),
  PSEUDOCODE = new WeakSet<SourceUnit<WalkFile>>()
/** tabularray's tables, \\begin{tblr}[outer]{inner}, and the paper's own (\\NewTblrEnviron): their cells are math where
 *  the table says so — mode = math, imath or dmath, for the cells, a column, a row or one cell, in the table's own
 *  specifications or in \\SetTblrInner for every table. Such a table is math throughout, as an array is: nothing in it
 *  is prose. Walked as prose, its formulas went to the translator, which wrote their parentheses full-width, and a
 *  \\left before one stopped TeX (2608.29181: every way of setting it failed, biber's "bcf is malformed" all it said) */
const TBLR_ENVS = ['tblr', 'longtblr', 'talltblr']
/** a rule across the whole table (booktabs', array's, arydshln's, hhline's, makecell's) and a longtable's head ending,
 *  either of which ends the header; \\cline and \\cmidrule rule part of it, and do not. Their definitions: latex.ltx's \\hline;
 *  arydshln.sty's \\hdashline; array.sty's \\firsthline, \\lasthline; nicematrix.sty's \\Hline; booktabs.sty's \\toprule,
 *  \\midrule, \\bottomrule, \\specialrule; makecell.sty's \\Xhline; paper.cls's \\thickhline; hhline.sty's \\hhline; tabu.sty's
 *  \\tabucline; longtable.sty's \\endhead, \\endfirsthead */
const FULL_RULE =
  /^(?:hline|hdashline|firsthline|lasthline|Hline|toprule|midrule|bottomrule|specialrule|Xhline|thickhline|hhline|tabucline|endhead|endfirsthead)$/
/** a rule across the table that a class defines, read as a rule for a block's bounds (R4, tableGrid's `band`) and as before
 *  otherwise (a cell's content: the header is read off FULL_RULE alone): REVTeX's \\colrule
 *  (revtex4-2.cls), the one such rule of the corpus's tables (2610.20716v1) */
const CLASS_RULE = /^colrule$/
/** a rule under some columns of the table, its columns its argument's range {a-b} (TeX's \\cline, booktabs' \\cmidrule,
 *  arydshln's \\cdashline) */
const PART_RULE = /^(?:cline|cmidrule|cdashline)$/
/** the commands that stand in a cell without being its content — rules, spacing, colour, a strut — each with the
 *  arguments it takes: `o` an optional [..], `p` an optional (..), a digit that many required {..}. Read by their own
 *  arity, so that a cell's first group after them (\\hline {\\bf Parser}) stays the cell's; colortbl's \\rowcolor with its
 *  overhangs after its colour, as the role table reads it (arg-roles.ts) */
const NOT_CONTENT = new Map(
  Object.entries({
    hline: '',
    hdashline: '',
    firsthline: '',
    lasthline: '',
    Hline: '',
    thickhline: '',
    endhead: '',
    endfirsthead: '',
    morecmidrules: '',
    toprule: 'o',
    midrule: 'o',
    bottomrule: 'o',
    addlinespace: 'o',
    specialrule: '3',
    Xhline: '1',
    hhline: '1',
    tabucline: 'o1',
    cline: '1',
    cdashline: '1',
    cmidrule: 'op1',
    vspace: '1',
    noalign: '1',
    rowcolor: 'o1oo',
    arrayrulecolor: 'o1',
    rule: 'o2',
    centering: '',
    raggedright: '',
    raggedleft: '',
    relax: '',
    noindent: '',
    strut: '',
    nopagebreak: 'o',
    pagebreak: 'o',
    newpage: '',
  }),
)
/** past a command's arguments by its spec (NOT_CONTENT) */
function argsBySpec(s: string, i: number, spec: string) {
  for (const a of spec) {
    const k = skipSpaces(s, i)
    if (a === 'o' || a === 'p') {
      const [open, close]: [string, string] = a === 'o' ? ['[', ']'] : ['(', ')']
      if (s[k] === open) {
        const e = matchGroup(s, k, open, close)
        if (e > 0) i = e
      }
      continue
    }
    for (let n = Number(a); n > 0; n--) {
      const q = skipSpaces(s, i)
      if (s[q] !== '{') return i
      const e = matchGroup(s, q)
      if (e < 0) return i
      i = e
    }
  }
  return i
}
/**
 * A table's body as its cells lay it out: each cell's stretch of the
 * source [start, end) between its separators — `&` and the row's end (`\\\\`, `\\tabularnewline`), outside braces, math,
 * comments and nested environments —, its row, its first column and the columns it spans (\\multicolumn{n}), and whether
 * its row is the header's. The header is the rows from the first that holds anything up to the first rule across the
 * whole table after it (FULL_RULE; a partial \\cmidrule under a spanning heading does not end it), when fewer rows stand
 * above that rule than below it: a table with no such rule, or with its only one before the last rows, has no header,
 * and every cell of it belongs to its column (a rule-based reading, the same for every table: the bold of a heading
 * row is not read). `rowEnds`, the paper's macros that end a row as `\\\\` does (rowEndsOf): each one ends it here too, an
 * empty group after it with it, so that the cells after it are placed where the walk cuts them (2610.21924v1's \\tightrow).
 * Each cell's `band`: the row its block begins at (R4, PDF-READER §18.72), the last row at or above its own with a rule over it
 * that crosses one of its columns: across the table (FULL_RULE, CLASS_RULE) or under those columns (PART_RULE's range), set
 * at the row's start; 0 where none
 */
export function tableGrid(
  s: string,
  from: number,
  to: number,
  rowEnds: ReadonlySet<string> | null = null,
  rowEndsAfter: ReadonlyMap<string, number> | null = null,
): GridCell[] {
  const newRow = () => ({ rule: false, filled: false, band: false, cols: new Set<number>() })
  const cells: Omit<GridCell, 'head' | 'band'>[] = [],
    rows = [newRow()]
  let row = 0,
    col = 0,
    span = 1,
    start = from,
    content = false
  const fill = () => {
    content = true
    rows[row]!.filled = true
  }
  const cut = (end: number) => {
    cells.push({ start, end, row, col, span })
    col += span
    span = 1
  }
  let i = from
  while (i < to) {
    const c = s[i]
    if (c === '%') {
      i = skipComment(s, i)
      continue
    }
    if (c === '{') {
      const e = matchGroup(s, i)
      if (e < 0 || e > to) {
        i++
        continue
      }
      if (/\S/.test(s.slice(i + 1, e - 1).replace(/(^|[^\\])%.*$/gm, '$1'))) fill()
      i = e
      continue
    }
    if (c === '$') {
      const e = mathEnd(s, i)
      if (e < 0 || e > to) {
        i++
        continue
      }
      fill()
      i = e
      continue
    }
    if (c === '&') {
      cut(i)
      i++
      start = i
      continue
    }
    if (c !== '\\') {
      if (!/\s/.test(c!)) fill()
      i++
      continue
    }
    const { name, end } = commandAt(s, i)
    // (a macro that ends the row after its arguments, rowEndsAfterOf: the call the row's last cell's, the row ended after it)
    if (rowEndsAfter?.has(name)) {
      // (its arguments as TeX reads them, and the walk (macroArgs): a group, or one token)
      const call = macroArgs(s, end, { params: rowEndsAfter.get(name)!, opt: false }, to)
      if (call) {
        const e = call.end
        fill()
        cut(e)
        row++
        col = 0
        content = false
        rows[row] = newRow()
        i = e
        start = e
        continue
      }
    }
    const ownEnd = !!rowEnds?.has(name)
    if (name === '\\' || name === 'tabularnewline' || ownEnd) {
      cut(i)
      let e = end
      if (ownEnd) {
        const k = skipSpaces(s, e)
        if (s.startsWith('{}', k)) e = k + 2
      } else e = rowEndAt(s, end)
      row++
      col = 0
      content = false
      rows[row] = newRow()
      i = e
      start = e
      continue
    }
    if (name === '(' || name === '[') {
      const e = mathEnd(s, i)
      if (e > 0 && e <= to) {
        fill()
        i = e
        continue
      }
    }
    if (name === 'begin') {
      const m = s.slice(end).match(/^\s*\{([^}]+)\}/)
      if (m) {
        const [, after] = endOfEnv(s, end + m[0].length, m[1]!.trim())
        fill()
        i = Math.min(after, to)
        continue
      }
    }
    if (name === 'verb') {
      const d = s[end],
        e = d ? s.indexOf(d, end + 1) : -1
      fill()
      i = e < 0 || e >= to ? end : e + 1
      continue
    }
    if (name === 'multicolumn') {
      const { args, end: e } = argsAfter(s, end, 3)
      if (args.length === 3) {
        span = Math.max(1, Number.parseInt(s.slice(args[0]!.start + 1, args[0]!.end - 1), 10) || 1)
        if (/\S/.test(s.slice(args[2]!.start + 1, args[2]!.end - 1))) fill()
        i = e
        continue
      }
    }
    // (a class's rule is read as before, the cell's content, and states its block's bound)
    if (CLASS_RULE.test(name)) {
      if (!content) rows[row]!.band = true
      fill()
      i = end
      continue
    }
    if (NOT_CONTENT.has(name)) {
      const e = argsBySpec(s, end, NOT_CONTENT.get(name)!)
      if (!content) {
        if (FULL_RULE.test(name)) rows[row]!.rule = true
        // (a partial rule's columns: its last group's range, 1-based in the source)
        const range = PART_RULE.test(name) ? /\{\s*(\d+)\s*-\s*(\d+)\s*\}\s*$/.exec(s.slice(end, e)) : null
        if (range) for (let k = Number(range[1]) - 1; k < Number(range[2]); k++) rows[row]!.cols.add(k)
      }
      i = e
      continue
    }
    fill()
    i = end
  }
  cut(to)
  // the header: the filled rows up to the first full rule after the first of them, fewer than the filled rows below it
  const filled = rows.map((r, k) => (r.filled ? k : -1)).filter((k) => k >= 0)
  let head = new Set<number>()
  for (let n = 0; n + 1 < filled.length; n++) {
    if (!rows.slice(filled[n]! + 1, filled[n + 1]! + 1).some((r) => r.rule)) continue
    if (n + 1 < filled.length - (n + 1)) head = new Set(filled.slice(0, n + 1))
    break
  }
  const bandOf = (cell: { row: number; col: number; span: number }) => {
    for (let r = cell.row; r > 0; r--) {
      const x = rows[r]!
      if (x.rule || x.band) return r
      for (let k = cell.col; k < cell.col + cell.span; k++) if (x.cols.has(k)) return r
    }
    return 0
  }
  return cells.map((cell) => ({ ...cell, head: head.has(cell.row), band: bandOf(cell) }))
}
/** each cell unit of a table walked from `file` given its cell's place in the grid (tableGrid): the cell whose stretch
 *  holds the unit's start. `table` numbers the paper's tables in the order they are walked */
function placeCells(units: SourceUnit<WalkFile>[], file: WalkFile, grid: GridCell[], table: number) {
  const at = new Map<GridCell, SourceUnit<WalkFile>[]>()
  for (const u of units) {
    if (u.kind !== 'cell' || u.file !== file) continue
    const g =
      grid.find((c) => c.start <= u.start && u.start < c.end) ??
      grid.find((c) => c.start <= u.start && u.start <= c.end)
    if (!g) continue
    u.cell = { table, row: g.row, col: g.col, span: g.span, head: g.head }
    // (a unit of a table nested in a cell is its own table's text cell, placed there first)
    if (PLACED.has(u)) continue
    PLACED.add(u)
    ;(at.get(g) ?? at.set(g, []).get(g)!).push(u)
  }
  return at
}
const PLACED = new WeakSet<SourceUnit<WalkFile>>()
/**
 * R4's facts (PDF-READER §18.72): each body cell of a table that prints text, as a text cell of its block — the cells of one
 * column (its first column and the columns it spans) between the same two rules (tableGrid's `band`) — in `ctx.blocks` by the
 * block. A cell the walk made a unit of is its units (`units`); a cell of none that prints text (`name`): wholly in a code face
 * (\\texttt, \\verb, \\lstinline), or a call of the paper's macro whose body sets text, outside math (macroSetsText); any other is
 * no text cell (a number, a formula, a symbol, an empty cell, a macro that sets none). A header cell is in no block (R3). Not
 * in a dry run (probeBranch's shadow): what it reads is the walk's alone
 */
function noteBlocks(
  at: Map<GridCell, SourceUnit<WalkFile>[]>,
  grid: GridCell[],
  s: string,
  table: number,
  b: Builder,
  ctx: Ctx,
) {
  if (ctx.dry || !ctx.blocks) return
  for (const g of grid) {
    if (g.head) continue
    const units = at.get(g)
    const cls: BlockCell | null = units?.length
      ? { units }
      : cellPrintsText(s.slice(g.start, g.end), b, ctx)
        ? { name: true }
        : null
    if (!cls) continue
    const key = `${table}|${g.col}+${g.span}|${g.band}`
    ;(ctx.blocks.get(key) ?? ctx.blocks.set(key, []).get(key)!).push(cls)
  }
}
/** a cell of no unit that prints text: wholly in a code face, or a call of the paper's macro whose body sets text (outside math) */
function cellPrintsText(src: string, b: Builder, ctx: Ctx) {
  const x = uncommented(src).replace(/\$\$?[^$]*\$\$?|\\\([\s\S]*?\\\)|\\ensuremath\s*\{[^{}]*\}/g, ' ')
  if (/\\texttt\s*\{\s*[^}\s]|\\verb\*?([^A-Za-z\s])(?!\1)|\\(?:lstinline|mintinline)\b/.test(x)) return true
  for (const m of x.matchAll(/\\([A-Za-z@]+)/g)) if (ctx.bodies?.has(m[1]!) && macroSetsText(m[1]!, b, ctx)) return true
  return false
}
/** the paper's macros a body's text is looked for through, nested (macroSetsText): a budget of the walk's, as displayLetters
 *  expands the paper's macros three deep */
const NESTED_MACROS_MAX = 3
/** whether the paper's macro `name`'s body sets text: two letters together where the walk reads it (probeBranch's `words`), or a
 *  call of another of the paper's macros that does (NESTED_MACROS_MAX deep), by the paper, once */
function macroSetsText(name: string, b: Builder, ctx: Ctx, depth = 0): boolean {
  // biome-ignore lint/suspicious/noAssignInExpressions: as written
  const memo = ctx.textMacros ?? (ctx.textMacros = new Map())
  if (memo.has(name)) return memo.get(name)
  memo.set(name, false)
  const body = ctx.bodies.get(name) ?? ''
  const r = probeBranch(body, 0, body.length, b, ctx)
  const sets =
    r.words ||
    (depth < NESTED_MACROS_MAX &&
      [...body.matchAll(/\\([A-Za-z@]+)/g)].some(
        (m) => m[1] !== name && ctx.bodies.has(m[1]!) && macroSetsText(m[1]!, b, ctx, depth + 1),
      ))
  memo.set(name, sets)
  return sets
}
const TBLR_MATH = /\bmode\s*=\s*[id]?math\b/
/** a TeX text's white space at its end trimmed, but a control symbol whole: the blank or line end right after an odd run of
 *  backslashes is a control space's own character (`\\ `, TeX's `\\<return>` the same), never white space after it. Trimmed
 *  whole, `\\def\\newblock{\\ }` (a bibliography style's) ended in a lone backslash, which readsOn took for a command that reads
 *  on (PDF-READER §18.73) */
const texTrimEnd = (text: string) => {
  const t = text.trimEnd()
  return (/\\+$/.exec(t)?.[0].length ?? 0) % 2 ? text.slice(0, t.length + 1) : t
}
const uncommented = (text: string) => text.replace(/(^|[^\\])%.*$/gm, '$1')
/** a text with its comments out as TeX takes them: a comment with its line's end, and the next line's leading spaces, which TeX
 *  skips there, so that a definition's replacement text is the tokens TeX reads (tex-kernel.ts selectsArgument) */
const texUncommented = (text: string) => text.replace(/(^|[^\\])%[^\n]*(?:\n[ \t]*)?/g, '$1')

// ---------------------------------------------------------------- scanning primitives
const isLetter = (c: string) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '@'
function commandAt(s: string, i: number): { name: string; end: number } {
  // s[i] === '\\'
  let j = i + 1
  if (j < s.length && isLetter(s[j]!)) {
    while (j < s.length && isLetter(s[j]!)) j++
    if (s[j] === '*') j++
    return { name: s.slice(i + 1, j).replace(/\*$/, ''), end: j }
  }
  return { name: s[j] ?? '', end: j + 1 }
}
function skipComment(s: string, i: number) {
  while (i < s.length && s[i] !== '\n') i++
  return i
}
/**
 * A web address's `%` as TeX reads it. url.sty's \\url and \\path, hyperref's \\nolinkurl, breakurl's \\burl and the first
 * argument of hyperref's \\href (REVTeX's .bbl's too: `\\begingroup \\@sanitize@url \\@href`) read their argument with `%` a
 * character where TeX has not read those characters already, so `\\href {https://doi.org/…?urlappend=%3Fref%3DPDF…} {…}` is
 * one address. Read as a comment, the address's group never closed: in a .bbl every entry after it read as one (2610.21770v1's
 * 44 to 61; an MNRAS .bbl's `\\href {…2017A%26A…}`, 2608.18626v1), and in the body the paragraph around it lost its pieces
 * (2501.14787v1's `\\href{https://en.wikipedia.org/wiki/Newton%27s_method#…}{here}`: the address cut at its `%`, the rest of its
 * line a comment, five paragraphs drawn in English). Read so only where TeX surely reads the address from the file:
 *  - a BibTeX-written .bbl's entries, whose structure is the style's: from each \\bibitem of its thebibliography on, an address
 *    at the entry's top level (in no group: \\href's own first argument, as both papers have it);
 *  - any other file (bodyPercents): an address at the file's top level, where no command can have read it as its argument
 *    first — in no group, no bracket, no conditional and no environment the file opens but `document`, and the command none the
 *    paper defines itself (an argument, a definition's body, a branch TeX skips, a body tabularx collects, a \\url of the
 *    paper's own: TeX reads the `%` there as a comment, and so does the walk, as before).
 * Each such `%` is written as LITERAL_PERCENT, the same length, so that every reading of the walk (groups, comments, a
 * bibliography's \\bibitem, the document's bounds) sees what TeX sees and every place stays where it is; the units take their
 * `%` back (restorePercents). A text that holds LITERAL_PERCENT already, or no `%`, is returned as it is. `scan`: the paper's
 * conditionals (`ifs`), its environments read by lines (`lineEnvs`) and its code environments the walk skips (`skipEnvs`), and the
 * commands it defines in any form (`defined`: arg-roles.ts
 * paperOf's `own`, \\let and the xparse forms among them; a fallback a package the paper loads overrides is none)
 */
export function urlPercents(text: string, file: string | null | undefined, scan: PercentScan = {}): string {
  if (!text.includes('%') || text.includes(LITERAL_PERCENT)) return text
  if (!/\.bbl$/i.test(file ?? '')) return bodyPercents(text, scan)
  const begin = /\\begin\s*\{thebibliography\}/.exec(text)
  if (!begin) return text
  const end = text.indexOf('\\end{thebibliography}', begin.index),
    to = end < 0 ? text.length : end
  const out = text.split('')
  let changed = false,
    depth = 0,
    entry = false
  for (let i = begin.index + begin[0].length; i < to; i++) {
    const c = text[i]
    if (c === '%') {
      i = skipComment(text, i)
      continue
    }
    if (c === '{') {
      depth++
      continue
    }
    if (c === '}') {
      depth = Math.max(0, depth - 1)
      continue
    }
    if (c !== '\\') continue
    const m = /^\\(?:([A-Za-z@]+)|[\s\S])/.exec(text.slice(i, i + 64))
    const name = m?.[1] ?? null,
      at = i + (m?.[0].length ?? 1)
    i = at - 1
    if (name === 'bibitem') {
      entry = true
      depth = 0
      continue
    }
    if (!entry || depth > 0 || !URL_READERS.has(name)) continue
    const r = literalAddress(text, at, name, out)
    if (!r) continue
    changed ||= r.any
    i = r.end - 1
  }
  return changed ? out.join('') : text
}
/**
 * urlPercents in a file of the body: an address read with `%` a character at the file's top level alone. Read in TeX's order
 * (comments, groups, an optional argument's brackets, \\verb, an environment read by lines passed over as TeX passes them), with
 * each address so read taken whole before what follows it is read, so that a group or a comment after it on its line is seen
 * as TeX sees it. A file whose \\fi closes no conditional the file opens (a command of the paper that opens one, \\def\\iffa
 * {\\iffalse}) cannot be read so: it is returned as it is
 */
function bodyPercents(
  text: string,
  { ifs = new Set(), lineEnvs = null, defined = null, skipEnvs = null }: PercentScan = {},
) {
  const n = text.length,
    out = text.split('')
  let changed = false,
    depth = 0,
    bracket = 0,
    conds = 0
  const envs: string[] = [],
    comment = commentsIn(text)
  for (let i = 0; i < n; i++) {
    const c = text[i]
    if (c === '%') {
      i = skipComment(text, i)
      continue
    }
    if (c === '{') {
      depth++
      continue
    }
    if (c === '}') {
      depth = Math.max(0, depth - 1)
      continue
    }
    if (c === '[' && depth === 0) {
      bracket++
      continue
    }
    if (c === ']' && depth === 0) {
      bracket = Math.max(0, bracket - 1)
      continue
    }
    if (c !== '\\') continue
    const at = i,
      { name, end } = commandAt(text, i)
    i = end - 1
    if (!/^[A-Za-z@]+$/.test(name)) continue
    // (what the walk reads as code, passed over as it passes it: \\verb's text, an inline listing's or minted's, and the body of an
    // environment read by lines or skipped, a code environment's among them — none of it TeX's commands)
    if (name === 'verb') {
      const e = verbEnd(text, end)
      if (e > 0) i = e - 1
      continue
    }
    if (name === 'lstinline' || name === 'mintinline') {
      const e = inlineCodeEnd(text, end, name)
      if (e > 0) i = e - 1
      continue
    }
    if (name === 'begin') {
      const m = /^\s*\{([^{}]*)\}/.exec(text.slice(end, end + 200)),
        // biome-ignore lint/suspicious/noNonNullAssertedOptionalChain: the group's own assertion (a pattern's group that takes part when it matches); the chain still gives none where there is no match
        env = m?.[1]!.trim()
      if (m && (isLineEnv(env!, lineEnvs) || SKIP_ENVS.test(env!) || skipEnvs?.has(env!))) {
        i = endOfEnv(text, end + m[0].length, env!)[1] - 1
        continue
      }
    }
    if (depth > 0) continue
    // (a conditional's name where one is defined, not opened: \\newif\\ifdraft, \\let\\ifdraft\\iftrue, \\def\\ifdraft{…})
    // (and a \\def's parameter text, up to its body's brace, as texCommands reads it: `\\def\\x\\url{…}` runs no \\url)
    if (name === 'newif' || name === 'let' || DEF_PRIMITIVES.has(name)) {
      let k = skipSpaces(text, end)
      if (text[k] === '\\') k = commandAt(text, k).end
      if (name === 'let') {
        k = skipSpaces(text, k)
        if (text[k] === '=') k = skipSpaces(text, k + 1)
        if (text[k] === '\\') k = commandAt(text, k).end
      }
      if (DEF_PRIMITIVES.has(name)) while (k < n && text[k] !== '{' && text[k] !== '%') k++
      i = k - 1
      continue
    }
    if (isConditional(name, ifs)) {
      conds++
      continue
    }
    if (name === 'fi') {
      if (conds === 0) return text
      conds--
      continue
    }
    if (name === 'begin' || name === 'end') {
      const m = /^\s*\{([^{}]*)\}/.exec(text.slice(end, end + 200))
      if (!m) continue
      const env = m[1]!.trim(),
        after = end + m[0].length
      i = after - 1
      if (env === 'document') continue
      if (name === 'begin') envs.push(env)
      else {
        const at = envs.lastIndexOf(env)
        if (at >= 0) envs.length = at
      }
      continue
    }
    // (a command TeX does not run but prints, shows, compares or defines, the operand of the one before it — `\\string\\url`,
    // `\\meaning\\href`, `\\noexpand\\url`: tailOf's operands, OPERAND_OF and SECOND_OPERAND_OF —, reads no address: what follows
    // it is a group, its `%` a comment)
    if (
      !URL_READERS.has(name) ||
      bracket > 0 ||
      conds > 0 ||
      envs.length ||
      defined?.has(name) ||
      operandAt(text, at, comment)
    )
      continue
    const r = literalAddress(text, end, name, out)
    if (!r) continue
    changed ||= r.any
    i = r.end - 1
  }
  return changed ? out.join('') : text
}
/**
 * The address of a URL_READERS command whose name ends at `at`, read as these commands read it (braces counted, `%` a
 * character, `\\` before any character escaping it), each `%` in it written LITERAL_PERCENT into `out`: where the address ends
 * and whether it held any; null where no braced address follows
 */
function literalAddress(text: string, at: number, name: string | null, out: string[]) {
  let k = at
  while (text[k] === ' ' || text[k] === '\t' || text[k] === '\n') k++
  if (name === 'href' && text[k] === '[') {
    const e = matchGroup(text, k, '[', ']')
    if (e > 0) {
      k = e
      while (text[k] === ' ' || text[k] === '\t' || text[k] === '\n') k++
    }
  }
  if (text[k] !== '{') return null
  let d = 0,
    e = -1
  for (let j = k; j < text.length; j++) {
    if (text[j] === '\\') {
      j++
      continue
    }
    if (text[j] === '{') d++
    else if (text[j] === '}' && --d === 0) {
      e = j + 1
      break
    }
  }
  if (e < 0) return null
  // (read as the boundary is: a `\` and the character after it a pair, so that `\%` is the command \% and `\\%` a backslash
  // pair and then the character)
  let any = false
  for (let j = k; j < e; j++) {
    if (text[j] === '\\') {
      j++
      continue
    }
    if (text[j] === '%') {
      out[j] = LITERAL_PERCENT
      any = true
    }
  }
  return { end: e, any }
}
/** what urlPercents writes a `%` TeX reads as a character as: a code no TeX source holds */
const LITERAL_PERCENT = '\u0000'
/** the commands whose argument TeX reads with `%` a character (urlPercents): hyperref's \\href, its first */
const URL_READERS: NameSet = new Set(['url', 'nolinkurl', 'path', 'burl', 'href'])
/** a unit's strings and its pieces' with each LITERAL_PERCENT a `%` again, as the paper writes it (urlPercents) */
function restorePercents(units: readonly SourceUnit<WalkFile>[]) {
  const fix = (o: Record<string, unknown>) => {
    for (const k of Object.keys(o))
      if (typeof o[k] === 'string' && o[k].includes(LITERAL_PERCENT)) o[k] = o[k].replaceAll(LITERAL_PERCENT, '%')
  }
  for (const u of units) {
    fix(u)
    for (const p of u.pieces ?? []) fix(p)
  }
}
function matchGroup(s: string, i: number, open = '{', close = '}') {
  // s[i] === open; returns index after the matching close, or -1
  let depth = 0
  for (let j = i; j < s.length; j++) {
    const c = s[j]
    if (c === '\\') {
      j++
      continue
    }
    if (c === '%') {
      j = skipComment(s, j)
      continue
    }
    if (c === open) depth++
    else if (c === close && --depth === 0) return j + 1
  }
  return -1
}
/** spaces and tabs, and at most one line end: TeX lets an argument follow on the next line, but a blank line is \par.
 *  A comment goes with the line end it takes, and an empty line after it is still \par: an argument after
 *  `\includegraphics[width=\textwidth]%{old.png}` on the next line is the command's (2608.23517's {sqrt.png}, walked as
 *  text, stopped TeX at "Missing \endcsname") */
function skipSpaces(s: string, i: number) {
  let lines = 0,
    fresh = false
  while (i < s.length) {
    if (s[i] === ' ' || s[i] === '\t') i++
    else if (s[i] === '%') {
      const e = s.indexOf('\n', i)
      if (e < 0) return s.length
      i = e + 1
      fresh = true
    } else if (s[i] === '\n' && lines === 0 && !fresh) {
      lines++
      i++
      fresh = true
    } else break
  }
  return i
}
/**
 * Where LaTeX's `\\\\` ends, read from `end`, the end of its name: the command, its optional star, its optional `[length]`, as its
 * definitions read them (PDF-READER §18.75). Every one of them reads the star first, then the bracket: the kernel's \\@normalcr
 * (a paragraph) and \\@centercr (center, flushleft, flushright), its \\@tabularcr, array.sty's \\@arraycr, longtable.sty's
 * \\LT@tabularcr, amsmath.sty's \\math@cr. The bracket is read by \\@ifnextchar, which passes over blanks (a space token: spaces,
 * a line's end; a comment and the next line's leading blanks make none; a blank line is \\par and ends the look), in all but
 * amsmath's displays, whose \\math@cr@ reads it with \\new@ifnextchar, which does not; no unit is cut in a display (its body is
 * one placeholder), so no reader here reads one. The star is read by \\@ifstar: the kernel's passes over blanks, amsgen.sty's
 * (loaded by amsmath, amstext, amsopn, amsbsy and the classes that load them) does not, and which one is in force a package or a
 * class of the TeX tree decides, out of the source's sight. A star after blanks is read as the command's: the reading under
 * which the marked source is TeX's own either way, no mark standing between `\\\\` and a star TeX may take (where amsgen's is in
 * force, TeX sets that star as text no unit holds: missing, never wrong). One statement for the table's grid (tableGrid) and the
 * walk (a cell's end, a paragraph's forced break)
 */
export function rowEndAt(s: string, end: number): number {
  let e = end
  const k = skipSpaces(s, e)
  if (s[k] === '*') e = k + 1
  const b = skipSpaces(s, e)
  if (s[b] === '[') {
    const g = matchGroup(s, b, '[', ']')
    if (g > 0) e = g
  }
  return e
}
/**
 * A bibliography entry's field command (BIB_TEXT) read as TeX reads its call, by the definition in force where the entries are
 * set: the bibliography head's where it made one (bibDefinitions, read in the order TeX runs it), else the paper's own
 * (paperMacros). Where that definition says which of its arguments its body sets as text (argumentSet), the call's shape and
 * that argument are the definition's: its parameter count, its optional first argument (`[2][]{#2}`, which takes no braced
 * group: the call's braced groups are its #2, #3, …, and a call that supplies it, `\\bibinfo[x]{Ann}`, has it first), the
 * parameter its body sets. `\\bibinfo{author}{Ann}` under `[2][]{#2}` sets "author", its #2, and the group after it is text of
 * its own; under `[3][]{#3}` it sets "Ann"; under `\\def\\bibinfo#1#2{#1}` it sets "author" and drops "Ann". A standard command
 * whose definition the paper and the head do not give (a class's or a package's), or one whose body sets no single argument,
 * keeps its fixed slot (BIB_TEXT). Returns the definition, the parameter TeX sets as it stands (`arg`, from 1) and the index of
 * its braced group (`before`), the braced groups and where the call ends; null where the call is not of its form, or where the
 * argument set is the optional one
 */
function fieldCall(s: string, end: number, name: string, ctx: Ctx) {
  const def = ctx.bibDefs?.get(name) ?? ctx.macros.get(name)
  const set = def && argumentSet(def)
  const shift = (set ? set.opt : def?.opt) ? 1 : 0,
    arg = set ? set.arg : BIB_TEXT.get(name)! + 1,
    count = (set ? set.of : arg) - shift,
    before = arg - 1 - shift
  if (before < 0 || before >= count) return null
  const supplied = shift && s[skipSpaces(s, end)] === '[' ? 1 : 0
  const { args, end: e } = argsAfter(s, end, count + supplied)
  const reqs = args.filter((a) => a.kind === 'req')
  if (args.length !== count + supplied || reqs.length !== count || (supplied && args[0]!.kind !== 'opt')) return null
  return { def, arg, before, reqs, end: e }
}
/**
 * The argument a definition's body sets as text, and how many it takes: a body that is one parameter or a kernel selector
 * (selectsArgument: `#2`, `\\@secondoftwo`), else the one parameter its body typesets as prose and hands to nothing else
 * (paramUse, as paperMacros reads a macro's prose), the optional first never; null where it sets none or several
 */
function argumentSet(def: Macro | BibDef) {
  const body = texUncommented(def.def),
    opt = !!def.opt && def.params > 0
  const sel = selectsArgument(def.params, body)
  if (sel) return { of: sel.of, arg: sel.arg, opt: opt && sel.of === def.params }
  const use = underCodes('scriptless' in def && def.scriptless, () => throughBoxes(paramUse(body, 0, body.length)))
  const text = [...use.text].filter((n) => n <= def.params && !use.other.has(n) && !(opt && n === 1))
  return text.length === 1 ? { of: def.params, arg: text[0]!, opt } : null
}
/** the arguments right after a command: [..] and {..} groups, optional spaces between, no blank line */
function argsAfter(s: string, i: number, max = 9): { args: GroupArg[]; end: number } {
  const args: GroupArg[] = []
  for (let n = 0; n < max; n++) {
    let k = skipSpaces(s, i)
    if (s[k] === '*' && (s[k + 1] === '{' || s[k + 1] === '[')) k++
    if (s[k] === '[') {
      const e = matchGroup(s, k, '[', ']')
      if (e < 0) break
      args.push({ kind: 'opt', start: k, end: e })
      i = e
      continue
    }
    if (s[k] === '{') {
      const e = matchGroup(s, k)
      if (e < 0) break
      args.push({ kind: 'req', start: k, end: e })
      i = e
      continue
    }
    break
  }
  return { args, end: i }
}
/** the arguments of a command whose form is known, as argsAfter reads groups: `form` one character per parameter, `[` an
 *  optional one where it is given, `{` a required group (where none is, the reading stops), a star before the first where
 *  written. Nothing past the form: a group after it is the text's */
function argsOfForm(s: string, i: number, form: string): { args: GroupArg[]; end: number } {
  const args: GroupArg[] = []
  const k0 = skipSpaces(s, i)
  if (s[k0] === '*' && (s[k0 + 1] === '{' || s[k0 + 1] === '[')) i = k0 + 1
  for (const shape of form) {
    const k = skipSpaces(s, i)
    if (shape === '[') {
      if (s[k] !== '[') continue
      const e = matchGroup(s, k, '[', ']')
      if (e < 0) break
      args.push({ kind: 'opt', start: k, end: e })
      i = e
      continue
    }
    if (s[k] !== '{') break
    const e = matchGroup(s, k)
    if (e < 0) break
    args.push({ kind: 'req', start: k, end: e })
    i = e
  }
  return { args, end: i }
}
/**
 * A front matter command's call as its class reads it (FRONT_MATTER): its form's arguments (argsOfForm), and every optional
 * argument right after its text, which a class reads by looking past it (\\@ifnextchar[): the Elsevier classes' \\author[1]{Name}
 * [orcid=…]. Read short, the option was walked as the text after the call, a unit of its own "[orcid=0000-…]" whose start mark
 * stood between the call and its option: the class did not see it, set the bracket as text and the marked original ran a page
 * longer than the paper (2610.21084v1, cas-sc: 50 pages against 49, refused). `to` bounds the reading
 */
function frontArgs(s: string, i: number, name: string, ctx: Ctx, to = s.length) {
  const { args, end: formEnd } = argsOfForm(s, i, unitForm(name, ctx))
  let end = formEnd
  if (args.at(-1)?.kind === 'req')
    for (;;) {
      const k = skipSpaces(s, end)
      if (s[k] !== '[') break
      const e = matchGroup(s, k, '[', ']')
      if (e < 0 || e > to) break
      args.push({ kind: 'opt', start: k, end: e })
      end = e
    }
  return { args, end }
}
/** the forms of the commands whose argument is a unit of their own (HEADINGS, OWN_UNIT_ARG, FRONT_MATTER) where it is not
 *  `[{`: LaTeX's sectioning commands (\\@startsection) take a star, a short title and the title, a caption, a footnote, a
 *  \\thanks, a \\title and an author block (authblk's \\author[1]{…}, elsarticle's \\address[a]{…}) an optional argument and
 *  their text. subcaption's \\subcaptionbox[list]{heading}[width][pos]{contents}: up to its contents, which are walked as
 *  they stand. Taken as `up to two groups`, the stray `{` on the line after 2610.31660v1's \\subsection{…}, closed 330
 *  lines later, was the heading's second argument, and §II.A to mid-§IV had no unit (57 units, now 126) */
const UNIT_FORMS: Readonly<Record<string, string>> = { subcaptionbox: '[{[[', captionof: '{[{', tablecaption: '{' }
/** such a command's form: the paper's own definition where it gives one an arity (\\renewcommand{\\section}[2]{…}, in its
 *  files or a class it ships), else LaTeX's. One of no parameter (\\renewcommand\\section{\\@startsection…}) reads on in its
 *  body: LaTeX's form is what it reads */
function unitForm(name: string, ctx: Ctx) {
  const macro = ctx.macros.get(name)
  if (macro && macro.params > 0) return (macro.opt ? '[' : '') + '{'.repeat(macro.params - (macro.opt ? 1 : 0))
  return UNIT_FORMS[name] ?? '[{'
}
/** a citation command: natbib's, biblatex's, apacite's (\cite, \citep, \citet, \parencite, \textcite, \citeA, \citeNP,
 *  \fullcite …) */
const CITATION = /^[A-Za-z]*cite[A-Za-z]*$/i
/** apacite's prenote at s[k] (`<`), \cite<e.g.,>[p.~5]{key}: after its closing `>`, outside every brace group and
 *  within the paragraph; -1 where there is none */
function angleGroup(s: string, k: number) {
  let depth = 0
  for (let j = k + 1; j < s.length; j++) {
    const c = s[j]
    if (c === '\\') {
      j++
      continue
    }
    if (c === '%') {
      j = skipComment(s, j)
      continue
    }
    if (c === '\n' && /^\n[ \t]*\n/.test(s.slice(j, j + 80))) return -1
    if (c === '{') depth++
    else if (c === '}' && --depth < 0) return -1
    else if (c === '>' && depth === 0) return j + 1
  }
  return -1
}
/**
 * A citation's arguments, the whole call one placeholder: apacite's prenote in angle brackets, or biblatex's notes for
 * all of a multicite's citations in parentheses (\cites(see)(and more)[p.~2]{a}{b}), then every adjacent [..] and {..}
 * as for any command (natbib's \citep[see][p.~5]{key}). Read as text, apacite's
 * \cite<>[available at \url{…}]{modified_code} sent `<>[available at` and the key's words to the engine, the key's `_`
 * a placeholder, and the translated key stopped TeX (2610.02069, fault B). Those notes only where a key follows them,
 * within the paragraph: a `<` or a `(` after a citation that takes none is the text's
 */
function citationArgs(s: string, i: number, name: string): { args: GroupArg[]; end: number } {
  const notes: GroupArg[] = []
  let at = i
  for (let n = 0; n < 2; n++) {
    const k = skipSpaces(s, at),
      multi = /cites$/i.test(name)
    const e = !multi && !n && s[k] === '<' ? angleGroup(s, k) : multi && s[k] === '(' ? matchGroup(s, k, '(', ')') : -1
    if (e < 0 || /\n[ \t]*\n/.test(s.slice(k, e))) break
    notes.push({ kind: 'opt', start: k, end: e })
    at = e
  }
  const rest = notes.length ? argsAfter(s, at) : null
  return rest?.args.some((a) => a.kind === 'req') ? { args: [...notes, ...rest.args], end: rest.end } : argsAfter(s, i)
}
/** the paper loadProject reads (arg-roles.ts paperOf): its LaTeXML bindings and the commands its own files define,
 *  whose arguments the table cannot know (melba.cls's \\def\\firstname{…}, which LaTeXML's moderncv gives one). Set for
 *  the time a project is read — loadProject is synchronous —, else null: the kernel's forms and those written out */
let paper: ArgPaper | null = null
/** soul as the paper read loads it (soulOf): the commands the paper registers with it, which soul then sets otherwise than its
 *  own table says; null where the paper loads no soul. For the time a project is read, as `paper` */
let soul: { registered: ReadonlySet<string> } | null = null
/** the judgement of a soul call's argument under way (soulArgOf's dry run of it, soulRead), and whether that run met a call
 *  of soul's inside it, in an \\mbox of the argument too; null outside a judgement. soul cannot set a call inside another
 *  (soul-ori.sty v3.1, compiled in both pinned years: "Reconstruction failed", a black square where the box stood, the inner
 *  call's text never set), so the outer call stays one placeholder, and no call is judged inside another (judged at each
 *  meeting, a call at depth d was judged 2^(d-1) times) */
let soulJudged: { nested: boolean } | null = null
/** the judgements of soul calls' arguments (soulRead) made while this module is loaded: a test holds them to one a call */
let soulReads = 0
export const soulReadCount = () => soulReads
/** whether a paper (paperOf over its files' texts) loads soul — by name (`soul`, or `soulutf8`, which loads it), or through a
 *  binding that requires it — and the commands its files register with soul (`\soulregister`, `\soulaccent`, `\soulfont`) */
function soulOf(texts: readonly string[], p: ArgPaper): { registered: ReadonlySet<string> } | null {
  if (!p.packages.has('soul') && !p.packages.has('soulutf8') && !loads(p, 'soul.sty')) return null
  const registered = new Set<string>()
  for (const t of texts.map(uncommented))
    for (const m of t.matchAll(/\\soul(?:register|accent|font)\s*\{?\s*\\([A-Za-z@]+|[^A-Za-z@\s])/g))
      registered.add(m[1]!)
  return { registered }
}
/** a name soul's table holds as the kernel's or soul's (SOUL_FACES, SOUL_ACCENTS), where it means that here: the paper neither
 *  defines it (`paper.own`) nor registers it with soul (soulOf) */
const soulsOwn = (name: string) => !paper?.own.has(name) && !soul?.registered.has(name)
/**
 * Whether soul sets s[from…to), a call's argument, itself, token by token (soul-ori.sty v3.1, `\SOUL@scan` after
 * `\SOUL@expand`): characters, spaces and ties (`~`, its no-break space), a line's end that ends no paragraph; a formula `$…$`
 * (`\SOUL@addmath`, set as an `\hbox`); an `\mbox{…}` or `\hbox{…}`, whatever it holds (`\SOUL@addprotect`, set as an `\hbox`);
 * a face command of its table (SOUL_FACES) round an argument soul sets so in turn; an accent of its table with its letter
 * (SOUL_ACCENTS: accentBase's, a letter, `\i` or `\j`, bare or alone in braces); a character latex.ltx gives a control symbol
 * by `\chardef` (`\%`, `\&`, `\#`), set as that character. Not a brace group (`\SOUL@addgroup` sets it whole), a forced break,
 * a comment, a declaration, a footnote, nor any other command; nor a face or an accent the paper defines itself or registers
 * with soul (soulsOwn): there soul's table says another thing than the reader reads. `\SOUL@eval` meets the token `\mbox` or
 * `\hbox` by `\ifx` before its last branch looks a token up in the table (`\SOUL@dotoken`), so a registration of either is
 * never read; and `\SOUL@addprotect` drops the token and sets `\hbox{…}` of what it holds: an `\mbox` is soul's whatever the
 * paper defines for the name, no definition of the paper's runs there (a class's `\let\mbox\relax` in hyperref's bookmark
 * hook, IEEEtran's, put the name in `paper.own`); not an `\hbox` the paper defines, whose meaning soul's own `\hbox` runs
 */
function soulSets(s: string, from: number, to: number): boolean {
  for (let k = from; k < to; ) {
    const c = s[k]!
    if (c === '\n') {
      let n = k + 1
      while (n < to && (s[n] === ' ' || s[n] === '\t')) n++
      if (s[n] === '\n') return false
      k = n
      continue
    }
    if (c === '$') {
      const e = s[k + 1] === '$' ? -1 : mathEnd(s, k)
      if (e < 0 || e > to) return false
      k = e
      continue
    }
    if ('{}%#&^_'.includes(c)) return false
    if (c !== '\\') {
      k++
      continue
    }
    const { name, end } = commandAt(s, k)
    if (isLetter(name[0] ?? '') && s[end - 1] === '*') return false
    if (name === '%' || name === '&' || name === '#') {
      k = end
      continue
    }
    const box = name === 'mbox' || name === 'hbox'
    if (box ? name === 'hbox' && paper?.own.has(name) : !soulsOwn(name)) return false
    if (SOUL_ACCENTS.has(name)) {
      const base = accentBase(s, end, to)
      if (!base) return false
      k = base.end
      continue
    }
    const at = skipSpaces(s, end),
      e = s[at] === '{' ? matchGroup(s, at) : -1
    if (e < 0 || e > to) return false
    if (SOUL_FACES.has(name) ? !soulSets(s, at + 1, e - 1) : !box) return false
    k = e
  }
  return true
}
/** whether what follows a call's source at s[e] sets a glyph against its last: a letter, a digit or a character of more than
 *  one byte (a UTF-8 letter), a command (not `\\`, the line's end), a group or a formula, read past the closing braces of the
 *  groups the call ends and past a comment, as TeX reads them; not a space, a line's end, a tie or a punctuation mark */
function gluedAfter(s: string, e: number): boolean {
  let k = e
  for (;;) {
    while (s[k] === '}') k++
    if (s[k] !== '%') break
    k = skipComment(s, k) + 1
    while (s[k] === ' ' || s[k] === '\t') k++
    if (s[k] === '\n') return false
  }
  const c = s[k]
  if (c === undefined) return false
  if (c === '\\') return s[k + 1] !== '\\'
  return c === '{' || c === '$' || wordCharacter(c)
}
/** a character of a word as group-rules.ts reads one beside a group (a letter or a digit), in the source's view (its bytes read
 *  latin1): an ASCII letter or digit, or a byte of a character of more than one */
const wordCharacter = (c: string | undefined) => !!c && (/[A-Za-z0-9]/.test(c) || c.charCodeAt(0) >= 0x80)
/** a definition of the paper's as takesNone reads it: its parameters and body (a \\newcommand's or a \\def's of undelimited
 *  parameters, a document command's of none), the command a \\let gives it the meaning of, or null for any other form (an
 *  optional argument, a delimited parameter text, \\futurelet, a register, a math operator, a conditional of \\newif's) */
type OwnDefinition = { params: number; body: string } | { as: string } | null
/** the paper's own definitions by name (ownDefinitionsOf), for the time a project is read, as `paper`; else null. And what
 *  takesNone has judged of them (a name judged is put in at once, false, so that a definition that reaches itself is none) */
let ownDefinitions: ReadonlyMap<string, readonly OwnDefinition[]> | null = null
let ownJudged = new Map<string, boolean>()
/** every definition the paper's files make of a name (ANY_DEFINITION, the definers the source reader reads: arg-roles.ts paperOf's
 *  among them), each read as OwnDefinition; a comment's none */
function ownDefinitionsOf(texts: readonly string[]): Map<string, OwnDefinition[]> {
  const out = new Map<string, OwnDefinition[]>()
  for (const t of texts) {
    const comment = commentsIn(t)
    for (const m of t.matchAll(ANY_DEFINITION)) {
      if (comment(m.index) >= 0) continue
      const name = m[1]!,
        definer = /^\\([A-Za-z]+)/.exec(m[0])![1]!
      let k = skipSpaces(t, m.index + m[0].length)
      if (t[k] === '}') k = skipSpaces(t, k + 1)
      let d: OwnDefinition = null
      if (/^(?:(?:re)?newcommand|providecommand|DeclareRobustCommand)$/.test(definer)) {
        if (t[k] === '*') k = skipSpaces(t, k + 1)
        const n = /^\[\s*(\d)\s*\]\s*/.exec(t.slice(k))
        if (n) k += n[0].length
        const e = t[k] === '{' ? matchGroup(t, k) : -1
        if (e > 0) d = { params: Number(n?.[1] ?? 0), body: t.slice(k + 1, e - 1) }
      } else if (/^[gex]?def$/.test(definer)) {
        const p = /^(?:#\d)*/.exec(t.slice(k))![0]
        const e = t[k + p.length] === '{' ? matchGroup(t, k + p.length) : -1
        if (e > 0) d = { params: p.length / 2, body: t.slice(k + p.length + 1, e - 1) }
      } else if (definer === 'let') {
        const v = /^=?\s*(?:\\([A-Za-z@]+)|([^\\\s]))/.exec(t.slice(k))
        d = v?.[1] ? { as: v[1] } : v?.[2] ? { params: 0, body: '' } : null
      } else if (/DocumentCommand$/.test(definer)) {
        const spec = /^\{\s*\}\s*/.exec(t.slice(k))
        const at = spec ? k + spec[0].length : -1,
          e = at >= 0 && t[at] === '{' ? matchGroup(t, at) : -1
        if (e > 0) d = { params: 0, body: t.slice(at + 1, e - 1) }
      }
      ;(out.get(name) ?? out.set(name, []).get(name)!).push(d)
    }
  }
  return out
}
/**
 * Whether a command takes no argument, a group or a token after it never its (PDF-READER §18.73): the one question every reader of
 * a source asks of a name (the walk, a body's parameters, a body's last command, a row's lead). The kernel's table alone GRANTS
 * it (tex-args.ts takesNoArgument); a paper's definition of the name can only WITHDRAW it, and the call is then a command not
 * known, as any the table does not list: where the paper defines the name (`paper`'s own, every definer arg-roles.ts paperOf
 * reads), it keeps the table's answer only where every one of its definitions takes no parameter and its body does not read on
 * (readsOn), or is a \\let of a name that takes none; any other form (a parameter, an optional argument, a delimited parameter
 * text, a form the reader does not read) withdraws it. A paper's definition never grants it to a name the table does not list,
 * and never changes what a command that takes arguments takes: the reader cannot know a definition's scope, and a class's
 * local `\\let\\cite\\relax` (aastex's, inside a command of its own), which TeX never applies at the call, made a macro's
 * `\\cite{key}` read its key as prose. Asked of the table alone, a paper's `\\renewcommand{\\S}[1]{\\label{#1}}` was still
 * the kernel's \\S, and a wrapper's parameter handed to it a label's key read as prose; a class's `\\renewcommand{\\large}{…}`,
 * of no parameter, keeps it
 */
function takesNone(name: string): boolean {
  if (!takesNoArgument(name)) return false
  if (!paper?.own.has(name)) return true
  const defs = ownDefinitions?.get(name)
  if (!defs?.length) return false
  const judged = ownJudged.get(name)
  if (judged !== undefined) return judged
  ownJudged.set(name, false)
  const none = defs.every(
    (d) => d !== null && ('as' in d ? takesNone(d.as) : d.params === 0 && !readsOn(d.body, takesNone)),
  )
  ownJudged.set(name, none)
  return none
}
/** the walk's meanings in force (Ctx.meanings) for the time a project is read (readProject), else null: what Builder.ph reads a
 *  call of the paper's own command by (ownOf) */
let walking: Pick<Ctx, 'meanings' | 'ifs'> | null = null
/** whether a placeholder's leading control word is a paper's macro whose meaning in force opens a conditional it does not close
 *  (opensConditional: `\\def\\iffa{\\iffalse}`, `\\def\\opn{\\ifnum1=1 }`): no probe asks it (opensIf, marks.ts) */
function opensIfOf(src: string): boolean {
  const name = /^\\([A-Za-z@]+)/.exec(src)?.[1]
  const m = name === undefined ? undefined : walking?.meanings?.get(name)
  return m !== undefined && m !== 'unsure' && opensConditional(m.body, walking?.ifs)
}
/** whether a placeholder is a call of a macro whose meaning in force opens a conditional it does not close, as the reader stated
 *  it where it made the piece (Builder.ph): set in a box of the probe's it would skip or take what follows the box */
export const opensIf = (p: { t?: string } | null | undefined): boolean => p?.t === 'ph' && OPENS_IF.has(p)
/** how the reader reads a placeholder whose leading control word the paper defines (OwnReading), by the meaning in force where
 *  the walk stands; undefined where the paper does not define it, or no project is read */
function ownOf(src: string): OwnReading | undefined {
  const name = /^\\([A-Za-z@]+)/.exec(src)?.[1]
  if (name === undefined || !paper?.own.has(name)) return undefined
  const m = walking?.meanings?.get(name)
  return m === undefined || m === 'unsure' ? 'unread' : m.params > 0 || m.delim !== null ? 'args' : 'none'
}
/**
 * A command's arguments: a citation's every adjacent one, its notes in angle brackets or parentheses with them
 * (citationArgs); one whose parameters the role table knows (arg-roles.ts), exactly those as TeX takes them — a group
 * or a single token each, an optional one where it is given; a bracket after them is the text's (Assumption~\\ref{a}[(i)
 * and (iii)], 2608.10322), one before a required argument an optional one the table does not know of; else, a command
 * the table does not know, every adjacent one (some prose stays untranslated, nothing breaks). Taken as every adjacent group, \setlength\tabcolsep{1.0mm}'s {1.0mm} and the group of three tables after it
 * were \tabcolsep's (2307.16209: three captions in English). `known`, read by the table; each argument's `role` and
 * `param` (its parameter's index) then too. A register (\tabcolsep) takes none: TeX's assignment after it is read with it
 */
function commandArgs(s: string, i: number, name: string, to = s.length): CallArgs {
  if (CITATION.test(name)) return citationArgs(s, i, name)
  const params = paperParams(name, paper)
  if (params) {
    if (params.length === 1 && params[0]!.shape === '=') return { args: [], end: i, known: true }
    const r = readArgs(s, i, params, to)
    if (r.complete) {
      const args: (RoleArg & { kind: 'opt' | 'req' })[] = r.args.map((a) => ({
        ...a,
        kind: a.shape === '[' ? 'opt' : 'req',
      }))
      // a last argument TeX takes as one token that is a command it sets (text, content, an untyped argument): TeX hands
      // the command the token, which reads its own arguments where it stands, so the call ends past them
      // (\\raise2pt\\hbox{…}) — the walk never ends a placeholder between a command and its arguments, where a lead or a
      // mark would be written. Taken alone, a \\begin read as a box's content left its {center} a group of text, and the
      // lead was written inside the environment's name. The token's own groups of text and content come
      // with it (`kind` 'inner', no `param`: no argument of this command's), so that the walk sets their words as it
      // would the token's call alone: its pair opens with `\\raise2pt\\hbox{`, and nothing goes between the two
      const last = args.at(-1),
        token =
          last && last.end === r.end && last.kind === 'req' && 'tca'.includes(last.role) && s[last.start] === '\\'
            ? commandAt(s, last.start)
            : null
      if (token && token.end === last!.end && /^[A-Za-z@]+$/.test(token.name)) {
        const own = commandArgs(s, token.end, token.name, to)
        const inner = own.known
          ? own.args
              .filter(
                (a) =>
                  (a.kind === 'req' || a.kind === 'inner') && s[a.start] === '{' && (a.role === 't' || a.role === 'c'),
              )
              .map(({ param: _, ...a }): CallArg => ({ ...a, kind: 'inner' }))
          : []
        if (own.end > last!.end)
          return { args: [...args.slice(0, -1), { ...last!, end: own.end }, ...inner], end: own.end, known: true }
      }
      return { args, end: r.end, known: true }
    }
  }
  return argsAfter(s, i)
}
/** after a command that takes no required argument: past its optional ones when it has any, else where it ends */
function optsAfter(s: string, i: number, opts: boolean) {
  if (!opts) return { end: i }
  for (;;) {
    const k = skipSpaces(s, i)
    if (s[k] !== '[') return { end: i }
    const e = matchGroup(s, k, '[', ']')
    if (e < 0) return { end: i }
    i = e
  }
}
function endOfEnv(s: string, i: number, name: string): [number, number] {
  // i just after \begin{name}; returns [bodyEnd, afterEnd]
  const re = new RegExp(`\\\\(begin|end)\\s*\\{${name.replace(/[*]/g, '\\*')}\\}`, 'g')
  re.lastIndex = i
  let depth = 1,
    m: RegExpExecArray | null
  const comment = commentsIn(s)
  // biome-ignore lint/suspicious/noAssignInExpressions: as written
  while ((m = re.exec(s))) {
    // a match inside a comment does not count (one after `\\%` too: a line break, then the comment)
    if (comment(m.index) >= 0) continue
    if (m[1] === 'begin') depth++
    else if (--depth === 0) return [m.index, m.index + m[0].length]
  }
  return [s.length, s.length]
}
// (an inline formula ends at TeX's math shift, whichever of the two opened it: LaTeX's \( is `$` outside math and its \) is `$`
// inside inline math (latex.ltx), so `$…\)` and `\(…$` are formulas TeX sets whole. Pairing a `$` with the next `$` alone read
// every formula after a `$…\)` as text and the text between as formulas, to the document's end: 2610.21377v1 p. 35, its
// appendix one unit TeX's marks never closed. A shift closes the formula at its own level alone: inside a group of it, as a
// text box's `\text{for $y>0$}`, a `$` or \( \) is the box's own formula, and a closing shift in a group of math proper is an
// error TeX reports; an escaped brace, `\{` or `\}`, opens or closes no group. What a comment holds TeX never reads: an
// unescaped `%` ends its line for TeX, a brace or a closing delimiter after it with it (`\%` is the character, `\\%` a line
// break and then a comment). Counted, a commented `{` kept `$x % { note⏎+y$` open past its `$`, its letters sent as text and the
// words up to the next formula made one; a commented `\]` or `$$` closed a display before its end, F37)
function mathEnd(s: string, i: number) {
  // s[i] is '$' or starts \( \[ ; returns index after the closing delimiter
  if (s.startsWith('$$', i)) {
    for (let j = i + 2; j < s.length; j++) {
      if (s[j] === '\\') {
        j++
        continue
      }
      if (s[j] === '%') {
        j = skipComment(s, j)
        continue
      }
      if (s[j] === '$' && s[j + 1] === '$') return j + 2
    }
    return -1
  }
  if (s[i] === '$' || s[i + 1] === '(') {
    let depth = 0
    for (let j = s[i] === '$' ? i + 1 : i + 2; j < s.length; j++) {
      if (s[j] === '\\') {
        if (s[j + 1] === ')' && depth <= 0) return j + 2
        j++
        continue
      }
      if (s[j] === '%') {
        j = skipComment(s, j)
        continue
      }
      if (s[j] === '{') depth++
      else if (s[j] === '}') depth--
      else if (s[j] === '$' && depth <= 0) return j + 1
    }
    return -1
  }
  for (let j = i + 2; j < s.length; j++) {
    if (s[j] === '\\') {
      if (s[j + 1] === ']') return j + 2
      j++
      continue
    }
    if (s[j] === '%') j = skipComment(s, j)
  }
  return -1
}

/** the commands that show a box register where they stand (TeX's \\box, \\copy, \\unhbox, \\unhcopy, \\unvbox, \\unvcopy; LaTeX's
 *  \\usebox, `\\leavevmode\\copy#1`) */
const BOX_SHOWS = new Set(['usebox', 'box', 'copy', 'unhbox', 'unhcopy', 'unvbox', 'unvcopy'])
/** a box register named at s[i] (white space before it skipped): a control word (`\\fitbox`, `\\@tempboxa`), a number, or either
 *  in a group (`{\\fitbox}`), by its name; with where it ends, or null */
function registerAt(s: string, i: number, to: number): { reg: string; end: number } | null {
  const k = skipSpaces(s, i)
  if (s[k] === '{') {
    const e = matchGroup(s, k)
    const inner = e > 0 && e <= to ? /^\s*(\\[A-Za-z@]+|\d+)\s*$/.exec(s.slice(k + 1, e - 1)) : null
    return inner ? { reg: inner[1]!, end: e } : null
  }
  const m = /^(?:\\[A-Za-z@]+|\d+)/.exec(s.slice(k, Math.min(to, k + 80)))
  return m ? { reg: m[0], end: k + m[0].length } : null
}
/**
 * A box register set at s[i] (`name` the command at i, `end` past it), as TeX and LaTeX set one: LaTeX's \\sbox{reg}{content}
 * (`\\setbox#1\\hbox{…#2…}`), \\savebox{reg}[width][pos]{content}, TeX's \\setbox reg=\\hbox{content} (\\vbox, \\vtop, a `to` or
 * `spread` before the group); by the register, its content's range (inside its braces) and where the call ends; null for any
 * other form (\\setbox0\\copy1: no content of its own)
 */
function boxSetAt(
  s: string,
  end: number,
  name: string,
  to: number,
): { reg: string; from: number; to: number; end: number } | null {
  if (name !== 'sbox' && name !== 'savebox' && name !== 'setbox') return null
  const r = registerAt(s, end, to)
  if (!r) return null
  let k = skipSpaces(s, r.end)
  if (name === 'savebox')
    for (let n = 0; n < 2 && s[k] === '['; n++) {
      const e = matchGroup(s, k, '[', ']')
      if (e < 0 || e > to) return null
      k = skipSpaces(s, e)
    }
  if (name === 'setbox') {
    if (s[k] === '=') k = skipSpaces(s, k + 1)
    const box = /^\\(?:hbox|vbox|vtop)(?![A-Za-z@])(?:\s*(?:to|spread)\s*[^{}\\]*(?:\\[A-Za-z@]+)?[^{}\\]*)?/.exec(
      s.slice(k, Math.min(to, k + 80)),
    )
    if (!box) return null
    k += box[0].length
  }
  if (s[k] !== '{') return null
  const e = matchGroup(s, k)
  return e > 0 && e <= to ? { reg: r.reg, from: k + 1, to: e - 1, end: e } : null
}
/** a body's parameters, none read yet (paramUse) */
const freshUse = (): ParamUse => ({
  text: new Set(),
  other: new Set(),
  typeset: new Set(),
  stored: new Set(),
  note: new Map(),
  boxes: [],
  shown: new Set(),
})
/** a register's content's use kept by its register, what the content itself puts into a register or shows with it */
function inRegister(use: ParamUse, reg: string, inner: ParamUse) {
  use.boxes.push({ reg, inner }, ...inner.boxes)
  for (const r of inner.shown) use.shown.add(r)
}
/**
 * A parameter a body puts into a box register (`boxes`, boxSetAt and lrbox, each register with the use of its content) is set
 * where the body shows that register (`shown`, BOX_SHOWS, in text or a box's content): there it is that box's content, as
 * its own use in the register's content reads it; a register the body never shows (only measured: \\wd, \\ht) sets nothing of
 * it, and its parameters are no text. 2610.37668v1's `\\fittabular[<pad>]{<columns>}{<tabular>}`, its #3 set into a register
 * twice by \\sbox and shown once by \\usebox inside \\resizebox or \\makebox: read as an unknown command's argument, #3 was no
 * text and every table in the command none of the reader's (F18, PDF-READER §18.82)
 */
function throughBoxes(use: ParamUse): ParamUse {
  for (const { reg, inner } of use.boxes) {
    if (use.shown.has(reg)) {
      for (const k of ['text', 'other', 'typeset', 'stored'] as const satisfies readonly (keyof ParamUse)[])
        for (const n of inner[k]) use[k].add(n)
    } else for (const n of [...inner.text, ...inner.other]) use.other.add(n)
  }
  return use
}
/**
 * TeX's conditionals, by their name: TeX's primitives (\\if, \\ifx, \\ifnum, \\ifdim, \\ifmmode, …), e-TeX's (\\ifdefined,
 * \\ifcsname) and every one \\newif makes, whose name plain.tex's and latex.ltx's \\newif take to begin with `if`; and the tests
 * of the kernel and the packages that take their branches as arguments, named so too (latex.ltx's \\@ifundefined, \\@ifnextchar,
 * \\@ifstar; ifthen.sty's \\ifthenelse; xparse's \\IfBooleanTF, \\IfValueTF). What follows one in its group is a branch TeX may
 * skip (paramUse). Wider than isConditional (the walk's, which counts the \\fi of TeX's own and the paper's \\newif ones, the
 * paper's set known there): a name read so here only takes a parameter's text away
 */
const CONDITIONAL = /^@*[Ii]f/
/**
 * What a conditional (or latex.ltx's \\loop, `\\def\\loop#1\\repeat{…}`: its body set again while the \\if in it holds) begun
 * before s[from] governs, at its own level, the conditionals and loops opened after it there each closed first: a
 * conditional's branches (`cuts`, their bounds: from `from` to its \\fi, cut at each \\else and \\or; `implicit` where it has no
 * \\else, so that one more branch, empty, is TeX's), `end` past its \\fi (the loop's \\repeat). Null where none closes it at
 * its level (a test that takes its branches as arguments, which has no \\fi), with `end` where its group closes, else `to`
 */
function governed(
  s: string,
  from: number,
  to: number,
  loop: boolean,
): { cuts: number[] | null; implicit: boolean; end: number } {
  let depth = 0,
    open = 0,
    implicit = true
  const cuts = [from]
  for (let i = from; i < to; i++) {
    const c = s[i]
    if (c === '%') i = skipComment(s, i)
    else if (c === '{') depth++
    else if (c === '}') {
      if (--depth < 0) return { cuts: null, implicit, end: i }
    } else if (c === '\\') {
      const { name, end } = commandAt(s, i)
      if (depth === 0) {
        if (loop ? name === 'loop' : CONDITIONAL.test(name)) open++
        else if (name === (loop ? 'repeat' : 'fi') && open-- === 0) return { cuts: [...cuts, i], implicit, end }
        else if (!loop && open === 0 && (name === 'else' || name === 'or')) {
          cuts.push(i, end)
          if (name === 'else') implicit = false
        }
      }
      i = end - 1
    }
  }
  return { cuts: null, implicit, end: to }
}
/**
 * A conditional's branches read each as its own body (`branches`, each a ParamUse), into `use`: a parameter each of them
 * sets alike (as text, handed elsewhere, stored, a note's: the same in every one; an implicit empty one, a conditional with no
 * \\else, sets none) and exactly once (`times`, each branch's count of the parameter: `#1\\else #1#1` sets the call's text once
 * on one run and twice on the other, which no unit holding it once states) is one TeX sets so on every run, whichever it takes;
 * any other is a parameter of a branch TeX may skip or set more than once, no text (`other`). A register shown in every branch
 * is shown; what a branch puts into a register is kept as it is (throughBoxes reads it against the registers shown)
 */
function mergeBranches(use: ParamUse, branches: readonly ParamUse[], times: readonly ReadonlyMap<number, number>[]) {
  const sig = (u: ParamUse, n: number) =>
    `${+u.text.has(n)}${+u.other.has(n)}${+u.typeset.has(n)}${+u.stored.has(n)}${u.note.get(n) ?? ''}`
  const all = new Set<number>()
  for (const u of branches)
    for (const n of [...u.text, ...u.other, ...u.typeset, ...u.stored, ...u.note.keys()]) all.add(n)
  const [first] = branches
  for (const n of all) {
    if (!first || !branches.every((u, k) => sig(u, n) === sig(first, n) && times[k]?.get(n) === 1)) {
      use.other.add(n)
      continue
    }
    for (const k of ['text', 'other', 'typeset', 'stored'] as const) if (first[k].has(n)) use[k].add(n)
    if (first.note.has(n)) use.note.set(n, first.note.get(n)!)
  }
  for (const u of branches) use.boxes.push(...u.boxes)
  for (const r of first?.shown ?? []) if (branches.every((u) => u.shown.has(r))) use.shown.add(r)
}
/** how often a stretch of a body sets each of its parameters (`#n`; a nested definition's `##n` is that one's) on every run
 *  through it, its comments out: a conditional inside it (governed) counts as its branches do, each read so in turn, where
 *  every branch (an implicit empty one too) sets it as often; NaN where they differ, a count no run is sure of */
function parameterTimes(s: string, from: number, to: number): Map<number, number> {
  const out = new Map<number, number>()
  const add = (n: number, k: number) => out.set(n, (out.get(n) ?? 0) + k)
  for (let i = from; i < to; i++) {
    const c = s[i]
    if (c === '%') i = skipComment(s, i)
    else if (c === '#') {
      if (s[i + 1] === '#') i++
      else if (/\d/.test(s[i + 1] ?? '')) add(Number(s[++i]), 1)
    } else if (c === '\\') {
      const { name, end } = commandAt(s, i)
      const g = CONDITIONAL.test(name) ? governed(s, end, to, false) : null
      if (!g?.cuts) {
        i = end - 1
        continue
      }
      const arms: Map<number, number>[] = []
      for (let k = 0; k + 1 < g.cuts.length; k += 2) arms.push(parameterTimes(s, g.cuts[k]!, g.cuts[k + 1]!))
      if (g.implicit) arms.push(new Map())
      for (const n of new Set(arms.flatMap((a) => [...a.keys()]))) {
        const first = arms[0]!.get(n) ?? 0
        add(n, arms.every((a) => (a.get(n) ?? 0) === first) ? first : Number.NaN)
      }
      i = g.end - 1
    }
  }
  return out
}
/** the parameters in the run of tokens right after a command at `e` (white space before it skipped, up to white space or a
 *  closing brace), each handed to it (`other`): a command the table does not know reads what follows as its arguments, up to
 *  delimiters only its definition gives, and a conditional's test reads its operands so */
function readOnParams(s: string, e: number, to: number, use: ParamUse) {
  for (let k = skipSpaces(s, e); k < to && !/[\s}]/.test(s[k]!); k++) {
    if (s[k] === '\\') k++
    else if (s[k] === '{') {
      const g = matchGroup(s, k)
      if (g < 0 || g > to) break
      for (const m of s.slice(k, g).matchAll(/#(\d)/g)) use.other.add(Number(m[1]))
      k = g - 1
    } else if (s[k] === '#' && /\d/.test(s[k + 1] ?? '')) use.other.add(Number(s[++k]))
  }
}
/** whether TeX reads `_` and `^` as scripts in the paper read (scriptsOf), for the time a project is read; else true */
let scripts = true
/** whether the paper keeps `_` and `^` TeX's scripts: not where it loads the underscore package (which makes `_` a character
 *  in text) or gives either another category code (changesScripts) */
function scriptsOf(texts: readonly string[], packages: KeySet<string>): boolean {
  return !packages.has('underscore') && !texts.some(changesScripts)
}
/** a \\catcode of `_` or `^` given a value: by its character (`\\catcode\`\\_`, not `^^M`'s: a character TeX names by `^^`)
 *  or its code (95, 94, "5F, "5E, '137, '136), then the value, a number or `\\active` (a \\catcode with neither after it is a
 *  code read, `\\chardef\\x=\\catcode94`) */
const CATCODE_SCRIPT =
  /\\catcode\s*(?:`\\?([_^])(?!\^)|(95|94|"5[EF]|'13[67])(?!\d))\s*(?:=\s*)?(\d+|\\active(?![A-Za-z@]))/g
/** whether a file gives `_` or `^` another category code than its script's (8, 7) where the rest of the paper reads it: at
 *  its top level, a code given inside a group (braces, `\\begingroup`, `\\bgroup`) being that group's (REVTeX's URL sanitizer
 *  in a paper's .bbl, `\\catcode \`\\_12` for the link alone; hyperref's own in a class); natbib's `\\catcode\`\\_=8` sets the
 *  code it has. One under `\\global` inside a group is the group's too, a limit: TeX runs a definition's body only when it is
 *  called, so `{\\global\\catcode\`\\_=12 }` is not told from the same in a `\\def` or `\\newcommand` body without running
 *  TeX. Read as the paper's, a macro never called turned the scripts off and a wrapper's math argument was prose; read as the
 *  group's, a wrapper's prose argument stays one placeholder (missing, never wrong) */
function changesScripts(text: string): boolean {
  const t = uncommented(text)
  for (const m of t.matchAll(CATCODE_SCRIPT)) {
    const under = m[1] ? m[1] === '_' : /^(?:95|"5F|'137)$/.test(m[2] ?? '')
    const code = m[3]!.startsWith('\\') ? 13 : Number(m[3])
    if (code === (under ? 8 : 7)) continue
    if (groupsAt(t, m.index) > 0) continue
    return true
  }
  return false
}
/** how many groups are open at s[k], from the text's start: braces (an escaped one none), `\\begingroup`, `\\bgroup` */
function groupsAt(s: string, k: number): number {
  let d = 0
  for (let i = 0; i < k; i++) {
    const c = s[i]
    if (c === '{') d++
    else if (c === '}') d = Math.max(0, d - 1)
    else if (c === '\\') {
      const { name, end } = commandAt(s, i)
      if (name === 'begingroup' || name === 'bgroup') d++
      else if (name === 'endgroup' || name === 'egroup') d = Math.max(0, d - 1)
      i = end - 1
    }
  }
  return d
}
/** whether a script, `_` or `^`, follows at s[k] (white space before it skipped, a space TeX's notation names too): what stands
 *  right before it is its base, set in math (where the paper keeps them scripts) */
function scriptAt(s: string, k: number, to: number): boolean {
  if (!scripts) return false
  for (let j = skipSpaces(s, k); j < to; ) {
    const [c, n] = texChar(s, j)
    if (n === 1 || !/\s/.test(c)) return c === '_' || c === '^'
    j = skipSpaces(s, j + n)
  }
  return false
}
/** the character TeX reads at s[j] and the length of its source: TeX's notation `^^` and two lowercase hex digits (`^^20`, a
 *  space; `^^5f`, `_`) or `^^` and a character under 0x80 (its code xor 0x40: `^^M`), read before any token is, else s[j] */
function texChar(s: string, j: number): [string, number] {
  if (s[j] === '^' && s[j + 1] === '^' && j + 2 < s.length) {
    if (/^[0-9a-f]{2}/.test(s.slice(j + 2, j + 4)))
      return [String.fromCharCode(Number.parseInt(s.slice(j + 2, j + 4), 16)), 4]
    const c = s.charCodeAt(j + 2)
    if (c < 0x80) return [String.fromCharCode(c ^ 0x40), 3]
  }
  return [s[j] ?? '', 1]
}
/** past the end of the innermost group open at s[k] (its `}`, `\\endgroup` or `\\egroup`; comments out), or -1 where none
 *  closes it (s[k] at the top level) */
function groupEnd(s: string, k: number): number {
  let d = 0
  for (let i = k; i < s.length; i++) {
    const c = s[i]
    if (c === '%') i = skipComment(s, i)
    else if (c === '{') d++
    else if (c === '}' && d-- === 0) return i + 1
    else if (c === '\\') {
      const { name, end } = commandAt(s, i)
      if (name === 'begingroup' || name === 'bgroup') d++
      else if ((name === 'endgroup' || name === 'egroup') && d-- === 0) return end
      i = end - 1
    }
  }
  return -1
}
/** where a group gives `_` or `^` another code than its script's, in a file's text: from that \\catcode to the group's end. A
 *  body defined there TeX reads under that code, its `_` a character (`{\\catcode95=12 \\gdef\\plain#1{\\textbf{#1}_}}`), and is
 *  read with no script test (scriptless): the code a group gives is that group's (changesScripts), and its bodies' */
function scriptlessIn(t: string): [number, number][] {
  const out: [number, number][] = []
  const comment = commentsIn(t)
  for (const m of t.matchAll(CATCODE_SCRIPT)) {
    const under = m[1] ? m[1] === '_' : /^(?:95|"5F|'137)$/.test(m[2] ?? '')
    const code = m[3]!.startsWith('\\') ? 13 : Number(m[3])
    if (code === (under ? 8 : 7) || comment(m.index) >= 0) continue
    const e = groupEnd(t, m.index)
    if (e > 0) out.push([m.index, e])
  }
  return out
}
/** what `read` gives with the script test off where `off` says a body was defined under another code (scriptlessIn) */
function underCodes<T>(off: boolean | undefined, read: () => T): T {
  if (!off || !scripts) return read()
  scripts = false
  try {
    return read()
  } finally {
    scripts = true
  }
}
/** past the `\\right` that closes a `\\left` whose name ends at `from`, and its delimiter (a `\\left` inside it closed first;
 *  groups passed over whole, comments out), or `to` where none does before it */
function rightOf(s: string, from: number, to: number): number {
  let open = 0
  for (let i = from; i < to; i++) {
    const c = s[i]
    if (c === '%') i = skipComment(s, i)
    else if (c === '{') {
      const e = matchGroup(s, i)
      if (e < 0 || e > to) return to
      i = e - 1
    } else if (c === '\\') {
      const { name, end } = commandAt(s, i)
      if (name === 'left') open++
      else if (name === 'right' && open-- === 0) {
        const k = skipSpaces(s, end)
        return Math.min(to, s[k] === '\\' ? commandAt(s, k).end : k + 1)
      }
      i = end - 1
    }
  }
  return to
}
/**
 * Where a macro body sets its parameters: `text` those it typesets as prose — bare, in a group, in \\textbf and the
 * like, in the content of a box — and `other` those it hands to anything else: \\label, \\ref, a width, math. What it puts
 * into a box register is kept apart by register (`boxes`), and the registers it shows in text (`shown`): throughBoxes reads them
 */
function paramUse(
  s: string,
  from: number,
  to: number,
  textual = true,
  use: ParamUse = freshUse(),
  storing = false,
): ParamUse {
  let i = from
  while (i < to) {
    const c = s[i]
    if (c === '%') {
      i = skipComment(s, i) + 1
      continue
    }
    if (c === '#') {
      if (/\d/.test(s[i + 1] ?? '')) {
        const n = Number(s[i + 1])
        // (a script's base, `#1^{\\!*}`: set in math)
        if (textual && !scriptAt(s, i + 2, to)) {
          use.text.add(n)
          ;(storing ? use.stored : use.typeset).add(n)
        } else use.other.add(n)
      }
      i += 2
      continue
    }
    if (c === '$' || (c === '\\' && (s[i + 1] === '(' || s[i + 1] === '['))) {
      const e = mathEnd(s, i)
      if (e < 0 || e > to) {
        i++
        continue
      }
      paramUse(s, i + 1, e - 1, false, use, storing)
      i = e
      continue
    }
    if (c === '{') {
      const e = matchGroup(s, i)
      if (e < 0 || e > to) {
        i++
        continue
      }
      paramUse(s, i + 1, e - 1, textual && !scriptAt(s, e, to), use, storing)
      i = e
      continue
    }
    // (a script's operand, the group or token right after `_` or `^`, a command with the arguments it takes: set in math)
    if ((c === '_' || c === '^') && scripts) {
      // (TeX's notation of another character, `^^20`, is that character: no script)
      const [ch, n] = texChar(s, i)
      if (ch !== '_' && ch !== '^') {
        i += n
        continue
      }
      const k = skipSpaces(s, i + n)
      const op = s[k] === '\\' ? commandAt(s, k) : null
      const e =
        s[k] === '{'
          ? matchGroup(s, k)
          : s[k] === '#' && /\d/.test(s[k + 1] ?? '')
            ? k + 2
            : op
              ? takesNone(op.name)
                ? op.end
                : commandArgs(s, op.end, op.name, to).end
              : k + 1
      if (e > k && e <= to) {
        paramUse(s, k, e, false, use, storing)
        i = e
      } else i++
      continue
    }
    if (c !== '\\') {
      i++
      continue
    }
    const { name, end } = commandAt(s, i)
    // (TeX's `\left … \right`, a `\middle` among them: set only in math, its delimiters and all between)
    if (name === 'left') {
      const e = rightOf(s, end, to)
      paramUse(s, end, e, false, use, storing)
      i = e
      continue
    }
    // (a body's parameter is its call's text only where TeX sets it so on every run (PDF-READER §18.73): in a conditional, one
    // every branch sets alike (mergeBranches), its test's operands handed to the test; anything else of a conditional's, of a
    // test that takes its branches as arguments (no \fi: to its group's end) and of a loop's body (set as often as it runs) no
    // text. `\ifdraft #1\else #2\fi`, read as a pair round #2, put the words of a branch TeX skips in draft mode, and the unit's
    // marks inside them, into the paragraph; `\ifthenelse{…}{#1}{#2}` both branches' words into one unit)
    if (CONDITIONAL.test(name) || name === 'loop') {
      const g = governed(s, end, to, name === 'loop')
      if (g.cuts && name !== 'loop') {
        readOnParams(s, end, to, use)
        const branches: ParamUse[] = [],
          times: Map<number, number>[] = []
        for (let k = 0; k + 1 < g.cuts.length; k += 2) {
          branches.push(paramUse(s, g.cuts[k]!, g.cuts[k + 1]!, textual, freshUse(), storing))
          times.push(parameterTimes(s, g.cuts[k]!, g.cuts[k + 1]!))
        }
        if (g.implicit) {
          branches.push(freshUse())
          times.push(new Map())
        }
        mergeBranches(use, branches, times)
      } else paramUse(s, end, g.cuts ? g.cuts.at(-1)! : g.end, false, use, storing)
      i = g.end
      continue
    }
    if (takesNone(name) || !/^[A-Za-z@]+$/.test(name)) {
      i = end
      continue
    }
    // (a box register set: its content's use kept by register, a register shown in text noted; throughBoxes reads the two)
    const set = boxSetAt(s, end, name, to)
    if (set) {
      inRegister(use, set.reg, paramUse(s, set.from, set.to, textual, freshUse(), storing))
      i = set.end
      continue
    }
    if (BOX_SHOWS.has(name)) {
      const r = registerAt(s, end, to)
      if (r) {
        if (textual) use.shown.add(r.reg)
        i = r.end
        continue
      }
    }
    // a math environment's body is math (2608.23517's \def\al#1{\begin{align}#1\end{align}}: its displays went out as
    // prose, and TeX stopped at "Double subscript")
    const env = name === 'begin' && /^\s*\{([^}]+)\}/.exec(s.slice(end, end + 100))
    // (LaTeX's lrbox: its body set into the register its argument names, as \\sbox sets its content)
    if (env && env[1]!.trim() === 'lrbox') {
      const r = registerAt(s, end + env[0].length, to)
      if (r) {
        const [bodyEnd, afterEnd] = endOfEnv(s, end + env[0].length, 'lrbox')
        inRegister(use, r.reg, paramUse(s, r.end, Math.min(bodyEnd, to), textual, freshUse(), storing))
        i = Math.min(afterEnd, to)
        continue
      }
    }
    if (env && MATH_ENVS.test(env[1]!.trim())) {
      const [bodyEnd, afterEnd] = endOfEnv(s, end + env[0].length, env[1]!.trim())
      paramUse(s, end + env[0].length, Math.min(bodyEnd, to), false, use, storing)
      i = Math.min(afterEnd, to)
      continue
    }
    // any other environment reads its own arguments as it declares them (environmentParams, as the walk reads a table's), a
    // parameter there text only where the argument's role is: a tabular's preamble and a minipage's width are none. Read as
    // free groups after `\\begin{name}`, 1512.03385v1's \\tabincell{c}{…} = \\begin{tabular}{@{}#1@{}}#2\\end{tabular} had two
    // prose parameters, so no prose argument, and each call was one placeholder: its Table 13 header no unit, in English
    if (env) {
      const ep = environmentParams(env[1]!.trim(), paper?.bindings ?? null)
      const r = ep && readArgs(s, end + env[0].length, ep, to)
      if (r?.complete) {
        for (const a of r.args)
          paramUse(s, a.start + 1, a.end - 1, textual && (a.role === 't' || a.role === 'c'), use, storing)
        i = r.end
        continue
      }
    }
    // (a call of a paper macro whose prose arguments handProse knows: the arguments TeX takes for it, as the walk reads its call
    // (macroArgs), each of its prose parameters' set as the callee sets it, the optional one and the others handed elsewhere.
    // Not where a parameter is an argument without braces, `\\hlbox{red}#1`: macroArgs takes its `#` alone, as no call has one)
    const callee = handed?.get(name)
    const call = callee && macroArgs(s, end, callee, to)
    if (callee && call && !call.reqs.some((r) => !r.group && s[r.start] === '#')) {
      const o = skipSpaces(s, end),
        oe = callee.opt && s[o] === '[' ? matchGroup(s, o, '[', ']') : -1
      if (oe > 0) paramUse(s, o + 1, oe - 1, false, use, storing)
      // (its last argument, where a script follows the call, the script's base: set in math, as a command's is below)
      const based = scriptAt(s, call.end, to) ? call.reqs.length - 1 : -1
      call.reqs.forEach((r, j) => {
        const set = textual && j !== based && callee.slots.includes(j + 1 + (callee.opt ? 1 : 0))
        paramUse(s, r.group ? r.start + 1 : r.start, r.group ? r.end - 1 : r.end, set, use, storing)
      })
      i = call.end
      continue
    }
    const { args, end: e, known } = commandArgs(s, end, name)
    const reqs = args.filter((a) => a.kind === 'req')
    // typeset as prose: the text of a font command or a box, of a caption or a footnote (2608.06007's
    // \\ncaption{…} = \\caption{\\textnormal{#1}}), the role table's text and content, and what a definition inside the
    // body stores (\\gdef\\@tablecaption{#1}: LaTeX keeps a title so, for \\maketitle to set)
    const definer = DEF_PRIMITIVES.has(name) || /^(?:(?:re)?newcommand|providecommand)$/.test(name)
    const prose =
      INLINE_TEXT.has(name) || name === 'footnote' || (CAPTIONS.has(name) && name !== 'captionof')
        ? reqs[0]
        : CONTENT_BOX.has(name)
          ? reqs[CONTENT_BOX.get(name)! - 1]
          : definer
            ? args.at(-1)
            : null
    // (a running head's text is stored, the kernel's marks the page's head reads, and set on the pages after, not where the call
    // stands: no text at the call, as the walk keeps a direct call (RUNNING_HEADS) and as the role table has every other kernel
    // command that stores its argument — \\title, \\addcontentsline, \\label, \\mark: no text role)
    const stored = RUNNING_HEADS.has(name)
    // (a note command's text is the note's, a unit of its own where the call stands as the direct call's: no prose of the body's,
    // but its `note`, the companion of §18.73's reading of a command by its definition)
    const noteArg = isNoteCommand(name) ? (name === 'footnotetext' ? reqs.at(-1) : reqs[0]) : undefined
    // (the call's last group, where a script follows it, is the script's base: `\\ps{#1}_{\\rho}`, set in math)
    const based = args.at(-1)?.end === e && scriptAt(s, e, to) ? args.at(-1) : undefined
    for (const a of args) {
      if (a === based) {
        paramUse(s, a.start + 1, a.end - 1, false, use, storing)
        continue
      }
      if (a === noteArg && textual && !stored) {
        const inner = throughBoxes(paramUse(s, a.start + 1, a.end - 1, true, freshUse(), storing))
        for (const n of inner.text) use.note.set(n, name)
        for (const n of inner.other) use.other.add(n)
        for (const [n, by] of inner.note) use.note.set(n, by)
        continue
      }
      paramUse(
        s,
        a.start + 1,
        a.end - 1,
        textual && !stored && (a === prose || (!!known && (a.role === 't' || a.role === 'c'))),
        use,
        storing || (definer && a === prose),
      )
    }
    // a command the table does not know reads what follows as its arguments, up to delimiters only its definition gives:
    // a parameter in the run of tokens right after it is handed to it (acmart.cls's \\ccsdesc{…} =
    // \\ccsdesc@parse#1~#2~~…, whose #2 goes into a \\csname: marked, it stopped TeX six times in 2608.09189)
    if (!known && !CITATION.test(name)) readOnParams(s, e, to, use)
    i = e
  }
  return use
}
/**
 * The paper's own macros, by name: `params` they take and `opt` whether the first is optional, as \\newcommand (or \\def)
 * declares them, and `prose`, which one they typeset as prose, when one does. \\newcommand{\\nosection}[1]{\\vspace{3pt}
 * \\noindent\\textbf{#1}} gives the run-in headings of 2608.06007, and as any command the paper defines its argument
 * stayed in English, the heading's words with it. A macro with several such arguments has no `prose`; where its body sets each
 * of them once and in the order the call writes them, they are its `proses` (severalProse, PDF-READER §18.73), each read as a
 * `prose` argument is; any other such macro's call stays one placeholder. The count alone matters too: TeX takes a token for an
 * argument without braces (\\inline{\\onenode x}, 2608.12096), and translated, the x became a character pdfTeX could not take
 */
function paperMacros(files: readonly { file: string; text: string }[], scan: ParScan = {}) {
  const out = new Map<string, Macro>()
  // (each definition's several prose arguments, by name: a macro the files define more than once, under a class's options or
  // otherwise, has the reading only where every definition gives the same, PDF-READER §18.73)
  const several = new Map<string, Set<string>>()
  const saw = (name: string, proses: number[] | null) =>
    several.set(name, (several.get(name) ?? new Set()).add(proses ? proses.join() : ''))
  // (how many definitions the files make of each name, in any form (ANY_DEFINITION: \\let and the document commands among
  // them, `\\let\\inner\\label` after `\\newcommand\\inner[1]{\\textbf{#1}}` a second), and where the last of one of a parameter
  // stands in one of the paper's own .tex files, its body to be read again by handProse)
  const defined = new Map<string, number>()
  const again = new Map<string, Again>()
  const re =
    /\\(?:((?:re)?newcommand|providecommand|DeclareRobustCommand)\*?\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))\s*(?:\[(\d)\])?|(?:[egx]?def)\s*\\([A-Za-z@]+)\s*((?:#\d\s*)*)(?=\{))/g
  for (const { file, text: t } of files) {
    const comment = commentsIn(t),
      codes = scriptlessIn(t)
    // (one inside its own call's argument is local to that call: CVPR's \\twocolumn[{\\renewcommand\\twocolumn…}])
    for (const m of t.matchAll(ANY_DEFINITION))
      if (comment(m.index) < 0 && !inOwnCall(t, m.index, m[1]!)) defined.set(m[1]!, (defined.get(m[1]!) ?? 0) + 1)
    for (const m of t.matchAll(re)) {
      const name = (m[2] ?? m[3] ?? m[5])!,
        params = m[1] ? Number(m[4] ?? 0) : (m[6]!.match(/#\d/g) ?? []).length
      if (comment(m.index) >= 0 || inOwnCall(t, m.index, name)) continue
      // \\providecommand defines nothing a definition before it made (2608.16190's \\def\\cpanauthor{…} and its fallback)
      if (m[1] === 'providecommand' && out.has(name)) continue
      // nor is a fallback a package the paper loads overrides (arg-roles.ts overriddenFallback: llncs.cls'
      // \\@ifundefined{url}{\\def\\url#1{#1}}{} under hyperref, read as \\url's own, made its argument a group, and hyperref's
      // \\url printed a mark in it)
      if (overriddenFallback(t, m.index, name, m[1] ?? 'def', paper?.packages)) continue
      let k = skipSpaces(t, m.index + m[0].length),
        opt = false
      if (m[4] && t[k] === '[') {
        const e = matchGroup(t, k, '[', ']')
        if (e < 0) continue
        k = skipSpaces(t, e)
        opt = true
      }
      if (t[k] !== '{') continue
      const e = matchGroup(t, k)
      if (e < 0) continue
      // one that takes no argument but whose body reads on (\\textcolor{red}, \\includegraphics[width=3cm], \\@ifstar…): what
      // follows a call is the body's arguments, not known here
      if (!params && readsOn(t.slice(k + 1, e - 1))) {
        out.delete(name)
        saw(name, null)
        continue
      }
      // (several: a \\def whose parameter text is more than its parameters delimits them, TeX's reading of a call another than
      // its groups': none)
      const scriptless = codes.some(([a, b]) => a < m.index && m.index < b),
        plain = !!m[1] || /^(?:#\d)*$/.test(m[6]!)
      const read = underCodes(scriptless, () => proseRead(t, k, e, params, opt, plain))
      const then = params ? tailOf(t.slice(k + 1, e - 1)) : null
      saw(name, read.several?.proses ?? null)
      out.set(name, {
        params,
        opt,
        prose: read.prose,
        def: t.slice(k + 1, e - 1),
        defFile: file,
        ...(read.stores ? { stores: true } : {}),
        ...(params ? {} : { body: { file, start: k + 1, end: e - 1 } }),
        ...(then ? { then } : {}),
        ...read.several,
        ...(read.note ? { note: read.note } : {}),
        ...(scriptless ? { scriptless: true as const } : {}),
      })
      if (params && /\.tex$/i.test(file)) again.set(name, { t, k, e, plain, scriptless })
    }
  }
  for (const [name, m] of out)
    if (m.proses && several.get(name)!.size > 1) {
      delete m.proses
      delete m.breakBetween
      delete m.breakTop
      delete m.spaceBetween
      delete m.spaceEdge
    }
  const through = handProse(out, again, defined)
  resolveStoredAtCall(out, files)
  resolveKeeps(out)
  resolveParEnds(
    out,
    parNamesOf(
      files.map((f) => f.text),
      scan,
      out,
    ),
    scan,
  )
  // (what each body of one prose parameter sets beside it, its callees' readings final: the walk's pair round a call's argument
  // where it sets no ink there, PDF-READER §18.129)
  const envs = ownEnvsOf(files.map((f) => f.text))
  for (const m of out.values())
    if (m.prose !== undefined && !m.proses) m.beside = besideProse(m.def, m.prose, through, defined, envs)
  return out
}
/** a definition's body in its file (`t`, the brace that opens it at `k`, past the one that closes it `e`), and whether its
 *  parameters are its groups' (`plain`: a \\newcommand's, a \\def of undelimited parameters), for handProse to read again */
type Again = { t: string; k: number; e: number; plain: boolean; scriptless: boolean }
/**
 * What a definition's body sets as prose (paperMacros): the one parameter (`prose`) or the several (`several`, severalProse and
 * besideParams, with what the body sets between them), whether it only stores it (`stores`), the note it hands one to (`note`)
 */
function proseRead(t: string, k: number, e: number, params: number, opt: boolean, plain: boolean) {
  const use = throughBoxes(paramUse(t, k + 1, e - 1))
  // (a parameter it hands to a note command and sets nowhere else where it stands (stored by a definition too, as a class's
  // corresponding author is) is that note's text: no prose of the call's, and where it is the body's one such parameter and
  // the body sets no prose, the call's note, isNoteCommand; beside prose, the call one placeholder, as a body of two prose
  // parameters was)
  const notes = [...use.note.keys()].filter(
    (n) => n <= params && !use.other.has(n) && !use.typeset.has(n) && !(opt && n === 1),
  )
  const texts = [...use.text].filter((n) => n <= params && !use.other.has(n) && !notes.includes(n) && !(opt && n === 1))
  const prose = notes.length ? [] : texts
  const note = notes.length === 1 && !texts.length ? { n: notes[0]!, by: use.note.get(notes[0]!)! } : null
  // one that only stores its prose (\\def\\@copyrightclause{#1}: ceurart's, set on the first page and in the PDF's
  // metadata) has it set elsewhere, perhaps more than once: a front unit, with no mark (2608.12096's \\conference,
  // marked where it was called, left a translation's leading on every page after it)
  const p0 = prose.length === 1 ? prose[0] : undefined
  // (several only where the unit tells all the body sets beside them: besideParams)
  const listed =
    prose.length > 1 && !prose.some((n) => use.stored.has(n)) && plain
      ? severalProse(t.slice(k + 1, e - 1), prose)
      : null
  const beside = listed && besideParams(t.slice(k + 1, e - 1), listed)
  return {
    prose: p0,
    stores: !!p0 && use.stored.has(p0) && !use.typeset.has(p0),
    several:
      listed && beside
        ? {
            proses: listed,
            ...breaksBetween(t.slice(k + 1, e - 1), listed),
            spaceBetween: beside.spaceBetween,
            ...(beside.spaceEdge.some(Boolean) ? { spaceEdge: beside.spaceEdge } : {}),
          }
        : null,
    note,
  }
}
/** the prose arguments of the paper's macros while handProse reads a body again (paramUse): a call of one sets the parameters
 *  its prose arguments hold as prose, those of its other arguments handed elsewhere; else null */
let handed: ReadonlyMap<string, { params: number; opt: boolean; slots: readonly number[] }> | null = null
/**
 * A parameter a paper's macro hands to another paper macro's prose argument (its `prose`, one of its `proses`) is prose, as one
 * it sets in \\textbf is (PDF-READER §18.73): 2608.03272v1's `\\hlExtract{#1}` = `\\hlbox{ExtractFill}{#1}`, \\hlbox setting its
 * second in a \\colorbox, made each of its run-in headings, \\subsubsection{\\textcolor{…}{\\hlExtract{\\textbf{MAMA}}}}, one
 * placeholder and no unit, and its terms in a paragraph no words of it. A body is read so only where it is one of the paper's own
 * .tex files' (`again`) and the name's only definition (`defined`), its reading by its own body none of its parameters prose: a
 * style or class file's macros are its typesetting machinery, whose arguments have rules of their own (an author block's
 * places), and a macro defined more than once keeps the rule of several definitions. A call inside a formula is the formula's
 * (the walk's), and a body's call inside one hands nothing (paramUse reads a formula's parameters as no text).
 * A parameter is handed only through a callee whose reading of the call is known whole (`hand`): a name the files define once,
 * whatever file, in any form (`defined`: ANY_DEFINITION, a \\let among them; which of two definitions a call meets is not read
 * here: `\\inner` = `\\label{#1}` redefined later as `\\textbf{#1}`, or `\\inner` = `\\textbf{#1}` given `\\let\\inner\\label`
 * later, made a wrapper's label key text), whose body sets nothing of its own beside its prose (setsOnlyProse), and that sets
 * its prose where its call stands (none it stores). A wrapper's call is a pair round its argument, which sets that argument
 * alone, so a callee's own word or mark would be lost through it: a call of `\\nb` = `Notebook~#1` is read with its word (by
 * expandedText), one of `\\wnb` = `\\nb{#1}` would set "six" alone; `\\inner` = `(#1)` sets "(alpha)", `\\wrap` = `\\inner{#1}`
 * would set "beta" alone. A wrapper keeps what it gains only where its own body, its callees' calls read so, sets nothing
 * beside it either (`(\\hlY{#1})`'s parentheses): else it keeps its reading by its own body, one placeholder. A body is read
 * once, after every body it calls (dependencies first): its reading the same whatever the depth of its callees, the rule of
 * several applied to the whole. A body that calls itself, through others or not (a cycle: two macros handing their parameter
 * to each other, neither setting it), is read no more: none
 */
function handProse(
  out: Map<string, Macro>,
  again: ReadonlyMap<string, Again>,
  defined: ReadonlyMap<string, number>,
): NonNullable<typeof handed> {
  const open = new Map(
    [...again].filter(([name]) => {
      const m = out.get(name)
      return defined.get(name) === 1 && m && !m.prose && !m.proses && !m.note
    }),
  )
  const slots = new Map<string, { params: number; opt: boolean; slots: readonly number[] }>()
  // (whether a macro is a callee a parameter is handed through, its body read through `through`: none for a body whose
  // reading is its own, so that no order of the paper's macros changes it; the callees admitted before it for a wrapper's)
  const hand = (name: string, m: Macro, through: NonNullable<typeof handed>) => {
    const p = m.proses ?? (m.prose && !m.stores ? [m.prose] : [])
    if (!p.length || defined.get(name) !== 1 || !setsOnlyProse(m.def, p, through, defined)) return false
    slots.set(name, { params: m.params, opt: m.opt, slots: p })
    return true
  }
  const none = new Map<string, { params: number; opt: boolean; slots: readonly number[] }>()
  for (const [name, m] of out) hand(name, m, none)
  // (a body's callees among the bodies read: every name it writes, more than the calls paramUse meets, so that a cycle is
  // found wherever one may stand)
  const state = new Map<string, 'wait' | 'done'>(),
    cycle = new Set<string>(),
    stack: string[] = []
  const settle = (name: string, d: Again) => {
    state.set(name, 'wait')
    stack.push(name)
    for (const [, c] of uncommented(d.t.slice(d.k + 1, d.e - 1)).matchAll(/\\([A-Za-z@]+)/g)) {
      const callee = open.get(c!)
      if (!callee) continue
      const s = state.get(c!)
      if (s === 'wait') for (let j = stack.indexOf(c!); j < stack.length; j++) cycle.add(stack[j]!)
      else if (!s) settle(c!, callee)
    }
    stack.pop()
    state.set(name, 'done')
    if (cycle.has(name)) return
    const m = out.get(name)!
    handed = slots
    let read: ReturnType<typeof proseRead>
    try {
      read = underCodes(d.scriptless, () => proseRead(d.t, d.k, d.e, m.params, m.opt, d.plain))
    } finally {
      handed = null
    }
    if (read.prose === undefined && !read.several) return
    const got: Macro = { ...m, prose: read.prose, ...(read.stores ? { stores: true } : {}), ...read.several }
    if (hand(name, got, slots)) out.set(name, got)
  }
  for (const [name, d] of open) if (!state.has(name)) settle(name, d)
  // (the callees a parameter is handed through, every body read: besideProse reads a body's calls of them as setsOnlyProse does)
  return slots
}
/** the commands besides the kernel's face commands (INLINE_TEXT) that set nothing of their own beside their text (setsOnlyProse):
 *  latex.ltx's \\mbox (a box of nothing but it), \\fbox and \\framebox (a frame round it), color.sty's \\color and \\textcolor
 *  (its colour), \\colorbox and \\fcolorbox (a fill behind it), the pair round a call stating each (a fill and a frame read off
 *  the ink, locate/group-boxes.ts); latex.ltx's \\setlength and \\addtolength (a length's assignment, no node) */
const NOTHING_BESIDE = new Set([
  'mbox',
  'fbox',
  'framebox',
  'color',
  'textcolor',
  'colorbox',
  'fcolorbox',
  'setlength',
  'addtolength',
])
/**
 * Whether a macro's body sets nothing of its own beside its prose parameters (`p`): handProse's test of a callee a parameter is
 * handed through, and of the wrapper read so (PDF-READER §18.73). Such a body's call is a pair round its argument, the
 * argument's text, and a style, a colour, a fill or a frame the pair states. Read as TeX tokenizes the body (its comments out
 * with their line's end, texUncommented; the white space after a control word none): each prose parameter stands once, where
 * the body sets it as text, and every other token is
 * - a group's brace;
 * - a command of INLINE_TEXT or NOTHING_BESIDE, as the role table reads its arguments (arg-roles.ts): its text (a face
 *   command's one argument, a text or a content one) read by this rule, the others (a colour's name, a width, a length) no text;
 * - what sets nothing: a declaration of the font, its size or the paragraph's shape (DECLARATION_WORDS), \\protect
 *   (PREFIX_WORDS), TeX's \\relax, a control symbol of no space (INK_FREE_SYMBOLS but SPACE_SYMBOLS: \\@, \\/, \\-);
 * - a call of a macro this test admitted (`through`): its prose arguments read by this rule, braced, its others no text (its
 *   body sets none of them).
 * Anything else is a character, a space or a break of the body's own, which the pair would not set: a word, a punctuation
 * mark, a digit, white space or a tie, a formula, a control symbol of space, any other command (a note, a citation,
 * \\xspace, a definition, a conditional, an environment), another of the paper's macros, a parameter that is no prose one:
 * false
 */
function setsOnlyProse(
  def: string,
  p: readonly number[],
  through: NonNullable<typeof handed>,
  defined: ReadonlyMap<string, number>,
): boolean {
  const t = texUncommented(def)
  const seen: number[] = []
  // (the tokens from `i` to `to`, each one of the above)
  const only = (i: number, to: number): boolean => {
    while (i < to) {
      const c = t[i]!
      if (c === '{' || c === '}') {
        i++
        continue
      }
      if (c === '#') {
        const n = Number(t[i + 1])
        if (!p.includes(n)) return false
        seen.push(n)
        i += 2
        continue
      }
      if (c !== '\\') return false
      const { name, end } = commandAt(t, i)
      if (!isLetter(name[0] ?? '')) {
        const sym = `\\${/\s/.test(name) ? ' ' : name}`
        if (!INK_FREE_SYMBOLS.includes(sym) || SPACE_SYMBOLS.includes(sym)) return false
        i = end
        continue
      }
      if (DECLARATION_WORDS.includes(name) || PREFIX_WORDS.includes(name) || name === 'relax') {
        // (TeX skips the white space after a control word: to its line's end and the next line's leading blanks)
        i = end + (/^[ \t]*\n?[ \t]*/.exec(t.slice(end))?.[0].length ?? 0)
        continue
      }
      const callee = through.get(name)
      if (callee) {
        const call = macroArgs(t, end, callee, to)
        if (!call) return false
        for (const [j, r] of call.reqs.entries()) {
          const prose = callee.slots.includes(j + 1 + (callee.opt ? 1 : 0))
          if (prose && !(r.group && only(r.start + 1, r.end - 1))) return false
        }
        i = call.end
        continue
      }
      if (defined.has(name) || (!INLINE_TEXT.has(name) && !NOTHING_BESIDE.has(name))) return false
      const call = commandArgs(t, end, name, to)
      if (!call.known) return false
      for (const a of call.args) {
        const text = a.role === 't' || a.role === 'c' || (INLINE_TEXT.has(name) && a.kind === 'req')
        if (text && !(a.kind !== 'inner' && t[a.start] === '{' && only(a.start + 1, a.end - 1))) return false
      }
      i = call.end
    }
    return true
  }
  return only(0, t.length) && seen.length === p.length && p.every((n) => seen.includes(n))
}
/**
 * What a macro's body sets beside its one prose parameter (`p`), where the walk reads a direct call as a pair round that
 * argument (PDF-READER §18.129): the pair sets the argument's text alone, and the body's own ink beside it is in no unit's
 * text, so the call is read so only where the engine's own tables tell that everything else the body sets is no ink. Read
 * as TeX tokenizes the body (its comments out with their line's end, texUncommented; the white space after a control word
 * none), the prose parameter standing once, where the body sets it as text; every other token one of
 * - a group's brace;
 * - a space: white space, a tie, the kernel's word spaces (SPACE_SYMBOLS but a negative or a thin one, SPACE_WORDS but a thin
 *   one), before the prose or after it (`space`): a space of the unit's text, where its text has none there (the walk's, as
 *   besideParams' at the edge of several); a kern (a thin space, THIN_SPACES; a length the body gives, SPACE_LENGTHS) sets no
 *   ink and is no word's edge: no space of the text (`\\colorbox{#1}{\\hspace{0.6pt}#2\\hspace{0.6pt}}` before a full stop).
 *   White space is one only where the text argument it stands in is set in the line: the body's own level, a face command's,
 *   a colour's, a horizontal box's, a callee's a parameter is handed through. In a paragraph box (\\parbox), a cell's box
 *   (CELL_BOXES) or a table's environment it is none: everything beside the prose there sets no ink, so a blank there stands
 *   at the paragraph's or the cell's edge, where TeX sets none. latex.ltx's \\@iiiparbox sets the text in a \\vbox
 *   (`\\@parboxrestore#5\\@@par`: blanks before it in vertical mode, none; the last glue taken off by the paragraph's end); a
 *   table's cell (latex.ltx's \\@mkpream for tabular and \\multicolumn, `\\ignorespaces\\@sharp\\unskip`; array.sty's
 *   \\insert@column, `\\ignorespaces \\@sharp \\textonly@unskip`), makecell.sty's \\makecell (a tabular of its own,
 *   `\\hbox\\bgroup\\cellset\\mcell@start[#1]{@{}#2@{}}`) and latex.ltx's \\shortstack (`\\ialign{\\mb@l {##}\\unskip\\mb@r\\cr …}`,
 *   an alignment's entry, whose leading blanks TeX skips) skip the leading blanks and take the last glue off; multirow.sty
 *   sets its text between two struts (`\\hbox{\\strut#6\\strut}`, or `\\strut#6\\strut\\par` in a \\vtop of the width given),
 *   where a blank's glue stays in the box at its edge, beside a strut, and still no space between two words of the text;
 * - \\unskip, which takes off the glue set right before it (`list`, each box's content a list of its own): after the prose
 *   with nothing but braces between, the argument's own glue, nothing to the pair; after the body's own word space, that
 *   space is no space of the text (one set earlier on that side by something else stays); after nothing the body set (the
 *   text before the call's) or anything else (a penalty, a box's end, a colour's reset at its group's end): null;
 * - what sets no ink: a declaration (DECLARATION_WORDS) and \\protect (PREFIX_WORDS), as setsOnlyProse reads them; the
 *   kernel's control sequences of nothing (INK_FREE_SYMBOLS, INK_FREE_WORDS, BREAK_HINTS), a vertical space (VSPACE_WORDS,
 *   VSPACE_LENGTHS), an auxiliary file's key (AUX_WORDS); color.sty's \\color, whose \\ignorespaces makes the white space after
 *   it none; a command the role table proves sets no letters (arg-roles.ts textless: a size, a length's setting, a penalty),
 *   but \\rule, whose bar TeX alone tells from a strut (marks/marks.ts RULE); \\ignorespaces but as the body's last token
 *   (nothing but braces after it), where it skips the blanks after the call, which the pair cannot show: null;
 * - a paragraph's end at the body's own level (`par`: before the prose, after it): PAR_COMMANDS, a blank line, a vertical
 *   command the role table proves sets no letters (\\vskip); the walk keeps the pair only where its unit ends there
 *   (callEndsParagraph);
 * - a style or a box round the prose, its text arguments read by this rule and its others no text (a colour's name, a width,
 *   a column's specification): the kernel's face commands (INLINE_TEXT; TEXT_FONT's a group of the list round the call, the
 *   others a box), NOTHING_BESIDE's, CONTENT_BOX's but a line box (a line
 *   of its own where TeX is between paragraphs, LINE_BOXES), a cell's (CELL_BOXES), as the role table reads their arguments;
 *   a table's environment (TABLE_ENVS, not the paper's own), its arguments as tableArgsEnd reads them; a call of a macro the
 *   paper hands a parameter through (`through`, handProse), its prose arguments read by this rule, as setsOnlyProse reads one.
 * Anything else can set ink no unit holds, or break the unit's line inside it: a character (a word, a punctuation mark, a
 * digit, a formula, an alignment's tab), a forced break (`\\\\`, \\newline, \\linebreak, \\tabularnewline, \\cr), a parameter
 * that is no prose one, a conditional (no branch is evaluated), another of the paper's macros, a definition, a command the
 * tables do not know (\\xspace, which reads what follows the call; \\hbox), any other environment: null, the call one
 * placeholder
 */
function besideProse(
  def: string,
  p: number,
  through: NonNullable<typeof handed>,
  defined: ReadonlyMap<string, number>,
  envs: ReadonlySet<string>,
): Beside | null {
  const t = texUncommented(def)
  if (t.match(new RegExp(`#${p}(?!\\d)`, 'g'))?.length !== 1) return null
  const out: Beside = { space: [false, false], par: [false, false] }
  let seen = 0
  // (the body's own word spaces on each side of the prose, less those an \\unskip takes off)
  const spaces: [number, number] = [0, 0]
  // (what the body sets, in order, in the horizontal list it is setting (a box's content a list of its own): the prose, its own
  // word space on a side (0 before the prose, 1 after it), a blank TeX sets no space of the text for, anything else; and for each
  // group open (a bare one, a face command's), whether a colour was set in it, whose reset TeX sets after the group's end)
  let list: ('prose' | 0 | 1 | 'blank' | 'other')[] = []
  const groups: boolean[] = []
  const closeGroup = () => {
    if (groups.pop() && list.at(-1) !== 'prose') list.push('other')
  }
  // (TeX skips the white space after a control word: to its line's end and the next line's leading blanks)
  const past = (e: number) => e + (/^[ \t]*\n?[ \t]*/.exec(t.slice(e))?.[0].length ?? 0)
  // (an argument that is no text, a length or a colour's name, its group from `i`: its end; an optional one not given, `i`; -1
  // for a required one not given)
  const group = (i: number, open: '{' | '['): number => {
    const j = skipSpaces(t, i)
    if (t[j] !== open) return open === '[' ? i : -1
    return matchGroup(t, j, open, open === '[' ? ']' : '}')
  }
  // (an argument read as a group of the list it stands in: a face command's)
  const inGroup = (a: number, e: number, line: boolean) => {
    groups.push(false)
    const ok = read(a, e, false, line)
    closeGroup()
    return ok
  }
  // (an argument set in a list of its own, a box's content: an \\unskip there takes nothing off outside it, and the box is what
  // the list it stands in sets last, but where the prose and braces end it, where an \\unskip after it takes off nothing either)
  const inBox = (a: number, e: number, line: boolean) => {
    const outer = list
    list = []
    const ok = read(a, e, false, line)
    const last = list.at(-1)
    list = outer
    list.push(last === 'prose' ? 'prose' : 'other')
    return ok
  }
  // (the tokens from `i` to `to`, `top` at the body's own level or in a bare group of it, else in an argument; `line` where a
  // blank there is set in the line, a space of the text, not at a paragraph's or a cell's edge)
  const read = (i: number, to: number, top: boolean, line: boolean): boolean => {
    const space = () => {
      const side = seen ? 1 : 0
      spaces[side]++
      list.push(side)
    }
    while (i < to) {
      const c = t[i]!
      if (c === '{') {
        groups.push(false)
        i++
        continue
      }
      if (c === '}') {
        closeGroup()
        i++
        continue
      }
      if (/\s/.test(c)) {
        const j = i + /^\s*/.exec(t.slice(i, to))![0].length
        // (a blank line is TeX's \\par)
        if ((t.slice(i, j).match(/\n/g)?.length ?? 0) > 1) {
          if (!top) return false
          out.par[seen ? 1 : 0] = true
          list.push('other')
        } else if (line) space()
        else list.push('blank')
        i = j
        continue
      }
      if (c === '#') {
        if (t[i + 1] !== String(p)) return false
        seen++
        list.push('prose')
        i += 2
        continue
      }
      if (c === '~') {
        space()
        i++
        continue
      }
      if (c !== '\\') return false
      const { name, end } = commandAt(t, i)
      if (!isLetter(name[0] ?? '')) {
        const sym = `\\${/\s/.test(name) ? ' ' : name}`
        // (a kern, a thin space, is no word's edge: no space of the text)
        const glue = SPACE_SYMBOLS.includes(sym) && !NEGATIVE_SPACES.includes(sym)
        if (glue && !THIN_SPACES.includes(sym)) space()
        else if (glue || INK_FREE_SYMBOLS.includes(sym)) list.push('other')
        else return false
        i = end
        continue
      }
      // (a forced break: a line's or a row's end inside the unit)
      if (FRONT_ROW.test(name) || FORCED_BREAK.test(`\\${name}`)) return false
      // (\\unskip takes off the glue set right before it: the argument's own, nothing to the pair; the body's own word space,
      // a space of the text no more; anything else, what the text before the call set or what the tables cannot tell. And
      // \\ignorespaces as the body's last token skips the blanks after the call, which the pair cannot show)
      if (name === 'unskip') {
        const last = list.at(-1)
        if (last === 0 || last === 1) spaces[last]--
        if (last === 0 || last === 1 || last === 'blank') list.pop()
        else if (last !== 'prose') return false
        i = past(end)
        continue
      }
      if (name === 'ignorespaces' && /^[\s{}]*$/.test(t.slice(end))) return false
      if (DECLARATION_WORDS.includes(name) || PREFIX_WORDS.includes(name)) {
        list.push('other')
        i = past(end)
        continue
      }
      const callee = through.get(name)
      if (callee) {
        const call = macroArgs(t, end, callee, to)
        if (!call) return false
        for (const [j, r] of call.reqs.entries())
          if (callee.slots.includes(j + 1 + (callee.opt ? 1 : 0)) && !(r.group && inBox(r.start + 1, r.end - 1, line)))
            return false
        i = call.end
        continue
      }
      if (defined.has(name)) return false
      if (PAR_COMMANDS.has(name) || VERTICAL_COMMANDS.has(name)) {
        const e = VERTICAL_COMMANDS.has(name) ? end + (ASSIGNMENT.exec(t.slice(end))?.[0].length ?? 0) : end
        if (!top || (VERTICAL_COMMANDS.has(name) && !textless(t.slice(i, e), paper))) return false
        out.par[seen ? 1 : 0] = true
        list.push('other')
        i = e === end ? past(end) : e
        continue
      }
      if (name === 'color') {
        const model = group(end, '['),
          e = model < 0 ? -1 : group(model, '{')
        if (e < 0 || e > to) return false
        list.push('other')
        if (groups.length) groups[groups.length - 1] = true
        i = past(e)
        continue
      }
      if (name === 'begin') {
        const env = /^\\begin\s*\{([^{}]+)\}/.exec(t.slice(i))
        if (!env || !TABLE_ENVS.test(env[1]!.trim()) || envs.has(env[1]!.trim())) return false
        const at = i + env[0].length,
          [bodyEnd, after] = endOfEnv(t, at, env[1]!.trim())
        if (bodyEnd === after || after > to) return false
        // (its cells' text, a blank at a cell's edge none)
        if (!inBox(tableArgsEnd(t, at, bodyEnd, env[1]!.trim(), { ownEnvs: envs }), bodyEnd, false)) return false
        i = after
        continue
      }
      if (
        INLINE_TEXT.has(name) ||
        NOTHING_BESIDE.has(name) ||
        (CONTENT_BOX.has(name) && !LINE_BOXES.has(name)) ||
        CELL_BOXES.has(name)
      ) {
        const call = commandArgs(t, end, name, to)
        if (!call.known) return false
        for (const a of call.args) {
          if (!(a.role === 't' || a.role === 'c' || (INLINE_TEXT.has(name) && a.kind === 'req'))) continue
          if (a.kind === 'inner' || t[a.start] !== '{') return false
          const [from, until] = [a.start + 1, a.end - 1]
          // (the argument set in a group in the line round the call (a face command), in a colour's group, in a horizontal box
          // of its own, or in a paragraph's or a cell's box, a blank at its edges none)
          const ok = TEXT_FONT.has(name)
            ? inGroup(from, until, line)
            : name === 'textcolor'
              ? inBox(from, until, line)
              : inBox(from, until, name !== 'parbox' && !CELL_BOXES.has(name))
          if (!ok) return false
        }
        if (!call.args.some((a) => a.role === 't' || a.role === 'c' || (INLINE_TEXT.has(name) && a.kind === 'req')))
          list.push('other')
        i = call.end
        continue
      }
      let e = end
      // (a length the body gives, or a thin space, is a kern: no word's edge, no space of the text)
      if (SPACE_WORDS.includes(name) && !SPACE_LENGTHS.includes(name) && !THIN_SPACES.includes(name)) space()
      else list.push('other')
      if (SPACE_LENGTHS.includes(name) || VSPACE_LENGTHS.includes(name)) e = group(end, '{')
      else if (BREAK_HINTS.includes(name)) e = group(end, '[')
      else if (AUX_WORDS.includes(name)) {
        const call = commandArgs(t, end, name, to)
        e = call.known ? call.end : -1
      } else if (!SPACE_WORDS.includes(name) && !INK_FREE_WORDS.includes(name) && !VSPACE_WORDS.includes(name)) {
        // (a command the role table proves sets no letters, its arguments all there: TeX's own syntax after a register)
        const params = name === 'rule' ? null : paperParams(name, paper)
        if (!params) return false
        const call = params.length === 1 && params[0]!.shape === '=' ? null : commandArgs(t, end, name, to)
        if (call && !call.known) return false
        e = call ? call.end : end + (ASSIGNMENT.exec(t.slice(end))?.[0].length ?? 0)
        if (!textless(t.slice(i, e), paper)) return false
      }
      if (e < 0 || e > to) return false
      i = e === end ? past(end) : e
    }
    return true
  }
  if (!read(0, t.length, true, true) || seen !== 1) return null
  out.space = [spaces[0] > 0, spaces[1] > 0]
  return out
}
/** what the reading of a definition's paragraph ends knows of the paper (parEndsOf): its \\newif conditionals and the values
 *  TeX reads them at wherever it reads them (texCommands' `ifs`, `ifValues`) */
type ParScan = Pick<TexScan, 'ifs' | 'ifValues'>
/**
 * The paper's macros of no argument that end the paragraph TeX is setting and set no text of their own (`\newcommand{\endp}{\par}`,
 * `\def\sep{\par\vskip 4pt}`): a name every definition of which, in any form (DEFINITION), takes no parameter and has a body
 * whose top level ends it (parEndsOf). A call of one written in a paragraph ends the unit as \par does (the walk), and a body that
 * calls one ends a paragraph there (resolveParEnds). A name also defined otherwise is none
 */
function parNamesOf(texts: readonly string[], scan: ParScan, defined: ReadonlyMap<string, Macro>) {
  const out = new Set<string>(),
    other = new Set<string>()
  for (const t of texts.map(uncommented)) {
    for (const m of t.matchAll(DEFINITION)) {
      if (m.index > 0 && t[m.index - 1] === '\\') continue
      const [, nc, nb, nd, nl, nx, ny] = m,
        name = (nc ?? nb ?? nd ?? nl ?? nx ?? ny)!,
        k = skipSpaces(t, m.index + m[0].length)
      const e = (nc ?? nb ?? nd) && t[k] === '{' ? matchGroup(t, k) : -1
      const body = e > 0 ? t.slice(k + 1, e - 1) : ''
      if (e > 0 && parEndsOf(body, new Map(), scan, defined).length && !setsText(body)) out.add(name)
      else other.add(name)
    }
  }
  for (const n of other) out.delete(n)
  return out
}
/**
 * A macro's prose parameters (`prose`, paramUse's: two or more) where its body sets each of them once and in the order the call
 * writes them (their numbers' order): those numbers in that order, else null. A parameter the body names twice is set twice (or
 * handed elsewhere once more), and a body that sets them in another order sets the call's text in another order than the call
 * writes it: each such call stays one placeholder (PDF-READER §18.73)
 */
function severalProse(def: string, prose: readonly number[]): number[] | null {
  const t = uncommented(def)
  // (a body that sets an alignment's tab, `&`, sets cells, which no unit's reading takes: \\newcommand{\\both}[2]{#1 & #2\\\\})
  if (/(?<!\\)&/.test(t)) return null
  const at = (n: number) => [...t.matchAll(new RegExp(`#${n}(?!\\d)`, 'g'))].map((m) => m.index)
  const ordered = [...prose].sort((a, b) => a - b)
  const uses = ordered.map(at)
  if (uses.some((u) => u.length !== 1)) return null
  return uses.every((u, k) => k === 0 || u[0]! > uses[k - 1]![0]!) ? ordered : null
}
/**
 * Whether the body sets a forced break (LaTeX's `\\\\`, \\newline) between each two of its prose parameters (`proses`, in order):
 * one in the stretch between them, at the level the stretch reaches down to (`{\\bfseries #1}\\\\{\\small #2}`, a box's
 * `\\makecell{#1\\\\#2}`), not inside a group opened and closed within it (`#1\\mbox{a\\\\b}#2`), a formula's or a definition's;
 * and whether that break stands at the body's own level, in no group or environment of the body's (`#1\\\\#2`, not the makecell's)
 */
function breaksBetween(def: string, proses: readonly number[]): { breakBetween: boolean[]; breakTop: boolean[] } {
  const t = uncommented(def)
  const pos = proses.map((n) => new RegExp(`#${n}(?!\\d)`).exec(t)!.index)
  // (the body's own level at an index: its groups and environments open there)
  const levelAt = (to: number) => {
    let n = 0
    for (let i = 0; i < to; i++) {
      if (t[i] === '{') n++
      else if (t[i] === '}') n--
      else if (t[i] === '\\') {
        const { name, end } = commandAt(t, i)
        if (name === 'begin') n++
        else if (name === 'end') n--
        i = end - 1
      }
    }
    return n
  }
  const breakBetween: boolean[] = [],
    breakTop: boolean[] = []
  for (const [k, to] of pos.slice(1).entries()) {
    let depth = 0,
      low = 0,
      at = -1
    for (let i = pos[k]! + 2; i < to && at < 0; i++) {
      const c = t[i]
      if (c === '$') {
        const e = mathEnd(t, i)
        if (e < 0 || e > to) break
        i = e - 1
      } else if (c === '{') depth++
      else if (c === '}') low = Math.min(low, --depth)
      else if (c === '\\') {
        const { name, end } = commandAt(t, i)
        if (depth === low && (name === '\\' || name === 'newline')) at = i
        i = end - 1
      }
    }
    breakBetween.push(at >= 0)
    breakTop.push(at >= 0 && levelAt(at) === 0)
  }
  return { breakBetween, breakTop }
}
/**
 * What a macro's body sets beside its several prose parameters (`proses`, in order, severalProse), where the unit the call is
 * read into tells all of it (PDF-READER §18.73): every token outside them is one of
 * - a group's brace; a style around a parameter, which the unit's pair round it states as TeX set it on A: the kernel's face
 *   commands (INLINE_TEXT), \\mbox (latex.ltx's `\\leavevmode\\hbox`, a box of nothing but its content), a colour (color.sty's
 *   \\color and \\textcolor, a special that colours what follows, its colour's name no text);
 * - what sets no ink (tex-kernel.ts): a declaration of the font, its size or the paragraph's shape (DECLARATION_WORDS), TeX's and
 *   the kernel's control sequences of nothing (INK_FREE_SYMBOLS, INK_FREE_WORDS, BREAK_HINTS, PREFIX_WORDS), a vertical space
 *   (VSPACE_WORDS, VSPACE_LENGTHS); a paragraph's end (PAR_COMMANDS: the walk ends the unit where it stands, parBetween and the
 *   call's own sides) and a forced break (`\\\\`, \\newline: breakBetween);
 * - a space (white space, a tie, the kernel's spaces: SPACE_SYMBOLS, SPACE_WORDS, SPACE_LENGTHS): between two of them it is a
 *   space of the unit's text (`spaceBetween`, a text piece of no source: the call's source gets nothing), and before the first
 *   or after the last (`spaceEdge`) a space of the unit's text too, where TeX sets it: the body sets that glue on every call
 *   (`{#1 #2 }` called as `\\pair{green}{apples}are red` is set "green apples are red").
 * Anything else can set ink the unit would not hold: a character (a word, a punctuation mark: `\\textbf{#1}: #2`), a formula, a
 * command not known to set nothing (a conditional, a box with a frame, an environment, a package's), a blank line, a parameter
 * that is no prose one: null, and the call stays one placeholder, as before the reading. Read as TeX tokenizes the body: its
 * comments out with their line's end (texUncommented), the white space after a control word none
 */
function besideParams(
  def: string,
  proses: readonly number[],
): { spaceBetween: boolean[]; spaceEdge: [boolean, boolean] } | null {
  const t = texUncommented(def)
  const spaceBetween = proses.slice(1).map(() => false)
  const spaceEdge: [boolean, boolean] = [false, false]
  let k = 0
  const space = () => {
    if (k > 0 && k < proses.length) spaceBetween[k - 1] = true
    else spaceEdge[k === 0 ? 0 : 1] = true
  }
  // (an argument a command reads that is no text of the call's, a length or a colour: its end, or -1 where it is missing (`open`
  // `{`) or holds a prose parameter; an optional one (`[`) absent, `i`)
  const arg = (i: number, open: '{' | '['): number => {
    const j = skipSpaces(t, i)
    if (t[j] !== open) return open === '[' ? i : -1
    const e = matchGroup(t, j, open, open === '[' ? ']' : '}')
    return e < 0 || proses.some((n) => new RegExp(`#${n}(?!\\d)`).test(t.slice(j, e))) ? -1 : e
  }
  for (let i = 0; i < t.length; ) {
    const c = t[i]!
    if (/\s/.test(c)) {
      let j = i
      while (j < t.length && /\s/.test(t[j]!)) j++
      if ((t.slice(i, j).match(/\n/g) ?? []).length > 1) return null
      space()
      i = j
      continue
    }
    if (c === '#') {
      if (Number(t[i + 1]) !== proses[k]) return null
      k++
      i += 2
      continue
    }
    if (c === '{' || c === '}') {
      i++
      continue
    }
    if (c === '~') {
      space()
      i++
      continue
    }
    if (c !== '\\') return null
    const { name, end } = commandAt(t, i)
    if (!isLetter(name[0] ?? '')) {
      const sym = `\\${/\s/.test(name) ? ' ' : name}`
      if (name === '\\') {
        const e = arg(t[end] === '*' ? end + 1 : end, '[')
        if (e < 0) return null
        i = e
      } else if (SPACE_SYMBOLS.includes(sym) && !NEGATIVE_SPACES.includes(sym)) {
        space()
        i = end
      } else if (INK_FREE_SYMBOLS.includes(sym)) i = end
      else return null
      continue
    }
    let e = end
    if (SPACE_WORDS.includes(name)) space()
    else if (SPACE_LENGTHS.includes(name)) {
      e = arg(end, '{')
      space()
    } else if (VSPACE_LENGTHS.includes(name)) e = arg(end, '{')
    else if (BREAK_HINTS.includes(name)) e = arg(end, '[')
    else if (name === 'color' || name === 'textcolor') {
      const model = arg(end, '[')
      e = model < 0 ? -1 : arg(model, '{')
    } else if (
      !INLINE_TEXT.has(name) &&
      name !== 'mbox' &&
      !DECLARATION_WORDS.includes(name) &&
      !INK_FREE_WORDS.includes(name) &&
      !PREFIX_WORDS.includes(name) &&
      !VSPACE_WORDS.includes(name) &&
      !PAR_COMMANDS.has(name)
    )
      return null
    if (e < 0) return null
    // (TeX skips the white space after a control word: to its line's end and the next line's leading blanks)
    i = e === end ? end + (/^[ \t]*\n?[ \t]*/.exec(t.slice(end))?.[0].length ?? 0) : e
  }
  return k === proses.length ? { spaceBetween, spaceEdge } : null
}
/**
 * LaTeX's commands that end the paragraph TeX is setting besides \par and TeX's vertical commands: \endgraf (LaTeX's name for
 * the primitive \par), and \smallbreak, \medbreak and \bigbreak, which latex.ltx begins with \par
 * (`\def\medbreak{\par\ifdim\lastskip<\medskipamount…}`)
 */
const PAR_COMMANDS: ReadonlySet<string> = new Set(['par', 'endgraf', 'smallbreak', 'medbreak', 'bigbreak'])
/** the units the walk makes of TeX's paragraphs, where a definition's paragraph end ends one (resolveParEnds) */
const PAR_UNITS: ReadonlySet<string> = new Set(['para', 'abstract', 'theorem', 'footnote'])
/**
 * Where a macro's body ends the paragraph TeX is setting: each place, in the body, at its top level, where a command does —
 * \par and PAR_COMMANDS, TeX's vertical commands (VERTICAL_COMMANDS): `at` its offset, `end` its own end —, and where a call of one
 * of the paper's own macros does (`ends`, by name: a Macro, its sides; null a name of no argument, parNamesOf): before its
 * arguments where that macro ends the paragraph before its prose (`at` the call), after them where it does after (`at` and `end`
 * the call's end), so that the side travels through a wrapper (`\outer{#1}` calling `\inner`, `\textbf{#1}\par`, ends after
 * its argument). Read as TeX reads the body: a bare group's content is the body's (a group ends no paragraph:
 * `{\small\bfseries #1}\par`), an argument's, a box's or an environment's is not (\parbox{…\par…}, a minipage's, a
 * \footnote{…}: a paragraph of their own, inside, an environment of the same name nested in it too, endOfEnv); and a command
 * TeX surely acts on alone (texCommands, its own scan of the conditionals: not in a branch it skips, `\iffalse\par\fi`, a
 * branch of the paper's own \newif conditional TeX does not take (`scan`: never set, it is false); not an operand,
 * `\let\saved\par`; not in a definition's body inside it; not in a conditional whose branch the source cannot tell,
 * `\ifdefined`, one of the paper's set two ways). A paragraph command the paper defines anew (`defined`:
 * `\renewcommand{\medbreak}{}`) is its own command, as the walk reads it (commandEndsParagraph)
 */
function parEndsOf(
  body: string,
  ends: ReadonlyMap<string, Macro | null>,
  scan: ParScan,
  defined: ReadonlyMap<string, Macro>,
): { at: number; end: number }[] {
  const t = uncommented(body)
  const acted = new Set(
    texCommands(t, scan)
      .filter((c) => !c.inDef && c.sure)
      .map((c) => c.at),
  )
  const out: { at: number; end: number }[] = []
  let afterCommand = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!
    if (c === '\\' && isLetter(t[i + 1] ?? '')) {
      const cmd = commandAt(t, i)
      if (cmd.name === 'begin') {
        // (an environment's content is its own: past its \end)
        const m = /^\\begin\s*\{([^{}]+)\}/.exec(t.slice(i))
        if (!m) break
        // (to its own \end: an environment of the same name inside it is passed over whole, a minipage in a minipage)
        const re = new RegExp(String.raw`\\(begin|end)\s*\{${m[1]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\}`, 'g')
        re.lastIndex = i + m[0].length
        let depth = 1,
          after = -1
        for (let x = re.exec(t); x; x = re.exec(t))
          if (x[1] === 'begin') depth++
          else if (--depth === 0) {
            after = x.index + x[0].length
            break
          }
        if (after < 0) break
        i = after - 1
        afterCommand = false
        continue
      }
      if (acted.has(i) && (PAR_COMMANDS.has(cmd.name) || VERTICAL_COMMANDS.has(cmd.name)) && !defined.has(cmd.name))
        out.push({ at: i, end: cmd.end })
      else if (acted.has(i) && ends.has(cmd.name)) {
        const m = ends.get(cmd.name)
        const call = m ? macroArgs(t, cmd.end, m, t.length) : null,
          callEnd = call ? call.end : cmd.end
        if (!m || m.parBefore) out.push({ at: i, end: i })
        if (!m || (m.parAfter && (call || !m.params))) out.push({ at: callEnd, end: callEnd })
      }
      i = cmd.end - 1
      // (a group after a command of no argument, `\noindent{\bfseries #1\par}`, is bare)
      afterCommand = !takesNone(cmd.name) && !PAR_COMMANDS.has(cmd.name)
      continue
    }
    if (c === '\\') {
      i++
      afterCommand = false
      continue
    }
    if (c === '{' || c === '[') {
      // (a group right after a command, or after its other arguments, is an argument: passed over whole; a bare group is read)
      if (afterCommand || c === '[') {
        const e = c === '{' ? matchGroup(t, i) : matchGroup(t, i, '[', ']')
        if (e < 0) break
        i = e - 1
        continue
      }
      continue
    }
    if (/\s/.test(c)) continue
    afterCommand = false
  }
  return out
}
/**
 * Each of the paper's macros whose body ends a paragraph at its top level (parEndsOf): `parBefore` where one stands before the
 * first place its prose argument is set (or, a macro with none, before anything else of its body), `parAfter` where one stands
 * after the last (or after everything else); read through the paper's own macros the body calls, as TeX expands them, until
 * nothing more is read (a name that calls itself adds nothing after its first reading)
 */
function resolveParEnds(macros: Map<string, Macro>, names: ReadonlySet<string>, scan: ParScan) {
  // (a name of no argument that ends a paragraph, parNamesOf: null, where it stands; one resolved here: its Macro, its sides)
  const ends = new Map<string, Macro | null>([...names].map((n) => [n, null]))
  // (until nothing moves: a name added, a side set, each only once, so that a macro ending a paragraph through another's, at any
  // depth, is read so)
  for (let moved = true; moved; ) {
    moved = false
    for (const [name, m] of macros) {
      const found = parEndsOf(m.def, ends, scan, macros)
      if (!found.length) continue
      const at = found.map((f) => f.at)
      const t = uncommented(m.def)
      // (several prose parameters, `proses`: each set once, in order; a paragraph's end between two of them ends the unit there)
      const uses = (m.proses ?? (m.prose ? [m.prose] : [])).flatMap((n) =>
        [...t.matchAll(new RegExp(`#${n}(?!\\d)`, 'g'))].map((x) => x.index),
      )
      if (m.proses) m.parBetween = uses.slice(1).map((u, k) => at.some((a) => a > uses[k]! && a < u))
      // (a macro of no prose: its body's own first and last commands decide, the call one element)
      const lead = /^\s*/.exec(t)![0].length,
        tail = t.trimEnd().length
      const before = uses.length ? at.some((k) => k < uses[0]!) : at.includes(lead),
        after = uses.length ? at.some((k) => k > uses.at(-1)!) : found.some((f) => f.end === tail)
      if (before && !m.parBefore) {
        m.parBefore = true
        moved = true
      }
      if (after && !m.parAfter) {
        m.parAfter = true
        moved = true
      }
      if ((before || after) && !ends.has(name)) {
        ends.set(name, m)
        moved = true
      }
    }
  }
}
/** the arguments a call of the paper's macro `h` at s[i] hands it, by parameter number (its optional first where it takes one and
 *  the call writes it), each the text inside its brackets or braces, or its single token; null where the call is not whole */
function callArgsOf(s: string, i: number, h: Macro) {
  const out: string[] = []
  let k = i,
    p = 1
  if (h.opt) {
    const k0 = skipSpaces(s, k)
    if (s[k0] === '[') {
      const e0 = matchGroup(s, k0, '[', ']')
      if (e0 < 0) return null
      out[1] = s.slice(k0 + 1, e0 - 1)
      k = e0
    }
    p = 2
  }
  for (; p <= h.params; p++) {
    const k0 = skipSpaces(s, k)
    if (k0 >= s.length || s[k0] === '}') return null
    const e0 = s[k0] === '{' ? matchGroup(s, k0) : s[k0] === '\\' ? commandAt(s, k0).end : k0 + 1
    if (e0 < 0) return null
    out[p] = s[k0] === '{' ? s.slice(k0 + 1, e0 - 1) : s.slice(k0, e0)
    k = e0
  }
  return out
}
/**
 * A body with what its expansion does not set where it stands blanked (white space of the same length). With no names: each
 * definition's body, which TeX stores unexpanded (\\def, \\gdef, \\newcommand) or expands into a macro and does not typeset
 * (\\edef, \\xdef): the expansion runs none of it. With the stored names: a stored name's meaning a \\let copies (`\\let\\a\\b`,
 * `\\let\\a=\\b`), which sets nothing where it stands (a \\let of another macro is walked: the copy may run, as `\\let\\do\\plain`
 * then `\\do`). A read of a stored name in either is no read at the call: TeX sets the text where the defined macro runs
 * (resolveStoredAtCall)
 */
function deferredOut(body: string, DEF: RegExp, names: ReadonlySet<string> | null): string {
  let out = body
  const blank = (from: number, to: number) => {
    out = out.slice(0, from) + ' '.repeat(to - from) + out.slice(to)
  }
  if (!names)
    for (const d of body.matchAll(DEF)) {
      const at = d.index + d[0].length,
        e = matchGroup(body, at)
      if (e > 0) blank(at, e)
    }
  for (const l of body.matchAll(/\\let\s*\\[A-Za-z@]+\s*=?\s*\\([A-Za-z@]+)(?![A-Za-z@])/g)) {
    if (!names?.has(l[1]!)) continue
    const from = l.index + l[0].length - l[1]!.length
    blank(from, l.index + l[0].length)
  }
  return out
}
/** the definers whose next control sequence is the name they define, not a read of it (storedReadsOf) */
const DEFINES_NEXT =
  /\\(?:[gex]?def|let|futurelet|(?:re)?newcommand\*?|providecommand\*?|DeclareRobustCommand\*?)\s*\{?\s*$/
/**
 * A stored prose parameter set AT THE CALL (paperMacros' `stores`, read again here): a macro whose body stores its prose
 * parameter in a definition (`\\def\\x@keys{#1}`) hands that text elsewhere, as LaTeX's \\author keeps its argument for \\maketitle,
 * only where nothing the call itself expands reads the stored name. TeX expands the call's body and, in turn, every macro of the
 * paper that body names, and the one after it names (2611.18114's \\citep: `\\unskip\\def\\wsp@keys{#1}\\futurelet\\wsp@next
 * \\wsp@citecheck`, \\wsp@citecheck choosing \\wsp@citeplain or \\wsp@citeover, each setting `\\wsp@citep{\\wsp@keys}`): where any of
 * them reads the stored name, the text is set right where the call stands, and the call is no front matter command. Read as one,
 * each citation cut its paragraph in two, its keys a unit TeX never prints, and the marked original's next marks stood between
 * the call and the period its \\futurelet takes (a line moved). There the parameter's use is the stored name's use where it is
 * read (each read, the name standing for the parameter, through paramUse): prose only where every read is prose; a key handed to
 * a citation, a width, anything else, is none, and the call one placeholder, as the same macro storing its keys one call deeper
 * is read. The walk visits each of the paper's definitions once: what bounds it is the set of the paper's own macros (TeX's
 * expansion of the call reaches nothing else of the paper's), not a depth; a command the paper does not define is TeX's or a
 * package's, and what it does with the text is that command's argument's role, read at the call as paramUse reads it.
 */
function resolveStoredAtCall(macros: Map<string, Macro>, files: readonly { text: string }[]) {
  const DEF =
    /\\(?:[gex]?def\s*\\([A-Za-z@]+)\s*(?:#\d\s*)*|(?:re)?newcommand\*?\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))\s*(?:\[\d\]\s*)?)(?=\{)/g
  let bodiesOf: ReturnType<typeof bodiesIn> | undefined
  for (const m of macros.values()) {
    if (!m.stores || m.prose === undefined) continue
    // (the names the prose parameter is stored in, by the definitions in the body that hold it)
    const names = new Set<string>()
    for (const d of m.def.matchAll(DEF)) {
      const at = d.index + d[0].length,
        e = matchGroup(m.def, at)
      if (e > 0 && new RegExp(`#${m.prose}(?!\\d)`).test(m.def.slice(at, e))) names.add((d[1] ?? d[2] ?? d[3])!)
    }
    if (!names.size) continue
    // (the call's own expansion: its body, then each of the paper's macros it names, once each)
    const seen = new Set<string>(),
      queue: string[] = [m.def]
    let read = false,
      prose = true
    while (queue.length) {
      const walked = deferredOut(queue.shift()!, DEF, null),
        body = deferredOut(walked, DEF, names)
      for (const name of names) {
        const re = new RegExp(`\\\\${name}(?![A-Za-z@])`, 'g')
        let marked = '',
          last = 0,
          here = false
        for (const r of body.matchAll(re)) {
          if (DEFINES_NEXT.test(body.slice(Math.max(0, r.index - 40), r.index))) continue
          marked += `${body.slice(last, r.index)}#0`
          last = r.index + r[0].length
          here = true
        }
        if (!here) continue
        read = true
        marked += body.slice(last)
        const use = throughBoxes(paramUse(marked, 0, marked.length))
        if (!use.text.has(0) || use.other.has(0)) prose = false
      }
      // (the macros the expansion runs: none whose body it only defines, nor the name a definition defines)
      for (const c of walked.matchAll(/\\([A-Za-z@]+)/g)) {
        if (seen.has(c[1]!) || names.has(c[1]!)) continue
        if (DEFINES_NEXT.test(walked.slice(Math.max(0, c.index - 40), c.index))) continue
        seen.add(c[1]!)
        bodiesOf ??= bodiesIn(files)
        queue.push(...bodiesOf(c[1]!))
      }
    }
    if (!read) continue
    delete m.stores
    if (!prose) m.prose = undefined
  }
}
/**
 * Each of the paper's macros' kept parameters (`keeps`: parameter -> the macro it is kept in), as their definitions state them:
 * a definition inside the body of a macro whose body holds the parameter, as LaTeX's \\author keeps its text
 * (\\def\\author#1{\\gdef\\@author{#1}}, spconf's \\def\\name#1{\\gdef\\@name{{\\em #1}\\\\}}), and through a call of another of the
 * paper's macros that keeps the argument it is handed in the macro another argument names (Meta FAIR's preprint class:
 * \\addtolist's \\xdef#3{…#2…}, so \\contribution[2][]{\\addtolist[#1]{#2}{\\contributionlist}…} keeps its #2 in
 * \\contributionlist, and \\correspondence[1]{\\metadata[Correspondence]{#1}} its #1 in \\metadatalist, two calls down)
 */
function resolveKeeps(macros: Map<string, Macro>) {
  const DEF =
    /\\(?:[gex]?def\s*(?:\\([A-Za-z@]+)|#(\d))\s*(?:#\d\s*)*|(?:re)?newcommand\*?\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))\s*(?:\[\d\]\s*)?)(?=\{)/g
  const keeps = new Map<string, Map<number, KeepTarget>>()
  for (const [name, m] of macros) {
    const k = new Map<number, KeepTarget>()
    for (const d of m.def.matchAll(DEF)) {
      const at = d.index + d[0].length,
        e = matchGroup(m.def, at)
      if (e < 0) continue
      const lit = d[1] ?? d[3] ?? d[4],
        target = lit ? { lit } : { param: Number(d[2]) }
      for (const q of m.def.slice(at, e).matchAll(/#(\d)/g)) if (!k.has(Number(q[1]))) k.set(Number(q[1]), target)
    }
    keeps.set(name, k)
  }
  // (each pass follows a kept argument one call further down, and one that keeps nothing new ends the reading: at most four
  // passes, a count of passes; unmeasured. One kept five calls down: packages/engine/tests/front/source-bounds.test.ts)
  for (let pass = 0; pass < 4; pass++) {
    let changed = false
    for (const [name, m] of macros) {
      const k = keeps.get(name)!
      for (const c of m.def.matchAll(/\\([A-Za-z@]+)/g)) {
        const h = macros.get(c[1]!),
          hk = keeps.get(c[1]!)
        if (!h || c[1] === name || !hk?.size) continue
        const args = callArgsOf(m.def, c.index + c[0].length, h)
        if (!args) continue
        for (const [q, t] of hk) {
          const pm = /^\s*#(\d)\s*$/.exec(args[q] ?? '')
          if (!pm || k.has(Number(pm[1]))) continue
          const b = t.lit ? null : (args[t.param!] ?? ''),
            lit = t.lit ?? /^\s*\\([A-Za-z@]+)\s*$/.exec(b!)?.[1],
            par = lit ? null : /^\s*#(\d)\s*$/.exec(b!)
          const target = lit ? { lit } : par ? { param: Number(par[1]) } : null
          if (target) {
            k.set(Number(pm[1]), target)
            changed = true
          }
        }
      }
    }
    if (!changed) break
  }
  for (const [name, m] of macros) {
    const lits = [...keeps.get(name)!].filter(([p, t]) => t.lit && p <= m.params)
    if (lits.length) m.keeps = new Map(lits.map(([p, t]) => [p, t.lit!]))
  }
}
/** the bodies the paper's own files give a command (\\def, \\newcommand, \\renewcommand), its definitions in order: the files read
 *  once, for every name */
function bodiesIn(own: readonly { text: string }[]): (name: string) => string[] {
  const found = new Map<string, { bodies: string[]; file: number; past: number }>()
  own.forEach(({ text }, file) => {
    const t = uncommented(text)
    // (matched at each backslash, so that one definition's words hide no other's; of two of one name that overlap, the first)
    for (const m of t.matchAll(
      /\\(?=((?:[gex]?def\s*\\([A-Za-z@]+)\s*(?:#\d\s*)*|(?:re)?newcommand\*?\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))\s*(?:\[\d\]\s*)?(?:\[[^\]]*\]\s*)?)(?=\{)))/g,
    )) {
      const name = (m[2] ?? m[3] ?? m[4])!,
        k = m.index + 1 + m[1]!.length,
        of = found.get(name) ?? { bodies: [], file, past: 0 }
      if (of.file === file && m.index < of.past) continue
      const e = matchGroup(t, k)
      if (e > 0) of.bodies.push(t.slice(k + 1, e - 1))
      found.set(name, Object.assign(of, { file, past: k }))
    }
  })
  return (name) => found.get(name)?.bodies ?? []
}
/** what the class's title command sets: the bodies of \\maketitle and \\@maketitle and of each command of the paper's own files
 *  they call, as deep as three calls (Meta FAIR's \\maketitle sets \\mymaketitle) */
function titleBodies(own: readonly { text: string }[], macros: ReadonlyMap<string, Macro>) {
  const out: string[] = [],
    seen = new Set<string>(),
    bodiesOf = bodiesIn(own)
  const visit = (name: string, depth: number) => {
    if (seen.has(name) || depth > 3) return
    seen.add(name)
    for (const body of bodiesOf(name)) {
      out.push(body)
      for (const c of body.matchAll(/\\([A-Za-z@]+)/g)) if (!macros.get(c[1]!)?.keeps) visit(c[1]!, depth + 1)
    }
  }
  visit('maketitle', 0)
  visit('@maketitle', 0)
  return out
}
/** each group a body opens (a brace group, a tabular), its start and end (a nested one within it, and on its own too) */
function groupsIn(body: string) {
  const out: [number, number][] = []
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '\\') {
      i++
      continue
    }
    if (body[i] === '{') {
      const e = matchGroup(body, i)
      if (e > 0) out.push([i, e])
    }
  }
  const open: number[] = []
  for (const m of body.matchAll(/\\(begin|end)\s*\{(tabular\*?)\}/g)) {
    if (m[1] === 'begin') open.push(m.index)
    else if (open.length) out.push([open.pop()!, m.index])
  }
  return out
}
/** a block of such a command's (ownAuthorsOf), which no engine before cut a unit of: each of its units numbered after every
 *  other unit of the source but the bibliography's entries (`last`, entriesLast), so that no unit's number moves but theirs,
 *  which nothing reads by its number */
function ownLater(name: string, b: Builder, before: number, ctx: Ctx) {
  if (FRONT_MATTER.has(name) || !ctx.ownAuthors?.has(name)) return
  for (const u of topUnits(b.units.slice(before))) u.last = true
}
/** a call of such a command: its argument of text the block's (frontBlock, its role ownAuthorsOf's), its other arguments as they
 *  are (a mark's key, a label); the call's end, or -1 where the argument is not there */
function ownAuthorCall(s: string, at: number | null, end: number, name: string, to: number, b: Builder, ctx: Ctx) {
  const { role, param } = ctx.ownAuthors!.get(name)!,
    macro = ctx.macros.get(name)
  const { args, end: e } = frontArgs(s, end, name, ctx, to)
  const reqs = args.filter((a) => a.kind === 'req'),
    opt = args.find((a) => a.kind === 'opt')
  const arg = macro?.opt && param === 1 ? opt : reqs[param - 1 - (macro?.opt ? 1 : 0)]
  if (!arg) return -1
  const before = b.units.length
  frontBlock(s, arg.start + 1, arg.end - 1, b, ctx, role, at === null ? null : { at, end: e })
  ownLater(name, b, before, ctx)
  return e
}
/**
 * The author block's commands of a class the paper ships that the role table does not know, as TeX's definitions state them:
 * a command whose one argument of text its definition keeps in a macro (`keeps`, LaTeX's \\author's form) that the class's title
 * command sets (\\maketitle, \\@maketitle and what they call) in the group, a brace group or a tabular, it sets an author block's
 * macro in (LaTeX's \\@author, or that of a command the role table knows of the block: \\address's \\@address), and none the role
 * table knows (a title, an abstract, a date, a note). Its role the block's rows' as TeX sets them: the macro that opens the
 * group names, as \\author's first rows are (FRONT_NAMES), one after it places. ICASSP's spconf.sty: \\name{…}, the first row of
 * `\\begin{tabular}[t]{c}\\@name \\\\ \\@address` (2610.20967v1: its names an ink unit of the notes, translated with the author block
 * off, its affiliations' marks set flat). Meta FAIR's preprint class (2604.14228v3): its \\contribution notes, the paragraph after
 * the places in the names' and places' group (no unit's, their glyphs on the title box's fill were figure texts, translated
 * with the author block off, each run laid at its own anchor). None: what the title sets in another group, a venue's line, a
 * licence, a teaser figure (acmart's \\acmConference, egpubl's \\teaser: read as places, a figure's caption was a place), and so
 * Meta FAIR's \\correspondence, which it sets after the abstract with \\date; a command the class sets elsewhere (spconf's
 * \\toappear, in the foot); one of a class the paper does not ship; and one that keeps more than one argument of text (spconf's
 * \\twoauthors)
 */
function ownAuthorsOf(own: readonly { text: string }[], macros: ReadonlyMap<string, Macro>) {
  const known = new Set(['@author']),
    unknown = new Map<string, { name: string; param: number }>()
  for (const [name, m] of macros) {
    if (!m.keeps) continue
    if (FRONT_MATTER.has(name) || FRONT_ROLES[name]?.[0] === 'author') for (const t of m.keeps.values()) known.add(t)
    else if (!FRONT_ROLES[name] && !HEADINGS.has(name) && !OWN_UNIT_ARG.has(name)) {
      // (its one argument of text: a required one it keeps, its optional first (a mark's key) aside)
      const texts = [...m.keeps].filter(([p]) => !(m.opt && p === 1))
      if (texts.length === 1) unknown.set(texts[0]![1], { name, param: texts[0]![0] })
    }
  }
  const out = new Map<string, { role: string; param: number }>()
  if (!unknown.size) return out
  for (const body of titleBodies(own, macros)) {
    const groups = groupsIn(body)
    for (const occ of body.matchAll(/\\([A-Za-z@]+)/g)) {
      const u = unknown.get(occ[1]!)
      if (!u || out.has(u.name)) continue
      const g = groups.filter(([a, e]) => a < occ.index && e > occ.index).sort((x, y) => x[1] - x[0] - (y[1] - y[0]))[0]
      const set = g
        ? [...body.slice(g[0], g[1]).matchAll(/\\([A-Za-z@]+)/g)]
            .map((m) => m[1]!)
            .filter((n) => known.has(n) || unknown.has(n))
        : []
      if (set.some((n) => known.has(n)))
        out.set(u.name, { role: set[0] === occ[1] ? 'names' : 'places', param: u.param })
    }
  }
  return out
}
/** every way a file defines a command, its name in group 1 (arg-roles.ts OWN_COMMANDS' forms, \\let and the expanded
 *  definitions among them): a definition completeMacros does not read makes what the command does unknown. The definers:
 *  latex.ltx's \\newcommand, \\renewcommand, \\providecommand, \\DeclareRobustCommand, \\New…, \\Renew…, \\Provide…,
 *  \\Declare…DocumentCommand and \\NewExpandableDocumentCommand, \\DeclareTextCommand, \\DeclareTextSymbol,
 *  \\DeclareTextCommandDefault, \\newcounter, \\newlength, \\newif, \\newtoks; TeX's \\def, \\gdef, \\edef, \\xdef, \\let,
 *  \\futurelet; amsopn.sty's \\DeclareMathOperator */
const ANY_DEFINITION =
  /\\(?:(?:(?:re)?newcommand|providecommand)\*?|DeclareRobustCommand\*?|(?:New|Renew|Provide|Declare)(?:Expandable)?DocumentCommand|[gex]?def|let|futurelet|newtoks|DeclareMathOperator\*?|DeclareTextCommand|DeclareTextSymbol|DeclareTextCommandDefault|newcounter|newlength|newif)\s*\{?\s*\\([A-Za-z@]+)/g
/** a body that may read on in a way readsOn does not see: it ends in an argument (`\\newcommand\\pair[2]{#1#2}`: the call's
 *  last argument, `\\bert` = BERT\\xspace, is the body's last token), it defines or changes a command (`\\renewcommand\\s{#1}`,
 *  `\\let`, `\\global`), or it names an argument past its own arity (a definition inside another's body, whose #1 is that one's) */
const readsOnToo = (body: string, arity: number) => {
  const t = uncommented(body).trimEnd()
  if (/#\d$/.test(t)) return true
  // (latex.ltx's \newcommand, \renewcommand, \providecommand, \DeclareRobustCommand, \…DocumentCommand, \newtoks,
  // \newcounter, \newlength, \setlength, \addtolength, \setcounter, \addtocounter; TeX's \def, \gdef, \edef, \xdef,
  // \let, \global, \futurelet; etoolbox.sty's \csdef and \csgdef)
  if (
    /\\(?:(?:re)?newcommand|providecommand|DeclareRobustCommand|(?:New|Renew|Provide|Declare)(?:Expandable)?DocumentCommand|[gex]?def|let|global|futurelet|csdef|csgdef|newtoks|newcounter|newlength|setlength|addtolength|setcounter|addtocounter)(?![A-Za-z@])/.test(
      t,
    )
  )
    return true
  return [...t.matchAll(/#(\d)/g)].some((m) => Number(m[1]) > arity)
}
/** a body that sets more than a piece of a line: an environment, a paragraph's end, an alignment's row or cell, a list's item,
 *  a page's end. No mark stands beside a call of one in a line, and set in the mark probe's box (marks/marks.ts probeSamples) it is
 *  errors TeX may not get past (the kernel's \\and, `\\end{tabular}\\hskip1em\\begin{tabular}`, made a hundred in one paragraph
 *  and stopped a probe) */
const STRUCTURAL =
  /\\(?:begin|end|par|item|cr|crcr|noalign|hline|tabularnewline|newline|newpage|clearpage)(?![A-Za-z@])|\\\\|(?<!\\)&/
/** \\NewDocumentCommand and its kin, all their arguments mandatory (`m`, `+m`): name, spec, at the body's brace */
const DOCUMENT_COMMAND =
  /\\(?:New|Renew|Provide|Declare)DocumentCommand\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))\s*\{([^{}]*)\}\s*/g
/**
 * Which of a file's definitions stand inside another's body: `defs` each { at, k, e }, its match's start, its body's first
 * character (past its match: k > at) and the index after its body's closing brace (-1 where it has none). Definition d stands
 * inside o's where o.k < d.at < o.e: a body begun before d's match and ending past it. So it is enough to know, of the bodies
 * begun before d's match, the furthest end: d is inside one where that end lies past d.at. The bodies are taken in the order
 * they begin and the definitions in the order they stand, the furthest end kept as both go: n log n of the definitions, where
 * comparing every pair was n² (2610.39068v1 defines 10,613 numbers in one file: 56 million pairs, a second of each opening)
 */
export function definitionsNested(defs: readonly { at: number; k: number; e: number }[]): boolean[] {
  const n = defs.length,
    out: boolean[] = new Array(n).fill(false)
  const byStart = Array.from({ length: n }, (_, i) => i).sort((a, b) => defs[a]!.k - defs[b]!.k)
  const byAt = Array.from({ length: n }, (_, i) => i).sort((a, b) => defs[a]!.at - defs[b]!.at)
  let j = 0,
    furthest = -1
  for (const i of byAt) {
    const at = defs[i]!.at
    for (; j < n && defs[byStart[j]!]!.k < at; j++) if (defs[byStart[j]!]!.e > furthest) furthest = defs[byStart[j]!]!.e
    out[i] = furthest > at
  }
  return out
}
/**
 * The paper's macros that read nothing past their own arguments, as [name, arity] by name: each definition of the name in the
 * package's files one completeMacros reads — \\newcommand, \\renewcommand, \\providecommand, \\DeclareRobustCommand (starred
 * or not, with `[n]` and no optional first argument), \\def\\x#1#2 (\\edef, \\gdef, \\xdef), \\NewDocumentCommand with a spec of
 * mandatory arguments alone —, all of one arity, and none whose body reads on (readsOn: \\@ifnextchar, \\@ifstar, \\futurelet,
 * \\xspace or any command at its end that may take what follows; readsOnToo: an argument at its end, a definition in it), nor
 * one that sets more than a piece of a line (STRUCTURAL: an environment, a paragraph's end, an alignment's cell). A
 * call of such a macro that holds its arguments (marks/marks.ts) reads nothing after it, so a layout mark after it is none
 * of its arguments — what a mark does to the punctuation after it is TeX's to answer (the mark probe). A name defined in any
 * other way (\\let, a delimited \\def, \\DeclareMathOperator) is not one: what it reads is not known
 */
export function completeMacros(files: readonly { file?: string; text: string }[]): [string, number][] {
  const found = new Map<string, number[]>(),
    every = new Map<string, number>()
  const add = (name: string, arity: number) => (found.get(name) ?? found.set(name, []).get(name)!).push(arity)
  // (a \\def's parameters written against each other and its brace: white space after a parameter is a delimiter TeX
  // matches, `\\def\\foo#1 #2{…}` whose first argument runs to a space, and a closing mark after a call of it would be read
  // into that argument; white space after the name is none, TeX skips it)
  const defs =
    /\\(?:((?:re)?newcommand|providecommand|DeclareRobustCommand)\*?\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))\s*(?:\[(\d)\])?|(?:[egx]?def)\s*\\([A-Za-z@]+)\s*((?:#\d)*)(?=\{))/g
  for (const { text: t } of files) {
    const comment = commentsIn(t)
    for (const m of t.matchAll(ANY_DEFINITION))
      if (comment(m.index) < 0 && !inOwnCall(t, m.index, m[1]!)) every.set(m[1]!, (every.get(m[1]!) ?? 0) + 1)
    // (each definition with its body's range: one inside another's body is that macro's doing, made when it is called, not the
    // definition in effect where the paper calls it)
    const here: { name: string; params: number; at: number; k: number; e: number; bracket: boolean }[] = []
    for (const m of t.matchAll(defs)) {
      const name = (m[2] ?? m[3] ?? m[5])!,
        params = m[1] ? Number(m[4] ?? 0) : (m[6]!.match(/#\d/g) ?? []).length
      if (comment(m.index) >= 0 || inOwnCall(t, m.index, name)) continue
      const k = skipSpaces(t, m.index + m[0].length)
      here.push({ name, params, at: m.index, k, e: t[k] === '{' ? matchGroup(t, k) : -1, bracket: t[k] === '[' })
    }
    const inside = definitionsNested(here)
    for (const [i, d] of here.entries()) {
      const nested = inside[i]
      // (an optional first argument: the call looks ahead for its bracket, so it may read what follows)
      if (nested || d.bracket || d.e < 0) {
        add(d.name, -1)
        continue
      }
      const body = t.slice(d.k + 1, d.e - 1)
      add(d.name, readsOn(body) || readsOnToo(body, d.params) || STRUCTURAL.test(uncommented(body)) ? -1 : d.params)
    }
    for (const m of t.matchAll(DOCUMENT_COMMAND)) {
      const name = (m[1] ?? m[2])!,
        spec = m[3]!.trim().split(/\s+/).filter(Boolean)
      if (comment(m.index) >= 0 || inOwnCall(t, m.index, name)) continue
      const k = m.index + m[0].length,
        e = t[k] === '{' ? matchGroup(t, k) : -1
      const body = e < 0 ? '' : t.slice(k + 1, e - 1)
      add(
        name,
        e < 0 ||
          !spec.every((s) => s === 'm' || s === '+m') ||
          readsOn(body) ||
          readsOnToo(body, spec.length) ||
          STRUCTURAL.test(uncommented(body))
          ? -1
          : spec.length,
      )
    }
  }
  const out: [string, number][] = []
  for (const [name, arities] of found)
    if (arities.every((a) => a >= 0 && a === arities[0]) && every.get(name) === arities.length)
      out.push([name, arities[0]!])
  return out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
}
/**
 * The command a macro's body ends in, none of its arguments given there, by name: TeX's reading goes on past the call's
 * own arguments into that command's (`then`, the walker's: the call is walked as that command). 2106.10165's
 * \\newcommand{\\strangechapter}[1]{\\renewcommand{\\thechapter}{#1}\\chapter}, called as
 * \\strangechapter{$\\infty$}{The End of Training}: the chapter's title is the group after the call, which the walk took
 * for a paragraph of its own, and its line probe, written before the unit, came between \\chapter and its title: \\chapter
 * took \\axtlines for the title, and the book of 471 pages stopped TeX. Null where the body ends otherwise, in a
 * declaration that takes no argument (takesNone), or in a command's operand, which TeX does not run (\\string\\section)
 */
function tailOf(body: string) {
  const t = uncommented(body).trimEnd()
  // its tokens: a control word (a star after it with it, as commandAt reads it), a control symbol, a character
  const at: number[] = []
  for (let i = 0; i < t.length; i++) {
    if (/\s/.test(t[i]!)) continue
    at.push(i)
    if (t[i] === '\\') i = commandAt(t, i).end - 1
  }
  const word = (k: number) =>
    at[k] !== undefined && t[at[k]] === '\\' && isLetter(t[at[k] + 1] ?? '') ? commandAt(t, at[k]).name : null
  const n = at.length - 1,
    name = word(n)
  if (!name || takesNone(name)) return null
  // one an operand of the command before it, which TeX does not run: \\string\\section, \\let\\saved\\section,
  // \\let\\saved=\\section, \\def\\section…
  const before = t[at[n - 1] ?? -1] === '=' ? n - 2 : n - 1
  return OPERAND_OF.has(word(n - 1)) || SECOND_OPERAND_OF.has(word(before - 1)) ? null : name
}
/**
 * Whether the control word at s[at] (its backslash) is an operand TeX does not run, by the tokens before it, as tailOf reads a
 * body's last: the token right before it one of OPERAND_OF (`\\string\\url`, `\\noexpand\\url`), or the one before that, past an
 * `=`, one of SECOND_OPERAND_OF (`\\let\\saved\\url`, `\\let\\saved=\\url`). `comment`: the text's comments as a scan that asks
 * in order reads them (commentsIn), carried from one position to the next; one read for this question alone where none is given
 * (CHANGED, round fb3: each question read its line's comments from the line's start)
 */
export function operandAt(s: string, at: number, comment = commentsIn(s)) {
  // (the token ending before `to`: a control word's name, else the character; null at the text's start. White space and comments
  // are passed over as TeX passes them, a comment through its line's end: `\\string% note⏎\\url` is \\string's operand)
  const tokenBefore = (
    to: number,
  ): { name: string; at: number; ch?: undefined } | { name: null; ch: string | undefined; at: number } | null => {
    let k = to
    for (;;) {
      while (k > 0 && /\s/.test(s[k - 1]!)) k--
      const c = k > 0 ? comment(k - 1) : -1
      if (c < 0) break
      k = c
    }
    if (k === 0) return null
    let j = k
    while (j > 0 && isLetter(s[j - 1]!)) j--
    if (j < k && j > 0 && s[j - 1] === '\\') return { name: s.slice(j, k), at: j - 1 }
    return { name: null, ch: s[k - 1], at: k - 1 }
  }
  const one = tokenBefore(at)
  if (!one) return false
  if (one.name && OPERAND_OF.has(one.name)) return true
  // (the name the second operand follows, an `=` between them or none, and the command before that name)
  const named = one.ch === '=' ? tokenBefore(one.at) : one
  const op = named && tokenBefore(named.at)
  return !!op?.name && SECOND_OPERAND_OF.has(op.name)
}
/** the commands whose operand is the token after them (tailOf): it is printed, compared or defined, not run: TeX's primitives
 *  \\string, \\noexpand, \\meaning, \\show, \\let, \\futurelet, \\def, \\gdef, \\edef, \\xdef, \\ifx, \\chardef, \\mathchardef,
 *  \\countdef, \\dimendef, \\skipdef, \\toksdef; latex.ltx's \\newcommand, \\renewcommand, \\providecommand,
 *  \\DeclareRobustCommand */
const OPERAND_OF: NameSet = new Set([
  'string',
  'noexpand',
  'meaning',
  'show',
  'let',
  'futurelet',
  'def',
  'gdef',
  'edef',
  'xdef',
  'ifx',
  'newcommand',
  'renewcommand',
  'providecommand',
  'DeclareRobustCommand',
  'chardef',
  'mathchardef',
  'countdef',
  'dimendef',
  'skipdef',
  'toksdef',
])
/** …and those whose operand is the second token after them, the first a name (\\let\\saved\\section, \\ifx\\a\\section,
 *  \\renewcommand\\saved\\section): TeX's \\let and \\ifx, latex.ltx's \\newcommand, \\renewcommand, \\providecommand,
 *  \\DeclareRobustCommand */
const SECOND_OPERAND_OF: NameSet = new Set([
  'let',
  'ifx',
  'newcommand',
  'renewcommand',
  'providecommand',
  'DeclareRobustCommand',
])
/** a kernel command's count of arguments for the paper read (tex-args.ts kernelArguments): none for a name the paper defines,
 *  whose own definition is its reading */
const countOf = (name: string) => (paper?.own.has(name) ? null : kernelArguments(name))
/**
 * The last command at a body's top level that is no argument of a command before it whose count the kernel's table gives
 * (`counts`): `\\@setfontsize\\large{12pt}{14}` is \\@setfontsize's call, \\large its first argument. Each undelimited argument
 * is a group or a single token, white space before it skipped, as TeX takes it; a parameter standing unbraced among them is as
 * many tokens as the call's argument, which no definition says, and the body is not known to give them all. A command TeX does
 * not run (operandAt: \\string's operand) is no call. Its count (null where none is given) and whether the body gives it all of
 * them; null where the body has no such command, or a control symbol stands after it (`\\\\`, which looks for a star or a
 * bracket). `none`: whether a command is known to take no argument (takesNone, or the judgment tex-args-make.mjs builds the
 * kernel's table by), after which a bracket is the body's own text
 */
function lastCall(t: string, counts: (name: string) => number | null, none: (name: string) => boolean) {
  /** where no closing bracket stands at the body's top level from there to its end (a search that found none): a later
   *  bracket past it finds none either, and is not searched again (`\\left[0,1\\right)` a line was a search per line) */
  let unclosed = t.length + 1
  /** the body's comments, read forward as the commands are (operandAt) */
  const comment = commentsIn(t)
  /** past the brackets that follow `i` (white space before each skipped), each to its closing bracket, a brace group inside it
   *  whole, as TeX delimits an optional argument; `i` itself where none follows, or one runs past the body's end */
  const bracketsAfter = (i: number): number => {
    let at = i
    for (;;) {
      let q = at
      while (q < t.length && /\s/.test(t[q]!)) q++
      if (t[q] !== '[' || q >= unclosed) return at
      let e = -1
      for (let j = q + 1; j < t.length; j++) {
        if (t[j] === '\\') j++
        else if (t[j] === '{') {
          const g = matchGroup(t, j)
          if (g < 0) break
          j = g - 1
        } else if (t[j] === ']') {
          e = j + 1
          break
        }
      }
      if (e < 0) {
        unclosed = q
        return at
      }
      at = e
    }
  }
  let last: { n: number | null; complete: boolean } | null = null
  for (let i = 0; i < t.length; ) {
    if (t[i] === '{') {
      const e = matchGroup(t, i)
      if (e < 0) return null
      i = e
      continue
    }
    if (t[i] !== '\\') {
      i++
      continue
    }
    const { name, end } = commandAt(t, i)
    // (an operand TeX does not run, as tailOf reads one: \\string\\mbox prints \\mbox's name, no call of it)
    const operand = operandAt(t, i, comment)
    i = end
    if (operand) continue
    if (!isLetter(name[0] ?? '')) {
      last = null
      continue
    }
    const n = counts(name)
    // (a command the table does not count: a bracket after it (its optional argument, `\\cite[\\mbox{see}]`) is that command's
    // argument, and a call inside it no call at the body's top level: it says nothing of what the body reads on, and the body
    // that ends in the bracket is judged by readsOn's guard on a trailing bracket. Not after one known to take none: there the
    // bracket is the body's own text (`\\bfseries[\\mbox{ISO}]`), and a call in it read as any other)
    if (n === null && !none(name)) i = bracketsAfter(i)
    let k = 0,
      parameter = false
    for (; n !== null && k < n; k++) {
      while (i < t.length && /\s/.test(t[i]!)) i++
      if (i >= t.length) break
      // (an unbraced parameter is as many tokens as the call's argument has, which the definition does not say: a call that
      // takes one so is not known to have all its operands in the body)
      if (t[i] === '#' && /\d/.test(t[i + 1] ?? '')) {
        parameter = true
        i += 2
        continue
      }
      // (a control word's token is its letters alone, a star after it the next token)
      i =
        t[i] === '{'
          ? matchGroup(t, i)
          : t[i] === '\\'
            ? i + 1 + (/^[A-Za-z@]+/.exec(t.slice(i + 1))?.[0].length || 1)
            : i + 1
      if (i < 0) return null
    }
    last = { n, complete: n !== null && k === n && !parameter }
  }
  return last
}
/** whether a macro body ends where something after a call goes on being read: in a command whose arguments it does not
 *  all give (by the role table), in one the table does not know, after a bracket (\\includegraphics[…]), or with a
 *  look ahead anywhere in it. A last command that takes no argument (takesNone; `kernel`, the judgment
 *  tex-args-make.mjs builds the kernel's part of that table by) ends it; so does a last command of the kernel's whose arguments
 *  the body gives all of (lastCall, by `counts`: the kernel's table's for the paper read, countOf; the counts tex-args-make.mjs
 *  judges, or none, as it builds the table), and one whose arguments run past the body's end reads on */
export function readsOn(body: string, kernel?: (name: string) => boolean, counts = countOf) {
  // (latex.ltx's \@ifnextchar, \@ifstar, \kernel@ifnextchar, \@ifnch, \@testopt, \@protected@testopt, \@dblarg,
  // \IfBooleanTF, \NewDocumentCommand; TeX's \futurelet, \afterassignment, \expandafter, \csname)
  if (
    /\\(?:@ifnextchar|@ifstar|kernel@ifnextchar|@ifnch|@testopt|@protected@testopt|@dblarg|futurelet|afterassignment|expandafter|csname|IfBooleanTF|NewDocumentCommand)(?![A-Za-z@])/.test(
      body,
    )
  )
    return true
  const t = texTrimEnd(uncommented(body))
  const call = lastCall(t, counts, kernel ?? takesNone)
  if (call?.n != null) return !call.complete
  // (a body that ends in a control word may read on, but where the reader's own table says that word takes nothing: given, the
  // kernel's table as tex-args-make.mjs builds it, whose bodies end in the kernel's own commands and registers)
  const tail = kernel ? /(?<!\\)\\([A-Za-z@]+)$/.exec(t) : null
  if (!t || (!(tail && kernel!(tail[1]!)) && /\\[A-Za-z@]+\*?$|\]$|#\d$|\\$/.test(t))) return !!t && !/^[^\\]*$/.test(t)
  // the last command at the body's top level, and whether the text goes on after its arguments
  let last = -1,
    depth = 0
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '\\') {
      if (depth === 0 && isLetter(t[i + 1] ?? '')) last = i
      i++
      continue
    }
    if (t[i] === '{') depth++
    else if (t[i] === '}') depth--
  }
  if (last < 0) return false
  const { name, end } = commandAt(t, last)
  if ((kernel ?? takesNone)(name)) return false
  const params = paperParams(name, paper)
  if (!params) return !/[^\s{}]/.test(t.slice(argsAfter(t, end).end))
  const r = readArgs(t, end, params)
  return !r.complete
}
/** a paper macro's arguments at a call, as TeX takes them: its optional one when given, then each required one a brace
 *  group or a single token; null when the call runs past `to` */
/** the pieces the walk reads a macro's body as, with `args` in place of its parameters (none: each parameter empty), in a
 *  walk of its own that changes nothing of the paper's: null where the body ends or starts a unit */
/** how many macro expansions may nest: past it the call is one placeholder */
const EXPANSION_DEPTH = 3
function bodyPieces(macro: Macro, args: readonly string[] | null, file: WalkFile, ctx: Ctx) {
  // (each part in the engine's text by its own file's encoding: the body by the file that defines it, the arguments by the
  // caller's, so that a Latin-1 macros.tex's letter is not read as UTF-8 under a UTF-8 main file; walked as no file's)
  const body = asEngineText(macro.defFile, macro.def).replace(/#(\d)/g, (m: string, n: string) =>
    args?.[Number(n) - 1] === undefined ? '' : asEngineText(file, args[Number(n) - 1]!),
  )
  const units: SourceUnit<null>[] = [],
    b = new Builder(null, units, body, ctx.bodies, null)
  walk(body, 0, body.length, b, {
    ...ctx,
    called: null,
    fits: [],
    skipped: {},
    ended: false,
    visit: () => {},
    visitFront: () => {},
  })
  return units.length ? null : (b.cur?.pieces ?? [])
}
/** whether a macro's body sets words of its own beside what its parameters hold: a word outside every group, command and
 *  formula of it (Notebook~#1; \\textbf{#1}, \\textcolor{red}{#1}, #1\\xspace and \\rowcolor{gray!8}\\multicolumn{6}{…}{#1}
 *  hold none: the first two stay the pair they were, the last two are one placeholder at the pair site, where besideProse
 *  finds a command its tables cannot tell, PDF-READER §18.129) */
function setsWords(macro: Macro) {
  if (macro.words === undefined) {
    // (a formula's letters are no words, in any of the forms the walk reads one: $…$, $$…$$, \\(…\\), \\[…\\], a math environment)
    let t =
      typeof macro.def === 'string'
        ? uncommented(macro.def)
            .replace(/\\begin\s*\{\s*([A-Za-z]+\*?)\s*\}[\s\S]*?\\end\s*\{\s*\1\s*\}/g, (m: string, env: string) =>
              MATH_ENVS.test(env) ? ' ' : m,
            )
            .replace(/\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\$\$[\s\S]*?\$\$|\$[^$]*\$/g, ' ')
        : ''
    // (the innermost groups out, a level a pass: at most 20 levels, a count of passes; unmeasured. A word in a group 21 deep:
    // packages/engine/tests/front/source-bounds.test.ts)
    for (let n = 0; n < 20 && /\{[^{}]*\}/.test(t); n++) t = t.replace(/\{[^{}]*\}/g, ' ')
    // (an optional argument's brackets, a box's [c][14.5pt], and a dimension after a command, \\rowcolor{gray!8}[0pt], are no words)
    // (a dimension in TeX's units of measure: pt, em, ex, cm, mm, in, bp, sp, pc, dd, cc, mu)
    t = t
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/[-+]?(?:\d+\.?\d*|\.\d+)\s*(?:pt|em|ex|cm|mm|in|bp|sp|pc|dd|cc|mu)\b/g, ' ')
    macro.words = /\p{L}{2}/u.test(t.replace(/\\(?:[A-Za-z@]+|.)/g, ' ').replace(/#\d/g, ' '))
  }
  return macro.words
}
/** a call's expansion as plain text (the call's arguments' sources, `args`, put in its body), in Unicode: text pieces, an
 *  accent's letter, and a tie or a control space as a space; null where it holds anything else (a command, a group, math) */
function expandedText(macro: Macro, args: readonly string[] | null, file: WalkFile, ctx: Ctx) {
  const pieces = bodyPieces(macro, args, file, ctx)
  if (!pieces?.length) return null
  let out = ''
  for (const p of pieces) {
    if (p.t === 'text') out += UTF8_LAX.decode(latin1Bytes(p.s))
    else if (p.t === 'ph' && /^(?:~|\\ )$/.test(p.src)) out += ' '
    else return null
  }
  // (an address in it is the paper's, kept as it is (keepAddresses): the call one placeholder, never a text keepAddresses
  // would cut while each part kept the whole call for its source)
  return /\p{L}/u.test(out) && !HAS_EMAIL.test(out) ? out : null
}
function macroArgs(s: string, i: number, macro: { params: number; opt: boolean }, to: number) {
  const reqs: { start: number; end: number; group: boolean }[] = []
  let k = i
  if (macro.opt) {
    const k0 = skipSpaces(s, k)
    if (s[k0] === '[') {
      const e0 = matchGroup(s, k0, '[', ']')
      if (e0 < 0 || e0 > to) return null
      k = e0
    }
  }
  while (reqs.length < macro.params - (macro.opt ? 1 : 0)) {
    const k0 = skipSpaces(s, k)
    const e0 = s[k0] === '{' ? matchGroup(s, k0) : s[k0] === '\\' ? commandAt(s, k0).end : k0 + 1
    if (e0 < 0 || e0 > to || k0 >= to || s[k0] === '}') return null
    reqs.push({ start: k0, end: e0, group: s[k0] === '{' })
    k = e0
  }
  return { reqs, end: k }
}
/**
 * Where the display a paper's macro sets around one of its arguments ends in a call's source: the end of that argument's text, where
 * the macro's body (`body`, the reader's own bodies, macroBodies) holds a display environment (displayEnv, the paper's own,
 * Ctx.displayEnvs) whose content ends with that parameter, nothing after it but white space and the closing braces of the groups it
 * stands in (`\\newcommand{\\al}[1]{\\begin{align}{#1}\\end{align}}`: TeX reads the argument last in the display, so its end is the
 * display's, as `\\end{align}` is a spelled one's); null for any other body (one whose display ends with text of its own, one that
 * sets none), and for an argument the call does not give (`call.reqs` holds its required ones, after an optional first)
 */
function displayArgEnd(
  body: string | undefined,
  macro: { opt: boolean },
  call: { reqs: readonly { start: number; end: number; group: boolean }[] },
  ctx: Pick<Ctx, 'displayEnvs'>,
): number | null {
  if (!body) return null
  for (const m of body.matchAll(/\\begin\s*\{([^{}]+)\}/g)) {
    const env = m[1]!.trim()
    if (!displayEnv(env) && !ctx.displayEnvs.has(env)) continue
    const from = m.index + m[0].length,
      [contentEnd] = endOfEnv(body, from, env)
    const k = /#([1-9])[\s}]*$/.exec(body.slice(from, contentEnd))
    const arg = k ? call.reqs[Number(k[1]) - 1 - (macro.opt ? 1 : 0)] : undefined
    return arg ? (arg.group ? arg.end - 1 : arg.end) : null
  }
  return null
}
/** what a paragraph cannot hold: a paragraph break, an item, a heading, a caption, or an environment other than math: TeX's
 *  \\par, latex.ltx's \\item, \\caption and \\begin, article.cls's and book.cls's sectioning commands */
const BLOCK =
  /\n[ \t]*\n|\\(?:par|item|part|chapter|(?:sub)*section|(?:sub)?paragraph|caption)(?![A-Za-z@])|\\begin\s*\{([^}]+)\}/g
const holdsBlock = (text: string) => [...text.matchAll(BLOCK)].some((m) => !m[1] || !MATH_ENVS.test(m[1].trim()))
/** whether position `i` of `s` stands inside a cell of the table the walk reads (Builder.cells), not at the end of the grid's
 *  row: a `\\` there ends a line of a box the cell holds (a \\makecell's, a \\shortstack's, a nested one-column tabular's), a
 *  forced break of the cell's text, not the cell. A table cell's alone: an author block's tabular is cut at its rows */
function inGridCell(b: Builder, s: string, i: number): boolean {
  return b.kind === 'cell' && b.cells?.s === s && b.cells.grid.some((c) => c.start <= i && i < c.end)
}
/** where a table environment's own arguments end, as the walk reads them: as its declaration gives them, else by its form
 *  (tabularx's, tabular*'s and tabulary's {width}[pos]{spec}, else [pos]{spec}) */
function tableArgsEnd(
  s: string,
  afterBegin: number,
  bodyEnd: number,
  env: string,
  ctx: { readonly ownEnvs: ReadonlySet<string> },
): number {
  const tp = ctx.ownEnvs.has(env) ? null : environmentParams(env, paper?.bindings ?? null),
    tr = tp && readArgs(s, afterBegin, tp, bodyEnd)
  return tr?.complete
    ? tr.end
    : argsOfForm(s, afterBegin, env.startsWith('tabularx') || env === 'tabular*' || env === 'tabulary' ? '{[{' : '[{')
        .end
}
/** whether a macro's body sets its prose parameter inside an environment of its own, not math (a minipage's paragraph, a
 *  tabular's cells, a tcolorbox, a centred list): TeX sets that environment's content apart from the text around the call, as
 *  the walk reads the same environment written in place (every environment but math ends the text before it), so the call's
 *  argument is a block of its own. The environment's own arguments are not its content (environmentParams, as paramUse reads
 *  them). Walked as a pair inside the paragraph, 2610.37818v1's five \\fdpanel{width}{image}{label} calls, each a minipage,
 *  made one paragraph of five boxes' labels. `prose`: the parameter asked of (one of a macro's `proses`) */
function proseInEnvironment(macro: Macro, prose = macro.prose): boolean {
  if (prose === undefined) return false
  const def = uncommented(macro.def),
    param = new RegExp(`#${prose}(?!\\d)`)
  for (const m of def.matchAll(/\\begin\s*\{([^}]+)\}/g)) {
    const env = m[1]!.trim()
    if (MATH_ENVS.test(env)) continue
    const at = m.index + m[0].length,
      ep = environmentParams(env, paper?.bindings ?? null),
      r = ep && readArgs(def, at, ep)
    if (param.test(def.slice(r?.complete ? r.end : at, endOfEnv(def, at, env)[0]))) return true
  }
  return false
}

// ---------------------------------------------------------------- a paper's macro that stands for an environment's boundary
/** the meaning a paper's macro has where it is in force, read in TeX's order (preambleMeanings, the walk's noteDefinition): its
 *  parameters as \\newcommand or \\def declares them (an optional first, `dflt` its default; `delim`, a \\def's parameter text
 *  where a token delimits an argument), its body; 'unsure' where the reading cannot tell what TeX holds there (an \\edef, a
 *  definition inside a group or an environment, one in a conditional's branch TeX may skip, a \\let of a meaning not read).
 *  `writes`: whether the body writes \\begin or \\end; `calls`, the commands it calls first and last ('' for none) */
type Meaning = ReturnType<typeof meaningOf> | 'unsure'
function meaningOf(params: number, opt: boolean, dflt: string, delim: string | null, body: string) {
  const t = texUncommented(body).trim(),
    calls = [wordAt(t, 0)?.name ?? '', /\\([A-Za-z@]+)$/.exec(t)?.[1] ?? '']
  return { params, opt, dflt, delim, body, writes: /\\(?:begin|end)(?![A-Za-z@])/.test(t), calls }
}
const writes = (m: Meaning | undefined) => typeof m === 'object' && m.writes
const callsOf = (m: Meaning | undefined) => (typeof m === 'object' ? m.calls : [])
/** the paper's macros in force (undefined where none is any more), and which of them may stand for a boundary, an answer kept until
 *  the meaning of a name it was read through changes */
class Meanings extends Map<string, Meaning | undefined> {
  /** how many write \\begin or \\end themselves */
  writers = 0
  /** the names answered (mayStand; undefined where no longer known, the name left in: V8 looks a name up through every place it
   *  was taken out of), and by name those answered through its answer */
  private stand = new Map<string, boolean | undefined>()
  private callers = new Map<string, Set<string>>()
  /** a meaning put in force or taken back: the answers read through it, the name's and in turn its callers', are no longer known */
  override set(name: string, to: Meaning | undefined) {
    const was = this.get(name)
    this.writers += Number(writes(to)) - Number(writes(was))
    // (a meaning not read and none at all read alike)
    const stale = new Set(typeof was === 'object' || typeof to === 'object' ? [name] : [])
    for (const n of stale) {
      if (this.stand.has(n)) this.stand.set(n, undefined)
      for (const c of this.callers.get(n) ?? []) if (callsOf(this.get(c)).includes(n)) stale.add(c)
      this.callers.get(n)?.clear()
    }
    return super.set(name, to)
  }
  /** whether `name` may stand for a boundary: a body that writes \\begin or \\end, or calls such a macro first or last. Every name
   *  the answer is read through is answered with it, so that none is read again */
  mayStand(name: string): boolean {
    const known = this.stand.get(name)
    if (known !== undefined) return known
    const reached = new Set([name]),
      may: string[] = []
    for (const n of reached) {
      const m = this.get(n)
      for (const c of callsOf(m)) {
        if (!this.callers.get(c)?.add(n)) this.callers.set(c, new Set([n]))
        if (this.stand.get(c) === undefined) reached.add(c)
      }
      this.stand.set(n, writes(m) || callsOf(m).some((c) => this.stand.get(c)))
      if (this.stand.get(n)) may.push(n)
    }
    for (const c of may)
      for (const n of this.callers.get(c) ?? []) {
        if (!this.stand.get(n)) may.push(n)
        this.stand.set(n, true)
      }
    return this.stand.get(name)!
  }
}
/** what a definition makes: a name, how LaTeX defines it (`new` refuses a name in force, `provide` leaves it, `set` replaces it),
 *  and its meaning, or the name a \\let copies the meaning of */
type Made = { name: string; how: 'new' | 'provide' | 'set'; meaning: Meaning | { let: string } }
/**
 * A call of the paper's macro as the boundary of an environment it stands for (boundaryAt): `begin` opens `env` (`rest`, what the
 * body sets after its \\begin{env}, inside the environment), `end` closes it, `whole` sets a display whole around an argument TeX
 * delimits by a token (`\\def\\bal#1\\eal{\\begin{align}#1\\end{align}}`, `close` where that argument ends in the source); `end`
 * where the call ends
 */
type Boundary = { side: 'begin' | 'end' | 'whole'; env: string; end: number; rest: string; close: number }
/** the commands whose definitions the boundary reading follows: TeX's \\def family and \\let, LaTeX's definers (DEFINERS:
 *  \\newcommand's family, \\newenvironment's, xparse's, which definitionAt reads as it can) */
const definesMeaning = (name: string) => DEF_PRIMITIVES.has(name) || name === 'let' || DEFINERS.test(name)
/** a control word's name at s[k] (letters and @), or null */
const wordAt = (s: string, k: number) => {
  if (s[k] !== '\\') return null
  const c = commandAt(s, k)
  return /^[A-Za-z@]+$/.test(c.name) ? c : null
}
/** an optional group at s[k] (past white space): its content and end, or null */
function bracketAt(s: string, k: number) {
  const k0 = skipSpaces(s, k)
  if (s[k0] !== '[') return null
  const e = matchGroup(s, k0, '[', ']')
  return e < 0 ? null : { text: s.slice(k0 + 1, e - 1), end: e }
}
/**
 * What the definition whose command `name` ends at s[end] makes (Made), as TeX reads it: \\newcommand's family by its name, its
 * `[n]` and `[default]`, its body; \\def's by its parameter text (delimited where it holds more than `#n`s) and its body, an
 * \\edef or \\xdef 'unsure' (its body expanded where it stands); \\let a copy of the meaning in force of the name it names;
 * \\newenvironment the environment's begin part, `\\name`, and its end part, `\\endname`. None where the form is not read whole
 */
function definitionAt(s: string, name: string, end: number): Made[] {
  if (name === 'let') {
    const a = wordAt(s, skipSpaces(s, end))
    if (!a) return []
    let k = skipSpaces(s, a.end)
    if (s[k] === '=') k = skipSpaces(s, k + 1)
    const c = wordAt(s, k)
    return [{ name: a.name, how: 'set', meaning: c ? { let: c.name } : 'unsure' }]
  }
  const how = name.startsWith('new') ? 'new' : name.startsWith('provide') ? 'provide' : 'set'
  // (xparse's definers, whose argument specifications this reading does not take apart: the names they define read 'unsure',
  // an older meaning no longer in force)
  if (/Document(?:Command|Environment)$/.test(name)) {
    const k = skipSpaces(s, end),
      e = s[k] === '{' ? matchGroup(s, k) : -1
    const w = e > 0 ? (wordAt(s, skipSpaces(s, k + 1))?.name ?? s.slice(k + 1, e - 1).trim()) : wordAt(s, k)?.name
    if (!w || !/^[A-Za-z@]+$/.test(w)) return []
    const names = name.endsWith('Environment') ? [w, `end${w}`] : [w]
    return names.map((n): Made => ({ name: n, how: 'set', meaning: 'unsure' }))
  }
  if (name.endsWith('environment')) {
    let k = skipSpaces(s, end)
    if (s[k] === '*') k = skipSpaces(s, k + 1)
    const e = s[k] === '{' ? matchGroup(s, k) : -1
    if (e < 0) return []
    const env = s.slice(k + 1, e - 1).trim(),
      n = bracketAt(s, e),
      d = n && bracketAt(s, n.end)
    const k1 = skipSpaces(s, d?.end ?? n?.end ?? e),
      e1 = s[k1] === '{' ? matchGroup(s, k1) : -1,
      k2 = e1 > 0 ? skipSpaces(s, e1) : -1,
      e2 = s[k2] === '{' ? matchGroup(s, k2) : -1
    if (!/^[A-Za-z@]+$/.test(env) || e2 < 0 || (n && !/^\s*\d\s*$/.test(n.text))) return []
    const begin = meaningOf(n ? Number(n.text) : 0, !!d, d?.text ?? '', null, s.slice(k1 + 1, e1 - 1))
    return [
      { name: env, how, meaning: begin },
      { name: `end${env}`, how, meaning: meaningOf(0, false, '', null, s.slice(k2 + 1, e2 - 1)) },
    ]
  }
  if (DEF_PRIMITIVES.has(name)) {
    const c = wordAt(s, skipSpaces(s, end))
    if (!c) return []
    let k = c.end
    while (k < s.length && s[k] !== '{' && s[k] !== '%') k++
    const e = s[k] === '{' ? matchGroup(s, k) : -1
    if (e < 0) return []
    if (name === 'edef' || name === 'xdef') return [{ name: c.name, how, meaning: 'unsure' }]
    const text = s.slice(c.end, k),
      params = (text.match(/#[1-9]/g) ?? []).length
    const delim = /^\s*(?:#[1-9]\s*)*$/.test(text) ? null : texTrimEnd(text.trimStart())
    return [{ name: c.name, how, meaning: meaningOf(params, false, '', delim, s.slice(k + 1, e - 1)) }]
  }
  let k = skipSpaces(s, end)
  if (s[k] === '*') k = skipSpaces(s, k + 1)
  let c: { name: string; end: number } | null = null
  if (s[k] === '{') {
    const e = matchGroup(s, k),
      w = e > 0 ? wordAt(s, skipSpaces(s, k + 1)) : null
    if (w && skipSpaces(s, w.end) === e - 1) c = { name: w.name, end: e }
  } else c = wordAt(s, k)
  if (!c) return []
  const n = bracketAt(s, c.end),
    d = n && bracketAt(s, n.end),
    k1 = skipSpaces(s, d?.end ?? n?.end ?? c.end),
    e1 = s[k1] === '{' ? matchGroup(s, k1) : -1
  if (e1 < 0 || (n && !/^\s*\d\s*$/.test(n.text))) return []
  const meaning = meaningOf(n ? Number(n.text) : 0, !!d, d?.text ?? '', null, s.slice(k1 + 1, e1 - 1))
  return [{ name: c.name, how, meaning }]
}
/**
 * The definitions of a file TeX acts on where they stand (texCommands: none in a definition's body, a skipped branch, a comment),
 * by where each starts: what each makes (definitionAt), and whether it is local, which TeX undoes at a group's or an
 * environment's end, or unsure, in a conditional whose branch the source cannot tell (texCommands' `sure`): either read 'unsure'.
 * `end`, `braces` and `envs`: readScopes'
 */
type MeaningEvent = { at: number; made: Made[]; local: boolean; end: number; braces: number; envs: number }
function meaningEvents(s: string, commands: readonly TexCommand[]): Map<number, MeaningEvent> {
  const out = new Map<number, MeaningEvent>()
  let envs = 0
  for (const c of commands) {
    if (c.inDef) continue
    if ((c.name === 'begin' || c.name === 'end') && c.env !== undefined) {
      if (c.env !== 'document') envs = Math.max(0, envs + (c.name === 'begin' ? 1 : -1))
      continue
    }
    if (!definesMeaning(c.name)) continue
    const made = definitionAt(s, c.name, c.end)
    if (made.length)
      out.set(c.at, { at: c.at, made, local: c.depth > 0 || envs > 0 || !c.sure, end: 0, braces: 0, envs: 0 })
  }
  return out
}
/** where the scope each of a text's definitions stands in ends (`end`, or past the text), where TeX undoes what it made: a brace
 *  closes a group opened before it, or an \\end an environment begun before it (a comment's and an escaped brace none), `braces`
 *  and `envs` what was opened less what was closed by there. Read from the last definition back: a scope's reading that comes to
 *  a later definition goes on where that one's scope ended, so that no character is read again for each definition before it */
function readScopes(s: string, events: Map<number, MeaningEvent>) {
  for (const e of [...events.values()].reverse())
    for (e.end = e.at; e.end < s.length; e.end++) {
      const c = s[e.end],
        inner = c === '\\' && e.end > e.at ? events.get(e.end) : undefined
      if (inner) {
        e.braces += inner.braces
        e.envs += inner.envs
        e.end = inner.end
      } else if (c === '\\') {
        const w = /^\\(begin|end)(?![A-Za-z@])/.exec(s.slice(e.end, e.end + 6))
        if (w) e.envs += w[1] === 'begin' ? 1 : -1
      } else if (c === '%') e.end = skipComment(s, e.end)
      else if (c === '{') e.braces++
      else if (c === '}') e.braces--
      if (e.braces < 0 || e.envs < 0) break
      if (s[e.end] === '\\') e.end++
    }
}
/** a definition's meanings put in force where TeX reads it (`meanings`, by name); a local or unsure one leaves its names 'unsure' */
function applyMade(meanings: Meanings, made: readonly Made[], local: boolean) {
  for (const d of made) {
    if (local) meanings.set(d.name, 'unsure')
    else if (d.how === 'set' || meanings.get(d.name) === undefined)
      meanings.set(
        d.name,
        typeof d.meaning === 'object' && 'let' in d.meaning ? (meanings.get(d.meaning.let) ?? 'unsure') : d.meaning,
      )
  }
}
/**
 * The meanings in force where the document's body begins: the main file's preamble read in TeX's order, each of the package's own
 * files it loads (\\documentclass, \\LoadClass, \\usepackage, \\RequirePackage, \\input, \\include) read whole where it is loaded,
 * a class or a package once, as LaTeX loads it, a file it inputs each time
 * (`read`, the project's reading of a name). A file loaded otherwise, or one the body inputs, is read where the walk meets it
 */
function preambleMeanings(
  main: { rel: string; text: string },
  body: number,
  read: (rel: string) => { rel: string; text: string } | null,
  ctx: Ctx,
): Meanings {
  // (a package or a class LaTeX loads once; a file \\input or \\include reads, TeX reads each time, but never inside its own reading)
  const meanings = new Meanings(),
    loaded = new Set([main.rel]),
    reading = new Set([main.rel])
  const run = (t: string, to: number) => {
    const events = eventsOf(t, ctx).byAt
    for (const c of texCommands(t, { ...ctx, to })) {
      const e = events.get(c.at)
      if (e) applyMade(meanings, e.made, e.local)
      if (c.inDef || !c.sure || c.depth > 0) continue
      const ext =
        c.name === 'documentclass' || c.name === 'LoadClass'
          ? '.cls'
          : c.name === 'usepackage' || c.name === 'RequirePackage'
            ? '.sty'
            : c.name === 'input' || c.name === 'include'
              ? ''
              : null
      if (ext === null) continue
      const arg = argsAfter(t, c.end, 2).args.find((a) => a.kind === 'req')
      if (!arg) continue
      for (const n of t.slice(arg.start + 1, arg.end - 1).split(ext ? ',' : '\0')) {
        const f = n.trim() && !NAME_MACRO.test(n) ? read(`${n.trim()}${ext}`) : null
        if (!f || reading.has(f.rel) || (ext && loaded.has(f.rel))) continue
        loaded.add(f.rel)
        reading.add(f.rel)
        run(f.text, f.text.length)
        reading.delete(f.rel)
      }
    }
  }
  run(main.text, body < 0 ? main.text.length : body)
  return meanings
}
/** a body with each parameter `#n` given the call's argument (`args`, by number), `##` a `#` */
const substituted = (body: string, args: readonly string[]) =>
  body.replace(/##|#([1-9])/g, (_m: string, n: string | undefined) => (n ? (args[Number(n)] ?? '') : '#'))
/**
 * A call's arguments as TeX takes them for a meaning (`m`) at s[at] (past the name), within `to`: an optional first (its default
 * where the call writes none), each undelimited one a group or a token past white space, each delimited one (a \\def's parameter
 * text) the shortest text up to its delimiter outside every group and comment, a delimiter of control words and characters with
 * no space; with `close` where the last delimiter begins, and `end` the call's. Null where the call is not read whole
 */
function meaningCall(s: string, at: number, m: Exclude<Meaning, 'unsure'>, to: number) {
  const args: string[] = []
  let k = at,
    close = at
  if (!m.delim) {
    let p = 1
    if (m.opt) {
      const o = bracketAt(s, k)
      args[1] = o ? o.text : m.dflt
      if (o) k = o.end
      p = 2
    }
    for (; p <= m.params; p++) {
      const k0 = skipSpaces(s, k)
      if (k0 >= to || s[k0] === '}') return null
      const e0 = s[k0] === '{' ? matchGroup(s, k0) : s[k0] === '\\' ? commandAt(s, k0).end : k0 + 1
      if (e0 < 0 || e0 > to) return null
      args[p] = s[k0] === '{' ? s.slice(k0 + 1, e0 - 1) : s.slice(k0, e0)
      k = e0
    }
    return { args, end: k, close: k }
  }
  // (the parameter text in its parts: a parameter, or a delimiter after it)
  const parts = m.delim.split(/(#[1-9])/).filter((x) => x !== '')
  if (parts.some((x) => !x.startsWith('#') && /\s/.test(x))) return null
  for (let j = 0; j < parts.length; j++) {
    const x = parts[j]!
    if (!x.startsWith('#')) {
      if (!s.startsWith(x, k) || (/[A-Za-z@]$/.test(x) && /[A-Za-z@]/.test(s[k + x.length] ?? ''))) return null
      k += x.length
      continue
    }
    const delim = parts[j + 1]?.startsWith('#') === false ? parts[j + 1]! : null
    if (!delim) {
      const k0 = skipSpaces(s, k)
      if (k0 >= to || s[k0] === '}') return null
      const e0 = s[k0] === '{' ? matchGroup(s, k0) : s[k0] === '\\' ? commandAt(s, k0).end : k0 + 1
      if (e0 < 0 || e0 > to) return null
      args[Number(x[1])] = s[k0] === '{' ? s.slice(k0 + 1, e0 - 1) : s.slice(k0, e0)
      k = e0
      continue
    }
    // (the shortest text, its braces balanced, that the delimiter follows)
    let q = k,
      depth = 0
    for (; q < to; q++) {
      const ch = s[q]
      if (
        depth === 0 &&
        s.startsWith(delim, q) &&
        !(/[A-Za-z@]$/.test(delim) && /[A-Za-z@]/.test(s[q + delim.length] ?? ''))
      )
        break
      // (a comment's text TeX never reads; a command whole, its name no delimiter's part)
      if (ch === '%') {
        q = skipComment(s, q)
        continue
      }
      if (ch === '\\') {
        q = commandAt(s, q).end - 1
        continue
      }
      if (ch === '{') depth++
      else if (ch === '}' && --depth < 0) return null
    }
    if (q >= to) return null
    args[Number(x[1])] = s.slice(k, q)
    close = q
    k = q + delim.length
    j++
  }
  return { args, end: k, close }
}
/** whether the control word at t[at] is one TeX executes there, not an operand of the command before it (`\\string\\end`,
 *  `\\let\\x\\ethm`: OPERAND_OF, SECOND_OPERAND_OF) */
function executedAt(t: string, at: number) {
  const before = t.slice(Math.max(0, at - 80), at),
    one = /\\([A-Za-z@]+)\s*=?\s*$/.exec(before),
    two = /\\([A-Za-z@]+)\s*\\[A-Za-z@]+\s*=?\s*$/.exec(before)
  return !(one && OPERAND_OF.has(one[1]!)) && !(two && SECOND_OPERAND_OF.has(two[1]!))
}
/**
 * Whether a body, its parameters given, stands for an environment's boundary, read from what TeX does with it and never from a
 * name: its first token `\\begin{env}` with the body leaving `env` open (`begin`, `rest` what follows inside it), or with
 * `env` closed at the body's end, a display (`whole`, the call's argument in it); its last token `\\end{env}` with no
 * `\\begin{env}` before it (`end`); either through a call of another of the paper's macros in force whose arguments the body
 * holds (its first token, or its last, a macro of no argument). A look-alike (`\\begin` in a string, a conditional's branch, an
 * argument another command takes) begins with another token and is none (null); undefined where the reading cannot tell
 */
function bodyBoundary(
  body: string,
  ctx: Pick<Ctx, 'meanings' | 'displayEnvs'> & Partial<Pick<Ctx, 'envMacros'>>,
  depth = 0,
): Omit<Boundary, 'end' | 'close'> | null | undefined {
  const t = texUncommented(body).trim()
  const open = /^\\begin\s*\{([^{}]+)\}/.exec(t)
  if (open) {
    const env = open[1]!.trim(),
      after = open[0].length,
      [closeAt, past] = endOfEnv(t, after, env)
    if (closeAt >= t.length) {
      // (closed in the body by a paper's macro TeX executes there: the body sets the environment whole, no boundary)
      const rest = t.slice(after)
      // (a macro whose body may stand for a boundary, Meanings; one read unsure that the old reading reads as an end)
      for (const w of rest.matchAll(/\\([A-Za-z@]+)/g)) {
        const m = ctx.meanings?.get(w[1]!)
        if (m === 'unsure' && ctx.envMacros?.get(w[1]!)?.side === 'end') return undefined
        if (!m || m === 'unsure' || !ctx.meanings!.mayStand(w[1]!) || !executedAt(rest, w.index)) continue
        const b = depth < EXPANSION_DEPTH && !m.params && !m.delim ? bodyBoundary(m.body, ctx, depth + 1) : undefined
        if (b === undefined) return undefined
        if (b?.side === 'end' && b.env === env) return null
      }
      return { side: 'begin', env, rest }
    }
    return past === t.length && (displayEnv(env) || ctx.displayEnvs.has(env)) ? { side: 'whole', env, rest: '' } : null
  }
  const shut = /\\end\s*\{([^{}]+)\}$/.exec(t)
  if (shut) {
    const env = shut[1]!.trim()
    if (!executedAt(t, shut.index)) return null
    if (!textBeforeEnd(t.slice(0, shut.index), env, ctx)) return undefined
    return new RegExp(String.raw`\\begin\s*\{\s*${env.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\s*\}`).test(
      t.slice(0, shut.index),
    )
      ? null
      : { side: 'end', env, rest: '' }
  }
  if (depth >= EXPANSION_DEPTH) return undefined
  // (through another of the paper's macros: its call first, its arguments in the body; or last, of no argument)
  const first = wordAt(t, 0),
    inner = first && ctx.meanings?.get(first.name)
  if (inner === 'unsure') return undefined
  if (inner) {
    const call = meaningCall(t, first.end, inner, t.length)
    if (!call) return undefined
    const b = bodyBoundary(substituted(inner.body, call.args), ctx, depth + 1)
    if (b?.side === 'begin') return { ...b, rest: b.rest + t.slice(call.end) }
    if (b?.side === 'end' && !t.slice(call.end).trim()) return b
    return b === undefined ? undefined : null
  }
  const last = /\\([A-Za-z@]+)$/.exec(t),
    tail = last && ctx.meanings?.get(last[1]!)
  if (tail === 'unsure') return undefined
  if (tail && !tail.params && !tail.delim && executedAt(t, last!.index)) {
    const b = bodyBoundary(tail.body, ctx, depth + 1)
    if (
      b?.side === 'end' &&
      !new RegExp(String.raw`\\begin\s*\{\s*${b.env.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\s*\}`).test(t)
    )
      return textBeforeEnd(t.slice(0, last!.index), b.env, ctx) ? b : undefined
    return b === undefined ? undefined : null
  }
  return null
}
/** whether what a closing body sets before its \\end{env} (`before`) may go with the boundary: no character of text (any outside a
 *  control sequence, a group's braces and white space: `\\qed`, `\\nonumber`), or a math environment's, whose characters are its
 *  formula's, inside its placeholder. Prose before another environment's end is that environment's last text, which a boundary
 *  would lose (`\\newcommand{\\finishquote}[1]{#1\\end{quote}}`): the call is read as before */
const textBeforeEnd = (before: string, env: string, ctx: Pick<Ctx, 'displayEnvs'>) =>
  !setsCharacters(before) || MATH_ENVS.test(env) || ctx.displayEnvs.has(env)
/** whether tokens set characters of text: any character but a brace's and white space, past every call the role table proves
 *  sets no letters with its arguments (arg-roles.ts textless: `\\vspace{1ex}`, `\\label{thm:main}`) and every other control
 *  sequence's own name (`\\qed`; `\\textbf{X}` sets X) */
function setsCharacters(t: string): boolean {
  let rest = ''
  for (let k = 0; k < t.length; ) {
    if (t[k] !== '\\') {
      rest += t[k++]
      continue
    }
    const c = commandAt(t, k)
    let e = c.end
    for (let k0 = skipSpaces(t, e); t[k0] === '{' || t[k0] === '['; k0 = skipSpaces(t, e)) {
      const g = t[k0] === '{' ? matchGroup(t, k0) : matchGroup(t, k0, '[', ']')
      if (g < 0) break
      e = g
    }
    k = /^[A-Za-z@]/.test(c.name) && textless(t.slice(k, e)) ? e : c.end
  }
  return /[^\s{}]/.test(rest)
}
/**
 * A call at s[i] of the paper's macro `name` (its name ending at `end`) as the boundary it stands for, by its meaning in force
 * there (Ctx.meanings) and its arguments as TeX takes them (meaningCall): a Boundary; null where it stands for none; undefined
 * where the reading cannot tell (no meaning read, an unsure one, a call not whole), which leaves the call as it was read before
 */
function boundaryAt(s: string, end: number, name: string, to: number, ctx: Ctx): Boundary | null | undefined {
  const m = ctx.meanings?.get(name)
  if (m === undefined || m === 'unsure') return undefined
  const call = meaningCall(s, end, m, to)
  if (!call) return undefined
  const b = bodyBoundary(substituted(m.body, call.args), ctx)
  if (!b) return b
  // (a display set whole: only around an argument TeX delimits, whose end the call states)
  if (b.side === 'whole') return m.delim ? { ...b, end: call.end, close: call.close } : null
  return { ...b, end: call.end, close: call.end }
}
/** a walked text's definitions TeX acts on (meaningEvents), by where each starts and in their order; where the last that may make a
 *  boundary starts (mayBound), or -1; and where the control words stand that TeX surely acts on there (texCommands: not in a
 *  definition's body, a branch it skips, \\verb or a line environment), read where first asked (envEnd) */
function eventsIn(s: string, scan: TexScan) {
  const byAt = meaningEvents(s, texCommands(s, scan)),
    list = [...byAt.values()],
    last = list.findLast((e) => e.made.some(mayBound))?.at ?? -1
  return { byAt, list, last, acted: undefined as Set<number> | undefined }
}
/** eventsIn, read once a text */
function eventsOf(s: string, ctx: Ctx) {
  ctx.meaningEvents ??= new Map()
  const events = ctx.meaningEvents.get(s) ?? eventsIn(s, ctx)
  ctx.meaningEvents.set(s, events)
  return events
}
/** whether a definition after an environment's opening may make a boundary macro where none is in force there: its body writes
 *  \\begin or \\end (a body whose first or last word is a boundary macro needs one in force, or one such a definition makes), or
 *  it copies a meaning, or its meaning is not read */
const mayBound = ({ meaning: m }: Made) => typeof m !== 'object' || 'let' in m || m.writes
/** the definition at s[at] the walk meets, put in force (eventsOf; applyMade) */
function noteDefinition(s: string, at: number, ctx: Ctx) {
  const e = eventsOf(s, ctx).byAt.get(at)
  if (e) applyMade(ctx.meanings!, e.made, e.local)
}
/**
 * Where an environment opened at s[from] (past its \\begin and what goes with it) ends as TeX reads it: its \\end{env} written, or
 * a call of the paper's macro in force that closes it (boundaryAt), the same environment opened inside it either way passed over
 * whole; [bodyEnd, afterEnd], or the text's end. A comment's are none (endOfEnv). Each call is read by the meanings in force where
 * it stands, in TeX's order: those at the opening, with every definition TeX reads inside the environment before the call put in
 * force (and taken back at the end: the walk puts them in force itself where it walks)
 */
function envEnd(s: string, from: number, env: string, ctx: Ctx): [number, number] {
  const { meanings } = ctx,
    events = eventsOf(s, ctx),
    { byAt, list, last } = events
  // (with no boundary in force at the opening, only a definition after it that may make one, a body writing \\begin or \\end or a
  // \\let, can close the environment by a macro: else TeX's end is the written one, as before)
  if (!meanings || (!meanings.writers && last < from)) return endOfEnv(s, from, env)
  const re = /\\(?:(begin|end)\s*\{([^{}]+)\}|([A-Za-z@]+))/g
  re.lastIndex = from
  let depth = 1,
    next = 0
  // (the first definition after the opening: the walk comes back to an earlier one, so it is looked for each time)
  for (let step = 2 ** 30; step >= 1; step /= 2) if ((list[next + step - 1]?.at ?? from) < from) next += step
  if (next < list.length && !list[0]!.end) readScopes(s, byAt)
  // (the definitions since the opening in force, each with the meanings it replaced and the first of their scopes' ends)
  const stood: { e: MeaningEvent; was: [string, Meaning | undefined][]; until: number }[] = []
  const undo = () => {
    for (const [n, v] of stood.at(-1)!.was) meanings.set(n, v)
    return stood.pop()!.e
  }
  const comment = commentsIn(s)
  try {
    for (let m = re.exec(s); m; m = re.exec(s)) {
      if (comment(m.index) >= 0) continue
      if (m[1]) {
        if (m[2]!.trim() !== env) continue
        if (m[1] === 'begin') depth++
        else if (--depth === 0) return [m.index, m.index + m[0].length]
        continue
      }
      // (the meanings in force at the call: those at the opening, and each definition between that TeX has not undone by the call,
      // one made inside a group or an environment that ends before it taken back)
      const put: MeaningEvent[] = []
      while (stood.length && stood.at(-1)!.until < m.index) put.push(undo())
      put.reverse()
      while (next < list.length && list[next]!.at < m.index) put.push(list[next++]!)
      for (const e of put.filter(({ end }) => end >= m!.index)) {
        const was = e.made.map(({ name }): [string, Meaning | undefined] => [name, meanings.get(name)])
        stood.push({ e, was, until: Math.min(e.end, stood.at(-1)?.until ?? e.end) })
        applyMade(meanings, e.made, e.local)
      }
      if (!meanings.mayStand(m[3]!)) continue
      // (a call TeX executes there: none in a definition's body, a branch it skips, \\verb, an operand: eventsIn, executedAt)
      events.acted ??= new Set(texCommands(s, ctx).flatMap((c) => (!c.inDef && c.sure ? [c.at] : [])))
      if (!events.acted.has(m.index) || !executedAt(s, m.index)) continue
      const b = boundaryAt(s, m.index + m[0].length, m[3]!, s.length, ctx)
      if (!b || b.env !== env) continue
      if (b.side === 'begin') depth++
      else if (b.side === 'end' && --depth === 0) return [m.index, b.end]
      re.lastIndex = b.end
    }
    return [s.length, s.length]
  } finally {
    while (stood.length) undo()
  }
}

// ---------------------------------------------------------------- units
/** the kinds set in the running text, which a display standing alone after them belongs to */
const IN_TEXT = new Set<string>(['para', 'theorem', 'abstract'] satisfies readonly KnownKind[])
/** a display environment: a math environment but the inline one */
const displayEnv = (env: string) => MATH_ENVS.test(env) && !/^math\*?$/.test(env)
/**
 * A display's letters as the page sets them, for telling its lines from a float's: the source's letters,
 * the paper's own macros put in (`macros`, name → body: `\\rmx` is `\\mathbf{x}`, `\\E` is `\\mathbb{E}`) and the commands
 * left out, run together — a subscript runs on with its letter, `N_{\\text{out}}` → `nout` — then the commands' names,
 * which some set as words (`\\log`, `\\softmax`)
 */
export function displayLetters(src: string, macros: ReadonlyMap<string, string> = new Map()): string {
  let s = src
  for (let depth = 0; depth < 3 && macros.size; depth++) {
    const t = s.replace(/\\([A-Za-z@]+)/g, (m: string, name: string) =>
      macros.has(name) ? ` ${macros.get(name)} ` : m,
    )
    // (a pass whose text would pass 20,000 UTF-16 code units is not taken: the text the pass before left; unmeasured)
    if (t === s || t.length > 20000) break
    s = t
  }
  // the commands that set a Latin letter (ℓ reads as l)
  s = s
    .replace(
      /\\(ell|imath|jmath)(?![A-Za-z@])/g,
      (m: string, c: 'ell' | 'imath' | 'jmath') => ({ ell: 'l', imath: 'i', jmath: 'j' })[c],
    )
    .normalize('NFKC')
    .toLowerCase()
  return `${s.replace(/\\[a-z@]+/g, '').replace(/[^\p{L}]/gu, '')} ${[...new Set([...s.matchAll(/\\([a-z]+)/g)].map((m) => m[1]))].join(' ')}`
}
/** the bodies of the macros a paper defines in its sources (\\newcommand, \\def, \\DeclareMathOperator), by name */
function macroBodies(texts: readonly string[]) {
  const out = new Map<string, string>()
  for (const t of texts) {
    for (const m of t.matchAll(
      /\\(?:(?:(?:re)?newcommand|providecommand)\*?\s*\{?\s*\\([A-Za-z@]+)\s*\}?\s*(?:\[\d\]\s*)?(?:\[[^\]]*\]\s*)?|def\s*\\([A-Za-z@]+)\s*(?:#\d\s*)*|DeclareMathOperator\*?\s*\{\s*\\([A-Za-z@]+)\s*\}\s*)(?=\{)/g,
    )) {
      const at = m.index + m[0].length,
        e = matchGroup(t, at)
      if (e > 0) out.set((m[1] ?? m[2] ?? m[3])!, t.slice(at + 1, e - 1))
    }
  }
  return out
}
/**
 * The displays a unit sets before its first words (`lead`) or after its last (`trail`), outside its marks, which stand
 * in running text (patch: the start mark before the first word or inline formula, the end mark after the last word),
 * and between them (`inner`): their letters (displayLetters), or null — the reader's anchors take a display beyond the
 * marks, or across a page break inside them, only on lines its letters explain. Nothing typeset depends on it
 */
function displayOutside(
  pieces: readonly SourcePiece<WalkFile>[],
  displays: { has(p: SourcePiece<WalkFile>): boolean },
  macros: ReadonlyMap<string, string>,
) {
  const first = pieces.findIndex(
    (p) => (p.t === 'text' && /[^ \t\r\n]/.test(p.s)) || (p.t === 'ph' && INLINE.test(p.src)),
  )
  const last = pieces.findLastIndex((p) => p.t === 'text' && /[^ \t\r\n]/.test(p.s))
  const letters = (ps: readonly SourcePiece<WalkFile>[]) => {
    const ds = ps.filter((p) => displays.has(p))
    return ds.length ? ds.map((p) => displayLetters(p.src!, macros)).join(' ') : null
  }
  return {
    lead: first > 0 ? letters(pieces.slice(0, first)) : null,
    trail: last >= 0 ? letters(pieces.slice(last + 1)) : null,
    inner: first >= 0 && last > first ? letters(pieces.slice(first + 1, last)) : null,
  }
}
// A unit: { file, kind, start, end, pieces: [{t:'text', s} | {t:'ph', src} | {t:'open', id, src} | {t:'close', id, src}] }.
// `floats`: the units written inside a float (FLOAT_ENVS), which the project gives as their indices (inFloat)
/**
 * The text pieces that begin a line after a comment's line end, with the length of the indent TeX skips there: TeX ends a
 * line at its comment, and the next line begins in state N, its leading spaces and tabs read as nothing. The walk passes over
 * the comment, so a piece's text holds that indent where the line end was, and written back from the pieces the indent
 * was a space TeX set where the paper has none (`hyphen-%⏎  ated` written `hyphen-  ated`; 2608.30640v1's `performance.%⏎    }`,
 * 2610.39617v1's `{%⏎    \\includegraphics`). Kept beside the pieces, never in them, so that no unit's pieces and no hash move:
 * patch writes such a piece without its indents. Keyed by the piece object, each indent [offset, length] in the text patch
 * writes of it (its `src` where it has one, else its `s`), carried where flush makes pieces anew of it: a piece joined with
 * a letter's (joinLetters), cut around an address or a number (keepAddresses, escapedLocals, keepNumbers), transcoded
 */
const SKIPPED = new WeakMap<SourcePiece<WalkFile>, [offset: number, length: number][]>()
/** the text pieces a text symbol made (textCharacter): one character, its source beside it, which the identifier and address
 *  readings read as that character, as they read its placeholder before (keepRead) */
const CHARACTERS = new WeakSet<SourcePiece<WalkFile>>()
/** whether a paper makes the space character active anywhere (\\obeyspaces, a \\catcode of the space set to 13): there TeX reads
 *  a line's indent after a comment as active spaces, not as nothing, and the walk keeps every indent (SKIPPED stays empty).
 *  `\\catcode32=13` or `=\\active`, in any of the paper's own files */
const activeSpacesIn = (texts: readonly string[]) =>
  texts.some((t) =>
    /\\obeyspaces(?![A-Za-z@])|\\catcode\s*(?:`\\? |32\b|"20\b|'40\b)\s*=?\s*(?:13\b|\\active(?![A-Za-z@]))/.test(
      uncommented(t),
    ),
  )
/** the text patch writes of a piece */
const written = (p: TextPiece) => p.src ?? p.s
/** `q`, the text `p` writes from `from` to `to` (written), keeps the indents TeX skips there (SKIPPED) */
const sliceSkips = <Q extends SourcePiece<WalkFile>>(p: TextPiece, q: Q, from = 0, to = written(p).length): Q => {
  const r = SKIPPED.get(p)
  if (!r || q === p) return q
  const kept = r.filter(([o, n]) => o >= from && o + n <= to).map(([o, n]): [number, number] => [o - from, n])
  if (kept.length) SKIPPED.set(q, kept)
  return q
}
/** `q`, the text of `a` and then `b` (joinLetters), keeps the indents TeX skips in either */
const joinSkips = <Q extends SourcePiece<WalkFile>>(a: TextPiece, b: TextPiece, q: Q): Q => {
  const r = [
    ...(SKIPPED.get(a) ?? []),
    ...(SKIPPED.get(b) ?? []).map(([o, n]): [number, number] => [o + written(a).length, n]),
  ]
  if (r.length) SKIPPED.set(q, r)
  return q
}
/**
 * Whether a text symbol (textCharacter, its character `char`) is a character of the unit's text where it stands, after the unit's
 * pieces `before` (text pieces in their Latin-1 view of UTF-8, as the walk holds them): the walk reads it so (in its two branches
 * of a symbol), and the lab's differential reads the same (lab/pdf/prepare-back/stated.mjs). An ASCII character always: one a
 * paper types as text, whatever name LaTeX gives it for its fonts' sake (`\\#`, `\\textbar`, `\\textquotesingle`, `\\textunderscore`).
 * A sign beyond ASCII, set as a mark (•, §, †, …), where the unit's first word has come, as the start mark reads it (a text piece,
 * or a placeholder that is a first word, firstWordPiece): before it the sign is the unit's edge, as everything the unit opens with
 * is (startOf passes it over, its ink the original's: 2610.19159v1's 44 items of a hand-made list, `\\textbullet The …`); but a
 * note's mark (NOTE_MARKS) right after a word with no space (past the groups closed after it and the marks before it: a run of
 * marks), an element of the text as its call in a superscript is (`Beren Millidge\\textdagger`: as text the dagger was glued to
 * the name, the person not the one its references name). Elsewhere a note's sign is
 * text (`(\\S\\ref{…})`, `in \\S 3`). PDF-READER §18.83: the characters a paper types as text are the
 * text's in every position; only a sign set as a mark is the edge before the first word
 */
export function textSymbolHere(char: string, before: readonly PieceLike[]): boolean {
  if (char.charCodeAt(0) < 0x80) return true
  if (!textBegun(before)) return false
  if (!NOTE_MARKS.has(char)) return true
  for (let k = before.length - 1; k >= 0; k--) {
    const p = before[k]!
    if (p.t === 'close' || (p.t === 'ph' && NOTE_MARKS.has(symbolText(p.src) ?? ''))) continue
    return !(p.t === 'text' && /[\p{L}\p{N}]$/u.test(UTF8_LAX.decode(latin1Bytes(p.s ?? ''))))
  }
  return true
}
/** a piece as textSymbolHere reads one: its kind, its text, its source */
type PieceLike = { t: string; s?: string; src?: string }
/** whether a unit's text has begun after the pieces `before`: its first word come, as the start mark reads it (a text piece, or a
 *  placeholder that is a first word, firstWordPiece) */
const textBegun = (before: readonly PieceLike[]) =>
  before.some((p) => (p.t === 'text' && /\S/.test(p.s ?? '')) || (p.t === 'ph' && firstWordPiece(p.src ?? '')))
/**
 * TeX's vertical commands: in horizontal mode TeX inserts \par before each and reads it again in vertical mode (the TeXbook,
 * chapter 25, "Summary of horizontal mode", ⟨vertical command⟩; tex.web §1094, head_for_vmode): \vskip and its forms \vfil,
 * \vfill, \vss, \vfilneg; \hrule; \unvbox, \unvcopy; \halign; \end, \dump. TeX's \end is LaTeX's \@@end (latex.ltx
 * redefines \end as an environment's, which the walk reads as one) and \dump no document's, so the walk's are the first nine.
 * LaTeX's \vspace is none (a \vadjust in a paragraph), nor \\, \newline, \vadjust: they stay inside it
 */
const VERTICAL_COMMANDS: ReadonlySet<string> = new Set([
  'vskip',
  'vfil',
  'vfill',
  'vss',
  'vfilneg',
  'hrule',
  'unvbox',
  'unvcopy',
  'halign',
])
class Builder<F extends WalkFile = WalkFile> {
  declare file: F
  declare units: SourceUnit<F>[]
  declare src: string
  declare macros: ReadonlyMap<string, string>
  declare floats: Set<SourceUnit<WalkFile>> | null
  declare cur: SourceUnit<F> | null
  declare pairId: number
  declare displays: { add(p: SourcePiece<F>): unknown; has(p: SourcePiece<F>): boolean }
  /** the kind of the units it makes now, and what the walk sets for them: the line a comment's line end began, the title's, a
   *  heading's depth, the float they are written in (its type), a caption's type, the front matter command's role they are
   *  written in (tieNotes), whether `&` ends a cell */
  declare kind: string | undefined
  declare lineAfterComment: number | undefined
  declare title: boolean | undefined
  declare depth: number | undefined
  declare inFloat: string | false | undefined
  declare captype: string | undefined
  declare within: string | undefined
  declare cellMode: boolean | undefined
  /** the grid of the table whose body the walk reads (tableGrid over its text `s`): a row's end the walk meets ends a cell's unit
   *  only where it ends the grid's cell, outside every group and nested environment of it (inGridCell) */
  declare cells: { s: string; grid: readonly GridCell[] } | null | undefined
  constructor(
    file: F,
    units: SourceUnit<F>[],
    src = '',
    macros: ReadonlyMap<string, string> = new Map(),
    floats: Set<SourceUnit<WalkFile>> | null = null,
  ) {
    this.file = file
    this.units = units
    this.src = src
    this.macros = macros
    this.floats = floats
    this.cur = null
    this.pairId = 0
    this.displays = new WeakSet()
  }
  text(s: string, start: number, end: number) {
    if (!this.cur) {
      if (!s.trim()) return
      this.cur = { file: this.file, kind: this.kind ?? 'para', start, end, pieces: [] }
    }
    const p: TextPiece = { t: 'text', s },
      skip = start === this.lineAfterComment ? /^[ \t]*/.exec(s)![0].length : 0
    if (skip) SKIPPED.set(p, [[0, skip]])
    this.cur.pieces.push(p)
    this.cur.end = end
  }
  /** `display`: a formula set on lines of its own (displayOutside); `brk`, a forced break the walk states (phPiece); `closes`,
   *  where in `src` the display a paper's own macro sets ends (PhPiece.closes) */
  ph(src: string, start: number, end: number, display = false, brk?: true, closes?: number) {
    if (!this.cur) this.cur = { file: this.file, kind: this.kind ?? 'para', start, end, pieces: [] }
    const p = brk ? phPiece(src, true) : phPiece(src)
    if (closes !== undefined) Object.defineProperty(p, 'closes', { value: closes })
    const own = ownOf(src)
    if (own) OWN.set(p, own)
    if (opensIfOf(src)) OPENS_IF.add(p)
    const glue = glueBody(src, this.macros)
    if (glue !== null) Object.defineProperty(p, 'glue', { value: glue })
    if (display) this.displays.add(p)
    this.cur.pieces.push(p)
    this.cur.end = end
    return true
  }
  /** a pair's tail argument (tailGroups): a placeholder stated so (TAIL), its marks inside its braces or none */
  tail(src: string, end: number) {
    if (!this.cur) return
    const p = phPiece(src)
    Object.defineProperty(p, 'tail', { value: true })
    this.cur.pieces.push(p)
    this.cur.end = end
  }
  /** (the unit's range holds the opening: a unit that ends with it, its close in the next unit, is written over it, which
   *  else stayed in the source after the unit's range and was set twice — a pgffor loop's `{{`, 2610.21377) */
  /** `identity`: the pair's command sets its argument and nothing else (identityPair), told to the wire on the piece (`sets`, 0:
   *  what it sets over what it holds; not enumerable, so that the unit's hash, its marks and its JSON are as before), which the
   *  bundle writes (instrument/units.ts) */
  open(src: string, start: number, identity = false) {
    if (!this.cur) this.cur = { file: this.file, kind: this.kind ?? 'para', start, end: start, pieces: [] }
    const id = ++this.pairId,
      p: OpenPiece = { t: 'open', id, src }
    if (identity) Object.defineProperty(p, 'sets', { value: 0 })
    this.cur.pieces.push(p)
    this.cur.end = Math.max(this.cur.end, start + src.length)
    return id
  }
  close(id: number, src: string, end: number) {
    if (this.cur) {
      this.cur.pieces.push({ t: 'close', id, src })
      this.cur.end = end
    }
  }
  /** a letter an accent made (accentLetter): text, its UTF-8 bytes read as the source's are, and `src` the accent as
   *  the source writes it — what is set wherever the unit is set untranslated (patch). Joined with its word at flush */
  letter(letter: string, src: string, start: number, end: number, character = false) {
    if (!this.cur) this.cur = { file: this.file, kind: this.kind ?? 'para', start, end, pieces: [] }
    const p: TextPiece = { t: 'text', s: latin1(utf8Bytes(letter)), src }
    if (character) CHARACTERS.add(p)
    this.cur.pieces.push(p)
    this.cur.end = end
  }
  flush() {
    const u = this.cur
    this.cur = null
    if (!u) return
    // (a file that is not UTF-8: each text piece as UTF-8, `src` its own bytes, which patch writes back, before its letters join it)
    // (an entry's numbers kept before its letters join their words: a number between two letters of a kernel's command or an
    // accent, `S{\\o}ren. 2020. The {\\O}resund study.`, stands in a joined piece whose source keepNumbers cannot cut)
    const read = keepAddresses(u.pieces).map((p) => {
      if (p.t !== 'text' || p.src !== undefined) return p
      const t = asEngineText(this.file, p.s)
      return t === p.s ? p : sliceSkips(p, { t: 'text', s: t, src: p.s })
    })
    u.pieces = joinLetters(BIB_KINDS.has(u.kind) ? keepNumbers(read) : read)
    // trim placeholders and whitespace at both ends out of the unit: they stay in the source untouched
    // (its letters counted on its text decoded: a text piece holds UTF-8 bytes in their Latin-1 view, and an ellipsis's `â`, a
    // section sign's `Â`, are no letters: a cell of one letter and `\\dots` was a unit of two)
    const letters = UTF8_LAX.decode(
      latin1Bytes(
        u.pieces
          .filter((p) => p.t === 'text')
          .map((p) => p.s)
          .join(''),
      ),
    )
    if ((letters.match(/\p{L}/gu) ?? []).length < 2) {
      // a display standing alone between blank lines is read with the paragraph it follows, nothing but white space
      // and comments between them
      const prev = this.units.at(-1),
        shown = u.pieces.filter((p) => this.displays.has(p)).map((p) => displayLetters(p.src!, this.macros))
      if (
        shown.length &&
        prev?.file === u.file &&
        IN_TEXT.has(prev.kind) &&
        !this.src
          .slice(prev.end, u.start)
          .replace(/(^|[^\\])%.*$/gm, '$1')
          .trim()
      )
        prev.trail = [prev.trail, ...shown].filter(Boolean).join(' ')
      // (a unit nested in this one — a note the footnote branch made a nested piece of it — is a unit of its own once this one
      // is none: patch writes a nested unit only inside its outer one, so a note left nested in no unit was written as the
      // paper's own bytes, with no mark, and its forced lines were read off its glyphs as one: `{\let\thefootnote\relax
      // \footnotetext{…}}`, `\renewcommand{\thefootnote}{…}\footnotetext[1]{…}`, 2604.10456v1 and twelve notes of nine papers
      // of the lab's 245. Its own pieces, range and id are as they were; only its place among the units is the paper's)
      for (const p of u.pieces) if (p.t === 'nested') delete p.unit.nested
      return
    }
    const { lead, trail, inner } = displayOutside(u.pieces, this.displays, this.macros)
    if (lead) u.lead = lead
    if (trail) u.trail = trail
    if (inner) u.inner = inner
    // the paper's title, which goes with every batch to an LLM as the HTML page's does (DESIGN §8.2)
    if (this.title) u.title = true
    if (this.depth !== undefined) u.depth = this.depth
    // (written inside a float: told beside the units, by index — no field of the unit, whose objects a nested piece holds
    // and its parent's hash reads)
    if (this.inFloat) this.floats?.add(u)
    // (a caption's float type: a command's own (\captionof, a sub-caption's), else its float's; an algorithm float's other
    // units, its lines as algorithm2e writes them in the float, are its pseudocode)
    if (u.kind === 'caption') {
      const t = this.captype ?? (typeof this.inFloat === 'string' ? this.inFloat : null)
      if (t) CAPTYPES.set(u, t)
    } else if (this.inFloat === 'algorithm') PSEUDOCODE.add(u)
    this.units.push(u)
  }
}

/** each letter an accent made joined with the text on either side of it (Builder.letter), so that its word is one
 *  text piece: `s` the word as the engine reads it, `src` as the source writes it. After keepAddresses, which cuts text
 *  pieces as their `s` has them */
const joinLetters = <F extends WalkFile>(pieces: readonly SourcePiece<F>[]) => {
  const out: SourcePiece<F>[] = []
  for (const p of pieces) {
    const last = out.at(-1)
    if (p.t === 'text' && last?.t === 'text' && (p.src !== undefined || last.src !== undefined))
      out[out.length - 1] = joinSkips(last, p, {
        t: 'text',
        s: last.s + p.s,
        src: (last.src ?? last.s) + (p.src ?? p.s),
      })
    else out.push(p)
  }
  return out
}
// an e-mail address or a web address — the latter's last stop, comma or parenthesis the sentence's —, an ORCID written out
// (0000-0002-1825-0097), and a group of local parts before their one domain
/** an e-mail address as a text writes it: the source's (keepAddresses) and an ink unit's word (packages/engine's copy of
 *  ink-units, locate/ink-units.ts: addressed, its rule 4) */
export const EMAIL_ADDRESS = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/
/** several addresses at one domain written once, a group of their local parts before it (`{jyeoj251, bmw5779}@gmail.com`,
 *  2611.00342v1; `[first name]@distributed.inc`, 2610.21085v1): an opening brace, parenthesis or bracket with no local part's
 *  character right before it, EMAIL_ADDRESS's local parts separated by commas and/or white space, the matching closing one,
 *  and directly after it `@` and EMAIL_ADDRESS's domain. Its syntax alone, every character of it, as the paper sets it: the
 *  source's (keepGroups, its spaces and braces read as TeX sets them) and an ink unit's lines' (packages/engine's copy of
 *  ink-units, locate/ink-units.ts: groupedAddresses) */
export const ADDRESS_GROUP =
  /(?<![\w.+-])(?:\{[\w.+-]+(?:(?:\s*,\s*|\s+)[\w.+-]+)*\}|\([\w.+-]+(?:(?:\s*,\s*|\s+)[\w.+-]+)*\)|\[[\w.+-]+(?:(?:\s*,\s*|\s+)[\w.+-]+)*\])@[\w-]+(?:\.[\w-]+)+/
const EMAIL = new RegExp(
    String.raw`${ADDRESS_GROUP.source}|${EMAIL_ADDRESS.source}|\b(?:https?|ftp):\/\/[^\s{}\\]*[^\s{}\\.,;:!?)\]]|\bwww\.[\w-]+(?:\.[\w-]+)+(?:\/[^\s{}\\]*[^\s{}\\.,;:!?)\]])?|\b\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b`,
    'g',
  ),
  HAS_EMAIL = new RegExp(EMAIL.source)
/** an e-mail whose local part TeX escapes (`goh\_siong\_thye@a-star.edu.sg`, 2608.11884; `tang\_chao@xtu.edu.cn`, 2608.29778):
 *  each `\_` a placeholder of its own, which parted the address, its first words left text ("goh siong", "tang", sent to the
 *  translator). The words before the address that its `\_` join, the `\_` and the address are one placeholder, as the paper
 *  has them; a word apart from it by white space or anything else stays as it is */
function escapedLocals<F extends WalkFile>(pieces: readonly SourcePiece<F>[]) {
  const out: SourcePiece<F>[] = []
  for (let k = 0; k < pieces.length; k++) {
    const p = pieces[k]!
    if (
      p.t === 'ph' &&
      p.src === '\\_' &&
      out.at(-1)?.t === 'text' &&
      out.at(-1)!.src === undefined &&
      /[\w.+-]$/.test(out.at(-1)!.s!)
    ) {
      // (the run of `\_` and plain words up to a text that opens with the rest of an address)
      let j = k
      while (
        pieces[j]?.t === 'ph' &&
        pieces[j]!.src === '\\_' &&
        pieces[j + 1]?.t === 'text' &&
        pieces[j + 1]!.src === undefined &&
        /^[\w.+-]*$/.test(pieces[j + 1]!.s!)
      )
        j += 2
      const tail = pieces[j]?.t === 'ph' && pieces[j]!.src === '\\_' ? pieces[j + 1] : null
      const rest =
        tail?.t === 'text' && tail.src === undefined ? /^[\w.+-]*@[\w-]+(?:\.[\w-]+)+/.exec(tail.s)?.[0] : null
      if (rest) {
        const before = out.pop() as TextPiece,
          head = /[\w.+-]+$/.exec(before.s)![0]
        if (before.s.length > head.length)
          out.push(
            sliceSkips(before, { ...before, s: before.s.slice(0, -head.length) }, 0, before.s.length - head.length),
          )
        out.push(
          phPiece(
            head +
              pieces
                .slice(k, j + 1)
                .map((x) => x.src ?? x.s)
                .join('') +
              rest,
          ),
        )
        if ((tail as TextPiece).s.length > rest.length)
          out.push(
            sliceSkips(
              tail as TextPiece,
              { ...(tail as TextPiece), s: (tail as TextPiece).s.slice(rest.length) },
              rest.length,
            ),
          )
        k = j + 1
        continue
      }
    }
    out.push(p)
  }
  return out
}
/** TeX's spaces as a source writes them between two words: a tie, a control space, the kernel's `\,`, `\:`, `\;`, and
 *  `\thinspace`, `\enspace`, `\quad`, `\qquad`, `\space` */
const TEX_SPACE = /^(?:~|\\[ ,:;]|\\(?:thinspace|enspace|quad|qquad|space)(?![A-Za-z@]))$/
const GROUPS = new RegExp(ADDRESS_GROUP.source, 'g')
/** a control word: its name letters, after which TeX skips the spaces the source writes */
const CONTROL_WORD = /\\[A-Za-z@]+$/
/** each range `find` gives of the reading ([start, end), in order, apart) one placeholder, written as the paper writes it, read over a unit's pieces as TeX sets
 *  them: a text piece its characters (the spaces that open it after a control word none: TeX skips them), a space of TeX's
 *  (TEX_SPACE) white space, a text symbol its one character (a placeholder's, `\_`, `\textunderscore`: symbolText; a text piece's,
 *  `\{`, `\}`, `\$`: textCharacter's, its source written in a match), anything else
 *  (a command, a group, an accent's letter, a bare `_`: TeX's subscript, a formula's the walker left in text) no character of a
 *  match. A match starts and ends on a character of its own; what TeX skipped inside it is written with it */
function keepRead<F extends WalkFile>(
  pieces: readonly SourcePiece<F>[],
  find: (flat: string) => Iterable<readonly [number, number]>,
) {
  let flat = ''
  // (each character read: its piece, and its offset in the piece's text, 0 for a placeholder's one)
  const at: [number, number][] = []
  for (let k = 0; k < pieces.length; k++) {
    const p = pieces[k]!
    if (p.t === 'text' && p.src === undefined) {
      const skip =
        k > 0 && pieces[k - 1]!.t === 'ph' && CONTROL_WORD.test(pieces[k - 1]!.src ?? '')
          ? /^[ \t]*(?:\r?\n)?[ \t]*/.exec(p.s)![0].length
          : 0
      for (let o = skip; o < p.s.length; o++) {
        flat += p.s[o]
        at.push([k, o])
      }
    } else if (CHARACTERS.has(p)) {
      // (a piece written as characters: each of them read, an offset each, its piece's own; a quotation mark is three of them,
      // its UTF-8 bytes in the Latin-1 view, and one offset for all of them put a match after it on the wrong pieces, or past
      // the end. A match never starts or ends inside one: no byte of such a character is a word's)
      for (let o = 0; o < p.s!.length; o++) {
        flat += p.s![o]
        at.push([k, o])
      }
    } else {
      flat += p.t === 'ph' ? (TEX_SPACE.test(p.src ?? '') ? ' ' : (symbolText(p.src) ?? '\u0000')) : '\u0000'
      at.push([k, 0])
    }
  }
  const out: SourcePiece<F>[] = []
  // (a text piece's part from s to e, as sliceSkips cuts one; the whole piece where that is all of it)
  const part = (k: number, s: number, e: number) => {
    const p = pieces[k]!
    if (p.t !== 'text' || (s === 0 && e === p.s.length)) out.push(p)
    else if (e > s) out.push(sliceSkips(p, { ...p, s: p.s.slice(s, e) }, s, e))
  }
  // (k the first piece not yet written, `off` how much of it a match took)
  let k = 0,
    off = 0
  for (const [x, y] of find(flat)) {
    const [ka, oa] = at[x]!,
      [kb, ob] = at[y - 1]!,
      b = ob + 1
    for (; k < ka; k++, off = 0) part(k, off, pieces[k]!.s?.length ?? 0)
    if (pieces[ka]!.t === 'text') part(ka, off, oa)
    let src = ''
    for (let j = ka; j <= kb; j++)
      src +=
        pieces[j]!.t === 'text' && !CHARACTERS.has(pieces[j]!)
          ? pieces[j]!.s!.slice(j === ka ? oa : 0, j === kb ? b : undefined)
          : pieces[j]!.src
    out.push(phPiece(src))
    if (pieces[kb]!.t === 'text' && b < pieces[kb]!.s!.length) {
      k = kb
      off = b
    } else {
      k = kb + 1
      off = 0
    }
  }
  for (; k < pieces.length; k++, off = 0) part(k, off, pieces[k]!.s?.length ?? 0)
  return out
}
/** each group of local parts before their one domain (ADDRESS_GROUP) one placeholder, read over a unit's pieces as TeX sets
 *  them (keepRead). Read from one text between `\{` and `\}` alone, a tie or a thin space between the local parts
 *  (`\{kahe,~v-xiangz\}@…`, 1512.03385v1; `\{mph,\,lmb\}@…`, 2610.17024v1) parted the group into words sent one by one, and a
 *  group in brackets (`[first name]@…`, 2610.21085v1) was text */
const keepGroups = <F extends WalkFile>(pieces: readonly SourcePiece<F>[]) =>
  pieces.some((p) => p.t === 'text' && p.src === undefined && p.s.includes('@'))
    ? keepRead(pieces, (flat) =>
        [...flat.matchAll(GROUPS)].map((m): [number, number] => [m.index, m.index + m[0].length]),
      )
    : pieces
/** an identifier's mark: two letters or digits (`\w`'s, EMAIL_ADDRESS's, but the underscore) joined by underscores (snake_case:
 *  `llm_equal_human`, `conv5_x`, `x86_64`, `foo__bar`; not `__init__` nor `_x`, no part of letters or digits before an underscore) */
const SNAKE = /[^\W_]_+[^\W_]/
/** Each identifier of a text (a reading of a unit's pieces, or an ink word's characters), its [start, end) code units: a token, a
 *  run of characters with no white space (nor U+0000, which stands for what no character of a text is: a command, a group's
 *  edge), that holds an identifier's mark (SNAKE), the whole token: `CallbackBase.host_label(result)`, `test_parser.py`,
 *  `--view_range`, `response_equal_human_example`. Its leading and trailing sentence punctuation is none of it: from its end a
 *  stop, a comma, a semicolon, a colon, an exclamation or a question mark and a quote (`'` `"` `` ` `` and every closing one,
 *  Pf), from its start a quote (every opening one, Pi); and a bracket at either edge that no bracket of its pair inside the token
 *  answers (`(see conv5_x)` the `)` of a parenthesis the sentence opened; `[sentence_1]` and `host_label(result)` keep theirs),
 *  another opening or closing bracket at its edge too (Ps, Pe): @readarxiv/text edgeMark, the one statement of a token's edge
 *  punctuation, which the chain's flush number reads too (PDF-READER §18.47). Its syntax alone: no word list, no camelCase,
 *  nothing dotted without an underscore ("e.g." is prose). The source's (keepIdentifiers), an ink unit's word's (packages/engine's copy of
 *  ink-units, locate/ink-units.ts: addressed) and a figure text's (locate's ink.ts) */
export function identifiersIn(s: string): [number, number][] {
  const out: [number, number][] = []
  // (the tokens: runs of characters that are no white space and no U+0000)
  const tokens: [number, number][] = []
  for (let i = 0; i < s.length; ) {
    while (i < s.length && (s[i] === '\u0000' || /\s/u.test(s[i]!))) i++
    const at = i
    while (i < s.length && s[i] !== '\u0000' && !/\s/u.test(s[i]!)) i++
    if (i > at) tokens.push([at, i])
  }
  for (const [a0, b0] of tokens) {
    if (!SNAKE.test(s.slice(a0, b0))) continue
    let a = a0,
      b = b0
    for (;;) {
      const t = s.slice(a, b)
      if (edgeMark(t, 'end')) b--
      else if (edgeMark(t, 'start')) a++
      else break
    }
    if (SNAKE.test(s.slice(a, b))) out.push([a, b])
  }
  return out
}
/** whether a placeholder's source is an identifier keepIdentifiers keeps: no command, no address, read as TeX sets it (a text
 *  symbol its character, symbolText) one identifier whole. Text TeX sets as written: a unit's first word where it opens one
 *  (startOf, marks/marks.ts headEnd), a code mark with both its marks (marks/marks.ts classOf) */
export const identifierSource = (src: unknown): boolean => {
  if (typeof src !== 'string' || /^\\[A-Za-z@]/.test(src) || /@|:\/\//.test(src)) return false
  // (TeX's math shift, a `$` no backslash escapes: a formula's subscript, `$s_i$`, is no identifier)
  if (src.replace(/\\(?:[A-Za-z@]+|[^A-Za-z@])/g, '').includes('$')) return false
  const t = src.replace(/\\(?:[A-Za-z@]+(?:\{\})?[ \t]*|[^A-Za-z@])/g, (cs) => symbolText(cs.trim()) ?? '\u0000')
  const at = identifiersIn(t)
  return at.length === 1 && at[0]![0] === 0 && at[0]![1] === t.length
}
/** each identifier (identifiersIn) one placeholder, written as the paper writes it, read over a unit's pieces as TeX sets them
 *  (keepRead: `llm\_equal\_human`, `run\textunderscore id`, `\{root\_question\}`). It is no prose: sent, its words came back
 *  translated inside it (2608.25210v2's `llm\_equal\_human`, its last part drawn as the Chinese word for "human"); kept, it is an
 *  element every reply brings back, its ink the original's. After the addresses, so that an address holding an underscore stays
 *  one address. A bare `_` is TeX's subscript (2610.21377v1's formulas the walker read as text, `H_0`, `e_k`), no underscore:
 *  none of the 88 makes `_` print as one (the underscore package, a catcode of the paper's) */
const keepIdentifiers = <F extends WalkFile>(pieces: readonly SourcePiece<F>[]) =>
  pieces.some(
    (p) => (p.t === 'ph' && symbolText(p.src) === '_') || (p.t === 'text' && p.src === undefined && p.s.includes('_')),
  )
    ? keepRead(pieces, identifiersIn)
    : pieces
/** An address is not prose: an e-mail in a unit's text (jatin@us.ibm.com), an ORCID, a web address a link shows as its text
 *  (\\href{https://osf.io/gjvbs}{https://osf.io/gjvbs}, now that a link's text is text: 2608.14893), and a group of local
 *  parts before their domain ({sl225, samand2, reyhaneh}@illinois.edu, keepGroups), each become a placeholder, kept as the
 *  paper has it. Sent as text, a machine translation spelled one of 2608.06701's names in katakana and joined the list
 *  with the ideographic comma. So does an identifier, after them (keepIdentifiers) */
function keepAddresses<F extends WalkFile>(pieces: readonly SourcePiece<F>[]) {
  return keepIdentifiers(
    keepGroups(escapedLocals(pieces)).flatMap((p) => {
      if (p.t !== 'text' || !HAS_EMAIL.test(p.s)) return [p]
      const out: SourcePiece<F>[] = []
      let at = 0
      for (const m of p.s.matchAll(EMAIL)) {
        if (m.index > at) out.push(sliceSkips(p, { ...p, s: p.s.slice(at, m.index) }, at, m.index))
        out.push(phPiece(m[0]))
        at = m.index + m[0].length
      }
      if (at < p.s.length) out.push(sliceSkips(p, { ...p, s: p.s.slice(at) }, at))
      return out
    }),
  )
}

/**
 * The texts of a TikZ picture, each a unit of kind 'figure': a node's brace group (\\node … {text}, … node[…] (name) at
 * (x, y) {text}, in TikZ's own syntax whatever the picture draws), a pgfplots legend entry (\\addlegendentry{text}) and
 * an axis label or title in braces (xlabel={text}, ylabel=, zlabel=, title=). TeX sets them, so a translation is set in
 * the translation's fonts and a node grows to fit it. Everything else in the picture stays byte for byte. The layer route
 * sends none of them: the layout compile marks none (markUnits), and the picture's glyphs are the
 * figure ink units' (locate/figure-text.ts), translated once; they stay units of the bundle at their ids.
 */
function tikzText(s: string, from: number, to: number, b: Builder, ctx: Ctx) {
  // (in TikZ's TeX source: its \node and its path's `node` (tikz.code.tex); pgfplots' \addlegendentry and its keys
  // /pgfplots/xlabel, ylabel, zlabel and title (pgfplots.code.tex))
  const re = /\\node\b|\bnode\b|\\addlegendentry\b|\b(?:xlabel|ylabel|zlabel|title)\s*=\s*(?=\{)/g
  const ws = (k: number) => {
    while (k < to && /\s/.test(s[k]!)) k++
    return k
  }
  re.lastIndex = from
  let m: RegExpExecArray | null
  const comment = commentsIn(s)
  // biome-ignore lint/suspicious/noAssignInExpressions: as written
  while ((m = re.exec(s)) && m.index < to) {
    if (comment(m.index) >= 0) continue
    let k = m.index + m[0].length
    if (/node$/.test(m[0])) {
      // between `node` and its text TikZ allows options, a name and a position, in any order
      for (;;) {
        k = ws(k)
        if (s[k] === '[') {
          const e = matchGroup(s, k, '[', ']')
          if (e < 0) break
          k = e
          continue
        }
        if (s[k] === '(') {
          const e = matchGroup(s, k, '(', ')')
          if (e < 0 || e > to) break
          k = e
          continue
        }
        if (s.startsWith('at', k) && /[\s(]/.test(s[k + 2] ?? '')) {
          k += 2
          continue
        }
        break
      }
    } else if (m[0].startsWith('\\addlegendentry')) {
      k = ws(k)
      if (s[k] === '[') {
        const e = matchGroup(s, k, '[', ']')
        if (e > 0) k = ws(e)
      }
    }
    if (s[k] !== '{') continue
    const e = matchGroup(s, k)
    if (e < 0 || e > to) continue
    const saved = b.kind
    b.flush()
    b.kind = 'figure'
    walk(s, k + 1, e - 1, b, ctx)
    b.flush()
    b.kind = saved
    re.lastIndex = e
  }
}

/** walk a span of body text; every prose run becomes a unit */
// TeX's own conditionals: each is closed by a \\fi (etoolbox's \\ifdef, \\ifbool … are macros that take braces instead)
const TEX_IFS = new Set([
  'if',
  'ifx',
  'ifnum',
  'ifdim',
  'ifodd',
  'ifcase',
  'ifcat',
  'iftrue',
  'iffalse',
  'ifvmode',
  'ifhmode',
  'ifmmode',
  'ifinner',
  'ifvoid',
  'ifhbox',
  'ifvbox',
  'ifeof',
  'ifdefined',
  'ifcsname',
  'iffontchar',
  'ifincsname',
  'ifpdfprimitive',
])
/** where a skipped conditional branch ends: after its \\fi, or at an \\else of the same depth (that branch is typeset). In a
 *  branch TeX sets, `expands` names a paper's macro TeX expands there into a conditional it counts (liveConditionalAt) */
function branchEnd(
  s: string,
  from: number,
  to: number,
  ifs: ReadonlySet<string>,
  { toFi = false, expands }: { toFi?: boolean; expands?: (name: string) => boolean } = {},
) {
  let depth = 0
  for (let k = from; k < to; k++) {
    if (s[k] === '%') {
      k = skipComment(s, k)
      continue
    }
    if (s[k] !== '\\') continue
    const { name, end } = commandAt(s, k)
    // (a \\fi, an \\else, an \\or ends at its own name: commandAt's end takes a star after it, which none of them has, `\\fi*`'s
    // star the text's, and the branches are measured back from their terminator's name)
    const own = k + 1 + name.length
    if (isConditional(name, ifs) || expands?.(name)) depth++
    else if (name === 'fi') {
      if (depth-- === 0) return own
    } else if ((name === 'else' || name === 'or') && depth === 0 && !toFi) return own
    k = end - 1
  }
  return -1
}
/** a conditional's branches after its test's name at `end`: `then` up to its \\else (or its \\fi), `else` after it up to the
 *  \\fi (-1 where it has none), and `end` past the \\fi; null where no \\fi closes it before `to`. The test's own tokens are
 *  the then branch's first (conditionalValue says where they end where it reads them) */
function conditionalAt(
  s: string,
  end: number,
  to: number,
  ifs: ReadonlySet<string>,
  expands?: { first?: (name: string) => boolean; second?: (name: string) => boolean },
): Branches | null {
  const first = branchEnd(s, end, to, ifs, { expands: expands?.first })
  if (first < 0) return null
  const firstName = commandBefore(s, first)
  if (firstName === 'or') return null
  if (firstName === 'fi') return { thenFrom: end, thenTo: first - 3, elseFrom: -1, elseTo: -1, end: first }
  const fi = branchEnd(s, first, to, ifs, { toFi: true, expands: expands?.second })
  return fi < 0 ? null : { thenFrom: end, thenTo: first - 5, elseFrom: first, elseTo: fi - 3, end: fi }
}
/**
 * A written conditional's branches where its own text decides its test (`value`), as TeX reads them: in the branch TeX sets it
 * expands a call of a paper's macro whose meaning in force is one of its conditionals (conditionalMeaning) and counts the one it
 * opens, where the scan counts conditionals by their names (branchEnd); in the branch it skips it expands nothing. Only where
 * each such call's own conditional is read whole and its branches call no such macro again, and the set branch calls no other
 * macro whose meaning opens or closes one (callsConditional); else null, the scan's reading as before
 */
function liveConditionalAt(s: string, end: number, to: number, value: boolean, ctx: Ctx): Branches | null {
  const expands = (name: string) => conditionalMeaning(name, ctx) !== null
  const c = conditionalAt(s, end, to, ctx.ifs, value ? { first: expands } : { second: expands })
  return c && setsWhole(s, value ? c.thenFrom : c.elseFrom, value ? c.thenTo : c.elseTo, ctx, expands) ? c : null
}
/** whether s[from, upto), a branch TeX sets, counts its conditionals as the scan counted them (liveConditionalAt): each one in it,
 *  written or a call of a macro meaning one, read whole, the branch it sets so again and the one it skips calling no macro meaning a
 *  conditional (TeX expands none there), one its own text does not decide calling none at all; no other call whose meaning opens or
 *  closes a conditional */
function setsWhole(s: string, from: number, upto: number, ctx: Ctx, expands: (name: string) => boolean): boolean {
  for (let k = from; k >= 0 && k < upto; k++) {
    if (s[k] === '%') {
      k = skipComment(s, k)
      continue
    }
    if (s[k] !== '\\') continue
    const cmd = commandAt(s, k)
    const w = isConditional(cmd.name, ctx.ifs) ? cmd.name : conditionalMeaning(cmd.name, ctx)
    if (w === null) {
      if (callsConditional(s, k, cmd.end, ctx)) return false
      k = cmd.end - 1
      continue
    }
    const v = unlessBefore(s, k) ? null : conditionalValue(w, s, cmd.end)
    const inner = conditionalAt(
      s,
      cmd.end,
      upto,
      ctx.ifs,
      v === null ? undefined : v ? { first: expands } : { second: expands },
    )
    if (!inner) return false
    const live: [number, number] = v ? [inner.thenFrom, inner.thenTo] : [inner.elseFrom, inner.elseTo],
      dead: [number, number] = v ? [inner.elseFrom, inner.elseTo] : [inner.thenFrom, inner.thenTo]
    if (
      v === null
        ? callsConditional(s, cmd.end, inner.end, ctx)
        : !setsWhole(s, live[0], live[1], ctx, expands) || (dead[0] >= 0 && callsConditional(s, dead[0], dead[1], ctx))
    )
      return false
    k = inner.end - 1
  }
  return true
}
/**
 * The letter an \\ifmmode at s[i] sets in a paragraph's text (`end` past its name), where its \\else branch is one letter alone
 * (an accent and its letter, a letter command): TeX in text mode takes that branch, never the first, a math form of the same
 * letter (REVTeX's .bbl writes a name's accent both ways: `Louren\\ifmmode~\\mbox{\\c{c}}\\else \\c{c}\\fi{}o`, read with both
 * branches as "Louren ç ç o", 2610.20716v1); the spaces TeX skips after \\fi, and an empty group ending it, with it. With
 * where its source ends, or null
 */
function ifmmodeLetter(s: string, end: number, to: number, ctx: Ctx): Letter | null {
  const c = conditionalAt(s, end, to, ctx.ifs)
  if (!c || c.elseFrom < 0 || consumes(s, end, c.end)) return null
  const k = skipSpaces(s, c.elseFrom)
  let one: Letter | null = null
  if (s[k] === '\\') {
    const cmd = commandAt(s, k)
    one =
      accentLetter(s, cmd.end, cmd.name, c.elseTo, ctx.ownAccents) ||
      letterCommand(s, k, cmd.name, c.elseTo, ctx.ownLetters)
  } else if (s[k] === '{' && s[k + 1] === '\\') {
    const g = matchGroup(s, k),
      cmd = commandAt(s, k + 1)
    const inner =
      g > 0 &&
      g <= c.elseTo &&
      (accentLetter(s, cmd.end, cmd.name, g - 1, ctx.ownAccents) ||
        letterCommand(s, k + 1, cmd.name, g - 1, ctx.ownLetters))
    if (inner && inner.end === g - 1) one = { letter: inner.letter, end: g }
  }
  // (the branch the letter alone, up to its \\fi: a space after an accent's group is a word's end, `\\'{e} \\fi`, left to the walk)
  if (!one || one.end !== c.elseTo) return null
  let e = skipSpaces(s, c.end)
  if (s[e] === '\n') e = c.end
  if (s.startsWith('{}', e)) e += 2
  return e <= to ? { letter: one.letter, end: e } : null
}
/** where the walk's placeholder of a conditional's \\fi ends, its name ending at `at`: past what the walk reads with it as with
 *  any command it knows no roles of (commandArgs: its adjacent groups, `\\fi{}`; TeX's assignment syntax), so that a
 *  conditional read whole ends where its \\fi's placeholder did */
function fiEnd(s: string, at: number, to: number) {
  const args = commandArgs(s, at, 'fi', to)
  let e = args.end <= to ? args.end : at
  if (args.known) {
    const k = skipSpaces(s, e)
    if (s.startsWith('{}', k) && k + 2 <= to) e = k + 2
  }
  if (e === at && !(args.known && paperParams('fi', paper)?.length === 0)) {
    const m = s.slice(e, Math.min(to, e + 120)).match(ASSIGNMENT)
    if (m) e += m[0].length
  }
  return e
}
/** the control word that ends at `at` (branchEnd's \\fi, \\else, \\or) */
const commandBefore = (s: string, at: number) => /\\([A-Za-z]+)$/.exec(s.slice(Math.max(0, at - 6), at))?.[1]
/** whether s[from, to) holds words TeX would set: letters outside comments, math, commands' names and their arguments — but
 *  a font command's or a box's, whose argument is text (\\end{document}, \\url{…} hold no words; \\textbf{Final words} does) */
const wordsIn = (s: string, from: number, to: number) =>
  from < to &&
  /\p{L}{2}/u.test(
    s
      .slice(from, to)
      .replace(/(^|[^\\])%.*$/gm, '$1')
      .replace(/\$[^$]*\$/g, ' ')
      .replace(/\\([A-Za-z@]+)\*?((?:\s*\[[^\]]*\])*(?:\s*\{[^{}]*\})*)/g, (m: string, name: string, args: string) =>
        INLINE_TEXT.has(name) || CONTENT_BOX.has(name) || name === 'footnote' ? ` ${args} ` : ' ',
      ),
  )
/** a branch of nothing: no word, nothing out of line, no call */
const NO_BRANCH: BranchRun = { words: false, struct: false, calls: [] }
/**
 * s[from, to), a conditional's branch, read by the walk in a dry run: by the walk's own builder (its placeholders, its flush,
 * which joins an accent's letter with its word), in a shadow of the walk's context that keeps nothing it counts, numbers or
 * reads, inside the unit the conditional stands in, after its name — as the branch is read where the conditional is read as
 * its parts, in the walk's state there (its kind, a table's cell). What the walk would emit there, read off its output:
 * `words`, a text of two letters together (whatever made it: the text, a text argument the role table knows, a paper
 * macro's expansion, `\\'{e}t\\'{e}`'s letters joined into "été"); `struct`, whether it reads anything there otherwise than
 * inline (it ends that unit — a paragraph's end, a block, an environment, a heading, an inclusion —, sets a display, or
 * reads a file); `calls`, each call of the paper's macros it counts (ctx.called), which a conditional read whole counts all
 * the same (storedBodies: TeX sets either branch, and the macro's body stays a unit of its own)
 */
function probeBranch(s: string, from: number, to: number, b: Builder, ctx: Ctx): BranchRun {
  if (to <= from) return NO_BRANCH
  const sb = new Builder(b.file, [], b.src, b.macros, new Set())
  const outer: SourceUnit<WalkFile> = {
    file: b.file,
    kind: b.kind ?? 'para',
    start: from,
    end: from,
    pieces: [phPiece('')],
  }
  sb.kind = b.kind
  sb.cellMode = b.cellMode
  sb.cells = b.cells
  sb.cur = outer
  // (each display it sets, whatever unit it ends in: the builder's own record of them)
  let display = false
  const displays = sb.displays
  sb.displays = {
    add: (p) => {
      display = true
      return displays.add(p)
    },
    has: (p) => displays.has(p),
  }
  // (`dry`: what the conditionals inside it read as their parts add, by their own dry runs: probeConditional)
  const dry = { b: sb, words: false, struct: false },
    calls: [string, string | undefined][] = []
  const shadow: Ctx = {
    ...ctx,
    dry,
    called: (name, kind) => calls.push([name, kind]),
    fits: [],
    bibliography: [],
    floats: sb.floats!,
    visit: () => {
      dry.struct = true
    },
    visitFront: () => {},
    ends: new Map(ctx.ends),
    skipped: { ...ctx.skipped },
    dirs: [...ctx.dirs],
  }
  walk(s, from, to, sb, shadow)
  const ended = sb.cur !== outer
  sb.flush()
  const words =
    dry.words ||
    sb.units.some((u) => u.pieces.some((p) => p.t === 'text' && /\p{L}{2}/u.test(UTF8_LAX.decode(latin1Bytes(p.s)))))
  return { words, struct: dry.struct || ended || display, calls }
}
/** a conditional's branches' calls of the paper's macros (probeBranch), counted where the walk reads none of them itself: each
 *  `unsure`, as TeX may set it or not (storedBodies' expansions) */
const countCalls = (branches: readonly BranchRun[], ctx: Ctx) => {
  for (const r of branches) for (const [name, kind] of r.calls) ctx.called?.(name, kind, true)
}
/** each conditional's dry runs, by the project (its \\newif names, which every shadow of its context shares), its source, its
 *  place and what the walk's reading there depends on (probeConditional) */
const PROBED = new WeakMap<ReadonlySet<string>, Map<string, Map<string, [BranchRun, BranchRun]>>>()
/**
 * The dry runs of a conditional's branches (its name at s[i], its branches `c`), each read once however many walks pass it —
 * the dry run of a conditional around it, which reads it by them (`dry`), the walk after that, pairsOf's shadow —, so that
 * conditionals inside conditionals cost the walk their length and no more
 */
function probeConditional(s: string, i: number, c: Omit<Branches, 'end'>, b: Builder, ctx: Ctx) {
  let project = PROBED.get(ctx.ifs)
  // biome-ignore lint/suspicious/noAssignInExpressions: as written
  if (!project) PROBED.set(ctx.ifs, (project = new Map()))
  let bySource = project.get(s)
  // biome-ignore lint/suspicious/noAssignInExpressions: as written
  if (!bySource) project.set(s, (bySource = new Map()))
  const key = `${i} ${ctx.letters !== false} ${!!ctx.boxesUnread} ${ctx.expanding?.size ?? 0} ${b.kind} ${!!b.cellMode}`
  let r = bySource.get(key)
  if (!r)
    bySource.set(
      key,
      // biome-ignore lint/suspicious/noAssignInExpressions: as written
      (r = [
        probeBranch(s, c.thenFrom, c.thenTo, b, ctx),
        c.elseFrom >= 0 ? probeBranch(s, c.elseFrom, c.elseTo, b, ctx) : NO_BRANCH,
      ]),
    )
  return r
}
/**
 * A conditional's value where its own text decides it: \\iftrue, \\iffalse, \\if of two characters (an author's \\if 0 … \\fi around a
 * passage) and \\ifx of two characters; null for every other, which the paper's definitions or TeX's state decide (\\ifdefined,
 * \\ifcsname, a \\newif, \\ifx of commands, \\ifnum). Not asked of TeX, and not worked out from the paper's definitions:
 * the units are cut before any compile, the same on every reader, and following definitions through the files, their
 * groups and every \\let that clears one is TeX's own work
 */
function conditionalValue(name: string, s: string, end: number) {
  if (name === 'iftrue') return true
  if (name === 'iffalse') return false
  if (name === 'if' || name === 'ifx') {
    const two = ifChars(s, end)
    return two ? two[0] === two[1] : null
  }
  return null
}
/** the two characters \\if compares where both are characters (neither a command, a group, a parameter nor a comment),
 *  a space or a line's end after the first a space; else null */
function ifChars(s: string, end: number): [string, string] | null {
  const k = skipSpaces(s, end),
    a = s[k],
    b = s[k + 1]
  if (!a || /[\\{}%#\s]/.test(a) || !b || /[\\{}%#]/.test(b)) return null
  return [a, /\s/.test(b) ? ' ' : b]
}
/** whether e-TeX's \\unless stands right before the conditional at s[i], inverting its test */
const unlessBefore = (s: string, i: number) => /\\unless\s*$/.test(s.slice(Math.max(0, i - 12), i))
/** whether the walk's conditional at s[i] (`name` as read, `called` as written; its name ends at `end`) skips its first branch by its
 *  own text: \\iffalse, or a written \\if of two letters that differ, an author's way of commenting a passage out; never under
 *  \\unless, which inverts the test, nor an \\if of two equal letters, which sets its first branch (both read as any conditional) */
const skipsFirst = (name: string, called: string, s: string, i: number, end: number) =>
  !unlessBefore(s, i) &&
  (name === 'iffalse' ||
    (called === 'if' &&
      /^[ \t]*\n?[ \t]*[A-Za-z]{2}/.test(s.slice(end, end + 8)) &&
      conditionalValue('if', s, end) === false))
/** a conditional's value as the walk reads it where its own text decides it (conditionalValue), \\ifmmode in the walk's text,
 *  never math, false (TeX in text mode takes its \\else); under e-TeX's \\unless, which inverts the test, null: TeX's
 *  conservative reading, neither branch text (the #457 review's), never the branch TeX skips */
const walkedValue = (name: string, s: string, end: number, unless: boolean, ctx: Pick<Ctx, 'letters'>) =>
  unless ? null : name === 'ifmmode' && ctx.letters !== false ? false : conditionalValue(name, s, end)
/** where the tokens of the tests conditionalValue reads end (the then branch begins there): \\if's and \\ifx's two
 *  characters; any other's at its name */
/** whether s[from, to) holds what branchEnd cannot scan as TeX would: \\verb or inline code, a verbatim-like environment,
 *  or a definition (whose body TeX stores, its \\else and \\fi among it) */
const consumes = (s: string, from: number, to: number) =>
  /\\(?:verb|lstinline|mintinline|[gex]?def|let|(?:re)?newcommand|providecommand|DeclareRobustCommand|(?:New|Renew|Provide|Declare)DocumentCommand|(?:re)?newenvironment)(?![A-Za-z@])|\\begin\s*\{\s*(?:verbatim|Verbatim|lstlisting|minted|comment|alltt)/.test(
    s.slice(from, to),
  )
function testEnd(name: string, s: string, end: number) {
  const k = skipSpaces(s, end)
  return (name === 'if' || name === 'ifx') && ifChars(s, end) ? k + 2 : end
}
/** the conditional a paper's macro stands for where its meaning in force (Ctx.meanings) is one of TeX's conditionals and nothing
 *  else, no parameter (`\\def\\iffa{\\iffalse}`, `\\def\\iftr{\\iftrue}`): that conditional's name, which the walk reads it as;
 *  else null */
function conditionalMeaning(name: string, ctx: Pick<Ctx, 'meanings' | 'ifs'>): string | null {
  const m = ctx.meanings?.get(name)
  if (m === undefined || m === 'unsure' || m.params > 0 || m.delim !== null || m.opt) return null
  const w = /^\s*\\([A-Za-z@]+)\s*$/.exec(m.body)?.[1]
  return w !== undefined && w !== name && isConditional(w, ctx.ifs) ? w : null
}
/**
 * The conditional a call of a paper's macro at s[i] stands for (conditionalMeaning; its name ends at `end`) where the reader
 * reads that conditional whole as TeX does: its \\fi found before `to` (conditionalAt), nothing in its span TeX reads otherwise
 * than as tokens (consumes), and in each branch TeX sets (both, where its own text does not decide its test: conditionalValue,
 * `\\unless`) no call of a paper's macro whose meaning opens or closes a conditional (callsConditional). TeX expands such a call
 * in a branch it sets and counts the conditional it opens, where the scan (branchEnd) counts conditionals by their names alone and
 * would take an inner \\else or \\fi for this one's; in a branch it skips TeX expands nothing, and counts the call no more than
 * the scan does. Else null: the call is read as the paper's macro, as it was before any macro was read as a conditional
 */
function conditionalCall(called: string, s: string, i: number, end: number, to: number, ctx: Ctx): string | null {
  const w = conditionalMeaning(called, ctx)
  if (w === null) return null
  const c = conditionalAt(s, end, to, ctx.ifs)
  if (!c || consumes(s, end, c.end)) return null
  const value = unlessBefore(s, i) ? null : conditionalValue(w, s, end)
  const set: [number, number][] =
    value === null
      ? [
          [c.thenFrom, c.thenTo],
          [c.elseFrom, c.elseTo],
        ]
      : value
        ? [[c.thenFrom, c.thenTo]]
        : [[c.elseFrom, c.elseTo]]
  return set.some(([from, upto]) => from >= 0 && callsConditional(s, from, upto, ctx)) ? null : w
}
/** whether s[from, to) calls a paper's macro whose meaning in force opens or closes a conditional (unbalancedConditional), or
 *  one the reader cannot read ('unsure'); a name the scan counts as a conditional itself (TeX's, the paper's \\newif ones)
 *  apart */
function callsConditional(s: string, from: number, to: number, ctx: Pick<Ctx, 'meanings' | 'ifs'>): boolean {
  for (let k = from; k < to; k++) {
    if (s[k] === '%') {
      k = skipComment(s, k)
      continue
    }
    if (s[k] !== '\\') continue
    const { name, end } = commandAt(s, k)
    const m = ctx.meanings?.get(name)
    if (m !== undefined && !isConditional(name, ctx.ifs) && (m === 'unsure' || unbalancedConditional(m.body, ctx.ifs)))
      return true
    k = end - 1
  }
  return false
}
/** whether a body leaves open a conditional it opens, or holds a \\fi, \\else or \\or outside one of its own: a call of it opens
 *  or closes one where TeX expands it */
function unbalancedConditional(body: string, ifs: ReadonlySet<string>): boolean {
  let depth = 0
  for (const m of body.matchAll(/\\([A-Za-z@]+)/g)) {
    if (isConditional(m[1]!, ifs)) depth++
    else if (m[1] === 'fi') {
      if (depth-- === 0) return true
    } else if ((m[1] === 'else' || m[1] === 'or') && depth === 0) return true
  }
  return depth > 0
}
/** whether a body opens more of TeX's conditionals than it closes (`\\ifnum1=1 `, `\\iffalse`): a macro of such a meaning,
 *  set in a box of the probe's, skips or takes what follows the box as TeX's conditional does */
export function opensConditional(body: string, ifs: ReadonlySet<string> = new Set()): boolean {
  let depth = 0
  for (const m of body.matchAll(/\\([A-Za-z@]+)/g)) {
    if (m[1] === 'fi') depth--
    else if (isConditional(m[1]!, ifs)) depth++
  }
  return depth > 0
}
/** a control word TeX takes as a conditional, which a \\fi ends: TeX's own, the paper's \\newif ones, LaTeX's internal
 *  \\if@… — not etoolbox's \\ifdefempty{…}{…}{…} and the like, macros that no \\fi ends */
const isConditional = (name: string, ifs: ReadonlySet<string>) =>
  TEX_IFS.has(name) || ifs.has(name) || /^if@/.test(name)
/**
 * The paper's \\newif conditionals TeX resolves the same wherever it reads them: one set true or false (\\longtrue) only
 * where TeX surely acts on it, never in a definition's body, and always to the same value; one never set, false, as
 * \\newif leaves it. A Map of the conditional's name to its value; one set otherwise is not in it. With `until` (each text's
 * offset an assignment must stand before): the values PROVEN wherever the document's text runs, one set at or after its text's
 * bound (in the document's body, in a file it may input there) not in it
 */
function newifValues(texts: readonly string[], ifs: ReadonlySet<string>, until?: readonly number[]) {
  const set = new Map<string, Set<boolean> | null>()
  if (!ifs.size) return new Map()
  // only a file that sets one is read (a package's files mostly do not)
  const sets = new RegExp(
    String.raw`\\(?:${[...ifs].map((n) => n.slice(2).replace(/@/g, '\\@')).join('|')})(?:true|false)(?![A-Za-z@])`,
  )
  texts.forEach((t, k) => {
    if (!sets.test(t)) return
    for (const c of texCommands(t, { ifs })) {
      const m = /^(.+?)(true|false)$/.exec(c.name),
        name = m && `if${m[1]}`
      if (!name || !ifs.has(name)) continue
      if (c.inDef || !c.sure || (until && c.at >= (until[k] ?? 0))) {
        set.set(name, null)
        continue
      }
      if (set.get(name) !== null) (set.get(name) ?? set.set(name, new Set()).get(name)!).add(m[2] === 'true')
    }
  })
  const out = new Map<string, boolean>()
  for (const name of ifs) {
    const v = set.get(name)
    if (v === undefined) out.set(name, false)
    else if (v?.size === 1) out.set(name, [...v][0]!)
  }
  return out
}

/**
 * The comments of s, read forward: for a position, where the comment it is inside begins (the unescaped % before it on its
 * line, a backslash and the character after it a pair), or -1 where it is in none. What the reader has read of a line is carried
 * from one position asked to the next, never read again by scanning back to the line's start: a scan that asks at each command
 * or match in order reads each line once, however long. A position before the line read last (a look back past a line's end,
 * operandAt's) reads its own line from its start, once.
 * (CHANGED, round fb3: each position was read from its line's start, so that a macro's body or a file on one line was read
 * once per command or match, quadratic in the line)
 */
export function commentsIn(s: string): (at: number) => number {
  // (s[from, k) is read, no line break in it, `first` its first unescaped %, or -1; nothing read before the first position)
  let from = Number.POSITIVE_INFINITY,
    k = 0,
    first = -1
  return (at: number) => {
    if (at < from) {
      from = k = s.lastIndexOf('\n', at - 1) + 1
      first = -1
    }
    for (; k < at; k++) {
      const c = s[k]
      if (c === '\n') {
        from = k + 1
        first = -1
      } else if (first >= 0) continue
      // (a backslash pairs with the character after it, a line's end excepted: the line ends there all the same)
      else if (c === '\\') {
        if (s[k + 1] !== '\n') k++
      } else if (c === '%') first = k
    }
    return first >= 0 && first < at ? first : -1
  }
}
/** the names of each \\bibliography{…} in s[from, to) outside comments, in order (its required argument, split at commas) */
function bibliographiesIn(s: string, from: number, to: number) {
  const out: string[][] = [],
    comment = commentsIn(s)
  for (const m of s.slice(from, to).matchAll(/\\bibliography(?![A-Za-z@])/g)) {
    const at = from + m.index
    if (comment(at) >= 0) continue
    const { args } = argsAfter(s, at + m[0].length, 1)
    if (args[0]?.kind === 'req' && args[0].end <= to)
      out.push(
        s
          .slice(args[0].start + 1, args[0].end - 1)
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
      )
  }
  return out
}
/** each \\thanks or \\footnote in s[from, to), walked alone: a footnote unit of its own, with no paragraph around it */
function frontNotes(s: string, from: number, to: number, b: Builder, ctx: Ctx) {
  let past = from
  const comment = commentsIn(s)
  for (const m of s.slice(from, to).matchAll(/\\(?:thanks|footnote)(?![A-Za-z@])/g)) {
    const at = from + m.index
    if (at < past || comment(at) >= 0) continue
    const { args, end } = argsOfForm(s, at + m[0].length, unitForm(m[0].slice(1), ctx))
    if (!args.some((a) => a.kind === 'req')) continue
    frontNote(s, at, end, b, ctx)
    past = end
  }
}
/** a front-matter note, a unit with no mark: a class compares its notes' text (revtex sets two authors' equal
 *  "contributed equally" once), and a mark of its own would set the same note twice (2608.06233) */
function frontNote(s: string, at: number, end: number, b: Builder, ctx: Ctx) {
  const before = b.units.length
  walk(s, at, end, b, ctx)
  b.flush()
  for (const u of b.units.slice(before)) u.front = true
}
/** a row's end in an author block, at its top level: the tabular a class sets the block in (LaTeX's \\maketitle, the conference
 *  styles'). Not authblk's \\authorcr, which begins another row of names (its places are its \\affil's) */
const FRONT_ROW = /^(?:\\|newline|tabularnewline|cr|crcr)$/
/** an author's block's end, at its top level, the next block begun: LaTeX's \\and, NeurIPS' \\And and \\AND, llncs' \\and
 *  between institutes */
const FRONT_AND = /^(?:and|And|AND)$/
/** what may stand before a row's first text and is none of it: white space, a comment, a group's opening, a declaration of no
 *  argument (\\small, \\it: takesNone), a space of TeX's, a \\vspace or an \\hspace */
const ROW_LEAD =
  /^(?:\s+|%[^\n]*(?:\n|$)|\{|\\(?:vspace|hspace|vskip)\*?\s*\{[^{}]*\}|\\[,;:! ]|\\([A-Za-z@]+)(?![A-Za-z@]))/
/** an affiliation's mark opening a row (a numbered list of places, `$^1$University of X`): a superscript, IEEEtran's
 *  \\IEEEauthorrefmark, a style's \\affmark. A row of names sets its marks after each name, never before the first */
const MARK_FIRST =
  /^(?:\$\s*(?:\{\s*\})?\s*\^|\\\(\s*(?:\{\s*\})?\s*\^|\\(?:textsuperscript|IEEEauthorrefmark|affmark)(?![A-Za-z@]))/
/** the same mark after a name's last letter (`Marcelo Kuperman$^{3,4}$`, llncs's `Ann Lee\\inst{1}`): a row of names, wherever it
 *  stands in its block — names that run over two rows, their places set elsewhere (2608.14893's second row of names, read as a
 *  place; 2604.10456v1's names after `\\\\` each with its \\inst, read as places, no person to the one-person rule). A place opens
 *  with its mark, never sets one after its words */
const MARK_AFTER =
  /[^\s{$\\]\s*(?:\$\s*(?:\{\s*\})?\s*\^|\\\(\s*(?:\{\s*\})?\s*\^|\\(?:textsuperscript|IEEEauthorrefmark|affmark|inst)(?![A-Za-z@]))/
/** a row of an author block that opens with the word "and" (`\\\\and Rafael F. Schaefer, \\emph{Senior Member, IEEE}`, IEEEtran's
 *  journal form, 2610.21880v1): the list of names its row before broke, never a place */
const AND_FIRST = /^and(?![A-Za-z@])/
/** a row of an author block with what stands before its text taken off (ROW_LEAD) */
function rowText(src: string) {
  let t = src
  for (;;) {
    const m = ROW_LEAD.exec(t)
    // (a row's box, FRONT_BOXES, and its brace taken off as what stands before the text: `\\centerline{$^*$equal …` opens with its mark)
    if (!m || (m[1] !== undefined && !takesNone(m[1]) && !FRONT_BOXES.has(m[1]))) break
    t = t.slice(m[0].length)
  }
  return t
}
/** whether a row of an author block opens with an affiliation's mark (MARK_FIRST), what stands before its text aside */
function markFirst(src: string) {
  return MARK_FIRST.test(rowText(src))
}
/** an author block's row and block ends at its top level ({ at, end, and }), in order: no group, formula or environment is
 *  looked into (a row TeX ends inside a tabular of the block's own is that tabular's), nor a conditional (`ifs`, the paper's
 *  \\newif names; TeX's own): a row's end in one of its branches (`\\ifanonymous … \\\\ … \\else … \\fi`) is that branch's, and a
 *  cut there would part the \\if from its \\fi over two units, each written back with its own marks */
function frontEnds(
  s: string,
  from: number,
  to: number,
  ifs: ReadonlySet<string> = new Set(),
  rowEnds: ReadonlySet<string> | null = null,
) {
  const out: { at: number; end: number; and: boolean; note?: undefined }[] = []
  for (let k = from; k < to; ) {
    const c = s[k]
    if (c === '%') {
      k = skipComment(s, k) + 1
      continue
    }
    if (c === '{') {
      const e = matchGroup(s, k)
      k = e < 0 || e > to ? k + 1 : e
      continue
    }
    if (c === '$') {
      const e = mathEnd(s, k)
      k = e < 0 || e > to ? k + 1 : e
      continue
    }
    if (c !== '\\') {
      k++
      continue
    }
    const { name, end } = commandAt(s, k)
    if (isConditional(name, ifs)) {
      const e = branchEnd(s, end, to, ifs, { toFi: true })
      k = e < 0 ? end : e
      continue
    }
    if (name === '(' || name === '[') {
      const e = mathEnd(s, k)
      k = e < 0 || e > to ? end : e
      continue
    }
    if (name === 'begin') {
      const m = /^\s*\{([^}]+)\}/.exec(s.slice(end, to))
      if (m) {
        const [, after] = endOfEnv(s, end + m[0].length, m[1]!.trim())
        k = Math.min(Math.max(after, end), to)
        continue
      }
    }
    if (FRONT_ROW.test(name)) {
      // (LaTeX's \\\\, its star and its optional space with it)
      let e = end
      if (name === '\\') {
        if (s[e] === '*') e++
        const j = skipSpaces(s, e)
        if (s[j] === '[') {
          const g = matchGroup(s, j, '[', ']')
          if (g > 0 && g <= to) e = g
        }
      }
      out.push({ at: k, end: e, and: false })
      k = e
      continue
    }
    if (FRONT_AND.test(name)) {
      out.push({ at: k, end, and: true })
      k = end
      continue
    }
    // (a command of the paper's that ends the paragraph, as its every definition does: IJCAI's \\affiliations, frontRowEndsOf)
    if (rowEnds?.has(name)) {
      out.push({ at: k, end, and: false })
      k = end
      continue
    }
    k = end
  }
  return out
}
/**
 * A front-matter argument (docs/route/orphan-text.md §5, "Names"): its notes as frontNotes cuts them, and the text between them
 * units of an author block's kinds by what TeX sets it as. `role` 'names', a block that opens with the authors' names
 * (FRONT_NAMES: \\author): each author's block (between its top level's \\and, FRONT_AND) is the rows of the tabular the class
 * sets it in (FRONT_ROW), its names the first row and the rest its places — `Name\\thanks{…} \\\\ Department \\\\ University \\\\
 * \\texttt{e-mail}` —, but in a block whose places are a numbered list, each opening with its mark (`$^1$University of X`,
 * markFirst), the rows before the first such row are its names, however many (names that run over two rows), and a row that
 * holds an author's note (\\thanks, \\footnotemark) is names, a row an affiliation's mark opens never; 'places', a block
 * of places throughout (\\affil, \\affiliation, \\institute, \\address: places, its rows units of kind 'affiliation' each).
 * IEEEtran's \\IEEEauthorblockN and \\IEEEauthorblockA inside a block are their own (walk, FRONT_LINES). One written as keys and
 * values (elsarticle's organization={…}, city={…}) keeps its text, notes aside, unless it is places: then each value a unit of
 * its own (frontValues). An e-mail or a web address in any of them, an ORCID, a mark, stays as it is (keepAddresses, the
 * placeholders)
 */
function frontBlock(
  s: string,
  from: number,
  to: number,
  b: Builder,
  ctx: Ctx,
  role = 'names',
  call: { at: number; end: number } | null = null,
): undefined {
  // (an author command's argument, whoever calls it: a note in it is the block's, tieNotes; the labels a creator's text requests)
  if (b.within !== 'author') return inFront(b, 'author', () => frontBlock(s, from, to, b, ctx, role, call))
  if (role === 'names' && ctx.requested) requestsIn(s, from, to, ctx.requested, ctx)
  const callAt = call ? calledAfter(s, call, ctx) : undefined
  if (/(^|[,{\s])[A-Za-z]+\s*=\s*\{/.test(s.slice(from, to))) {
    if (role === 'places') frontValues(s, from, to, b, ctx)
    else frontNotes(s, from, to, b, ctx)
    return
  }
  // the notes, wherever they are in the argument (as frontNotes finds them), and the rows' and blocks' ends at its top level
  const notes: { at: number; end: number }[] = [],
    comment = commentsIn(s)
  for (const m of s.slice(from, to).matchAll(/\\(?:thanks|footnote)(?![A-Za-z@])/g)) {
    const at = from + m.index
    if ((notes.length && at < notes.at(-1)!.end) || comment(at) >= 0) continue
    const { args, end } = argsOfForm(s, at + m[0].length, unitForm(m[0].slice(1), ctx))
    if (args.some((a) => a.kind === 'req')) notes.push({ at, end })
  }
  const ends = frontEnds(s, from, to, ctx.ifs, ctx.frontRowEnds).filter(
    (e) => !notes.some((n) => e.at >= n.at && e.at < n.end),
  )
  // each block's rows and each row's kind
  const blocks: [number, number][][] = [[]]
  let start = from
  for (const e of ends) {
    blocks.at(-1)!.push([start, e.at])
    start = e.end
    if (e.and) blocks.push([])
  }
  blocks.at(-1)!.push([start, to])
  const kindAt: [number, string][] = []
  for (const rows of blocks) {
    const led = rows.map(([x, y]) => markFirst(s.slice(x, y))),
      marked = led.indexOf(true)
    // (a row of names: the block's first, every row before its numbered places where it has them, a row that holds an
    // author's note, which LaTeX's \\thanks is and a note's mark sets after a name, and a row that sets an affiliation's mark
    // after a name (MARK_AFTER) or opens with "and" (AND_FIRST); never one an affiliation's mark opens)
    const noted = ([x, y]: [number, number]) =>
      notes.some((n) => n.at >= x && n.at < y) || /\\footnotemark(?![A-Za-z@])/.test(s.slice(x, y))
    // biome-ignore lint/suspicious/useIterableCallbackReturn: as written
    rows.forEach((row, r) =>
      kindAt.push([
        row[0],
        role === 'names' &&
        !led[r] &&
        (r === 0 ||
          (marked >= 0 && r < marked) ||
          noted(row) ||
          MARK_AFTER.test(s.slice(row[0], row[1])) ||
          AND_FIRST.test(rowText(s.slice(row[0], row[1]))))
          ? 'author'
          : 'affiliation',
      ]),
    )
  }
  const kindOf = (at: number) => kindAt.findLast(([x]) => x <= at)?.[1] ?? 'affiliation'
  // (the units' numbers: what PIPELINE 29 cut the text between two notes into, its walk as one author block's (olderUnits), keeps
  // its units' numbers — each of its units' the first unit cut inside its range, then the first left, in order —, and every
  // other unit cut there is `later`, numbered after every other unit of the source (entriesLast), so that no unit's number
  // moves: a translation held by a unit's number is still that unit's)
  let span: SourceUnit<WalkFile>[] = [],
    spanFrom = from
  const made: SourceUnit<WalkFile>[] = []
  const unit = (x: number, y: number) => {
    if (y <= x) return
    b.flush()
    const saved = b.kind,
      before = b.units.length
    b.kind = kindOf(x)
    walk(s, x, y, b, ctx)
    b.flush()
    b.kind = saved
    span.push(...b.units.slice(before))
    made.push(...b.units.slice(before))
  }
  const close = (at: number) => {
    // (a unit nested in another, a note inside a row's group, goes where its own unit goes: none of the numbering)
    const top = topUnits(span),
      older = olderUnits(s, spanFrom, at, b, ctx),
      kept = new Set()
    for (const [x, y] of older) {
      const u = top.find((v) => !kept.has(v) && v.start >= x && v.start < y) ?? top.find((v) => !kept.has(v))
      if (u) kept.add(u)
    }
    for (const u of top) if (!kept.has(u)) u.later = true
    span = []
  }
  // the text between the cuts, each a unit of its row's kind; a note a front note
  let past = from
  for (const c of [...notes.map((n) => ({ ...n, note: true })), ...ends].sort((p, q) => p.at - q.at)) {
    if (c.at < past) continue
    unit(past, c.at)
    if (c.note) {
      close(c.at)
      frontNote(s, c.at, c.end, b, ctx)
      spanFrom = c.end
    }
    past = c.end
  }
  unit(past, to)
  close(to)
  // (the block each unit was cut from, and its whole text: what a class compares, frontMarks; beside the unit, never in it, so
  // that no unit's pieces, nor a unit that nests it, carry it: the unit's hash)
  const block = { text: s.slice(from, to) }
  for (const u of made) BLOCK_OF.set(u, block)
  // (the calls the marked compile states, each on the first unit after it: the call's own command where another author's call
  // ended right before it, and each author's \\and inside the block — layoutMarking's \\axtcall, CALLED_AT)
  const top = topUnits(made)
  const states = (at: number, after: number) => {
    const u = top.find((v) => v.start >= after)
    if (u && !CALLED_AT.has(u)) CALLED_AT.set(u, at)
  }
  if (callAt !== undefined) states(callAt, from)
  for (const e of ends) if (e.and) states(e.at, e.end)
  // (and the end of each note's call that marks text before it in its row, a \\thanks between two names: the mark the note set
  // is that text's, the unit after it the next one's. Not a note that opens its row: its mark, set before the name, is the
  // name's lead)
  const rows = blocks.flat()
  for (const n of notes) {
    const row = rows.find(([x, y]) => n.at >= x && n.at < y)
    if (row && top.some((v) => v.start >= row[0] && v.start < n.at)) states(n.end, n.end)
  }
}
/**
 * Where the marked compile states an author's call (marks/marks.ts CALL_TEX's \\axtcall, the point `<i>c` TeX sets there in
 * horizontal mode alone), by the first unit after it: an author block's command in the document (\\icmlauthor, an \\author of a
 * class that sets it where it stands) right after another's, white space and comments alone between — ICML's names, each a call
 * of its own in one paragraph, its marks set after its name —, and each \\and that opens an author's block inside one (LaTeX's
 * \\author, NeurIPS' \\And). Each a source offset, in the unit's file. What TeX sets between an author's end mark and the next
 * author's call is the author's (its trail: the engine's locate), what after it the next author's (its lead: own/own.ts): no
 * gap tells them apart, a thin space or a word space (2611.03953v2's names, 2610.10069v1's \\thanks mark before its \\and). A call
 * in the preamble states none (frontMatter: TeX sets nothing there, and a class stores what it sets later and whole, its
 * separators its own — 2604.14228v3's \\addtolist), the \\and inside its argument still
 */
const CALLED_AT = new WeakMap<SourceUnit<WalkFile>, number>()
export const calledAt = (u: SourceUnit<WalkFile>): number | undefined => CALLED_AT.get(u)
/** the offset of an author block's call (`call`: its command's start and its arguments' end) where another author call ended
 *  right before it in the same text, white space and comments alone between; this call noted for the next */
function calledAfter(s: string, call: { at: number; end: number }, ctx: Ctx) {
  const last = ctx.frontCall
  ctx.frontCall = { s, end: call.end }
  return last?.s === s && last.end <= call.at && /^(?:\s|%[^\n]*(?:\n|$))*$/.test(s.slice(last.end, call.at))
    ? call.at
    : undefined
}
/** an author block's unit's block (frontBlock): its command's whole argument, by unit */
const BLOCK_OF = new WeakMap<SourceUnit<WalkFile>, { text: string }>()
/** the units of a list no other of it nests */
const topUnits = <F extends WalkFile>(list: readonly SourceUnit<F>[]) => {
  const nested = new Set(list.flatMap((u) => u.pieces.filter((p) => p.t === 'nested').map((p) => p.unit)))
  return list.filter((u) => !nested.has(u))
}
/** the pairs the walk counts over s[from, to) without the letters it makes of a letter command and of \\ifmmode (ctx.letters
 *  false: PIPELINE 30's reading), walked in a shadow of the walk's context and builder: what a span read as one letter now
 *  spends of the pairs' ids, as a group around an accent spends its own, so that every pair after it keeps its id (a copy's
 *  translations are found again by the units' pieces: @readarxiv/translate askedOf) */
function pairsOf(s: string, from: number, to: number, b: Builder, ctx: Ctx) {
  // (a dry run keeps no pair: probeBranch)
  if (to <= from || ctx.dry?.b === b) return 0
  const shadow: Ctx = {
    ...ctx,
    letters: false,
    called: null,
    fits: [],
    bibliography: [],
    floats: new Set(),
    visit: () => {},
    visitFront: () => {},
    ends: new Map(ctx.ends),
    skipped: { ...ctx.skipped },
    dirs: [...ctx.dirs],
  }
  const sb = new Builder(b.file, [], s, ctx.bodies, shadow.floats)
  if (b.inFloat) sb.inFloat = b.inFloat
  sb.kind = b.kind
  walk(s, from, to, sb, shadow)
  sb.flush()
  return sb.pairId
}
/**
 * Whether the walk reads s[from, to), the argument of a soul call soul sets itself (soulSets), as pieces of the unit it stands in
 * and nothing else, each one soul's scan takes as it stands or as a box: its text; a tie; a formula `$…$`; an `\mbox{…}` or
 * `\hbox{…}`, whatever the walk reads inside it; a face command's pair of SOUL_FACES round pieces so. Read by the walk itself in
 * a dry run, as probeBranch reads a branch (its builder, inside the unit, in a shadow of the context that keeps nothing it
 * counts, numbers or reads): anything else the walk makes there — the accent it keeps a placeholder (an unsettable letter), a
 * paper's macro, a unit's end — and the call is one placeholder, as before. Its pieces read as the unit's own are once its walk
 * ends (Builder.flush: keepAddresses, an entry's keepNumbers): text those passes make a placeholder (an e-mail or a web address,
 * an ORCID, an entry's number) is no text of soul's scan but a piece the marking boxes with its marks, a box soul's lines never
 * break where the paper's compile broke the address: the call one placeholder, as before. And its text holds a letter or digit,
 * which its glyphs are found by
 */
function soulRead(s: string, from: number, to: number, b: Builder, ctx: Ctx): boolean {
  soulReads++
  const sb = new Builder(b.file, [], b.src, b.macros, new Set())
  const outer: SourceUnit<WalkFile> = { file: b.file, kind: b.kind ?? 'para', start: from, end: from, pieces: [] }
  sb.kind = b.kind
  sb.cellMode = b.cellMode
  sb.cells = b.cells
  sb.cur = outer
  const shadow: Ctx = {
    ...ctx,
    dry: { b: sb, words: false, struct: false },
    called: null,
    fits: [],
    bibliography: [],
    floats: sb.floats!,
    visit: () => {},
    visitFront: () => {},
    ends: new Map(ctx.ends),
    skipped: { ...ctx.skipped },
    dirs: [...ctx.dirs],
  }
  walk(s, from, to, sb, shadow)
  if (sb.cur !== outer || sb.units.length) return false
  const read = keepAddresses(outer.pieces)
  // (each open's kind, a box's or a face's, while it stands open; the box's pieces soul sets in its `\hbox`, whatever they are)
  const open: boolean[] = []
  let boxes = 0
  // (whether its text holds a letter or digit, in a box or a face too: what the located ink finds a group's glyphs by
  // (locate/group-style.ts groupLettersOf), and a soul group's ground by them. A call of marks alone, or of a formula alone,
  // is found nowhere, and its ground would stay under the unit's translated words: one placeholder, as before)
  let anchored = false
  for (const p of BIB_KINDS.has(outer.kind) ? keepNumbers(read) : read) {
    if (p.t === 'text') anchored ||= /[\p{L}\p{N}]/u.test(UTF8_LAX.decode(latin1Bytes(p.s)))
    if (p.t === 'open') {
      const box = /^\\[mh]box\s*\{$/.test(p.src)
      if (!boxes && !box && !SOUL_FACES.has(/^\\([A-Za-z]+)\s*\{$/.exec(p.src)?.[1] ?? '')) return false
      open.push(box)
      if (box) boxes++
    } else if (p.t === 'close') {
      if (open.pop()) boxes--
    } else if (
      !boxes &&
      p.t !== 'text' &&
      !(p.t === 'ph' && (p.src === '~' || /^\$(?!\$)[\s\S]*\$$/.test(p.src) || /^\\[mh]box\s*\{[\s\S]*\}$/.test(p.src)))
    )
      return false
  }
  return anchored
}
/** the ranges of the units PIPELINE 29 cut the text of an author block between two notes into (its walk whole, of kind
 *  author), walked in a shadow of the walk's context and builder, so that nothing it counts, numbers or reads (a call of the
 *  paper's macro, a table's number, a file) is counted twice */
function olderUnits(s: string, from: number, to: number, b: Builder, ctx: Ctx): [number, number][] {
  if (to <= from) return []
  // (`boxesUnread`: PIPELINE 29's walk read no row's box, FRONT_BOXES, so that the units a \\centerline row is cut into now are
  // all `later`, every other unit keeping its number: 2010.11929v2's footnote stays u1)
  const shadow: Ctx = {
    ...ctx,
    called: null,
    fits: [],
    bibliography: [],
    floats: new Set(),
    visit: () => {},
    visitFront: () => {},
    ends: new Map(ctx.ends),
    skipped: { ...ctx.skipped },
    dirs: [...ctx.dirs],
    boxesUnread: true,
  }
  const out: SourceUnit<WalkFile>[] = [],
    sb = new Builder(b.file, out, s, ctx.bodies, shadow.floats)
  if (b.inFloat) sb.inFloat = b.inFloat
  sb.kind = 'author'
  walk(s, from, to, sb, shadow)
  sb.flush()
  return topUnits(out).map((u): [number, number] => [u.start, u.end])
}
/** a key of an affiliation's values whose value is no prose: a postcode, elsarticle.cls's `postcode` (its \affiliation's keys) */
const CODE_KEY = /^postcode$/i
/** an affiliation written as keys and values (elsarticle's \\affiliation[a]{organization={Department of X}, city={Paris},
 *  country={France}}, which the class prints one value after another): each value with a word in it a unit of places of its
 *  own, its marks inside the value's braces, where the class keeps the value's tokens as they are; the keys, the separators,
 *  a postcode (CODE_KEY) and a value of no word as they are, and its notes as frontNotes cuts them */
function frontValues(s: string, from: number, to: number, b: Builder, ctx: Ctx) {
  frontNotes(s, from, to, b, ctx)
  const block = { text: s.slice(from, to) },
    comment = commentsIn(s)
  for (const m of s.slice(from, to).matchAll(/(?:^|[,{\s])([A-Za-z]+)\s*=\s*\{/g)) {
    const open = from + m.index + m[0].length - 1
    if (comment(open) >= 0 || CODE_KEY.test(m[1]!)) continue
    const close = matchGroup(s, open)
    if (
      close < 0 ||
      close > to ||
      !wordsIn(s, open + 1, close - 1) ||
      /\\(?:thanks|footnote)(?![A-Za-z@])/.test(s.slice(open, close))
    )
      continue
    b.flush()
    const saved = b.kind,
      before = b.units.length
    b.kind = 'affiliation'
    walk(s, open + 1, close - 1, b, ctx)
    b.flush()
    b.kind = saved
    // (no unit before PIPELINE 30's: each numbered after every other, frontBlock's `later`; its block the argument, frontMarks)
    for (const u of topUnits(b.units.slice(before))) u.later = true
    for (const u of b.units.slice(before)) BLOCK_OF.set(u, block)
  }
}
/** a command's text and content arguments (commandArgs, `known`), walked: within a paragraph each one a pair around its
 *  text, the command's other arguments kept with the pair's open or close; one that holds paragraphs, a figure or a
 *  table ends the paragraph before the command and is walked as an environment's body is, the command's own source left
 *  as it stands (\\IfFileExists{…}{\\begin{figure}…}{}, whose caption stayed in English: 2608.28697) */
function walkArgs(s: string, i: number, end: number, walked: readonly CallArg[], b: Builder, ctx: Ctx) {
  // (each argument a group of TeX's: a caption type its \\captionsetup sets ends with it)
  const groupType = b.captype
  walkArgsIn(s, i, end, walked, b, ctx)
  b.captype = groupType
}
function walkArgsIn(s: string, i: number, end: number, walked: readonly CallArg[], b: Builder, ctx: Ctx) {
  // content given as an optional argument is set apart from the paragraph: \\twocolumn[…], ICML's title block and a
  // CVPR teaser's figure across the page's top
  if (walked.some((a) => a.shape === '[' || holdsBlock(s.slice(a.start + 1, a.end - 1)))) {
    b.flush()
    for (const a of walked) {
      const before = b.units.length
      walk(s, a.start + 1, a.end - 1, b, ctx)
      b.flush()
      if (a.shape === '[') for (const u of b.units.slice(before)) u.bracketed = true
    }
    return
  }
  let from = i
  walked.forEach((a, k) => {
    // (an argument after one whose walk ended the paragraph — an \\input in it, read as a file of its own — is walked as a
    // body is: a pair opened there would begin a unit between two of the command's arguments, where the marked original
    // writes the unit's line probe, which TeX then reads as the next argument. 2610.37818v1's
    // \\IfFileExists{…}{\\input{…}}{\\figph{…}}: the probe was the branch TeX drops, the placeholder it never sets was set,
    // Figure 6 grew by its box and the paper by a page)
    if (k > 0 && !b.cur) {
      walk(s, a.start + 1, a.end - 1, b, ctx)
      b.flush()
      from = a.end
      return
    }
    const id = b.open(s.slice(from, a.start + 1), from)
    walk(s, a.start + 1, a.end - 1, b, ctx)
    const last = k === walked.length - 1
    b.close(id, last ? s.slice(a.end - 1, end) : s[a.end - 1]!, last ? end : a.end)
    from = a.end
  })
}
/** the running heads' commands: their text, short and set on every page, is kept as it is — a mark in it would be set
 *  on every page (llncs' \\titlerunning, a token register, made a marked unit with its leading, and 2608.10091's zh final
 *  two pages longer): latex.ltx's \\markboth and \\markright, llncs.cls's \\titlerunning, \\authorrunning, \\toctitle, \\tocauthor */
const RUNNING_HEADS = new Set(['markboth', 'markright', 'titlerunning', 'authorrunning', 'toctitle', 'tocauthor'])
/** hyperref's \\texorpdfstring{TeX}{PDF}: the first argument the text typeset, the second the bookmark's string, kept with the
 *  command as it is. The role table leaves both untyped (LaTeXML's prototype), so the call was one placeholder, and a heading
 *  wholly one no unit: 13 of 2307.16209's 14 */
const PDF_STRING = new Set(['texorpdfstring'])
/** the conditionals TeX reads as a macro's arguments, no \\fi (etoolbox's, ifthen's \\ifthenelse; the role table's branches
 *  of content, arg-roles.ts): read as TeX's own conditionals are (§18.40): undecided before the compile, a branch that alone
 *  holds words walked as content, which the compile says TeX set or not (its marks set or never met); where both hold words,
 *  neither is the translator's — the call one placeholder, as a command the table does not know is, counted (`ifUnknown`);
 *  where neither does, one placeholder as before */
const BRACE_CONDITIONALS = new Set([
  'ifdefempty',
  'ifdefvoid',
  'ifdef',
  'ifundef',
  'ifdefstring',
  'ifcsdef',
  'ifcsundef',
  'ifcsempty',
  'ifcsvoid',
  'ifbool',
  'iftoggle',
  'ifstrequal',
  'ifstrempty',
  'ifblank',
  'notblank',
  'ifthenelse',
])
/** the parameters of a theorem-like environment: its title, optional */
const THEOREM_PARAMS = paramsOf('[t')
/**
 * An environment's arguments after its \\begin{name}: those its definition takes — the paper's own (\\newenvironment's
 * count), a theorem's optional title, else the role table's (arg-roles.ts environmentParams) — and any optional ones
 * after them, which a package may add (enumitem's keys after a list's \\begin); else, an environment nothing defines,
 * every adjacent group. Their end, and `title`, a theorem's: its optional argument, unless that is a list of keys
 * (thmtools' name=…, label=…)
 */
function envArgs(s: string, at: number, to: number, env: string, ctx: Ctx): { end: number; title: RoleArg | null } {
  const params =
    ctx.envs.get(env) ??
    (ctx.theorems.has(env) ? THEOREM_PARAMS : null) ??
    (ctx.ownEnvs.has(env) || isLineEnv(env, ctx.lineEnvs) ? null : environmentParams(env, paper?.bindings ?? null))
  const r = params && readArgs(s, at, params, to)
  if (!r?.complete) return { end: argsAfter(s, at).end, title: null }
  let end = r.end
  for (;;) {
    const k = skipSpaces(s, end)
    if (s[k] !== '[') break
    const e = matchGroup(s, k, '[', ']')
    if (e < 0 || e > to) break
    end = e
  }
  const t = r.args.find((a) => a.role === 't' && a.shape === '[')
  return { end, title: t && !/^\s*[A-Za-z][\w\s-]*=/.test(uncommented(s.slice(t.start + 1, t.end - 1))) ? t : null }
}
/**
 * A front matter command (FRONT_ROLES, the role table's hooks), in the preamble or the body: the argument its hook takes
 * walked by what it is — a title or subtitle a heading, names and places an author block (frontBlock), a note a front
 * note, an abstract or keywords a unit of their kind, a line of prose (a dedication, a date) a front unit —, its other
 * arguments as they are. Where the table knows its parameters the hook's is found by its index, else it is its n-th
 * required argument or its last. Its end, or -1 where it has no such argument
 */
function frontCommand(
  s: string,
  at: number | null,
  end: number,
  name: string,
  to: number,
  b: Builder,
  ctx: Ctx,
  { front = false } = {},
) {
  const [role, n] = FRONT_ROLES[name]!
  const call = commandArgs(s, end, name, to)
  const reqs = call.args.filter((a) => a.kind === 'req' && s[a.start] === '{')
  const arg = call.known ? call.args.find((a) => a.param === n - 1 && s[a.start] === '{') : (reqs[n - 1] ?? reqs.at(-1))
  if (!arg) return -1
  b.flush()
  const from = arg.start + 1,
    upTo = arg.end - 1,
    saved = b.kind,
    before = b.units.length,
    outer = b.within
  inFront(b, role, () => {
    if (role === 'author') frontBlock(s, from, upTo, b, ctx, roleOf(name), at === null ? null : { at, end: call.end })
    else if (role === 'note' || role === 'prose') {
      b.kind = role === 'note' ? 'footnote' : 'para'
      walk(s, from, upTo, b, ctx)
      b.flush()
      b.kind = saved
      for (const u of b.units.slice(before)) u.front = true
    } else {
      b.kind = role === 'abstract' ? 'abstract' : 'heading'
      b.title = role === 'title'
      walk(s, from, upTo, b, ctx)
      b.flush()
      b.title = false
      b.kind = saved
    }
  })
  // (a note command's: the author block's where its argument stands in an author's, or its binding attaches it to one, by its
  // label its optional argument (elsarticle's \\cortext[key]{…}) or, a name's label (`fuzzy`), its text: tieNotes)
  if (role === 'note') {
    const opt = call.args.find((a) => a.kind === 'opt' && s[a.start] === '[')
    const key =
      noteAttachOf(name, paper?.bindings ?? null) === 'label:fuzzy'
        ? s.slice(from, upTo)
        : opt
          ? s.slice(opt.start + 1, opt.end - 1).trim()
          : null
    tieNotes(
      b.units.slice(before).filter((u) => u.kind === 'footnote'),
      name,
      key,
      b,
      outer,
    )
  }
  if (front) for (const u of b.units.slice(before)) u.front = true
  return call.end
}
/** the steps the walk has taken while this module is loaded (each character, group or command it reads, in any of its walks,
 *  dry runs among them): its cost, which a test holds to the source's length */
let walkSteps = 0
export const walkStepCount = () => walkSteps
/** a tabular nested in a table's cell, read as the lines of that cell's text where it is one column of several rows (§18.75):
 *  its begin and end a pair round them, walked, and true; else false, the walk reads it as before. `endText` the walk's own */
function nestedCellLines(
  s: string,
  i: number,
  afterBegin: number,
  bodyEnd: number,
  afterEnd: number,
  env: string,
  b: Builder,
  ctx: Ctx,
  endText: () => void,
): boolean {
  if (TABLE_ENVS.test(env) && ctx.tables && b.cellMode && inGridCell(b, s, i)) {
    const argsEnd = tableArgsEnd(s, afterBegin, bodyEnd, env, ctx),
      rows = tableGrid(s, argsEnd, bodyEnd, ctx.rowEnds, ctx.rowEndsAfter).filter((c) =>
        /\S/.test(s.slice(c.start, c.end)),
      )
    if (rows.every((c) => c.col === 0 && c.span === 1) && rows.some((c) => c.row > 0)) {
      endText()
      const id = b.open(s.slice(i, argsEnd), i)
      walk(s, argsEnd, bodyEnd, b, ctx)
      b.close(id, s.slice(bodyEnd, afterEnd), afterEnd)
      return true
    }
  }
  return false
}
/** an environment the walk reads inside the unit it stands in, walked, and true (a tabular of one column nested in a cell,
 *  nestedCellLines; one written in a bibliography's entry, entryEnvironment); else false, the walk reads it as before */
const inUnitEnvironment = (...a: Parameters<typeof nestedCellLines>): boolean =>
  nestedCellLines(...a) || entryEnvironment(...a)
/** an environment written in a bibliography's entry, of none of the kinds the walk reads apart (a table, a picture, a float, a
 *  theorem, whose title is a heading of its own, one skipped): part of the entry, its begin and end a pair round its body in the entry's unit, walked, and true; else false, the
 *  walk reads it as before. An entry is one unit from its \\bibitem to the next (bibliography); the environments its packages
 *  write there set no paragraph: apacite's APACrefauthors (`\\begingroup \\APACrefauthstyle` … `\\endgroup`), APACrefURL,
 *  APACrefDOI, Springer Nature's barticle, bbook, bchapter, botherref (its style's head: `\\def\\barticle#1{#1}`). Read as a
 *  unit of its own, the entry is cut after its authors and the rest of it, no word outside a command's argument, is no unit at
 *  all. `endText` the walk's own */
function entryEnvironment(
  s: string,
  i: number,
  afterBegin: number,
  bodyEnd: number,
  afterEnd: number,
  env: string,
  b: Builder,
  ctx: Ctx,
  endText: () => void,
): boolean {
  if (
    !BIB_KINDS.has(b.kind) ||
    TABLE_ENVS.test(env) ||
    ctx.tblrEnvs.has(env) ||
    ctx.tableWraps?.has(env) ||
    SKIP_ENVS.test(env) ||
    ctx.skipEnvs.has(env) ||
    FLOAT_ENVS.test(env) ||
    ctx.theorems.has(env) ||
    env === 'tikzpicture' ||
    env === 'thebibliography'
  )
    return false
  endText()
  const argsEnd = envArgs(s, afterBegin, bodyEnd, env, ctx).end
  const id = b.open(s.slice(i, argsEnd), i)
  walk(s, argsEnd, bodyEnd, b, ctx)
  b.close(id, s.slice(bodyEnd, afterEnd), afterEnd)
  return true
}
/** an \\input, \\include, \\subfile or one of import.sty's commands at `end` (past its name): the file it names walked as a file
 *  of its own (Ctx.visit); the index past its arguments */
function fileCommand(name: string, s: string, end: number, b: Builder, ctx: Ctx): number {
  const { args, end: e } = argsAfter(s, end, IMPORTS.has(name) ? 2 : 1)
  const [a, f] = args.map((x) => s.slice(x.start + 1, x.end - 1).trim())
  // import.sty: \import{dir}{file} reads dir/file and puts dir first on the path an \input in it is looked for on,
  // \subimport the same from the directory imported last; subfiles loads \subfile{dir/file} by \subimport{dir}{file}
  // (the file read inside a float is the float's: its units in `inFloat`, as TeX sets them there)
  // (the directory these put on the path is the name's own, written out: one a macro gives, \\subfile{\\chapterfile} or
  // \\import{\\dir}{file}, is read nowhere, since the file's nested \\input would be looked for from the unexpanded one)
  const imported = (dir: string, file: string) => ctx.visit(file, [normalizePath(dir), ...ctx.dirs], b.inFloat)
  if (IMPORTS.has(name)) {
    if (f !== undefined && !NAME_MACRO.test(a!)) imported(IMPORTS.get(name) ? `${ctx.dirs[0] ?? ''}/${a}` : a!, f)
  } else if (name === 'subfile') {
    if (a && !NAME_MACRO.test(a))
      imported(`${ctx.dirs[0] ?? ''}/${a.slice(0, a.lastIndexOf('/') + 1)}`, a.slice(a.lastIndexOf('/') + 1))
  } else if (a) ctx.visit(a, ctx.dirs, b.inFloat)
  return e
}
/**
 * Where a call of the paper's macro ends the paragraph TeX is setting, at its body's top level (resolveParEnds): `before` its
 * prose, the unit ending before the call, as at a written \par; `after` it, after the call; both, or neither (null). Where the
 * reader's unit is a paragraph of TeX's (PAR_UNITS): not a table's cell, whose grid bounds it, nor a heading's, a caption's or an
 * author block's, whose own readings do
 */
function callEndsParagraph(macro: Macro, b: Builder): { before: boolean; after: boolean } | null {
  if (b.cellMode || b.within === 'author' || !PAR_UNITS.has(b.kind ?? 'para')) return null
  return macro.parBefore || macro.parAfter ? { before: !!macro.parBefore, after: !!macro.parAfter } : null
}
/**
 * Whether a command ends the paragraph TeX is setting, as \par does: one of TeX's vertical commands (VERTICAL_COMMANDS), which
 * the unit ends before and reads again as the next one's head, which the start mark passes over, its ink the original's. Read
 * inside the unit, 2610.21765v1 p3's `{\bf Protocol …} \vspace{…} \hrule \vspace{…} \textbf{Procedure}` was one unit of two of
 * TeX's paragraphs, the rule between them drawn as an inline element of its translation; before the text, as the rules over that
 * title, nothing ends (the caller's). A name the paper defines is its own command. LaTeX's \medbreak family (PAR_COMMANDS) and the
 * paper's macros of no argument that end a paragraph (parNamesOf) so too, but not in an author block's own text, whose reading
 * bounds its units otherwise: jmlr2e's block separator `\AND` skips vertically, and read as a paragraph's end there the block's
 * walk numbered its units otherwise, 2608.08872v1's marked TeX moving with no unit's text
 */
function commandEndsParagraph(name: string, b: Builder, ctx: Ctx): boolean {
  if (VERTICAL_COMMANDS.has(name)) return !ctx.macros.has(name)
  if (b.within === 'author' || AUTHOR_KINDS.has(b.kind ?? '')) return false
  return PAR_COMMANDS.has(name) ? !ctx.macros.has(name) : !!ctx.parNames?.has(name)
}
/**
 * The walk's reading of a call at s[i] of the paper's macro `name` (its name ending at `end`) that stands for an environment's
 * boundary (boundaryAt: what its body, its arguments given, does with \\begin and \\end, never its name): its call cuts the
 * text as the written \\begin{…} or \\end{…} would. A display's, a math environment's or a skipped one's opening, to its end
 * (written, or a macro that closes it: envEnd), one placeholder, a display's ending where its closing begins (PhPiece.closes);
 * a display set whole around a delimited argument the same; one closed, the unit ends as at \\end: `{ at }`, where the walk goes
 * on. Any other environment opened: `{ opened }`, read by the walk as the written \\begin is (its own arguments read after the
 * call only where the body writes nothing after its \\begin{…}). Kept a placeholder inside the paragraph, TeX set no ink for the
 * call, and the unit could not be proven (lay/entry.ts unproven). Null where the call stands for none; undefined where the
 * reading cannot tell
 */
function boundaryCut(
  s: string,
  i: number,
  end: number,
  name: string,
  to: number,
  b: Builder,
  ctx: Ctx,
  endText: () => void,
  endUnit: () => void,
):
  | { at: number; opened?: undefined }
  | { opened: { env: string; afterBegin: number; argsInBody: boolean }; at?: undefined }
  | null
  | undefined {
  const bound = boundaryAt(s, end, name, to, ctx)
  if (!bound) return bound
  if (bound.side === 'end') {
    endUnit()
    return { at: bound.end }
  }
  const display = displayEnv(bound.env) || ctx.displayEnvs.has(bound.env)
  if (bound.side === 'whole') {
    endText()
    b.ph(s.slice(i, bound.end), i, bound.end, display, undefined, bound.close - i)
    return { at: bound.end }
  }
  if (MATH_ENVS.test(bound.env) || display || SKIP_ENVS.test(bound.env) || ctx.skipEnvs.has(bound.env)) {
    // (no end found where this reading looks: the call read as before, the old shorthand's reading included)
    const [close, past] = envEnd(s, bound.end, bound.env, ctx)
    if (past > to || close >= s.length) return undefined
    endText()
    b.ph(s.slice(i, past), i, past, display, undefined, display ? close - i : undefined)
    return { at: past }
  }
  // (what the body sets after its \\begin{…} is the environment's own arguments, read whole by its declaration, or nothing:
  // anything else, prose of an argument or arguments the source gives the rest of, leaves the call read as before)
  if (/\S/.test(bound.rest)) {
    const env = bound.env,
      params =
        ctx.envs.get(env) ??
        (ctx.theorems.has(env) ? THEOREM_PARAMS : null) ??
        (ctx.ownEnvs.has(env) ? null : environmentParams(env, paper?.bindings ?? null)),
      r = params && readArgs(bound.rest, 0, params, bound.rest.length)
    if (!r?.complete || /\S/.test(bound.rest.slice(r.end))) return undefined
  }
  return { opened: { env: bound.env, afterBegin: bound.end, argsInBody: /\S/.test(bound.rest) } }
}
/** a written \\begin{…} at the walk's command ending at `end`: its environment's name and where its own text begins; null else */
function begunAt(s: string, end: number): { env: string; afterBegin: number } | null {
  const m = s.slice(end).match(/^\s*\{([^}]+)\}/)
  return m ? { env: m[1]!.trim(), afterBegin: end + m[0].length } : null
}
/** where a display opened at s[i] ends in its placeholder's source when a paper's macro closes it (bodyEnd, not a written
 *  \\end{…}: PhPiece.closes, offset in the source from `i`); undefined where its \\end is written, or it is no display */
const closedAt = (s: string, i: number, bodyEnd: number, afterEnd: number, display: boolean) =>
  display && afterEnd > bodyEnd && !/^\\end(?![A-Za-z@])/.test(s.slice(bodyEnd, bodyEnd + 5)) ? bodyEnd - i : undefined
/** a table's body walked with its grid known to inGridCell (Builder.cells, §18.75: a `\\` inside a grid cell a forced break of
 *  its text), the grid of the table around it back after */
function walkInGrid(s: string, from: number, to: number, grid: readonly GridCell[], b: Builder, ctx: Ctx): void {
  const savedCells = b.cells
  b.cells = { s, grid }
  walk(s, from, to, b, ctx)
  b.cells = savedCells
}
/**
 * \\bibliography{…} at the walk's command ending at `end`: TeX reads the job's .bbl there, which the package holds (BibTeX's
 * output, shipped, or the one BibTeX writes in the prepare's first pass: compile/paper.ts madeBibliography), its thebibliography
 * a paragraph's end (its heading's); none read, it sets nothing, and the paragraph before it ends there all the same, so that the
 * source's units are the same with the .bbl and without it (`bibliography`, the names it reads: whether the paper has one to
 * make). The unit before it ended (endUnit), the names noted and the .bbl walked; the call's end, or null where no group follows
 * (the command read as any other)
 */
function bibliographyCall(s: string, end: number, b: Builder, ctx: Ctx, endUnit: () => void): number | null {
  const { args, end: e } = argsAfter(s, end, 1)
  const arg = args[0]
  if (arg?.kind !== 'req') return null
  endUnit()
  ctx.bibliography.push(
    ...s
      .slice(arg.start + 1, arg.end - 1)
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  )
  if (ctx.bbl) ctx.visit(ctx.bbl, [], b.inFloat)
  return e
}
/** whether `name` is one of soul's text commands (SOUL_TEXT) the walk may judge where it stands: not inside the argument a
 *  judgement is reading, where a call of soul's (not the paper's own) is noted for that judgement instead (soulJudged), glued
 *  to what stands before it or not, starred or not */
function soulFree(name: string): boolean {
  if (!SOUL_TEXT.has(name)) return false
  if (!soulJudged || !soul || paper?.own.has(name)) return true
  soulJudged.nested = true
  return false
}
/** The argument of a call of soul's `name` (SOUL_TEXT), its command ending at `end`, where the walk reads the call as a text
 *  group: soul is loaded and the name is not the paper's, no star, outside a table's cell, the argument braced right after
 *  the command and within `to`, nothing glued after it (gluedAfter; before it is the walk's to read), set by soul itself
 *  (soulSets) and read so by the walk (soulRead), which met no call of soul's inside it (soulJudged). Null where the call
 *  stays one placeholder */
function soulArgOf(
  s: string,
  name: string,
  end: number,
  to: number,
  b: Builder,
  ctx: Ctx,
): { start: number; end: number } | null {
  if (!soul || paper?.own.has(name) || b.cellMode || s[end - 1] === '*') return null
  const arg = argsAfter(s, end, 1).args[0]
  const judged = { nested: false }
  soulJudged = judged
  try {
    return arg?.kind === 'req' &&
      arg.start === skipSpaces(s, end) &&
      arg.end <= to &&
      !gluedAfter(s, arg.end) &&
      soulSets(s, arg.start + 1, arg.end - 1) &&
      soulRead(s, arg.start + 1, arg.end - 1, b, ctx) &&
      !judged.nested
      ? arg
      : null
  } finally {
    soulJudged = null
  }
}
/** a soul call at `i` (its name `name` ending at `end`) read as a group of its unit where soulArgOf judges it one: its open
 *  stated soul's (`soul`, not enumerable: soulOpen), its argument walked, the end of the call returned; -1 where it is none */
function soulCall(
  s: string,
  i: number,
  name: string,
  end: number,
  to: number,
  b: Builder,
  ctx: Ctx,
  endText: () => void,
) {
  const arg = soulArgOf(s, name, end, to, b, ctx)
  if (!arg) return -1
  endText()
  const id = b.open(s.slice(i, arg.start + 1), i)
  Object.defineProperty(b.cur!.pieces.at(-1)!, 'soul', { value: true })
  walk(s, arg.start + 1, arg.end - 1, b, ctx)
  b.close(id, '}', arg.end)
  return arg.end
}
function walk(s: string, from: number, to: number, b: Builder, ctx: Ctx): void {
  let i = from,
    textStart = -1
  // (whether a match the walk searched for is in a comment, read forward as the walk goes: commentsIn)
  const comment = commentsIn(s)
  const endText = () => {
    if (textStart >= 0 && textStart < i) b.text(s.slice(textStart, i), textStart, i)
    textStart = -1
  }
  const startText = () => {
    if (textStart < 0) textStart = i
  }
  // (the unit ends here: its text so far, then the unit)
  const endUnit = () => {
    endText()
    b.flush()
  }
  // (whether what the unit sets right before s[i] sets a glyph against what s[i] sets: its text's last character a word's
  // (wordCharacter), or a placeholder but a tie and a forced break, or a nested unit; read past the groups' opens and closes;
  // nothing before it in the unit, none)
  const gluedBefore = () => {
    if (textStart >= 0 && textStart < i) return wordCharacter(s[i - 1])
    const ps = b.cur?.pieces ?? []
    for (let k = ps.length - 1; k >= 0; k--) {
      const p = ps[k]!
      if (p.t === 'open' || p.t === 'close') continue
      if (p.t === 'text') return wordCharacter(p.s.at(-1))
      return !(p.t === 'ph' && (p.src === '~' || forcedBreak(p)))
    }
    return false
  }
  // the command a paper macro's call ends in (its `then`, tailOf), walked next as that command where an argument follows
  // the call: { name, end } with `end` the call's, and s[i…end) the call's source still to place (none where its own
  // arguments were walked). Every unit then begins and ends outside the call and the arguments TeX reads after it — a
  // unit's leading and line probe, which go before its first piece, cannot come between them. Only a command whose
  // arguments the walk knows: a heading's or a caption's, another of the paper's macros, one of the role table's; one it
  // does not know (\\xspace, \\fi) leaves what follows the call as it was read before. `thens`, how many in a row: a
  // macro that ends in itself goes no further than four (a count of calls in a row; unmeasured. Five of the paper's macros
  // in a row: packages/engine/tests/front/source-bounds.test.ts)
  let then: { name: string; end: number } | null = null,
    thens = 0
  const goOn = (macro: Macro, call: { end: number }, at: number) => {
    const name = macro.then,
      params = name && paperParams(name, paper),
      tail = name && ctx.macros.get(name)
    if (!name || thens >= 4 || !(HEADINGS.has(name) || OWN_UNIT_ARG.has(name) || tail || params)) return false
    const next = argsAfter(s, call.end, 1).args[0]
    if (next) {
      if (next.end > to) return false
      then = { name, end: call.end }
      // (a paragraph's end the body of a call the pair site refused sets after its prose (parAt, besideProse) is inside the
      // call, as a pair's is: the unit goes on. The call one placeholder, which that command's goes with (`at` its start), the
      // walk reads past the command's argument before it meets parAt, where the unit had ended, and TeX ends no paragraph)
      if (parAt === call.end && refused === call.end) parAt = -1
      i = at
      return true
    }
    // a single token where that command takes a required argument, which TeX takes for it (\\chapter X, \\chapter\\name):
    // it goes with the call, in one piece — the call's placeholder, or the close of the pair its text was walked in —, or
    // where the call's arguments were walked as units of their own, stays in the source after it: no unit begins, and no
    // layout mark goes, between the two
    const k = skipSpaces(s, call.end)
    const takes =
      HEADINGS.has(name) ||
      OWN_UNIT_ARG.has(name) ||
      (tail ? tail.params > (tail.opt ? 1 : 0) : (params as Params).some((p) => p.shape === '{' || p.shape === '_'))
    if (!takes || k >= to || /[\s{}[\]$%#&^_]/.test(s[k]!)) return false
    const token = s[k] === '\\' ? commandAt(s, k) : null,
      e = token ? token.end : k + 1,
      last = b.cur?.pieces.at(-1)
    if (e > to || (at === call.end && last && last.t !== 'close')) return false
    if (at < call.end) b.ph(s.slice(at, e), at, e)
    else if (last) {
      last.src += s.slice(call.end, e)
      b.cur!.end = e
    }
    // (a call of the paper's macro of no argument counted as any is: storedBodies)
    if (token && ctx.macros.get(token.name)?.params === 0) ctx.called?.(token.name, b.kind)
    i = e
    return true
  }
  // (the end of a paper macro's call whose body ends the paragraph after its prose, parAfter: the unit ends there, at the first
  // token the walk reads past it, as at a written \par; the white space right after the call, which TeX skips in vertical mode,
  // still the unit's, as it is a unit's before a blank line, so that a unit TeX's \par ends where it ended already keeps its text.
  // Not where the body ends in a command that takes what follows the call (`then`, goOn: `#1\par\strong` called as
  // `\labelthen{A}{B}`): TeX's paragraph ends inside the call, where no mark can stand, and the next begins with that command and
  // its argument, between which neither can a unit's mark nor its line probe (begun there, the probe was \strong's argument and
  // the marked TeX set other text than the paper's): the unit goes on, as the reading was before it read the definition's end)
  let parAt = -1
  // (the end of the last call the pair site refused, besideProse: goOn)
  let refused = -1
  while (i < to && !ctx.ended) {
    walkSteps++
    if (parAt >= 0 && i >= parAt && (then || !/\s/.test(s[i]!))) {
      parAt = -1
      if (!then) endUnit()
    }
    const c = then ? '\\' : s[i]
    // a comment takes its line's end with it; a blank line after it is still \\par, as TeX reads it (`text % note`, then
    // an empty line: two paragraphs, which one unit set as one)
    // (where the next line begins, the indent TeX skips there: Builder.text, SKIPPED)
    if (c === '%') {
      endText()
      i = skipComment(s, i) + 1
      if (!ctx.activeSpaces) b.lineAfterComment = i
      let k = i
      while (k < to && (s[k] === ' ' || s[k] === '\t')) k++
      if (k < to && s[k] === '\n' && b.cur) {
        b.flush()
        i = k + 1
      }
      continue
    }
    if (c === '\n') {
      // blank line: paragraph break
      let k = i + 1
      while (k < to && (s[k] === ' ' || s[k] === '\t')) k++
      if (s[k] === '\n') {
        endUnit()
        i = k + 1
        continue
      }
      startText()
      i++
      continue
    }
    if (c === '$') {
      const e = mathEnd(s, i)
      if (e < 0 || e > to) {
        i++
        continue
      }
      endText()
      b.ph(s.slice(i, e), i, e, s.startsWith('$$', i))
      i = e
      continue
    }
    if (c === '~') {
      endText()
      b.ph('~', i, i + 1)
      i++
      continue
    }
    if (c === '{') {
      const e = matchGroup(s, i)
      if (e < 0 || e > to) {
        i++
        continue
      }
      // a group around an accent alone, El Ni{\~n}o: the letter, in its word (accentLetter). The pair's id is spent as
      // the group's would be, so that every pair after it keeps its id, and the units without such a letter their
      // pieces (a copy's translations are found again by them: @readarxiv/translate askedOf)
      const k = skipSpaces(s, i + 1),
        accent = s[k] === '\\' ? commandAt(s, k) : null
      const letter = accent && accentLetter(s, accent.end, accent.name, e - 1, ctx.ownAccents)
      if (letter && skipSpaces(s, letter.end) === e - 1) {
        endText()
        b.pairId++
        b.letter(letter.letter, s.slice(i, e), i, e)
        i = e
        continue
      }
      // (and around a letter command alone, {\\L}ukasz, {\\ss}, or an \\ifmmode whose \\else is one, Abell{\\ifmmode\\acute{a}\\else
      // \\'{a}\\fi}n: the letter in its word, the group's id spent as the accent's is)
      // (the group the letter alone, no space inside it: `{ \\L}` and `{\\ss{} }` set a space too, left to the walk)
      const kernelLetter =
        !letter &&
        accent &&
        k === i + 1 &&
        ctx.letters !== false &&
        (letterCommand(s, k, accent.name, e - 1, ctx.ownLetters) ||
          (accent.name === 'ifmmode' ? ifmmodeLetter(s, accent.end, e - 1, ctx) : null))
      if (kernelLetter && kernelLetter.end === e - 1) {
        endText()
        b.pairId += pairsOf(s, i, e, b, ctx)
        b.letter(kernelLetter.letter, s.slice(i, e), i, e)
        i = e
        continue
      }
      // (and around a text symbol alone, {\\%}: its character, textCharacter, where it is one of the unit's text, textSymbolHere)
      const character =
        !letter &&
        !kernelLetter &&
        accent &&
        k === i + 1 &&
        ctx.letters !== false &&
        textCharacter(s, k, accent.name, e - 1, ctx.ownLetters)
      if (character && character.end === e - 1 && (endText(), textSymbolHere(character.letter, b.cur?.pieces ?? []))) {
        b.pairId += pairsOf(s, i, e, b, ctx)
        b.letter(character.letter, s.slice(i, e), i, e, true)
        i = e
        continue
      }
      endText()
      // (a group is TeX's: a caption type its \\captionsetup sets ends with it)
      const groupType = b.captype
      const id = b.open('{', i)
      walk(s, i + 1, e - 1, b, ctx)
      b.close(id, '}', e)
      b.captype = groupType
      i = e
      continue
    }
    if (c === '&' && b.cellMode) {
      endUnit()
      i++
      continue
    }
    if (c === '}' || c === '&' || c === '#' || c === '^' || c === '_') {
      endText()
      b.ph(c, i, i + 1)
      i++
      continue
    }
    if (c !== '\\') {
      startText()
      i++
      continue
    }
    // a command, or the one a macro's call ends in (goOn)
    const { name: called, end }: { name: string; end: number } = then ?? commandAt(s, i)
    // (a paper's macro whose meaning in force is one of TeX's conditionals and nothing else, `\\def\\iffa{\\iffalse}`: that
    // conditional, as TeX reads it, where the reader reads it whole; else the paper's macro, as before (conditionalCall))
    const name: string = conditionalCall(called, s, i, end, to, ctx) ?? called
    thens = then ? thens + 1 : 0
    then = null
    // (a definition TeX reads here puts its meaning in force from here on: the boundary reading's, in TeX's order)
    if (definesMeaning(name) && ctx.meanings && !ctx.dry) noteDefinition(s, i, ctx)
    // \\iffalse … \\fi, and \\if followed by words (an author's way of commenting a passage out): nothing there is typeset,
    // so nothing there is a unit — and a mark or a translated first word would change what \\if compares. The written \\if: one
    // a paper's macro stands for compares its two characters below, as TeX does (conditionalValue)
    const unless = unlessBefore(s, i)
    if (skipsFirst(name, called, s, i, end)) {
      const stop = branchEnd(s, end, to, ctx.ifs)
      if (stop > 0) {
        endUnit()
        ctx.skipped[name] = (ctx.skipped[name] ?? 0) + 1
        i = stop
        continue
      }
    }
    // any other conditional TeX closes with a \\fi: one branch is what TeX sets (2610.21098's
    // \\ifdefined\\BottleneckPreprint, both its branches' sentences one unit). Where its own text decides it
    // (conditionalValue: \\iftrue, \\if 0) the live branch is walked, the rest stays in the source; where it does not and
    // both branches hold words, neither branch is the translator's (`skipped.ifUnknown`): left English, never the branch
    // TeX does not set. Where neither holds words and it is inline, the conditional is one placeholder too, counted so:
    // what TeX set for it, either branch's or nothing, is its ink, read from our compile as any placeholder's is (its points
    // and the text after it), and none of its parts is a piece of its own — its test, its \\else, its \\fi, the branch TeX
    // skipped. As pieces, each part after one of the paper's commands had no mark (layoutMarking: a macro may look ahead),
    // so neither branch's ink was known: 2610.21098v1's abstract, `\\ifdefined\\BottleneckPreprint\\url{…}\\else\\url{…}\\fi`,
    // stayed English. One branch of words alone, or one that is not inline, has its pieces as they were. A branch's words and
    // whether it is inline are the walk's own reading of it, in a dry run (probeConditional): a word it would set, by
    // whatever reads it there (\\href's label, a paper macro's expansion of prose), and anything it would read otherwise than
    // inline (a block, a display, by a shorthand of the paper's too, a file it includes); never a reading beside the walk's,
    // which differs from it wherever the walk reads a command by more than its name
    // \\ifmmode whose \\else branch is one letter: that letter in its word, as TeX sets it in text (ifmmodeLetter)
    // (not under \\unless, which inverts it: that one TeX's conservative reading below, neither branch the translator's)
    const mathOr = name === 'ifmmode' && ctx.letters !== false && !unless ? ifmmodeLetter(s, end, to, ctx) : null
    if (mathOr) {
      endText()
      b.pairId += pairsOf(s, i, mathOr.end, b, ctx)
      b.letter(mathOr.letter, s.slice(i, mathOr.end), i, mathOr.end)
      i = mathOr.end
      continue
    }
    if (isConditional(name, ctx.ifs) && name !== 'ifcase') {
      // (one whose span holds what TeX reads otherwise than as tokens there — \\verb, inline code, a verbatim environment, a
      // definition's body — may have its \\else where TeX has none: its value is not taken, neither branch is text)
      // (its branches as TeX reads them where a call in the branch it sets opens a conditional: liveConditionalAt)
      const own = walkedValue(name, s, end, unless, ctx)
      const c = (own !== null && liveConditionalAt(s, end, to, own, ctx)) || conditionalAt(s, end, to, ctx.ifs)
      const value = c && !consumes(s, end, c.end) ? own : null
      if (c) c.thenFrom = Math.min(testEnd(name, s, end), c.thenTo)
      // (an undecided one's branches read by the walk in a dry run each: whether it sets a word there, and whether it reads
      // anything there otherwise than inline)
      const probe = c && value === null ? probeConditional(s, i, c, b, ctx) : null
      const both = !!probe && probe[0].words && probe[1].words
      // (undecided, of no words and inline: one placeholder, an inline one. Not one whose branch the walk reads otherwise than
      // inline, which it reads as it stands; nor one whose span holds what TeX reads otherwise than as tokens, whose \\fi the
      // scan may take for another's; nor in pairsOf's shadow, which counts the pairs as PIPELINE 30's reading did)
      const whole =
        !!probe && ctx.letters !== false && !probe.some((r) => r.words || r.struct) && !consumes(s, end, c!.end)
      if (c && (value !== null || whole || both)) {
        const [from, upto] =
          value === true
            ? [c.thenFrom, c.thenTo]
            : value === false
              ? c.elseFrom >= 0
                ? [c.elseFrom, c.elseTo]
                : [c.thenTo, c.thenTo]
              : [-1, -1]
        // (\\ifmmode's first branch is math, never text, whatever it holds: only its \\else is walked)
        const mathFirst = name === 'ifmmode' && ctx.letters !== false
        // (or its test holds characters of its own, \\if's and \\ifx's two: no text, never a mark between them and the test)
        const dead =
          value === null
            ? true
            : testEnd(name, s, end) > end ||
              (value
                ? c.elseFrom >= 0 && wordsIn(s, c.elseFrom, c.elseTo)
                : mathFirst || wordsIn(s, c.thenFrom, c.thenTo))
        if (dead) {
          const block = holdsBlock(s.slice(c.thenFrom, c.end))
          endText()
          // (one of no words spends the ids of the pairs inside it as the walk did when it read its parts, so that every pair
          // after it keeps its id: pairsOf; inline as the walk reads it, whatever a block's form in its source says)
          // (read whole, its branches' calls of the paper's macros counted all the same: countCalls)
          if (value === null) {
            ctx.skipped.ifUnknown = (ctx.skipped.ifUnknown ?? 0) + 1
            countCalls(probe!, ctx)
            if (whole) {
              const e = fiEnd(s, c.end, to)
              b.pairId += pairsOf(s, i, e, b, ctx)
              b.ph(s.slice(i, e), i, e)
              i = e
              continue
            }
            if (block) b.flush()
            else b.ph(s.slice(i, c.end), i, c.end)
            i = c.end
            continue
          }
          // (\\ifmmode's pairs as the walk counted them before it read its \\else alone, so that every pair after it keeps its id)
          const ids: [number, number] | null = mathFirst ? [b.pairId, pairsOf(s, i, c.end, b, ctx)] : null
          if (block) {
            b.flush()
            walk(s, from, upto, b, ctx)
            b.flush()
            if (ids) b.pairId = Math.max(b.pairId, ids[0] + ids[1])
            i = c.end
            continue
          }
          b.ph(s.slice(i, from), i, from)
          walk(s, from, upto, b, ctx)
          endText()
          if (upto < c.end) b.ph(s.slice(upto, c.end), upto, c.end)
          if (ids) b.pairId = Math.max(b.pairId, ids[0] + ids[1])
          i = c.end
          continue
        }
      }
      // (read as its parts inside a dry run of a branch around it: what its own branches' dry runs found, their calls counted,
      // its \\fi's placeholder's end where the walk goes on — its branches are read once, however deep it stands)
      if (probe && ctx.dry?.b === b) {
        endText()
        for (const r of probe) {
          if (r.words) ctx.dry.words = true
          if (r.struct) ctx.dry.struct = true
        }
        countCalls(probe, ctx)
        i = fiEnd(s, c!.end, to)
        continue
      }
    }
    if (name === '(' || name === '[') {
      const e = mathEnd(s, i)
      if (e > 0 && e <= to) {
        endText()
        b.ph(s.slice(i, e), i, e, name === '[')
        i = e
        continue
      }
    }
    // a paper's macro that stands for an environment's boundary, by its meaning in force here (boundaryCut, §18.119): read as
    // the written \\begin{…} or \\end{…}; where the reading cannot tell, the call is read as before (the shorthand's below)
    const cut = boundaryCut(s, i, end, name, to, b, ctx, endText, endUnit)
    if (cut?.at !== undefined) {
      i = cut.at
      continue
    }
    const opened = cut?.opened ?? null
    const shorthand = cut === undefined ? ctx.envMacros.get(name) : undefined
    if (
      shorthand?.side === 'begin' &&
      (MATH_ENVS.test(shorthand.env) ||
        ctx.displayEnvs.has(shorthand.env) ||
        SKIP_ENVS.test(shorthand.env) ||
        ctx.skipEnvs.has(shorthand.env))
    ) {
      // the block ends at the partner macro or at a literal \end{env}, one TeX reads: none in a comment
      const ends = [...ctx.envMacros].filter(([, v]) => v.side === 'end' && v.env === shorthand.env).map(([k]) => k)
      const re = new RegExp(
        `\\\\(?:${ends.map((e) => e.replace(/[@*]/g, (m) => `\\${m}`)).join('|') || '(?!)'})(?![A-Za-z@])|\\\\end\\s*\\{${shorthand.env.replace(/\*/g, '\\*')}\\}`,
        'g',
      )
      re.lastIndex = end
      let m = re.exec(s)
      while (m && comment(m.index) >= 0) m = re.exec(s)
      const stop = m && m.index < to ? m.index + m[0].length : end
      endText()
      // (a display's: it ends where its partner begins, as a spelled one's before its \end{…}, PhPiece.closes)
      const display = displayEnv(shorthand.env) || ctx.displayEnvs.has(shorthand.env)
      b.ph(s.slice(i, stop), i, stop, display, undefined, display && m && m.index < to ? m.index - i : undefined)
      i = stop
      continue
    }
    if (name === 'begin' || opened) {
      const begun = opened ?? begunAt(s, end)
      if (!begun) {
        i = end
        continue
      }
      const { env, afterBegin } = begun
      // (its end where TeX's is: its \\end{…} written, or a paper's macro that closes it, envEnd; where the paper's macro's body
      // writes the environment's own arguments, nothing after the call is one: `argsAt`)
      const [bodyEnd, afterEnd] = envEnd(s, afterBegin, env, ctx)
      const argsAt = opened?.argsInBody ? afterBegin : null
      if (MATH_ENVS.test(env) || ctx.displayEnvs.has(env)) {
        endText()
        // (closed by a paper's macro, not a written \\end{…}: the display ends where that call begins, PhPiece.closes)
        const display = displayEnv(env) || ctx.displayEnvs.has(env)
        b.ph(s.slice(i, afterEnd), i, afterEnd, display, undefined, closedAt(s, i, bodyEnd, afterEnd, display))
        i = afterEnd
        continue
      }
      // a tabular of one column and several rows nested in a table's cell sets lines of that cell's text (TeX: a box in the
      // cell's entry, its rows the box's lines, as \makecell's and \shortstack's are): its begin and end a pair round them, each
      // row's end a forced break (inGridCell). One of one row is its own cell as before (nothing to join: its pieces, its id and
      // its rows the same); one of several columns a table of its own, below (nestedCellLines)
      if (!opened && inUnitEnvironment(s, i, afterBegin, bodyEnd, afterEnd, env, b, ctx, endText)) {
        i = afterEnd
        continue
      }
      endUnit()
      // a TikZ picture: only its texts are prose (tikzText); the drawing stays as it is
      if (env === 'tikzpicture') {
        tikzText(s, afterBegin, bodyEnd, b, ctx)
        i = afterEnd
        continue
      }
      // the bibliography: each \\bibitem's entry its units (bibliography), not one the paper defines anew
      if (env === 'thebibliography' && !ctx.skipEnvs.has(env)) {
        bibliography(s, afterBegin, bodyEnd, b, ctx)
        i = afterEnd
        continue
      }
      if (SKIP_ENVS.test(env) || ctx.skipEnvs.has(env)) {
        ctx.skipped[env] = (ctx.skipped[env] ?? 0) + 1
        i = afterEnd
        continue
      }
      if (
        ctx.tblrEnvs.has(env) &&
        (ctx.tblrMath ||
          argsOfForm(s, afterBegin, '[{').args.some((a) => TBLR_MATH.test(uncommented(s.slice(a.start, a.end)))))
      ) {
        ctx.skipped[env] = (ctx.skipped[env] ?? 0) + 1
        i = afterEnd
        continue
      }
      if (TABLE_ENVS.test(env)) {
        if (!ctx.tables) {
          ctx.skipped[env] = (ctx.skipped[env] ?? 0) + 1
          i = afterEnd
          continue
        }
        // a table: each cell is a unit of its own; & and \\ end it where they end the grid's cell (a `\\` inside a cell is a
        // forced break of its text: inGridCell). The column specification and width stay as they are. In an author block its
        // cells are the block's units, cut at & and \\ as cells are (blockKind), placed in no grid
        const argsEnd = argsAt ?? tableArgsEnd(s, afterBegin, bodyEnd, env, ctx)
        // (the paper's tables numbered in the order they begin, a table nested in a cell after the one it is in)
        const saved = b.kind,
          savedCell = b.cellMode,
          first = b.units.length,
          // biome-ignore lint/suspicious/noAssignInExpressions: as written
          table = (ctx.tableCount = (ctx.tableCount ?? 0) + 1)
        // each cell unit's place in the table's grid (tableGrid), which the bundle carries (instrument/units.ts BundleCell):
        // a table nested in a cell gives its units the outer cell's place, set after its own
        const grid = tableGrid(s, argsEnd, bodyEnd, ctx.rowEnds, ctx.rowEndsAfter)
        b.kind = blockKind(b, 'cell')
        b.cellMode = true
        walkInGrid(s, argsEnd, bodyEnd, grid, b, ctx)
        b.flush()
        b.kind = saved
        b.cellMode = savedCell
        noteBlocks(placeCells(b.units.slice(first), b.file, grid, table), grid, s, table, b, ctx)
        // fitted to the line once translated (patch, FIT_DEF): a plain tabular, whose width is its columns'; a tabular*,
        // set to a width it cannot shrink below, measured at its columns' width first (\\axtstar) — not one with a
        // position argument, which \\axtstar does not read. tabularx and tabulary keep their width and read their own
        // body, which they cannot inside an argument (2608.02991: "Missing \\endgroup inserted"); one that breaks across
        // pages cannot be boxed; \\verb and the like cannot go into an argument either, nor an environment TeX reads by
        // lines (LINE_ENVS: a row hidden in a comment). What stands in a TeX comment (`\\\\ % \\begin{comment} …`) TeX
        // never reads, so it keeps the table fitted
        const body = s.slice(i, afterEnd),
          read = (m: RegExpExecArray) => comment(i + m.index) < 0
        const verbatim =
          [...body.matchAll(/\\(?:verb|lstinline|mintinline)(?![A-Za-z])/g)].some(read) ||
          [...body.matchAll(/\\begin\s*\{([^}]+)\}/g)].some((m) => isLineEnv(m[1]!.trim(), ctx.lineEnvs) && read(m))
        // (not one a paper's macro opens: its call is no \\begin the fit's box can take)
        if (/^tabu(lar)?$/.test(env) && !verbatim && !opened) ctx.fits.push({ file: b.file, start: i, end: afterEnd })
        if (
          env === 'tabular*' &&
          !verbatim &&
          !opened &&
          !/^\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}\s*\[/.test(s.slice(afterBegin).trimStart())
        )
          ctx.fits.push({ file: b.file, start: i, end: afterEnd, star: bodyEnd })
        i = afterEnd
        continue
      }
      // the paper's environment that begins a table in its begin code (tableWrapsOf): its own arguments as its definition takes
      // them, its body the table's rows, each cell a unit placed in its grid. Never fitted: the table is in the definition
      if (ctx.tableWraps?.has(env)) {
        if (!ctx.tables) {
          ctx.skipped[env] = (ctx.skipped[env] ?? 0) + 1
          i = afterEnd
          continue
        }
        const argsEnd = argsAt ?? envArgs(s, afterBegin, bodyEnd, env, ctx).end
        const saved = b.kind,
          savedCell = b.cellMode,
          first = b.units.length,
          // biome-ignore lint/suspicious/noAssignInExpressions: as written
          table = (ctx.tableCount = (ctx.tableCount ?? 0) + 1)
        const grid = tableGrid(s, argsEnd, bodyEnd, ctx.rowEnds, ctx.rowEndsAfter)
        b.kind = blockKind(b, 'cell')
        b.cellMode = true
        walkInGrid(s, argsEnd, bodyEnd, grid, b, ctx)
        b.flush()
        b.kind = saved
        b.cellMode = savedCell
        noteBlocks(placeCells(b.units.slice(first), b.file, grid, table), grid, s, table, b, ctx)
        i = afterEnd
        continue
      }
      // everything else is a container: its body is walked, its own arguments stay ({width} of a minipage, a list's
      // options) — those its definition takes (envArgs), a group after them the body's (\\begin{proof}{…}: 2608.25304's
      // eleven proofs in English) —, but a theorem's title, a heading of its own (\\begin{theorem}[Convergence of X]:
      // the reader sees it as the body's words)
      const { end: argsEnd, title } =
        argsAt === null ? envArgs(s, afterBegin, bodyEnd, env, ctx) : { end: argsAt, title: null }
      // (a float's units, and those of whatever it holds, `inFloat`: its type; a part of a float's captions their own type)
      const outside = b.inFloat,
        outsideType = b.captype
      if (FLOAT_ENVS.test(env)) {
        b.inFloat = floatTypeOf(env)
        b.captype = undefined
      }
      if (SUB_FLOAT_ENVS.test(env) && typeof b.inFloat === 'string') b.captype = env
      // (its units `bracketed`: written back in its brackets, a translation's own ] would end them, patch)
      if (title) {
        const saved = b.kind,
          before = b.units.length
        b.kind = 'heading'
        walk(s, title.start + 1, title.end - 1, b, ctx)
        b.flush()
        b.kind = saved
        for (const u of b.units.slice(before)) u.bracketed = true
      }
      const saved = b.kind
      b.kind = blockKind(b, env === 'abstract' ? 'abstract' : ctx.theorems.has(env) ? 'theorem' : saved)
      walk(s, argsEnd, bodyEnd, b, ctx)
      b.flush()
      b.kind = saved
      b.inFloat = outside
      b.captype = outsideType
      i = afterEnd
      continue
    }
    if (name === 'end') {
      endUnit()
      const m = s.slice(end).match(/^\s*\{([^}]+)\}/),
        at = i
      i = end + (m ? m[0].length : 0)
      // \end{document} where the walk reaches it, in whatever file: TeX stops there, and nothing after it is typeset
      // (its \begin, in the main file, is before the walk; a subfile's own is walked as an environment, its \end with it)
      // — one TeX surely reaches (documentEnds): not one in a conditional's branch it skips or cannot tell
      // biome-ignore lint/suspicious/noNonNullAssertedOptionalChain: the group's own assertion (a pattern's group that takes part when it matches); the chain still gives none where there is no match
      if (m?.[1]!.trim() === 'document' && (ctx.ends?.get(b.file)?.has(at) ?? true)) {
        ctx.ended = true
        return
      }
      continue
    }
    // \\bibliography{…}: the job's .bbl, read there (bibliographyCall)
    const bibEnd = name === 'bibliography' ? bibliographyCall(s, end, b, ctx, endUnit) : null
    if (bibEnd !== null) {
      i = bibEnd
      continue
    }
    // csquotes' \\enquote{…} (the paper defining none): its quotation marks text around its argument, by its level (quoteMarks)
    if (name === 'enquote' && !ctx.macros.has('enquote') && !ctx.bibDefs?.has('enquote') && !BIB_KINDS.has(b.kind)) {
      const marks = quoteMarks(s, end, ctx),
        k = skipSpaces(s, end),
        e = s[k] === '{' ? matchGroup(s, k) : -1
      if (marks && e > 0 && e <= to) {
        endText()
        i = withMarks(s, i, k + 1, e - 1, e, marks, b, ctx)
        continue
      }
    }
    // in a bibliography entry, a command that sets its text argument as it stands (BIB_TEXT): a pair around it, its other
    // arguments kept with the opening; a \\bibinfo of a field that is no prose (BIB_KEPT_FIELD) one placeholder
    const fieldAt = BIB_KINDS.has(b.kind) && BIB_TEXT.has(name) ? fieldCall(s, end, name, ctx) : null
    if (fieldAt) {
      const { def, arg, before, reqs, end: e } = fieldAt
      // (the field's name: the braced group before the one it sets, where there is one)
      const text = reqs[before]!,
        field = before ? s.slice(reqs[0]!.start + 1, reqs[0]!.end - 1).trim() : ''
      endText()
      if (name === 'bibinfo' && BIB_KEPT_FIELD.test(field)) {
        b.ph(s.slice(i, e), i, e)
        i = e
        continue
      }
      // (a command that prints its argument between marks: the marks text, wrapOf; csquotes' \\enquote by its level)
      const marks = wrapOf(def, arg) ?? (name === 'enquote' && !def ? quoteMarks(s, end, ctx) : null)
      if (marks) {
        i = withMarks(s, i, text.start + 1, text.end - 1, e, marks, b, ctx)
        continue
      }
      // (the closing: the argument's brace, and the groups after it TeX takes and does not set)
      const id = b.open(s.slice(i, text.start + 1), i, identityPair(def, arg))
      walk(s, text.start + 1, text.end - 1, b, ctx)
      b.close(id, s.slice(text.end - 1, e), e)
      i = e
      continue
    }
    if (name === 'item') {
      endUnit()
      const { args, end: e } = argsAfter(s, end, 1)
      i = args.length && args[0]!.kind === 'opt' ? e : end
      continue
    }
    if (name === 'input' || name === 'include' || name === 'subfile' || IMPORTS.has(name)) {
      endUnit()
      i = fileCommand(name, s, end, b, ctx)
      continue
    }
    if (HEADINGS.has(name) || OWN_UNIT_ARG.has(name)) {
      // its text: where the role table knows a text argument, that one (\\captionof's after its {figure}); else its first
      // required argument (\\captionof's last), an optional one before it (a short caption, a heading's for the contents)
      // kept as it is. What it takes is its form (unitForm), and a group after it is the text's
      const read = name === 'captionof' || name === 'tablecaption' ? commandArgs(s, end, name, to) : null
      const { args, end: e }: { args: CallArg[]; end: number } = read?.known
        ? read
        : argsOfForm(s, end, unitForm(name, ctx))
      const req = read?.known
        ? args.findLast((a) => a.kind === 'req' && a.role === 't')
        : name === 'captionof'
          ? args.findLast((a) => a.kind === 'req')
          : args.find((a) => a.kind === 'req')
      if (!req) {
        endText()
        b.ph(s.slice(i, end), i, end)
        i = end
        continue
      }
      const saved = b.kind
      if (isNoteCommand(name)) {
        // the footnote's text is a unit of its own, rendered inside its paragraph's unit so the two ranges never overlap
        endText()
        const opt = name === 'thanks' ? args.find((a) => a.kind === 'opt') : undefined
        noteUnit(s, i, e, req, name, opt ? s.slice(opt.start + 1, opt.end - 1).trim() : null, b, ctx)
        i = e
        continue
      }
      endUnit()
      // (a caption's float type where the command says it: \\captionof's first argument, a \\tablecaption's a table's, a
      // sub-caption's its float's `sub` type; else its float's, `inFloat`)
      const savedType = b.captype
      if (name === 'captionof') {
        const t = args.find((a) => a.kind === 'req')
        const ty = t && t !== req ? s.slice(t.start + 1, t.end - 1).trim() : ''
        if (/^[a-z][a-z0-9]*$/.test(ty)) b.captype = ty
      } else if (name === 'tablecaption') b.captype = 'table'
      else if ((name === 'subcaption' || name === 'subcaptionbox') && typeof b.inFloat === 'string')
        b.captype = `sub${b.inFloat}`
      // an abstract given as an argument (sn-jnl's \\abstract{…}) is the paper's abstract, as its environment is
      b.kind = CAPTIONS.has(name) ? 'caption' : name === 'abstract' ? 'abstract' : 'heading'
      b.title = name === 'title'
      b.depth = DEPTH[name]
      inFront(b, name === 'title' ? 'title' : b.within, () => walk(s, req.start + 1, req.end - 1, b, ctx))
      b.flush()
      b.title = false
      b.depth = undefined
      b.kind = saved
      b.captype = savedType
      i = e
      continue
    }
    // \multicolumn{n}{spec}{text}, \multirow[v]{n}{width}[shift]{text}, \makecell[pos]{text}: only the content is prose,
    // the arguments read as the role table gives them. Read as `up to one group more than it needs`, the group after a
    // \multicolumn{2}{c}{…} was taken for its content and the content itself never sent
    if (CELL_BOXES.has(name) && b.cellMode) {
      const read = commandArgs(s, end, name, to),
        last = read.known ? read.args.findLast((a) => a.kind === 'req' && a.role === 'c') : null
      if (last && s[last.start] === '{' && last.end === read.end) {
        endText()
        const id = b.open(s.slice(i, last.start + 1), i)
        walk(s, last.start + 1, last.end - 1, b, ctx)
        b.close(id, '}', read.end)
        i = read.end
        continue
      }
    }
    // subfig's \subfloat[list entry][caption]{content}, and subfigure.sty's \subfigure and \subtable of the same form where the
    // paper loads that package and does not define them itself (subcaption's subfigure is an environment, read as one): the
    // caption the last optional argument — one alone is both the list's entry and the caption, as both packages define them
    // (subfig's \sf@@subfloat, subfigure.sty's \@subfigure) —, walked as a `caption` unit of its float's `sub` type (their
    // sub\@captype: a \subfigure in a table is a sub-table), then the content walked; a list's entry of its own goes to the
    // list of figures alone, no unit. Read as one placeholder, subfigure.sty's left 2602.23285v2's sub-captions in English
    if (name === 'subfloat' || (SUBFIGURE_STY.has(name) && !paper?.own.has(name) && loads(paper, 'subfigure.sty'))) {
      const { args } = argsAfter(s, end, 3)
      const at = args.findIndex((a) => a.kind === 'req'),
        content = args[at],
        opt = args.slice(0, Math.max(at, 0)).findLast((a) => a.kind === 'opt') ?? null
      if (content) {
        endUnit()
        if (opt) {
          const saved = b.kind,
            savedType = b.captype
          b.kind = 'caption'
          if (typeof b.inFloat === 'string') b.captype = `sub${b.inFloat}`
          walk(s, opt.start + 1, opt.end - 1, b, ctx)
          b.flush()
          b.kind = saved
          b.captype = savedType
        }
        walk(s, content.start + 1, content.end - 1, b, ctx)
        b.flush()
        i = content.end
        continue
      }
    }
    if (ctx.ownAuthors?.has(name)) {
      endUnit()
      const e = ownAuthorCall(s, i, end, name, to, b, ctx)
      if (e > 0) {
        i = e
        continue
      }
    }
    if (FRONT_MATTER.has(name)) {
      const { args, end: e } = frontArgs(s, end, name, ctx, to)
      endUnit()
      const first = args.find((a) => a.kind === 'req')
      inFront(b, 'author', () => {
        for (const a of args) {
          if (a.kind === 'req')
            frontBlock(s, a.start + 1, a.end - 1, b, ctx, roleOf(name), a === first ? { at: i, end: e } : null)
          else frontNotes(s, a.start + 1, a.end - 1, b, ctx)
        }
      })
      i = e
      continue
    }
    if ((FRONT_PROSE.has(name) || (FRONT_BOXES.has(name) && !ctx.boxesUnread)) && AUTHOR_KINDS.has(b.kind)) {
      const { args, end: e } = argsAfter(s, end, 1)
      if (args[0]?.kind === 'req') {
        endText()
        // (IEEEtran's block a unit of its own, of its kind: \\IEEEauthorblockN's names, \\IEEEauthorblockA's places)
        const lines = FRONT_LINES.get(name),
          saved = b.kind
        if (lines) {
          b.flush()
          b.kind = lines
        }
        const id = b.open(s.slice(i, args[0].start + 1), i)
        walk(s, args[0].start + 1, args[0].end - 1, b, ctx)
        b.close(id, '}', e)
        if (lines) {
          b.flush()
          b.kind = saved
        }
        i = e
        continue
      }
    }
    if (CONTENT_BOX.has(name) && !(LINE_BOXES.has(name) && ctx.boxesUnread)) {
      const { args } = argsAfter(s, end, 8)
      const content = args.filter((a) => a.kind === 'req')[CONTENT_BOX.get(name)! - 1]
      if (content) {
        endText()
        // (a line box where no unit is open: a line of its own, LINE_BOXES)
        const alone = LINE_BOXES.has(name) && !b.cur
        const id = b.open(s.slice(i, content.start + 1), i)
        walk(s, content.start + 1, content.end - 1, b, ctx)
        b.close(id, '}', content.end)
        if (alone) b.flush()
        i = content.end
        continue
      }
    }
    // a call of soul's \\hl, \\ul, \\st (SOUL_TEXT) whose argument soul sets itself (soulSets) as the walk reads it (soulRead): a
    // group of its unit, stated so on its open (`soul`, not enumerable: soulOpen), for no mark of ours to stand bare in soul's
    // scan (marks.ts layoutMarking, patch). Not where the reading cannot tell its ground or line the group's (group-boxes.ts
    // groundOf, group-rules.ts): in a table's cell, which no group's box or rule reaches, nor glued to a word's character or
    // another call on either side, part of a word to the group's reading, where the ground soul paints is claimed with the
    // text and drawn by nothing. There, and for a paper's own \\hl, the call one placeholder, as before; and a call met
    // inside the argument a judgement is reading (soulFree) is a placeholder that keeps the outer call one too
    const soulEnd = soulFree(name) && !gluedBefore() ? soulCall(s, i, name, end, to, b, ctx, endText) : -1
    if (soulEnd >= 0) {
      i = soulEnd
      continue
    }
    if (INLINE_TEXT.has(name)) {
      const { args, end: e } = argsAfter(s, end, 1)
      if (args[0]?.kind === 'req') {
        endText()
        const id = b.open(s.slice(i, args[0].start + 1), i)
        walk(s, args[0].start + 1, args[0].end - 1, b, ctx)
        b.close(id, '}', e)
        i = e
        continue
      }
    }
    // a macro of the paper's whose body ends a table's row, in a cell (\\newcommand{\\tightrow}{\\\\[-4pt]}: rowEndsOf), an empty
    // group after it with it: where the grid ends the cell, the row's end, as `\\\\` is there (read as a placeholder, the next
    // row's first cell ran on in the cell it ends: 2610.21924v1's 30 cells); inside a grid cell, in a box the cell holds, a line's
    // end, the forced break `\\\\` is there, stated on its piece (read as a paper's macro, the cell's lines were laid as one text)
    if (b.cellMode && ctx.rowEnds?.has(name)) {
      endText()
      const k = skipSpaces(s, end),
        e = s.startsWith('{}', k) && k + 2 <= to ? k + 2 : end
      if (inGridCell(b, s, i)) b.ph(s.slice(i, e), i, e, false, true)
      else b.flush()
      i = e
      continue
    }
    // (an accent the paper defines anew as a macro of no argument stays the accent's placeholder with its letter, below)
    const macro = ctx.macros.get(name),
      own = macro && !(macro.params === 0 && ACCENTS.has(name))
    const call = own && macroArgs(s, end, macro, to)
    // (a macro whose body ends the paragraph TeX is setting (callEndsParagraph): the unit ends before the call, or after it
    // (parAt, above))
    const parEnds = call ? callEndsParagraph(macro, b) : null
    if (parEnds?.before) {
      endUnit()
    }
    if (call && parEnds?.after) parAt = call.end
    // (one whose body ends the row after its arguments, in a cell (rowEndsAfterOf): a row of its own, its text a cell inside
    // its argument's group, the row ended after the call. Read as a pair, its text ran on into the next row's first cell)
    // (not one that stores its text, which the paper sets elsewhere: a front unit with no mark, below)
    if (call && b.cellMode && ctx.rowEndsAfter?.has(name) && !macro.stores) {
      // (the pair's id spent as the call's pair spent it: the pairs after it keep theirs, and their units their hashes)
      endUnit()
      b.pairId++
      const arg = macro.prose ? call.reqs[macro.prose - 1 - (macro.opt ? 1 : 0)] : null
      if (arg?.group) {
        walk(s, arg.start + 1, arg.end - 1, b, ctx)
        b.flush()
      }
      i = call.end
      continue
    }
    // a front matter command the paper's own class defines, its text handed elsewhere too (icml2024.sty's \\icmltitle:
    // the running head and the PDF's title): a unit of what it is, with no mark, which would be set wherever the class
    // sets it (2608.07584 had no title). The text before it ends where the command begins (endText first): the
    // paragraph's unit must not run over the call, whose source no piece of it holds — written back, the call was gone
    // (\note{…} mid-paragraph)
    if (call && !macro.prose && FRONT_ROLES[name]?.[1]) {
      endText()
      const e = frontCommand(s, i, end, name, to, b, ctx, { front: true })
      if (e > 0) {
        i = e
        continue
      }
    }
    // a macro that hands its argument to a note command (paperMacros' `note`): the argument the note's text, a unit of its own
    // where the call stands, as the direct call's (noteUnit); read as prose, it was a pair inside the paragraph at the call, the
    // note's text translated where TeX sets none of it
    if (call && macro.note && noteCall(s, i, call, macro, b, ctx, endText)) {
      i = call.end
      goOn(macro, call, i)
      continue
    }
    // several prose arguments, each read as the one prose argument is (walkProses, PDF-READER §18.73)
    if (call && macro.proses && !setsWords(macro) && walkProses(s, i, call, macro, b, ctx, endText, endUnit)) {
      i = call.end
      goOn(macro, call, i)
      continue
    }
    if (call && (macro.prose || macro.proses)) {
      const arg = macro.prose ? call.reqs[macro.prose - 1 - (macro.opt ? 1 : 0)] : undefined
      if (arg?.group && macro.stores) {
        endUnit()
        const before = b.units.length,
          saved = b.kind
        // (a command the role table names an author command keeps its role's kinds, its text an author block's names or places
        // (frontBlock): ICML's \\icmlaffiliation, which icml2026.sty stores with \\gdef for the footnote \\printAffiliationsAndNotice
        // sets. Read as prose, its places were paragraphs of the body's)
        if (FRONT_ROLES[name]?.[0] === 'author') frontBlock(s, arg.start + 1, arg.end - 1, b, ctx, roleOf(name))
        else {
          b.kind = 'para'
          walk(s, arg.start + 1, arg.end - 1, b, ctx)
          b.flush()
          b.kind = saved
        }
        // (`held`: its text is the macro's to use, as text or not: elsarticle's \\biboptions{semicolon} holds natbib's options)
        for (const u of b.units.slice(before)) {
          u.front = true
          u.held = true
        }
        i = call.end
        goOn(macro, call, i)
        continue
      }
      // a macro whose body sets words of its own around its argument (\\newcommand{\\nb}[1]{Notebook~#1}) is no wrapper: its
      // call is its expansion, text whose source is the call (expandedText), or where the body is more than text, the
      // call one placeholder. As a pair around its argument, the translator was sent "(4--6)" for "(Notebook 4--Notebook
      // 6)" (2610.21547's eleven units)
      if ((arg || macro.proses) && !macro.then && setsWords(macro)) {
        // (a macro inside its own expansion, or expansions nested past a few levels — a recursive call in a branch TeX never
        // takes, \\a calling \\b calling \\a —, and any failure of the expansion leave the call one placeholder; a failed
        // allocation is the paper's)
        const expanding = ctx.expanding ?? new Set()
        let text = null
        if (!macro.opt && !expanding.has(name) && expanding.size < EXPANSION_DEPTH) {
          try {
            text = expandedText(
              macro,
              call.reqs.map((r) => s.slice(r.group ? r.start + 1 : r.start, r.group ? r.end - 1 : r.end)),
              b.file,
              { ...ctx, expanding: new Set([...expanding, name]) },
            )
          } catch (e) {
            if (isMemoryError(e)) throw e
            text = null
          }
        }
        // (the pair's id spent as the pair's was: the pairs after it keep theirs, and their units their hashes. Several prose
        // arguments were never a pair: no id spent, and a call no text expands stays the one placeholder it was, below)
        if (arg || text) {
          endText()
          if (arg) b.pairId++
          if (text) b.letter(text, s.slice(i, call.end), i, call.end)
          else b.ph(s.slice(i, call.end), i, call.end)
          i = call.end
          continue
        }
      }
      if (arg?.group) {
        // an argument that holds paragraphs, a figure or a proof (\\techreport{…}, \\revised{…} around whole passages), or
        // that the macro's body sets inside an environment of its own (proseInEnvironment: a minipage's, a tabular's
        // content), is walked as an environment's body is; one within a paragraph is part of it, the call around it a pair.
        // In a table's cell the grid's cell bounds the unit already: there the call is the pair round its argument, before
        // which the cell's start mark stands where its text spans the box's lines (\\tabincell{c}{LOC \\\\ method})
        if (
          holdsBlock(s.slice(arg.start + 1, arg.end - 1)) ||
          (proseInEnvironment(macro) && !(b.cellMode && inGridCell(b, s, i)))
        ) {
          endUnit()
          walk(s, arg.start + 1, arg.end - 1, b, ctx)
          b.flush()
          i = call.end
          goOn(macro, call, i)
          continue
        }
        endText()
        // (a macro that prints its argument between marks: the marks text, wrapOf)
        const marks = wrapOf(macro, macro.prose!)
        if (marks) {
          i = withMarks(s, i, arg.start + 1, arg.end - 1, call.end, marks, b, ctx)
          goOn(macro, call, i)
          continue
        }
        // (the pair sets the argument's text alone: read so only where the body sets no ink beside it and no break inside the
        // unit, its paragraph's ends those the unit ends at (besideProse, PDF-READER §18.129); else the call is one placeholder,
        // below, the pair's id spent as the pair's was, so that the pairs after it keep theirs. A space the body sets at the
        // prose's edge is the unit's (edgeSpaceBefore, edgeSpaceAfter), none beside a paragraph's end)
        const beside = macro.beside
        if (beside && !(beside.par[0] && !parEnds?.before) && !(beside.par[1] && !parEnds?.after)) {
          if (beside.space[0] && !beside.par[0]) edgeSpaceBefore(b, i)
          const id = b.open(s.slice(i, arg.start + 1), i, identityPair(macro, macro.prose))
          walk(s, arg.start + 1, arg.end - 1, b, ctx)
          // (the arguments after the prose one, each a braced group right after the one before: each a piece of its own
          // (tailGroups), which the marking marks inside its braces where TeX answers that marks there move nothing)
          const tails = tailGroups(s, arg.end, call.end)
          b.close(id, s.slice(arg.end - 1, tails ? arg.end : call.end), tails ? arg.end : call.end)
          for (const [a, e] of tails ?? []) b.tail(s.slice(a, e), e)
          if (beside.space[1] && !beside.par[1]) edgeSpaceAfter(b, s, call.end)
          i = call.end
          goOn(macro, call, i)
          continue
        }
        b.pairId++
        refused = call.end
      }
    }
    if (call) {
      let e = call.end
      // a macro of no argument: an empty group after it ends its name, and goes with it (\\method{} is); each call the
      // walk meets is counted, its prose body walked where every call is one (storedBodies)
      if (!macro.params) {
        const k = skipSpaces(s, e)
        if (s.startsWith('{}', k)) e = k + 2
        ctx.called?.(name, b.kind)
      }
      endText()
      // the call's source then goes with the command it ends in: in that command's placeholder, or before its own unit
      if (goOn(macro, call, i)) continue
      // (where its body ends a display environment with one of its arguments, the display ends where that argument does:
      // displayArgEnd, PhPiece.closes)
      const closes = displayArgEnd(ctx.bodies.get(name), macro, call, ctx)
      b.ph(s.slice(i, e), i, e, false, undefined, closes === null ? undefined : closes - i)
      i = e
      continue
    }
    if (name === 'verb') {
      const v = verbEnd(s, end),
        stop = v < 0 ? end : v
      endText()
      b.ph(s.slice(i, stop), i, stop)
      i = stop
      continue
    }
    // listings' and minted's inline code, read as \verb is: its keys, minted's language, then a brace group or a
    // delimiter (\lstinline|x = y|, \lstinline{x = y}, \mintinline{py}|x|) — code, never the translator's
    if (name === 'lstinline' || name === 'mintinline') {
      const stop = inlineCodeEnd(s, end, name)
      if (stop > 0 && stop <= to) {
        endText()
        b.ph(s.slice(i, stop), i, stop)
        i = stop
        continue
      }
    }
    // an inline TikZ picture, read as TikZ reads it: \tikz[options]{…}, or \tikz[options] and one path to its `;` (tikzCallEnd):
    // one placeholder, the drawing's. Read as a command, \tikz\fill[natural] (0,0) circle (.5ex); was \tikz, \fill and the
    // path's own syntax sent as text, and the mark probe asked about \tikz alone, which opens a picture it never closes
    // (2010.11929v2's legend dots)
    if (name === 'tikz') {
      const stop = tikzCallEnd(s, end, to)
      if (stop > 0) {
        endText()
        b.ph(s.slice(i, stop), i, stop)
        i = stop
        continue
      }
    }
    if (name === 'par') {
      endUnit()
      i = end
      continue
    }
    // an accent and its letter: the letter itself in its word where it is one every strategy sets (accentLetter), else
    // one opaque piece, \'o, \'{o}, \"\i, \v c. Left as text, the letter would be translated away and the accent put on
    // whatever comes next — pdfTeX stops at a CJK character there
    const letter = ACCENTS.has(name) && accentLetter(s, end, name, to, ctx.ownAccents)
    if (letter) {
      endText()
      b.letter(letter.letter, s.slice(i, letter.end), i, letter.end)
      i = letter.end
      continue
    }
    // a letter command, \\L ukasz, \\L{}ukasz, Bj\\o rn: the letter in its word (letterCommand), TeX's skipped spaces with it
    const kernelLetter = ctx.letters !== false && letterCommand(s, i, name, to, ctx.ownLetters)
    if (kernelLetter) {
      endText()
      b.pairId += pairsOf(s, i, kernelLetter.end, b, ctx)
      b.letter(kernelLetter.letter, s.slice(i, kernelLetter.end), i, kernelLetter.end)
      i = kernelLetter.end
      continue
    }
    // a text symbol, \\S 3, don\\textquotesingle t: its character, where it is one of the unit's text (textSymbolHere)
    const character = ctx.letters !== false && textCharacter(s, i, name, to, ctx.ownLetters)
    if (character && (endText(), textSymbolHere(character.letter, b.cur?.pieces ?? []))) {
      b.pairId += pairsOf(s, i, character.end, b, ctx)
      b.letter(character.letter, s.slice(i, character.end), i, character.end, true)
      i = character.end
      continue
    }
    // (its argument past white space whatever the accent's name: TeX skips spaces before an undelimited argument, `\\= T` is
    // `\\=T`, as accentBase reads it; after a control symbol the space is a token, skipped there all the same. An accent the
    // paper defines anew as a macro of no parameter (`\\renewcommand{\\=}{\\textemdash}`) has no argument to skip spaces
    // for: after a control symbol TeX keeps the space a token, and the word after it is the text's whole, read as before)
    if (ACCENTS.has(name)) {
      const bare = ctx.ownAccents.get(name) === false && !/^[A-Za-z]$/.test(name)
      let k = bare ? end : skipSpaces(s, end)
      if (s[k] === '{') k = matchGroup(s, k)
      else if (s[k] === '\\') k = commandAt(s, k).end
      else if (k < to) k = characterEnd(s, k, to, !decoders.has(b.file))
      else k = k + 1
      if (k > 0 && k <= to) {
        endText()
        if (!b.ph(s.slice(i, k), i, k)) startText()
        i = k
        continue
      }
    }
    // (\\tabularnewline is `\\\\` in a table, latex.ltx's and array.sty's \\let\\tabularnewline\\\\ there: the end of the grid's row,
    // as the grid reads it (tableGrid), the cell's unit ends with it. Anywhere else it is read as any command, as before)
    if (name === '\\' || (name === 'tabularnewline' && b.cellMode && !inGridCell(b, s, i))) {
      // (the command with its star and its optional argument, as TeX reads them: rowEndAt, the grid's reading too)
      const stop = rowEndAt(s, end)
      endText()
      // (in a table, the end of the grid's row: the cell's unit ends; inside a grid cell, in a box the cell holds, a line's end:
      // a forced break of the cell's text, as in a paragraph)
      if (b.cellMode && !inGridCell(b, s, i)) {
        b.flush()
        i = stop
        continue
      }
      // (a forced break whatever blanks its star or bracket stood after: the walk's statement, BREAK_SOURCE reading none)
      b.ph(s.slice(i, stop), i, stop, false, true)
      i = stop
      continue
    }
    // the front matter's commands the role table knows by their hook (FRONT_ROLES: AAAI's \affiliations, amsart's
    // \dedicatory, a \date): their text a unit of what it is, the text before them ended first (above)
    if (FRONT_ROLES[name]?.[1]) {
      endText()
      const e = frontCommand(s, i, end, name, to, b, ctx)
      if (e > 0) {
        i = e
        continue
      }
    }
    // a running head, kept as it is with its arguments (2608.04322's \markboth{…}%\n{…}, whose second argument was walked
    // as text only while a comment kept it from the command)
    if (RUNNING_HEADS.has(name)) {
      const call = commandArgs(s, end, name, to)
      endText()
      b.ph(s.slice(i, call.end), i, call.end)
      i = call.end
      continue
    }
    // caption.sty's \\captionsetup{…type=<t>…}: its `type` option (\\setcaptiontype, whose \\caption@settype sets \\@captype) is the
    // type of the captions after it in its environment or group, the counter they step and the name their label prints, as
    // \\captionof's first argument is (`b.captype`); the body around it is read as before, and the command is kept as any other
    // below. One with an optional argument (\\captionsetup[figure]{…}) sets a type's own options, never the type
    if (name === 'captionsetup') {
      const opt = argsAfter(s, end, 1).args[0]
      const ty =
        opt?.kind === 'req'
          ? /(?:^|,)\s*type\*?\s*=\s*([a-z][a-z0-9]*)\s*(?=,|$)/.exec(s.slice(opt.start + 1, opt.end - 1))
          : null
      if (ty) b.captype = ty[1]
    }
    // any other command: its arguments as the role table reads them (commandArgs) — its text and a box's content among
    // them walked (walkArgs), the rest kept with it —, or with every adjacent argument where the table does not know it
    // (some prose stays untranslated, nothing breaks). booktabs' \cmidrule(lr){2-5} and \cmidrule[w](lr){2-5}: a trim
    // argument in parentheses
    let from = end
    if (name === 'cmidrule') {
      const k0 = skipSpaces(s, argsAfter(s, end, 1).end)
      if (s[k0] === '(') {
        const c0 = s.indexOf(')', k0)
        if (c0 > 0 && c0 < to) from = c0 + 1
      }
    }
    let args = !/^[A-Za-z@]+$/.test(name) || takesNone(name) ? null : commandArgs(s, from, name, to)
    // (a conditional TeX reads as a macro's arguments: its branches as the walk reads them in a dry run (probeConditional). The
    // one branch that holds words is walked alone, the call's source and its other branch kept with its pair's open or close —
    // so no unit's start mark falls between two of its arguments, where an empty branch's pair would end the unit's head; where
    // both hold words neither is text, and where neither does none: the call read as one the table does not know, one
    // placeholder)
    let branch = null
    if (args?.known && BRACE_CONDITIONALS.has(name)) {
      const br = args.args.filter((a) => a.role === 'c' && s[a.start] === '{')
      const probe =
        br.length === 2
          ? probeConditional(
              s,
              i,
              {
                thenFrom: br[0]!.start + 1,
                thenTo: br[0]!.end - 1,
                elseFrom: br[1]!.start + 1,
                elseTo: br[1]!.end - 1,
              },
              b,
              ctx,
            )
          : null
      const worded = probe ? br.filter((_, k) => probe[k]!.words) : []
      if (worded.length === 1) branch = worded
      else {
        if (worded.length === 2) ctx.skipped.ifUnknown = (ctx.skipped.ifUnknown ?? 0) + 1
        args = argsAfter(s, from)
      }
    }
    // (\\texorpdfstring's first argument whether or not the paper's packages tell the role table of it: a class may define it)
    const pdfString =
      PDF_STRING.has(name) &&
      !!args &&
      args.args.length >= 2 &&
      s[args.args[0]!.start] === '{' &&
      s[args.args[1]!.start] === '{'
    // (a line box in PIPELINE 29's walk: one placeholder, as that walk read it, LINE_BOXES)
    const walked = pdfString
      ? args!.args.slice(0, 1)
      : (branch ??
        (args?.known && !(LINE_BOXES.has(name) && ctx.boxesUnread)
          ? args.args.filter((a) => (a.role === 't' || a.role === 'c') && (s[a.start] === '{' || a.shape === '['))
          : []))
    // (its call ends with its second argument: where the table does not know it, every adjacent group was read as one of its)
    const callEnd = pdfString ? args!.args[1]!.end : args?.end
    if (walked.length) {
      endText()
      walkArgs(s, i, callEnd!, walked, b, ctx)
      i = callEnd!
      continue
    }
    // (a \\bibliography in the groups of a command the table does not know, every one read as its argument, is read where it
    // stands all the same, as above: TeX reads the job's .bbl there, inside whatever group (balance.sty's \\balance takes no
    // argument: 2608.06007v1's `\\balance{\\bibliographystyle{unsrt}\\bibliography{ref}}`, read as one placeholder, named no
    // bibliography, no .bbl was made, and its entries, no unit's, were kept blocks, never translated). The call is then no
    // unit's, as \\bibliography's own source is none; nothing of ours is written in its groups, the entries units of the .bbl)
    if (args && !args.known && /^[A-Za-z@]+$/.test(name)) {
      const named = bibliographiesIn(s, end, args.end)
      if (named.length) {
        endUnit()
        for (const names of named) {
          ctx.bibliography.push(...names)
          if (ctx.bbl) ctx.visit(ctx.bbl, [], b.inFloat)
        }
        i = args.end
        continue
      }
    }
    let { end: e } = !/^[A-Za-z@]+$/.test(name)
      ? { end }
      : takesNone(name)
        ? optsAfter(s, from, OPT_ONLY.has(name))
        : args!
    // an empty group after a command the table knows, or after one that takes no argument (takesNone), ends its name and
    // goes with it (\\LaTeX{}, \\ddag{}, \\fi{}): TeX's own way of ending a control word before a letter, no group of text
    if (args?.known || (args === null && /^[A-Za-z@]+$/.test(name))) {
      const k = skipSpaces(s, e)
      if (s.startsWith('{}', k) && k + 2 <= to) e = k + 2
    }
    // TeX's own assignment and glue syntax belongs to the command: \looseness=-1, \parindent=0pt, \vskip 3pt plus 1fil,
    // \penalty-100 — to a register or a primitive that reads a value, never to a declaration that takes no argument
    // (takesNone) or a command the table knows takes no parameter: `{\bfseries 100}`, `\noindent 38 papers` and `\noindent
    // = 40` set their digits, which a placeholder took out of the text (2610.19159's tables and lists), and `\S4 in` its
    // section number and the word after it, read as a length in inches (2608.15334; 2608.30730's `\textyen 45 in`)
    if (
      e === end &&
      /^[A-Za-z@]+$/.test(name) &&
      !takesNone(name) &&
      !(args?.known && paperParams(name, paper)?.length === 0)
    ) {
      const m = s.slice(e, Math.min(to, e + 120)).match(name === 'hrule' || name === 'vrule' ? RULE_SPEC : ASSIGNMENT)
      if (m) e += m[0].length
    }
    endText()
    // (a command that ends the paragraph TeX is setting, where the unit's text has begun: the unit ends before it, commandEndsParagraph)
    if (commandEndsParagraph(name, b, ctx) && textBegun(b.cur?.pieces ?? [])) b.flush()
    b.ph(s.slice(i, e), i, e)
    // a command with a letter name eats the following spaces in TeX; keep them with it
    i = e
  }
  endText()
  if (parAt >= 0) b.flush()
}

/**
 * The paper's macros of no argument that end the paragraph TeX is setting, by name: a name every definition of which, in any of
 * the package's files and in any form (DEFINITION), takes no parameter and has a body that ends it at its top level — `\\par`, or
 * a row's end, `\\\\`, \\newline, \\cr (FRONT_ROW) — and sets no text of its own (setsText). Inside an author block it ends a row, as `\\\\` does
 * (frontEnds): IJCAI's style, which a paper ships, defines inside its \\@maketitle `\\def\\affiliations{\\egroup\\vskip
 * 0.05in minus 0.05in\\par\\bgroup\\Large\\rm}` and \\emails alike, written inside \\author between its names, its places and
 * its e-mails: read as text, the last name and the first place were one row, and the last place ran on through \\emails into the
 * e-mail rows, a unit TeX set as two paragraphs that no reading located (2611.00342v1: English whatever the toggle). A name
 * also defined otherwise (with parameters, by \\let, with a body that ends no paragraph) is none
 */
function frontRowEndsOf(texts: readonly string[]) {
  const out = new Set<string>(),
    other = new Set<string>()
  for (const t of texts.map(uncommented)) {
    for (const m of t.matchAll(DEFINITION)) {
      if (m.index > 0 && t[m.index - 1] === '\\') continue
      const [, nc, nb, nd, nl, nx, ny] = m,
        name = (nc ?? nb ?? nd ?? nl ?? nx ?? ny)!,
        k = skipSpaces(t, m.index + m[0].length)
      const e = (nc ?? nb ?? nd) && t[k] === '{' ? matchGroup(t, k) : -1
      if (e > 0 && endsParagraph(t, k + 1, e - 1) && !setsText(t.slice(k + 1, e - 1))) out.add(name!)
      else other.add(name!)
    }
  }
  for (const n of other) out.delete(n)
  return out
}
/** whether a body sets text of its own: a letter past its commands, its groups' braces and the glue or dimensions a skip reads
 *  (TeX's units and its plus and minus: `\\vskip 0.05in minus 0.05in`). One that does is the paper's prose, its row ends its own
 *  (2608.16190's `\\def\\authorblock{Anik Jha\\\\ Independent Researcher}`, written as \\author's whole argument: storedBodies) */
const setsText = (body: string) =>
  /\p{L}/u.test(
    body
      .replace(/\\(?:[A-Za-z@]+|.)/g, ' ')
      .replace(/[{}]/g, ' ')
      .replace(GLUE_SPEC, ' '),
  )
/** a dimension or a glue as TeX reads one after a skip: a number, its unit (TeX's, `true` before it), each `plus` and `minus` */
const GLUE_SPEC =
  /(?:[-+]?\s*(?:\d+(?:\.\d*)?|\.\d+)\s*(?:true\s*)?(?:pt|pc|in|bp|cm|mm|dd|cc|sp|em|ex|mu|fil{1,3})(?![A-Za-z])\s*(?:(?:plus|minus)(?![A-Za-z])\s*)?)+/g
/** whether s[from, to) ends the paragraph at its top level: a `\\par` or a row's end (FRONT_ROW) outside every group */
function endsParagraph(s: string, from: number, to: number) {
  for (let k = from; k < to; ) {
    const c = s[k]
    if (c === '{') {
      const e = matchGroup(s, k)
      if (e < 0 || e > to) return false
      k = e
      continue
    }
    if (c !== '\\') {
      k++
      continue
    }
    const { name, end } = commandAt(s, k)
    if (name === 'par' || FRONT_ROW.test(name)) return true
    k = end
  }
  return false
}
/** the paper's macros of no argument whose body ends a table's row (ROW_END), by name: a name every definition of which, in any of
 *  the package's files and in any form, takes no parameter and has such a body — `\\newcommand{\\x}{…}`, \\renewcommand,
 *  \\providecommand, \\DeclareRobustCommand (starred or not, no `[n]` after the name), `\\def\\x{…}`, \\gdef, \\edef, \\xdef (no
 *  parameter text). A name also defined otherwise — with parameters (`\\renewcommand{\\x}[1]{…}`, `\\def\\x#1{…}`), by \\let, by
 *  xparse's commands, or with another body — is none (a row end later redefined with an argument would
 *  split its cell) */
/** a definition of a command in any form the walk reads: LaTeX's, TeX's, a \\let, a document command's (its name the first group set) */
const DEFINITION =
  /\\(?:(?:(?:re)?newcommand|providecommand|DeclareRobustCommand)\*?\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))|[egx]?def\s*\\([A-Za-z@]+)|let\s*\\([A-Za-z@]+)|(?:New|Renew|Provide|Declare)(?:Expandable)?DocumentCommand\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+)))/g
function rowEndsOf(texts: readonly string[]) {
  const out = new Set<string>(),
    other = new Set<string>()
  for (const t of texts.map(uncommented)) {
    for (const m of t.matchAll(DEFINITION)) {
      if (m.index > 0 && t[m.index - 1] === '\\') continue
      const [, nc, nb, nd, nl, nx, ny] = m,
        name = (nc ?? nb ?? nd ?? nl ?? nx ?? ny)!,
        k = skipSpaces(t, m.index + m[0].length)
      // (a definition of no parameter: its body's group right after the name, white space between; any other form is none)
      const e = (nc ?? nb ?? nd) && t[k] === '{' ? matchGroup(t, k) : -1
      if (e > 0 && ROW_END.test(t.slice(k + 1, e - 1).trim())) out.add(name!)
      else other.add(name!)
    }
  }
  for (const n of other) out.delete(n)
  return out
}
/**
 * The paper's macros of parameters whose body ends a table's row after what it sets (2610.40576v1's
 * \\cseg[2]{\\specialrule{…}\\multicolumn{2}{…}{\\textcolor{#2}{\\bfseries #1}}\\\\[4pt]}): name → its arguments' count, \\newcommand's
 * and \\renewcommand's form with no optional one, whose body sets one cell (no `&`). Read in a table as a row of its own: its
 * text a cell, the row ended after its arguments (tableGrid, the walk). A name defined otherwise as well is none
 */
function rowEndsAfterOf(texts: readonly string[]) {
  const out = new Map<string, number>(),
    other = new Set<string>()
  for (const t of texts.map(uncommented)) {
    // (every definition of a name, in any form (DEFINITION): one of LaTeX's with arguments and no optional one may be a row's
    // end; any other makes the name none, as a later \\def of it is TeX's)
    for (const d of t.matchAll(DEFINITION)) {
      if (d.index > 0 && t[d.index - 1] === '\\') continue
      const name = (d[1] ?? d[2] ?? d[3] ?? d[4] ?? d[5] ?? d[6])!
      const m = (d[1] ?? d[2]) ? /^\s*\[\s*(\d)\s*\]\s*(\[[^\]]*\])?\s*/.exec(t.slice(d.index + d[0].length)) : null
      if (!m) {
        other.add(name)
        continue
      }
      const n = Number(m[1]),
        k = d.index + d[0].length + m[0].length,
        e = t[k] === '{' ? matchGroup(t, k) : -1
      // (one whose body sets cells of its own, `&` between them, is read as the paper's macro is anywhere: its arguments' cells
      // are not known here)
      const body = e > 0 ? t.slice(k + 1, e - 1).trim() : ''
      if (n > 0 && !m[2] && e > 0 && ROW_END_TAIL.test(body) && !/(?:^|[^\\])&/.test(body)) out.set(name, n)
      else other.add(name)
    }
  }
  for (const n of other) out.delete(n)
  return out
}
/** a body's end that ends a table's row, as ROW_END reads a whole body: `\\\\` (starred, its space and option), \\tabularnewline
 *  or \\cr, the rules after it, not a `\\\\\\\\` that is a line end's own backslash: latex.ltx's \\tabularnewline, \\hline and
 *  \\cline, TeX's \\cr, booktabs.sty's \\toprule, \\midrule, \\bottomrule, \\cmidrule and \\addlinespace */
const ROW_END_TAIL =
  /(?:^|[^\\])(?:\\\\\*?\s*(?:\[[^\]]*\])?|\\tabularnewline|\\cr)\s*(?:\\(?:hline|midrule|toprule|bottomrule|cline\s*\{[^}]*\}|cmidrule\s*(?:\([^)]*\))?\s*\{[^}]*\}|addlinespace(?:\s*\[[^\]]*\])?)\s*)*$/
/** a macro's body that ends a table's row and does nothing else but draw its rules: `\\\\` (starred, with its space), \\tabularnewline,
 *  \\cr, a rule of booktabs' or LaTeX's after it */
const ROW_END =
  /^(?:\\\\\*?\s*(?:\[[^\]]*\])?|\\tabularnewline|\\cr)\s*(?:\\(?:hline|midrule|toprule|bottomrule|cline\s*\{[^}]*\}|cmidrule\s*(?:\([^)]*\))?\s*\{[^}]*\}|addlinespace(?:\s*\[[^\]]*\])?)\s*)*$/
/** where an inline TikZ picture that starts at s[at], after \\tikz, ends, as TikZ reads it: past its options (`[…]`), its
 *  group where one follows, else past the first `;` outside every group (a node's text in braces may hold one), within the
 *  paragraph (no blank line) and `to`; -1 where it does not */
function tikzCallEnd(s: string, at: number, to: number) {
  let k = skipSpaces(s, at)
  if (s[k] === '[') {
    const e = matchGroup(s, k, '[', ']')
    if (e < 0 || e > to) return -1
    k = skipSpaces(s, e)
  }
  if (s[k] === '{') {
    const e = matchGroup(s, k)
    return e < 0 || e > to ? -1 : e
  }
  for (let j = k, depth = 0; j < to; j++) {
    const c = s[j]
    if (c === '\\') {
      j++
      continue
    }
    if (c === '%') {
      j = skipComment(s, j)
      continue
    }
    if (c === '\n' && /^\n[ \t]*\n/.test(s.slice(j, j + 40))) return -1
    if (c === '{') depth++
    else if (c === '}') {
      if (--depth < 0) return -1
    } else if (c === ';' && depth === 0) return j + 1
  }
  return -1
}
/** where \\verb's text that starts at s[at], after its name (and its star), ends: past the next of its delimiter, as TeX reads it;
 *  -1 where none follows */
function verbEnd(s: string, at: number) {
  const d = s[at],
    e = d ? s.indexOf(d, at + 1) : -1
  return e < 0 ? -1 : e + 1
}
/** where an inline listing that starts at s[at], after its command's name, ends: past its optional keys, minted's
 *  language, and its code in a brace group or between two of a delimiter; -1 where it does not */
function inlineCodeEnd(s: string, at: number, name: string) {
  let k = at
  if (s[k] === '[') {
    const e = matchGroup(s, k, '[', ']')
    if (e < 0) return -1
    k = e
  }
  if (name === 'mintinline') {
    k = skipSpaces(s, k)
    if (s[k] !== '{') return -1
    const e = matchGroup(s, k)
    if (e < 0) return -1
    k = e
  }
  if (s[k] === '{') return matchGroup(s, k)
  if (!s[k] || /\s/.test(s[k]!)) return -1
  const e = s.indexOf(s[k]!, k + 1)
  return e < 0 || s.slice(k, e).includes('\n') ? -1 : e + 1
}

// ---------------------------------------------------------------- project
const listSources = (fsys: Fsys) => fsys.list().filter((f) => /\.(tex|sty)$/i.test(f))

/** TeX's macro definitions whose parameter text runs up to the body's brace: what stands in it is no command TeX runs */
const DEF_PRIMITIVES = new Set(['def', 'gdef', 'edef', 'xdef'])
/** LaTeX's definitions, whose body (their last argument, as the role table reads them) TeX runs only where the command
 *  or environment is used */
const DEFINERS =
  /^(?:(?:(?:re)?newcommand|providecommand)|DeclareRobustCommand|(?:re)?newenvironment|(?:New|Renew|Provide|Declare)Document(?:Command|Environment))$/
/**
 * The control words of s[from, to) that TeX acts on where they stand, in order, each { name, at, end, depth, env, inDef,
 * sure }: none in a comment, in a definition's parameter text (\\def\\x#1\\end{document}{…}), in a branch TeX skips
 * (\\iffalse … \\fi, \\iftrue's \\else, a \\newif's whose value it knows: `ifs` the paper's conditionals, `ifValues` the
 * values, newifValues), in an environment TeX reads by lines (LINE_ENVS, the paper's `lineEnvs`: a filecontents in the
 * preamble that writes a whole document out), in \\verb, or after the line of an \\endinput TeX acts on, where it stops
 * reading the file. `depth`, the brace groups open around it — a definition's body among them (\\def\\edo{…
 * \\end{document}}, 2608.23517's preamble) —; `inDef`, whether it stands in a definition's body, which TeX runs only
 * where the definition is used; `sure`, whether TeX surely acts on it: no conditional whose branch it cannot tell
 * (\\ifdefined, \\ifx, a \\newif set two ways) is open around it; `env`, an environment's name for \\begin and \\end
 */
function texCommands(
  s: string,
  { from = 0, to = s.length, lineEnvs = null, ifs = new Set(), ifValues = null }: TexScan = {},
): TexCommand[] {
  const out: TexCommand[] = [],
    defs: number[] = [],
    conds: { known: boolean }[] = []
  let depth = 0
  for (let i = from; i < to; i++) {
    const c = s[i]
    if (c === '%') {
      i = skipComment(s, i)
      continue
    }
    if (c === '{') {
      depth++
      continue
    }
    if (c === '}') {
      if (depth > 0) depth--
      continue
    }
    if (c !== '\\') continue
    const { name, end } = commandAt(s, i)
    if (!/^[A-Za-z@]+$/.test(name)) {
      i = end - 1
      continue
    }
    while (defs.length && defs.at(-1)! <= i) defs.pop()
    const inDef = defs.length > 0,
      sure = conds.every((x) => x.known)
    // conditionals where TeX reads them (one in a definition's body is that body's: \\def\\iffa{\\iffalse} skipped
    // 2608.23517's \\begin{document} to a \\fi): a branch TeX skips is passed over, \\iffalse's and a \\newif's set false,
    // or the \\else of \\iftrue and of one set true; any other one's branches are both read, neither surely
    if (!inDef && isConditional(name, ifs)) {
      const value = name === 'iftrue' ? true : name === 'iffalse' ? false : ifValues?.get(name)
      if (value === false) {
        const stop = branchEnd(s, end, to, ifs)
        if (stop > 0) {
          if (/\\else$/.test(s.slice(stop - 5, stop))) conds.push({ known: true })
          i = stop - 1
          continue
        }
      }
      conds.push({ known: value === true })
      i = end - 1
      continue
    }
    if (!inDef && (name === 'else' || name === 'or') && conds.length) {
      if (conds.at(-1)!.known) {
        const stop = branchEnd(s, end, to, ifs, { toFi: true })
        if (stop > 0) {
          conds.pop()
          i = stop - 1
          continue
        }
      }
      i = end - 1
      continue
    }
    if (!inDef && name === 'fi') {
      conds.pop()
      i = end - 1
      continue
    }
    // \\newif\\ifx and \\let\\ifx\\iftrue name a conditional, which TeX does not open there
    if (name === 'newif' || name === 'let') {
      let k = skipSpaces(s, end)
      if (s[k] === '\\') k = commandAt(s, k).end
      if (name === 'let') {
        k = skipSpaces(s, k)
        if (s[k] === '=') k = skipSpaces(s, k + 1)
        if (s[k] === '\\') k = commandAt(s, k).end
      }
      out.push({ name, at: i, end, depth, inDef, sure })
      i = k - 1
      continue
    }
    // \\endinput: TeX reads the rest of its line, then nothing more of the file
    if (name === 'endinput' && !inDef && sure) {
      const eol = s.indexOf('\n', end)
      to = Math.min(to, eol < 0 ? s.length : eol)
    }
    if (name === 'verb' || name === 'lstinline') {
      const d = s[end]
      const e = d && !/[\s{[]/.test(d) ? s.indexOf(d, end + 1) : -1
      if (e > 0) {
        i = e
        continue
      }
    }
    if (DEF_PRIMITIVES.has(name)) {
      // \\def\\x<parameter text>{body}: the name and the parameter text, which ends at the body's brace
      let k = skipSpaces(s, end)
      k = s[k] === '\\' ? commandAt(s, k).end : k + 1
      while (k < to && s[k] !== '{' && s[k] !== '%') k++
      out.push({ name, at: i, end, depth, inDef, sure })
      const e = s[k] === '{' ? matchGroup(s, k) : -1
      if (e > 0) defs.push(e)
      i = k - 1
      continue
    }
    if (DEFINERS.test(name)) {
      const params = commandParams(name),
        r = params && readArgs(s, end, params, to)
      if (r?.complete && r.end > end) defs.push(r.end)
    }
    const m = (name === 'begin' || name === 'end') && /^\s*\{([^{}]*)\}/.exec(s.slice(end, end + 200))
    if (m) {
      const env = m[1]!.trim(),
        after = end + m[0].length
      out.push({ name, at: i, end: after, depth, env, inDef, sure })
      // (one in a definition's body is read where the definition is used, not here: \\newcommand\\start{\\begin{fx}} in a
      // preamble read to the body's \\end{fx} past the real \\begin{document})
      if (name === 'begin' && !inDef && isLineEnv(env, lineEnvs)) {
        i = endOfEnv(s, after, env)[1] - 1
        continue
      }
      i = after - 1
      continue
    }
    out.push({ name, at: i, end, depth, inDef, sure })
    i = end - 1
  }
  return out
}
/**
 * The document's bounds in a main file as TeX finds them (texCommands): `begin` where its \\begin{document} stands and
 * `body` where the body starts after it, the first one outside every brace group; `end` where the first \\end{document}
 * after it stands, outside every group, or the text's end. -1 for `begin` and `body` where the file has none. Taken as
 * the first match of the raw text, a commented `%\\end{document}` ended ResNet's walk before its appendix C
 * (1512.03385), a comment's "until \\end{document}" ended 2608.11084's four lines into its body, and a \\def in the
 * preamble that holds one gave 2608.23517 no unit at all. A text whose groups never close at a \\begin{document} (a
 * brace TeX reads otherwise than the scanner) has the first one at any depth
 */
export function documentBounds(s: string, options: TexScan = {}): { begin: number; body: number; end: number } {
  return boundsOf(texCommands(s, options), s)
}
/** documentBounds from a file's commands (texCommands), read once for all a file's readers */
function boundsOf(cmds: readonly TexCommand[], s: string) {
  const isDoc = (c: TexCommand, name: string) => c.name === name && c.env === 'document'
  // the first TeX surely acts on outside every group (none in a conditional it cannot tell: \\ifdefined\\x\\end{document}\\fi),
  // else the first outside every group, else the first
  const first = (list: readonly TexCommand[]) =>
    list.find((c) => c.depth === 0 && c.sure) ?? list.find((c) => c.depth === 0) ?? list[0]
  const begin = first(cmds.filter((c) => isDoc(c, 'begin')))
  const end = first(cmds.filter((c) => isDoc(c, 'end') && (!begin || c.at > begin.at)))
  return { begin: begin ? begin.at : -1, body: begin ? begin.end : -1, end: end ? end.at : endinputCut(cmds, s) }
}
/** where TeX stops reading a file: the end of the line of an \\endinput it surely acts on (its commands, texCommands),
 *  else its end */
function endinputCut(cmds: readonly TexCommand[], s: string) {
  const c = cmds.find((x) => x.name === 'endinput' && x.sure && !x.inDef)
  if (!c) return s.length
  const eol = s.indexOf('\n', c.end)
  return eol < 0 ? s.length : eol
}
/** the \\end{document}s of a file TeX surely acts on where they stand (its commands, texCommands), by where each starts:
 *  the walk stops at one of them, and at no other (one TeX never reaches: after an \\endinput, in a \\newif's false
 *  branch) */
function documentEnds(cmds: readonly TexCommand[]) {
  return new Set(cmds.filter((c) => c.name === 'end' && c.env === 'document' && c.sure && !c.inDef).map((c) => c.at))
}
/** the main file's \\usepackage[…]{inputenc} that TeX acts on, the first in its preamble (LaTeX loads a package once: a
 *  second with other options is an option clash, not a switch): { start, end, options } or null */
export function inputencOf(s: string, options: TexScan = {}): { start: number; end: number; options: string } | null {
  return inputencFrom(texCommands(s, options), s)
}
/** inputencOf from a file's commands (texCommands), read once for all a file's readers */
function inputencFrom(cmds: readonly TexCommand[], s: string) {
  const { begin } = boundsOf(cmds, s)
  for (const c of cmds) {
    if (begin >= 0 && c.at >= begin) break
    if (c.name !== 'usepackage') continue
    const m = /^\s*\[([^\]]*)\]\s*\{\s*inputenc\s*\}/.exec(s.slice(c.end, c.end + 400))
    if (m) return { start: c.at, end: c.end + m[0].length, options: m[1]! }
  }
  return null
}

/** the package's tabularray tables (TBLR_ENVS and the names \\NewTblrEnviron gives), and whether \\SetTblrInner makes
 *  every table's cells math; comments taken out first */
const tblrOf = (texts: readonly string[]) => {
  const text = texts.map(uncommented).join('\n')
  const named = [...text.matchAll(/\\NewTblrEnviron\s*\{\s*([^}\s]+)\s*\}/g)].map((m) => m[1]!)
  const inner = [...text.matchAll(/\\SetTblrInner\s*(?:\[[^\]]*\])?\s*\{/g)].map((m) => {
    const e = matchGroup(text, m.index + m[0].length - 1)
    return e > 0 ? text.slice(m.index, e) : ''
  })
  return { tblrEnvs: new Set([...TBLR_ENVS, ...named]), tblrMath: inner.some((t) => TBLR_MATH.test(t)) }
}

// ---------------------------------------------------------------- the bibliography
/** an entry's unit's kind, one unit an entry (bibliography; PIPELINE 29's `refnames`, an entry's names cut apart, is made no
 *  more: PIPELINE 30) */
const BIB_KINDS: KeySet<string> = new Set(['reference'])
/**
 * The source's units with an author block's later units (frontBlock's `later`: the rows cut apart from what was one unit, its
 * names or its places), then a bibliography's entries, moved after every other, each in their order (in place): they are numbered
 * after the last of the rest, so that no other unit's number is what it was before they were units of their own (a translation
 * held by a unit's number, the gate pack's, is still that unit's: what was one unit of an author block keeps its number in the
 * first unit cut from it), and the units a host cuts before the job's .bbl is made keep their numbers when the entries come
 * after it (compile/paper.ts madeBibliography). Nothing reads a place or an entry by its place among the units: their marks place
 * them on the page, a place is searched on arXiv's page as a float is (it is set where the class sets it: amsart's addresses at
 * the paper's end), the ledger's zone reads the entries' marks. But for the anchoring, which reads the text's
 * order: a unit without marks is searched between its marked neighbours in the order TeX sets the text,
 * so the order the walk met the units in is given beside them. Returns it, the units' new indices in that order (`texOrder`),
 * or null where nothing moved: 1810.04805v2's appendix comes after its bibliography, whose entries, numbered last, were the
 * appendix's last paragraphs' next neighbour, on page 10, and those of its page 16 the marks did not bound were found nowhere
 */
function entriesLast(units: SourceUnit<WalkFile>[]) {
  // (`last`: a block of the author block's no engine before cut a unit of (ownLater), after every other unit but the entries,
  // which stay last: a bibliography BibTeX makes in the prepare's first pass is appended after the units (compile/paper.ts
  // madeBibliography, which holds those before it as they were))
  const last = units.filter((u) => u.last)
  const later = units.filter((u) => u.later && !u.last && !BIB_KINDS.has(u.kind)),
    entries = units.filter((u) => BIB_KINDS.has(u.kind) && !u.last)
  if (!later.length && !entries.length && !last.length) return null
  const walked = units.slice()
  const rest = units.filter((u) => !u.later && !u.last && !BIB_KINDS.has(u.kind))
  units.length = 0
  units.push(...rest, ...later, ...last, ...entries)
  const index = new Map(units.map((u, i) => [u, i]))
  return walked.map((u) => index.get(u))
}
/** the commands of a bibliography that set their last argument as text, by how many arguments come before it: REVTeX's and
 *  acmart's fields (\\bibinfo{title}{…}, \\bibfield{author}{…}), REVTeX's name fonts, a quoted or shown title, IEEEtran's
 *  language, and REVTeX's link with no address (\\href@noop {} {…}, its head's `\\@secondoftwo`: a journal part with no DOI,
 *  a note; its content the text, with the groups it holds, nothing to link: PDF-READER
 *  §18.33). Any other command of a .bbl is what the walk makes of it elsewhere: \\newblock a placeholder, \\url and \\href
 *  theirs, \\emph a pair */
const BIB_TEXT = new Map([
  ['bibinfo', 1],
  ['bibfield', 1],
  ['bibnamefont', 0],
  ['bibfnamefont', 0],
  ['citenamefont', 0],
  ['enquote', 0],
  ['showarticletitle', 0],
  ['BIBforeignlanguage', 1],
  ['href@noop', 1],
])
/** a \\bibinfo field that is no prose: kept as the paper has it, one placeholder. BibTeX's fields as the styles declare them:
 *  apsrev4-2.bst's doi, url, eprint, isbn, issn, archive, archivePrefix, primaryClass, eid; ACM-Reference-Format.bst's lccn;
 *  amsplain.bst's mrnumber; aomplain.bst's zbl */
const BIB_KEPT_FIELD = /^(?:doi|url|eprint|isbn|issn|archive|archiveprefix|primaryclass|eid|lccn|mrnumber|zbl)$/i
/**
 * A bibliography (thebibliography's body, `from` after its \\begin, `to` its \\end): each \\bibitem's entry, from its key's
 * group to the next \\bibitem or the end, is one unit of kind `reference` (the reader's "References"), whole: the names it
 * opens with are the entry's, never a unit of their own nor of the "names" toggle (PDF-READER §19.13: the
 * references and the author block are each their own toggle's, decoupled — "names" is the author block under the title alone —,
 * and an entry is never set in two pieces styled apart). Its label (\\bibitem's optional argument, set in the list's label
 * box) and its key are no piece of it; what precedes the first \\bibitem (the style's \\providecommand's) is no unit, nor is
 * REVTeX's \\BibitemOpen and \\BibitemShut. In an entry its numbers stay the original's ink (keepNumbers), its web addresses
 * and formulas too, as everywhere. A bibliography a paper sets otherwise (biblatex's \\printbibliography, from biber's data)
 * has no \\bibitem here: its text is the ledger's `references`, between its name and the next unit. The entries' units are
 * numbered after every other unit of the source (entriesLast)
 */
function bibliography(s: string, from: number, to: number, b: Builder, ctx: Ctx) {
  const { end: start } = argsOfForm(s, from, '{')
  const scan = (c: [number, number]) =>
    texCommands(s, { from: c[0], to: c[1], lineEnvs: ctx.lineEnvs, ifs: ctx.ifs, ifValues: ctx.ifValues }).filter(
      (x) => x.depth === 0 && !x.inDef,
    )
  const items = scan([start, to]).filter((c) => c.name === 'bibitem')
  const saved = b.kind,
    savedDefs = ctx.bibDefs
  // (what the lines before its first entry define, the style's \providecommand's: an entry's field commands read by them)
  ctx.bibDefs = bibDefinitions(s.slice(start, items[0]?.at ?? to), ctx.macros)
  b.flush()
  items.forEach((c, n) => {
    const form = argsOfForm(s, c.end, '[{')
    let a = form.end,
      z = n + 1 < items.length ? items[n + 1]!.at : to
    const key = bibKeyOf(
      s,
      form.args.find((g) => g.kind === 'req'),
    )
    const cmds = scan([a, z])
    // (REVTeX's entry: its text between \\BibitemOpen and \\BibitemShut{…})
    const open = cmds.find((x) => x.name === 'BibitemOpen'),
      shut = cmds.find((x) => x.name === 'BibitemShut')
    if (open && !/\S/.test(s.slice(a, open.at).replace(/%.*$/gm, ''))) a = open.end
    if (shut && shut.at > a) z = shut.at
    const before = b.units.length
    b.kind = 'reference'
    walk(s, a, z, b, ctx)
    b.flush()
    // (its key, on the entry's first unit: where hyperref sets the entry's destination, at the \bibitem, before its text)
    if (key !== null) {
      const first = b.units
        .slice(before)
        .filter((u) => u.kind === 'reference' && u.file === b.file)
        .sort((x, y) => x.start - y.start)[0]
      if (first) first.key = key
    }
    // (the list backref sets after the entry, the pages that cite it: a piece of the unit that ends the entry's first paragraph,
    // where backref's parscan reads the entry to (`#2\par`) and sets the list, after its numbers are kept, so that it is never
    // what a number stands beside; an entry's later paragraphs, a paper's own \bibitem in a macro (\mbibitem), are TeX's other
    // entries, whose lists are set after them, and their units hold no piece: their lists the page's as before)
    if (ctx.backref) {
      const made = b.units
        .slice(before)
        .filter((u) => u.kind === 'reference' && u.file === b.file)
        .sort((x, y) => x.start - y.start)
      const ends = (u: SourceUnit<WalkFile>, next: SourceUnit<WalkFile> | undefined) =>
        PARAGRAPH_END.test(uncommented(s.slice(u.end, next ? next.start : z)))
      const first = made.find((u, j) => ends(u, made[j + 1])) ?? made.at(-1)
      first?.pieces.push(phPiece(BACKREF_LIST))
    }
  })
  b.kind = saved
  ctx.bibDefs = savedDefs
}
/** a `\\bibitem`'s key (its required argument, `arg`), where the argument is characters only as the source reader reads it, its
 *  comments out as TeX takes them (texUncommented: apacite writes `{%` and the key on the next line): no control sequence (`\\`),
 *  no group (`{`, `}`), no active character (`~`): nothing TeX would expand or read otherwise than as the characters written.
 *  Every other character is the key's as written; null where there is none. hyperref
 *  names the entry's destination `cite.<key>` (hyperref.sty's \\@bibitem and \\@lbibitem; natbib's \\NAT@anchor through
 *  \\hyper@natanchorstart): whether a destination's name equals it is the landing's to read (locate/targets.ts), never a class
 *  of characters here */
function bibKeyOf(s: string, arg: GroupArg | undefined): string | null {
  if (!arg) return null
  const key = texUncommented(s.slice(arg.start + 1, arg.end - 1))
  return key.length && !/[\\{}%~]/.test(key) ? key : null
}
/**
 * What a bibliography's head (the lines before its first entry, as a style writes them) defines, by name, where it is in force
 * for the entries after it: each command's declared arguments and its body, read in the order TeX runs them — apsrev4-2's
 * `\providecommand \bibinfo [0]{\@secondoftwo}%` and `\providecommand \bibnamefont [1]{#1}%`, ACM's
 * `\providecommand\bibinfo[2]{#2}` and `\ifx \showarticletitle \undefined \def \showarticletitle #1{#1} \fi`. A paper's own
 * definition (`defined`, paperMacros) comes before the .bbl: a \providecommand, a \newcommand or a tested \def of the head
 * defines nothing then, and any other definition replaces it for the entries (the entries' reader takes the head's first);
 * what a class or a package defines is not seen, and a style's \providecommand is taken for it: TeX Live's classes that define
 * these commands define them so (revtex4-2's `\providecommand\bibinfo[2]{#2}`)
 */
function bibDefinitions(head: string, defined: ReadonlyMap<string, unknown> = new Map()) {
  const out = new Map<string, BibDef>(),
    t = texUncommented(head)
  // (read in the order TeX runs them, from what is in force before the bibliography, the paper's own definitions: LaTeX's
  // \\providecommand defines only what is undefined, and its \\newcommand refuses what is defined (\\@ifdefinable), as does a
  // \\def under a test that the command is undefined (TeX's \\ifx against \\undefined or \\relax, \\csname's \\relax for an
  // undefined name, the kernel's \\@ifundefined); \\renewcommand, \\DeclareRobustCommand and a \\def, \\gdef, \\edef, \\xdef
  // otherwise replace what is in force. A `[n][default]` makes the first argument optional, as \\newcommand reads it)
  const re =
    /\\(?:(provide|new|renew)command\*?\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))\s*(?:\[(\d)\])?(\s*\[[^\]]*\])?|[egx]?def\s*\\([A-Za-z@]+)\s*((?:#\d\s*)*)|DeclareRobustCommand\*?\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))\s*(?:\[(\d)\])?(\s*\[[^\]]*\])?)(?=\s*\{)/g
  // (a definition of a command in a branch of a test that the command is undefined runs only where TeX takes that branch: the
  // first where the command was undefined when TeX met the test, the other where it was defined; each test's state read once,
  // where TeX meets it)
  const tests = undefinedTests(t),
    was = new Map<number, boolean>()
  for (const m of t.matchAll(re)) {
    const name = (m[2] ?? m[3] ?? m[6] ?? m[8] ?? m[9])!,
      k = skipSpaces(t, m.index + m[0].length),
      e = t[k] === '{' ? matchGroup(t, k) : -1
    for (const x of tests) if (x.at < m.index && !was.has(x.at)) was.set(x.at, out.has(x.name) || defined.has(x.name))
    const within = ([from, to]: readonly [number, number]) => from <= m.index && m.index < to
    // (the innermost test whose branch holds it, whatever command it defines; a direct \\ifx\\x\\relax decided only where x is
    // defined, which no \\relax is: undefined, x is no \\relax either unless a \\csname made it one, which the head does not say)
    const test = tests.findLast((x) => x.branches.some(within) && (!x.relax || was.get(x.at)))
    if (test && within(test.branches[0]!) === was.get(test.at)) continue
    const unlessDefined =
      m[1] === 'provide' || m[1] === 'new' || (m[6] !== undefined && UNDEFINED_TEST(name).test(t.slice(0, m.index)))
    if (e < 0 || (unlessDefined && (out.has(name) || defined.has(name)))) continue
    out.set(name, {
      params: m[6] !== undefined ? (m[7]!.match(/#\d/g) ?? []).length : Number(m[4] ?? m[10] ?? 0),
      def: t.slice(k + 1, e - 1),
      ...((m[4] && m[5]) || (m[10] && m[11]) ? { opt: true } : {}),
    })
  }
  return out
}
/** the tests in a bibliography's head that a command is undefined (UNDEFINED_TEST's forms), each with its command's name,
 *  where it stands and its branches as TeX takes them: the first, run where the command is undefined, and the other (none where
 *  the test has no second): `\\@ifundefined{name}{…}{…}`'s two groups, an \\ifx test's branches before and after its \\else */
function undefinedTests(t: string) {
  const out: { name: string; at: number; branches: (readonly [number, number])[]; relax?: true }[] = []
  const re =
    /\\@ifundefined\s*\{\s*([A-Za-z@]+)\s*\}|(?:\\expandafter\s*\\ifx\s*\\csname\s*([A-Za-z@]+)\s*\\endcsname|\\ifx\s*\\([A-Za-z@]+)(?![A-Za-z@]))\s*\\(?:undefined|@undefined|relax)(?![A-Za-z@])/g
  for (const m of t.matchAll(re)) {
    const end = m.index + m[0].length
    if (m[1]) {
      const a = skipSpaces(t, end),
        ae = t[a] === '{' ? matchGroup(t, a) : -1,
        b = ae > 0 ? skipSpaces(t, ae) : -1,
        be = b > 0 && t[b] === '{' ? matchGroup(t, b) : -1
      if (ae > 0)
        out.push({
          name: m[1],
          at: m.index,
          branches:
            be > 0
              ? [
                  [a, ae],
                  [b, be],
                ]
              : [[a, ae]],
        })
      continue
    }
    const c = conditionalAt(t, end, t.length, new Set())
    if (c)
      out.push({
        name: (m[2] ?? m[3])!,
        at: m.index,
        ...(m[3] && /\\relax\s*$/.test(m[0]) ? { relax: true as const } : {}),
        branches:
          c.elseFrom >= 0
            ? [
                [c.thenFrom, c.thenTo],
                [c.elseFrom, c.elseTo],
              ]
            : [[c.thenFrom, c.thenTo]],
      })
  }
  return out
}
/** a source that ends in a test that a command (`name`) is undefined, the branch that defines it next: TeX's `\\ifx \\name
 *  \\undefined` (or \\@undefined, or \\relax, which \\csname makes of an undefined name), `\\expandafter\\ifx\\csname name
 *  \\endcsname\\relax`, LaTeX's `\\@ifundefined{name}{` */
const UNDEFINED_TEST = (name: string) =>
  new RegExp(
    String.raw`(?:\\ifx\s*\\${name}(?![A-Za-z@])\s*\\(?:undefined|@undefined|relax)|\\expandafter\s*\\ifx\s*\\csname\s*${name}\s*\\endcsname\s*\\relax|\\@ifundefined\s*\{\s*${name}\s*\}\s*\{)\s*$`,
  )
/** TeX's text ligatures of quotation marks and dashes as the characters they set (`` “, '' ”, ` ‘, ' ’, --- —, -- –) */
const texMarks = (t: string) =>
  t
    .replace(/``/g, '\u201c')
    .replace(/''/g, '\u201d')
    .replace(/`/g, '\u2018')
    .replace(/'/g, '\u2019')
    .replace(/---/g, '\u2014')
    .replace(/--/g, '\u2013')
/**
 * The characters a pair's command prints around its argument `arg`, by its definition (`macro`: paperMacros' or bibDefinitions'),
 * where its replacement text is that argument between marks and nothing else — no letter, no digit, no command, no group:
 * `{``#1''}`, 2610.10069v1's \\enquote and REVTeX's .bbl's — as { before, after }, TeX's ligatures read; null else. What a command
 * prints as characters is characters (PDF-READER §18.32): the marks are text of the unit, its source with
 * them, and what a translator does with quotation marks is the translator's
 */
function wrapOf(macro: Macro | BibDef | undefined, arg: number) {
  const body = macro && typeof macro.def === 'string' ? texUncommented(macro.def) : null
  const m = body && /^([^#\\{}%$&~^_\p{L}\p{N}]*)#([1-9])([^#\\{}%$&~^_\p{L}\p{N}]*)$/u.exec(body)
  if (!m || Number(m[2]) !== arg || Number(m[2]) > (macro!.params ?? 0) || !/\S/.test(m[1]!) || !/\S/.test(m[3]!))
    return null
  return { before: texMarks(m[1]!), after: texMarks(m[3]!) }
}
/** a variant of csquotes' English style */
type QuoteVariant = 'american' | 'british'
/** csquotes' English style as csquotes.def (v5.2o) declares it, each variant's marks, the outer level's then the inner's:
 *  \DeclareQuoteStyle[american]{english} \textquotedblleft and \textquotedblright, then \textquoteleft and \textquoteright;
 *  [british]{english} the two the other way round. Held to csquotes.def in each pinned compile image by the release check's
 *  csquotes-styles (lab/source/csquotes-styles.mjs) */
export const CSQUOTES_ENGLISH: Readonly<Record<QuoteVariant, readonly (readonly [string, string])[]>> = Object.freeze({
  american: [
    ['\u201c', '\u201d'],
    ['\u2018', '\u2019'],
  ],
  british: [
    ['\u2018', '\u2019'],
    ['\u201c', '\u201d'],
  ],
})
/** the names csquotes.def gives a variant of its English style, the variant each selects: its aliases of the style
 *  (\DeclareQuoteAlias[<variant>]{english}{<name>}) and its babel aliases of those (\DeclareQuoteAlias{<variant>}{<name>}), but
 *  `default` (CSQUOTES_DEFAULT) and its style paths (`latin/britishquotes`), no language's names. Held to csquotes.def as
 *  CSQUOTES_ENGLISH is */
export const CSQUOTES_NAMES: Readonly<Record<string, QuoteVariant>> = Object.freeze({
  american: 'american',
  canadian: 'american',
  english: 'american',
  british: 'british',
  australian: 'british',
  newzealand: 'british',
  USenglish: 'american',
  usenglish: 'american',
  UKenglish: 'british',
  ukenglish: 'british',
})
/** the variant csquotes.def makes its default style (\DeclareQuoteAlias[american]{english}{default}) */
export const CSQUOTES_DEFAULT: QuoteVariant = 'american'
/**
 * csquotes' quotation marks where the paper loads it and they can be read off its own files: the outer level's and the inner
 * level's (`levels`), as a variant of its English style sets them (CSQUOTES_ENGLISH), where it is loaded with no style but
 * `style=american`, `english` or `USenglish`, no `autostyle` but `autostyle=false`, no \\setquotestyle, and babel's or
 * polyglossia's main language, where one is named, one of CSQUOTES_NAMES; `{ known: false }` where the style is another the
 * source alone cannot tell (the compile's glyphs would be the fact: not read here); null where csquotes is not loaded. The
 * variant: babel's main language's (its `main=`, else its last language option), which csquotes' default option
 * autostyle=tryonce takes at the end of the preamble; csquotes' default (CSQUOTES_DEFAULT) where `style=` or `autostyle=false`
 * keeps it, where no language is named, and under polyglossia, whose main language csquotes reads as \\mainbabelname: by its
 * name alone (the reader reads no `variant=`) the pinned TeX Live set the default's marks
 */
function csquotesOf(texts: readonly string[]): Ctx['quotes'] {
  const t = texts.map(uncommented).join('\n')
  const m = /\\usepackage\s*(?:\[([^\]]*)\])?\s*\{[^}]*\bcsquotes\b[^}]*\}/.exec(t)
  if (!m) return null
  const opts = (m[1] ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
  const style = opts.find((o) => /^style\s*=/.test(o))?.replace(/^style\s*=\s*/, '')
  const variantOf = (l: string | undefined) =>
    l !== undefined && Object.hasOwn(CSQUOTES_NAMES, l) ? CSQUOTES_NAMES[l] : undefined
  // babel's main language: the one its `main=` option names, wherever it stands among the options, else its last language
  // option. babel.sty (v26.3) stores each key=value option as \bbl@opt@<key> (lines 401, 405-410), appends \bbl@opt@main to the
  // languages it loads (4238-4240) and takes it out of the list before it (4260-4273): the main language is loaded last. Its
  // other key=value options (provide=, shorthands=, …) are not read
  const babelOptions = [...t.matchAll(/\\usepackage\s*\[([^\]]*)\]\s*\{babel\}/g)].flatMap((b) =>
    b[1]!
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  )
  const babelMain = babelOptions.map((x) => /^main\s*=\s*(.+)$/.exec(x)?.[1]).find((x) => x !== undefined)
  const babelLanguage = babelMain ?? babelOptions.filter((x) => !x.includes('=')).at(-1)
  const main = /\\setmainlanguage\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/.exec(t)?.[1]?.trim()
  // (the styles a `style=` names that the reader reads: csquotes.def's aliases of the American variant, american, english and
  // USenglish; another, of either variant, is a style it does not tell)
  const known =
    !opts.some((o) => /^autostyle\b/.test(o) && !/=\s*false$/.test(o)) &&
    !/\\setquotestyle\b/.test(t) &&
    (!style || /^(?:american|english|USenglish)$/.test(style)) &&
    (babelLanguage === undefined || variantOf(babelLanguage) !== undefined) &&
    (!main || variantOf(main) !== undefined)
  if (!known) return { known }
  const adapts = !style && !opts.some((o) => /^autostyle\b/.test(o))
  return { known, levels: CSQUOTES_ENGLISH[(adapts && !main && variantOf(babelLanguage)) || CSQUOTES_DEFAULT] }
}
/** csquotes' marks for an \\enquote at the walk's quotation level (`ctx.quoteLevel`, 0 outside one; `\\enquote*` one level in,
 *  `end` past its name and star), alternating by level; null where the paper does not load csquotes or its marks are unknown */
function quoteMarks(s: string, end: number, ctx: Ctx) {
  if (!ctx.quotes?.known) return null
  const level = (ctx.quoteLevel ?? 0) + (s[end - 1] === '*' ? 1 : 0)
  const [before, after] = ctx.quotes.levels![level % 2]!
  return { before, after, level: level + 1 }
}
/** the declarations a group scopes (tex-kernel.ts DECLARATION_WORDS) */
const DECLARATIONS = new Set(DECLARATION_WORDS)
/** a call that prints its argument (s[from, to)) between marks: the opening mark text with the call's source up to its argument's
 *  open, the argument walked (at the next quotation level, for csquotes), the closing mark text with the rest of the call's source
 *  to `e`; the pair's id spent as the pair's was, so that every pair after it keeps its id. Returns `e` */
function withMarks(
  s: string,
  i: number,
  from: number,
  to: number,
  e: number,
  marks: { before: string; after: string; level?: number },
  b: Builder,
  ctx: Ctx,
) {
  const inner = marks.level === undefined ? ctx : { ...ctx, quoteLevel: marks.level }
  // (an argument that holds a declaration of its own keeps the group that scopes it, `{`…`}`, the marks outside it as TeX prints
  // them: written as text alone, `\\enquote{\\bfseries bold words}` let the switch run past the quote, the markers wire putting
  // it after the unit's text. Whether such a group sets a face is the group's own reading)
  if (declares(s, from, to)) {
    b.letter(marks.before, s.slice(i, from - 1), i, from - 1, true)
    const id = b.open('{', from - 1)
    walk(s, from, to, b, inner)
    b.close(id, s.slice(to, e), e)
    b.letter(marks.after, '', e, e, true)
    return e
  }
  b.pairId++
  b.letter(marks.before, s.slice(i, from), i, from, true)
  walk(s, from, to, b, inner)
  b.letter(marks.after, s.slice(to, e), to, e, true)
  return e
}
/** a declaration a group scopes (tex-kernel.ts DECLARATION_WORDS: a face, a size, a family, an alignment; and \\color)
 *  at the top level of s[from, to) */
function declares(s: string, from: number, to: number) {
  let depth = 0
  for (let k = from; k < to; k++) {
    const c = s[k]
    if (c === '%') {
      while (k < to && s[k] !== '\n') k++
      continue
    }
    if (c === '{') depth++
    else if (c === '}') depth--
    else if (c === '\\') {
      const m = /^\\([A-Za-z@]+)/.exec(s.slice(k, k + 40))
      if (!m) {
        k++
        continue
      }
      if (!depth && (DECLARATIONS.has(m[1]!) || m[1] === 'color')) return true
      k += m[0].length - 1
    }
  }
  return false
}
/** whether a pair's command, by its definition (`def`: paperMacros' or bibDefinitions'), sets its argument `arg` (the one the
 *  walk makes the pair's content, from 1, the last it takes) and nothing else: such a pair sets nothing over what it holds, and
 *  goes on no wire. No name is listed: a style that sets the field in small capitals, a paper's
 *  `\newcommand\bibnamefont[1]{\textsc{#1}}`, is no identity and stays a pair */
function identityPair(macro: Macro | BibDef | undefined, arg: number | undefined) {
  const sel = macro && selectsArgument(macro.params, typeof macro.def === 'string' ? texUncommented(macro.def) : null)
  return !!sel && sel.arg === arg && sel.of === arg
}
/**
 * The placeholder of the list backref.sty sets at a bibliography entry's end (hyperref's `backref` and `pagebackref`): the pages
 * or sections that cite it, each a link back. With its default parscan, backref reads the whole entry as an argument (\bibitem
 * redefined, `\BR@@bibitem#1#2\par`), sets it, then the list (\BR@backref, through \backrefalt or \backref), so the list is
 * TeX's, after the entry's text and its end mark, in none of its pieces: left on the page where the entry is drawn translated
 * over it (2610.37668v1's "2, 25"). The unit that ends the entry's first paragraph ends in this piece: no byte of the source
 * (patch writes none), its marks set by LAYOUT_TEX's hook around the list itself (marks/marks.ts layoutMarking: `\axtbrname`),
 * so that the list is its ink, which the layer draws after the entry's translation, its links with it; an entry TeX sets no list
 * for has none there
 */
export const BACKREF_LIST = '\\axtbackref'
/** a paragraph's end in TeX's source: a blank line or \\par (the end of what backref's parscan reads of an entry) */
const PARAGRAPH_END = /\n[ \t]*\n|\\par(?![A-Za-z@])/
/** whether the package turns backref's lists on at a bibliography's entries: in one of its files (a class's too: myarxiv.cls,
 *  weco_paper.cls), a command that loads a package or sets its options (\\usepackage, \\RequirePackage, \\PassOptionsToPackage,
 *  \\documentclass, \\LoadClass, \\hypersetup) names backref or hyperref's option (`backref`, `pagebackref`: a word of its own, not
 *  `=false`) in its arguments, and none says \\backrefparscanfalse, under which the list is set where the entry's \\backrefprint
 *  stands, inside its text. A mention elsewhere (prose, a test such as \\@ifpackagewith) turns nothing on, and one that turns
 *  nothing on all the same gives each entry a piece TeX sets nothing for (EMPTY) */
function backrefOf(texts: readonly string[]) {
  const t = texts.map(uncommented).join('\n')
  if (/\\backrefparscanfalse(?![A-Za-z@])/.test(t)) return false
  for (const m of t.matchAll(BACKREF_SETTERS)) {
    // (the command's arguments, optional and braced, as many as follow it: white space between)
    let k = m.index + m[0].length,
      args = ''
    for (;;) {
      k = skipSpaces(t, k)
      const close = t[k] === '[' ? ']' : t[k] === '{' ? '}' : null
      if (!close) break
      const e = matchGroup(t, k, t[k], close)
      if (e < 0) break
      args += ` ${t.slice(k + 1, e - 1)}`
      k = e
    }
    if (BACKREF_WORD.test(args)) return true
  }
  return false
}
/** the commands that load a package or set its options (backrefOf): latex.ltx's \\usepackage, \\RequirePackage,
 *  \\PassOptionsToPackage, \\documentclass, \\LoadClass; hyperref.sty's \\hypersetup */
const BACKREF_SETTERS =
  /\\(?:usepackage|RequirePackage|PassOptionsToPackage|documentclass|LoadClass|hypersetup)(?![A-Za-z@])/g
/** backref's name, or hyperref's option that loads it, as a word of an argument, not set false */
const BACKREF_WORD = /(?<![A-Za-z@\\])(?:page)?backref(?![A-Za-z@]|\s*=\s*false\b)/
/** a token of an entry's text that is a number and no word — a year, pages, a volume and its issue: "1994.", "157--166,",
 *  "5(2):157--166" — a digit in it, no letter, white space or a piece that sets none on either side; or a DOI written out,
 *  letters and all ("10.1007/s00125-020-05190-9."), whose left may be any character but a letter or a digit ("doi:10.…") */
const NUMBER_TOKEN = /[^\s\p{L}]*\d[^\s\p{L}]*/gu
const DOI_TOKEN = /10\.\d{4,9}\/\S+/gu
/** a placeholder keepNumbers makes of either: a token of one, characters TeX sets as written (none of its special characters,
 *  so no command, group or formula: the marks' class of a number, marks.ts NUMBER) — the entry's first ink where it comes first
 *  (headStartOf) */
const KEPT_NUMBER = /^(?:[^\s\p{L}\\{}$%#&^_~]*\d[^\s\p{L}\\{}$%#&^_~]*|10\.\d{4,9}\/[^\s\\{}$%#&^_~]+)$/u
/** a text's tokens of either, in order: its DOIs, then its numbers outside them */
function numberTokens(s: string) {
  const dois = [...s.matchAll(DOI_TOKEN)].map((m) => ({ index: m.index, text: m[0], doi: true }))
  const inDoi = (a: number, b: number) => dois.some((d) => a < d.index + d.text.length && b > d.index)
  const numbers = [...s.matchAll(NUMBER_TOKEN)]
    .filter((m) => !inDoi(m.index, m.index + m[0].length))
    .map((m) => ({ index: m.index, text: m[0], doi: false }))
  return [...dois, ...numbers].sort((a, b) => a.index - b.index)
}
/** a piece beside which a token stands apart: none (the unit's edge), a group's open or close, a tie, a space of TeX's or a
 *  penalty, a kern or glue of its own (natbib's `\\penalty0` between a volume, its issue and its pages) */
const APART = (p: SourcePiece<WalkFile> | undefined) =>
  !p ||
  p.t === 'open' ||
  p.t === 'close' ||
  (p.t === 'ph' &&
    /^(?:~|\\[ ,;:!]|\\(?:newblock|quad|qquad|enspace|thinspace|space|penalty|allowbreak|nobreak|hskip|kern)(?![A-Za-z@]))/.test(
      p.src ?? '',
    ))
/**
 * An entry's numbers, each a placeholder: what the original's ink keeps (PDF-READER §19.13: labels, numbers, years, DOIs,
 * web addresses and formulas stay the original's ink), each token of a text piece that holds a digit and no letter, with white
 * space or a piece that sets no letter on either side (APART), so that no mark of its goes inside a word or between two glyphs
 * TeX kerns. A piece whose source is other bytes than its text (an accent's letter joined into its word, a file transcoded:
 * `src`) is cut only where the two are the same bytes, in their common head or their common tail, each part keeping its own
 * source where it differs from its text: `\\"{o}verview, 2020.`'s year is the year's own placeholder
 */
function keepNumbers<F extends WalkFile>(pieces: readonly SourcePiece<F>[]) {
  return pieces.flatMap((p, k) => {
    if (p.t !== 'text' || !/\d/.test(p.s)) return [p]
    const src = p.src ?? p.s,
      n = p.s.length,
      d = src.length - n
    let head = 0
    while (head < n && head < src.length && p.s[head] === src[head]) head++
    let tail = 0
    while (tail < n - head && tail < src.length - head && p.s[n - 1 - tail] === src[src.length - 1 - tail]) tail++
    /** a cut of the text where the source is cut the same way, or -1 */
    const at = (i: number) => (i <= head ? i : i >= n - tail ? i + d : -1)
    const part = (x: number, y: number) => {
      const t = p.s.slice(x, y),
        from = src.slice(at(x), at(y)),
        { src: _, ...plain } = p
      return sliceSkips(p, from === t ? { ...plain, s: t } : { ...p, s: t, src: from }, at(x), at(y))
    }
    const out: SourcePiece<F>[] = []
    let last = 0
    for (const m of numberTokens(p.s)) {
      const end = m.index + m.text.length
      const left = m.index > 0 ? (m.doi ? /[^\p{L}\d]/u : /\s/).test(p.s[m.index - 1]!) : APART(pieces[k - 1]),
        right = end < n ? /\s/.test(p.s[end]!) : APART(pieces[k + 1])
      if (!left || !right || at(m.index) < 0 || at(end) < 0 || src.slice(at(m.index), at(end)) !== m.text) continue
      if (m.index > last) out.push(part(last, m.index))
      out.push(phPiece(m.text))
      last = end
    }
    if (!out.length) return [p]
    if (last < n) out.push(part(last, n))
    return out
  })
}
/**
 * The preamble's prose, in the order it is written. TeX sets nothing there, but a class keeps the front matter's text
 * for \\maketitle, and each is a unit as the body would make it: the title TeX keeps (the last \\title it acts on — a
 * commented one never: 2608.23818's old title was translated, its real one stayed English), the author blocks and their
 * notes (FRONT_MATTER), every front matter command the role table knows (FRONT_ROLES: AAAI's \\affiliations, \\keywords,
 * a \\thanks, a \\date; frontCommand), an abstract or keywords written as an environment or as \\abstract{…}
 * (2608.08903, 2608.01482), and the same in a file the preamble \\inputs (2608.13505's abstract, 2608.03994's title and
 * affiliation). Nothing in a comment, a skipped conditional or a definition's body, which TeX runs only where it is used
 */
function frontMatter(s: string, from: number, to: number, b: Builder, ctx: Ctx) {
  const cmds = texCommands(s, { from, to, lineEnvs: ctx.lineEnvs, ifs: ctx.ifs, ifValues: ctx.ifValues }).filter(
    (c) => !c.inDef,
  )
  const titles = cmds.filter((c) => c.name === 'title'),
    title = titles.filter((c) => c.depth === 0).at(-1) ?? titles.at(-1)
  let past = from
  for (const c of cmds) {
    if (c.at < past) continue
    if (c.name === 'title') {
      if (c !== title) continue
      const { args, end } = argsOfForm(s, c.end, unitForm('title', ctx)),
        req = args.find((a) => a.kind === 'req')
      if (req) {
        b.kind = 'heading'
        b.title = true
        inFront(b, 'title', () => walk(s, req.start + 1, req.end - 1, b, ctx))
        b.flush()
        b.title = false
        b.kind = undefined
        past = end
      }
      continue
    }
    if (FRONT_MATTER.has(c.name)) {
      const { args, end } = frontArgs(s, c.end, c.name, ctx, to)
      inFront(b, 'author', () => {
        for (const a of args) {
          if (a.kind === 'req') frontBlock(s, a.start + 1, a.end - 1, b, ctx, roleOf(c.name))
          else frontNotes(s, a.start + 1, a.end - 1, b, ctx)
        }
      })
      past = end
      continue
    }
    if (ctx.ownAuthors?.has(c.name)) {
      const e = ownAuthorCall(s, null, c.end, c.name, to, b, ctx)
      if (e > 0) past = e
      continue
    }
    // a \thanks of its own (revtex's, after \author{…}): a front note, as in the body
    if (c.name === 'thanks') {
      const { args, end } = argsOfForm(s, c.end, unitForm('thanks', ctx))
      if (args.some((a) => a.kind === 'req')) {
        b.flush()
        frontNote(s, c.at, end, b, ctx)
        past = end
      }
      continue
    }
    if (c.name === 'begin' && FRONT_ROLES[`env:${c.env}`]) {
      const [bodyEnd, afterEnd] = endOfEnv(s, c.end, c.env!),
        { end: argsEnd } = envArgs(s, c.end, bodyEnd, c.env!, ctx),
        saved = b.kind
      b.flush()
      b.kind = FRONT_ROLES[`env:${c.env}`]![0] === 'abstract' ? 'abstract' : 'heading'
      walk(s, argsEnd, bodyEnd, b, ctx)
      b.flush()
      b.kind = saved
      past = afterEnd
      continue
    }
    // \abstract{…}, where a class takes the abstract as an argument (sn-jnl, MELBA)
    if (c.name === 'abstract' && s[skipSpaces(s, c.end)] === '{') {
      const k = skipSpaces(s, c.end),
        e = matchGroup(s, k)
      if (e > 0) {
        const saved = b.kind
        b.flush()
        b.kind = 'abstract'
        walk(s, k + 1, e - 1, b, ctx)
        b.flush()
        b.kind = saved
        past = e
      }
      continue
    }
    if (c.name === 'input' || c.name === 'include') {
      const m = /^\s*(?:\{([^{}]+)\}|([^\s{}%\\]+))/.exec(s.slice(c.end, c.end + 300))
      if (m) {
        ctx.visitFront?.((m[1] ?? m[2])!.trim(), ctx.dirs)
        past = c.end + m[0].length
      }
      continue
    }
    if (FRONT_ROLES[c.name]?.[1]) {
      const e = frontCommand(s, null, c.end, c.name, to, b, ctx)
      if (e > 0) past = e
    }
  }
  b.flush()
}
/** LaTeX's and its packages' ways of defining a theorem-like environment, the name it defines in group 1 */
const THEOREM_DEFINERS =
  /\\(?:newtheorem\*?|spnewtheorem\*?|newmdtheoremenv|newproof|newdefinition|newexample|newremark)\s*(?:\[[^\]]*\]\s*)?\{([^}]+)\}|\\declaretheorem\s*(?:\[[^\]]*\]\s*)?\{([^}]+)\}/g
/** the theorem-like environments of a paper, as its files define them (\\newtheorem, thmtools' \\declaretheorem, llncs'
 *  \\spnewtheorem, elsarticle's \\newproof, mdframed's), and those the common classes define themselves: eight of llncs.cls's
 *  own (\\spnewtheorem theorem and proof, \\spn@wtheorem corollary, definition, example, lemma, proposition, remark), proof
 *  amsthm.sty's too */
const theoremsOf = (texts: readonly string[]) => {
  // (llncs.cls's \spnewtheorem theorem and proof and \spn@wtheorem lemma, corollary, proposition, definition, remark,
  // example; amsthm.sty's proof)
  const names = new Set(['proof', 'theorem', 'lemma', 'corollary', 'proposition', 'definition', 'remark', 'example'])
  for (const m of texts.map(uncommented).join('\n').matchAll(THEOREM_DEFINERS))
    for (const n of (m[1] ?? m[2])!.split(',')) if (n.trim()) names.add(n.trim())
  return names
}
/** every environment a paper's files define, by whatever package: none of them is the role table's environment of the
 *  same name. The definers: latex.ltx's \\newenvironment, \\renewenvironment, \\…DocumentEnvironment, \\newtheorem;
 *  makecmds.sty's \\provideenvironment; tcolorbox.sty's \\newtcolorbox, \\renewtcolorbox, \\…TColorBox and
 *  tcbtheorems.code.tex's \\newtcbtheorem; mdframed.sty's \\newmdenv and \\newmdtheoremenv; enumitem.sty's \\newlist;
 *  newfloat.sty's \\DeclareFloatingEnvironment; float.sty's \\newfloat; listings.sty's \\lstnewenvironment; comment.sty's
 *  \\…comment; thmtools' \\declaretheorem (thm-kv.sty); llncs.cls's \\spnewtheorem; fancyvrb.sty's
 *  \\DefineVerbatimEnvironment; minted.sty's \\newminted; tabularray.sty's \\NewTblrEnviron */
const OWN_ENVS =
  /\\(?:(?:re)?newenvironment|provideenvironment|(?:New|Renew|Provide|Declare)DocumentEnvironment|(?:re)?newtcolorbox|(?:New|Renew|Declare|Provide)TColorBox|newtcbtheorem|newmdenv|newlist|DeclareFloatingEnvironment|newfloat|lstnewenvironment|(?:exclude|include|special|general|process)comment|newtheorem|declaretheorem|spnewtheorem|newmdtheoremenv|DefineVerbatimEnvironment|newminted|NewTblrEnviron)\s*\*?\s*(?:\[[^\]]*\]\s*)?\{([^}]+)\}/g
const ownEnvsOf = (texts: readonly string[]) =>
  new Set(
    [...texts.map(uncommented).join('\n').matchAll(OWN_ENVS)].flatMap((m) => m[1]!.split(',').map((x) => x.trim())),
  )
/** the paper's own environments' parameters, as its files define them: \\newenvironment{name}[n][default] takes n
 *  arguments, the first optional where it has a default; one defined twice, the last (a \\provideenvironment only where it
 *  is not defined yet) */
const envDefs = (texts: readonly string[]) => {
  const out = new Map<string, Params>(),
    begins = new Map<string, string>()
  for (const t of texts) {
    const comment = commentsIn(t)
    for (const m of t.matchAll(
      /\\(?:(?:re)?newenvironment|provideenvironment)\s*\*?\s*\{([^}]+)\}\s*(?:\[\s*(\d)\s*\])?\s*(\[)?/g,
    )) {
      if (comment(m.index) >= 0) continue
      const n = Number(m[2] ?? 0),
        opt = !!m[3] && n > 0,
        name = m[1]!.trim()
      // (a \\provideenvironment of one defined already, by the paper's files or a package the role table knows, is one TeX does
      // not act on)
      if (m[0].startsWith('\\provide') && (out.has(name) || environmentParams(name, paper?.bindings ?? null))) continue
      out.set(name, paramsOf((opt ? '[a' : '') + '{a'.repeat(n - (opt ? 1 : 0))))
      begins.delete(name)
      // (one of no parameter whose begin code ends by beginning another environment: that one reads its arguments from what
      // follows \\begin{name}, so they are this one's — ieeecolor's \\newenvironment{IEEEbiography}{\\begin{biography}}{…}, whose
      // biography takes [photo]{name}: 2610.30034v1's names were read as the body's text, and the line probe written before
      // each was the argument the class set as the name)
      if (n) continue
      const k = skipSpaces(t, m.index + m[0].length - (m[3] ? 1 : 0)),
        e = t[k] === '{' ? matchGroup(t, k) : -1
      const inner = e > 0 ? /\\begin\s*\{([^{}]+)\}$/.exec(uncommented(t.slice(k + 1, e - 1)).trim()) : null
      if (inner) begins.set(name, inner[1]!.trim())
    }
  }
  // (the begun environment's parameters as the walk reads it: the paper's own definition, else the role table's; a chain of
  // such environments followed to its end, a cycle to none)
  const paramsAt = (name: string, seen = new Set<string>()): Params | null => {
    if (!begins.has(name)) return out.get(name) ?? environmentParams(name, paper?.bindings ?? null)
    if (seen.has(name)) return null
    seen.add(name)
    return paramsAt(begins.get(name)!, seen)
  }
  for (const name of begins.keys()) {
    const p = paramsAt(name)
    if (p?.length) out.set(name, p)
  }
  return out
}

/** a table environment begun or ended in TeX's two spellings: \begin{tabularx} and \tabularx, \end{tabularx} and \endtabularx */
const TABLE_BEGIN =
  /\\begin\s*\{\s*((?:tabular|tabularx|longtable|tabu|tabulary|supertabular|xtabular)\*?)\s*\}|\\(tabular|tabularx|longtable|tabu|tabulary|supertabular|xtabular)(?![A-Za-z@*])/g
/** the tables as TABLE_BEGIN names them (TABLE_ENVS': latex.ltx's, tabularx.sty's, longtable.sty's, tabu.sty's, tabulary.sty's,
 *  supertabular.sty's, xtab.sty's) */
const TABLE_END =
  /\\end\s*\{\s*((?:tabular|tabularx|longtable|tabu|tabulary|supertabular|xtabular)\*?)\s*\}|\\end(tabular|tabularx|longtable|tabu|tabulary|supertabular|xtabular)(?![A-Za-z@*])/g
/**
 * The paper's own environments whose begin code begins a table it does not end, and whose end code ends it (the table's
 * family, TABLE_ENVS, in either spelling: \\begin{tabularx}{…}{…} or \\tabularx{…}{…}): their body is that table's rows,
 * read as a table's are. 2610.40576v1's casetable begins a tabularx and its header row; read as a container, its body was one
 * paragraph across its rows, our marks between a row's end and the next row's \\specialrule ("Misplaced \\noalign" eighteen
 * times). By name, from \\newenvironment's and \\renewenvironment's two groups; the last definition of a name counts
 */
const tableWrapsOf = (texts: readonly string[]) => {
  const out = new Set<string>(),
    count = (code: string, re: RegExp) => [...code.matchAll(re)].length
  for (const t of texts) {
    const comment = commentsIn(t)
    for (const m of t.matchAll(
      /\\(?:re)?newenvironment\s*\*?\s*\{([^}]+)\}\s*(?:\[\s*\d\s*\])?\s*(?:\[[^\]]*\])?\s*(?=\{)/g,
    )) {
      if (comment(m.index) >= 0) continue
      const name = m[1]!.trim(),
        k = m.index + m[0].length,
        e = matchGroup(t, k),
        k2 = e > 0 ? skipSpaces(t, e) : -1,
        e2 = t[k2] === '{' ? matchGroup(t, k2) : -1
      out.delete(name)
      if (e2 < 0) continue
      const begin = uncommented(t.slice(k + 1, e - 1)),
        end = uncommented(t.slice(k2 + 1, e2 - 1))
      const open = count(begin, TABLE_BEGIN) - count(begin, TABLE_END)
      if (open > 0 && count(end, TABLE_END) - count(end, TABLE_BEGIN) >= open) out.add(name)
    }
  }
  return out
}

/**
 * The prose a paper keeps in a macro of no argument, set wherever it is called (2608.04322's case-study table, each cell
 * a \\newcommand of paragraphs; 2608.16190's \\def\\cpanauthor{…} in its \\author{…}): its body walked where it is
 * defined, its units `stored` — set where it is called, perhaps more than once, so with no mark —, of the kind of the
 * place it is called from (an author block's names and places, a cell, a paragraph). Only a body that holds prose (four
 * words or more; names and places in an author block whatever their count: one short name, \\newcommand\\model{Transformer},
 * read alone is no sentence a translator can tell the sense of), and only where every use of the macro in the package's
 * files is a call the walk met in running text (`calls`): one inside a \\label, a file name or a comparison stays as it is.
 * Never a package's or a class's own definition (a .sty or a .cls file's: jcappub's \\maketitle and \\@fpheader, whose
 * bodies are its own code, set where the class sets them: 2609.20976v1's "! ! ! ! Abstract. ! ! Keywords:", read as prose
 * and translated for nothing), whose text is the class's to set and no unit's.
 * A unit of a macro TeX expands once (`once`: its calls counted through the paper's macros that hold them, each the expansions
 * of what holds it, and none TeX may skip) is set once, where TeX expands that call, with the call's own surroundings: marked
 * where it is defined, it is the unit TeX sets, its marks once on the page, as the same text written there is. An author
 * block's by frontMarks (2609.20976v1's \\affiliation[a]{\\CU}, \\CU a \\newcommand of the affiliation's text), any other
 * kind's by markUnits (2610.17024v1's `\\textbf{Keywords:} \\CILKEYWORDS` and the bibliography its \\CILBIBLIOGRAPHY sets:
 * their ink is found where their text stands; unmarked, the wrap would give it no group of theirs, the list left
 * in its call's placeholder: English, its translation never drawn). One expanded more than once
 * (called twice, or once inside a macro called twice), or a number of times not known, has no mark
 */
function storedBodies(
  calls: Calls,
  {
    ctx,
    files,
    units,
    own,
  }: { ctx: Ctx; files: Map<string, string>; units: SourceUnit[]; own: readonly { file: string; text: string }[] },
) {
  ctx.ended = false
  let all: string | null = null
  /** each macro whose body made units, with them */
  const made: [string, SourceUnit[]][] = []
  for (const [name, call] of calls) {
    const macro = ctx.macros.get(name)
    if (!macro?.body || call.kinds.size !== 1) continue
    const { file, start, end } = macro.body,
      kind = [...call.kinds][0]
    if (/\.(?:sty|cls)$/i.test(file)) continue
    all ??= own.map((x) => uncommented(x.text)).join('\n')
    const named = new RegExp(String.raw`\\${name}(?![A-Za-z@])`, 'g'),
      defined = new RegExp(
        String.raw`\\(?:(?:(?:re)?newcommand|providecommand)\*?\s*\{?\s*|DeclareRobustCommand\*?\s*\{?\s*|[gex]?def\s*|let\s*)\\${name}(?![A-Za-z@])`,
        'g',
      )
    if ((all.match(named)?.length ?? 0) - (all.match(defined)?.length ?? 0) !== call.n) continue
    const text = files.get(file) ?? own.find((x) => x.file === file)?.text
    if (text === undefined || units.some((u) => u.file === file && u.start < end && u.end > start)) continue
    const had = files.has(file),
      before = units.length,
      b = new Builder(file, units, text, ctx.bodies, ctx.floats)
    // (the calls the walk counts in its body are calls inside this macro: TeX expands them each time it expands this one)
    calls.within = name
    if (AUTHOR_KINDS.has(kind)) frontBlock(text, start, end, b, ctx, kind === 'author' ? 'names' : 'places')
    else {
      b.kind = kind
      walk(text, start, end, b, ctx)
      b.flush()
    }
    calls.within = ''
    // the words its units hold, as they would be sent: fewer than four, and it is no prose (\contentsname's
    // "Contents", set in a heading)
    const words =
      units
        .slice(before)
        .flatMap((u) => u.pieces.filter((p) => p.t === 'text').map((p) => p.s))
        .join(' ')
        .match(/\p{L}{2,}/gu)?.length ?? 0
    if (!AUTHOR_KINDS.has(kind) && words < 4) {
      units.length = before
      continue
    }
    for (const u of units.slice(before)) u.stored = true
    if (units.length > before) made.push([name, units.slice(before)])
    if (units.length > before && !had) files.set(file, text)
  }
  // (`once`: TeX expands the macro exactly once, every call's count the expansions of what holds it, once for running text, a
  // macro's own count for a call in its body (2610.17024v1's \CILKEYWORDS, in an abstract: once; a macro called once inside
  // one called twice: twice). A count not known — a call TeX may skip (a conditional the walk cannot settle), a macro that
  // calls itself through others — is no count: the unit stays unmarked)
  const times = new Map<string, number | null>()
  const timesOf = (name: string, path: Set<string>): number | null => {
    if (times.has(name)) return times.get(name) as number | null
    const c = calls.get(name)
    if (!c || c.unsure || path.has(name)) return null
    path.add(name)
    let t: number | null = 0
    for (const [w, k] of c.from) {
      const o = w === '' ? 1 : timesOf(w, path)
      if (o === null) {
        t = null
        break
      }
      t += k * o
    }
    path.delete(name)
    times.set(name, t)
    return t
  }
  for (const [name, us] of made) if (timesOf(name, new Set()) === 1) for (const u of us) u.once = true
}

/** `fsys`: a file system (Fsys: inMemory over the files in memory, or a caller's own) */
export function loadProject(fsys: Fsys, main: string, { tables = false } = {}) {
  // each file's text read once: the package's TeX (.tex, .sty, .cls) is read by several of the passes below
  const texts = new Map<string, string>(),
    sourceText = (f: string) => texts.get(f) ?? texts.set(f, texText(fsys.read(f)!)).get(f)!
  const own = fsys
    .list()
    .filter((f) => /\.(tex|sty|cls)$/i.test(f))
    .map((f) => ({ file: f, text: sourceText(f) }))
  const outer = paper,
    outerDecoders = decoders,
    outerWalking = walking,
    outerDefinitions = ownDefinitions,
    outerJudged = ownJudged,
    outerScripts = scripts,
    outerSoul = soul
  paper = paperOf(own.map((x) => x.text))
  soul = soulOf(
    own.map((x) => x.text),
    paper,
  )
  ownDefinitions = ownDefinitionsOf(own.map((x) => x.text))
  ownJudged = new Map()
  scripts = scriptsOf(
    own.map((x) => x.text),
    paper.packages,
  )
  // (the job's .bbl, which \\bibliography reads, decoded as the package's own TeX is: BibTeX writes it in the .bib's bytes, the
  // encoding the paper declares; it is read as none of the package's own files otherwise)
  const mainRel = [normalizePath(main), normalizePath(`${main}.tex`)].find((f) => fsys.read(f)),
    bbl = mainRel ? normalizePath(`${jobName(mainRel)}.bbl`) : null
  decoders = decodersOf(bbl && fsys.read(bbl) ? [...own, { file: bbl, text: sourceText(bbl) }] : own, main)
  try {
    return readProject(fsys, main, tables, sourceText, own)
  } finally {
    paper = outer
    decoders = outerDecoders
    walking = outerWalking
    ownDefinitions = outerDefinitions
    ownJudged = outerJudged
    scripts = outerScripts
    soul = outerSoul
  }
}
/** each of the package's files that is not UTF-8, by its normalized name, with its decoding (INPUT_ENCODINGS): the one the
 *  main file declares, else latin1 */
function decodersOf(own: readonly { file: string; text: string }[], main: string) {
  const out = new Map<string, Decoder>(),
    bad = own.filter((x) => !isUtf8Text(x.text))
  if (!bad.length) return out
  const mainText =
    own.find((x) => x.file === normalizePath(main) || x.file === normalizePath(`${main}.tex`))?.text ?? ''
  const declared = inputencOf(mainText)
    ?.options.split(',')
    .map((x) => x.trim())
    .find((x) => x in INPUT_ENCODINGS)
  for (const x of bad) out.set(x.file, INPUT_ENCODINGS[declared ?? 'latin1']!)
  return out
}
/**
 * The package's TeX files (.tex, .sty, .cls, in the file system's order), each as its characters: a UTF-8 file decoded as
 * UTF-8, one that is not by the encoding the main file declares, else latin1 (decodersOf, as the units' text is): what a
 * name the paper defines reads as (source/paper-names.ts)
 */
export function texFilesOf(fsys: Fsys, main: string): string[] {
  const own = fsys
    .list()
    .filter((f) => /\.(tex|sty|cls)$/i.test(f))
    .map((f) => ({ file: f, text: texText(fsys.read(f)!) }))
  const dec = decodersOf(own, main)
  return own.map((x) => {
    const d = dec.get(x.file)
    return d ? d(x.text) : UTF8_LAX.decode(latin1Bytes(x.text))
  })
}
/** a file's name as kpathsea's case fold compares it: its directory as it is, its last component's ASCII letters in lower case
 *  (strcasecmp) */
const foldOf = (f: string) => {
  const i = f.lastIndexOf('/')
  return f.slice(0, i + 1) + f.slice(i + 1).replace(/[A-Z]/g, (c) => c.toLowerCase())
}
/** a control word in a file's name, and the spaces TeX skips after it: group 1 its name */
const NAME_MACRO = /\\([A-Za-z@]+)\s*/
/** every body the package's own parameterless definitions give each macro, as TeX reads them with the comments out:
 *  latex.ltx's \\newcommand, \\renewcommand and \\providecommand with no argument (none stated, or [0]), TeX's \\def, \\gdef, \\edef and \\xdef with no
 *  parameter; a macro defined in each branch of a test (\\IfFileExists{…}{\\def\\x{a/}}{\\def\\x{}}) has a body for each */
function plainBodiesOf(texts: readonly string[]) {
  const out = new Map<string, string[]>()
  for (const t of texts.map(texUncommented)) {
    for (const m of t.matchAll(
      /\\(?:(?:(?:re)?newcommand|providecommand)\*?\s*\{?\s*\\([A-Za-z@]+)\s*\}?(?:\s*\[\s*0\s*\])?|[gex]?def\s*\\([A-Za-z@]+))\s*(?=\{)/g,
    )) {
      const at = m.index + m[0].length,
        e = matchGroup(t, at)
      if (e < 0) continue
      const bodies = out.get((m[1] ?? m[2])!) ?? out.set((m[1] ?? m[2])!, []).get((m[1] ?? m[2])!)!
      const body = t.slice(at + 1, e - 1)
      if (!bodies.includes(body)) bodies.push(body)
    }
  }
  return out
}
/** a budget: the expansions one file's name may take, a count (a macro given one of its bodies is one), past which the name is
 *  read nowhere, as before names were expanded. Measured: the lab's corpus of 245 papers names no file through a macro;
 *  2609.35143v1 asks 2 a name (one macro of two bodies); a name of 18 macros of two bodies each (the review's shape) made 2^18
 *  names in 558 ms before the bound, and stops here at its 257th expansion, in about 10 ms. Up to seven macros of two bodies in
 *  one name fit */
const NAME_EXPANSIONS_MAX = 256
/** the names a file's name stands for once TeX has expanded it (latex.ltx's \\input{#1} is \\InputIfFileExists{#1}, whose
 *  \\IfFileExists expands the name before kpathsea looks it up), one at a time: each of its macros given one of its bodies, the
 *  same one wherever it stands in the name (TeX's one value when it reads it), a body's own macros expanded the same way. A macro
 *  the package gives no body gives no name, nor does one met inside its own body, whose expansion TeX would never end. Past
 *  NAME_EXPANSIONS_MAX expansions it ends with `over` set: the names given so far are not all the name stands for */
function namesThrough(
  name: string,
  bodies: ReadonlyMap<string, readonly string[]>,
  work: { over: boolean },
): Iterable<string> {
  let left = NAME_EXPANSIONS_MAX
  function* expand(
    s: string,
    chosen: ReadonlyMap<string, string>,
    open: ReadonlySet<string>,
  ): Generator<[string, ReadonlyMap<string, string>]> {
    const m = NAME_MACRO.exec(s)
    if (!m) {
      yield [s, chosen]
      return
    }
    const macro = m[1]!
    if (open.has(macro)) return
    const head = s.slice(0, m.index),
      tail = s.slice(m.index + m[0].length)
    for (const body of chosen.has(macro) ? [chosen.get(macro)!] : (bodies.get(macro) ?? [])) {
      if (left-- <= 0) {
        work.over = true
        return
      }
      const given = new Map(chosen).set(macro, body)
      for (const [b, c1] of expand(body, given, new Set(open).add(macro))) {
        for (const [t, c2] of expand(tail, c1, open)) yield [head + b + t, c2]
        if (work.over) return
      }
      if (work.over) return
    }
  }
  return (function* () {
    const given = new Set<string>()
    for (const [s] of expand(name, new Map(), new Set())) {
      if (work.over) return
      if (!given.has(s)) {
        given.add(s)
        yield s
      }
    }
  })()
}
function readProject(
  fsys: Fsys,
  main: string,
  tables: boolean,
  sourceText: (f: string) => string,
  own: readonly { file: string; text: string }[],
) {
  const ownTexts = own.map((x) => x.text)
  // a file as TeX finds it — in the directories import.sty puts on its path (`dirs`, the last imported first), then from
  // the package's root, where TeX runs — and by the name the package holds it under, whatever spelling named it
  // (\input{./sections/a.tex}): the units' file and the translation's key, which must replace that file rather than
  // sit beside it — under ./sections/a.tex the compile set the English over every unit of 2608.08350 past its abstract.
  // Where no file is of a name as given, in any of those directories, kpathsea's case fold (texmf_casefold_search, on in every
  // TeX Live the box serves: kpsewhich chapters/prompts.tex gives ./chapters/Prompts.tex) opens the one whose last component
  // is the name's, case aside, in the same directory: 2402.10294v1's \input{chapters/prompts}, its appendix read by TeX and
  // by no unit, Figure 10's caption English. Where two files fold alike, kpathsea takes the first its directory lists, an
  // order of the disk's the package does not tell: none
  const folded = new Map<string, string[]>()
  for (const f of fsys.list()) {
    const k = foldOf(f)
    folded.set(k, [...(folded.get(k) ?? []), f])
  }
  // A name TeX expands first (\input{\subpath sections/a.tex}, under \def\subpath{}): the file read is the one of the package
  // the name stands for once each of its macros is given a body the package defines it with (namesThrough), found as any name
  // is; where the bodies name no file of the package, or two (a test TeX runs decides which it reads), none. 2609.35143v1 read
  // every section so: the front end asked for "\subpath submission/sections/…", found none, cut no unit past the title, and its
  // prose was translated from the page's own lines alone (the ink units), every float's caption and every table's cell left
  // English. A name with no macro is looked up as it always was (readNamed)
  let bodies: Map<string, string[]> | null = null
  const read = (rel: string, dirs: readonly string[] = []) => {
    // (the name and the directories on its path expanded together, a macro one body in all of them)
    const whole = [rel, ...dirs].join('\0')
    if (!NAME_MACRO.test(whole)) return readNamed(rel, dirs)
    bodies ??= plainBodiesOf(ownTexts)
    // (two files found already decide it: none; a name past the budget is read nowhere, whatever it found)
    const found = new Map<string, { rel: string; text: string }>(),
      work = { over: false }
    for (const name of namesThrough(whole, bodies, work)) {
      const [r, ...ds] = name.split('\0')
      const f = readNamed(r!, ds)
      if (f) found.set(f.rel, f)
      if (found.size > 1) return null
    }
    return found.size === 1 && !work.over ? [...found.values()][0]! : null
  }
  const readNamed = (rel: string, dirs: readonly string[] = []) => {
    const keys = [...dirs, ''].flatMap((dir) => [rel, `${rel}.tex`].map((cand) => normalizePath(`${dir}/${cand}`)))
    for (const key of keys) {
      const bytes = fsys.read(key)
      if (bytes) return { rel: key, text: texText(bytes) }
    }
    for (const key of keys) {
      const one = folded.get(foldOf(key))
      const bytes = one?.length === 1 ? fsys.read(one[0]!) : null
      if (bytes) return { rel: one![0]!, text: texText(bytes) }
    }
    return null
  }
  const units: SourceUnit[] = [],
    files = new Map<string, string>(),
    seen = new Set<string>()
  const mainFile = read(main)
  if (!mainFile) throw new Error(`main file ${main} not found`)
  const all = mainFile.text
  const skipped: Record<string, number> = {}
  // \newcommand{\be}{\begin{equation}}, \def\ee{\end{equation}} and the like, in any .tex or .sty of the package
  const envMacros = new Map<string, { side: string; env: string }>()
  const sources = listSources(fsys)
  for (const f of sources) {
    const t = sourceText(f)
    for (const m of t.matchAll(
      /\\(?:(?:(?:re)?newcommand|providecommand)\*?\s*\{?\\([A-Za-z@]+)\}?|def\\([A-Za-z@]+))\s*\{\s*\\(begin|end)\s*\{([^}]+)\}\s*\}/g,
    ))
      envMacros.set((m[1] ?? m[2])!, { side: m[3]!, env: m[4]!.trim() })
  }
  // the paper's macros twice over, each for its own reader: `macros`, how a call takes its arguments and which it sets
  // as prose (paperMacros, the walker's); `bodies`, what each expands to (macroBodies, a display's letters)
  // the environments of the paper's own that are code (codeEnvsOf), kept as they are
  const definitions = envDefinitionsOf(ownTexts),
    codeEnvs = codeEnvsOf(definitions),
    skipEnvs = codeEnvs.code
  // the environments of the paper's own that TeX reads by lines (LINE_ENVS), in a class it ships too, and the code
  // environments that open one
  const lineEnvs = new Set([...lineEnvsOf(ownTexts), ...codeEnvs.lines])
  // the theorem-like environments, as any of the package's files defines them (theoremsOf), and the paper's own
  // environments' arguments (envDefs)
  const theorems = theoremsOf(ownTexts)
  // the paper's \\newif conditionals, and those whose value TeX reads the same everywhere (newifValues)
  const ifs = new Set(
    [
      ...sources
        .map(sourceText)
        .join('\n')
        .matchAll(/\\newif\s*\\(if[A-Za-z@]+)/g),
    ].map((m) => m[1]!),
  )
  const ifValues = newifValues(sources.map(sourceText), ifs)
  // (the paper's macros, read with its conditionals: a definition's paragraph end in a branch TeX does not take is none, and one
  // in a branch it takes surely is; a definition's paragraph end is read wherever a call stands, so only a value PROVEN there
  // counts: never set (false, as \\newif leaves it), or set before the main file's \\begin{document} or in a package of the
  // paper's (.sty, loaded in the preamble). One set in the document's text, or in a file it may input there, holds at a call by
  // the order TeX meets them, which this reading does not follow: its branches are not sure, and no paragraph end is read there)
  const proven = newifValues(
    sources.map(sourceText),
    ifs,
    sources.map((f) =>
      f === mainFile.rel
        ? Math.max(0, documentBounds(sourceText(f)).begin)
        : /\.sty$/i.test(f)
          ? Number.POSITIVE_INFINITY
          : 0,
    ),
  )
  const macros = paperMacros(own, { ifs, ifValues: proven })
  // (the job's .bbl, where the package holds it and it is BibTeX's, a thebibliography: what \\bibliography reads. Not biber's,
  // which is biblatex's data — \\entry, \\field — and no text, which \\bibliography, biblatex's alias of \\addbibresource, never reads)
  const bblName = `${jobName(mainFile.rel)}.bbl`,
    bblBytes = fsys.read(bblName)
  const bbl = bblBytes && /\\begin\s*\{thebibliography\}/.test(texText(bblBytes)) ? bblName : null
  const ctx: Ctx = {
    frontRowEnds: frontRowEndsOf(ownTexts),
    rowEnds: rowEndsOf(sources.map(sourceText)),
    rowEndsAfter: rowEndsAfterOf(sources.map(sourceText)),
    bbl,
    tables,
    theorems,
    envs: envDefs(ownTexts),
    tableWraps: tableWrapsOf(ownTexts),
    activeSpaces: activeSpacesIn([...sources.map(sourceText), ...ownTexts]),
    ownEnvs: ownEnvsOf(ownTexts),
    displayEnvs: displayEnvsOf(definitions),
    fits: [],
    lineEnvs,
    ownAccents: ownAccents(ownTexts),
    // (every text file of the paper's, a definition file it inputs or its .bbl as well as its TeX: a kernel name it defines in
    // any of them is its own; a file holding a NUL byte is no text TeX reads)
    ownLetters: ownLetters([
      ...ownTexts,
      ...fsys
        .list()
        .filter((f) => !own.some((x) => x.file === f) && fsys.read(f)?.indexOf(0) === -1)
        .map(sourceText),
    ]),
    macros,
    parNames: parNamesOf(ownTexts, { ifs, ifValues: proven }, macros),
    envMacros,
    ifs,
    ifValues,
    ends: new Map(),
    skipEnvs,
    skipped,
    visit: (rel: string, dirs?: string[], inFloat?: string | false) => visit(rel, dirs, inFloat),
    dirs: [],
    bodies: macroBodies(sources.map(sourceText)),
    blocks: new Map(),
    floats: new Set(),
    bibliography: [],
    backref: backrefOf(ownTexts),
    quotes: csquotesOf(ownTexts),
    ...tblrOf(sources.map(sourceText)),
  }
  // (the meanings the walk puts in force, read where a placeholder of the paper's own command is made: ownOf)
  walking = ctx
  // (the author block's commands of a class the paper ships that the role table does not know: ownAuthorsOf)
  ctx.ownAuthors = ownAuthorsOf(own, ctx.macros)
  // (the labels the authors' texts request, which a note attached by its label waits for: tieLabels)
  ctx.requested = new Set()
  const scan = { lineEnvs, ifs, ifValues },
    percents = { lineEnvs, ifs, defined: paper!.own, skipEnvs }
  let mainCmds: TexCommand[] | null = null
  /** `dirs`: the directories import.sty puts on the path an \input in the file is looked for on, the last imported first;
   *  `inFloat`: the float the file is read inside, its type (the walk's builder there), or false */
  function visit(rel: string, dirs: string[] = [], inFloat: string | false = false) {
    const f = read(rel, dirs)
    if (!f || seen.has(f.rel)) return
    seen.add(f.rel)
    files.set(f.rel, f.text)
    // (the file as the walk reads it: a web address's `%` a character where TeX reads it so, urlPercents; the file's own text is
    // what patch writes around the units)
    const text = urlPercents(f.text, f.rel, percents)
    const b = new Builder(f.rel, units, text, ctx.bodies, ctx.floats),
      outer = ctx.dirs
    if (inFloat) b.inFloat = inFloat
    ctx.dirs = dirs
    // the file as TeX reads it: up to the line of an \endinput it acts on; its \end{document}s, where the walk stops,
    // those it surely reaches (documentEnds)
    const cmds = texCommands(text, scan)
    if (f.rel === mainFile!.rel) mainCmds = cmds
    let from = 0,
      to = endinputCut(cmds, text)
    ctx.ends.set(f.rel, documentEnds(cmds))
    if (f.rel === mainFile!.rel) {
      // the document as TeX finds it (documentBounds): its preamble's front matter (frontMatter), then its body up to
      // the \end{document} TeX acts on, where the walk stops too
      const bounds = boundsOf(cmds, text)
      // (the paper's macros in force where its body begins, its preamble read in TeX's order; the body's definitions put in
      // force where the walk meets them: noteDefinition)
      ctx.meanings =
        bounds.begin >= 0 ? preambleMeanings({ rel: f.rel, text }, bounds.begin, (r) => read(r), ctx) : new Meanings()
      if (bounds.begin >= 0) {
        frontMatter(text, 0, bounds.begin, b, ctx)
        from = bounds.body
      }
      to = Math.min(to, bounds.end)
    }
    walk(text, from, to, b, ctx)
    b.flush()
    ctx.dirs = outer
  }
  /** a file the preamble \inputs, read as the preamble is (frontMatter): its front matter's units, the file among the
   *  project's only where it has any */
  function visitFront(rel: string, dirs: readonly string[] = []) {
    const f = read(rel, dirs)
    if (!f || seen.has(f.rel)) return
    seen.add(f.rel)
    const text = urlPercents(f.text, f.rel, percents),
      before = units.length,
      b = new Builder(f.rel, units, text, ctx.bodies, ctx.floats)
    frontMatter(text, 0, text.length, b, ctx)
    b.flush()
    if (units.length > before) files.set(f.rel, f.text)
  }
  ctx.visitFront = visitFront
  const calls: Calls = new Map()
  // (each call where it stands: in running text (''), or in the body of the paper's macro storedBodies walks (`calls.within`); and
  // whether TeX may skip it, a conditional the walk cannot settle: the expansions of a macro storedBodies counts)
  calls.within = ''
  ctx.called = (name: string, kind: string | undefined, unsure = false) => {
    const c = calls.get(name) ?? calls.set(name, { n: 0, kinds: new Set(), from: new Map(), unsure: false }).get(name)!
    c.n++
    c.kinds.add(kind ?? 'para')
    c.from.set(calls.within!, (c.from.get(calls.within!) ?? 0) + 1)
    if (unsure) c.unsure = true
  }
  visit(mainFile.rel)
  storedBodies(calls, { ctx, files, units, own })
  tieLabels(units, ctx.requested)
  restorePercents(units)
  const texOrder = entriesLast(units)
  // a source declared in a Latin-1 family encoding: its bytes read as latin1 are already the right characters
  // (inputenc's encodings: latin1.def, latin9.def, ansinew.def, cp1252.def, cp1250.def, latin2.def, applemac.def, decmulti.def)
  const enc = inputencFrom(mainCmds ?? texCommands(all, scan), all)
    ?.options.split(',')
    .map((x) => x.trim())
    .find((x) => /^(latin1|latin9|ansinew|cp1252|cp1250|latin2|applemac|decmulti)$/.test(x))
  const isUtf8 = (t: string) => {
    try {
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(latin1Bytes(t))
      return true
    } catch (e) {
      if (isMemoryError(e)) throw e
      return false
    }
  }
  const transcode = enc ? new Set([...files].filter(([, t]) => !isUtf8(t)).map(([f]) => f)) : new Set<string>()
  // the units written inside a float, by their index in `units`, rising: a number survives a copy of the units, a clone and JSON
  const inFloat = units.flatMap((u, i) => (ctx.floats.has(u) ? [i] : []))
  // (each caption's float type, [index, type]; the units of an algorithm float's body, rising)
  const floatTypes = units.flatMap((u, i): [number, string][] => (CAPTYPES.has(u) ? [[i, CAPTYPES.get(u)!]] : []))
  const pseudocode = units.flatMap((u, i) => (PSEUDOCODE.has(u) ? [i] : []))
  // (R4's blocks, noteBlocks: each block's text cells, a cell's units by their index, or `name`: a number survives a copy)
  const indexOf = new Map<SourceUnit<WalkFile>, number>(units.map((u, i) => [u, i]))
  const tableBlocks = [...ctx.blocks.values()]
    .map((cells) =>
      cells
        .map((c): { units: number[]; name?: undefined } | { name: true; units?: undefined } =>
          c.units ? { units: c.units.map((u) => indexOf.get(u)).filter((i) => i !== undefined) } : { name: true },
        )
        .filter((c) => c.name || c.units.length),
    )
    .filter((cells) => cells.length)
  // (the paper's macros that read nothing past their arguments: the layout marking's, marks/marks.ts layoutMarking `complete`)
  // (the bibliographies \\bibliography reads, by the names it gives, where the walk met it: what BibTeX writes the job's .bbl of)
  // (the code environments the paper uses, a listing package's or its own (codeEnvsOf), by name: the layout compile marks each line
  // of their bodies as a code region (marks/marks.ts regionsTex), so that every reader keeps its text as the paper has it)
  const begun = new Set(
    ownTexts.flatMap((t) => [...uncommented(t).matchAll(/\\begin\s*\{\s*([^{}\s]+)\s*\}/g)].map((m) => m[1])),
  )
  const codeEnvNames = [...new Set([...LISTINGS, ...codeEnvs.code])].filter((n) => begun.has(n)).sort()
  // (and those whose own body the compile marks, the environment's hook: the others' lines a listing package sets, by its hooks)
  const codeBodies = codeEnvNames.filter((n) => !PACKAGE_LINES.has(n) && !codeEnvs.typeset.has(n))
  return {
    main: mainFile.rel,
    files,
    units,
    inFloat,
    floatTypes,
    pseudocode,
    tableBlocks,
    texOrder,
    skipped,
    fits: ctx.fits,
    lineEnvs,
    codeEnvs: codeEnvNames,
    codeBodies,
    inputenc: enc ?? null,
    transcode,
    complete: completeMacros(own),
    bibliography: ctx.bibliography,
  }
}

/** whether bytes of TeX hold a ] outside every group and not escaped: one that would close an optional argument */
function closesBracket(bytes: Uint8Array) {
  let depth = 0
  for (let k = 0; k < bytes.length; k++) {
    const c = bytes[k]
    if (c === 0x5c) k++
    else if (c === 0x7b) depth++
    else if (c === 0x7d) depth--
    else if (c === 0x5d && depth <= 0) return true
  }
  return false
}

/** the unit as the translator sees it: text with ⟦n⟧ for opaque pieces and ⟦n⟧…⟦/n⟧ for formatting pairs */
export function unitText(u: { pieces: readonly SourcePiece<WalkFile>[] }): string {
  let n = 0
  return u.pieces
    .map((p) =>
      p.t === 'text'
        ? p.s
        : p.t === 'ph'
          ? `⟦${++n}⟧`
          : p.t === 'open'
            ? `⟦b${p.id}⟧`
            : p.t === 'close'
              ? `⟦/b${p.id}⟧`
              : `⟦f${++n}⟧`,
    )
    .join('')
}

// ---------------------------------------------------------------- pseudo-translation
/**
 * Per target language, the length of a real translation in grapheme clusters per letter of the English it comes from,
 * and a sample text (one English sentence as Microsoft's free endpoint translates it). Measured 2026-09-22 over 48 prose units of
 * four papers of four document classes (parked/lab/spikes/lang-ratio.mjs; each language's quartiles lie within 10 %
 * of its ratio): a page count or a line break measured on the pseudo-translation stands for the real one's only if it
 * is as long and written like the language. The first ratios, guessed (zh 0.45, ja 0.55, de 1.15), were a third too
 * long for Chinese and a sixth too short for German.
 */
const PSEUDO: Readonly<Record<string, { ratio: number; sample: string }>> = {
  zh: {
    ratio: 0.344,
    sample:
      '本文提出了一种新的数据分析方法，并验证了其在多个基准上的有效性;实验结果显示，该方法在准确性和效率上均优于现有工作。',
  },
  'zh-Hant': {
    ratio: 0.348,
    sample:
      '本文提出一種新的數據分析方法，並驗證其在多項基準上的有效性;實驗結果顯示，該方法在準確度與效率上均優於現有工作。',
  },
  ja: {
    ratio: 0.494,
    sample:
      '本論文は新しいデータ解析手法を提案し、その効果を複数のベンチマークで検証します。実験結果は、この手法が精度と効率の両面で既存の研究を上回っていることを示しています。',
  },
  ko: {
    ratio: 0.578,
    sample:
      '이 논문은 데이터 분석 방법을 제안하고 여러 벤치마크에서 그 효과를 검증합니다; 실험 결과는 이 방법이 정확성과 효율성 모두에서 기존 연구보다 우수한 성능을 보였음을 보여줍니다.',
  },
  ar: {
    ratio: 0.983,
    sample:
      'تقترح هذه الورقة طريقة جديدة لتحليل البيانات وتؤكد فعاليتها على عدة معايير؛ تظهر النتائج التجريبية أن الطريقة تتفوق على الأعمال الحالية من حيث الدقة والكفاءة.',
  },
  ru: {
    ratio: 1.273,
    sample:
      'В данной статье предлагается новый метод анализа данных и подтверждается его эффективность на нескольких эталонах; Экспериментальные результаты показывают, что метод превосходит существующие работы как по точности, так и по эффективности.',
  },
  hi: {
    ratio: 0.815,
    sample:
      'यह पत्र डेटा का विश्लेषण करने के लिए एक नई विधि का प्रस्ताव करता है और कई बेंचमार्क पर इसकी प्रभावशीलता की पुष्टि करता है; प्रायोगिक परिणाम बताते हैं कि विधि सटीकता और दक्षता दोनों में मौजूदा काम से बेहतर प्रदर्शन करती है।',
  },
  de: {
    ratio: 1.403,
    sample:
      'Dieses Papier schlägt eine neue Methode zur Datenanalyse vor und überprüft deren Wirksamkeit auf mehreren Benchmarks; Die experimentellen Ergebnisse zeigen, dass die Methode bestehende Arbeit sowohl in Genauigkeit als auch Effizienz übertrifft.',
  },
  es: {
    ratio: 1.378,
    sample:
      'Este artículo propone un nuevo método para analizar datos y verifica su efectividad en varios puntos de referencia; Los resultados experimentales muestran que el método supera al trabajo existente tanto en precisión como en eficiencia.',
  },
  fr: {
    ratio: 1.422,
    sample:
      'Cet article propose une nouvelle méthode d’analyse des données et en vérifie l’efficacité sur plusieurs références ; Les résultats expérimentaux montrent que la méthode surpasse le travail existant en précision et en efficacité.',
  },
  pt: {
    ratio: 1.297,
    sample:
      'Este artigo propõe um novo método para analisar dados e verifica sua eficácia em vários benchmarks; Os resultados experimentais mostram que o método supera o trabalho existente tanto em precisão quanto em eficiência.',
  },
  vi: {
    ratio: 1.205,
    sample:
      'Bài báo này đề xuất một phương pháp mới để phân tích dữ liệu và xác minh hiệu quả của nó trên một số tiêu chuẩn; Kết quả thực nghiệm cho thấy phương pháp này vượt trội hơn các công trình hiện có về cả độ chính xác lẫn hiệu quả.',
  },
}
const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' })
const clusters = new Map<string, string[]>()
/** a language's sample as grapheme clusters; a space-separated one ends with a space, so that it follows on from itself */
const clustersOf = (lang: string) => {
  if (!clusters.has(lang)) {
    const { sample } = PSEUDO[lang]!
    clusters.set(
      lang,
      Array.from(segmenter.segment(/\s/.test(sample) ? `${sample} ` : sample), (s) => s.segment),
    )
  }
  return clusters.get(lang)!
}
/** the same pieces, text replaced by target-language text of similar length; placeholders in the same order. Filled by
 *  grapheme cluster, so a script whose letters combine (Devanagari's vowel signs) is never cut inside one */
export function pseudoTranslate<F extends WalkFile>(
  u: { pieces: readonly SourcePiece<F>[] },
  lang: string,
): SourcePiece<F>[] {
  const { ratio } = PSEUDO[lang]!
  const sample = clustersOf(lang)
  let k = 0
  return u.pieces.map((p) => {
    if (p.t !== 'text') return p
    const letters = (p.s.match(/\p{L}/gu) ?? []).length
    if (!letters) return p
    const n = Math.max(1, Math.round(letters * ratio))
    let out = ''
    for (let i = 0; i < n; i++, k++) out += sample[k % sample.length]
    // keep the piece's leading and trailing whitespace: it separates the text from commands next to it
    return { t: 'text', tr: true, s: p.s.match(/^\s*/)![0] + out + p.s.match(/\s*$/)![0] }
  })
}

/**
 * Where a unit's start mark goes among its pieces, as patch writes it: [the piece, its cut] (a text piece's cut after its
 * leading white space; -1, before the piece), or [-1, 0], none (the unit's head passed over, below). The adapter reads it
 * too: a piece before it TeX set before the unit's start point (instrument/instrument.ts).
 * Before the first word, inside any font command's group (nothing precedes it there to kern with); before an inline
 * formula, a citation, an identifier or a number a bibliography entry keeps (KEPT_NUMBER: a year, an entry with no author's
 * first ink) that comes first; before the macro when the word is glued to one (\\name's: between the two the
 * mark would cost the kern, and a macro that looks ahead, as \\xspace does, would see the mark). Any other command at
 * the head of the paragraph is passed over — \\noindent, \\vspace, a run-in heading macro — since \\leavevmode ahead of
 * it would start the paragraph early and indent or move it. A text piece is cut after its leading space, which is
 * ASCII, so the cut never falls inside a UTF-8 sequence of source text read as latin1. A group that closes before the
 * first word holding the unit's first letter as a command alone (LETTER_GROUP: `{\\L}ukasz Kaiser`, a row of
 * 1706.03762v7's \\author, which had no start mark): the mark goes before the group, so that the letter is the unit's
 * own ink. Any other group before the first word is as before (REVTeX's empty `\\bibfield {number} {  }`, before which
 * a mark set the entry's text 7 pt right: 2610.20716v1)
 * A table cell set on several lines (`cell`: a cell unit, §18.75): its lines are the rows of a box the cell holds (\\makecell,
 * \\shortstack, a nested one-column tabular, a paper macro's box), and a start mark inside the box defines the cell's index in
 * the box's first entry (LAYOUT_TEX's \\axt@cs, carried to the innermost alignment entry), whose template would write the box's
 * class (AXT-CELL) and set the cell's end point (`t<i>x`) after the box's first line. So where every forced break of the cell
 * stands inside a group of it, the mark goes before the open piece of the innermost group that holds them all, at the outer
 * entry's level, unless the first word stands before it; never before a \\multicolumn, whose \\omit opens the entry (the
 * mark stays inside it, as before). The end mark stays after the last word, inside the box
 */
export function startOf(pieces: readonly SourcePiece<WalkFile>[], cell = false): [number, number] {
  const [at, cut] = headStartOf(pieces)
  if (!cell || at < 0) return [at, cut]
  const box = cellBox(pieces, at)
  return box >= 0 ? [box, -1] : [at, cut]
}

/** the outermost soul groups of a unit's pieces (soulOpen), each [its open's index, its close's]: the ranges no mark of the
 *  unit's own may stand inside (patch) */
function soulGroups(pieces: readonly SourcePiece<WalkFile>[]): [number, number][] {
  const out: [number, number][] = [],
    open: number[] = []
  let outer = -1
  for (let k = 0; k < pieces.length; k++) {
    const p = pieces[k]!
    if (p.t === 'open') {
      if (outer < 0 && soulOpen(p)) outer = open.length
      open.push(k)
    } else if (p.t === 'close') {
      const o = open.pop()
      if (o !== undefined && open.length === outer) {
        out.push([o, k])
        outer = -1
      }
    }
  }
  return out
}
/** a \\multicolumn's open piece: its content is the entry's own (its \\omit replaced the template), no group of a box */
const MULTICOLUMN = /^\\multicolumn(?![A-Za-z@])/
/** the open piece a cell's start mark goes before, by index, where the head's start (`at`) stands inside the box that holds the
 *  cell's lines: the innermost group of its pieces that holds every forced break of it (forcedBreak: `\\\\`, and a paper's row-ending
 *  macro the walk states one), a \\multicolumn's passed through, where
 *  the start stands inside that group; where no group holds them all (each in a box of its own) and none stands outside every
 *  group, the outermost group the start stands in. -1 where the start stays: no break, a break outside every group, or the
 *  start outside the box (its first word before it) */
function cellBox(pieces: readonly SourcePiece<WalkFile>[], at: number): number {
  const open: number[] = []
  let common: number[] | null = null,
    enclosing: number[] = [],
    closed = -1
  for (let k = 0; k < pieces.length; k++) {
    const p = pieces[k]!
    if (k === at) enclosing = [...open]
    if (p.t === 'open') open.push(MULTICOLUMN.test(p.src) ? -1 : k)
    else if (p.t === 'close') closed = open.pop() ?? -1
    else if (forcedBreak(p)) {
      // (a break of no source, the one a paper's macro sets between two of its prose arguments: inside the call, whose first
      // argument's pair, the group closed right before it, opens with the call)
      const groups = open.filter((o) => o >= 0)
      if (!groups.length && p.src === '' && pieces[k - 1]?.t === 'close' && closed >= 0) groups.push(closed)
      if (!groups.length) return -1
      // (the groups open at every break so far: the common head of their stacks)
      let n = 0
      while (common && n < common.length && common[n] === groups[n]) n++
      common = common === null ? groups : common.slice(0, n)
    }
  }
  if (common === null) return -1
  const inside = enclosing.filter((o) => o >= 0)
  if (common.length) return inside.includes(common.at(-1)!) ? common.at(-1)! : -1
  return inside[0] ?? -1
}

/** a placeholder that is a unit's first word where it comes first (headStartOf): an inline formula or citation, an identifier, a
 *  number an entry keeps — text TeX sets as written, or set on the line. The marking reads a head by it too (marks.ts headEnd),
 *  so that what the start mark stands before is never passed over there */
export const firstWordPiece = (src: string): boolean =>
  INLINE.test(src) || identifierSource(src) || KEPT_NUMBER.test(src)
/** startOf's reading of a unit's head, a cell's box aside */
function headStartOf(pieces: readonly SourcePiece<WalkFile>[]): [number, number] {
  let startAt = -1,
    startCut = 0,
    opened = -1
  for (let k = 0; k < pieces.length; k++) {
    const p = pieces[k]!
    if (p.t === 'text') {
      const w = /^[ \t\r\n]*(?=[^ \t\r\n])/.exec(p.s)
      if (!w) continue
      const prev = pieces[k - 1]
      if (w[0].length === 0 && prev?.t === 'ph' && /\\[A-Za-z@]+\*?$/.test(prev.src)) {
        startAt = k - 1
        startCut = -1
      } else {
        startAt = k
        startCut = w[0].length
      }
      break
    }
    if (p.t === 'open') {
      if (opened < 0) opened = k
      continue
    }
    if (p.t === 'close' && opened >= 0 && LETTER_GROUP(pieces.slice(opened + 1, k))) {
      startAt = opened
      startCut = -1
      break
    }
    // (a group of commands alone closed right before the first word — `\underline{\code{x}}: the…`, a cell's
    // `\textcolor{red}{\texttt{…}}; …` —: the mark goes before that word, as after a command passed over, where marks.ts
    // headEnd has the unit's head end; its ink is set by then, in the paragraph the command began, and the head's pieces are
    // found beside the mark by their text (glyphPiecesOf). With none, the unit's head pieces were LOST, the unit English:
    // 2608.25210v2's seven prompts' paragraphs, 2610.21477v1's cell. A group followed by anything else before the word stays
    // as before: no start mark)
    if (p.t === 'close') {
      let q = k + 1
      while (
        q < pieces.length &&
        (pieces[q]!.t === 'close' || (pieces[q]!.t === 'text' && !/[^ \t\r\n]/.test(pieces[q]!.s!)))
      )
        q++
      if (pieces[q]?.t === 'text') {
        k = q - 1
        continue
      }
      break
    }
    // (an inline formula or citation, an identifier, and a number an entry keeps, text TeX sets as written (identifierSource,
    // KEPT_NUMBER): the first word. An entry with no author, ACM's `\\bibinfo{year}{2023}\\natexlab{}.`, IEEEtran's `(2024) {WHO} …`:
    // passed over, its year stood before the start mark, and where the year opened a group the entry had none (F29))
    if (p.t === 'ph' && firstWordPiece(p.src)) {
      startAt = k
      startCut = -1
      break
    }
    if (p.t !== 'ph') break
  }
  return [startAt, startCut]
}

/** the patched files as bytes (Map path → Uint8Array): each top-level unit's range replaced by its translated pieces, the rest untouched.
 *  Source text keeps its bytes (read as latin1); translated text is written as UTF-8.
 *  `mark(u)` → { start, end } or null: TeX inserted before the unit's first word and after the last character of
 *  its last text (before trailing space), so a PDF destination can record where the unit begins and ends on the page.
 *  Both sit in running text on purpose: after a display (\\]) a mark would open a line of its own, and after an
 *  environment it would stand in the vertical list, where \\addvspace no longer sees the skip before it. The start
 *  mark comes with \\leavevmode, which starts the paragraph just as the word would; after the word it would come
 *  between the word and its comma, and a lost kern there respaces the whole line.
 *  `asSource`, a Set of units: each written as the paper's own bytes, its range as the file holds it (a top-level unit's
 *  range copied as the text around it is, a nested one's piece as its source between the outer unit's text), with no
 *  mark and no span: the layout guard's unit left unmarked (compile/guard.ts), whose pieces or marks would not be the
 *  paper (2610.21377's pgffor loop header written back with its body's brace doubled). Empty or absent: as before */
/**
 * A unit's pieces as patch writes them: a source's text as the source writes it (a letter an accent made, Builder.letter, is the
 * accent again), backref's list (BACKREF_LIST, no byte of the source) left out, and a piece that begins a line after a comment's
 * line end without the indent TeX skips there (SKIPPED); a piece the indents leave empty is no piece (the control word before it
 * meets the text after it), and the piece an indent stood before is `bared`, which controlWordGuard reads. patch's (render) and
 * the display probe's (writtenSource): one serialiser
 */
function writtenPieces(own: readonly SourcePiece[]): SourcePiece[] {
  const pieces: SourcePiece[] = []
  let bare = false
  for (const p of own.filter((x) => !(x.t === 'ph' && x.src === BACKREF_LIST))) {
    const q = p.t === 'text' && !p.tr && p.src !== undefined ? { ...p, s: p.src } : p,
      r = p.t === 'text' && !p.tr ? SKIPPED.get(p) : null
    if (!r) {
      pieces.push(bare ? restated({ ...q, bared: true }, q) : q)
      bare = false
      continue
    }
    let t = (q as TextPiece).s
    // (an indent right after a control word in the piece, before a letter, becomes one space, which TeX skips there: the
    // name ends where the source ended it)
    for (const [o, n] of [...r].sort((x, y) => y[0] - x[0]))
      t =
        t.slice(0, o) +
        (/\\[A-Za-z@]+$/.test(t.slice(0, o)) && /^[A-Za-z@\u0080-\uffff]/.test(t.slice(o + n)) ? ' ' : '') +
        t.slice(o + n)
    if (!t) {
      bare = true
      continue
    }
    pieces.push({ ...(q as TextPiece), s: t, ...(bare || r.some(([o]) => o === 0) ? { bared: true } : {}) })
    bare = false
  }
  return pieces
}
/**
 * What patch writes between a command's piece and the next so that its control word ends where the source ended it: `{}` before
 * a translation's text (XeTeX reads CJK characters as letters: \\method后 would be one control word); a space before the source's
 * own word, where a comment stood between them in the source, which ends the name and which the walk passes over
 * (`\\bfseries%⏎Youqing`, written \\bfseriesYouqing, one undefined name: 2610.40394v1's author block, four TeX errors and its
 * names gone from the base page; TeX skips the space as it skipped the comment); and a space where an indent TeX skips was all
 * that stood between them (SKIPPED, `bared`): before an address a placeholder holds, and before a letter past ASCII, which XeTeX
 * and LuaTeX read as a letter of the name. Only there: a source that writes \\fooé itself has TeX read the name it reads
 */
function controlWordGuard(p: SourcePiece, next: SourcePiece | undefined, guardControlWords: boolean): string {
  const src = p.src ?? ''
  if (guardControlWords && /\\[A-Za-z@]+\*?$/.test(src) && next?.t === 'text' && next.tr && /^[^\s{[]/.test(next.s))
    return '{}'
  if (/\\[A-Za-z@]+$/.test(src) && next?.t === 'text' && !next.tr && /^[A-Za-z@]/.test(next.s)) return ' '
  if (
    /\\[A-Za-z@]+$/.test(src) &&
    next?.bared &&
    /^[A-Za-z@\u0080-\uffff]/.test(next.t === 'text' ? next.s : (next.src ?? ''))
  )
    return ' '
  return ''
}
/**
 * A unit's text as the marked TeX writes it, no mark of ours in it (patch's render, by writtenPieces and controlWordGuard): each
 * nested unit between what opens and closes it. What a probe is asked of a piece the source writes as a unit of its own (a nested
 * note's sample, marks/marks.ts carrySource), so that TeX is asked exactly the bytes it sets
 */
export function writtenSource(u: SourceUnit): string {
  const pieces = writtenPieces(u.pieces)
  let out = ''
  for (let k = 0; k < pieces.length; k++) {
    const p = pieces[k]!
    if (p.t === 'nested') out += p.pre + writtenSource(p.unit) + p.post
    else if (p.t === 'text') out += p.s
    else out += (p.src ?? '') + controlWordGuard(p, pieces[k + 1], true)
  }
  return out
}
export function patch(
  project: PatchProject,
  translated: ReadonlyMap<SourceUnit, readonly SourcePiece[]> /* Map unit -> pieces */,
  { guardControlWords = true, mark, spans = null, asSource = null, pastBegin = false }: PatchOptions = {},
): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>()
  const sourced = asSource?.size ? asSource : null
  // `inner`, where asked for: each unit nested in this one, at any depth, its range in the bytes this gives and the
  // length of what closes it after it (its piece's `post`)
  const render = (u: SourceUnit, inner: Inner[] | null = null): Uint8Array => {
    const srcEnc = project.transcode?.has(u.file) ? 'utf8' : 'latin1'
    const pieces = writtenPieces(translated.get(u) ?? u.pieces)
    const m = mark?.(u)
    let [startAt, startCut] = m ? startOf(pieces, u.kind === 'cell') : [-1, 0]
    // the marks that open the piece the start mark goes before (a layout opening mark, marks/marks.ts layoutMarking's
    // `opens`) come after the start mark, which sets its point where the unit begins, in horizontal mode, after everything
    // \leavevmode lets \everypar set first. Before it, in vertical mode, an opening mark waits for the next mark TeX sets,
    // and that may be one a run-in heading's own formula sets as the paragraph starts: 2610.21085v1 u44's point stood at
    // u43's \paragraph formula, its piece owned the heading's text and was LOST, the paragraph English
    if (startCut === -1) while (startAt > 0 && pieces[startAt - 1]!.opens === true) startAt--
    let endAt = -1
    if (m)
      for (let k = pieces.length - 1; k >= 0; k--)
        if (pieces[k]!.t === 'text' && /[^ \t\r\n]/.test(pieces[k]!.s!)) {
          endAt = k
          break
        }
    // a mark around the whole of a unit (AUTHOR_WIDE): from its first piece to its last, inside the groups that open
    // and close it; a command at either end goes inside too
    let endAfter = false
    if (m?.whole) {
      const inside = (q: SourcePiece) =>
        q.t !== 'open' && q.t !== 'close' && !(q.t === 'text' && !/[^ \t\r\n]/.test(q.s))
      startAt = pieces.findIndex(inside)
      startCut = pieces[startAt]?.t === 'text' ? /^[ \t\r\n]*/.exec(pieces[startAt]!.s!)![0].length : -1
      endAt = pieces.findLastIndex(inside)
      endAfter = endAt >= 0 && pieces[endAt]!.t !== 'text'
    }
    // (no mark of the unit's own in a soul group's argument (soulOpen), which soul scans token by token: a start that falls
    // inside one goes before its outermost group's open, \\leavevmode with it, and an end after its close)
    if (m) {
      const souls = soulGroups(pieces)
      const around = (k: number) => souls.find(([o, c]) => o < k && k < c)
      const head = startAt >= 0 ? around(startAt) : undefined
      if (head) [startAt, startCut] = [head[0], -1]
      const tail = endAt >= 0 ? around(endAt) : undefined
      if (tail) [endAt, endAfter] = [tail[1], true]
    }
    // what acts on the unit's paragraph as a whole — its leading, its line probe — goes where the unit begins, outside
    // every group: inside a run-in label's (\\textbf{Label.}, a paper's \\nosection{…}), where the mark goes, an
    // assignment is undone when the label ends, and those paragraphs kept the paper's leading beside translated ones
    // at 1.3 times it (2608.06007). Where the line the unit begins on holds, before it, the \\begin or \\end of an
    // environment TeX reads by lines (lineBound, LINE_ENVS), it goes past that line's end and the spaces that open the
    // next, before the unit's first word or command: TeX reads the line end's space and then ours, as it read the space
    // before, and the line keeps nothing after the environment's \\begin or \\end. A unit whose own words share that
    // line — the paper's choice — is marked where it begins, as before. Where asked (`pastBegin`: the marked original, our
    // base page), it goes past the white space that opens the unit always, where the start mark goes: a space TeX skips —
    // after a control word (`\\item Which`), or \\begin's or \\item's \\ignorespaces — would be set after ours, a real one
    // after its `}` (IEEEtran's abstract run in after its dash: 2608.19431's a line longer; paralist's inline items: 2610.21098's
    // paragraph re-broken from page 1), and one TeX sets is set as before, ahead of it. (piece `beforeAt`, at `beforeCut` in
    // its text, or before it at -1)
    let beforeAt = 0,
      beforeCut = -1
    const file = m?.before && !pastBegin ? (project.files?.get(u.file) ?? '') : '',
      begun = pastBegin && !!m?.before
    if (m?.before && (begun || lineBound(file, u.start, project.lineEnvs))) {
      let k = 0,
        crossed = false,
        cut = -1
      for (; k < pieces.length && pieces[k]!.t === 'text'; k++) {
        const ws = /^[ \t\r\n]*/.exec(pieces[k]!.s!)![0]
        crossed ||= ws.includes('\n')
        if (ws.length < pieces[k]!.s!.length) {
          cut = ws.length
          break
        }
      }
      if (crossed || begun) {
        beforeAt = k
        beforeCut = cut
      }
    }
    const parts: Uint8Array[] = [],
      nested: [number, SourceUnit, Inner[] | null][] | null = inner && []
    for (let k = 0; k < pieces.length; k++) {
      const p = pieces[k]!
      if (m?.before && k === beforeAt && beforeCut === -1) parts.push(utf8Bytes(m.before))
      if (p.t === 'nested') {
        // (a nested unit written as the paper's own: its bytes between the outer unit's, no span of its own)
        if (sourced?.has(p.unit)) {
          parts.push(
            bytesOf(p.pre + (project.files?.get(p.unit.file) ?? '').slice(p.unit.start, p.unit.end) + p.post, srcEnc),
          )
          continue
        }
        const sub: Inner[] | null = inner && []
        parts.push(bytesOf(p.pre, srcEnc))
        nested?.push([parts.length, p.unit, sub])
        parts.push(render(p.unit, sub), bytesOf(p.post, srcEnc))
        continue
      }
      if (p.t === 'text') {
        const enc = p.tr ? 'utf8' : srcEnc
        const beforeHere = !!m?.before && k === beforeAt && beforeCut >= 0
        if (!m || (k !== startAt && k !== endAt && !beforeHere)) {
          parts.push(bytesOf(p.s, enc))
          continue
        }
        // in the order they stand: `before` at the end of the leading space, where the start mark goes too, and after it
        const cuts: [number, string][] = beforeHere ? [[beforeCut, m.before!]] : []
        if (k === startAt) cuts.push([startCut, m.start])
        if (k === endAt)
          cuts.push([Math.max(startAt === k ? startCut : 0, p.s.replace(/[ \t\r\n]*$/, '').length), m.end])
        let at = 0
        for (const [c, tex] of cuts) {
          parts.push(bytesOf(p.s.slice(at, c), enc), utf8Bytes(tex))
          at = c
        }
        parts.push(bytesOf(p.s.slice(at), enc))
        continue
      }
      if (k === startAt && startCut === -1) parts.push(utf8Bytes(m!.start))
      parts.push(bytesOf(p.src, srcEnc))
      if (k === endAt && endAfter) parts.push(utf8Bytes(m!.end))
      const guard = controlWordGuard(p, pieces[k + 1], guardControlWords)
      if (guard) parts.push(utf8Bytes(guard))
    }
    if (m?.before && beforeAt === pieces.length && beforeCut === -1) parts.push(utf8Bytes(m.before))
    if (nested?.length) {
      let size = 0
      const starts = parts.map((b) => {
        const at = size
        size += b.length
        return at
      })
      for (const [k, unit, sub] of nested)
        inner!.push(
          { unit, from: starts[k]!, to: starts[k]! + parts[k]!.length, post: parts[k + 1]!.length },
          ...sub!.map((x) => ({ ...x, from: x.from + starts[k]!, to: x.to + starts[k]! })),
        )
    }
    return concat(parts)
  }
  const byFile = new Map<string, SourceUnit[]>()
  // (a top-level unit written as the paper's own is no unit here: its range is copied with the text around it)
  for (const u of project.units)
    if (!u.nested && !sourced?.has(u)) (byFile.get(u.file) ?? byFile.set(u.file, []).get(u.file)!).push(u)
  for (const [file, text] of project.files) {
    const us = (byFile.get(file) ?? []).sort((a, b) => a.start - b.start)
    const parts: Uint8Array[] = []
    const enc = project.transcode?.has(file) ? 'utf8' : 'latin1'
    // a table with a translated cell goes into \\axtfit with its original, which sets it no wider than the wider of
    // the line and the original (FIT_DEF)
    const fits = (project.fits ?? []).filter(
      (f) => f.file === file && us.some((u) => u.start >= f.start && u.end <= f.end && translated.has(u)),
    )
    // (a tabular* between \\axtstar and \\axtstarbody, which measure its body at its columns' width)
    // (and an author's call the marked compile states, its unit's mark's `call` at `callAt`, in the text between two units: CALLED_AT)
    const called: [number, Uint8Array[]][] = mark
      ? us.flatMap((u): [number, Uint8Array[]][] => {
          const m = mark(u)
          return m?.call && Number.isInteger(m.callAt) ? [[m.callAt!, [utf8Bytes(m.call)]]] : []
        })
      : []
    const inserts = [
      ...fits.flatMap((f): [number, Uint8Array[]][] => [
        [f.start, [utf8Bytes(f.star ? '\\axtfit{\\axtstar' : '\\axtfit{')]],
        ...(f.star ? ([[f.star, [utf8Bytes('\\axtstarbody')]]] satisfies [number, Uint8Array[]][]) : []),
        [f.end, [utf8Bytes('}{'), bytesOf(text.slice(f.start, f.end), enc), utf8Bytes('}')]],
      ]),
      ...called,
    ].sort((a, b) => a[0] - b[0])
    // the bytes written so far, where `spans` is asked for: each top-level unit's range in the file as written, and each
    // unit nested in one, inside its range, with the top-level unit it is written in (`outer`), which a compile's error
    // is located by (compile/tex-errors.ts)
    let size = 0
    const add = (...bytes: Uint8Array[]) => {
      parts.push(...bytes)
      if (spans) for (const b of bytes) size += b.length
    }
    const copy = (from: number, to: number) => {
      for (const [pos, bytes] of inserts)
        if (pos >= from && pos < to) {
          add(bytesOf(text.slice(from, pos), enc), ...bytes)
          from = pos
        }
      add(bytesOf(text.slice(from, to), enc))
    }
    let at = 0
    for (const u of us) {
      if (u.start < at) continue
      copy(at, u.start)
      // (a call stated right where the unit begins — a note's call ended against it, `\\thanks{…}\\,$^{1}$`, 2610.17108v1 —, which
      // the copy before it, up to the unit's start alone, does not reach: written before the unit's bytes)
      for (const [pos, bytes] of called) if (pos === u.start) add(...bytes)
      const inner: Inner[] | null = spans && [],
        b = render(u, inner)
      // a unit written back inside an optional argument's brackets (a theorem's title): a ] its translation holds outside
      // any group would end them early (a translated "Convergence [see the appendix]"), so the unit goes in a group of its own
      const group = u.bracketed && closesBracket(b)
      if (group) add(utf8Bytes('{'))
      spans?.push(
        { file, unit: u, from: size, to: size + b.length },
        ...inner!.map((x) => ({ file, unit: x.unit, from: size + x.from, to: size + x.to, post: x.post, outer: u })),
      )
      add(b)
      if (group) add(utf8Bytes('}'))
      at = u.end
    }
    copy(at, text.length + 1)
    out.set(file, concat(parts))
  }
  return out
}

/** \\axtend{name}: a unit's end mark, which must not change where a line breaks. A mark after glue — the glue xeCJK sets
 *  after a full-width stop — makes that glue a place to break before it, and in a full last line TeX took it: the mark
 *  alone on a line of its own, one line more in the caption, and no word beside the mark to bound the unit with (the
 *  caption of a Figure 1 in the browser's XeTeX). So the glue is taken off, the mark set against the last
 *  letter, and the same glue put back after it: where a paragraph ends \\par takes it off as before, and inside a line
 *  it breaks where it did. \\relax first: XeTeX sets a word, and xeCJK's glue after it, only when a command that does
 *  not expand comes, so a test before one would look at the list without them. On one line: a line end in the macro
 *  would be a space */
const END_MARK = [
  '\\protected\\def\\axtend#1{\\relax\\ifhmode\\ifnum\\lastnodetype=11 \\edef\\axtskip{\\the\\lastskip}\\unskip\\nobreak\\axtmark{#1}\\hskip\\axtskip\\relax%',
  '\\else\\axtmark{#1}\\fi\\else\\axtmark{#1}\\fi}',
]
/**
 * A style's abstract heading written out (ICLR's \\centerline{\\large\\sc Abstract}) in place of \\abstractname, which
 * babel sets in the target's language: the word goes by \\abstractname, when it is defined, as the class's own
 * heading does (RT-1's stayed "ABSTRACT" over a translated abstract)
 */
export function localizeNames(text: string): string {
  let out = text
  for (const m of [...text.matchAll(/\\(?:re)?newenvironment\*?\s*\{abstract\}\s*(?:\[[^\]]*\]\s*)*\{/g)].reverse()) {
    const open = m.index + m[0].length - 1,
      close = matchGroup(out, open)
    if (close < 0) continue
    const body = out
      .slice(open, close)
      .replace(
        /(^|[^\\A-Za-z@])(Abstract|ABSTRACT)(?![A-Za-z])/g,
        (x: string, pre: string) => `${pre}\\ifdefined\\abstractname\\abstractname\\else Abstract\\fi{}`,
      )
    out = out.slice(0, open) + body + out.slice(close)
  }
  return out
}
const FORCED_BREAK = /^\\(?:\\\*?(?:\s*\[[^\]]*\])?|newline|linebreak(?:\s*\[[^\]]*\])?)\s*$/
/** a size or a vertical skip: size10.clo's \\tiny … \\Huge (latex.ltx's \\normalsize), latex.ltx's \\vspace, \\smallskip,
 *  \\medskip, \\bigskip, TeX's \\vskip */
const OWN_LINE_AFTER =
  /^\\(?:tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|vspace|vskip|smallskip|medskip|bigskip)(?![A-Za-z])/
const CJK_EDGE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/u
/**
 * A translation's line breaks as its own, not the paper's.
 * Room to break inside a long piece of code or an inline formula: after a slash (and after an underscore in code). A
 * path set in \\texttt or a formula like π₀Homeo(X)/π₀Homeo(D⁴) had no point to break at: the line ran past the margin,
 * or TeX set the whole paragraph loose around it (2608.06701's lib/ansible/plugins/callback/__init__.py, 2608.02785).
 * Short ones are left as they are.
 * No forced break in a title or a heading where the translation put it inside a phrase: the author put it where the
 * English line was to end (21 titles of the corpus's 123 papers, "The Missing Tensor Management\\ Layer"), and the engine
 * carried it to wherever its placeholder went — "张量管理\\层", a title of three lines once the first ran full
 * (2608.06007). One the translation keeps after a colon, a dash or a stop parts a title from its subtitle, and one
 * followed by a change of size or a vertical space begins a line of its own by design: both stay.
 * A title that takes two lines takes two of about the same length (\\axtbalance, BALANCE_DEF): set as it came, its
 * last line held one character (2608.06007). And it breaks between words: TeX breaks CJK text between any two
 * characters, and the balanced title's first line ended inside a two-character word
 */
const HAN_KANA = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
/** a translated text piece of a title with its CJK words kept whole: \nobreak between the characters of each word the
 *  segmenter finds, so a line ends between words (Japanese by its kana, Chinese otherwise) */
function wordsKept<F extends WalkFile>(p: SourcePiece<F>): SourcePiece<F>[] {
  if (p.t !== 'text' || !p.tr || !HAN_KANA.test(p.s) || typeof Intl?.Segmenter !== 'function') return [p]
  const out: SourcePiece<F>[] = []
  let text = ''
  for (const { segment, isWordLike } of new Intl.Segmenter(
    /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(p.s) ? 'ja' : 'zh',
    { granularity: 'word' },
  ).segment(p.s)) {
    const chars = [...segment]
    if (!isWordLike || chars.length < 2 || !chars.every((c) => HAN_KANA.test(c))) {
      text += segment
      continue
    }
    chars.forEach((c, k) => {
      text += c
      if (k < chars.length - 1) {
        out.push({ ...p, s: text }, { t: 'ph', src: '\\nobreak ' })
        text = ''
      }
    })
  }
  if (text) out.push({ ...p, s: text })
  return out
}
export function lineBreaks<F extends WalkFile>(
  u: { kind: string; title?: boolean },
  pieces: SourcePiece<F>[],
): SourcePiece<F>[] {
  if (u.title) pieces = [{ t: 'ph', src: '\\axtbalance ' }, ...pieces.flatMap(wordsKept)]
  // a line of names too: where it is set as a paragraph (AUTHOR_WIDE), a name kept whole (2608.06701: "レ" over "イハネ")
  else if (inAuthorBlock(u)) pieces = pieces.flatMap(wordsKept)
  const before = (k: number) => {
    for (let j = k - 1; j >= 0; j--) if (pieces[j]!.t !== 'text' || /\S/.test(pieces[j]!.s!)) return pieces[j]
    return null
  }
  const after = (k: number) => {
    for (let j = k + 1; j < pieces.length; j++)
      if (pieces[j]!.t !== 'text' || /\S/.test(pieces[j]!.s!)) return pieces[j]
    return null
  }
  return pieces.map((p, k) => {
    if (p.t !== 'ph') return p
    if (u.kind === 'heading' && FORCED_BREAK.test(p.src)) {
      const prev = before(k),
        next = after(k)
      if (prev?.t === 'text' && /[:;.?!\u2013\u2014\u3002\uff01\uff1a\uff1b\uff1f]\s*$/.test(prev.s)) return p
      if (next?.t === 'ph' && OWN_LINE_AFTER.test(next.src)) return p
      const cjk =
        (prev?.t === 'text' && CJK_EDGE.test(prev.s.trimEnd().slice(-1))) ||
        (next?.t === 'text' && CJK_EDGE.test(next.s.trimStart().slice(0, 1)))
      return { t: 'text', s: cjk ? '' : ' ', tr: true }
    }
    if (p.src.length < 24) return p
    if (/^\$[^$]/.test(p.src) && p.src.endsWith('$') && p.src.includes('/'))
      return { ...p, src: p.src.replace(/\/(?!\/)/g, '/\\allowbreak ') }
    if (/^\\(?:texttt|path|code|verb)(?![A-Za-z])/.test(p.src) && !/^\\verb/.test(p.src))
      return {
        ...p,
        src: p.src.replace(/\/(?=[^}])/g, '/\\allowbreak{}').replace(/\\_(?=[A-Za-z0-9])/g, '\\_\\allowbreak{}'),
      }
    return p
  })
}
/** Before \\begin{document} of a translation: nothing past the page. A line TeX cannot fill within tolerance is set a
 *  little looser before it is let run past the margin: a translation breaks its lines elsewhere than the paper did,
 *  and a long inline formula it cannot break then stood out of the column (German 2608.02785: 11 lines over 5 pt, the
 *  original's 2). Paragraphs that set well are set as they were; one that needs it may be set loose throughout, which
 *  EVEN_SPACES and lineBreaks keep down. And a float the translation made taller than the page is set smaller, as a
 *  whole, to the page's height: LaTeX lets it run past the foot (RT-1's model card, a framed page of lists whose
 *  Chinese lines are spaced wider than the English ran over the page number, its last lines and caption lost). The
 *  scaling's rounding is taken back: a float a few sp taller than the page is never placed, and LaTeX stops with "Output
 *  loop---100 consecutive dead cycles" */
export const NO_OVERFLOW = String.raw`\makeatletter\AtBeginDocument{\setlength\emergencystretch{2em}\let\axt@largefloat\@largefloatcheck
\def\@largefloatcheck{\ifdim\dimexpr\ht\@currbox+\dp\@currbox\relax>\textheight\ifdefined\resizebox\axt@floatfit\else\axt@largefloat\fi\fi}}
\def\axt@floatfit{\@latex@warning{Float set smaller to the page's height}\global\setbox\@currbox\vbox{\hbox to\wd\@currbox{\hss\resizebox*{!}{\textheight}{\box\@currbox}\hss}}%
\ifdim\dimexpr\ht\@currbox+\dp\@currbox\relax>\textheight\ht\@currbox\dimexpr\textheight-\dp\@currbox\relax\fi}\makeatother
`
/** Before \\begin{document} of a translation set by pdfTeX: microtype, unless the paper loads it, whose font expansion
 *  evens the word spaces of a language whose words are longer than English's. German on the round's five papers, with
 *  NO_OVERFLOW and lineBreaks: loose lines (badness 1000 and over) 91 → 43, overfull ones 4 → 4. XeTeX expands no
 *  font, and CJK text breaks between any two characters */
export const EVEN_SPACES = '\\makeatletter\\@ifpackageloaded{microtype}{}{\\usepackage{microtype}}\\makeatother\n'
/** \axtfit{translated table}{original table}: the translation set no wider than the wider of the line and the
 *  original, scaled down when its translation made it wider (German in columns that do not wrap ran past the page:
 *  2608.06701's Table I); as it is when it fits, or when no \resizebox is loaded. The original's own width counts: a
 *  table its author let run past a narrow box (RT-1's model card, four p columns 13 cm wide in a minipage a third of
 *  the text wide) was scaled to that box's width, a third of its size and unreadable, although its translation was no
 *  wider than it. The original is set in a box that is never used, every LaTeX counter put back after it. Never boxed
 *  inside a threeparttable, which takes its tabular over to measure it: Springer Nature's class sets every table in
 *  one, and a box around the tabular left its environments unclosed (2608.02991: "Missing \endgroup inserted", 164
 *  errors). With \axtfitheighttrue (the geometry lock, which keeps every block in its original's box, as service H
 *  does, and the generic type) the translation is set no taller than the original either, and with \axt@fitmin never
 *  below that share of its own width: long German cells capped at a short original's height went to a sixth of their
 *  width. A translation narrower than its original keeps the original's width, the table in its middle, so that the
 *  paper's own scaling (adjustbox's max width, a \resizebox to the line) scales it as it scaled the original: a
 *  Japanese Table 9 of 2608.15761 narrower than its original escaped the 0.95 that one was scaled by and stood 5.6 %
 *  larger. The kept width goes into a paragraph as the table itself did (\leavevmode), or \centering has nothing to
 *  centre: a bare \hbox after a float's \label sat at the left margin, 2608.21180's Table 3 80 pt off its original.
 *  \axtstar … \axtstarbody around a tabular* (patch) sets it at its columns' width where that is wider than
 *  the width it was given, which \axtfit then scales back: Japanese Table 1 of 2608.05876 ran 38 pt into the next
 *  column. \axtwide{names} (AUTHOR_WIDE), in a box that does not wrap, sets a line wider than the line as a centred
 *  paragraph of the line's width, and anything else as it is. Goes first in the main file */
/** \axtbalance, at the start of a translated title: its lines of about the same length. A skip that stretches without
 *  limit (\centering, \raggedright) lets TeX fill every line but the last and leave that one short; the same skips with
 *  a finite stretch (the page's width in all, halved when both sides stretch) and no \parfillskip make a short line
 *  cost more than two even ones. Justified text, whose skips do not stretch, is left as it is. Not for headings, whose
 *  text is set again in the table of contents, where \parfillskip draws the dotted line */
export const BALANCE_DEF = String.raw`\protected\def\axtbalance{\ifnum\gluestretchorder\rightskip>0 \ifnum\gluestretchorder\leftskip>0 \leftskip=0pt plus .5\hsize\rightskip=0pt plus .5\hsize\else\rightskip=0pt plus \hsize\fi\parfillskip=0pt\relax\fi}
`
export const FIT_DEF = String.raw`\makeatletter\newsavebox\axt@fitbox\newsavebox\axt@widebox\newdimen\axt@fitwd\newdimen\axt@fitht\newdimen\axt@fittot\newdimen\axt@origwd\newdimen\axt@starwd\newif\ifaxtfitheight\def\axt@tpt{threeparttable}\def\axt@fitmin{0}
\long\def\axtfit#1#2{\ifx\@currenvir\axt@tpt\expandafter\@firstoftwo\else\expandafter\@secondoftwo\fi{#1}{\axt@fit{#1}{#2}}}
\def\axt@counters{\begingroup\def\@elt##1{\global\csname c@##1\endcsname\the\csname c@##1\endcsname\relax}\xdef\axt@countersback{\cl@@ckpt}\endgroup}
\long\def\axt@fit#1#2{\axt@counters\sbox\axt@fitbox{#2}\axt@countersback\axt@origwd=\wd\axt@fitbox\axt@fitwd=\axt@origwd\ifdim\axt@fitwd<\linewidth\axt@fitwd=\linewidth\fi
  \axt@fitht=\dimexpr\ht\axt@fitbox+\dp\axt@fitbox\relax\sbox\axt@fitbox{#1}\axt@fittot=\dimexpr\ht\axt@fitbox+\dp\axt@fitbox\relax
  \ifaxtfitheight\ifdim\axt@fitht>\z@\ifdim\axt@fittot>\axt@fitht\axt@fittot=\dimexpr\wd\axt@fitbox*\axt@fitht/\axt@fittot\relax\ifdim\axt@fittot<\axt@fitmin\wd\axt@fitbox\axt@fittot=\axt@fitmin\wd\axt@fitbox\fi\ifdim\axt@fittot<\axt@fitwd\axt@fitwd=\axt@fittot\fi\fi\fi\fi
  \ifdim\wd\axt@fitbox>\axt@fitwd\ifdefined\resizebox\sbox\axt@fitbox{\resizebox{\axt@fitwd}{!}{\usebox\axt@fitbox}}\fi\fi
  \ifdim\wd\axt@fitbox<\axt@origwd\leavevmode\hbox to\axt@origwd{\hss\usebox\axt@fitbox\hss}\else\usebox\axt@fitbox\fi}
\long\def\axtstar\begin#1#2#3#4\axtstarbody\end#5{\axt@counters\setbox\z@\hbox{\begin{tabular}{#3}#4\end{tabular}}\axt@countersback\axt@starwd=\wd\z@\ifdim\axt@starwd<#2\relax\axt@starwd=#2\relax\fi\begin{tabular*}{\axt@starwd}{#3}#4\end{tabular*}}
\protected\long\def\axtwide#1{\let\axt@next\@firstofone\ifhmode\ifinner\let\axt@next\axt@wide\fi\fi\axt@next{#1}}
\long\def\axt@wide#1{\axt@counters\sbox\axt@widebox{#1}\axt@countersback\ifdim\wd\axt@widebox>\linewidth\expandafter\axt@widepar\else\expandafter\@firstofone\fi{#1}}
\long\def\axt@widepar#1{\parbox[t]{\dimexpr\linewidth-2\tabcolsep\relax}{\centering#1}}
\AtBeginDocument{\ifdefined\pdfstringdefDisableCommands\pdfstringdefDisableCommands{\def\axtwide#1{#1}}\fi}
\makeatother
`

/** \\axtmark{name}: a named destination axt-<name> where it stands (a unit's start and end, axt-<n>s and axt-<n>e). And on
 *  every page, axt-c<columns>-<k>: the columns its compile set it in, 1 or 2 — LaTeX's \\if@twocolumn (\\twocolumn,
 *  \\onecolumn), multicol's and the kernel's \\col@number, revtex's grid (ltxgrid's \\pagegrid@col: it keeps
 *  \\if@twocolumn false) — which ink-units.ts columnsOf counts columns by, page by page (a two-column body and a one-column
 *  appendix, Chinese 2608.02163). The most columns in force at any mark made since the last page went out, or as the
 *  page goes out: ltxgrid closes its grid at \\end{document} before the last page goes out (\\close@column@grid), and
 *  read then alone every revtex and aastex paper's last page was one column. And as
 *  \\end{document} begins, before the grid closes: a last page with no unit mark on it — the references alone — was
 *  read one column too (2608.20847's page 9, aastex 2608.12606's page 20) */
export const MARK_DEF = `${[
  '\\makeatletter\\ifdefined\\XeTeXrevision\\def\\axt@dest#1{\\special{pdf:dest (axt-#1) [@thispage /XYZ @xpos @ypos null]}}',
  '\\ifdefined\\AddToHook\\AddToHook{shipout/firstpage}{\\special{dvipdfmx:config C 0x0010}}\\fi',
  '\\else\\ifdefined\\pdfextension\\def\\axt@dest#1{\\pdfextension dest name{axt-#1} xyz\\relax}',
  '\\else\\ifdefined\\pdfdest\\def\\axt@dest#1{\\ifnum\\pdfoutput>0 \\pdfdest name{axt-#1} xyz\\relax\\fi}',
  '\\else\\def\\axt@dest#1{}\\fi\\fi\\fi',
  '\\def\\axt@colsnow{\\ifdefined\\pagegrid@col\\ifnum\\pagegrid@col>\\@ne 2\\else 1\\fi\\else\\ifnum\\ifdefined\\col@number\\col@number\\else\\@ne\\fi>\\@ne 2\\else\\if@twocolumn 2\\else 1\\fi\\fi\\fi}\\gdef\\axt@colmax{1}',
  '\\def\\axt@colseen{\\ifnum\\axt@colsnow>\\axt@colmax\\relax\\xdef\\axt@colmax{\\axt@colsnow}\\fi}',
  '\\protected\\def\\axtmark#1{\\axt@colseen\\axt@dest{#1}}',
  '\\ifdefined\\AddToHook\\AddToHook{shipout/background}{\\axt@colseen\\put(0,0){\\axt@dest{c\\axt@colmax-\\the\\ReadonlyShipoutCounter}}\\gdef\\axt@colmax{1}}\\AddToHook{enddocument}{\\axt@colseen}\\fi\\makeatother',
  ...END_MARK,
].join('\n')}\n`
/** whether a compiler is arXiv's `latex` (its 00README's, or the one guessed for a package of EPS figures alone: paper-meta.ts):
 *  pdfTeX in DVI mode, \\pdfoutput 0, whose DVI arXiv makes a PDF by dvips and ps2pdf, and a host by dvipdfmx
 *  (compile/live.ts CompileRequest's `engine`), which reads the marks' specials (DVI_MARK_DEF) */
export const dviEngine = (engine: string | null | undefined): boolean => engine === 'latex'
/** MARK_DEF's destination under `latex` (dviEngine), where pdfTeX writes no PDF itself and its \\pdfdest sets nothing: xdvipdfmx's,
 *  as MARK_DEF sets it under XeTeX, a `pdf:dest` special of an XYZ where it stands (\\axt@dvidest, LAYOUT_TEX's too:
 *  DVI_LAYOUT_TEX), and the config dvipdfmx is told at the first page, which keeps every destination nothing refers to
 *  (C 0x0010, "do not optimize PDF destinations": it drops them otherwise). A paper that sets \\pdfoutput 1 is set as pdfLaTeX
 *  sets it, MARK_DEF's. After MARK_DEF, for such a paper alone (compile/live.ts originalFiles, probeFiles), so that every other
 *  engine's files are byte for byte as before; one line, no comment, so that no line of the paper moves */
export const DVI_MARK_DEF =
  '\\makeatletter\\def\\axt@dvidest#1{\\special{pdf:dest (axt-#1) [@thispage /XYZ @xpos @ypos null]}}\\let\\axt@pdfdest\\axt@dest\\def\\axt@dest#1{\\ifnum\\pdfoutput>0 \\axt@pdfdest{#1}\\else\\axt@dvidest{#1}\\fi}\\ifdefined\\AddToHook\\AddToHook{shipout/firstpage}{\\ifnum\\pdfoutput>0 \\else\\special{dvipdfmx:config C 0x0010}\\fi}\\fi\\makeatother'
/**
 * The end of a unit's own paragraph, which the unit's leading, size and line probe act on (\axt@whenover{id}{at its
 * end}{at each level back}{at its level}). The unit began at a group level; its paragraph is the next to end at that
 * level, or one ending deeper whose groups close back to it in vertical mode — \begin{itemize} right after a heading's
 * paragraph ends it inside the list's group. Each group closed on the way back is followed (\aftergroup) and the
 * setting put back at its level too, so the list's own units start from the paper's. Only through ordinary groups (a
 * brace group, an environment's): a paragraph ending inside a box, a table's cell, a note or math is one inside the
 * unit, and the hook waits for the next — an \aftergroup there may close its group in an alignment, where the token
 * breaks the next \midrule or \end{align*} (2608.21180, 2608.09038: a hundred errors each). Told by the group's type,
 * not by \ifinner: framed.sty and tcolorbox set a whole box of text in a \vbox, where every paragraph is inner and the
 * setting was put back only at the list's level, never at the unit's — RT-1's model card, whose leading grew unit by
 * unit from 13 pt to 43 pt until the card ran off its page
 */
export const PARA_END_TEX = String.raw`\makeatletter
\def\axt@plain{\ifnum\ifnum\currentgrouptype=1 1\else\ifnum\currentgrouptype=14 1\else0\fi\fi=1 \expandafter\@firstoftwo\else\expandafter\@secondoftwo\fi}
\long\def\axt@whenover#1#2#3#4{\edef\axt@tmp{\noexpand\AddToHookNext{para/after}{\noexpand\axt@over{\the\currentgrouplevel}{#1}\unexpanded{{#2}{#3}{#4}}}}\axt@tmp}
\long\def\axt@over#1#2#3#4#5{\ifnum\currentgrouplevel<#1 \else\ifnum\currentgrouplevel=#1 #3#5\else\axt@plain{#3\axt@ovafter{#1}{#2}{#3}{#4}{#5}}{\AddToHookNext{para/after}{\axt@over{#1}{#2}{#3}{#4}{#5}}}\fi\fi}
\long\def\axt@ovafter#1#2#3#4#5{\expandafter\gdef\csname axt@ob@#2\endcsname{\axt@overback{#1}{#2}{#3}{#4}{#5}}\expandafter\aftergroup\csname axt@ob@#2\endcsname}
\long\def\axt@overback#1#2#3#4#5{\ifnum\currentgrouplevel>#1 \axt@plain{#4\axt@ovafter{#1}{#2}{#3}{#4}{#5}}{\AddToHookNext{para/after}{\axt@over{#1}{#2}{#3}{#4}{#5}}}\else\ifnum\currentgrouplevel=#1 \ifhmode\AddToHookNext{para/after}{\axt@over{#1}{#2}{#3}{#4}{#5}}\else#5\fi\fi\fi}
\makeatother
`
/**
 * \axtlead{name}, before a translated unit's start mark: the unit's own paragraph set at `leading`, TeX for the new
 * \baselineskip — `1.3\baselineskip` (the paper's spacing times the script's factor, scripts.mjs) or
 * `1.3\dimexpr\f@size pt\relax` (the font size times it, the geometry lock); a unit's own factor \axtlead@<name>,
 * when defined, multiplies the font size. The paper's leading comes back once that paragraph is over (PARA_END_TEX;
 * a footnote's paragraph ending first inside a unit, or a list opened right after one, left the unit's leading on the
 * English after it, down to the references: 2608.02163), and it is the leading before the unit's own size when one was
 * set just before (\axt@leadbefore, which the size hands over): read after it, the leading that came back was the
 * smaller size's, and the references after the last unit were set 0.9 as far apart (2608.05876 in Russian). No hook
 * from restricted horizontal mode, where a caption is measured in an \hbox before it is set.
 * With \axtfirstpapertrue (the geometry lock, where each unit stands where its original did) the space from the line
 * before to the unit's first line is the paper's, by \prevdepth, and only the unit's own lines are spaced at its
 * leading: every unit began 2 pt lower than its original (13 pt against RT-1's 11), which no padding can take back.
 * A display inside a unit is set at the paper's leading, as the displays between units are: it is the paper's math,
 * not translated text, and the unit's leading had spread an align's rows a quarter apart (14.9 pt to 18.5 pt).
 * Local, because a \linespread for the whole document also spread what stays English — references, tables, code,
 * algorithms — a third past the paper's (RT-1's references: 1.43 × the font size against 1.10)
 */
export const unitLeadTex = (leading: string): string =>
  PARA_END_TEX +
  String.raw`\makeatletter
\protected\def\axtlead#1{\ifhmode\ifinner\else\axt@lead{#1}\fi\else\axt@lead{#1}\fi}
\def\axt@lead#1{\ifdefined\AddToHookNext\ifx\axt@leadbefore\relax\edef\axt@paperlead{\the\baselineskip}\else\let\axt@paperlead\axt@leadbefore\let\axt@leadbefore\relax\fi\edef\axt@tmp{\noexpand\axt@whenover{lead#1}{\baselineskip=\axt@paperlead\relax}{\baselineskip=\axt@paperlead\relax}{\baselineskip=\axt@paperlead\relax}}\axt@tmp\baselineskip=\ifcsname axtlead@#1\endcsname\csname axtlead@#1\endcsname\dimexpr\f@size pt\relax\else ` +
  leading +
  String.raw`\fi\relax\edef\axt@unitlead{\the\baselineskip}\ifaxtfirstpaper\ifvmode\ifdim\prevdepth>-1000pt\prevdepth=\dimexpr\prevdepth+\axt@unitlead-\axt@paperlead\relax\fi\fi\fi\fi}
\let\axt@unitlead\relax
\let\axt@leadbefore\relax
\newif\ifaxtfirstpaper
\def\axt@displaylead{\ifx\axt@unitlead\relax\else\ifdim\baselineskip=\axt@unitlead\relax\baselineskip=\axt@paperlead\relax\fi\fi}
\AtBeginDocument{\everydisplay\expandafter{\the\everydisplay\axt@displaylead}}
\makeatother
`
// pieces that are always set on the line: inline formulas and references (latex.ltx's \ensuremath, \cite and \ref,
// natbib.sty's \cite…, amsmath.sty's \eqref, hyperref.sty's \autoref, cleveref.sty's \cref and \Cref)
const INLINE = /^(?:\$|\\\(|\\ensuremath|\\(?:cite[a-z]*|ref|eqref|autoref|[cC]ref)(?![A-Za-z]))/
/** marks for the units whose place a reader shows: not headings (their text is also typeset in running heads and
 *  tables of contents), not the author block's names, places and notes (typeset again in running heads and the
 *  PDF's metadata, compared by the class, kept as they are for some languages), not table cells, not the texts of a TikZ picture (set through the picture's own transformation,
 *  which a destination's position does not follow), not a macro's body called more than once (storedBodies: set where it is
 *  called, each time; one called once, `once`, is set once there and marked in its definition), not one TeX reads in math
 *  mode (inMath) */
export const markUnits = (
  units: readonly SourceUnit<WalkFile>[],
  translated: ReadonlyMap<SourceUnit<WalkFile>, unknown> | null = null,
): ((u: SourceUnit<WalkFile>) => UnitMark) => {
  const id = new Map(units.map((u, i) => [u, i]))
  return (u) =>
    inAuthorBlock(u) && !u.held
      ? translated?.has(u) && fitsWide(u)
        ? AUTHOR_WIDE
        : null
      : u.kind === 'heading' ||
          u.kind === 'cell' ||
          u.kind === 'figure' ||
          u.front ||
          (u.stored && !u.once) ||
          inMath(u)
        ? null
        : { start: `${START_LEAD}\\axtmark{${id.get(u)}s}`, end: `\\axtend{${id.get(u)}e}` }
}
/** what a unit's start mark is written after, right before it and part of it: the paragraph begun first (`\leavevmode\axtmark{…s}`),
 *  so that the mark is set inside it whatever \everypar sets there (markUnits, frontMarks; a cell's, marks.ts layoutMarking) */
export const START_LEAD = '\\leavevmode'
/**
 * Whether a unit holds a subscript or a superscript of its own (a piece `_` or `^`, outside every formula the walker
 * knows): TeX reads it in math mode — a display of an environment the walker cannot tell, a key in an argument, lines
 * TeX skips — and nothing proves a place in it lies between two whole operands. A mark is put only where the patch can
 * tell it stands between two of TeX's units — before a command and its arguments, after a whole argument, inside a
 * group — and in math a word's first letter may be an operand: \\bfm_\\leavevmode\\axtmark{…}1 gave "Missing {
 * inserted" (2310.20360), \\hat \\leavevmode x would take \\leavevmode for the accent's. So none goes into such a unit,
 * and neither does its leading or its line probe, which come with the mark
 */
const inMath = (u: SourceUnit<WalkFile>) => u.pieces.some((p) => p.t === 'ph' && (p.src === '_' || p.src === '^'))
/** a unit's source as its pieces write it, its white space one space: what a class that compares two of its front matter's
 *  texts compares */
const sourceText = (u: SourceUnit<WalkFile>) =>
  u.pieces
    .map((p) => (p.t === 'text' ? (p.src ?? p.s) : p.t === 'nested' ? `${p.pre}\u0000${p.post}` : (p.src ?? '')))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
/** whether a group's pieces (between its open and its close) are one command that sets a letter of its own, LaTeX's text symbols
 *  (\\L, \\o, \\ss, \\ae, \\aa, \\i…), white space around it: a word's first letter in a group of its own (`{\\L}ukasz`) */
const LETTER_GROUP = (inner: readonly SourcePiece<WalkFile>[]) => {
  const real = inner.filter((p) => !(p.t === 'text' && !/\S/.test(p.s)))
  // (ot1enc.def's and t1enc.def's \L, \l, \O, \o, \ss, \ae, \AE, \oe, \OE, \i, \j; t1enc.def's \SS, \DH, \dh, \TH,
  // \th, \NG, \ng, \DJ, \dj; latex.ltx's \aa and \AA)
  return (
    real.length === 1 &&
    real[0]!.t === 'ph' &&
    /^\\(?:L|l|O|o|ss|SS|ae|AE|oe|OE|aa|AA|i|j|DH|dh|TH|th|NG|ng|DJ|dj)\s*$/.test(real[0]!.src ?? '')
  )
}
/**
 * Marks for the front matter's units in the layout compile alone (the marked original, our base page: marks/marks.ts
 * layoutMarking): the author block's names and places and the front matter's own units the role table knows (a \\thanks,
 * elsarticle's \\cortext, a \\date, a class's command whose text it hands elsewhere too), each a unit's start and end mark as
 * markUnits writes them, which the page's
 * reading of each unit's own ink (its stream order between the two) needs as any unit's. markUnits leaves them out for the
 * translation, which sets them again where the class copies them; in the layout compile what TeX sets is the paper's own,
 * and a copy's marks set nothing where TeX writes (MARK_DEF's \\axtmark is \\protected: \\thanks's \\protected@xdef keeps it
 * for the note it sets) or ships it as a running head (the gate, LAYOUT_TEX). Not a heading (its own marks), not one stored
 * (set where it is called, perhaps more than once) but an author block's of a macro called once (storedBodies' `once`, marked
 * in its definition: the one place TeX sets it), not one read in math (markUnits'), and not one whose text another such unit's
 * equals: a class compares them (revtex sets authors' equal affiliations, and their equal notes, once), and two marks of their own
 * would make them two. An author block's unit by its command's whole argument (frontBlock's `block`), which is what a class
 * compares: two rows of one block are two (article sets each row of its \\author where it stands: 1706.03762v7's "Google Brain"
 * three times), two equal commands one. Not one a macro
 * of the paper's or its class's only stores (`held`: elsarticle's \\biboptions{semicolon}, read as prose, is natbib's options,
 * and a mark there one natbib does not know: 2608.16117 lost a page), an author block's own among them (ICML's stored
 * \\icmlaffiliation: its ink is read as an ink unit's, ink-units.ts's stored rule). The \\date too: a class sets its front matter where it
 * likes (amsart: the date in a note of the first page, the addresses at the paper's end), and an unmarked unit is searched
 * between its marked neighbours, so the addresses' marks alone took 2610.21037's date out of its search
 */
/** a block's text as TeX reads its tokens, for comparing two: no comment, a blank line a paragraph's end, any other run of white
 *  space one space, none at either end */
const asTokens = (t: string) =>
  t
    .replace(/(?<!\\)%[^\n]*(?:\n[ \t]*)?/g, '')
    .replace(/[ \t]*\n[ \t]*\n\s*/g, '\u2029')
    .replace(/[ \t\n]+/g, ' ')
    .trim()
export function frontMarks(units: readonly SourceUnit<WalkFile>[]): (u: SourceUnit<WalkFile>) => UnitMark {
  const id = new Map(units.map((u, i) => [u, i]))
  const front = units.filter(
    (u) =>
      (inAuthorBlock(u) || (u.front && u.kind !== 'heading')) &&
      !u.held &&
      (!u.stored || (u.once && inAuthorBlock(u))) &&
      !inMath(u),
  )
  // (what a class compares is a command's whole argument: an author block's unit by its block's text, which two commands share
  // where they are equal — revtex's two equal \\affiliation{…}, set once —, never two rows of one block, which the class sets
  // each where it stands: 1706.03762v7's three "Google Brain" rows of one \\author; a note by its own text)
  // (a block's text as TeX reads it: a comment none, a space's run one space, a blank line a paragraph's end — two equal
  // \\affiliation{…} that differ in their lines' breaks are one to REVTeX)
  const keyOf = (u: SourceUnit<WalkFile>) =>
    BLOCK_OF.has(u) ? `b:${asTokens(BLOCK_OF.get(u)!.text)}` : `u:${sourceText(u)}`
  const seen = new Map<string, Set<object>>()
  for (const u of front) {
    const k = keyOf(u),
      owners = seen.get(k) ?? seen.set(k, new Set()).get(k)!
    owners.add(BLOCK_OF.get(u) ?? u)
  }
  const marked = new Set(front.filter((u) => seen.get(keyOf(u))!.size === 1))
  return (u) =>
    marked.has(u) ? { start: `${START_LEAD}\\axtmark{${id.get(u)}s}`, end: `\\axtend{${id.get(u)}e}` } : null
}
/** A translated line of names or places goes into \\axtwide (FIT_DEF), all of it — its marks, a \\IEEEauthorrefmark
 *  after the last name — inside the braces that hold it: in a box that does not wrap (a table's c column, where
 *  article and IEEEtran set their author blocks) a line the translation made wider than the page is set as a paragraph
 *  of the line's width instead (2608.06701: Japanese names ran 126 pt past the page). Not one that breaks its own lines
 *  or holds a note: \\axtwide sets its argument twice to measure it, and a \\thanks set twice is kept twice; nor one
 *  that holds \\and, which in article ends the table the names are set in, and cannot be set inside a box; nor any
 *  other row's end of a table's (authblk's \\authorcr: 2608.03994's authors, an \\author{\\authorcr …} in a box,
 *  stopped TeX at \\maketitle with a hundred "Missing } inserted") */
const AUTHOR_WIDE: UnitMark = { start: '\\axtwide{', end: '}', whole: true }
/** the breaks of a line or a row and the notes a wide unit cannot hold: latex.ltx's \\\\, \\newline, \\linebreak, \\thanks,
 *  \\footnote, \\footnotemark, \\tabularnewline; TeX's \\par, \\cr, \\crcr; article.cls's \\and, authblk.sty's \\authorcr; the
 *  conference styles' author separators \\And and \\AND (neurips_2026.sty's, iclr2026_conference.sty's, acl.sty's \\def) */
const fitsWide = (u: SourceUnit<WalkFile>) =>
  !u.pieces.some(
    (p) =>
      p.t === 'nested' ||
      (p.t === 'ph' &&
        /\\(?:\\|newline|linebreak|par|thanks|footnote|footnotemark|and|And|AND|authorcr|cr|crcr|tabularnewline)(?![A-Za-z@])|^\\\\/.test(
          p.src ?? '',
        )),
  )

/** Goes before \\begin{document} of the original's own compile: the log then says which font families the document set
 *  for its roles, however it set them (its class, a package, a conference style) */
export const FONT_PROBE =
  '\\AtEndDocument{\\typeout{AXT-FONTS rm=\\rmdefault;sf=\\sfdefault;tt=\\ttdefault;body=\\familydefault;}}\n'
/** The TeX log of a compile's last pass. The browser's compiler (parked/tex-page/poc-site/tex.js) joins each step's log with its terminal
 *  output — `$ <command>`, then `LOG:` … `==` `STDOUT:` — and the terminal output repeats the errors; the last TeX step's
 *  log is taken, as the one that made the PDF, whatever the earlier passes' logs hold (BusyTeX's pipeline empties them
 *  as it runs). bibtex, biber, makeindex, xdvipdfmx and dvipdfmx (latex's driver) are no TeX passes. A native compile's .log is
 *  the last pass's already. Every reader of a compile's log lines takes it (compile/tex.ts readLines, the guard's, the
 *  instrument's): read whole, the echo invents a forced break before a
 *  pass's first unit */
export const lastTexLog = (log: string | null | undefined): string => {
  if (!(log ?? '').includes('\n==\nSTDOUT:')) return log ?? ''
  const steps = [...log!.matchAll(/^\$ (\S+)[^\n]*\n[\s\S]*?^LOG:\n([\s\S]*?)\n==\nSTDOUT:/gm)]
  // (TeX Live's programs that are no TeX pass: bibtex, biber, makeindex, xdvipdfmx, dvipdfmx)
  return steps.filter((m) => !/^(?:bibtex|biber|makeindex|x?dvipdfmx)/.test(m[1]!)).at(-1)?.[2] ?? ''
}
/** the roles' families from a log written with FONT_PROBE, or null */
export function readFontProbe(log: string): FontProbe | null {
  const m = /AXT-FONTS rm=([^;]*);sf=([^;]*);tt=([^;]*);body=([^;]*);/.exec(log.replace(/\n/g, ''))
  return m ? { rm: m[1]!, sf: m[2]!, tt: m[3]!, body: m[4]! } : null
}
// the URW base-35 families by their NFSS names, and the OpenType fonts TeX Gyre made of them (the same designs and
// metrics), by file name: XeTeX finds a font by name through fontconfig, which the browser's TeX does not have, and by
// file name through its own file search. Computer Modern needs nothing: fontspec's default, Latin Modern, is its
// OpenType form
// (NFSS names of the same designs from other packages too: newtx and txfonts for Times, mathpazo and newpx for
// Palatino)
const GYRE: [RegExp, string][] = [
  [/^(ptm|qtm|ntx|txr|Tempora)/, 'texgyretermes'],
  [/^(phv|qhv|txss)/, 'texgyreheros'],
  [/^(pcr|qcr|txtt)/, 'texgyrecursor'],
  [/^(ppl|qpl|npx|zpl)/, 'texgyrepagella'],
  [/^(pbk|qbk)/, 'texgyrebonum'],
  [/^(pnc|qcs)/, 'texgyreschola'],
  [/^(pag|qag)/, 'texgyreadventor'],
]
const GYRE_FACES =
  '[Extension=.otf,UprightFont=*-regular,BoldFont=*-bold,ItalicFont=*-italic,BoldItalicFont=*-bolditalic]'
/** Goes after xeCJK (which loads fontspec, whose default face is Latin Modern): each role back in the document's own
 *  face where it has an OpenType form, so widths, line breaks and pages stay the original's */
export function latinFontsFor(probe: FontProbe | null | undefined): string {
  if (!probe) return ''
  const face = (f: unknown) => GYRE.find(([re]) => re.test(String(f)))?.[1]
  const out: string[] = []
  if (face(probe.rm)) out.push(`\\setmainfont{${face(probe.rm)}}${GYRE_FACES}`)
  if (face(probe.sf)) out.push(`\\setsansfont{${face(probe.sf)}}${GYRE_FACES}`)
  if (face(probe.tt)) out.push(`\\setmonofont{${face(probe.tt)}}${GYRE_FACES}`)
  return out.length ? `${out.join('\n')}\n` : ''
}

/** pdfTeX-only primitives that arXiv sources use outside any \\ifpdf, made harmless under XeTeX. Goes first in the main file */
export const XETEX_SHIM = `${[
  '\\ifdefined\\pdfoutput\\else\\newcount\\pdfoutput\\fi',
  '\\ifdefined\\pdfminorversion\\else\\newcount\\pdfminorversion\\fi',
  '\\ifdefined\\pdfcompresslevel\\else\\newcount\\pdfcompresslevel\\fi',
  '\\ifdefined\\pdfobjcompresslevel\\else\\newcount\\pdfobjcompresslevel\\fi',
  '\\ifdefined\\pdfsuppresswarningpagegroup\\else\\newcount\\pdfsuppresswarningpagegroup\\fi',
  '\\ifdefined\\pdfinfo\\else\\long\\def\\pdfinfo#1{}\\fi',
  '\\ifdefined\\pdfglyphtounicode\\else\\def\\pdfglyphtounicode#1#2{}\\fi',
  '\\ifdefined\\pdfgentounicode\\else\\newcount\\pdfgentounicode\\fi',
].join('\n')}\n`

// ---------------------------------------------------------------- engine adaptation: rules for known incompatibilities
/** Before \documentclass under XeTeX: what pdfTeX papers use that XeLaTeX lacks, and the engine guard of some templates */
export const XETEX_SHIM_R1 = `${[
  '\\providecommand\\DeclareUnicodeCharacter[2]{}', // inputenc's, not loaded under XeLaTeX
  '\\RequirePackage{iftex}\\let\\RequirePDFTeX\\relax', // a template's "pdfTeX only" guard (AAAI 2027)
].join('\n')}\n`
/** Under XeTeX: a pdftex driver option names the wrong backend for hyperref, graphicx, color */
export function stripPdftexOption(text: string): string {
  return text.replace(
    /\\(documentclass|usepackage|RequirePackage)\s*\[([^\]]*)\]/g,
    (m: string, cmd: string, opts: string) => {
      const kept = opts.split(',').filter((o) => o.trim() !== 'pdftex')
      return kept.length === opts.split(',').length ? m : `\\${cmd}[${kept.join(',')}]`
    },
  )
}
/** Before \begin{document}, any engine: a template's "package X is forbidden" errors become warnings */
export const FORBIDDEN_TO_WARNING = `${[
  '\\makeatletter',
  '\\let\\axt@PackageError\\PackageError',
  '\\long\\def\\PackageError#1#2#3{\\in@{forbid}{#2}\\ifin@\\PackageWarning{#1}{#2}\\else\\in@{must not use}{#2}\\ifin@\\PackageWarning{#1}{#2}\\else\\axt@PackageError{#1}{#2}{#3}\\fi\\fi}',
  '\\makeatother',
].join('\n')}\n`
