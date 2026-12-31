// The layout marks of the marked original: where on the page TeX
// sets each placeholder of a unit, each footnote call, each table cell and each heading, as named destinations beside
// the unit marks MARK_DEF already writes; and the marks file, what the instrument reads from the marked original (its
// marks, its line counts, its words), kept so that a new layout is made from it with no compile.
//
// The marks are TeX put into every paper's original, and a mark that moves a line moves the readings the typesetting
// rule takes from it. So each is written to move nothing: a mark before a placeholder is set against the word before
// it, the space and tie after that word put back (cite.sty's \unskip and its penalty test see them as before); none is
// set in a contents list, a list of figures or the output routine's running heads (the gate); none goes after a paper's
// macro or a footnote's call, which may look at what follows, nor after a control word, whose following spaces TeX
// skips; each is kept, robust, through a class's \protected@edef of the text it stands in, and none is written to a file
// LaTeX writes (its \protected@write takes them out: GATED_MARKS) or a PDF string, so that the aux, the lists and the
// bookmarks hold of them what they held with no mark, but a babel name's (NAMES_TEX), which writes itself into the lists
// and the running heads it is copied into, and sets nothing there. The native cases (lab/pdf/spikes/
// layout-marks-cases.mjs) hold every text item of the page in place; what a line the marks move could cost on arXiv's
// page (a unit not located, or drawn otherwise) is counted by the prepare's corpus gates (lab/pdf/README.md).
import {
  BACKREF_LIST,
  calledAt,
  firstWordPiece,
  forcedBreak,
  frontMarks,
  identifierSource,
  lastTexLog,
  markUnits,
  NO_ARG_COMMANDS,
  opensIf,
  ownReading,
  soulOpen,
  START_LEAD,
  tailPiece,
  writtenSource,
} from '../source/latex-front.ts'
import { textless } from '../source/arg-roles.ts'
import { symbolText } from '../source/text-symbols.ts'
import { INK_FREE_LEAD, prefixWord } from '../source/tex-kernel.ts'
import { DISPLAY, plainTranslated } from '../instrument/mt.ts'
import { NAME_ENGLISH, NAME_KEYS } from './names.ts'
import { fillOfColour } from './colour.ts'
import { spellOf, WANT } from '../own/stream.ts'
import type { PhPiece, SourcePiece, SourceUnit, TextPiece, UnitMark } from '../source/latex-front.ts'
import type { Follow, Head, Split } from '../own/stream.ts'
import type { NameKey } from './names.ts'

// ---------------------------------------------------------------- the types of what the marking reads and makes
/** the walk's units (latex-front.ts), of a file or of none (a macro body's expansion), and their pieces */
type Unit = SourceUnit<string | null>
type Piece = SourcePiece<string | null>
/** a piece as the classes read it: its kind, its source (a nested unit's call has none) and a call's source before its note */
export type PieceLike = { t: string; src?: string | undefined; pre?: string | undefined }
/** a mark's class (classOf): one of MARK_CLASSES */
export type MarkClass = (typeof MARK_CLASSES)[number]
/** what TeX answered to the mark probe (readMarkProbe): per command, a code a follower (FOLLOWERS); per look-ahead pair
 *  (aheadKey), one code */
export type Switches = Record<string, string>
/** the paper's macros that read nothing past their arguments, by name: their arity (completeCalled) */
export type Complete = Record<string, number>
/** those macros as the marking takes them: the marks file's object, a map, or the front end's pairs (completeMacros) */
export type CompleteGiven = Complete | ReadonlyMap<string, number> | readonly (readonly [name: string, arity: number])[]
/** a sample of the probe's punctuation section (probeSamples): a command's source TeX can set in a box, whether it is a
 *  footnote's call, and for a paper's complete macro (`own`) the placeholder its call is glued to */
export type CommandSample = {
  command: string
  src: string
  call: boolean
  own?: true
  /** a front unit's piece between its texts, asked as it stands (betweenOf): its command `front <src>` (frontKey) */
  front?: true
  glued?: string
  ahead?: undefined
}
/** a look-ahead pair's sample (aheadSamples): a paper's macro, the white space after it and the placeholder it precedes */
export type AheadSample = {
  key: string
  src: string
  gap: '' | ' '
  follows: string
  math: boolean
  /** the lead the unit's marks carry (ROBUST_LEAD for a front unit's, '' else): the probe sets the marks with it, as the
   *  marked original writes them, so that TeX's answer is about the token list the unit carries */
  lead: string
  ahead: true
  own?: undefined
  /** a pair's tail argument's sample (tailSamples): the call as the paper writes it (`src`) is `before`, the tail's braces
   *  round `inner`, then `after` */
  tail?: { before: string; inner: string; after: string }
}
/** a sample of the mark probe */
export type ProbeSample = CommandSample | AheadSample
/** a row of a probe's log (readProbe) */
export type ProbeRow = { tag: string; fields: string[] }
/** the ink section's answers (readInkAnswers) */
export type InkAnswers = {
  inkless: string[]
  texts: [source: string, text: string][]
  decorated: [source: string, text: string][]
  apart: string[]
}
/** layoutMarking's options */
export type MarkingOptions = {
  switches?: Switches | null
  inkless?: readonly string[] | null
  complete?: CompleteGiven | null
  apart?: readonly string[] | null
  /** the pieces' sources TeX's display probe said open no display (readDisplayProbe): the only pieces the carrier may stand
   *  before (CARRY_TEX); every other piece first after a display keeps \\axtpma's mark */
  quiet?: readonly string[] | null
}
/** the units with their layout marks, and each unit's mark for patch (of a unit or its copy) */
export type Marking = { units: Unit[]; mark: (u: Unit) => UnitMark }

// ---------------------------------------------------------------- the classes
/** every class, in this order: the marks' own vocabulary */
export const MARK_CLASSES = Object.freeze([
  'math',
  'display',
  'cite',
  'ref',
  'eqref',
  'code',
  'url',
  'footnote',
  'macro',
  'number',
] as const)
/** the classes the run marks when asked: the global default, every class. The paper's own switch
 *  (layoutMarking's `switches`, what TeX answers to the mark probe) takes marks off a command's placeholders where TeX
 *  says they would change what follows them */
export const LAYOUT_CLASSES: readonly MarkClass[] = Object.freeze([...MARK_CLASSES])

/** control words whose placeholder sets no ink, besides the declarations latex-front reads as taking no argument: latex.ltx's
 *  \label, \index, the phantoms, \hspace, \vspace and \nobreakspace, a class's \footnotesize and \normalsize (size10.clo's),
 *  TeX's \hskip, \vskip and \kern, xspace.sty's \xspace, color.sty's \color */
const INVISIBLE_WORDS = [
  'label',
  'index',
  'xspace',
  'phantom',
  'hphantom',
  'vphantom',
  'hspace',
  'vspace',
  'hskip',
  'vskip',
  'kern',
  'color',
  'nobreakspace',
  'footnotesize',
  'normalsize',
]
/** a placeholder whose rendering is never ink: matched on its leading control sequence — a tie, a forced break `\\`, one of
 *  TeX's and LaTeX's own that set no ink and read nothing after them (source/tex-kernel.ts: a space or kern, an italic
 *  correction, a discretionary hyphen, `\@`, a penalty, `\relax`…; none gets a mark, which would move a line), or a control
 *  word of the lists, followed by no letter */
export const INVISIBLE = new RegExp(
  String.raw`^(?:~|\\\\|${INK_FREE_LEAD}|\\(?:${[...NO_ARG_COMMANDS, ...INVISIBLE_WORDS].join('|')})(?![A-Za-z@]))`,
)
/** a character the scanner keeps as structure, with no ink of its own: an alignment's tab in a table it does not read as
 *  one (aastex's deluxetable between \\startdata and \\enddata), a stray brace, a parameter, a script mark */
const STRUCTURE = /^[&#^_{}]$/
const MATH = /^(?:\$(?!\$)|\\\(|\\ensuremath(?![A-Za-z@]))/
const CITE = /^\\(?:[cC]ite[A-Za-z]*|(?:paren|text|auto)cites?)(?![A-Za-z@])/
const EQREF = /^\\eqref(?![A-Za-z@])/
const REF = /^\\(?:ref|autoref|[cC]ref|pageref|nameref)(?![A-Za-z@])/
const CODE = /^\\(?:texttt|verb|lstinline)(?![A-Za-z@])/
const URL = /^\\(?:url|href)(?![A-Za-z@])/
/** a number a bibliography entry keeps as the original's ink (source/latex-front.ts keepNumbers): text of a digit and no letter, or
 *  a DOI written out, letters and all; none of TeX's special characters — no command, so it reads nothing after it and both its
 *  marks go */
const NUMBER = /^(?:[^\s\p{L}\\{}$%#&^_~]*\d[^\s\p{L}\\{}$%#&^_~]*|10\.\d{4,9}\/[^\s\\{}$%#&^_~]+)$/u
/** an identifier the front end keeps (source/latex-front.ts identifierSource: `llm\_equal\_human`, `\{root\_question\}`): TeX sets
 *  its characters as written, as a code mark's, its class `code`, both its marks. As a paper's macro (`macro`) it had its opening
 *  mark alone, its end told by the text after it, and where a forced break or another element followed it (2608.25210v2 p3's
 *  and 2610.22195v1's prompts) its glyphs were read as the unit's text, the unit left unlocated */
const identifierPiece = identifierSource
/** an opening mark of ours as the layout marking writes it: its unit and piece */
const OPENING_MARK = /\\axt(?:pm[amd]?|hpk)\{[pn](\d+)\.(\d+)a\}$/
/** a footnote's call: \footnotemark, and a \footnote whose note the scanner made no unit of (fewer than two letters: a
 *  number, a link) — a call all the same, which the layer places by its mark */
const FOOTNOTE_MARK = /^\\footnote(?:mark)?(?![A-Za-z@])/

/** whether a piece is the list backref sets after a bibliography entry (source/latex-front.ts BACKREF_LIST): no source of its own,
 *  its marks LAYOUT_TEX's around the list (layoutMarking's `\\axtbrname`), never a sample of the probe's */
export const backrefPiece = (p: PieceLike | null | undefined): boolean => p?.t === 'ph' && p.src === BACKREF_LIST
/** a piece's class, or null where it is not marked (text, a group's open or close, an invisible placeholder) */
/** \\rule's call: what TeX's ink section measures, not the role table (a strut, \\rule{0pt}{2ex}, none; a bar, ink) */
export const RULE = /^\s*\\rule\b/
/** whether a source is one the marking reads by its spelling as setting no ink: one of TeX's and LaTeX's own that set none or a
 *  control word of the lists (INVISIBLE), or one the role table proves can set no letters (textless) but \\rule, which TeX is
 *  asked about */
export const spelledNoInk = (src: string | undefined): boolean =>
  INVISIBLE.test(src ?? '') || (textless(src ?? '') && !RULE.test(src ?? ''))
/**
 * Whether a placeholder is a call of a command the paper itself defines (the source reader's statement, ownReading) whose
 * spelling the marking would read as setting no ink (spelledNoInk): `\\renewcommand{\\footnotesize}{\\textsection}`, a class's
 * `\\def\\newblock{\\textbullet\\ }` inside its bibliography's definition. Its spelling says nothing of what the paper's
 * definition sets: it is the paper's macro (classOf `macro`), asked of TeX (inkSamples, and where the document uses it); with
 * TeX's answer of no ink it gets no mark and is stated empty, as the spelling read it; with ink, it is marked and its ink found;
 * with no answer (past INK_BUDGET), an inked class whose ink is found by its points or not at all, its unit then the original's.
 * Whether it reads what follows it is its definition's (LOOKS_AHEAD). Never a forced break or a structure character, which
 * classOf reads first (PDF-READER §18.122)
 */
export const ownNoInk = (p: PieceLike | null | undefined): boolean =>
  ownReading(p) !== undefined && spelledNoInk(p!.src)
export function classOf(piece: PieceLike | null | undefined): MarkClass | null {
  if (piece?.t === 'nested') return 'footnote'
  if (piece?.t !== 'ph') return null
  // (a pair's tail argument: a paper's macro's argument, set by its body as the paper's macro sets it (its marks inside its
  // braces, on TeX's answer alone: tailSamples, layoutMarking), no command of its own that reads ahead (LOOKS_AHEAD) or that the
  // probe asks about (inkSamples, betweenOf))
  if (tailPiece(piece)) return 'macro'
  const src = piece.src ?? ''
  // (a forced break sets no ink, and a mark there would move a line: as the source reader states it (forcedBreak, `\\\\` and a
  // paper's row-ending macro inside a grid cell, §18.75), among what INVISIBLE reads)
  if (forcedBreak(piece) || STRUCTURE.test(src)) return null
  // (a name of these lists the paper itself defines is read by its definition, not by its spelling: the paper's macro, which TeX
  // is asked about (inkSamples), stated empty where it answers no ink and marked where it answers ink (ownNoInk, §18.122))
  if (ownNoInk(piece)) return 'macro'
  if (INVISIBLE.test(src)) return null
  // a placeholder that can set no letters is no text rendering: never ink, never LOST — one of the commands the role
  // table proves so (source/arg-roles.ts textless: rules, space, a length's or a counter's setting, a definition, a register's
  // assignment; a strut's \\rule{0pt}{2.2ex}, \\specialrule{1pt}{-1pt}{0pt}, \\addlinespace[2pt]), its arguments all there.
  // Not \\centerline, \\uppercase, \\noalign{\\hbox{…}} or a number printer. Read with no paper, by the kernel's forms and
  // those written out: a table's rule stays the page's own vector ink. Not \\rule either, which a box holds and TeX is
  // asked about (the ink section): a strut sets none, but a bar in a line (a legend's square) is ink that moves with it
  if (textless(src) && !RULE.test(src)) return null
  if (DISPLAY.test(src)) return 'display'
  if (MATH.test(src)) return 'math'
  if (CITE.test(src)) return 'cite'
  if (EQREF.test(src)) return 'eqref'
  if (REF.test(src)) return 'ref'
  if (CODE.test(src) || identifierPiece(src)) return 'code'
  if (URL.test(src)) return 'url'
  if (FOOTNOTE_MARK.test(src)) return 'footnote'
  if (NUMBER.test(src)) return 'number'
  return 'macro'
}

// ---------------------------------------------------------------- the paper's own switch: TeX asked
/** what the mark probe sets after a placeholder: the six marks of punctuation a package may look for and set first
 *  (biblatex scans for all six; natmove, cite.sty and REVTeX for the first four), a word after a space, and for a
 *  footnote's call a second call; for a paper's complete macro whose probed call is glued to a placeholder (probeSamples'
 *  `glued`), that placeholder in the last's place, else nothing there (0, as every other sample's) */
export const FOLLOWERS = Object.freeze(['.', ',', ';', ':', '!', '?', 'word', 'call'])
const PUNCT = '.,;:!?'
/** the punctuation marks a package may set before a citation's or a call's own ink, moved from after it (cite.sty's
 *  \\CiteMoveChars, natmove's, fnpct's): those the probe asks about (TeX answers 3 for those it moves, layoutMarking), a piece's
 *  closing mark after one of them holding it first (followsOf `moved`); a set of its characters, which the first character of a
 *  text of none is not */
const MOVED: ReadonlySet<string | undefined> = new Set(PUNCT)
/** the classes whose commands the probe asks about: a package may look past their closing brace (a paper's macro has its
 *  opening mark alone (LOOKS_AHEAD), but one that reads nothing past its arguments, which the probe asks about too) */
const ASKED: ReadonlySet<string | null> = new Set([
  'cite',
  'ref',
  'eqref',
  'url',
  'footnote',
] satisfies readonly MarkClass[])
/** the commands asked about at most, a paper; and of the paper's macros that read nothing past their arguments, apart (a
 *  paper may set its every number by one: 2610.21098 calls 316), each source at most COMPLETE_SRC_MAX long. Counts of
 *  commands: COMPLETE_PROBE_MAX is past that paper's 316, PROBE_MAX is unmeasured */
export const PROBE_MAX = 16,
  COMPLETE_PROBE_MAX = 512
/** a probed macro's source, and the placeholder's after it, at most, UTF-16 code units (the look-ahead pair's key holds
 *  each within it); unmeasured */
const COMPLETE_SRC_MAX = 200
/** the pairs of a paper's macro and the placeholder right after it the probe asks about at most, a paper (aheadSamples): a
 *  count of pairs (PDF-READER §19.7); unmeasured */
export const AHEAD_PROBE_MAX = 128
/** the classes of a placeholder after a paper's macro the probe asks about (aheadSamples): those the ownership cannot find
 *  with no mark of their own (a display is set in no box of a line). A paper's macro among them: one is found by the text TeX
 *  sets for it only where it sets text, and one that sets ink and no text (`\\includegraphics` in a macro: 2611.18114v1's
 *  `\\afficon` after `\\textsuperscript{3}`, its logo's paths split between the line's text and no one) has nothing to be found
 *  by; TeX's answer says whether its marks may stand there. A text symbol reads nothing and is found by its character (pairOf's
 *  READS_NOTHING, aheadSamples) */
const AHEAD_FOLLOWS: ReadonlySet<string | null> = new Set([
  'macro',
  'math',
  'cite',
  'ref',
  'eqref',
  'code',
  'url',
  'footnote',
  'number',
])
/** the white space between two pieces, as TeX reads it in a line: one space (any run of spaces, tabs and one line's end), or
 *  none; null for anything else (a blank line, a paragraph's end, a character) */
const gapOf = (s: string): '' | ' ' | null => (s === '' ? '' : /^[ \t]*(?:\r?\n)?[ \t]*$/.test(s) ? ' ' : null)
/** the key of TeX's answer for a paper's macro and the placeholder it precedes (aheadSamples): the marks' lead (none for a
 *  body unit's, whose keys are as before; a front unit's `\\protect`, another question), the two sources and the white
 *  space between, joined by `#`, which neither holds (`fit`); never a control word, so no command's answer is one */
export const aheadKey = (src: string, gap: string, follows: string, lead = ''): string =>
  `${lead}${src}#${gap}#${follows}`
/** the complete macros as a map, name → arity, from the front end's pairs or the marking's object */
const completeMap = (c: CompleteGiven | null | undefined): ReadonlyMap<string, number> =>
  c instanceof Map ? c : new Map(Array.isArray(c) ? c : Object.entries(c ?? {}))
/** a piece's leading command: \cite of \cite[p.~3]{a}, \footnote of a call; null for none */
/** the units in the order the probe's samples are taken: a bibliography's entries (source/latex-front.ts bibliography: kinds
 *  `reference` and `refnames`) after every other unit, wherever they stand, so that the body's samples are the ones they were
 *  before entries were units, and an entry's takes what room the caps leave. A macro a .bbl defines (\\providecommand{\\doi}),
 *  unknown to the probe's preamble, is no answer there (an error), never a wrong one */
const BIB = (u: Unit | undefined): boolean => u?.kind === 'reference' || u?.kind === 'refnames'
const sampleOrder = (units: readonly Unit[]): readonly Unit[] =>
  units.some(BIB) ? [...units.filter((u) => !BIB(u)), ...units.filter(BIB)] : units
export const commandOf = (p: PieceLike | null | undefined): string | null =>
  (p?.t === 'nested'
    ? /^\\[A-Za-z@]+/.exec(p.pre ?? '')?.[0]
    : p?.t === 'ph'
      ? /^\\[A-Za-z@]+/.exec(p.src ?? '')?.[0]
      : null) ?? null
/**
 * The mark probe's samples: each command of the asked classes the paper writes, once, by the first piece of it TeX can
 * set in a box (no parameter sign, no \verb, no comment but one that ends inside a note's call: commentsEnd): a placeholder's own
 * source (a citation of the keys the paper cites), or a call with a note of its own words; and each of the paper's macros that read nothing past their arguments
 * (`complete`: source/latex-front.ts completeMacros), by its first call that holds them (completeCall), at most COMPLETE_PROBE_MAX:
 * what follows such a call may still be looked at by what its body sets (a citation under cite's superscripts, a footnote
 * under fnpct, a kern after its last letter), and only TeX's answer says a closing mark there moves nothing. The asked
 * classes' first, then the paper's own (`own`), which markProbeTex asks about last. None of these, nor a call's glued follower
 * or a front piece, whose leading macro's meaning opens a conditional it does not close (opensIf), as no section asks one
 */
export function probeSamples(units: readonly Unit[], complete: CompleteGiven | null = null): ProbeSample[] {
  const seen = new Map<string, CommandSample>(),
    own = new Map<string, CommandSample>(),
    closed = completeMap(complete)
  for (const u of sampleOrder(units))
    for (const [k, p] of u.pieces.entries()) {
      const cmd = commandOf(p),
        cls = classOf(p)
      // (none whose meaning opens a conditional it does not close, opensIf: set in a box, it would skip every sample after it)
      if (!cmd || opensIf(p)) continue
      if (ASKED.has(cls)) {
        if (seen.has(cmd) || seen.size >= PROBE_MAX) continue
        const src = p.t === 'nested' ? `${p.pre}A note.${p.post}` : p.src!
        if (probeFit(src) || (cls === 'footnote' && commentsEnd(src)))
          seen.set(cmd, { command: cmd, src, call: cls === 'footnote' })
      } else if (
        cls === 'macro' &&
        !own.has(cmd) &&
        own.size < COMPLETE_PROBE_MAX &&
        completeCall(p, closed) &&
        probeFit(p.src) &&
        p.src!.length <= COMPLETE_SRC_MAX
      ) {
        // (the placeholder its call is glued to, where one stands right after it: `\\share{}\\%`, asked as its `call` follower)
        // (a percent or hash sign only escaped, as a text symbol writes it: `\\%`, an odd number of backslashes before it)
        const next = u.pieces[k + 1],
          glued =
            next?.t === 'ph' &&
            typeof next.src === 'string' &&
            !opensIf(next) &&
            probeFit(next.src.replace(/(?<!\\)((?:\\\\)*)\\[%#]/g, '$1')) &&
            next.src.length <= COMPLETE_SRC_MAX
              ? next.src
              : null
        own.set(cmd, { command: cmd, src: p.src!, call: false, own: true, ...(glued ? { glued } : {}) })
      }
    }
  // (each front unit's piece between its texts of the paper's macros' class, a name's mark, as it stands, once, at most
  // FRONT_PROBE_MAX: its closing mark before the next name's text is TeX's answer for that call alone, layoutMarking's `between`)
  const fronts = new Map<string, CommandSample>(),
    isFront = frontMarks(units as Parameters<typeof frontMarks>[0])
  for (const u of units)
    for (const k of betweenOf(u, !!isFront(u as Parameters<typeof isFront>[0]))) {
      const p = u.pieces[k]!
      if (p.t !== 'ph' || classOf(p) !== 'macro' || opensIf(p) || !probeFit(p.src) || p.src!.length > COMPLETE_SRC_MAX)
        continue
      const key = frontKey(p.src!)
      if (!fronts.has(key) && fronts.size < FRONT_PROBE_MAX)
        fronts.set(key, { command: key, src: p.src!, call: false, own: true, front: true })
    }
  return [...seen.values(), ...own.values(), ...fronts.values(), ...aheadSamples(units), ...tailSamples(units)]
}
/** the key of a front piece's answer in the probe's switches: its source as it stands, a key no command's name can be */
export const frontKey = (src: string): string => `front ${src}`
/** at most this many front pieces a paper's probe asks about (probeSamples' `front`): twice the most a paper of the lab's corpus
 *  asks, measured over its 245 papers (2608.15334v1's 31; 147 samples in 38 papers) */
export const FRONT_PROBE_MAX = 64
/** the pieces between a front unit's texts that set ink (BETWEEN_TEXTS), by index: after its first text of letters and before
 *  its last (layoutMarking's `between`, probeSamples' `front`) */
function betweenOf(u: Unit, isFront: boolean): number[] {
  if (!isFront) return []
  const lettered = (q: Piece) => q.t === 'text' && /\p{L}/u.test(q.s)
  const first = u.pieces.findIndex(lettered),
    last = u.pieces.findLastIndex(lettered),
    out: number[] = []
  for (let k = first + 1; first >= 0 && k < last; k++)
    if (BETWEEN_TEXTS(u.pieces[k]!) && !tailPiece(u.pieces[k])) out.push(k)
  return out
}
/** a source the probe sets in a box at most, in code units (probeFit) */
export const PROBE_SRC_MAX = 400
/** a source the probe sets in a box: no comment or parameter sign, no \verb, at most PROBE_SRC_MAX code units */
const probeFit = (src: string | undefined): boolean =>
  typeof src === 'string' && !/[%#]|\\(?:verb|lstinline)(?![A-Za-z@])/.test(src) && src.length <= PROBE_SRC_MAX
/** a note's call the probe sets in a box as the paper writes it, its comments in it (probeSamples): each ends inside the call, at
 *  its line's end, before a line that is not blank, and what TeX reads beside them the probe can set, its braces balanced. The
 *  source is asked byte for byte, never with its comments taken out, which would join a control word before one to the next
 *  line's letters. A `%` that ends no line of the call may be a character, and the call is not asked about. Notes alone: LaTeX
 *  sets a penalty before a note's number, where the word before it ends for TeX with or without a mark of ours. A citation glued
 *  to a word sets none, and its mark would let TeX break that word */
const commentsEnd = (src: string): boolean => {
  const read = src.replace(/(?<!\\)%.*\r?\n(?=[ \t]*\S)/g, '')
  return src.length <= PROBE_SRC_MAX && probeFit(read) && balanced(read)
}
/**
 * The look-ahead pairs' samples (`ahead`): each placeholder of the paper's own macros (classOf 'macro', not a text symbol)
 * followed, right after it or past white space alone, by a placeholder of AHEAD_FOLLOWS, paired with that placeholder, each
 * pair of sources (and the white space between) once, in the paper's order, at most AHEAD_PROBE_MAX, each source at most
 * COMPLETE_SRC_MAX long. Such a macro may look at what follows it (LOOKS_AHEAD: \\xspace, \\@ifnextchar), so the piece after it
 * gets no mark unless TeX says one there moves nothing; and that piece, unmarked, is LOST, its unit the original's
 * (2609.20976's \\snr, `\\ac{SNR}\\xspace`, before `$\\geq 50$`). Read from the units alone, whatever the paper's complete macros:
 * the samples are numbered by their own rows (aheadSection), the same for every reader of the probe's log. Asked last
 */
export function aheadSamples(units: readonly Unit[]): AheadSample[] {
  const out = new Map<string, AheadSample>()
  const front = frontMarks(units)
  for (const u of sampleOrder(units)) {
    const pieces = u.pieces ?? [],
      lead = front(u) ? ROBUST_LEAD : ''
    for (let q = 0; q < pieces.length; q++) {
      if (out.size >= AHEAD_PROBE_MAX) return [...out.values()]
      const pair = pairOf(pieces, q),
        next = pieces[q]!
      if (
        !pair ||
        opensIf(pair[0]) ||
        opensIf(next) ||
        !AHEAD_FOLLOWS.has(classOf(next)) ||
        READS_NOTHING(next) ||
        prefixWord(next.src) ||
        !probeFit(next.src) ||
        !next.src!.length ||
        next.src!.length > COMPLETE_SRC_MAX
      )
        continue
      const [m, gap] = pair,
        key = aheadKey(m.src, gap, next.src!, lead)
      if (!out.has(key))
        out.set(key, { key, src: m.src, gap, follows: next.src!, math: classOf(next) === 'math', lead, ahead: true })
    }
  }
  return [...out.values()]
}
/** the call a pair's tail argument at `k` of a unit's pieces belongs to (source/latex-front.ts tailGroups): its source as the
 *  paper writes it, from its opening to its last tail, the tail's place among its tails and the source before and after it
 *  there; null where a piece inside the pair is no text, placeholder or pair (a nested unit) */
function tailCall(
  pieces: readonly Piece[],
  k: number,
): { src: string; n: number; before: string; after: string } | null {
  let c = k - 1
  while (c >= 0 && tailPiece(pieces[c])) c--
  const close = pieces[c]
  if (close?.t !== 'close') return null
  const o = pieces.findLastIndex((q, j) => j < c && q.t === 'open' && q.id === close.id)
  if (o < 0) return null
  let z = k
  while (z + 1 < pieces.length && tailPiece(pieces[z + 1])) z++
  const srcOf = (q: Piece): string | null =>
    q.t === 'text' ? (q.src ?? q.s) : q.t === 'ph' || q.t === 'open' || q.t === 'close' ? (q.src ?? '') : null
  const parts = pieces.slice(o, z + 1).map(srcOf)
  if (parts.some((x) => x === null)) return null
  const at = k - o
  return {
    src: parts.join(''),
    n: k - c - 1,
    before: parts.slice(0, at).join(''),
    after: parts.slice(at + 1).join(''),
  }
}
/** the key of TeX's answer for a pair's tail argument (tailSamples): the marks' lead, the call and the tail's place among its
 *  tails; never a control word */
export const tailKey = (src: string, n: number, lead = ''): string => `${lead}${src}#tail${n}#`
/**
 * The pairs' tail arguments' samples (source/latex-front.ts tailGroups: `\authorname{Ann Lee}{1,2}`'s `{1,2}`): each call
 * with a tail, once per tail, in the paper's order, at most AHEAD_PROBE_MAX, each call a source the probe can set in a box
 * (probeFit). A tail is marked inside its braces only where TeX answers that those marks move nothing and that the tail sets
 * something (the call with it emptied is another box): a tail TeX never prints (hyperref's \texorpdfstring's PDF string, a
 * key) gets no mark because TeX says so. With the unit's lead, as aheadSamples. Asked after the look-ahead pairs, numbered on
 */
export function tailSamples(units: readonly Unit[]): AheadSample[] {
  const out = new Map<string, AheadSample>()
  const front = frontMarks(units)
  for (const u of sampleOrder(units)) {
    const pieces = u.pieces ?? [],
      lead = front(u) ? ROBUST_LEAD : ''
    for (let k = 0; k < pieces.length; k++) {
      if (out.size >= AHEAD_PROBE_MAX) return [...out.values()]
      if (!tailPiece(pieces[k])) continue
      const call = tailCall(pieces, k),
        tail = (pieces[k] as PhPiece).src
      if (!call || !probeFit(call.src)) continue
      const key = tailKey(call.src, call.n, lead)
      if (out.has(key)) continue
      out.set(key, {
        key,
        src: call.src,
        gap: '',
        follows: '',
        math: false,
        lead,
        ahead: true,
        tail: { before: call.before, inner: tail.slice(1, -1), after: call.after },
      })
    }
  }
  return [...out.values()]
}
/** the paper's macro the placeholder at `q` of a unit's pieces follows right after it, or past one text piece of white space
 *  alone (gapOf), and that white space: [the macro's piece, ' ' or '', its index], or null — none for a text symbol (READS_NOTHING), a
 *  prefix (\protect: it is the next piece's), a macro after a prefix (whose marks stand before the prefix), a source the probe
 *  cannot set in a box, or one the marks file would not hold as a pair's key (a control sequence first, within COMPLETE_SRC_MAX) */
function pairOf(pieces: readonly Piece[], q: number): [m: PhPiece, gap: '' | ' ', at: number] | null {
  const p = pieces[q]
  if (p?.t !== 'ph') return null
  const gapped = pieces[q - 1]?.t === 'text',
    at = gapped ? q - 2 : q - 1,
    m = pieces[at],
    gap = gapped ? gapOf(pieces[q - 1]!.s ?? '') : ''
  if (
    gap === null ||
    at < 0 ||
    m?.t !== 'ph' ||
    classOf(m) !== 'macro' ||
    READS_NOTHING(m) ||
    prefixWord(m.src) ||
    !probeFit(m.src) ||
    !/^\\./.test(m.src) ||
    m.src.length > COMPLETE_SRC_MAX
  )
    return null
  return prefixAt(pieces, at) < 0 ? [m, gap, at] : null
}
/** a tie, or white space TeX sets, at the end of a source: TeX skips the white space after a control word, and no other's (not a
 *  control symbol's, `\@ `; the `\\` before a word is one) */
const ENDS_SPACED = /(?:~|[ \t\r\n](?<!(?<!\\)(?:\\\\)*\\(?!@[ \t\r\n])[A-Za-z@]+[ \t\r\n]+))$/
/** the prefix (PREFIX_WORDS: \protect) the piece at `k` of a unit's pieces stands after, right after it or past the white space
 *  TeX skips after a control word (gapOf: never a blank line), by index, or -1: the pair is one command to TeX. Past white space
 *  only where the source before the prefix, read as TeX reads it (writtenSource: its comments out), ends in white space of its
 *  own (ENDS_SPACED): a mark glued to a word, or to its comma, lets TeX break it where the paper's did not */
function prefixAt(pieces: readonly Piece[], k: number): number {
  const gap = pieces[k - 1],
    at = gap?.t === 'text' && gapOf(gap.s) !== null ? k - 2 : k - 1,
    p = pieces[at]
  if (p?.t !== 'ph' || !prefixWord(p.src)) return -1
  return at === k - 1 || ENDS_SPACED.test(writtenSource({ pieces: pieces.slice(0, at) } as SourceUnit)) ? at : -1
}
// ---- the probe document: sections, each writing tagged rows
/** the TeX that writes one row: `LAYOUT-PROBE 1 <tag> <fields…>`, fields separated by spaces, each written by TeX (a
 *  macro's expansion) or given here; never a line the run reads as a reading (no `AXT-`). The marker is a fixed string, its
 *  `1` no number anyone raises: the probe's writer and its readers are one build, and a stored log is keyed by the compile
 *  that wrote it. A new section adds rows of a tag of its own, and changes no other's */
export const probeRow = (tag: string, ...fields: (string | number)[]): string =>
  `\\typeout{LAYOUT-PROBE 1 ${tag} ${fields.join(' ')}}`
/** the probe document's body, after \begin{document} of the font probe's compile (the paper's own preamble): its
 *  sections' TeX, each a self-contained group of tests that writes its own rows, in order */
export const probeTex = (sections: readonly string[]): string => `\\makeatletter${sections.join('\n')}\\makeatother\n`
/** every row a probe's log holds: { tag, fields }, in order. A row of a tag the caller does not know is the caller's to
 *  pass over */
export function readProbe(log: string | null | undefined): ProbeRow[] {
  const out: ProbeRow[] = []
  for (const m of (log ?? '').matchAll(/^LAYOUT-PROBE 1 ([a-z][a-z0-9-]*)((?: [^ \n]+)*) *$/gm))
    out.push({ tag: m[1]!, fields: m[2]!.trim().split(' ').filter(Boolean) })
  return out
}

/**
 * The punctuation section of the probe (`punct`). For each sample and
 * each follower, the sample set in a box after a word, as the paper sets it, then with `{}` between it and the follower
 * (does the command look at what follows?), with its two layout marks, with its opening mark alone, the boxes compared
 * by width, height, depth and their last node; for `call`, the call before a second one with an opening mark between
 * them or none. One row a sample, `punct <i> <a code a follower>`: 0 every mark as LAYOUT_TEX sets it, 1 no
 * closing mark, 2 no mark (for `call`: 0 a mark may stand between the two calls, 2 none may), 3 before a punctuation mark the
 * command looks at (the box with `{}` another), where the pair with a word after it is set the same with the opening mark before
 * the command and the closing mark after the mark (cite.sty's superscripts set `\\cite{x}.` as ".¹": both marks so, the mark
 * then its ink's first glyph, followsOf `moved`); before each box a row
 * `punct-at <i> <j> <box>`, so that an error TeX logs is that box's (readMarkProbe). Each
 * box is set into a register voided first, and says whether it closed where it was meant to (\ifinner at its last
 * statement): a box an error ended early is never the box before it, still in the register (else REVTeX's
 * citeautoscript would be answered every mark before `!`, `?` and a word). Every box starts from the
 * same state: the footnote counter as it was (a call's number of two digits is wider than one of one: 2608.27728), and
 * biblatex's citation trackers reset (a second citation of a key may be set short). Every box ends at a space,
 * where each package's lookahead stops (REVTeX's swap takes any token after the citation in a \csname); an empty
 * paragraph after each sample starts TeX's error count again. Writes nothing, ships out nothing
 */
export function punctuationSection(
  samples: readonly { src: string; call: boolean; glued?: string | undefined }[],
  from = 0,
): string {
  const box = (i: number, j: number, n: string, body: string) =>
    `${probeRow('punct-at', i, j, n)}\\global\\setbox\\axt@qbox\\box\\voidb@x\\gdef\\axt@qn{}\\axt@qreset${PROBE_LEVEL}\\setbox\\axt@qbox\\hbox{way ${body} \\unskip\\xdef\\axt@qn{\\the\\lastnodetype\\ifinner\\ifhmode/in\\fi\\fi}}\\axt@unwind\\xdef\\axt@q${n}{\\the\\wd\\axt@qbox/\\the\\ht\\axt@qbox/\\the\\dp\\axt@qbox/\\axt@qn}`
  const put = (d: number) => `\\xdef\\axt@qo{\\axt@qo${d}}`
  const tests = samples.map(({ src, call, glued }, n) => {
    const i = from + n,
      open = `\\axtpma{q${i}a}`,
      close = `\\axtpm{q${i}b}`
    // (before a punctuation mark the command moves, a ≠ b: the pair as the paper sets it with a word after (m), and with the
    // opening mark before the command and the closing one after the mark it moves (p): equal, both marks go so, 3)
    // (before a word, a ≠ b is the space TeX's tokenizer skips after a control word, which `{}` keeps: 4 where the box with the
    // opening mark is the call's own (a = d), its opening mark alone safe; else 2)
    const moved = (f: string) =>
      f === ' x'
        ? `\\ifx\\axt@qa\\axt@qd${put(4)}\\else${put(2)}\\fi`
        : `${box(i, PUNCT.indexOf(f), 'm', `${src}${f} x`)}${box(i, PUNCT.indexOf(f), 'p', `${open}${src}${f}${close} x`)}\\ifx\\axt@qm\\axt@qp${put(3)}\\else${put(2)}\\fi`
    const each = [...PUNCT, ' x']
      .map(
        (f, j) =>
          `\\begingroup${box(i, j, 'a', `${src}${f}`)}${box(i, j, 'b', `${src}{}${f}`)}${box(i, j, 'c', `${open}${src}${close}${f}`)}${box(i, j, 'd', `${open}${src}${f}`)}\\ifx\\axt@qa\\axt@qb\\endgroup\\ifx\\axt@qa\\axt@qd\\ifx\\axt@qa\\axt@qc${put(0)}\\else${put(1)}\\fi\\else${put(2)}\\fi\\else${moved(f)}\\endgroup\\fi`,
      )
      .join('')
    const again = call
      ? `\\begingroup${box(i, 7, 'a', `${src}${src}`)}${box(i, 7, 'e', `${src}\\axtpma{q${i}c}${src}`)}\\endgroup\\ifx\\axt@qa\\axt@qe${put(0)}\\else${put(2)}\\fi`
      : glued
        ? `\\begingroup${box(i, 7, 'a', `${src}${glued}`)}${box(i, 7, 'b', `${src}{}${glued}`)}${box(i, 7, 'c', `${open}${src}${close}${glued}`)}\\endgroup\\ifx\\axt@qa\\axt@qb\\ifx\\axt@qa\\axt@qc${put(0)}\\else${put(1)}\\fi\\else${put(2)}\\fi`
        : put(0)
    return `${each}${again}${probeRow('punct', i, '\\axt@qo')}\\gdef\\axt@qo{}\\noindent\\par`
  })
  return `${PROBE_UNWIND}\\begingroup\\newbox\\axt@qbox\\gdef\\axt@qo{}${PROBE_RESET}${tests.join('\n')}\\endgroup`
}
/** each box of the punctuation, ink and look-ahead sections ends where it began: the group level before it saved
 *  (PROBE_LEVEL), and after its `}` (PROBE_UNWIND) each group its sample left open closed — a \\begingroup's by \\endgroup, a
 *  group of braces' or a box's by \\egroup —, so that the box after it is set as the paper sets it. A sample TeX gives up on
 *  part way may leave its own groups open, and everything they hold in force for the rest of the probe: 2010.11929v2's
 *  `\\tikz\\fill[natural] (0,0) circle (.5ex);`, cut in two, asks about \\tikz alone, which opens a picture it never closes,
 *  sixteen groups in which pgf's \\selectfont selects \\nullfont, and every box after it was set with no character at all (its
 *  \\natexlab{a} and \\doi{…} read as setting no ink, their rows none, 8 of its entries English; a pair's boxes, all empty, as
 *  a mark that moves nothing). A box TeX still sets a character in \\nullfont in is no answer (TEX_ERROR). In a probe of no such
 *  sample it changes nothing: each box closes its own groups */
const PROBE_LEVEL = '\\xdef\\axt@level{\\the\\currentgrouplevel}'
const PROBE_UNWIND =
  '\\gdef\\axt@unwind{\\global\\let\\axt@unwound\\relax\\ifnum\\currentgrouplevel>\\axt@level\\relax\\ifnum\\currentgrouptype=14 \\global\\let\\axt@unwound\\axt@unwind\\endgroup\\else\\ifnum\\currentgrouptype<6 \\ifnum\\currentgrouptype>0 \\global\\let\\axt@unwound\\axt@unwind\\egroup\\fi\\fi\\fi\\fi\\axt@unwound}'
/** each box of the punctuation and look-ahead sections starts from the same state: the footnote counter as it was, biblatex's
 *  citation trackers reset (punctuationSection) */
const PROBE_RESET =
  '\\edef\\axt@qfn{\\ifdefined\\c@footnote\\the\\c@footnote\\else0\\fi}\\def\\axt@qreset{\\ifdefined\\c@footnote\\global\\c@footnote=\\axt@qfn\\relax\\fi\\ifdefined\\citereset\\citereset\\fi}'
/** a placeholder before which LAYOUT_TEX's opening mark, glued to a letter, sets itself in a box (\\axt@boxy: a formula, \\mbox,
 *  \\textsuperscript), so that TeX hyphenates the word before it no more than before the placeholder itself */
const BOXY = /^(?:\$|\\\(|\\(?:ensuremath|mbox|textsuperscript)(?![A-Za-z@]))/
/**
 * The look-ahead section of the probe (`ahead`): for each pair of aheadSamples, the macro and the placeholder after it set in a
 * box after a word as the paper sets them (a), with the macro's two marks and the placeholder's opening one (c), and with the
 * macro's opening mark and the placeholder's (d), the boxes compared as the punctuation section's are (width, height, depth,
 * last node, closed where meant), each after the pair set once in a box of its own and let go (a first call's state spent:
 * acronym's \\ac sets its long form once, then the short one, so that the boxes are set from one state). A box cannot show
 * TeX's hyphenation, which a mark's whatsit right after a word changes: TeX never hyphenates a word a box, a rule or a formula
 * follows (a citation's box, `Transformer[1]`), and does one a whatsit follows. So a box (g) as d asks what the list ends with
 * where the placeholder's opening mark goes (\\lastnodetype): glue, a penalty, a box or nothing of a word (0); a letter, a
 * ligature or a font's kern, which the mark is set against (1); a discretionary or a whatsit, under XeTeX a word (2). One row
 * a pair, `ahead <j> <code>`: 0 every mark as LAYOUT_TEX sets it (a = c = d, the list not ending in a word), 1 the macro's
 * opening mark alone and the placeholder's (a = d, and the list not ending in a word, or ending in a letter before a
 * placeholder the mark boxes itself before: BOXY), 2 none on the placeholder; before each box a row `ahead-at <j> <box>` (w
 * the first, then a, c, d, g), so that an error TeX logs is that box's (readMarkProbe). An empty paragraph after each starts
 * TeX's error count again. Writes nothing, ships out nothing
 */
export function aheadSection(samples: readonly AheadSample[]): string {
  const box = (j: number, n: string, body: string) =>
    `${probeRow('ahead-at', j, n)}\\global\\setbox\\axt@qbox\\box\\voidb@x\\gdef\\axt@qn{}\\axt@qreset${PROBE_LEVEL}\\setbox\\axt@qbox\\hbox{way ${body} \\unskip\\xdef\\axt@qn{\\the\\lastnodetype\\ifinner\\ifhmode/in\\fi\\fi}}\\axt@unwind\\xdef\\axt@q${n}{\\the\\wd\\axt@qbox/\\the\\ht\\axt@qbox/\\the\\dp\\axt@qbox/\\axt@qn}`
  const put = (d: number) => `\\xdef\\axt@qo{${d}}`
  const tests = samples.map(({ src, gap, follows, math, lead, tail }, j) => {
    // (a pair's tail argument (tailSamples): 1 where the call with the tail emptied is the call's own box (TeX sets nothing
    // for the tail: a \\label's key, an empty group); else 0 where the call with marks inside the tail's braces is the call's own
    // box, 2 where it is another; an error in the marked or the emptied box, 2 (readMarkProbe))
    if (tail) {
      // (the opening mark \\axthpk's, set on the empty list of a box: the tail's braces open the list of whatever box its
      // macro sets it in, as \\textsuperscript's, where \\axtpma's rule for the paragraph TeX resumes after a display, which
      // is never a box's (\\ifinner), set nothing, and the answer was about a mark that was not there)
      const marked = `${tail.before}{${lead}\\axthpk{q${j}a}${tail.inner}${lead}\\axtpm{q${j}b}}${tail.after}`
      return `\\begingroup${box(j, 'w', src)}${box(j, 'a', src)}${box(j, 'd', marked)}${box(j, 'g', `${tail.before}{}${tail.after}`)}\\endgroup\\ifx\\axt@qa\\axt@qg${put(1)}\\else\\ifx\\axt@qa\\axt@qd${put(0)}\\else${put(2)}\\fi\\fi${probeRow('ahead', j, '\\axt@qo')}\\gdef\\axt@qo{}\\noindent\\par`
    }
    const open = `${lead}\\axtpma{q${j}a}`,
      close = `${lead}\\axtpm{q${j}b}`,
      next = `${lead}\\${math ? 'axtpmm' : 'axtpma'}{q${j}c}`
    const boxes = `${box(j, 'w', `${src}${gap}${follows}`)}${box(j, 'a', `${src}${gap}${follows}`)}${box(j, 'c', `${open}${src}${close}${gap}${next}${follows}`)}${box(j, 'd', `${open}${src}${gap}${next}${follows}`)}\\gdef\\axt@qend{2}${box(j, 'g', `${open}${src}${gap}\\axt@qat${next}${follows}`)}`
    const word = BOXY.test(follows) ? put(1) : put(2)
    return `\\begingroup${boxes}\\endgroup\\ifx\\axt@qa\\axt@qd\\ifcase\\axt@qend\\relax\\ifx\\axt@qa\\axt@qc${put(0)}\\else${put(1)}\\fi\\or${word}\\else${put(2)}\\fi\\else${put(2)}\\fi${probeRow('ahead', j, '\\axt@qo')}\\gdef\\axt@qo{}\\noindent\\par`
  })
  // (what the list ends with where the placeholder's opening mark goes, by \\lastnodetype: 0 a character, 7 a ligature, 12 a kern
  // — 1; 8 a discretionary, 9 a whatsit — 2; any other — 0)
  const at =
    '\\def\\axt@qat{\\xdef\\axt@qend{\\ifcase\\lastnodetype 1\\or0\\or0\\or0\\or0\\or0\\or0\\or1\\or2\\or2\\or0\\or0\\or1\\else0\\fi}}'
  return `${PROBE_UNWIND}\\begingroup\\newbox\\axt@qbox\\gdef\\axt@qo{}${PROBE_RESET}${at}${tests.join('\n')}\\endgroup`
}
// ---- what a paper's macro sets: TeX asked
/** the code units of the sources the ink section asks about, in all, at most: the probe compile's own bound (each sample a box
 *  TeX sets and lists in the log), eight times what the most a local paper writes takes (2307.16209v1: 82 macro sources, 8,351
 *  code units; 2610.21098v1's 341 take 7,871). Not a count of sources nor a length of one: a paper's every distinct call is asked
 *  where they fit, its macros and its entries' alike (2608.25210v2's `\\delete{…}` of 642 code units, past the 200 of before,
 *  set no ink and was never asked: 8 of its paragraphs LOST) */
export const INK_BUDGET = 65536
/**
 * The ink section's samples: the source of each of the paper's macros (classOf 'macro'), once, that TeX can set in a box of its
 * own (no comment or parameter sign, no \verb, its braces balanced, no environment, no paragraph's end, no macro whose meaning
 * opens a conditional it does not close, opensIf, which would skip every sample after it): the body's in the
 * order the paper writes them, then a bibliography's entries' — first their leads, whose ink only their own text finds
 * (instrument/instrument.ts glyphPiecesOf), then each further call, in order —, while their code units fit INK_BUDGET. A call
 * past it is no sample: no answer of another call is carried to it (no ink and a box begun apart may hang on its
 * argument's value, and a text carried may be a prefix of what it sets, which a split or a lead read from one side would take as
 * its end). A symbol the layout draws as text (TEXT_SYMBOLS) is not asked
 */
export function inkSamples(units: readonly Unit[]): string[] {
  const body: string[] = [],
    calls: string[] = [],
    seen = new Set<string>(),
    leads = new Set<string>()
  for (const u of sampleOrder(units)) {
    const head = BIB(u) ? headEnd(u.pieces ?? [], 0) : 0
    u.pieces.forEach((p, k) => {
      if (
        p.t !== 'ph' ||
        classOf(p) !== 'macro' ||
        tailPiece(p) ||
        backrefPiece(p) ||
        symbolText(p.src) !== null ||
        !boxable(p.src) ||
        opensIf(p)
      )
        return
      if (BIB(u) && k < head) leads.add(p.src)
      if (seen.has(p.src)) return
      seen.add(p.src)
      ;(BIB(u) ? calls : body).push(p.src)
    })
  }
  const out: string[] = []
  let room = INK_BUDGET
  for (const src of [...body, ...calls.filter((c) => leads.has(c)), ...calls.filter((c) => !leads.has(c))]) {
    if (src.length > room) continue
    out.push(src)
    room -= src.length
  }
  return out
}
/** the ink section's answers from the probe's log, as the layout takes them: the macros TeX said set no ink (readInkProbe), the
 *  texts it showed they and the leads set (readInkTexts), and those it showed set beside a decoration of their own
 *  (readInkDecorated), those whose box it began apart (readInkApart), each the asked source's own. The one reader every caller
 *  takes them by: compile/paper.ts, the lab's */
export function readInkAnswers(log: string | null | undefined, units: readonly Unit[]): InkAnswers {
  const ink = inkSamples(units),
    leads = leadSamples(units, ink)
  return {
    inkless: readInkProbe(log, ink),
    texts: readInkTexts(log, [...ink, ...leads]),
    decorated: readInkDecorated(log, [...ink, ...leads]),
    apart: readInkApart(log, ink),
  }
}
const balanced = (s: string): boolean => {
  let d = 0
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') {
      i++
      continue
    }
    if (s[i] === '{') d++
    else if (s[i] === '}' && --d < 0) return false
  }
  return d === 0
}
/** whether a source holds a comment or a parameter sign: a `%` or a `#` no backslash escapes (`\\%` and `\\#` set a character;
 *  `\\\\%` is a line's end and a comment) */
const rawSign = (s: string): boolean => {
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') {
      i++
      continue
    }
    if (s[i] === '%' || s[i] === '#') return true
  }
  return false
}
/** whether a source holds a parameter sign no backslash escapes: TeX's error in a document's body */
const paramSign = (s: string): boolean => {
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') {
      i++
      continue
    }
    if (s[i] === '#') return true
  }
  return false
}
/** a source TeX can set in a box of its own: no comment or parameter sign, no \\verb, its braces balanced, no environment, no
 *  paragraph's end (2608.25210v2's `\\delete{… around 5\\% across …}`, which sets no ink, was never asked for its `\\%`) */
const boxable = (src: string | undefined): boolean =>
  !!src && !rawSign(src) && !/\\(?:verb|lstinline|begin|end|par)(?![A-Za-z@])/.test(src) && balanced(src)
/**
 * The leads' samples: the placeholders at a unit's head, before its start mark (headEnd), where no mark goes, that inkSamples
 * does not ask about — inline code (classOf 'code': a cell's \\texttt{max\\_tokens}, 2610.21098v1 p13u138) and a paper's macro
 * past INK_BUDGET —, once, in the paper's order, each a source TeX can set in a box of its own, while the code units of the
 * ink section's samples and theirs fit INK_BUDGET. What TeX sets for one is its text (readInkTexts), by which the instrument
 * parts a lead's ink beside its unit's start (instrument/instrument.ts glyphPiecesOf) and the erasure finds a cell's (own/own.ts,
 * a cell's lead macro): with no text, the unit is the original's. Asked last (markProbeTex)
 */
export function leadSamples(units: readonly Unit[], asked: readonly string[] = inkSamples(units)): string[] {
  const seen = new Set<string | undefined>(asked),
    out: string[] = []
  let room = INK_BUDGET - asked.reduce((n, src) => n + src.length, 0)
  for (const u of sampleOrder(units)) {
    const pieces = u.pieces ?? [],
      head = headEnd(pieces, 0)
    for (let k = 0; k < head; k++) {
      const p = pieces[k]!,
        cls = classOf(p)
      if (
        (cls !== 'macro' && cls !== 'code') ||
        seen.has(p.src) ||
        symbolText(p.src) !== null ||
        !boxable(p.src) ||
        opensIf(p) ||
        p.src!.length > room
      )
        continue
      seen.add(p.src)
      out.push(p.src!)
      room -= p.src!.length
    }
  }
  return out
}
/**
 * The ink section of the probe (`ink`): each sample set in a box of its own, in a group, and the box shown in the log
 * (\showbox, every node: TeX's own list of what it set), between a row `ink-at <i>` and a row `ink-end <i>` (`i` numbered on
 * from `from`); an empty paragraph after each starts TeX's error count again. Writes nothing, ships out nothing (readInkProbe)
 */
export function inkSection(samples: readonly string[], from = 0): string {
  const show =
    '\\begingroup\\showboxbreadth=100000 \\showboxdepth=100000 \\tracingonline=0 \\showbox\\axt@ibox\\endgroup'
  const tests = samples.map(
    (src, i) =>
      `${probeRow('ink-at', from + i)}\\begingroup\\global\\setbox\\axt@ibox\\box\\voidb@x${PROBE_LEVEL}\\setbox\\axt@ibox\\hbox{${src}}\\axt@unwind${show}\\endgroup${probeRow('ink-end', from + i)}\\noindent\\par`,
  )
  return `${PROBE_UNWIND}\\begingroup\\newbox\\axt@ibox${tests.join('\n')}\\endgroup`
}
/**
 * Whether a piece the carrier may stand before can open a display: THE RULE of the carrier (PDF-READER §18.106). The carrier
 * (CARRY_TEX) stands on the empty list TeX resumes a paragraph with after a display, and a display that piece opens would break
 * that list into a line (init_math): a line moved. So the carrier stands only before a piece KNOWN to open none: one TeX's
 * display probe set in a paragraph of its own (a vertical box at the measure, as the document's paragraph) with no display
 * started (\everydisplay said none) and no error; every other piece, a probe that errs, stops or is not asked, keeps \axtpma's
 * mark (\axtpmm a formula): no point on that empty list, no line moved. A piece the source reader states is a display (a paper's shorthand, `\be … \ee`:
 * PhPiece.closes) is a display here, never carried. `displayPiece`: whether a piece is a display by its class or by the source
 * reader's statement. `carrySamples`: every piece the marking may carry (each first after a display, white space and pieces of
 * no class alone between, or right after such a piece), once, that the probe can set: no parameter sign, no \verb, its braces
 * balanced, while its code units fit INK_BUDGET; a comment in it is the source's own, its line ended after it in the probe as in
 * the paper (2608.29558v2's `\delete{… \begin{align*}%\label{…} …}`)
 */
export const displayPiece = (p: PieceLike | null | undefined): boolean =>
  classOf(p) === 'display' || (p?.t === 'ph' && (p as { closes?: number }).closes !== undefined)
/** a piece's source as the marked TeX writes it, which the display probe is asked of and its answers are matched by: a
 *  placeholder's own; a nested note's (a whole `\\footnote{…}`, `\\footnotetext{…}`, `\\thanks{…}` whose text is a unit of its
 *  own) its command, its unit's text as patch writes it (source/latex-front.ts writtenSource: one serialiser, a control word
 *  ended where the source ended it, a nested note in it the same way) and what closes it — the note's own text, never a
 *  stand-in, so that a display the note sets says so; anything else, none */
export function carrySource(p: PieceLike | null | undefined): string | undefined {
  if (p?.t === 'ph') return p.src
  if (p?.t !== 'nested') return undefined
  const n = p as PieceLike & { post?: string; unit?: SourceUnit }
  return `${n.pre ?? ''}${n.unit ? writtenSource(n.unit) : ''}${n.post ?? ''}`
}
export function carrySamples(units: readonly Unit[]): string[] {
  const out: string[] = [],
    seen = new Set<string>()
  let room = INK_BUDGET
  for (const u of units) {
    let open = false
    for (const p of u.pieces ?? []) {
      if (p.t === 'text') {
        if (/[^ \t\r\n]/.test(p.s)) open = false
        continue
      }
      if (displayPiece(p)) {
        open = true
        continue
      }
      // (a nested note too, by its source as written: carrySource; an \\axtpma before it, on the empty list TeX resumes the
      // paragraph with, sets no point)
      const src = carrySource(p)
      if (!open || src === undefined || !classOf(p) || seen.has(src)) continue
      seen.add(src)
      if (paramSign(src) || /\\(?:verb|lstinline)(?![A-Za-z@])/.test(src) || !balanced(src) || src.length > room)
        continue
      out.push(src)
      room -= src.length
    }
  }
  return out
}
/** the display probe's section (carrySamples): each sample in a paragraph of its own, in a vertical box at the measure, its rows
 *  `display-at <i>` and `display-end <i> <0|1>` (1: \everydisplay said a display started), every group it left open closed */
export function displaySection(samples: readonly string[]): string {
  const tests = samples.map(
    (src, i) =>
      `${probeRow('display-at', i)}\\begingroup\\global\\axt@dpfalse\\setbox\\axt@dbox\\vbox{\\hsize\\linewidth\\everydisplay\\expandafter{\\the\\everydisplay\\global\\axt@dptrue}\\noindent${PROBE_LEVEL}${src}\n\\axt@unwind\\par}\\endgroup${probeRow('display-end', i, '\\ifaxt@dp1\\else0\\fi')}`,
  )
  return `${PROBE_UNWIND}\\begingroup\\newbox\\axt@dbox\\newif\\ifaxt@dp${tests.join('\n')}\\endgroup`
}
/** the samples TeX's display probe set with no display started and no error between their rows (displaySection) */
export function readDisplayProbe(log: string | null | undefined, samples: readonly string[]): string[] {
  const out: string[] = []
  let at: number | null = null,
    bad = false
  for (const line of (log ?? '').split('\n')) {
    const [r] = /^LAYOUT-PROBE /.test(line) ? readProbe(line) : []
    if (r?.tag === 'display-at' && r.fields.length === 1) {
      at = Number(r.fields[0])
      bad = false
      continue
    }
    if (r?.tag === 'display-end' && r.fields.length === 2) {
      const i = Number(r.fields[0])
      if (at === i && !bad && r.fields[1] === '0' && samples[i] !== undefined) out.push(samples[i])
      at = null
      continue
    }
    if (at !== null && TEX_ERROR.test(line)) bad = true
  }
  return out
}
/**
 * The ink probe's asks where the document uses a macro (PDF-READER §18.80): the TeX the loop's first
 * pass (compile/paper.ts markedOfPaper with `asks`) writes in its main file's head, and `\axtask{<i>}{<the piece's source>}` right
 * before a sample's first use (compile/live.ts askPlan, originalFiles `asks`). An ask is the ink section's own test of one sample
 * (inkSection: its rows, its box, \showbox, the group levels it unwinds), its source tokenized where the document uses it and set
 * in the mode it is used in, read by readInkProbe and readInkAnswered over the asked samples, every group the sample left open
 * closed after it (ASK_UNWIND). The mode: in a paragraph, the sample is set as a paragraph, in a vertical box at the measure in
 * force (\hsize, \parshape, the skips as they stand), between two empty boxes (`\noindent\hbox{}<sample>\hbox{}\par`); between
 * paragraphs, in a vertical box as it stands; in a horizontal box (a table's cell, an \mbox) and in a formula, in a horizontal
 * box, in math for the formula. The mode is read and its conditional closed before the sample runs. Right after the sample stands
 * \axt@aseen, which says it was reached: a sample that took it as its argument read past its own source, and the ask writes
 * `ink-eaten <i>` (eatenOf: no answer). Where the sample left TeX in vertical mode (in a paragraph: it ended the paragraph; between
 * paragraphs: it began none), the ask goes on into the paragraph the document goes on with (\axt@acont): \noindent, with only the
 * \everypar the sample left in force (LaTeX's paragraph hooks kept out: the primitive's own list is `\the\everypar` inside the
 * box), so that what a sample leaves for the next paragraph's start is set in the listed box: an `\item`'s label, which LaTeX sets
 * there through \everypar (2608.00812v1's `\nameditem`, `\item[#1]`), read as its ink, never as nothing; a `\medbreak` leaves
 * nothing there and its listing holds no ink at any depth.
 * It changes nothing the pass writes or sets: where \protect is
 * not \@typeset@protect (a moving argument written to the .aux, a .toc, a mark) it expands to nothing; in an alignment between
 * its rows (an align group, \currentgrouptype 6, in vertical mode: where TeX looks for \noalign or \omit, and a token of ours
 * would begin a cell before a \hline, colortbl's \rowcolor or longtable's \endhead) it expands to nothing; an index is asked once
 * (a caption measured, then set); its conditional is closed before the sample runs (a paper's `\fi`); every counter is given back
 * after it as \include's checkpoint gives them (\cl@@ckpt), and so are the global state a list's item and a paragraph's start
 * keep (LaTeX's \if@nobreak, \if@inlabel, \if@newlist, \if@noparitem, \if@minipage, \if@noskipsec and the \@labels box: an
 * `\item` asked, and the label it leaves set, must find the document's own `\item` where it was) and the serials the marks' own
 * paragraph hooks step (\axt@pe, \axt@pq, \axt@agn: \axt@asave, \axt@arest); its group writes no file (\@fileswfalse: a \cite or a \label inside
 * writes no line to the .aux, so the .bbl BibTeX makes of it is the same); and it ends with a paragraph of its own in a box
 * (\everypar empty), whose end starts TeX's error count again, as the ink section's empty paragraph after each sample does: the
 * errors of a paragraph's asks never add up to the hundred that stop TeX. "! OK." counts no error of TeX's
 */
/** the groups an ask closes after its sample, down to the level it began at (ASK_TEX, the probe's PROBE_UNWIND with every group
 *  TeX can be left in inside a box): a semi-simple group by \\endgroup, a math shift group by `$`, a math left group by \\right.,
 *  every other but an alignment's by \\egroup (a sample that leaves `$x` open must leave no math after the ask) */
const ASK_UNWIND =
  '\\gdef\\axt@aue{\\global\\let\\axt@unwound\\axt@aunwind\\egroup}\\gdef\\axt@aunwind{\\global\\let\\axt@unwound\\relax\\ifnum\\currentgrouplevel>\\axt@level\\relax\\ifcase\\currentgrouptype\\or\\axt@aue\\or\\axt@aue\\or\\axt@aue\\or\\axt@aue\\or\\axt@aue\\or\\or\\axt@aue\\or\\axt@aue\\or\\axt@aue\\or\\axt@aue\\or\\axt@aue\\or\\axt@aue\\or\\axt@aue\\or\\global\\let\\axt@unwound\\axt@aunwind\\endgroup\\or\\global\\let\\axt@unwound\\axt@aunwind$\\or\\global\\let\\axt@unwound\\axt@aunwind\\right.\\fi\\fi\\axt@unwound}'
export const ASK_TEX = [
  '\\makeatletter',
  '\\newbox\\axt@abox',
  ASK_UNWIND,
  '\\def\\axtask{\\ifx\\protect\\@typeset@protect\\expandafter\\axt@askable\\else\\expandafter\\@gobbletwo\\fi}',
  '\\def\\axt@askable{\\ifnum\\currentgrouptype=6 \\ifvmode\\expandafter\\expandafter\\expandafter\\@gobbletwo\\else\\expandafter\\expandafter\\expandafter\\axt@ask\\fi\\else\\expandafter\\axt@ask\\fi}',
  // (the box each mode sets its sample in, and which one: read where the ask stands, its conditional closed before the sample;
  // right after the sample, a token that says it was reached: a sample that took it as its argument read past its own source)
  '\\def\\axt@aseen{\\global\\let\\axt@aseenok\\relax}',
  // (where the sample left vertical mode behind it, the paragraph the document goes on with: \noindent with the \everypar the
  // sample left alone, LaTeX's paragraph hooks out of it where it has them (\IndentBox: its primitive is then \tex_everypar:D))
  '\\def\\axt@acont{\\ifvmode\\ifdefined\\IndentBox\\csname tex_everypar:D\\endcsname{\\the\\everypar}\\fi\\noindent\\fi}',
  '\\long\\def\\axt@aset@p#1{\\setbox\\axt@abox\\vbox{\\everypar{}\\noindent\\hbox{}#1\\axt@aseen\\axt@acont\\hbox{}\\@@par}}',
  '\\long\\def\\axt@aset@v#1{\\setbox\\axt@abox\\vbox{\\everypar{}#1\\axt@aseen\\ifvmode\\axt@acont\\hbox{}\\@@par\\fi}}',
  // (the global state an ask may move, kept before it and given back after it: LaTeX's paragraph and list flags, its pending
  // label, the marks' own paragraph serials)
  '\\newbox\\axt@alab',
  '\\def\\axt@asave{\\global\\setbox\\axt@alab\\copy\\@labels\\global\\let\\axt@a@nb\\if@nobreak\\global\\let\\axt@a@il\\if@inlabel\\global\\let\\axt@a@nl\\if@newlist\\global\\let\\axt@a@np\\if@noparitem\\global\\let\\axt@a@mp\\if@minipage\\global\\let\\axt@a@ns\\if@noskipsec\\global\\let\\axt@a@pe\\axt@pe\\global\\let\\axt@a@pq\\axt@pq\\global\\let\\axt@a@ag\\axt@agn}',
  '\\def\\axt@arest{\\global\\setbox\\@labels\\box\\axt@alab\\global\\let\\if@nobreak\\axt@a@nb\\global\\let\\if@inlabel\\axt@a@il\\global\\let\\if@newlist\\axt@a@nl\\global\\let\\if@noparitem\\axt@a@np\\global\\let\\if@minipage\\axt@a@mp\\global\\let\\if@noskipsec\\axt@a@ns\\global\\let\\axt@pe\\axt@a@pe\\global\\let\\axt@pq\\axt@a@pq\\global\\let\\axt@agn\\axt@a@ag}',
  '\\long\\def\\axt@aset@h#1{\\setbox\\axt@abox\\hbox{#1\\axt@aseen}}',
  '\\long\\def\\axt@aset@m#1{\\setbox\\axt@abox\\hbox{$#1\\axt@aseen$}}',
  '\\def\\axt@amode{\\ifmmode\\let\\axt@aset\\axt@aset@m\\else\\ifvmode\\let\\axt@aset\\axt@aset@v\\else\\ifinner\\let\\axt@aset\\axt@aset@h\\else\\let\\axt@aset\\axt@aset@p\\fi\\fi\\fi}',
  '\\protected\\long\\def\\axt@ask#1#2{\\ifcsname axt@asked@#1\\endcsname\\expandafter\\@gobbletwo\\else\\expandafter\\axt@asknow\\fi{#1}{#2}}',
  `\\long\\def\\axt@asknow#1#2{\\global\\expandafter\\let\\csname axt@asked@#1\\endcsname\\@empty\\axt@asave\\begingroup\\def\\@elt##1{\\global\\csname c@##1\\endcsname\\the\\csname c@##1\\endcsname\\relax}\\xdef\\axt@ckpt{\\cl@@ckpt}\\endgroup${probeRow('ink-at', '#1')}\\begingroup\\@fileswfalse\\axt@amode\\global\\let\\axt@aseenok\\@undefined\\global\\setbox\\axt@abox\\box\\voidb@x${PROBE_LEVEL}\\axt@aset{#2}\\axt@aunwind\\ifx\\axt@aseenok\\relax\\else${probeRow('ink-eaten', '#1')}\\fi\\begingroup\\showboxbreadth=100000 \\showboxdepth=100000 \\tracingonline=0 \\showbox\\axt@abox\\endgroup\\endgroup${probeRow('ink-end', '#1')}\\axt@ckpt\\setbox\\axt@abox\\vbox{\\everypar{}\\noindent\\@@par}\\axt@arest}`,
  '\\makeatother',
].join('')
/** one ask (ASK_TEX): sample `i` of the asked, its source as the piece writes it */
export const askOf = (i: number, src: string): string => `\\axtask{${i}}{${src}}`
/** a text's tokens as TeX's input reads them under a document's category codes (the TeXbook, chapter 8): a control word, a
 *  backslash and its letters, the spaces after it skipped; a control symbol, a backslash and one other character (a control
 *  space's spaces after it skipped too); a run of spaces one space token; every other character its own. \\write prints a
 *  control word with one space after it (`\\corref{cor1}` written `\\corref {cor1}`): read again so, it is the same tokens */
function texTokens(s: string): string[] {
  const out: string[] = []
  const cs = /\\(?:([A-Za-z]+)|[\s\S])?/y
  let skip = false
  for (let k = 0; k < s.length; ) {
    const c = s[k]!
    if (c === '\\') {
      cs.lastIndex = k
      const m = cs.exec(s)!
      out.push(m[0])
      k += m[0].length
      // (spaces skipped after a control word and after a control space)
      skip = m[1] !== undefined || m[0] === '\\ '
    } else if (c === ' ' || c === '\t') {
      if (!skip) out.push(' ')
      skip = true
      k++
    } else {
      out.push(c)
      skip = false
      k++
    }
  }
  return out
}
/** an ask's wrapper as TeX writes askOf's tokens into a file: the control word (its backslash no control symbol's, no letter after
 *  it), the one space TeX prints after it or none (a copy of the source as written), its index in braces as askOf writes it, and
 *  its sample's group next (groupEnd) */
const WRITTEN_ASK = /\\axtask(?![A-Za-z]) ?\{(0|[1-9][0-9]{0,8})\}(?=\{)/y
/**
 * A file the loop's first pass wrote, every ask's wrapper TeX wrote into it taken out: what the source had in its place, nothing
 * (askPlan sets the ask right before its piece, which follows it, compile/live.ts withAsks). An ask writes nothing itself (ASK_TEX:
 * in a moving argument it expands to nothing), but a class that writes a macro's argument as it stands copies the ask with the
 * piece after it: elsarticle's \\emailauthor writes the author's name and its `\\corref` to the .aux, the ask before `\\corref`
 * with it (2610.38269v1, 2608.05881v1: `\\axtask {0}{\\corref {cor1}}\\corref {cor1}`), and the pass that reads that file back,
 * which defines no \\axtask (ASK_TEX is pass 1's alone), stops at it and sets its index and its sample: a stray "0" and a second
 * \\corref mark in the e-mail footnote, and a file written again without it, one pass more. The wrapper is taken
 * by its own grammar (WRITTEN_ASK) and its sample's tokens alone: the index of an ask of `asked`, then one group in braces whose
 * tokens (texTokens) are that ask's sample's. One that reads otherwise is left as it stands, and counted (`left`). Latin-1 text
 * (the bytes of a file, one character a byte, as the loop reads them)
 */
export function withoutAsks(text: string, asked: readonly string[]): { text: string; taken: number; left: number } {
  let out = '',
    last = 0,
    taken = 0,
    left = 0
  for (let at = text.indexOf('\\axtask'); at >= 0; at = text.indexOf('\\axtask', at + 1)) {
    if (at < last) continue
    // (a backslash a control symbol `\\\\` takes is no control word's)
    let b = at
    while (b > 0 && text[b - 1] === '\\') b--
    WRITTEN_ASK.lastIndex = at
    const head = (at - b) % 2 === 0 ? WRITTEN_ASK.exec(text) : null
    const i = head ? Number(head[1]) : -1
    const from = WRITTEN_ASK.lastIndex
    const end = head && i < asked.length ? groupEnd(text, from) : -1
    if (end < 0 || texTokens(text.slice(from + 1, end - 1)).join('\0') !== texTokens(asked[i]!).join('\0')) {
      left++
      continue
    }
    out += text.slice(last, at)
    last = end
    taken++
  }
  return { text: taken ? out + text.slice(last) : text, taken, left }
}
/** whether a sample can be asked where the document uses it: its own groups close in it (as many \\begingroup as \\endgroup, \\bgroup
 *  as \\egroup; its braces balance, inkSamples' boxable), and so do its conditionals (each \\if… closed by its \\fi, no \\else or
 *  \\or outside one). One that opens or closes a group of the paragraph around it (a paper's `\\begingroup` piece, its `\\endgroup`
 *  further on) would take that paragraph's groups apart there; one that holds a conditional's end, copied into a branch TeX skips
 *  (a paper's `\\fi` inside its own `\\iffalse`), would end that conditional early: TeX counts a skipped branch's \\if… and \\fi
 *  whatever braces stand around them (2610.21312v1's `\\fi`) */
export const askable = (src: string): boolean => {
  const n = (re: RegExp) => (src.match(re) ?? []).length
  if (
    n(/\\begingroup(?![A-Za-z@])/g) !== n(/\\endgroup(?![A-Za-z@])/g) ||
    n(/\\bgroup(?![A-Za-z@])/g) !== n(/\\egroup(?![A-Za-z@])/g)
  )
    return false
  let depth = 0
  for (const m of src.matchAll(/\\(if[A-Za-z@]*|fi|else|or)(?![A-Za-z@])/g)) {
    const w = m[1]!
    if (w.startsWith('if')) depth++
    else if (w === 'fi') {
      if (--depth < 0) return false
    } else if (depth === 0) return false
  }
  return depth === 0
}
/** whether a piece may read what follows it as its own (marks' LOOKS_AHEAD: a paper's macro, a footnote's call, a prefix): no ask
 *  right after one, which it would take as its argument (`\\urldef\\tempurl\\url{…}`: `\\urldef` reads the next two tokens) */
export const looksAhead = (p: PieceLike | null | undefined): boolean => LOOKS_AHEAD(p)
/** the probe document of the layout marks: its punctuation section, then its ink section, its name section, its skip section,
 *  the punctuation section of the paper's own macros (probeSamples' `own`, numbered on from the asked ones), and last the ink
 *  section of the leads (leadSamples, numbered on from `ink`): a call of one of the paper's macros runs whatever its body does,
 *  which may be more errors than TeX goes on past (a hundred in one paragraph), and what it loses then is the answers after
 *  it, its own kind's, which the marking does without as before. 2610.21377's jnsao.cls defines \\and as ` and ` in a group at
 *  \\begin{document}, which completeMacros takes for the document's (a definition in a group or a hook is read as any other);
 *  the probe's \\and is the kernel's, \\end{tabular}…, and TeX stops there: the answers for \\N and \\defeq after it are lost,
 *  the ink answers before it stand. A paper with no lead to ask about has the document it had. After them all the look-ahead
 *  section (aheadSamples, numbered by its own rows): each pair's macro runs whatever its body does too, and what an error there
 *  loses is the pairs after it, whose pieces keep no mark as before. A paper with no such pair has the document it had */
export const markProbeTex = (
  samples: readonly ProbeSample[],
  ink: readonly string[] = [],
  leads: readonly string[] = [],
  displays: readonly string[] = [],
): string => {
  const listed = samples.filter((s) => !s.ahead),
    ahead = samples.filter((s) => s.ahead) as AheadSample[]
  const n = listed.findIndex((s) => s.own),
    asked = n < 0 ? listed : listed.slice(0, n)
  return probeTex([
    punctuationSection(asked),
    ...(ink.length ? [inkSection(ink)] : []),
    nameSection(),
    skipSection(),
    ...(n < 0 ? [] : [punctuationSection(listed.slice(n), n)]),
    ...(leads.length ? [inkSection(leads, ink.length)] : []),
    ...(ahead.length ? [aheadSection(ahead)] : []),
    ...(displays.length ? [displaySection(displays)] : []),
  ])
}
/** a node TeX lists that sets no ink: glue, a kern, a penalty, a math switch, a box (its own nodes listed below it), a
 *  mark, a colour stack, a write, a destination, a saved or restored matrix, an adjust's or a discretionary's head
 *  (theirs below), leaders' head (their box or rule below) */
const NO_INK_NODE =
  /^\.+\\(?:glue|kern|penalty|mathon|mathoff|[hv]box\(|mark|pdfcolorstack|write|openout|closeout|pdfdest|pdfsave|pdfrestore|pdfsetmatrix|vadjust|discretionary|leaders|cleaders|xleaders)/
/** a rule TeX lists: its height, depth and width (`*` running) */
const RULE_NODE = /^\.+\\rule\(([-\d.*]+)\+([-\d.*]+)\)x([-\d.*]+)$/
/** the asks whose sample took the token set right after it as its argument (ASK_TEX's `ink-eaten <i>` row): it read past its own
 *  source, into the ask's tokens, which its use never gives it (url's `\\urldef`, which reads the name and the command after it:
 *  2402.10294v1). No answer: the probe's stands. The probe writes no such row */
function eatenOf(log: string | null | undefined): Set<number> {
  const out = new Set<number>()
  for (const line of (log ?? '').split('\n')) {
    if (!line.startsWith('LAYOUT-PROBE 1 ink-eaten ')) continue
    const [r] = readProbe(line)
    if (r?.tag === 'ink-eaten' && r.fields.length === 1) out.add(Number(r.fields[0]))
  }
  return out
}
/** LuaTeX's node at a paragraph's start and the values it lists below it (none of them a box: `\\localleftbox=null`), in a
 *  paragraph's line: read in an ask's vertical box alone (the probe's boxes are horizontal, and their reading as it was) */
const LOCAL_PAR_NODE = /^\.+\\(?:localpar|local(?:interline|broken)penalty=-?\d+|local(?:left|right)box=null)$/
/** the marks' own nodes, as TeX lists them in an ask's box in the loop's first pass (the marked files: a paragraph's point the
 *  POINTS' para/begin hook puts in its indent box, a forced break's, a unit's destination): a point, a special in
 *  each engine (marks.ts \\axt@point), and a destination, XeTeX's and dvipdfmx's special (latex-front.ts
 *  \\axt@dest; pdfTeX's \\pdfdest is NO_INK_NODE's). Read as no ink in an ask's box alone (useAnswersOf): the probe's document
 *  holds no mark */
const OWN_NODE =
  /^\.+\\special\{pdf:(?:(?:code |direct:)\/axt-[^\s{}]+ ri|dest \(axt-[^\s()]+\) \[@thispage \/XYZ @xpos @ypos null\])\}$/
/**
 * The sources TeX set no ink for, from the probe's log (inkSection, ASK_TEX): each sample whose box TeX listed in full, of nodes
 * that set nothing — no character, no rule both wide and high (TeX ships no rule of no width or height: a strut), no
 * literal, special, insertion or node it lists otherwise — with no error between its rows but the listing's own `! OK.`.
 * An ask's sample set where the document uses it in a paragraph, or between paragraphs, is listed in a vertical box (ASK_TEX),
 * with the paragraph the document goes on with where the sample left vertical mode: it set no ink where no node at any depth of
 * that box sets any, whatever lines the box holds. A sample that ends the paragraph or the line where it is used and sets nothing
 * (`\\par`, `\\\\`, `\\newline`, LaTeX's `\\medbreak`, cas-sc's `\\sep`, which its keywords environment makes `\\par`) is inkless
 * there: the paragraph or the line it ends is TeX's own statement (the paragraph points), not ink of the macro (PDF-READER
 * §18.80: read "never inkless", such a macro would be given a mark it has no ink after, its element no ink and no text, its
 * unit the original's); an `\\item` a paper's macro makes is inked by the label LaTeX
 * sets at the next paragraph's start, which the ask sets in its box. With `ask` (useAnswersOf: the loop's first pass, the marked files), the marks' own points and
 * destinations in the box are no ink (OWN_NODE). A node's line TeX's log broke at max_print_line (PRINT_LINE) goes on on the
 * lines below it, which hold no dots: they are that node's, read on its first line (a label's `\\write`, its token list cut by
 * TeX with `\\ETC.}`, stays a write, which draws nothing; a `\\special` stays a node not known). A sample with no listing, an
 * error, a line cut short or a node not known is no answer: what it sets is not known
 */
export function readInkProbe(
  log: string | null | undefined,
  samples: readonly string[],
  { ask = false }: { ask?: boolean } = {},
): string[] {
  const eaten = eatenOf(log)
  const out: string[] = []
  let at: number | null = null,
    nodes: string[] | null = null,
    bad = false,
    done = false,
    /** the listing's box is a vertical one (an ask's in a paragraph or between them) */
    vertical = false,
    /** the listing's line before this one */
    prev = ''
  for (const line of (log ?? '').split('\n')) {
    const [r] = /^LAYOUT-PROBE /.test(line) ? readProbe(line) : []
    if (r && (r.tag === 'ink-at' || r.tag === 'ink-end') && r.fields.length === 1) {
      const i = Number(r.fields[0])
      if (r.tag === 'ink-at') {
        at = i
        nodes = null
        bad = false
        done = false
        vertical = false
        prev = ''
        continue
      }
      if (at === i && nodes && !bad && !eaten.has(i) && samples[i] !== undefined) out.push(samples[i])
      at = null
      continue
    }
    if (at === null || done) continue
    // the listing's own end, `! OK.` (`<file>:<line>: OK.` under -file-line-error)
    if (/^(?:! |[^\s:]+:\d+: )OK\.$/.test(line)) {
      done = nodes !== null
      if (!done) bad = true
      continue
    }
    if (TEX_ERROR.test(line)) {
      bad = true
      continue
    }
    if (/^> \\box\d+=/.test(line)) {
      nodes = []
      prev = ''
      continue
    }
    if (nodes === null) continue
    // (a line of the log's columns goes on on the next where that holds no dots: the same node, its kind read on its first line)
    const wrapped = prev.length >= PRINT_LINE && !line.startsWith('.')
    prev = line
    if (wrapped) continue
    if (/^\\[hv]box\(/.test(line) && !nodes.length) {
      vertical = line.startsWith('\\v')
      nodes.push(line)
      continue
    }
    if (NO_INK_NODE.test(line) || (vertical && LOCAL_PAR_NODE.test(line)) || (ask && OWN_NODE.test(line))) {
      nodes.push(line)
      continue
    }
    const rule = RULE_NODE.exec(line)
    if (rule && rule[3] !== '*' && Number(rule[3]) <= 0) {
      nodes.push(line)
      continue
    }
    if (rule && rule[1] !== '*' && rule[2] !== '*' && Number(rule[1]) + Number(rule[2]) <= 0) {
      nodes.push(line)
      continue
    }
    if (line === '') continue
    bad = true
  }
  return out
}

/** the samples TeX answered in the ink section's form (inkSection, ASK_TEX): its box listed (`> \box…=`), the listing's own end
 *  (`! OK.`), and no error between its rows but that end; inkless or not (readInkProbe).
 *  A sample with no listing or an error is no answer */
export function readInkAnswered(log: string | null | undefined, samples: readonly string[]): string[] {
  const eaten = eatenOf(log)
  const out: string[] = []
  let at: number | null = null,
    listed = false,
    ok = false,
    bad = false
  for (const line of (log ?? '').split('\n')) {
    const [r] = /^LAYOUT-PROBE /.test(line) ? readProbe(line) : []
    if (r && (r.tag === 'ink-at' || r.tag === 'ink-end') && r.fields.length === 1) {
      const i = Number(r.fields[0])
      if (r.tag === 'ink-at') {
        at = i
        listed = ok = bad = false
        continue
      }
      if (at === i && listed && ok && !bad && !eaten.has(i) && samples[i] !== undefined) out.push(samples[i])
      at = null
      continue
    }
    if (at === null) continue
    if (/^(?:! |[^\s:]+:\d+: )OK\.$/.test(line)) ok = listed
    else if (TEX_ERROR.test(line)) bad = true
    else if (/^> \\box\d+=/.test(line)) listed = true
  }
  return out
}

/** a macro's text as the ink section shows it set, at most, UTF-16 code units of the characters TeX set (the word spaces the
 *  ask's reading writes between them not counted): a sample past it is not stated (PDF-READER §18.51); unmeasured */
export const INK_TEXT_MAX = 64
/** what a lead's text holds for a glyph of a formula's whose character it does not spell (readInkTexts): one glyph, whatever its
 *  text — U+FFFC, the object replacement character, which no glyph of TeX's text is */
export const INK_ANY = '\uFFFC'
/** a character node as TeX lists it, of a font of LaTeX's (its encoding, the rest of its name): the character as TeX prints it,
 *  and a ligature's characters */
const CHAR_NODE = /^\.+\\([A-Za-z0-9]+)\/\S+ (\S|\^\^[0-9a-f]{2}|\^\^.)(?: \(ligature (\S{2,3})\))?$/
/** XeTeX's listing of a word of a font of its own (fontspec's, the TU encoding): one node, its font and the word's characters as
 *  TeX prints them, where pdfTeX and LuaTeX list a character a node (2611.03178v1's \\textsc{CoworkOS}: `\\TU/XCharter(0)/m/sc/10.5
 *  CoworkOS`) */
const WORD_NODE = /^\.+\\TU\/\S+ (\S{2,})$/
/** the text encodings, whose letters and digits are ASCII's: LaTeX's OT1, T1, LY1 and TU (ot1enc.def, t1enc.def, ly1enc.def,
 *  tuenc.def) */
const TEXT_ENCODING: ReadonlySet<string | undefined> = new Set(['OT1', 'T1', 'LY1', 'TU'])
/** the punctuation each text encoding sets as ASCII's character and TeX prints as it: every one's, and T1's and TU's more
 *  (OT1 sets ¡ ¿ ” “ ˙ – — at < > " \\ _ { |, and its italic £ at $; LY1 is taken at the first alone). Not `?`: the probe has
 *  no aux, and a macro's \\ref sets "??" there (2610.21098v1's \\figref{…}), never in the paper */
const PUNCT_ALL = '!#%&()*+,-./:;=@[]'
const PUNCT_WIDE = `${PUNCT_ALL}"$<>\\^_{|}~`
/** a node between a macro's characters that sets no ink: glue, a kern, a penalty, a math switch, a box's head, as TeX's
 *  \showbox lists them (\glue, \kern, \penalty, \mathon, \mathoff, \hbox(, \vbox() */
const TEXT_PASS = /^\.+\\(?:glue|kern|penalty|mathon|mathoff|[hv]box\()/
/** a glue node as TeX's \showbox lists it (tex.web §189): its depth (its dots), the parameter it came from where it came from one
 *  (`\glue(\spaceskip)`), and its natural width, the first number of its specification */
const GLUE_NODE = /^(\.+)\\glue(?:\((\\[A-Za-z]+)\))? (-?\d+(?:\.\d+)?)/
/** the parameters TeX takes a word space from where a document sets them, in place of the font's (tex.web §1041 to §1044) */
const WORD_SKIP: ReadonlySet<string> = new Set(['\\spaceskip', '\\xspaceskip'])
/** a box's head as TeX's \showbox lists it, at its depth: whether it is an \hbox, whose list is horizontal */
const BOX_HEAD = /^(\.*)\\([hv])box\(/
/**
 * The text each sample sets, from the probe's log (inkSection): each sample whose box TeX listed in full with no error
 * between its rows, of characters with nothing else but nodes that set no ink between them (glue, kerns, penalties, a
 * formula's switches, boxes at any depth), as [source, text], the characters in TeX's order, at most INK_TEXT_MAX:
 * - a letter or a digit of a text font (OT1, T1, LY1, TU: those are ASCII's there), a ligature of them, XeTeX's word of them
 *   (WORD_NODE: one node a word, outside a formula; under XeLaTeX no macro's text was known, so that a paper's macro at a
 *   unit's head kept no ink of its own, 2611.03178v1's \\system{} after each run-in head), and the punctuation
 *   the font sets as ASCII's (PUNCT_ALL; T1's and TU's PUNCT_WIDE): \\newcommand\\bert{BERT\\xspace}'s "BERT", a model's name
 *   with a subscript in small capitals "BERTBASE", 2610.21098v1's \\CompletionTokenCap{} = 1{,}024 "1,024", a cell's lead
 *   \\texttt{max\\_tokens} "max_tokens" (T1's underscore; OT1's is a rule: no answer);
 * - in a formula, between its \\mathon and \\mathoff, each character too: a text font's as above, a letter or a digit of math
 *   italic (OML, whose letters are ASCII's) as itself, any other — a symbol, a script's prime, a math comma (OML's, which TeX
 *   prints as `;`) — INK_ANY, one glyph whatever its text: 2610.21176v1's \\dprime{} = $d'$, "d" and INK_ANY.
 * A text that spells no character (a formula's symbols alone, $\\checkmark$) is no answer: nothing of it tells its ink from
 * another's; nor is anything else (a rule, an image, a text font's character of no such kind, a character of no text font
 * outside a formula, an error): what it sets is not known as text. The instrument parts such a placeholder, set at a unit's head
 * where no mark goes, by its text (instrument/instrument.ts glyphPiecesOf), and the erasure a cell's (own/own.ts), each glyph by
 * leadStep
 */
export function readInkTexts(
  log: string | null | undefined,
  samples: readonly string[],
  { quotes = false }: { quotes?: boolean } = {},
): [source: string, text: string][] {
  return inkTextsOf(log, samples, false, quotes)
}
/** a box TeX lists of no width, at a depth of the sample's box (its dots): what it holds moves no character of the line */
const ZERO_BOX = /^(\.+)\\[hv]box\([-\d.]+\+[-\d.]+\)x-?0(?:\.0+)?(?:,|$)/
/**
 * The text each sample sets beside a decoration, from the probe's log (inkSection): each sample readInkTexts would read but for
 * the decoration TeX painted with its characters, which sets no character of its own, as [source, text]: a box of no width
 * holding a painted rule (a rule both wide and high, or leaders of one) and nodes that set no ink; leaders of a rule standing for
 * glue; colour stacks; and discretionaries, whose pre-break and post-break lists TeX sets only where it breaks the line there (the
 * unbroken text is the characters around them). soul's \\hl, \\ul and \\st, alone or in a paper's macro, set a highlight so: each
 * syllable's ground in a box of no width (`\\hbox(…)x0.0` of `\\leaders` of a `\\rule`, a colour stack round it) before its
 * characters, a discretionary with a ground and a hyphen between syllables, a space's ground as leaders of a rule
 * (2111.09276v1's `\\hlyellow{high}`, 2610.40576v1's `\\hlg{All good.}`). Only a sample with such a rule is given. A character
 * inside a box of no width or under leaders (\\rlap{x}, a dotted fill) is no answer. A log line TeX broke at max_print_line
 * (PRINT_LINE) goes on on the next line, which is passed over. readInkTexts refuses a listing of a rule: a text it gives is all of
 * its sample's ink, by which a lead or a cell's piece is claimed glyph by glyph (own/own.ts, instrument/instrument.ts
 * glyphPiecesOf), which would leave the rule behind; the reading that takes this text takes the boxes its glyphs were painted
 * with too (instrument/instrument.ts unmarkedInkOf)
 */
export function readInkDecorated(
  log: string | null | undefined,
  samples: readonly string[],
  { quotes = false }: { quotes?: boolean } = {},
): [source: string, text: string][] {
  return inkTextsOf(log, samples, true, quotes)
}
/**
 * The text each ask sets where the document uses a macro, from the loop's first pass's log (ASK_TEX: the ink section's form),
 * read only where TeX states every glyph as itself (PDF-READER §18.80): the
 * sample's listing holds characters of a text font (OT1, T1, LY1, TU) that the encoding sets as ASCII's letters, digits and
 * punctuation (readInkTexts' own), and nodes that set no ink between them (glue, kerns, penalties, boxes at any depth); a
 * ligature (a slot standing for two characters), a formula, a rule, leaders, a character of any other font or slot, an error,
 * no answer. By source, where every ask of it TeX answered gives the same text: elsarticle's `\sep` in its keywords, `\unskip,
 * ` (`\T1/… ,`, then its space's glue), ",". What the reading states of an element whose ink nothing on the page bounds
 * (locate/geometry.ts: PieceClass.told)
 */
export function readAskTexts(
  log: string | null | undefined,
  asked: readonly string[],
): [source: string, text: string][] {
  const read = inkTextsOf(log, asked, false, false, true)
  const answered = readInkAnswered(log, asked)
  const count = new Map<string, number>()
  for (const s of answered) count.set(s, (count.get(s) ?? 0) + 1)
  const by = new Map<string, string[]>()
  for (const [s, t] of read) (by.get(s) ?? by.set(s, []).get(s)!).push(t)
  const out: [string, string][] = []
  for (const [s, ts] of by) if (ts.length === count.get(s) && ts.every((t) => t === ts[0])) out.push([s, ts[0]!])
  return out
}
/** TeX's quotation marks as a text font (OT1, T1, LY1) sets them, read with `quotes` (readInkTexts): ' at 0x27 the right quote,
 *  ` at 0x60 the left; the ligatures '' and `` the double ones, whatever slot each encoding gives them */
const QUOTE: Readonly<Record<string, string>> = Object.freeze({ "'": '\u2019', '`': '\u2018' })
const QUOTE_LIG: Readonly<Record<string, string>> = Object.freeze({ "''": '\u201D', '``': '\u201C' })
/** a quotation mark of XeTeX's word (TU), which TeX's ligature mapping already made U+2018 to U+201D, as the log holds it: its
 *  UTF-8 bytes read one character a byte */
const TU_QUOTE = /\xe2\x80([\x98\x99\x9c\x9d])/g
/** readInkTexts' reading, and with `decorated` readInkDecorated's: the decoration TeX painted with the characters passed over, and
 *  only a sample that has one given; with `quotes` (PDF-READER §18.78, the back half's reading of the probe's own log),
 *  TeX's quotation marks read as the glyphs a text font sets for them, which without it are no answer: `it's` read as “it’s”,
 *  ``quality'' as “quality” (2610.21376v1's \new{…}, 2610.40576v1's highlighted cells, 7 answers in 4 of the 89 papers' probes) */
function inkTextsOf(
  log: string | null | undefined,
  samples: readonly string[],
  decorated: boolean,
  quotes = false,
  strict = false,
): [source: string, text: string][] {
  const out: [source: string, text: string][] = []
  let at: number | null = null,
    text: string | null = null,
    bad = false,
    done = false,
    math = 0
  // (`under`: the depth of the box of no width being read, -1 for none; `drawn`: a rule painted in one; `prev` the line before;
  // `disc` the depth of the discretionary whose break lists are being passed over, -1 for none)
  let under = -1,
    drawn = false,
    prev = '',
    disc = -1
  // (`strict`, the ask's reading: `space`, a word space TeX set since the last character, written before the next one;
  // `horizontal`, by depth, whether the list at that depth is an \hbox's; `box`, by depth, the box whose head TeX listed there
  // last, a number each in the listing's order; `ended`, the vertical lists in which a line of a paragraph ended after the
  // text began; `level`, the depth of the line read)
  let space = false,
    boxes = 0,
    level = 0
  const horizontal: boolean[] = []
  const box: number[] = []
  const ended = new Set<number>()
  const put = (s: string) => {
    // (a text TeX set over two lines of a paragraph is none: the listing does not keep what TeX broke the line at (the glue it
    // broke at becomes the line's \rightskip, tex.web §881, and what it discarded at the next line's start is not listed), so a
    // word space there is not told from none. A character in a box of a vertical list that is no line of a paragraph (\LaTeX's
    // raised A, an \ooalign's rows, a \parbox of one line beside the text) is read as before)
    if (ended.size > 0 && box.slice(0, level).some((b) => ended.has(b))) bad = true
    text += space ? ` ${s}` : s
    space = false
  }
  for (const line of (log ?? '').split('\n')) {
    const [r] = /^LAYOUT-PROBE /.test(line) ? readProbe(line) : []
    if (r && (r.tag === 'ink-at' || r.tag === 'ink-end') && r.fields.length === 1) {
      const i = Number(r.fields[0])
      if (r.tag === 'ink-at') {
        at = i
        text = null
        bad = false
        done = false
        math = 0
        under = -1
        drawn = false
        prev = ''
        disc = -1
        space = false
        boxes = 0
        horizontal.length = 0
        box.length = 0
        ended.clear()
        continue
      }
      // (the cap counts the characters TeX set, not the word spaces the ask's reading writes between them)
      if (
        at === i &&
        done &&
        !bad &&
        text &&
        text.replaceAll(' ', '').length <= INK_TEXT_MAX &&
        text.replaceAll(INK_ANY, '') !== '' &&
        (!decorated || drawn) &&
        samples[i] !== undefined
      )
        out.push([samples[i], text])
      at = null
      continue
    }
    if (at === null || done) continue
    if (/^(?:! |[^\s:]+:\d+: )OK\.$/.test(line)) {
      done = text !== null && math === 0
      if (!done) bad = true
      continue
    }
    if (TEX_ERROR.test(line)) {
      bad = true
      continue
    }
    if (/^> \\box\d+=/.test(line)) {
      text = ''
      continue
    }
    if (text === null) continue
    // (the ask's reading: each box's list horizontal or vertical, by the depth of its nodes, and the boxes the line read is in)
    if (strict) {
      level = /^\.*/.exec(line)![0].length
      const head = BOX_HEAD.exec(line)
      if (head) {
        horizontal[level + 1] = head[2] === 'h'
        box[level] = ++boxes
        box.length = level + 1
      }
    }
    if (/^\\hbox\(/.test(line) && !text) continue
    // (an ask's box, the paragraph's (ASK_TEX: the sample set in a paragraph of its own in a vertical box), its lines boxes below)
    if (strict && /^\\vbox\(/.test(line) && !text) continue
    // (the ask's reading, a word space: glue between two characters of a horizontal list where TeX spaced words, the font's
    // interword glue or an \hskip, which TeX lists with no name, or \spaceskip's or \xspaceskip's, of a natural width more than
    // zero (tex.web §1041 to §1044); several in a row one space, a tie's \penalty 10000 before it none. Not a space: a kern (the
    // font's, or \thinspace's and \enspace's), which TeX breaks no line at; glue of no natural width (\hfil's) or a negative
    // one; glue another parameter gave (a line's \rightskip, \parfillskip, a vertical list's skips); glue before the first
    // character or after the last. Leaders are no text at all, as before. A line's \rightskip, the last node TeX puts in each
    // line of a paragraph (tex.web §886), ends the line in its vertical list: a character after it there is on the next line)
    if (strict) {
      const g = GLUE_NODE.exec(line)
      if (g) {
        if (text && horizontal[level] && (g[2] === undefined || WORD_SKIP.has(g[2])) && Number(g[3]) > 0) space = true
        // (the glue stands in its line's box, and that box in the list two levels up, where there is one: the list the line ends in)
        const up = box[level - 2]
        if (text && g[2] === '\\rightskip' && up !== undefined) ended.add(up)
        continue
      }
    }
    if (decorated) {
      const depth = /^\.*/.exec(line)![0].length
      // (TeX breaks a log line at max_print_line, PRINT_LINE: a node's line that long goes on on the next line, which holds no
      // dots, or an empty one where it ended there; a colour stack's literal of four numbers a colour does, 2610.40576v1's)
      const wrapped = prev.length >= PRINT_LINE && depth === 0
      prev = line
      if (wrapped) continue
      // (a discretionary's pre-break list, its deeper lines, and its post-break list, `.|`: TeX sets them only where it breaks the
      // line there, the unbroken text the nodes around it; soul sets each syllable so, a ground and a hyphen before the break)
      if (disc >= 0 && (depth > disc || /^\.+\|/.test(line))) continue
      disc = -1
      if (under >= 0 && depth > under) {
        const rule = RULE_NODE.exec(line)
        if (rule) {
          if (
            (rule[3] === '*' || Number(rule[3]) > 0) &&
            (rule[1] === '*' || rule[2] === '*' || Number(rule[1]) + Number(rule[2]) > 0)
          )
            drawn = true
        } else if (CHAR_NODE.test(line) || WORD_NODE.test(line) || !NO_INK_NODE.test(line)) bad = true
        continue
      }
      under = -1
      // (a box of no width, and leaders, whose rule or box below is painted the length of the glue they stand for: soul's ground
      // under a space between two words of one highlight. A colour stack sets no ink)
      if (math === 0 && (ZERO_BOX.test(line) || /^\.+\\[cx]?leaders /.test(line))) {
        under = depth
        continue
      }
      if (math === 0 && /^\.+\\discretionary(?: replacing \d+)?$/.test(line)) {
        disc = depth
        continue
      }
      if (/^\.+\\pdfcolorstack /.test(line)) continue
    }
    if (strict && /^\.+\\math(?:on|off)(?![A-Za-z])/.test(line)) {
      bad = true
      continue
    }
    if (/^\.+\\mathon(?![A-Za-z])/.test(line)) math++
    else if (/^\.+\\mathoff(?![A-Za-z])/.test(line) && --math < 0) {
      bad = true
      continue
    }
    const c = CHAR_NODE.exec(line)
    if (c) {
      const [, enc, ch, lig] = c,
        punct = enc === 'T1' || enc === 'TU' ? PUNCT_WIDE : PUNCT_ALL
      if (strict && lig) {
        bad = true
        continue
      }
      // (a quotation mark of a text font, read as its glyph where asked)
      const q = quotes && TEXT_ENCODING.has(enc) && enc !== 'TU' ? (lig ? QUOTE_LIG[lig] : QUOTE[ch!]) : undefined
      if (q) {
        put(q)
        continue
      }
      if (
        TEXT_ENCODING.has(enc) &&
        (lig ? /^[A-Za-z0-9]+$/.test(lig) : /^[A-Za-z0-9]$/.test(ch!) || (ch!.length === 1 && punct.includes(ch!)))
      )
        put(lig ?? ch!)
      else if (math > 0 && !lig && enc === 'OML' && /^[A-Za-z0-9]$/.test(ch!)) put(ch!)
      else if (math > 0) put(INK_ANY)
      else bad = true
      continue
    }
    // (XeTeX's word, outside a formula: its characters, each one a character node's would be)
    const w = math === 0 ? WORD_NODE.exec(line) : null
    if (w) {
      const word = quotes
        ? w[1]!.replace(TU_QUOTE, (_, b: string) => String.fromCharCode(0x1f80 + b.charCodeAt(0)))
        : w[1]!
      if ([...word].every((ch) => /^[A-Za-z0-9]$/.test(ch) || PUNCT_WIDE.includes(ch) || (quotes && /[‘’“”]/.test(ch))))
        put(word)
      else bad = true
      continue
    }
    if (TEXT_PASS.test(line) || line === '') continue
    // (LuaTeX's paragraph node, first in an ask's paragraph's line (LOCAL_PAR_NODE): no ink)
    if (strict && LOCAL_PAR_NODE.test(line)) continue
    bad = true
  }
  return out
}
/**
 * One glyph of a lead's ink read against its text from the end, nearest the unit's start first (instrument/instrument.ts
 * glyphPiecesOf, own/own.ts's cell lead): `want` the text up to `end` (exclusive), `t` the glyph's text, both as the reader
 * normalises them, white space taken out. An INK_ANY is one glyph of any text but none (a blank glyph is no formula's: the lead
 * is not read past it); every other character is spelled by the glyphs' own, a blank glyph passed over between them. Returns
 * the end past the glyph, or -1 where it is not the lead's
 */
export function leadStep(want: string, end: number, t: string): number {
  if (end <= 0) return -1
  if (want[end - 1] === INK_ANY) return t ? end - 1 : -1
  if (!t) return end
  const k = end - t.length,
    part = k >= 0 ? want.slice(k, end) : null
  return part === t && !part.includes(INK_ANY) ? k : -1
}

/** a box's first node that no character before it can kern or join with, and that TeX's hyphenation takes as a word's end as it
 *  takes a mark's whatsit: glue, a kern, a penalty, a whatsit (a colour stack, a write, a special, a literal, a destination, a
 *  saved matrix), a mark. Not a box, a rule or a formula's start: TeX hyphenates no word that one of those follows, and does
 *  hyphenate one a mark's whatsit follows (`characterization\\mbox{$\\star$}` would break as charac-terization) */
const APART_NODE =
  /^\.\\(?:glue|kern|penalty|pdfcolorstack|write|openout|closeout|special|pdfliteral|pdfdest|pdfsave|pdfrestore|pdfsetmatrix|mark)/
/**
 * The samples whose box TeX began with a node apart from the word before it, from the probe's log (inkSection): each sample whose
 * box TeX listed in full with no error between its rows, its first node one of APART_NODE (`\\,pp`'s kern, a colour's stack).
 * Glued to the letters before it, such a macro is none of their word: no kern or ligature of theirs reaches past that node, and
 * their hyphenation ends at it as at a mark (layoutMarking `apart`). A sample whose box begins with a character, a box, a rule or
 * a formula, or is not listed, is not one
 */
export function readInkApart(log: string | null | undefined, samples: readonly string[]): string[] {
  const out: string[] = []
  let at: number | null = null,
    first: string | null = null,
    listed = false,
    bad = false,
    done = false
  for (const line of (log ?? '').split('\n')) {
    const [r] = /^LAYOUT-PROBE /.test(line) ? readProbe(line) : []
    if (r && (r.tag === 'ink-at' || r.tag === 'ink-end') && r.fields.length === 1) {
      const i = Number(r.fields[0])
      if (r.tag === 'ink-at') {
        at = i
        first = null
        listed = false
        bad = false
        done = false
        continue
      }
      if (at === i && done && !bad && first !== null && APART_NODE.test(first) && samples[i] !== undefined)
        out.push(samples[i])
      at = null
      continue
    }
    if (at === null || done) continue
    if (/^(?:! |[^\s:]+:\d+: )OK\.$/.test(line)) {
      done = listed
      if (!done) bad = true
      continue
    }
    if (TEX_ERROR.test(line)) {
      bad = true
      continue
    }
    if (/^> \\box\d+=/.test(line)) {
      listed = true
      continue
    }
    if (listed && first === null && /^\.(?!\.)/.test(line)) first = line
  }
  return out
}

/** a glue of infinite stretch in a box's outer list as TeX lists it (`.\glue 0.0 plus 1.0fill`, a named one's `\glue(\name)`):
 *  a fil, fill or filll, which pushes what follows it to its line's end */
const FIL_GLUE = /^\.\\glue(?:\(\\[A-Za-z@]+\))? -?[\d.]+ plus [\d.]*[1-9][\d.]*fil{1,3}(?: |$)/
/**
 * The samples TeX ends with ink a glue of infinite stretch pushed (PDF-READER §18.78), from the probe's own log
 * (inkSection): each sample whose box TeX listed in full with no error between its rows, its outer list holding a fil, fill or
 * filll glue (FIL_GLUE) before its last ink, a node of that list that sets some: a character, a rule both wide and high (or
 * running), a box holding one. amsthm's \qed (`\hfill\quad` and the box of its square's rules), an author's own (`\hfill` and a
 * symbol), LLNCS's (a fil, a penalty, a skip, a fil again and its square): set at a paragraph's end, TeX pushes it to its
 * line's end, the unit's end mark (El.end). A fill after the last ink, or one inside a box only, pushes none; a listing not read
 * whole is no answer. 27 of the 33 end marks the 89 papers' probes hold
 */
export function readInkEnds(log: string | null | undefined, samples: readonly string[]): string[] {
  const out: string[] = []
  let at: number | null = null,
    listed = false,
    bad = false,
    done = false
  // (the outer list's nodes so far: whether a fill stood before the last ink; the outer node being read and whether it sets ink)
  let fill = false,
    pushed = false,
    current: 'ink' | 'box' | 'none' | null = null,
    boxInk = false
  const close = () => {
    if (current === 'box' && boxInk) current = 'ink'
    if (current === 'ink') pushed = fill
    current = null
    boxInk = false
  }
  for (const line of (log ?? '').split('\n')) {
    const [r] = /^LAYOUT-PROBE /.test(line) ? readProbe(line) : []
    if (r && (r.tag === 'ink-at' || r.tag === 'ink-end') && r.fields.length === 1) {
      const i = Number(r.fields[0])
      if (r.tag === 'ink-at') {
        at = i
        listed = bad = done = fill = pushed = boxInk = false
        current = null
        continue
      }
      if (at === i && done && !bad && pushed && samples[i] !== undefined) out.push(samples[i])
      at = null
      continue
    }
    if (at === null || done) continue
    if (/^(?:! |[^\s:]+:\d+: )OK\.$/.test(line)) {
      close()
      done = listed
      if (!done) bad = true
      continue
    }
    if (TEX_ERROR.test(line)) {
      bad = true
      continue
    }
    if (/^> \\box\d+=/.test(line)) {
      listed = true
      continue
    }
    if (!listed || line === '' || /^\\[hv]box\(/.test(line)) continue
    const outer = /^\.(?!\.)/.test(line)
    const rule = RULE_NODE.exec(line)
    const inked =
      CHAR_NODE.test(line) ||
      WORD_NODE.test(line) ||
      (!!rule &&
        (rule[3] === '*' || Number(rule[3]) > 0) &&
        (rule[1] === '*' || rule[2] === '*' || Number(rule[1]) + Number(rule[2]) > 0))
    if (!outer) {
      // (a node inside an outer box: ink of that box's)
      if (current === 'box' && inked) boxInk = true
      continue
    }
    close()
    if (FIL_GLUE.test(line)) fill = true
    if (inked) current = 'ink'
    else if (/^\.\\[hv]box\(/.test(line)) current = 'box'
    else if (NO_INK_NODE.test(line) || rule) current = 'none'
    else bad = true
    if (current === 'ink' || current === 'box') pushed = false
  }
  return out
}
/** a source that is a glue of infinite stretch, TeX's own: \hfil, \hfill, LaTeX's \hspace{\fill} (its \fill, 0pt plus 1fill) */
const FILL_SOURCE = /^\\(?:hfill?(?![A-Za-z@])|hspace\*?\s*\{\s*\\fill\s*\})\s*$/
/**
 * The pieces a unit ends with that TeX sets as its end mark (PDF-READER §18.78, El.end on the piece's element), by their
 * index in the unit's pieces: its last piece that sets ink (white space, groups' edges and placeholders that set none after it),
 * a placeholder, where the probe says TeX ends its own box with ink a fill pushed (readInkEnds: amsthm's or an author's \qed
 * written in the text), or where the source pushes it with a fill right before it, white space and groups' edges between
 * (`\hfill $\square$`: 2610.40394v1's six). None where the unit's last ink is text, or no fill pushes it
 */
export function endPiecesOf(pieces: readonly PieceLike[], ends: ReadonlySet<string>): number[] {
  const blank = (p: PieceLike) =>
    (p.t === 'text' && !/\S/.test((p as { s?: string }).s ?? '')) || p.t === 'open' || p.t === 'close'
  let k = pieces.length - 1
  while (k >= 0 && (blank(pieces[k]!) || (pieces[k]!.t === 'ph' && classOf(pieces[k]) === null))) k--
  const last = pieces[k]
  if (last?.t !== 'ph') return []
  if (ends.has(last.src ?? '')) return [k]
  let j = k - 1
  while (j >= 0 && blank(pieces[j]!)) j--
  const before = pieces[j]
  return before?.t === 'ph' && FILL_SOURCE.test(before.src ?? '') ? [k] : []
}
/**
 * What the back half reads of the mark probe's own log (PDF-READER §18.78: the log the box stores beside the instrument, no field
 * of the stored plan): the texts the ink section showed the samples and leads set, and those set beside a decoration, TeX's
 * quotation marks read (readInkTexts' and readInkDecorated's `quotes`); the samples TeX ends with ink a fill pushed (readInkEnds).
 * The samples are readInkAnswers' own, the units' (inkSamples, leadSamples)
 */
export function probeFactsOf(
  log: string | null | undefined,
  units: readonly Unit[],
): {
  texts: [string, string][]
  decorated: [string, string][]
  ends: string[]
  tails: { unit: number; piece: string }[]
  joined: { unit: number; piece: string }[]
} {
  const ink = inkSamples(units),
    leads = leadSamples(units, ink)
  return {
    texts: readInkTexts(log, [...ink, ...leads], { quotes: true }),
    decorated: readInkDecorated(log, [...ink, ...leads], { quotes: true }),
    ends: readInkEnds(log, ink),
    tails: tailsSettingNothing(log, units),
    joined: joinedPieces(readMarkProbe(log, aheadSamples(units), { proof: true }), units),
  }
}
/** whether piece k of a unit stands inside the unit's own marks, as patch writes them: from its head's end to its last text,
 *  every piece of a unit with no text (no end mark). A look-ahead answer gives marks to a piece inside alone (layoutMarking) */
function insideMarks(u: Unit): (k: number) => boolean {
  const headAt = headEnd(u.pieces, 0),
    lastAt = u.pieces.findLastIndex((p) => p.t === 'text' && /[^ \t\r\n]/.test(p.s))
  return (k) => lastAt < 0 || (k >= headAt && k <= lastAt)
}
/**
 * The placeholders TeX answered no mark may stand before, by unit index and piece id: each one after a paper's macro, right after
 * it or past white space alone (pairOf), inside its unit's marks, whose look-ahead pair (aheadSamples) TeX answered 2 — a mark
 * between the two changes the box TeX sets, or the macro's list ends with a character the next one may kern or join with
 * (aheadSection: `\\=A\\=T`, the A and the T kerned; a ligature's two letters set by two macros). The marking gives such a piece no
 * mark of its own (layoutMarking: `reads`), so no point of TeX's parts its ink from the one before: the two are one ink, which
 * the macro's opening point reads through to the text after them (marks/marks.ts followsOf `joined`, own/stream.ts ownedOf), and
 * the piece itself sets nothing apart from it, stated empty (instrument.ts). No answer, or an error in a box (`x`), is no such
 * statement: the piece stays as before
 */
export function joinedPieces(said: Switches, units: readonly Unit[]): { unit: number; piece: string }[] {
  const front = frontMarks(units),
    out: { unit: number; piece: string }[] = []
  units.forEach((u, i) => {
    const pieces = u?.pieces ?? []
    if (!pieces.length) return
    const lead = front(u) ? ROBUST_LEAD : ''
    const inside = insideMarks(u)
    for (let q = 0; q < pieces.length; q++) {
      const pair = inside(q) ? pairOf(pieces, q) : null
      if (pair && said[aheadKey(pair[0].src, pair[1], (pieces[q] as PhPiece).src, lead)] === '2')
        out.push({ unit: i, piece: String(q) })
    }
  })
  return out
}
/** of the joined placeholders (joinedPieces), those an opening point reads through (followsOf): each with no opening mark of its
 *  own, after a paper's macro that has one, or after joined pieces after it, nothing but white space between. `names`, the
 *  points TeX set */
export function joinedRead(
  units: readonly Unit[],
  names: ReadonlySet<string>,
  joined: Iterable<{ unit: number; piece: string }>,
): { unit: number; piece: string }[] {
  const joins = new Set([...joined].map((x) => `${x.unit}|${x.piece}`))
  const marked = (i: number, k: number): boolean => {
    const c = classOf(units[i]?.pieces[k])
    return !!c && names.has(`${c === 'footnote' ? 'n' : 'p'}${i}.${k}a`)
  }
  const out: { unit: number; piece: string }[] = []
  for (const key of joins) {
    const [i, q] = key.split('|').map(Number) as [number, number]
    const pieces = units[i]?.pieces ?? []
    if (marked(i, q)) continue
    let k = q - 1
    for (;;) {
      while (k >= 0 && pieces[k]!.t === 'text' && !/\S/.test(plainTranslated([pieces[k]!]))) k--
      if (k >= 0 && joins.has(`${i}|${k}`) && !marked(i, k)) k--
      else break
    }
    if (k >= 0 && marked(i, k)) out.push({ unit: i, piece: String(q) })
  }
  return out
}
/**
 * The pairs' tail arguments TeX sets nothing for, by unit index and piece id: those its tail sample answered 1, the call with
 * the tail emptied the call's own box (aheadSection; a \\label's key, hyperref's \\texorpdfstring's PDF string, an empty
 * group). The marking gives such a tail no mark (layoutMarking), so no point states its span; TeX's answer does, as the ink
 * probe's does for a paper's macro (inklessPieces): stated nothing, its element's ink unknown would keep its unit the
 * original's (lay/read.ts). An answer 2 is no such proof: the tail may set ink its marks would move
 */
export function tailsSettingNothing(
  log: string | null | undefined,
  units: readonly Unit[],
): { unit: number; piece: string }[] {
  const tails = tailSamples(units)
  if (!tails.length) return []
  const said = readMarkProbe(log, [...aheadSamples(units), ...tails]),
    front = frontMarks(units),
    out: { unit: number; piece: string }[] = []
  units.forEach((u, i) => {
    const pieces = u?.pieces ?? [],
      lead = front(u) ? ROBUST_LEAD : ''
    for (let k = 0; k < pieces.length; k++) {
      if (!tailPiece(pieces[k])) continue
      const call = tailCall(pieces, k)
      if (call && said[tailKey(call.src, call.n, lead)] === '1') out.push({ unit: i, piece: String(k) })
    }
  })
  return out
}
/** what TeX answered where the document uses a macro (the loop's first pass's asks, ASK_TEX), by source: those it said set no
 *  ink (readInkProbe) and those it answered otherwise (readInkAnswered) */
export type UseAnswers = { inkless: string[]; inked: string[]; texts?: [source: string, text: string][] }
/** the asks' answers from the loop's first pass's log, the asked samples by their ask's index; the text each inked one sets
 *  where TeX states every glyph as itself (readAskTexts) */
export function useAnswersOf(log: string | null | undefined, asked: readonly string[]): UseAnswers {
  const inkless = readInkProbe(log, asked, { ask: true }),
    none = new Set(inkless)
  const inked = readInkAnswered(log, asked).filter((s) => !none.has(s))
  const ink = new Set(inked)
  const texts = readAskTexts(log, asked).filter(([s]) => ink.has(s))
  return { inkless, inked, ...(texts.length ? { texts } : {}) }
}
/** the marking's inkless with the use's answers (§18.80): a source TeX answered where the document uses it takes that answer,
 *  set no ink or set some; one it did not answer there keeps the probe's. In the probe's order, the use's added after */
export function mergeUses(inkless: readonly string[], uses: UseAnswers | null | undefined): string[] {
  if (!uses) return [...inkless]
  const inked = new Set(uses.inked),
    had = new Set(inkless)
  return [...inkless.filter((s) => !inked.has(s)), ...uses.inkless.filter((s) => !had.has(s))]
}

// ---- babel's names: what each one's own text is, TeX asked
/** each name's macro, by key (names.ts NAME_KEYS): babel's [captions], which a class defines as well; the key's macro as
 *  babel.sty's \bbl@ini@captions@aux names it, the key then `name`, held by the release check's babel-names
 *  (lab/marks/babel-names.mjs) */
export const NAME_MACROS: Readonly<Record<NameKey, string>> = Object.freeze({
  abstract: 'abstractname',
  ref: 'refname',
  bib: 'bibname',
  contents: 'contentsname',
  listfigure: 'listfigurename',
  listtable: 'listtablename',
  appendix: 'appendixname',
  index: 'indexname',
  proof: 'proofname',
  preface: 'prefacename',
  glossary: 'glossaryname',
  figure: 'figurename',
  table: 'tablename',
})
/**
 * The name section of the probe (`name`): for each name the wrapper wrapped as the document began (NAMES_TEX keeps the
 * macro as it was, \axt@nmt@<key>), a row `name <key> <0 or 1>`: 1 where its own text, as a \protected@edef expands it,
 * holds a letter \uppercase changes, 0 where it holds none (a class's capitals, or no cased letter): a name's glyphs set
 * in capitals are a case change only where its own text is not in capitals (MarkedOptions.names). Writes
 * nothing, ships out nothing (readNameProbe)
 */
export function nameSection(): string {
  return NAME_KEYS.map(
    (k) =>
      `\\ifcsname axt@nmt@${k}\\endcsname\\begingroup\\protected@edef\\axt@qa{\\csname axt@nmt@${k}\\endcsname}\\uppercase\\expandafter{\\expandafter\\def\\expandafter\\axt@qb\\expandafter{\\axt@qa}}\\ifx\\axt@qa\\axt@qb${probeRow('name', k, 0)}\\else${probeRow('name', k, 1)}\\fi\\endgroup\\fi`,
  ).join('')
}
/** each name's answer from the probe's log (nameSection): { key: 1 its own text holds a lowercase letter, 0 not }, the
 *  keys TeX answered for; a row of another shape or key is passed over */
export function readNameProbe(log: string | null | undefined): Partial<Record<NameKey, 0 | 1>> {
  const out: Partial<Record<NameKey, 0 | 1>> = {}
  for (const r of readProbe(log))
    if (
      r.tag === 'name' &&
      r.fields.length === 2 &&
      (NAME_KEYS as readonly string[]).includes(r.fields[0]!) &&
      /^[01]$/.test(r.fields[1]!)
    )
      out[r.fields[0] as NameKey] = Number(r.fields[1]) as 0 | 1
  return out
}

// ---- the paper's interline glue: TeX's \lineskip and \lineskiplimit
/** a TeX dimension as \the writes it (\the\dimexpr of a glue: its natural size), TeX points */
const TEX_PT = /^(-?\d+(?:\.\d+)?)pt$/
/** PDF units (big points) a TeX point */
const BP_PER_PT = 72 / 72.27
/**
 * The skip section of the probe (`lineskip`): one row `lineskip <\lineskip> <\lineskiplimit>`, the glue's natural size
 * and the dimension, as \the writes them, at the document's start in its body size, where the paper's own settings stand
 * (LaTeX's 1pt and 0pt where it sets none): what TeX sets two lines apart by where the one's depth and the other's height
 * come nearer than the limit. The typesetter opens a line by it (breaker/break.ts breakLines). (TeX eats the space after \relax:
 * the second field's own \space parts the two.) Writes nothing, ships out nothing (readSkipProbe). One pair a paper: the
 * probe's body follows the paper's preamble and none of its body, so a value the body sets, or a scope sets for its own
 * lines (an environment, a group: cvpr.sty's \lineskip .5em in its title's author block, 1512.03385), is not read, and the
 * layer applies the pair to every unit
 */
export const skipSection = () => probeRow('lineskip', '\\the\\dimexpr\\lineskip\\relax', '\\space\\the\\lineskiplimit')
/** the paper's \lineskip and \lineskiplimit from the probe's log (skipSection), in PDF units: [lineskip, limit], or null
 *  where no row of that shape is there, one is twice, or a value is past TeX's \maxdimen (under 16384pt) */
export function readSkipProbe(log: string | null | undefined): [lineskip: number, limit: number] | null {
  const rows = readProbe(log).filter((r) => r.tag === 'lineskip')
  if (rows.length !== 1 || rows[0]!.fields.length !== 2) return null
  const pt = rows[0]!.fields.map((f) => Number(TEX_PT.exec(f)?.[1] ?? NaN))
  return pt.every((x) => Number.isFinite(x) && Math.abs(x) <= 16384)
    ? (pt.map((x) => x * BP_PER_PT) as [lineskip: number, limit: number])
    : null
}

/** the constructs a style may write a babel name literally in, by the environment or command defined, and the keys of
 *  the names it would be made of */
const LITERAL_IN: Readonly<Record<string, readonly NameKey[]>> = Object.freeze({
  abstract: ['abstract'],
  endabstract: ['abstract'],
  thebibliography: ['ref', 'bib'],
  tableofcontents: ['contents'],
  listoffigures: ['listfigure'],
  listoftables: ['listtable'],
  theindex: ['index'],
  proof: ['proof'],
})
const CONSTRUCT = Object.keys(LITERAL_IN).join('|')
/** a construct's definition, its head: an environment's (LaTeX's, xparse's), a command's (LaTeX's, xparse's), a \def's */
const DEFINITION = new RegExp(
  String.raw`\\(?:(?:re)?newenvironment\*?\s*\{(${CONSTRUCT})\}|(?:New|Renew|Declare|Provide)DocumentEnvironment\s*\{(${CONSTRUCT})\}|(?:(?:renew|new|provide)command|DeclareRobustCommand)\*?\s*\{?\s*\\(${CONSTRUCT})(?![A-Za-z@])\s*\}?|(?:New|Renew|Declare|Provide)DocumentCommand\s*\{?\s*\\(${CONSTRUCT})(?![A-Za-z@])\s*\}?|[gex]?def\s*\\(${CONSTRUCT})(?![A-Za-z@]))`,
  'g',
)
/** the commands whose arguments a literal there is no text set on the page in: a label, a reference, a message, a
 *  destination's name, a counter, an environment's name, a test; and \csname to its \endcsname. Their definitions: latex.ltx's
 *  \label, \ref, \pageref, \cite, \nocite, \typeout, \wlog, \@namedef, \@nameuse, \@ifundefined, \@ifpackageloaded,
 *  \@ifclassloaded, \setcounter, \addtocounter, \newcounter, \usecounter, \refstepcounter, \stepcounter, \begin, \end and the
 *  \Package…, \Class… and \Generic… messages; TeX's \message, \write and \csname; amsmath.sty's \eqref; nameref.sty's \nameref;
 *  hyperref.sty's \autoref, \hypertarget, \hyperdef, \hyperlink, \pdfbookmark; ifthen.sty's \ifthenelse; natbib.sty's and
 *  biblatex's \cite… */
const NOT_TEXT =
  /\\(?:label|ref|pageref|eqref|nameref|autoref|cite[A-Za-z]*|nocite|typeout|message|wlog|write|hypertarget|hyperdef|hyperlink|pdfbookmark|@namedef|@nameuse|@ifundefined|@ifpackageloaded|@ifclassloaded|ifthenelse|setcounter|addtocounter|newcounter|usecounter|refstepcounter|stepcounter|begin|end|(?:Package|Class|Generic)(?:Warning|WarningNoLine|Info|Error))(?![A-Za-z@])|\\csname(?![A-Za-z@])/g
/** past white space and comments from i */
const skipBlank = (t: string, i: number): number => {
  for (;;) {
    while (i < t.length && /\s/.test(t[i]!)) i++
    if (t[i] !== '%') return i
    while (i < t.length && t[i] !== '\n') i++
  }
}
/** the end (one past its closing brace) of the brace group opening at i, escapes and comments skipped; -1 if unclosed */
function groupEnd(t: string, i: number): number {
  if (t[i] !== '{') return -1
  let d = 0
  for (let j = i; j < t.length; j++) {
    const c = t[j]
    if (c === '\\') {
      j++
      continue
    }
    if (c === '%') {
      while (j < t.length && t[j] !== '\n') j++
      continue
    }
    if (c === '{') d++
    else if (c === '}' && --d === 0) return j + 1
  }
  return -1
}
/** past an optional argument's brackets at i (at the brace depth they open), or i itself */
function optionalEnd(t: string, i: number): number {
  if (t[i] !== '[') return i
  let d = 0
  for (let j = i; j < t.length; j++) {
    const c = t[j]
    if (c === '\\') {
      j++
      continue
    }
    if (c === '{') d++
    else if (c === '}') d--
    else if (c === ']' && d === 0) return j + 1
  }
  return i
}
/**
 * A babel name a style writes literally, in the definition of the very construct the name's macro would name (nips's
 * abstract environment, `{\large\bf Abstract}`; cvpr's and naacl's \abstract; naacl's thebibliography, `References`):
 * each such literal, where it equals the name's English value (NAME_ENGLISH), wrapped in the name's marks
 * (\axtnma{<key>}…\axtnmb{<key>}), in the definition's bodies — with no \relax before them, as a name's macro has
 * (NAMES_TEX): a literal is the construct's own text, set where it stands, never a name a class expands in an \if —,
 * but in a command's arguments that are no text set on the page (NOT_TEXT). The identity is the definition's, never the page's; what TeX prints is unchanged, so the carry is.
 * Returns the text, the same where it holds none
 */
export function literalNames(text: string): string {
  const edits: [start: number, end: number, key: NameKey][] = []
  for (const m of text.matchAll(DEFINITION)) {
    const name = m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5],
      keys = LITERAL_IN[name!]
    // its bodies: an environment's two (xparse's after its argument specification), a command's one (after its
    // optional arguments, or xparse's specification), a \def's one (after its parameter text)
    let i = m.index + m[0].length,
      bodies: [start: number, end: number][] = []
    const xparse = /Document(?:Environment|Command)/.test(m[0]),
      env = m[1] !== undefined || m[2] !== undefined
    if (m[5] !== undefined) {
      // (a parameter text holds no brace: #1, a delimiter)
      for (const end = Math.min(text.length, i + 200); i < end && text[i] !== '{'; ) i++
    } else {
      i = skipBlank(text, i)
      if (xparse) {
        const e = groupEnd(text, i)
        if (e < 0) continue
        i = skipBlank(text, e)
      } else for (let n = 0; n < 2; n++) i = skipBlank(text, optionalEnd(text, i))
    }
    for (let n = 0; n < (env ? 2 : 1); n++) {
      i = skipBlank(text, i)
      const e = groupEnd(text, i)
      if (e < 0) break
      bodies.push([i + 1, e - 1])
      i = e
    }
    for (const [a, b] of bodies) {
      const body = text.slice(a, b)
      // the spans of the body no literal is wrapped in
      const off: [start: number, end: number][] = []
      for (const x of body.matchAll(NOT_TEXT)) {
        let j = x.index + x[0].length
        if (x[0] === '\\csname') {
          const e = body.indexOf('\\endcsname', j)
          off.push([x.index, e < 0 ? body.length : e])
          continue
        }
        for (let n = 0; n < 2; n++) {
          j = skipBlank(body, optionalEnd(body, skipBlank(body, j)))
          const e = groupEnd(body, j)
          if (e < 0) break
          off.push([x.index, e])
          j = e
        }
      }
      for (const key of keys!) {
        const words = NAME_ENGLISH[key].split(' ').join(String.raw`\s+`)
        for (const l of body.matchAll(new RegExp(String.raw`(?<![\\A-Za-z@])${words}(?![A-Za-z@])`, 'g'))) {
          if (off.some(([s, e]) => l.index >= s && l.index < e)) continue
          edits.push([a + l.index, a + l.index + l[0].length, key])
        }
      }
    }
  }
  if (!edits.length) return text
  edits.sort((x, y) => y[0] - x[0])
  let out = text,
    last = Infinity
  for (const [s, e, key] of edits) {
    if (e > last) continue
    out = `${out.slice(0, s)}\\axtnma{${key}}${out.slice(s, e)}\\axtnmb{${key}}${out.slice(e)}`
    last = s
  }
  return out
}
/** a line TeX logs for an error: `! …`, or `<file>:<line>: …` under -file-line-error; and a character it set no glyph for in
 *  \\nullfont, which a box is in only where a sample left TeX's state broken past what PROBE_UNWIND closes (a picture's own
 *  \\nullfont, in its box): that box's answer is none, never a box that sets no ink, nor one a mark leaves as it was */
const TEX_ERROR = /^(?:! |[^\s:]+:\d+: |Missing character: There is no .* in font nullfont!$)/
/**
 * What TeX answered, from the probe's log: per sample's command, its code a follower (FOLLOWERS), for layoutMarking's
 * `switches`. A box TeX logged an error in (after its `punct-at` row, before the next row) answers nothing: an error in
 * the box as the paper sets it or with `{}` leaves the follower no answer at all (`x`); in the box with its opening mark,
 * no mark (2); in the box with both marks, no closing mark (1); in a second call's, none between (2); in either box of a 3's
 * pair, no mark (2). A sample with no
 * row (the probe stopped short of it), a row of another shape is no answer at all. layoutMarking sets
 * no mark where there is no answer. And per look-ahead pair (aheadSamples, by its rows `ahead`), its key (aheadKey) and its
 * one code: an error in the box let go or as the paper sets it no answer (`x`), in the one with the two openings or the one
 * asking what the list ends with 2, in the one with every mark at most 1. `proof`: the answers read as a statement of what TeX
 * set (joinedPieces), where an error in the box with the two openings or the one asking what the list ends with answers nothing
 * (`x`): the marking's 2 there is the safe side of no answer, not TeX's word that the two are joined
 */
export function readMarkProbe(
  log: string | null | undefined,
  samples: readonly ProbeSample[],
  o: { proof?: boolean } = {},
): Switches {
  const out: Switches = {},
    errored = new Map<string, Set<string>>(),
    listed = samples.filter((s) => !s.ahead),
    ahead = samples.filter((s) => s.ahead) as AheadSample[]
  let at: [box: string, n: string] | null = null
  for (const line of (log ?? '').split('\n')) {
    if (TEX_ERROR.test(line)) {
      if (at) (errored.get(at[0]) ?? errored.set(at[0], new Set()).get(at[0])!).add(at[1])
      continue
    }
    const [r] = readProbe(line)
    if (!r) continue
    if (r.tag === 'punct-at' && r.fields.length === 3) {
      at = [`${r.fields[0]}:${r.fields[1]}`, r.fields[2]!]
      continue
    }
    if (r.tag === 'ahead-at' && r.fields.length === 2) {
      at = [`ahead:${r.fields[0]}`, r.fields[1]!]
      continue
    }
    at = null
    if (r.tag === 'ahead' && r.fields.length === 2) {
      const s = ahead[Number(r.fields[0])],
        code = r.fields[1]!
      if (!s || !/^\d+$/.test(r.fields[0]!) || !/^[012]$/.test(code)) continue
      const bad = errored.get(`ahead:${r.fields[0]}`)
      out[s.key] = !bad
        ? code
        : bad.has('w') || bad.has('a')
          ? 'x'
          : bad.has('d') || bad.has('g')
            ? o.proof
              ? 'x'
              : '2'
            : code === '2'
              ? '2'
              : '1'
      continue
    }
    if (r.tag !== 'punct' || r.fields.length !== 2) continue
    const i = r.fields[0],
      s = listed[Number(i)],
      codes = r.fields[1]!
    if (!s || !/^[01234]+$/.test(codes) || codes.length !== FOLLOWERS.length) continue
    out[s.command] = [...codes]
      .map((c, j) => {
        const bad = errored.get(`${i}:${j}`)
        if (!bad) return c
        if (bad.has('a') || bad.has('b')) return 'x'
        if (bad.has('d') || bad.has('e') || c === '3') return '2'
        return c === '2' ? '2' : '1'
      })
      .join('')
  }
  return out
}

// ---------------------------------------------------------------- the TeX
/**
 * The TeX that goes after MARK_DEF in the marked original. One line, no comment: the paper's lines keep their numbers
 * in the log. Allocates no register and writes to the log one line a unit, its alignment (below), a cell's column class
 * (below), and else nothing: no line of it changes but pdfTeX's warnings of a destination set twice. Each part keeps TeX's
 * lists as the paper's, a destination (a whatsit) beside them:
 * - **The alignment.** For a unit's, a heading's or a cell's end mark (`<i>e`, `h<i>e`, `t<i>e`: its line names it as the
 *   mark does, `h<i>`, `t<i>`), a message to the log,
 *   `AXT-ALIGN <i> <mode> <lo> <ls> <ro> <rs> <po> <ps>`: the mode TeX is in (p a paragraph, h an \hbox's restricted
 *   horizontal mode, v vertical), and the stretch's order and amount of \leftskip, \rightskip and \parfillskip (readAlign):
 *   the author's own alignment, \centering's both skips infinite and its \parfillskip none. TeX breaks a paragraph's lines
 *   by the skips in force at its \par, not at the mark, so a paragraph's are read once it ends (a one-shot para/after hook
 *   set at the mark): `{\centering text}` and a blank line is set justified, the group closed before the paragraph ended.
 *   The paragraph is the next to end at the mark's group level or below, or one ending deeper inside ordinary groups (a
 *   list's \par, a font's group) whose groups close back to it in vertical mode, each followed by \aftergroup: one ending
 *   inside a box, a note or a cell is one inside the unit, and the hook waits for the next. A paragraph a box's close ends
 *   (a \vbox, \vtop, \insert or \vcenter closed in horizontal mode) TeX ends itself, with no \par where LaTeX sets no
 *   \partokencontext (TeX Live 2023's LaTeX: elsarticle's abstract,
 *   `\global\setbox\absbox=\vbox\bgroup … \egroup`), so no para/after hook runs for it: that box is watched where it closes
 *   (\aftergroup in the innermost box group, reached through ordinary groups as the paragraph goes on; none at the bottom
 *   level, where only a \par ends a paragraph), and where it closes before a \par has told the paragraph's skips, the skips
 *   at the mark are written, nothing of the unit being set after it. Each end mark's reading is written once (a serial), so
 *   the hook that runs later at another paragraph's \par writes nothing: it wrote the keywords' \raggedright for
 *   2608.16117v1's abstract. In an \hbox, or after the paragraph ended (v), the skips at the mark. Through \message, hooks
 *   and \aftergroup, which put nothing in any list
 * - **The cell's column.** A cell of an l, c or r column is set in TeX's restricted horizontal mode, an \hbox's, whose skips
 *   tell nothing: where it goes in its column is its template's \hfil, on the side or sides the slack goes, which a macro
 *   cannot read (it sees the last node of its list alone, and the template's right side comes after the cell's last mark).
 *   So the class LaTeX built the template from rides on the template itself: every \@mkpream (LaTeX's tabular and array,
 *   array.sty's, longtable, tabularx, colortbl, siunitx's S, which is array's c; \multicolumn's own spec) has each
 *   column's template end in `\axt@te{<\@chnum>}` (0 c, 1 l, 2 r, 3 m, 4 p, 5 b: LaTeX's reading of the column's letter
 *   after \newcolumntype and *{n}{…}), wrapped at begindocument/end over whatever \@mkpream and \@classz the packages left,
 *   and appended with what the preamble holds left unexpanded: REVTeX's ltxutil appends its templates' tokens unexpanded, its
 *   own macros run in each cell (\array@row@rst, \cell@font), and expanded once more at the build they set the template's
 *   alignment box there, and TeX never ended the table (revtex4's 1007.0072v1, 2610.20507v1, 2610.21288v1 hung). A \@mkpream
 *   entered while one runs leaves \@classz as it finds it, already wrapped: taken again as the class to wrap, the wrapper
 *   would call itself.
 *   A cell's start mark (`t<i>s`) defines its index in its own cell's group, carried out through the groups around the
 *   mark (the paper's braces, a template's \begingroup, colortbl's box, a p column's \vtop) by \aftergroup to the
 *   innermost alignment entry's (\currentgrouptype 6), never past it; the template's end writes `AXT-CELL <i> <class>`
 *   where the index is defined at its own group level, so that a cell of a tabular inside the cell, whose group is deeper,
 *   never writes the outer cell's. A cell no template of LaTeX's sets (a plain \halign, tabularray's tblr) writes none.
 *   A unit that is no cell's but set in one — an author block's name or place, each a row of the tabular LaTeX's \maketitle,
 *   NeurIPS's \And or a class sets it in (1706.03762v7's eight authors: AXT-ALIGN said `h` and nothing more, and its names and
 *   places were laid from their starts, centred only where the ink happened to read so) — states the same: its start mark's
 *   index carried out by \aftergroup through ordinary groups alone (a brace group, \begingroup: \axt@agplain, as the
 *   paragraph's end is followed), never past a box, a \noalign, math or a note, where the unit is no line of the cell's or the
 *   token would land where TeX reads none (longtable's caption in its \noalign) — but a box the column's template sets around
 *   the content: colortbl's \setbox\z@\hbox, which it \unhbox-es into the cell (xcolor's `table`, 2411.13093v4: no unit of its
 *   author block stated a class), whose content is the cell's line all the same. \axt@cl, before each column's content (array's
 *   \insert@column wrapped while \@classz builds the column; \protected, a preamble expanded again keeps it), notes the
 *   content's level, and a box group at or above it is the template's (\axt@agtbox); a box below it is the paper's, and the
 *   template's end forgets the level, so that after a table set in the cell none is passed; the template's end writes it for each unit
 *   that reaches it (\axt@tel: several units share the cell's line, 2411.13093v4's names apart by \quad and a \thanks between
 *   two), the class placing that line, which the lay runs as one where its members state it alike (rowLinesOf); none where a
 *   cell's own unit shares the line. Before, two units wrote none: the lay had no line of several members then, and each,
 *   given the class, would have been set on its own middle.
 *   Assignments, \aftergroup and \message: no node
 * - **The cell's end** (docs/PDF-READER.md §18.74). An element's ink is what TeX set
 *   between its two points; where TeX gives it no closing point, it ends where TeX ends what the element stands in, never later,
 *   and for a piece of a table cell that is the cell's end. A cell's end mark goes after its last text, and a piece after it whose
 *   opening mark stands alone (its source ends in a control word, or its class may read ahead) had no bound but the next mark,
 *   the next unit's start: past the cell's end, the row's other entries, the rules between the columns and under the row
 *   (2610.21176v1 p13's `\checkmark` owned the table's bottom rule). So the template's end sets a point, `t<i>x`, where it
 *   writes AXT-CELL (the cell's index defined at its own group level): a destination and its point, after the template's v-part
 *   and every \unskip of LaTeX's, array's and colortbl's, before the column rule and the inter-column material after it, the
 *   next entry, a \\'s rules; a whatsit at the end of the cell's box, which moves no glyph or rule (layout-cell-cases.mjs: every
 *   preamble kind under both years and four engines, its end cases; under dvipdfmx the text run it splits is placed anew by the
 *   writer, nearer TeX's place). The marking names it among the ends of its cell's pieces (followsOf), and the stream's reading
 *   stops there (stream.ts ownedOf). A cell no template of LaTeX's sets (tblr, a plain \halign) states none, nor a p column of
 *   LaTeX's own tabular with array.sty not loaded, whose template latex.ltx's \@classv builds where \axt@mkw wraps \@classz
 *   alone (no AXT-CELL there either): those are read to the next mark. No pending mark is flushed there (\axt@dest, not \axt@mark)
 * - **The gate.** No mark is set while TeX sets a contents list or a list of figures or tables (\@starttoc, global: the
 *   list is read in a group), nor in the output routine (\@outputpage: its running heads, local to the routine's group).
 *   MARK_DEF's own \axtmark is gated too, so a caption's start mark is set where its float is and not first in the list
 *   of figures (2307.16209: 29 of 36 captions placed in it); the columns it notes are noted all the same.
 * - **The destination.** pdfTeX and LuaTeX set it as a FitR of no size, not MARK_DEF's XYZ: inside \pdfsetmatrix (a
 *   \resizebox) pdfTeX reckons an XYZ destination from a size it never sets, and a cell's mark landed 7 pt off its glyph,
 *   or 3,000 pt off its page, as the memory before it had it. PDF.js gives either as [page, kind, x, y, …].
 * - **\axtpma{name}, before a placeholder.** In horizontal mode the glue, penalties and kerns that end the list — the
 *   space before the placeholder, a tie's penalty and space, an italic correction — are taken off, the mark set against
 *   the last letter (\relax first: TeX sets the word before only once a command that does not expand comes), and each put
 *   back: a citation command that takes the space off (cite.sty's \unskip) and tests the penalty before it sees them as
 *   before, and no glue becomes a place to break that was not one. Never past a kern of nothing: LaTeX ends its leaders
 *   with one (\dotfill, \hrulefill), and leaders put back as glue lose their dots (e-TeX cannot tell them from glue);
 *   leaders with no such kern before a placeholder would still lose them. Glued to a letter, before a formula or a box, the mark
 *   goes in an \hbox: TeX never hyphenates a word a formula or a box follows, and does one a whatsit follows (2608.01890).
 *   On an empty list — the paragraph TeX resumes after a display — it sets nothing, and expands to nothing: a mark there
 *   would keep the empty paragraph between two displays a line, and would end the \ignorespaces amsmath's \] began
 *   (2608.20051, 2608.29782). At a unit's head it is never in vertical mode: patch writes the unit's start mark before
 *   the marks that open the piece it stands in front of (layoutMarking's `opens`), and \leavevmode starts the paragraph,
 *   whatever \everypar or para/begin sets first — a class's run-in heading or name and every mark inside it —, so the
 *   point is set at the start mark's place. Written after its opening mark, the start mark let the opening mark wait in
 *   vertical mode for the next mark set, which a run-in heading sets first: its own marks (2610.19159's "Task
 *   specification." owned by the $\mathcal{T}$ that opens the paragraph after it, until \axt@hold held a heading's and a
 *   babel name's marks) and its placeholders' (2610.21085v1's \paragraph{What $\cand$ is, …} set u44's point at its
 *   $\cand$: the piece $\cand(q)$ owned the heading's text, LOST, and the paragraph was the original's). Elsewhere, in
 *   vertical mode, it looks at the token after it (\futurelet, as \axthpk does): a letter, another character or a math shift,
 *   each of which TeX answers in vertical mode by beginning a paragraph, begins it first (\leavevmode) and the point is set
 *   before the piece's first glyph (a formula first on a centred line after its `\\`, whose two points had both stood after its
 *   glyphs); before anything else (\noindent, \par, \vspace, a display, a group) it waits for the next mark that is set, but a
 *   heading's or a babel name's (\axt@hold), as before. In a box of its own (\ifinner: an \mbox, a cell's box) it is set on
 *   the box's empty list too, as \axthpk's is: no paragraph resumes there after a display (`\mbox{\texttt{…}}`, whose opening
 *   point had been gobbled, its closing one alone).
 * - **\axtpmm{name}, before an inline formula** (its source begins $, \( or \ensuremath): \axtpma, but set on the empty
 *   list too. The formula's math-on node follows the mark at once, so the paragraph TeX resumes after a display is no
 *   empty one either way (no line is made), and no \ignorespaces is cut short of a space it would have skipped: the
 *   native case (lab/pdf/spikes/layout-marks-cases.mjs, 'an inline formula first after a display') holds every item in
 *   place. A display after a display keeps \axtpma's rule: it has no point, and own/stream.ts ownedOf gives its group's ink to the
 *   display before it.
 * - **\axtpmd{name}, before every piece but a display that stands first in the paragraph TeX resumes after a display**,
 *   whatever its class and whether it sets ink (an inline formula there too): \axtpma's, but on the empty list its point is
 *   set in a carrier the paragraph can give back (CARRY_TEX). With \axtpma's gobble there the piece had no opening point, the
 *   display (no closing point) no mark of its unit's next ones, and both their inks were read as the unit's text
 *   (2601.06943v2 p5's `\autoref`, PDF-READER §18.106).
 * - **\axtpm{name}, after one; \axthmark{name}, a heading's.** Set in horizontal mode only; \axtpm after the placeholder's
 *   last ink, its trailing glue, penalties and kerns put back after it, and on an empty list nothing: after a display,
 *   where TeX resumes the paragraph, a mark would open a line of its own where the paragraph ends, and TeX's skip of the
 *   space after a display must see past it, which it does, everything that decides so expanding.
 * - **\axthpk{name}, before a paper's macro at a unit's head** (layoutMarking: the head patch passes over, before the start mark,
 *   whose ink TeX sets there with no mark of its own): its opening point, the start mark its closing one. In horizontal mode it is
 *   \axtpma's (in a box or a cell, on its empty list too: no paragraph resumes there after a display). In vertical mode it waits
 *   for nothing and opens nothing: where TeX's own expansion of the macro, once, begins with a character (`\bert` = `BERT\xspace`),
 *   that character would begin the paragraph, so \leavevmode begins it first (\everypar's material is set as it was) and the
 *   point is set before the character; any other beginning (a declaration, \par, a group, a robust command) sets none, and the
 *   head stays unstated. The expansion is TeX's, the tokens it reads after are those it would read
 * - **\axttg{name}, after a unit's end mark, before a paper's macro the unit ends with that has no mark of its own** (glued to the
 *   unit's last word, right after it, so that the end mark is all that stands between): the end mark its opening point, and a point after the group the macro stands in (\aftergroup, a macro of its
 *   own a name), where nothing reads it: the macro's output and whatever TeX sets before that group ends stand between the two, so
 *   that no glyph between them states that the macro set none. Set in horizontal mode only, as \axtpm
 * - **The italic correction.** Where a mark is set against a letter that has one, an empty \vadjust after the mark says
 *   so, and \/ and LaTeX's \@@italiccorr add that letter's correction, measured when the mark was set, where they find
 *   it: TeX adds none after a whatsit, and cite.sty's [super] (\unskip then \/), \textup's left correction (\eqref),
 *   \textit, \textbf and \emph after their group set it on the letter before (0.14 pt after a "g" in cmr10, 1.45 pt after
 *   an italic "f"). The letter is a character, a ligature, or under XeTeX a word of a font of its own, which is a whatsit
 *   (\lastnodetype 9: TeX's \/ adds no correction after any other whatsit, so one there measures nothing). An adjust
 *   node is nothing to TeX's line breaking, hyphenation and pdfTeX's margin kerning, as a whatsit.
 *   Every \axtmark in horizontal mode does the same, a unit's own as a cell's: a unit that ends inside \emph{…} lost the
 *   correction \emph adds after its group, a quarter point on its line, which a centred line shows as half of it moved
 *   (2610.21880's IEEEtran author block, "Senior Member, IEEE").
 * - **The colour, at each colour piece** (\axtcolour{c<i>.<k>}, layoutMarking: right inside a \textcolor's group, right
 *   after a \color switch): a message to the log, `AXT-COLOUR c<i>.<k> <\current@color>`, the fill the driver paints the
 *   run with where TeX is (readColours): every colour the paper's own TeX accepts, defined anywhere (a body's \definecolor,
 *   a group's \colorlet), mixed (blue!60!black) or by a model, exactly as it is set. Through \message, which puts nothing
 *   in any list, gated as the marks are; nothing where no colour package is loaded. It ends in \ignorespaces: \color ends
 *   in one, which the mark, unexpandable, would stop short of the spaces after it (2503.06072's `\textcolor{red}{ \underline`
 *   moved its URL a space right)
 * - **Nothing written.** Each is robust in every expansion and kept out of every write (GATED_MARKS): where \protect is
 *   not \@typeset@protect it writes itself through unexpanded, so that a class's \protected@edef of a heading keeps it, and
 *   LaTeX's \protected@write lets it gobble in its own group (WRITES_TEX), so that the aux's labels and the contents lists
 *   hold none; a running head (\markboth) keeps it and sets it with every mark off (the output routine's gate); in a PDF
 *   string they are gobbled (\pdfstringdefDisableCommands); nameref's titles, which it keeps as strings, have them
 *   taken out first, at gettitlestring and where nameref sanitizes a title whoever set it (titlesec). What does the work
 *   is \protected, so an expansion (an \edef, a case change's) never runs it, and a case change leaves its name as it is
 *   (l3text's \l_text_case_exclude_arg_tl; TeX's own \uppercase turns its argument's letters, which the gate's \axt@lc
 *   turns back where the name begins with an upper-case letter): a heading set in capitals keeps its marks' names.
 * - **The points.** Beside each destination, a point (POINTS_TEX): a rendering intent named after it, `/axt-<name> ri`,
 *   a \special in each engine (pdfTeX's and LuaTeX's `pdf:direct:`, xdvipdfmx's `pdf:code`), which PDF.js keeps in the operator
 *   list in its place among the glyphs (it drops DP and MP, and splits its text items at a BMC: tokens moved by up to
 *   14 pt) and its text layer passes over. So the content stream gives each piece's own ink between its points
 *   (own/stream.ts ownedOf). And around each column's body (\@cclv in \@makecol, repacked to its own height and depth: a
 *   whatsit adds no height, and one last keeps the box's depth; the opening one with a \penalty10000 after it, for a
 *   whatsit before the body's first glue makes it a place to break, and \vsplit — balance.sty's last page — then takes
 *   an empty column; the closing one after the body's last box, its glue, kerns and penalties taken off and put back
 *   after it, so that no place to break is made or lost, and LaTeX's \@outputbox@removebskip still finds a \vfil
 *   last);
 *   and where a page is shipped with no column's body bracketed since the last (a class whose output routine makes its
 *   columns without \@makecol: revtex4-2's ltxgrid, its \@makecolumn; 24 units of 5 papers of the corpus), around
 *   its text block at LaTeX's \@outputpage, which every LaTeX output routine ships its page by (\@outputbox: the columns with
 *   their footnotes, a vertical box or two columns side by side in a horizontal one, repacked to its own size as the body is),
 *   so that every class's page has its body bracketed; its footnotes are inside that bracket (the debt of #299)
 *   and around each float's finished box (after \@endfloatbox, the box repacked as the body is: a point at the box's
 *   start would give its first paragraph a \parskip), points alone (bs, be, fs, fe and a count kept in a macro): a range
 *   across a page or a column, or one an [h] float is shipped into, is cut to its own.
 *   Every glyph, box and destination where it was (measured 2026-10-06: pdfLaTeX and XeLaTeX to 1e-12 pt on
 *   seven papers; LuaTeX's PDF writer sets the glyphs after a literal by an absolute matrix, ≤ 0.011 pt off: accepted)
 * What no TeX here can keep: a font kern between a heading's last letter and a full stop its class adds by expansion
 * (acmart's \@addpunct, amsart's and IEEEtran's run-in heads; 0.09 to 1.22 pt on that line, accepted), and a
 * punctuation mark a package sets before a citation or a call by looking past it (natmove, cite.sty's super, biblatex's
 * \autocite, fnpct) — where TeX's answer to the mark probe takes the marks off (layoutMarking's `switches`). pdfTeX may
 * draw a virtual font's glyph after a whatsit off where TeX set it; no corpus paper's TeX boxes show it
 */
/**
 * The classes of the points (POINTS, and the cell's end LAYOUT_TEX sets through \\axt@dest), each by the names its points
 * are given, and whether it is `optional` (PDF-READER §19.7): a class that states a fact of TeX's
 * typesetting the instrument can also read, less exactly, from the page, and from which no unit's ownership or text is read.
 * A marked compile that dies only with more of our points in its node lists (2610.30769v1 under pdfTeX 1.40.28) is asked
 * again without the optional classes' TeX; every other class stays, so what is owned and what is read as text is read as
 * ever. The paragraph ends are optional: what they state, the alignment TeX broke a paragraph by and where it ended, the
 * page's lines state too; so are the forced breaks' points (PDF-READER §18.77, STATEMENTS_TEX's): where TeX ended a line,
 * which the page's lines state less exactly. A cell's end (§18.74's `t<i>x`) is not: ownership reads where a cell's piece ends
 * from it. A class added later says which it is
 */
export const POINT_CLASSES = {
  /** each column's body and a text block shipped whole, `bs<n>` and `be<n>` with its AXT-BODY statement: a glyph's body */
  body: { names: /^b[se]\d+$/, optional: false },
  /** each float's box, `fs<n>` and `fe<n>`, and `fn<n>` beside a float of a type with no counter: what a float holds */
  float: { names: /^f[sen]\d+$/, optional: false },
  /** a caption's label where TeX sets it, `ka<n>` */
  caption: { names: /^ka\d+$/, optional: false },
  /** a pgf picture's own box, `zs` and `ze`: a figure's text between them */
  picture: { names: /^z[se]$/, optional: false },
  /** where TeX begins a front matter environment after the author block, `fm<n>`: the block's end */
  front: { names: /^fm\d+$/, optional: false },
  /** a biblatex entry's start, `bi<n>`, and a printed bibliography's end, `bz<n>`: one entry a unit */
  bibliography: { names: /^b[iz]\d+$/, optional: false },
  /** a paragraph's start, `q<n>` in its indentation box: the ledger's blocks */
  'para-start': { names: /^q\d+$/, optional: false },
  /** a paragraph's end with the alignment TeX broke it by, `qe<n><code>` */
  'para-end': { names: /^qe\d+[clrj]$/, optional: true },
  /** a display's ink and the text inside it, `dps`/`dpe`, `dts`/`dte`, `dms`/`dme` with its number */
  display: { names: /^d(?:ps|pe|ts|te|ms|me)\d+$/, optional: false },
  /** a table cell's end, `t<i>x` (LAYOUT_TEX's \\axt@cellend, through \\axt@dest): where a cell's piece ends */
  'cell-end': { names: /^t\d+x$/, optional: false },
  /** where TeX ends a line at a forced break, `kb<n>` (STATEMENTS_TEX's BREAKS_TEX, after \\@gnewline's \\unskip): the line
   *  TeX ended there, which the page's lines state too, less exactly; kept apart from the marks' points (ink.ts `breaks`) */
  'forced-break': { names: /^kb\d+$/, optional: true },
  /** the point beside each destination of the marks' own (a unit's start and end, a placeholder's, a name's, a call's, a
   *  figure's frame): every name no other class gives */
  mark: { names: /^/, optional: false },
} as const satisfies Record<string, { names: RegExp; optional: boolean }>
/** a class of the points (POINT_CLASSES) */
export type PointClass = keyof typeof POINT_CLASSES
/** the class of a point by its name: the first whose names it is of (`mark`, every name, last) */
export const pointClassOf = (name: string): PointClass =>
  (Object.keys(POINT_CLASSES) as PointClass[]).find((c) => POINT_CLASSES[c].names.test(name))!

/**
 * TeX's primitives that set, read or take off a list's nodes, kept under names of ours (`\\axt@@<name>`) where LAYOUT_TEX
 * begins, before the class and every package: a public name is any package's to redefine (varwidth's \\special and \\pdfliteral,
 * ulem's \\hskip and \\penalty, lineno's \\vadjust: PDF-READER §18.134), and what a mark takes off a list by a primitive it puts
 * back by one. The marks' TeX is written with the public names and read through `own`. Public on purpose: \\special, which a
 * package that must wrap a list's whatsits replaces with one that does (varwidth's); \\write and \\message, which a package that
 * sets a table twice turns off (tabularx's trials); the four CARRY_TEX wraps itself (\\raise, \\lower, \\unhbox, \\unhcopy)
 */
const OWN =
  'pdfdest pdfextension pdfsavepos savepos vadjust hskip vskip kern penalty unskip unkern unpenalty lastnodetype lastskip lastkern lastpenalty parshape'.split(
    ' ',
  )
const OWN_NAME = new RegExp(`\\\\(${OWN.join('|')})(?![A-Za-z@])`, 'g')
const OWN_TEX = OWN.map((n) => `\\let\\axt@@${n}\\${n}`).join('')
/** the TeX with those names in the public ones' place (a string's, or a template's raw text) */
const own = (tex: string | TemplateStringsArray, ...given: string[]): string =>
  (typeof tex === 'string' ? tex : String.raw(tex, ...given)).replace(OWN_NAME, '\\axt@@$1')
/** the points (LAYOUT_TEX's last part), each part of its TeX with its class (POINT_CLASSES; null: shared, the point's own
 *  definition and the bodies' and floats' count): `\\axt@point{name}` in each engine, beside each destination; around each column's
 *  body and each float's box; inside each pgf picture's own box (a TikZ or pgfplots picture: `zs` after pgf's
 *  \\pgfsys@beginpicture, `ze` before its \\pgfsys@endpicture, so that nothing outside the box moves), the figure's text between
 *  them (locate/figure-text.ts); at each paragraph's start (`q<n>`, inside its indentation box) and at its end with TeX's
 *  alignment of it (`qe<n><code>`, ink.ts PARA_END) */
const ROWS: readonly (readonly [PointClass | null, string])[] = [
  [
    null,
    '\\ifdefined\\XeTeXrevision\\def\\axt@point#1{\\special{pdf:code /axt-#1 ri}}\\else\\ifdefined\\pdfextension\\def\\axt@point#1{\\special{pdf:direct:/axt-#1 ri}}\\else\\ifdefined\\pdfliteral\\def\\axt@point#1{\\ifnum\\pdfoutput>0 \\special{pdf:direct:/axt-#1 ri}\\fi}\\else\\def\\axt@point#1{}\\fi\\fi\\fi',
  ],
  ['mark', '\\let\\axt@destonly\\axt@dest\\def\\axt@dest#1{\\axt@destonly{#1}\\axt@point{#1}}'],
  [null, '\\gdef\\axt@bn{0}\\def\\axt@bump{\\xdef\\axt@bn{\\the\\numexpr\\axt@bn+1\\relax}}'],
  [
    'body',
    '\\def\\axt@vtake{\\ifcase\\numexpr\\lastnodetype-10\\relax\\or\\expandafter\\axt@vtg\\or\\expandafter\\axt@vtk\\or\\expandafter\\axt@vtp\\fi}\\def\\axt@vtg{\\edef\\axt@vback{\\vskip\\the\\lastskip\\relax\\axt@vback}\\unskip\\axt@vtake}\\def\\axt@vtk{\\edef\\axt@vback{\\kern\\the\\lastkern\\relax\\axt@vback}\\unkern\\axt@vtake}\\def\\axt@vtp{\\edef\\axt@vback{\\penalty\\the\\lastpenalty\\relax\\axt@vback}\\unpenalty\\axt@vtake}',
  ],
  // (each bracketed body's statement, at the point that opens it, `AXT-BODY <n> <side> <\\columnwidth> <\\textwidth> <x>`: the
  // column it is (1 the left one, 2 the right one, LaTeX's \\if@firstcolumn where \\if@twocolumn; 0 a one-column page's body,
  // or a text block its class shipped whole) and where TeX shipped the body's box, its left edge (\\pdflastxpos, LuaTeX's
  // \\lastxpos, in sp from the page's left: zref-savepos's primitives, in every engine and mode), the page's text frame as TeX
  // set it (packages/engine/src/marks/channels.ts readBodies). Then `<depth>`: the depth of the text block's bottom under the
  // page's top edge as LaTeX's \\@outputpage ships it, an inch, \\voffset, \\topmargin, the head's \\headheight and
  // \\headsep, then \\textheight: TeX's text block bottom, under which no line of a column's text stands (the borrowing rule,
  // PDF-READER §18.11), a dimension and no position, so the same in every engine. A \\write delayed to the shipout beside a saved
  // position: two whatsits beside the point, before its \\penalty10000, so that no place to break is made or lost and nothing
  // moves; written to the log alone)
  [
    'body',
    '\\ifdefined\\pdflastxpos\\def\\axt@savepos{\\pdfsavepos}\\def\\axt@lastx{\\the\\pdflastxpos}\\else\\ifdefined\\lastxpos\\def\\axt@savepos{\\savepos}\\def\\axt@lastx{\\the\\lastxpos}\\else\\let\\axt@savepos\\relax\\let\\axt@lastx\\@empty\\fi\\fi',
  ],
  [
    'body',
    '\\def\\axt@body#1{\\axt@savepos\\edef\\axt@bw{\\noexpand\\write-1{AXT-BODY \\axt@bn\\space#1 \\the\\columnwidth\\space\\the\\textwidth\\space\\noexpand\\axt@lastx\\space\\the\\dimexpr1in+\\voffset+\\topmargin+\\headheight+\\headsep+\\textheight\\relax}}\\axt@bw}',
  ],
  ['body', '\\newif\\ifaxt@bodied'],
  [
    'body',
    '\\ifdefined\\AddToHook\\AddToHook{cmd/@makecol/before}{\\ifvoid\\@cclv\\else\\axt@bump\\begingroup\\boxmaxdepth\\dp\\@cclv\\global\\setbox\\@cclv\\vbox to\\ht\\@cclv{\\axt@point{bs\\axt@bn}\\axt@body{\\if@twocolumn\\if@firstcolumn1\\else2\\fi\\else0\\fi}\\penalty\\@M\\unvbox\\@cclv\\let\\axt@vback\\@empty\\axt@vtake\\axt@point{be\\axt@bn}\\axt@vback}\\endgroup\\global\\axt@bodiedtrue\\fi}\\fi',
  ],
  [
    'body',
    '\\ifdefined\\AddToHook\\AddToHook{cmd/@outputpage/before}{\\ifaxt@bodied\\else\\ifvoid\\@outputbox\\else\\axt@bump\\begingroup\\ifvbox\\@outputbox\\boxmaxdepth\\dp\\@outputbox\\global\\setbox\\@outputbox\\vbox to\\ht\\@outputbox{\\axt@point{bs\\axt@bn}\\axt@body{0}\\penalty\\@M\\unvbox\\@outputbox\\let\\axt@vback\\@empty\\axt@vtake\\axt@point{be\\axt@bn}\\axt@vback}\\else\\global\\setbox\\@outputbox\\hbox to\\wd\\@outputbox{\\axt@point{bs\\axt@bn}\\axt@body{0}\\unhbox\\@outputbox\\axt@point{be\\axt@bn}}\\fi\\endgroup\\fi\\fi\\global\\axt@bodiedfalse}\\fi',
  ],
  // (a float of a type that has no counter, `fn<n>` beside its `fs<n>`, in its own box: \\c@\\@captype undefined where its box
  // ends, so that no \\caption can number it and TeX says it is no figure, table or algorithm: NeurIPS's \\@float{noticebox},
  // ICML's \\@float{copyrightbox}, which define \\ftype@<type> alone. The ledger reads its text as the page's own outside the
  // bodies, a note (PDF-READER §18.34))
  [
    'float',
    '\\def\\axt@fnpt{\\ifdefined\\@captype\\ifcsname c@\\@captype\\endcsname\\else\\axt@point{fn\\axt@bn}\\fi\\fi}',
  ],
  [
    'float',
    '\\AtBeginDocument{\\ifdefined\\@endfloatbox\\let\\axt@efb\\@endfloatbox\\def\\@endfloatbox{\\axt@efb\\ifvoid\\@currbox\\else\\axt@bump\\begingroup\\boxmaxdepth\\dp\\@currbox\\global\\setbox\\@currbox\\vbox to\\ht\\@currbox{\\axt@point{fs\\axt@bn}\\axt@fnpt\\unvbox\\@currbox\\axt@point{fe\\axt@bn}}\\endgroup\\fi}\\fi}',
  ],
  // (a caption's label where TeX sets it, `ka<k>` before it: every caption maker is handed its label, \\fnum@<type>, as an
  // argument of its own — LaTeX's \\@caption, caption.sty's and every class's to \\@makecaption (#1), longtable's to
  // \\LT@makecaption (#2), float.sty's to its styles' \\floatc@plain and \\floatc@ruled (#1), algorithm2e's to
  // \\algocf@captiontext (#1), caption.sty's every path, a sub-caption's (subcaption sets \\@makecaption to its own inside a
  // subfigure) and a rotated one's too, to \\caption@@make (#1) —, so each of them, once the document begins, hands its original
  // the label with the point
  // before it; a class that sets its caption maker inside its float's environment, after the document began (Elsevier's
  // cas-common: \\@makecaption its figure's or its table's own at the environment's start, 2610.21084v1), has it wrapped again
  // as each float begins (\\@xfloat, every float's way in, its arguments passed on untouched), in the float's own group: an
  // assignment, no node, nothing where the maker is a wrapper already. A wrapper assigns and expands nothing before the original runs (longtable's sets its \\multispan first), the
  // label's own tokens and parameters as they were (algorithm2e's \\fnum@algocf reads one). Two makers of one caption
  // (caption.sty's \\@makecaption hands its label on to \\caption@@make) set two points side by side, nothing between them. Typeset only (\\protect
  // \\@typeset@protect: nothing in a moving argument or a file); in vertical mode it waits for the paragraph the label begins
  // (LaTeX's para/begin, once), so that no node is put on a vertical list; never while the gate is off (a list of figures, the
  // output routine). A measured copy's point goes with its box: the label TeX ships carries one. The label is what TeX set from
  // the point to the caption's start mark, whatever line it stands on (own/own.ts, PDF-READER §18.34))
  [
    'caption',
    '\\gdef\\axt@kn{0}\\newif\\ifaxt@kwait\\def\\axt@kpt{\\xdef\\axt@kn{\\the\\numexpr\\axt@kn+1\\relax}\\axt@point{ka\\axt@kn}}\\def\\axt@klate{\\ifaxt@kwait\\global\\axt@kwaitfalse\\ifaxt@off\\else\\ifhmode\\axt@kpt\\fi\\fi\\fi}',
  ],
  [
    'caption',
    '\\protected\\def\\axt@ka{\\ifaxt@off\\else\\ifhmode\\axt@kpt\\else\\ifvmode\\ifdefined\\AddToHookNext\\ifaxt@kwait\\else\\global\\axt@kwaittrue\\AddToHookNext{para/begin}{\\axt@klate}\\fi\\fi\\fi\\fi\\fi}\\def\\axt@kf{\\ifx\\protect\\@typeset@protect\\axt@ka\\fi}',
  ],
  [
    'caption',
    '\\long\\def\\axt@kmcw#1#2{\\axt@kmc{\\axt@kf#1}{#2}}\\long\\def\\axt@kmfw#1#2{\\axt@kmf{\\axt@kf#1}{#2}}\\def\\axt@kmfr{\\ifdefined\\@makecaption\\ifx\\@makecaption\\axt@kmcw\\else\\ifx\\@makecaption\\axt@kmfw\\else\\let\\axt@kmf\\@makecaption\\let\\@makecaption\\axt@kmfw\\fi\\fi\\fi}',
  ],
  [
    'caption',
    '\\ifdefined\\AddToHook\\AddToHook{begindocument/end}{\\ifdefined\\@makecaption\\let\\axt@kmc\\@makecaption\\let\\@makecaption\\axt@kmcw\\fi\\ifdefined\\@xfloat\\let\\axt@kxf\\@xfloat\\def\\@xfloat{\\axt@kmfr\\axt@kxf}\\fi\\ifdefined\\LT@makecaption\\let\\axt@klt\\LT@makecaption\\long\\def\\LT@makecaption#1#2#3{\\axt@klt#1{\\axt@kf#2}{#3}}\\fi\\ifdefined\\floatc@plain\\let\\axt@kfp\\floatc@plain\\long\\def\\floatc@plain#1#2{\\axt@kfp{\\axt@kf#1}{#2}}\\fi\\ifdefined\\floatc@ruled\\let\\axt@kfr\\floatc@ruled\\long\\def\\floatc@ruled#1#2{\\axt@kfr{\\axt@kf#1}{#2}}\\fi\\ifdefined\\algocf@captiontext\\let\\axt@kac\\algocf@captiontext\\long\\def\\algocf@captiontext#1#2{\\axt@kac{\\axt@kf#1}{#2}}\\fi\\ifdefined\\caption@@make\\let\\axt@kcc\\caption@@make\\long\\def\\caption@@make#1#2{\\axt@kcc{\\axt@kf#1}{#2}}\\fi}\\fi',
  ],
  [
    'picture',
    '\\AtBeginDocument{\\ifdefined\\pgfsys@beginpicture\\let\\axt@pgfbp\\pgfsys@beginpicture\\def\\pgfsys@beginpicture{\\axt@pgfbp\\axt@point{zs}}\\let\\axt@pgfep\\pgfsys@endpicture\\def\\pgfsys@endpicture{\\axt@point{ze}\\axt@pgfep}\\fi}',
  ],
  // (where TeX begins a front matter environment after the author block, `fm<n>`: the abstract, the keywords, IEEEtran's index
  // terms, the role table's environments of the front matter that are no author's (source/arg-roles.ts FRONT_ROLES
  // env:abstract, env:keywords, env:IEEEkeywords). A class may set the element's heading from a literal of its own, no babel name
  // (spconf's "ABSTRACT", jmlr's "Abstract"), which the stream alone cannot tell from the author block's own last lines: the
  // point is the block's end TeX states (packages/engine/src/locate/author-block.ts). Armed at the environment's before hook
  // (LaTeX's env/<name>/before, run by \\begin before the environment's own code) and set at the start of the next paragraph TeX
  // begins (para/begin), the element's heading or its text, as a babel name's start in vertical mode waits: never a node of the
  // main vertical list, where \\lastskip, which \\addvspace reads, and the places to break would move, and from which TeX
  // takes nothing back (1706.03762v7's \\begin{abstract} after a penalty already on the page: "You can't use \\unpenalty in
  // vertical mode"). One the environment sets in a box it keeps (elsarticle's \\absbox) is set in that box, where its heading
  // is; one whose environment keeps its text for the title block (acmart's, REVTeX's abstract) is disarmed where \\maketitle
  // runs first, by a wrapper of ours: LaTeX hangs no generic hook on a \\maketitle that is \\relax once the document begins (a
  // class that has set its title by then) nor on one it cannot read again, and says so in every compile; protected, as a class
  // may store the command in an \\edef before it runs it. From \\begin{document} on, a count kept in a macro, while the gate is on)
  [
    'front',
    '\\newif\\ifaxt@fmwait\\gdef\\axt@fm{0}\\def\\axt@fmpt{\\ifaxt@off\\else\\xdef\\axt@fm{\\the\\numexpr\\axt@fm+1\\relax}\\axt@point{fm\\axt@fm}\\fi}\\def\\axt@fmarm{\\ifhmode\\axt@fmpt\\else\\global\\axt@fmwaittrue\\fi}\\ifdefined\\AddToHook\\ifdefined\\IndentBox\\AddToHook{begindocument/end}{\\AddToHook{env/abstract/before}{\\axt@fmarm}\\AddToHook{env/keywords/before}{\\axt@fmarm}\\AddToHook{env/IEEEkeywords/before}{\\axt@fmarm}\\@ifundefined{maketitle}{}{\\let\\axt@fmmt\\maketitle\\protected\\def\\maketitle{\\global\\axt@fmwaitfalse\\axt@fmmt}}\\AddToHook{para/begin}{\\ifaxt@fmwait\\global\\axt@fmwaitfalse\\axt@fmpt\\fi}}\\fi\\fi',
  ],
  // (each biblatex entry's start, `bi<n>` where \\printbibliography sets it: biblatex's per-entry hook, run after the list's \\item,
  // the entry's paragraph begun there first, so that a numeric style's label, which the \\item sets, stands before the point, a count
  // kept in a macro. The printed bibliography is biber's data and no text of the source: the ledger cuts it one entry a unit by
  // these (locate/ledger.ts), whose class the references' toggle governs; 2610.35877v1's was orphan text, always translated.
  // And each bibliography's end, `bz<n>` after its last entry n (biblatex's \\blx@endbibliography, before the list's end, where
  // \\endtrivlist's \\unskip and the paragraph's end would take the entry's last glues: taken before the point instead, as many),
  // so that the next bibliography's heading of a title of its own is no entry's)
  [
    'bibliography',
    '\\ifdefined\\AddToHook\\AddToHook{begindocument/end}{\\ifdefined\\blx@bibitem\\gdef\\axt@bi{0}\\gappto\\blx@hook@bibitem{\\axt@bipt}\\let\\axt@blxeb\\blx@endbibliography\\def\\blx@endbibliography{\\ifhmode\\unskip\\unskip\\axt@point{bz\\axt@bi}\\fi\\axt@blxeb}\\fi}\\fi\\def\\axt@bipt{\\leavevmode\\xdef\\axt@bi{\\the\\numexpr\\axt@bi+1\\relax}\\axt@point{bi\\axt@bi}}',
  ],
  // (each paragraph's start, q<n> at LaTeX's para/begin, inside its indentation box: \\IndentBox, not yet put back, wrapped
  // whole with the point before it, of its size; never a node of the paragraph's own, which would make a paragraph whose
  // indent a \\lastbox takes (wrapfig's \\WF@floathand, then \\@@par) or a \\noindent before $$ not empty, a line
  // of its own: 2609.26457 p8 on TeX Live 2023. A paragraph with no indent (\\noindent, an \\item's, the first
  // after a heading whose class takes it) carries none and reads as the one before; the ledger's blocks, orphan-text.md §4)
  [
    'para-start',
    '\\gdef\\axt@pq{0}\\ifdefined\\AddToHook\\ifdefined\\IndentBox\\AddToHook{para/begin}{\\ifvoid\\IndentBox\\else\\xdef\\axt@pq{\\the\\numexpr\\axt@pq+1\\relax}\\global\\setbox\\IndentBox\\hbox{\\axt@point{q\\axt@pq}\\box\\IndentBox}\\fi}\\fi\\fi',
  ],
  // (each paragraph's end, `qe<n><code>` at LaTeX's para/end: in horizontal mode, before TeX breaks the paragraph, so with the
  // \leftskip, \rightskip and \parfillskip it breaks it by (`code` readAlign's: c centred, l flush left, r flush right, j
  // justified, of their stretch's order and amount, \axt@pecode). Placed right after the paragraph's last node of content: its
  // one last glue (which TeX's line breaking takes away), then its kerns and penalties after that
  // content (an italic correction, amsart's caption kern, a \nobreak), are taken off, the point set, and they are put back after
  // it in their order, so that TeX breaks the lines as before and a class that strips them off a line it takes back finds them
  // (\axt@pepop). A paragraph's end is a fact of TeX's mode, not of the node its list ends in: the point is set whatever node
  // then ends the list (a character, a rule, an insertion, a mark, a whatsit (hyperref's link end and colour pop after a
  // footnote's mark, the point of an element of ours, a unit's end mark), an adjustment, a discretionary, a formula), but where
  // it would make TeX build a line it does not build: on an empty list (TeX builds none for an empty paragraph) and on a list
  // that still ends in a glue (a paragraph ending in \\, `\hfil\break` and the line's space, whose last line the point would
  // make a line of its own: 2602.23285v2; and a leaders' glue, which \hskip cannot put back). A whatsit, an adjustment and a
  // discretionary state an end as any node does: else a paragraph that ends in a footnote under hyperref's colour links or in
  // an element's point states no end, and the unit's paragraph after it runs on from it (2111.09276v1 p5, docs/PDF-READER.md
  // §18.66; lab/pdf/spikes/para-end-cases.mjs, with microtype, moves no glyph). A list that ends in a box (an \hbox, a \vbox)
  // states none still, for a debt and not a rule: with points after boxes as well as after whatsits, pdfTeX 1.40.28 segfaults on
  // 2610.30769v1 (a link of the paper's own that ends in another nesting level than it starts, which its own compile warns of;
  // the crash follows the node list's memory, no one point causes it), and a paper the reader serves is not refused. Its cost: an
  // end after a box tells the alignment of a unit TeX set in it (marks/channels.ts boxedAlignOf), right where read: five members
  // of two papers are read "justified" where the page centres them (2610.21313v1's affiliation 7, 2610.42112v1's author 1 and
  // affiliations 486 to 488). The exclusion goes when the marked compile is robust to such a paper. Every paragraph TeX
  // ends, a unit's or none's, but while the gate is off (a contents list, the output routine, where points made 2610.30769v1's
  // hyperref links unstable and pdfTeX crash), as no mark is: an ink unit's alignment where no unit's end mark tells it
  // (locate/ink-units.ts alignOf))
  [
    'para-end',
    '\\def\\axt@pos#1{\\ifnum\\gluestretchorder#1>\\z@ 1\\else\\ifdim\\gluestretch#1>\\z@ 1\\else0\\fi\\fi}',
  ],
  [
    'para-end',
    '\\def\\axt@pecode{\\edef\\axt@pel{\\axt@pos\\leftskip}\\edef\\axt@per{\\axt@pos\\rightskip}\\edef\\axt@pef{\\axt@pos\\parfillskip}\\edef\\axt@pec{\\ifnum\\axt@pel\\axt@per=11 \\ifnum\\axt@pef=0 c\\else\\ifnum\\gluestretchorder\\parfillskip<\\gluestretchorder\\leftskip\\ifnum\\gluestretchorder\\parfillskip<\\gluestretchorder\\rightskip c\\else j\\fi\\else j\\fi\\fi\\else\\ifnum\\axt@pel=1 r\\else\\ifnum\\axt@per=1 l\\else j\\fi\\fi\\fi}}',
  ],
  [
    'para-end',
    '\\def\\axt@pepop{\\let\\axt@penext\\relax\\ifnum\\lastnodetype=12 \\edef\\axt@peg{\\kern\\the\\lastkern\\relax\\axt@peg}\\unkern\\let\\axt@penext\\axt@pepop\\else\\ifnum\\lastnodetype=13 \\edef\\axt@peg{\\penalty\\the\\lastpenalty\\relax\\axt@peg}\\unpenalty\\let\\axt@penext\\axt@pepop\\fi\\fi\\axt@penext}',
  ],
  [
    'para-end',
    '\\def\\axt@peat{\\ifnum\\lastnodetype=1 0\\else\\ifnum\\lastnodetype=2 0\\else\\ifnum\\lastnodetype=11 0\\else\\ifnum\\lastnodetype=-1 0\\else1\\fi\\fi\\fi\\fi}',
  ],
  [
    'para-end',
    '\\gdef\\axt@pe{0}\\ifdefined\\AddToHook\\ifdefined\\IndentBox\\AddToHook{para/end}{\\ifaxt@off\\else\\ifnum\\lastnodetype=-1 \\else\\xdef\\axt@pe{\\the\\numexpr\\axt@pe+1\\relax}\\axt@pecode\\edef\\axt@pen{qe\\axt@pe\\axt@pec}\\let\\axt@peg\\@empty\\ifnum\\lastnodetype=11 \\edef\\axt@peg{\\hskip\\the\\lastskip\\relax}\\unskip\\fi\\axt@pepop\\edef\\axt@pet{\\axt@peat}\\if1\\axt@pet\\axt@point{\\axt@pen}\\fi\\axt@peg\\fi\\fi}\\fi\\fi',
  ],
  // (each display TeX sets, wherever it stands and whatever opened it, an environment's or \\[ … \\]'s: its ink between `dps<n>`
  // and `dpe<n>` (ink.ts REGION_POINT, the region `display`), n the display's number in the pass, so that every reader
  // keeps that ink as the paper's whatever its face and wherever it stands (2608.08481v1 p7: displays (7) and (8) in REVTeX's
  // widetext, under the footnote rule, no source unit's, set in a text face by \\mathrm, cut into ink units of the page's foot
  // and translated). TeX enters display math for each, and \\everydisplay is the one place every display passes: appended once
  // the document began (begindocument/end), after every package's own. A display's math list then holds nothing yet, and TeX
  // refuses an \\halign in a display whose list holds anything ("Improper \\halign inside $$'s": an align's, a gather's, an
  // eqnarray's, $$\\halign …$$): what a display will be is known from the pass before, which wrote each display's number, its
  // environment and its line to the aux at once (\\axt@dpseen) and those an \\halign opened (\\axt@dpaligned), the aux read back at
  // \\begin{document}. A display known as no alignment, of the same environment and line, gets its first point at its list's start.
  // Its last is set inside its formula too, the last thing before its number: TeX gives a display's end no hook, and what is set
  // after its box (a \\vadjust's) is in the page's list, where a column's \\lastbox reads it: REVTeX's balance takes each column's
  // last box off to leave its depth out (revtex4.cls, \\setbox\\z@\\lastbox), and a point after a display at a column's foot moved
  // the columns over 2608.08481v1 p7's widetext by up to 2.55 pt. So the end is set where the source ends the display while TeX is
  // in it: at its environment's end, by a hook on the environment it began in, added the first time a display begins there
  // (env/<name>/end, read before \\end<name>: equation, equation*, displaymath, a class's own), and at \\]. In math, inner too
  // (amsmath sets the rest of an equation holding a split in a cell its end closes), and only in the environment the display
  // began in, once. A display the source ends with $$ has no such place and gets no end: its start alone states no region (the
  // reader leaves it as before). One not known (a first pass, a display the pass before did not set there) gets none. An
  // alignment's are set by its \\halign, which in display math (no inner math: an align's measuring pass sets its rows in a box)
  // adds to \\everycr after the class's own (\\ialign and eqnarray empty it first): after the preamble's \\cr a \\noalign of the
  // start point, after each row's \\cr one of the end point, at the alignment's own level (an inner alignment that keeps
  // \\everycr sets none); nothing before the \\noalign, which TeX would read as a row's start. These points are in the page's
  // list, and a point makes the glue after it a place to break: amsmath ends each row with a \\noalign of
  // \\interdisplaylinepenalty, 10000, and a point after it let TeX break 2010.11929v2's align over pages 3 and 4. So each is set
  // by what ends the list (\\axt@dpat, e-TeX's \\lastnodetype): after a penalty, a glue or nothing, the point and a \\penalty10000,
  // so that the glue after it still follows a penalty; after a row's box, the point and the row's depth given back under it
  // (\\axt@dpdp: a kern of minus the depth, an empty box that deep, no interline glue), so that a column ending there ends with a
  // box of the row's depth, as \\lastbox reads it, and every height and glue is as it was; after a kern, none (a glue after it
  // makes the kern a place to break, which a point would take away); after anything else (a whatsit, a mark), the point alone,
  // the glue after it a place to break as it was. The display's
  // number, its knowledge and its level are macros, no register; nothing typeset moves: every glyph where it was, on documents of
  // every display form (equation, equation*, \\[ \\], displaymath, align, align* with \\intertext, gather, multline, eqnarray,
  // flalign, alignat, split, aligned, a minipage's, a theorem's, an item's, $$\\halign$$), each display's ink between its points
  // and nothing else, the $$ ones without an end)
  [
    'display',
    '\\gdef\\axt@dpn{0}\\gdef\\axt@dpcl{}\\def\\axt@dpseen#1#2{\\expandafter\\xdef\\csname axt@dps@#1\\endcsname{\\detokenize{#2}}}\\def\\axt@dpaligned#1{\\expandafter\\gdef\\csname axt@dpa@#1\\endcsname{}}',
  ],
  [
    'display',
    '\\def\\axt@dpopen{\\ifaxt@off\\else\\axt@dxmfalse\\axt@dxrfalse\\axt@dxwfalse\\fi\\gdef\\axt@dpcl{}\\xdef\\axt@dpn{\\the\\numexpr\\axt@dpn+1}\\edef\\axt@dpk{\\@currenvir @\\the\\inputlineno}\\edef\\axt@dpk{\\detokenize\\expandafter{\\axt@dpk}}\\if@filesw\\immediate\\write\\@auxout{\\string\\axt@dpseen{\\axt@dpn}{\\axt@dpk}}\\fi\\ifaxt@off\\else\\ifcsname axt@dpa@\\axt@dpn\\endcsname\\else\\ifcsname axt@dps@\\axt@dpn\\endcsname\\expandafter\\let\\expandafter\\axt@dpw\\csname axt@dps@\\axt@dpn\\endcsname\\ifx\\axt@dpw\\axt@dpk\\axt@point{dps\\axt@dpn}\\axt@dxmtrue\\xdef\\axt@dpcl{\\axt@dpn}\\xdef\\axt@dpce{\\@currenvir}\\axt@dpend\\fi\\fi\\fi\\fi}',
  ],
  [
    'display',
    '\\def\\axt@dpend{\\ifcsname axt@dph@\\@currenvir\\endcsname\\else\\expandafter\\global\\expandafter\\let\\csname axt@dph@\\@currenvir\\endcsname\\@empty\\ifdefined\\AddToHook\\edef\\axt@dpx{\\noexpand\\AddToHook{env/\\@currenvir/end}}\\axt@dpx{\\axt@dpclose}\\fi\\fi}',
  ],
  [
    'display',
    '\\def\\axt@dpclose{\\ifx\\axt@dpcl\\@empty\\else\\ifmmode\\edef\\axt@dpz{\\@currenvir}\\ifx\\axt@dpz\\axt@dpce\\axt@point{dpe\\axt@dpcl}\\gdef\\axt@dpcl{}\\fi\\fi\\fi}',
  ],
  [
    'display',
    '\\def\\axt@dphal{\\if@filesw\\immediate\\write\\@auxout{\\string\\axt@dpaligned{\\axt@dpn}}\\fi\\ifaxt@off\\else\\axt@dxrtrue\\xdef\\axt@dpm{\\axt@dpn}\\gdef\\axt@dplv{-1}\\everycr\\expandafter{\\the\\everycr\\axt@dpcr}\\fi}',
  ],
  [
    'display',
    '\\def\\axt@dpcr{\\ifnum\\axt@dplv<\\z@\\noalign{\\xdef\\axt@dplv{\\the\\numexpr\\currentgrouplevel-1}\\axt@dpat{dps\\axt@dpm}}\\else\\ifnum\\currentgrouplevel=\\numexpr\\axt@dplv\\relax\\noalign{\\axt@dpat{dpe\\axt@dpm}}\\fi\\fi}',
  ],
  [
    'display',
    '\\def\\axt@dpat#1{\\edef\\axt@dpt{\\ifcase\\numexpr\\lastnodetype+1\\relax p\\or w\\or b\\or b\\or w\\or w\\or w\\or w\\or w\\or w\\or w\\or w\\or p\\or k\\or p\\or b\\else w\\fi}\\if k\\axt@dpt\\else\\axt@point{#1}\\if p\\axt@dpt\\penalty\\@M\\fi\\if b\\axt@dpt\\axt@dpdp\\fi\\fi}',
  ],
  ['display', '\\newif\\ifaxt@dxm\\newif\\ifaxt@dxr\\newif\\ifaxt@dxw\\gdef\\axt@dxn{0}\\gdef\\axt@dxst{}'],
  [
    'display',
    '\\protected\\def\\axt@dxa{\\ifaxt@dxm\\xdef\\axt@dxn{\\the\\numexpr\\axt@dxn+1}\\axt@point{dts\\axt@dxn}\\edef\\axt@dxcl{\\noexpand\\axt@point{dte\\axt@dxn}}\\axt@dxmfalse\\axt@dxrtrue\\else\\let\\axt@dxcl\\relax\\fi}\\protected\\def\\axt@dxz{\\axt@dxcl}',
  ],
  [
    'display',
    '\\def\\axt@dxma{\\ifaxt@dxr\\xdef\\axt@dxn{\\the\\numexpr\\axt@dxn+1}\\axt@point{dms\\axt@dxn}\\xdef\\axt@dxst{dme\\axt@dxn,\\axt@dxst}\\aftergroup\\axt@dxpop\\axt@dxmtrue\\axt@dxrfalse\\axt@dxwfalse\\else\\ifaxt@dxw\\axt@dxmtrue\\axt@dxwfalse\\fi\\fi}',
  ],
  [
    'display',
    '\\def\\axt@dxpop{\\ifx\\axt@dxst\\@empty\\else\\expandafter\\axt@dxpop@\\axt@dxst\\@nil\\fi}\\def\\axt@dxpop@#1,#2\\@nil{\\gdef\\axt@dxst{#2}\\axt@point{#1}}',
  ],
  ['display', '\\def\\axt@dxvb{\\ifaxt@dxm\\axt@dxwtrue\\fi\\ifaxt@dxr\\axt@dxwtrue\\fi\\axt@dxmfalse\\axt@dxrfalse}'],
  [
    'display',
    '\\def\\axt@dpdp{\\dimen@\\prevdepth\\ifdim\\dimen@>-\\@m\\p@\\kern-\\dimen@\\nointerlineskip\\setbox\\z@\\hbox{}\\dp\\z@\\dimen@\\box\\z@\\fi}',
  ],
  [
    'display',
    '\\def\\axt@dpgo{\\everydisplay\\expandafter{\\the\\everydisplay\\axt@dpopen}\\everymath\\expandafter{\\the\\everymath\\axt@dxma}\\everyvbox\\expandafter{\\the\\everyvbox\\axt@dxvb}\\ifdefined\\textdef@\\let\\axt@@textdef\\textdef@\\def\\textdef@##1##2##3{\\axt@@textdef{##1}{##2}{\\axt@dxa##3\\axt@dxz}}\\fi\\let\\axt@@mbox\\mbox\\long\\def\\mbox##1{\\axt@@mbox{\\axt@dxa##1\\axt@dxz}}\\let\\axt@@fbox\\fbox\\long\\def\\fbox##1{\\axt@@fbox{\\axt@dxa##1\\axt@dxz}}\\let\\axt@@halign\\halign\\protected\\def\\halign{\\ifmmode\\ifinner\\else\\axt@dphal\\fi\\fi\\ifaxt@dxw\\axt@dxrtrue\\fi\\axt@@halign}\\let\\axt@@rbrack\\]\\protected\\def\\]{\\axt@dpclose\\axt@@rbrack}}\\ifdefined\\AddToHook\\AddToHook{begindocument/end}{\\axt@dpgo}\\else\\AtBeginDocument{\\axt@dpgo}\\fi',
  ],
]
export const POINTS = ROWS.map(([c, tex]) => [c, own(tex)] as const)
/** the points' TeX, every class's (LAYOUT_TEX's last part) */
export const POINTS_TEX = POINTS.map(([, tex]) => tex).join('')
/** the points' TeX of every class that is not optional (POINT_CLASSES), the shared parts with it: a reduced marked compile's
 *  (PDF-READER §19.7; live.ts originalFiles `reduced`) */
export const POINTS_TEX_REDUCED = POINTS.filter(([c]) => c === null || !POINT_CLASSES[c].optional)
  .map(([, tex]) => tex)
  .join('')

/**
 * The names (LAYOUT_TEX's, before its points): \axtnma{<key>} before a babel name's own text and \axtnmb{<key>} after it,
 * each a destination and a point named n<occurrence>.<key>.s and .e, the occurrence a count kept in a macro (no register).
 * - **Where.** In horizontal mode only, never while the gate is off (a contents list, the output routine): the start
 *   where TeX stands, after the glue before it (a whatsit after a glue makes no place to break, and its glyphs follow
 *   it: \centerline's \hss, which taken off and put back would leave the mark at the box's left), the end against the
 *   name's last letter, the glue, penalties and kerns after it taken off and put back (\axt@set, as a placeholder's
 *   closing mark); the end only where its start was set, so that an occurrence is never named by the one before it. A start in vertical mode (a
 *   chapter's title, `\Huge\bfseries #1`, which the name's first letter begins) waits for the paragraph that begins next
 *   (LaTeX's para/begin hook, once), unless the name's end comes first (an empty name). The hook runs before LaTeX puts
 *   the paragraph's indentation box back (ltpara: para/begin, then the indent), so the point lies a \parindent left of
 *   the name's first glyph: its ink is the glyphs between its two points (own/own.ts), which the indent holds none of.
 *   A figure's or a table's name only outside a float (\@captype undefined): a caption's label is the typesetter's
 *   (unit/label.ts labelInTarget); longtable's captions define no \@captype.
 * - **Written through.** Written to a file or into a mark (\protect not \@typeset@protect) they write themselves, so that
 *   a name copied into the contents or a running head is still a name there (the lists' and the heads' occurrences, a
 *   later step's); a case change leaves their keys (l3text's exclusion list: \MakeUppercase\refname); in a PDF string,
 *   and in nameref's and gettitlestring's titles, they are taken out.
 * - **The wrapper.** At \begin{document}, after every \AtBeginDocument (begindocument/end), and after every language
 *   switch babel makes once it has (its afterextras hook): each name macro the document defines, as a macro of no
 *   parameter, not \protected and not blank (a class may test a name for emptiness: REVTeX's jcp style sets no heading
 *   over an empty \refname, and a wrapped one would make it set an empty heading's room), set to
 *   \relax\axtnma{<key>}<its own text>\axtnmb{<key>}; the macro as it was kept
 *   (\axt@nmt@<key>, the probe's: nameSection) and the macro wrapped (\axt@nmd@<key>), so that one wrapped already is
 *   left as it is. Local, as babel's own captions are. polyglossia's switches are not followed (no paper of the corpus's
 *   five sets names through it). The \relax first: a class that tests a name's first token in an \if expands the name
 *   there (REVTeX's \@if@empty\@svsec, `\if!#1!`, over the section number "Appendix A"), and reads a token that sets
 *   nothing, never the marks' assignments, which ended the test in the middle of their macro: "Incomplete \iffalse", every
 *   revtex4-2 paper with a numbered appendix stopped (2610.21288, 2610.20595); typeset, the \relax does nothing
 */
export const NAMES_TEX = [
  '\\gdef\\axt@nmn{0}\\global\\let\\axt@nmopen\\@empty\\global\\let\\axt@nmwait\\@empty\\newif\\ifaxt@nmon\\newif\\ifaxt@nmgo\\def\\axt@nmfigure{figure}\\def\\axt@nmtable{table}',
  '\\def\\axt@nmok#1{\\axt@nmgotrue\\ifdefined\\@captype\\def\\axt@nmt{#1}\\ifx\\axt@nmt\\axt@nmfigure\\axt@nmgofalse\\fi\\ifx\\axt@nmt\\axt@nmtable\\axt@nmgofalse\\fi\\fi}',
  '\\def\\axt@nmstart#1{\\xdef\\axt@nmn{\\the\\numexpr\\axt@nmn+1\\relax}\\xdef\\axt@nmopen{#1}\\relax\\axt@holdtrue\\axt@put{n\\axt@nmn.#1.s}\\axt@holdfalse}',
  '\\def\\axt@nmlate{\\ifx\\axt@nmwait\\@empty\\else\\ifaxt@off\\else\\ifhmode\\expandafter\\axt@nmstart\\expandafter{\\axt@nmwait}\\fi\\fi\\global\\let\\axt@nmwait\\@empty\\fi}',
  '\\protected\\def\\axt@nma#1{\\ifaxt@off\\else\\axt@nmok{#1}\\ifaxt@nmgo\\ifhmode\\axt@nmstart{#1}\\else\\ifvmode\\ifdefined\\AddToHookNext\\xdef\\axt@nmwait{#1}\\AddToHookNext{para/begin}{\\axt@nmlate}\\fi\\fi\\fi\\fi\\fi}',
  '\\protected\\def\\axt@nmb#1{\\global\\let\\axt@nmwait\\@empty\\ifaxt@off\\else\\ifhmode\\def\\axt@nmt{#1}\\ifx\\axt@nmt\\axt@nmopen\\global\\let\\axt@nmopen\\@empty\\axt@holdtrue\\axt@set{n\\axt@nmn.#1.e}\\axt@holdfalse\\fi\\fi\\fi}',
  '\\def\\axtnma{\\ifx\\protect\\@typeset@protect\\expandafter\\axt@nma\\else\\protect\\axtnma\\fi}',
  '\\def\\axtnmb{\\ifx\\protect\\@typeset@protect\\expandafter\\axt@nmb\\else\\protect\\axtnmb\\fi}',
  '\\ifdefined\\ExplSyntaxOn\\ExplSyntaxOn',
  '\\cs_new_protected:Npn\\axt@nmw#1#2{\\cs_if_eq:NcF#1{axt@nmd@#2}{\\bool_lazy_all:nT{{\\token_if_macro_p:N#1}{!\\token_if_protected_macro_p:N#1}{!\\token_if_protected_long_macro_p:N#1}{\\str_if_eq_p:ee{\\cs_parameter_spec:N#1}{}}{!\\tl_if_blank_p:o{#1}}}{\\cs_set_eq:cN{axt@nmt@#2}#1\\cs_set:Npx#1{\\exp_not:N\\relax\\exp_not:N\\axtnma{#2}\\exp_not:o{#1}\\exp_not:N\\axtnmb{#2}}\\cs_set_eq:cN{axt@nmd@#2}#1}}}',
  '\\cs_new_protected:Npn\\axt@nmwrap#1#2{\\cs_if_exist:cT{#2}{\\exp_args:Nc\\axt@nmw{#2}{#1}}}',
  '\\ExplSyntaxOff',
  `\\def\\axt@nmall{\\ifaxt@nmon${NAME_KEYS.map((k) => `\\axt@nmwrap{${k}}{${NAME_MACROS[k]}}`).join('')}\\fi}`,
  '\\AddToHook{begindocument/end}{\\global\\axt@nmontrue\\axt@nmall}\\AddToHook{package/babel/after}{\\AddBabelHook{axtnames}{afterextras}{\\axt@nmall}}',
  '\\AddToHook{package/gettitlestring/after}{\\ifdefined\\GetTitleStringDisableCommands\\GetTitleStringDisableCommands{\\let\\axtnma\\@gobble\\let\\axtnmb\\@gobble}\\fi}',
  '\\fi',
].join('')

/** a class's own macro for a babel name's text, by the name's key, and the construct that sets it: IEEEtran's \IEEEproofname,
 *  which its \IEEEproof sets "Proof:" with (`\@IEEEproof[\IEEEproofname]`), babel's \proofname never asked. Wrapped as
 *  babel's own macro is (NAMES_TEX's \axt@nmwrap, the same key: the target's word, the probe's case answer), where the paper's
 *  files call the construct, so that no other paper's bytes move, and only where babel's own macro is not defined (one key, one
 *  macro wrapped: \axt@nmd@<key>). 2610.21504v1 p4's "Proof:" was read as its paragraph's number label, English on both panes */
export const CLASS_NAMES = Object.freeze([
  { key: 'proof', macro: 'IEEEproofname', own: 'proofname', call: /\\begin\s*\{IEEEproof\}/ },
])
/** the TeX that wraps each class name (CLASS_NAMES) of a paper whose files (`texts`, their text) call its construct outside
 *  a comment, on the head's own line after NAMES_TEX; '' for a paper that calls none */
export function classNamesTex(texts: readonly string[]): string {
  const bare = texts.map((t) => t.replace(/(?<!\\)%.*$/gm, ''))
  const used = CLASS_NAMES.filter((n) => bare.some((t) => n.call.test(t)))
  if (!used.length) return ''
  const wraps = used.map((n) => `\\ifdefined\\${n.own}\\else\\axt@nmwrap{${n.key}}{${n.macro}}\\fi`).join('')
  return `\\makeatletter\\ifdefined\\axt@nmall\\ifdefined\\axt@nmwrap\\g@addto@macro\\axt@nmall{\\ifaxt@nmon${wraps}\\fi}\\fi\\fi\\makeatother`
}

/** the control sequences of ours the marked source carries, each with one argument that names its unit (compile/guard.ts
 *  unitOfMark: a unit's own `216s`, `2e`, `14`, a cell's `t…`, a heading's `h…`, a placeholder's or a footnote call's `p…` or
 *  `n…`, a colour piece's `c…`): the names the layout guard reads them by wherever TeX writes our source back — an error's line
 *  of input and its context in the log, a file a pass writes and reads back, a class's verbatim copy. \axtmark and \axtend
 *  MARK_DEF's (source/latex-front.ts), \axtcall CALL_TEX's, the others LAYOUT_TEX's,
 *  layoutMarking's: every macro of a letters-only name the marked original's TeX defines but those that name no unit, held to
 *  them by tests/mirrors.test.ts: \axtskip (MARK_DEF's glue, never written), a babel name's
 *  \axtnma and \axtnmb (written through by design: NAME_MARK_FILE; the guard reads them apart), and \axtask (the loop's first
 *  pass's, its argument a sample's index: taken out of every file that pass wrote, and never the pass the guard reads). The TeX's
 *  own lists are not made of it: each is what its place needs (UNMARK_CS, the PDF string's and the case change's), and the
 *  marked source's bytes stay as they are */
export const MARK_CS = [
  'axtmark',
  'axtend',
  'axtpma',
  'axtpmm',
  'axtpmd',
  'axtpm',
  'axthpk',
  'axttg',
  'axthmark',
  'axtcolour',
  'axtcall',
  'axtbrname',
] as const
/** a babel name's marks around its own text: NAMES_TEX's wrapper writes them, and literalNames into a style's literal name */
const NAME_CS = ['axtnma', 'axtnmb'] as const
/** a front unit's marks' lead, right before each (layoutMarking `lead`): robust where a class stores the unit's text with
 *  \protected@xdef. TeX writes the same before a babel name's mark it writes through a file (NAMES_TEX: `\protect\axtnma`) */
export const ROBUST_LEAD = '\\protect'
/** a control word as a pattern matches it: its backslash escaped */
const literal = (cs: string): string => cs.replace(/\\/g, '\\\\')
/** every mark of ours with its argument (MARK_CS, NAME_CS), and what is written right before one as part of it: a start mark's
 *  START_LEAD, a mark's ROBUST_LEAD. Only right before a mark: a paper's own \leavevmode or \protect anywhere else is the paper's */
const OURS = new RegExp(
  String.raw`${literal(START_LEAD)}\s*(?=\\axtmark(?![A-Za-z@]))|${literal(ROBUST_LEAD)}\s*(?=\\(?:${[...MARK_CS, ...NAME_CS].join('|')})(?![A-Za-z@]))|\\(?:${[...MARK_CS, ...NAME_CS].join('|')})\s*\{[^{}]*\}`,
  'g',
)
/** a text TeX wrote or read with every mark of ours taken out (OURS): what is left is the paper's own (compile/guard.ts compares a
 *  marked compile's error with the unmarked original's by it) */
export const withoutOurMarks = (text: string): string => text.replace(OURS, '')

/** the control sequences \axt@unmark takes out of a title's copy, each with its argument: the marks a heading or a caption
 *  can carry (\axtpma, \axtpmm, \axtpm, \axthpk, \axttg, \axthmark) and a babel name's (\axtnma, \axtnmb). One list: UNMARK_TEX builds the regex's
 *  alternation and the prefilter from it, so the two cannot drift. Each a macro our TeX defines: \axtpma, \axtpmm, \axtpm,
 *  \axthpk, \axttg and \axthmark LAYOUT_TEX's, \axtnma and \axtnmb NAMES_TEX's (held to them by tests/mirrors.test.ts) */
export const UNMARK_CS = ['axtpma', 'axtpmm', 'axtpm', 'axthpk', 'axttg', 'axthmark', 'axtnma', 'axtnmb'] as const

/** a babel name's marks as a pass writes them into the aux and the lists \@starttoc reads (NAMES_TEX: `\protect \axtnma {<key>}`
 *  and `\axtnmb`), inert where they are read (\@starttoc's \axt@off, pdfstringdef, the nameref names' unmark). Only these:
 *  a mark in text the paper writes itself and reads back (an .xmpdata that pdfx reads, a .tex it \input s) has an effect in
 *  the next pass, so a pass that differs there is not at latexmk's fixed point */
const NAME_MARKS = /(?:\\protect\s*)?\\axtnm[ab]\s*\{[^{}]*\}/g
/** the files a babel name's marks are written to: the aux and the lists (.toc .lof .lot and the common .loa .lol .lop): latex.ltx's
 *  \jobname.aux, article.cls's \@starttoc{toc}, {lof} and {lot}, algorithm.sty's loa, listings.sty's lol (\ext@lstlisting),
 *  photo.sty's and hgb.sty's lop */
export const NAME_MARK_FILE = /\.(?:aux|toc|lof|lot|loa|lol|lop)$/
/** a file's text with its babel name marks, each with its own argument, taken out */
export const withoutNameMarks = (text: string): string => text.replace(NAME_MARKS, '')

/** \axt@unmark<tl>: the regex that takes a mark and its argument out of a token list, behind a memory and a prefilter.
 *  The regex costs ~4 ms a run over a list that holds a mark (~50 µs a token) and ~3 ms over one that holds none, and the
 *  nameref and gettitlestring hooks call it ~450 times a pass on the thesis (4.36 s of its layout compile).
 *  - The prefilter looks for each name in the list as text: a control sequence prints as `\name` and a space (the escape
 *    character set to `\` for it, so that a paper's own change of \escapechar hides nothing), a delimited match in
 *    microseconds; the regex runs only on a hit. A miss holds none of UNMARK_CS, which the regex's `\c{...}` alternation
 *    could not have matched, so the result is the regex's.
 *  - The memory holds the last list the regex ran on and what it made of it, and a list the same macro (\tl_if_eq:NN, its
 *    \ifx) is set to that result. The regex is a function of the token list alone, so the result's tokens are the regex's.
 *    Its type is not: \regex_replace_all ends in \tl_set_eq, so the macro it leaves is plain, while a prefilter miss leaves
 *    a \long or \protected one as it was, and a memory hit sets the macro to the plain result. Neither caller can tell:
 *    \axt@title is always a \def, and \@currentlabelname goes straight into \@onelevel@sanitize.
 *    The hooks meet one list again and again where nameref's title is set past gettitlestring (titlesec, memoir: the
 *    thesis): the label hook cleans the heading's title on every label under it (the assignment is local to the label's
 *    group), and a caption's title goes through the title hook twice in a row. On the standard path (nameref ->
 *    GetTitleString) the title is clean already and the prefilter skips it. The thesis: 276 runs a pass on 61 distinct
 *    lists, 21,669 tokens read for 7,936 distinct.
 *  The regex stays as it was: `\c[^BE].*` is any run of tokens but a brace, so a match ends at its own argument's close
 *  and never reaches across a group (unmark-finding); every mark name is brace-free (MARK_NAME) */
const UNMARK_TEX = [
  '\\ifdefined\\ExplSyntaxOn\\ExplSyntaxOn',
  `\\regex_const:Nn\\c__axt_marks_regex{\\c{${UNMARK_CS.join('|')}}\\cB.\\c[^BE].*\\cE.}`,
  '\\bool_new:N\\g__axt_unmark_bool\\tl_new:N\\g__axt_unmark_in_tl\\tl_new:N\\g__axt_unmark_out_tl',
  `\\cs_new_protected:Npn\\axt@unmark#1{\\tl_if_eq:NNTF#1\\g__axt_unmark_in_tl{\\tl_set_eq:NN#1\\g__axt_unmark_out_tl}{\\group_begin:\\int_set:Nn\\tex_escapechar:D{92}\\bool_gset_false:N\\g__axt_unmark_bool${UNMARK_CS.map((n) => `\\str_if_in:NnT#1{\\${n}}{\\bool_gset_true:N\\g__axt_unmark_bool}`).join('')}\\group_end:\\bool_if:NT\\g__axt_unmark_bool{\\tl_gset_eq:NN\\g__axt_unmark_in_tl#1\\regex_replace_all:NnN\\c__axt_marks_regex{}#1\\tl_gset_eq:NN\\g__axt_unmark_out_tl#1}}}`,
  '\\ExplSyntaxOff\\fi',
].join('')

/**
 * backref's lists marked (LAYOUT_TEX's part): an entry's text names its list's piece (`\axtbrname{p<i>.<k>}`, layoutMarking, after
 * the entry's end mark: an assignment, no node), and the list backref sets after the entry (\BR@backref, through \backrefalt or
 * \backref, whichever it calls) has that piece's opening mark before it and its closing mark after it, then the name is let go,
 * so that a list no entry named is marked by nobody's. Both printers are wrapped where the document begins, after every
 * package's and the class's own definitions (begindocument/end: myarxiv.cls redefines \backrefalt after hyperref loads backref),
 * each reading what it read (\backrefalt four arguments, \backref the list's macro after it) and handing it on as it was: the
 * list is set as before, the marks no node of its but the two whatsits each mark is. \backrefalt only where a package or the
 * paper defined one: backref tells which printer it calls by \backrefalt's being its own unused one (\BR@starttoc, at
 * \thebibliography), and wrapped, that one would be taken for the paper's and called, which sets nothing. Nothing where
 * backref is not loaded
 */
const BACKREF_TEX = [
  '\\gdef\\axt@brname{}\\protected\\def\\axtbrname#1{\\gdef\\axt@brname{#1}}',
  '\\def\\axt@bra{\\ifx\\axt@brname\\@empty\\else\\expandafter\\axt@brgo\\fi}\\def\\axt@brgo{\\expandafter\\axtpma\\expandafter{\\axt@brname a}}',
  '\\def\\axt@brb{\\ifx\\axt@brname\\@empty\\else\\expandafter\\axt@brend\\fi}\\def\\axt@brend{\\expandafter\\axtpm\\expandafter{\\axt@brname b}\\global\\let\\axt@brname\\@empty}',
  '\\long\\def\\axt@brAltW#1#2#3#4{\\axt@bra\\axt@brAlt{#1}{#2}{#3}{#4}\\axt@brb}\\long\\def\\axt@brOneW#1{\\axt@bra\\axt@brOne#1\\axt@brb}',
  '\\ifdefined\\AddToHook\\AddToHook{begindocument/end}{\\ifdefined\\BR@backref\\ifdefined\\backrefalt\\ifx\\backrefalt\\BR@BackrefAltUnused\\else\\let\\axt@brAlt\\backrefalt\\let\\backrefalt\\axt@brAltW\\fi\\fi\\ifdefined\\backref\\let\\axt@brOne\\backref\\let\\backref\\axt@brOneW\\fi\\fi}\\fi',
].join('')

/**
 * The regions' points (the layout compile's, after LAYOUT_TEX, for a paper that uses a code environment alone: every other paper's
 * files are byte for byte as before): each line TeX sets as code between two points, `cds<n>` and `cde<n>` (ink.ts
 * REGION_POINT), so that every reader knows that text as code by what TeX was told, never by its face, and keeps it as the paper
 * has it wherever it stands (2610.19159v1's transcripts, in mdframed boxes TikZ draws: a picture's text, cut into figure units
 * word by word and translated). `codeEnvs`, the code environments the paper uses (source/latex-front.ts codeEnvsOf, the listing
 * packages' own); `bodies`, those of them whose own body is the code (verbatim, alltt, one of the paper's own that sets
 * typewriter type with its lines obeyed), whose begin hook sets a flag its group ends. The others' lines a listing package sets
 * itself: listings sets the flag at its own start (its Init hook: a listing, tcolorbox's over listings, never the box's title, set
 * before it), and fancyvrb's lines (minted's), each an \hbox in vertical mode, are marked one by one inside their boxes, around
 * \FancyVerbFormatLine. With the flag on, LaTeX's para/begin hook sets the start point at a paragraph's start, and para/end the end
 * point at the end of every paragraph a start opened, whatever the flag then (or, where a package ended it past LaTeX's hooks, at
 * the start of the next paragraph, before its first glyph), in horizontal mode,
 * the glue, kerns and penalties last taken off and put back after it (\\axt@take, as a closing mark's), so that no place to
 * break is made or lost. The paragraph's state and number are its own group's (local): a paragraph listings sets in a box to
 * measure a broken line and throws away (2608.30730v1's Listing 5) moves no point of the paragraph it was measured for. A listing's
 * caption or title (listings' \lst@MakeCaption, set inside its body) is prose: set with the flag off. Never a point in vertical
 * mode, which would make a glue a place to break and hide \lastskip from \addvspace. Test documents of every kind (verbatim,
 * alltt, fancyvrb, listings with captions above and below and a title, \lstinline, a titled tcblisting, an environment of the
 * paper's own with \obeylines in an mdframed box): each glyph where it was, every code line between its two points and nothing
 * else
 */
export function regionsTex(codeEnvs: readonly string[] | null | undefined): string
export function regionsTex(codeEnvs: readonly string[] | null | undefined, bodies: readonly string[]): string
export function regionsTex(
  codeEnvs: readonly string[] | null | undefined,
  bodies: readonly string[] | null | undefined = codeEnvs,
): string {
  if (!codeEnvs?.length) return ''
  return [
    '\\makeatletter\\newif\\ifaxt@code\\newif\\ifaxt@cdin\\gdef\\axt@cdn{0}',
    '\\def\\axt@cdopen{\\ifaxt@off\\else\\xdef\\axt@cdn{\\the\\numexpr\\axt@cdn+1\\relax}\\let\\axt@cdmine\\axt@cdn\\axt@point{cds\\axt@cdmine}\\axt@cdintrue\\fi}',
    '\\def\\axt@cdclose{\\ifaxt@cdin\\axt@cdinfalse\\relax\\let\\axt@back\\@empty\\axt@take\\axt@point{cde\\axt@cdmine}\\axt@back\\fi}',
    '\\def\\axt@fvwrap{\\ifdefined\\FancyVerbFormatLine\\let\\axt@fvfl\\FancyVerbFormatLine\\def\\FancyVerbFormatLine##1{\\axt@cdopen\\axt@fvfl{##1}\\axt@cdclose}\\fi}',
    '\\def\\axt@lstwrap{\\ifdefined\\lst@AddToHook\\lst@AddToHook{Init}{\\axt@codetrue}\\fi\\ifdefined\\lst@MakeCaption\\let\\axt@lstmc\\lst@MakeCaption\\def\\lst@MakeCaption##1{\\edef\\axt@cdwas{\\ifaxt@code1\\else0\\fi}\\axt@codefalse\\axt@lstmc{##1}\\ifnum\\axt@cdwas=1 \\axt@codetrue\\fi}\\fi}',
    '\\ifdefined\\AddToHook\\AddToHook{para/begin}{\\axt@cdclose\\ifaxt@code\\axt@cdopen\\fi}\\AddToHook{para/end}{\\axt@cdclose}\\AddToHook{begindocument/end}{\\axt@fvwrap\\axt@lstwrap}',
    ...bodies!.map((n) => `\\AddToHook{env/${n}/begin}{\\axt@codetrue}`),
    '\\fi\\makeatother',
  ].join('')
}

/**
 * The gated marks (LAYOUT_TEX's, and CARRY_TEX's \axtpmd), each with the \protected command that sets its point: robust, as
 * LaTeX's robust commands are, in every expansion, and kept out of every file LaTeX writes (PDF-READER §18.111).
 * - **Where LaTeX typesets** (\protect is \@typeset@protect) the gate expands to its command and its argument, as before: by
 *   expansion alone (\axt@lc, a macro), so that where TeX reads past a mark by expanding it it still does (TeX resumes the
 *   paragraph after `$$` by reading one token with expansion and dropping a space: a placeholder's closing mark there expands to
 *   nothing, and a step that does not expand, \lowercase among them, would leave that space to be set). A class that changes a
 *   stored text's case with TeX's primitive changes every character token's code by its \uccode and no control sequence's name:
 *   textcase's \MakeTextUppercase (REVTeX 4.0's \section) turns `{h5s}` to `{H5S}` and leaves `\axthmark` as it is. Our names
 *   are lower-case letters, digits and full stops, each begun by a lower-case letter, which \lowercase turns back exactly (the
 *   letters' codes the format's pairs, the others' none): where the name's first character is not its own \lccode, an
 *   upper-cased name, the command and its argument go through \lowercase, so the point, its alignment (AXT-ALIGN) and its skips
 *   (AXT-SECT) are named as the marking wrote them (amsart's \uppercasenonmath set `H6E` and stated no alignment); every other
 *   name expands as it did
 * - **Anywhere else** (\protected@edef's \@unexpandable@protect, \typeout's \string, the output routine's \noexpand) it
 *   writes itself through, unexpanded (`\noexpand\axthmark`): a class that stores a text by \protected@edef before it sets it
 *   (textcase's \MakeTextUppercase, thmtools' proof's optional title) keeps the marks in it, and they set their points where
 *   that text is set. Not `\protect\axthmark`: a stored text written later goes through \protected@write's \edef too, where
 *   `\protect` keeps the mark from expanding and so from being taken out (WRITES_TEX).
 * - **What TeX writes and reads back** (WRITES_TEX): LaTeX's \protected@write (and \protected@iwrite where a package or the
 *   kernel defines one), the one path of \addtocontents, \addcontentsline, \label, \index and \glossary, lets each gated mark be
 *   \@gobble in its own group, before its \edef: in a contents line, a list's entry, a label, an index entry, as raw text or
 *   stored by a \protected@edef first, no gated mark is written, as when the gate took itself off there. A file a pass writes
 *   holds what it held, byte for byte (a package that writes a text unexpanded, thmtools' list of theorems, a caption's colour
 *   in a list's entry, holds the marks it held, in the entry's text). A running head (\markboth's \mark) keeps them, set with every mark off (the output routine's
 *   \axt@off); a PDF string has them taken out (\pdfstringdefDisableCommands); nameref's titles too (\axt@unmark)
 */
export const GATED_MARKS = [
  ['axtpma', 'axt@pma'],
  ['axtpmm', 'axt@pmm'],
  ['axtpm', 'axt@pm'],
  ['axthpk', 'axt@hpk'],
  ['axttg', 'axt@gp'],
  ['axthmark', 'axt@hm'],
  ['axtcolour', 'axt@colour'],
  ['axtpmd', 'axt@pmy'],
] as const
/** a gated mark's gate (GATED_MARKS): its command with its argument where LaTeX typesets (an upper-cased name lowered:
 *  \axt@lc), itself unexpanded anywhere else */
const gateTex = (cs: string, inner: string): string =>
  `\\def\\${cs}{\\ifx\\protect\\@typeset@protect\\expandafter\\axt@lc\\expandafter\\${inner}\\else\\noexpand\\${cs}\\fi}`
/**
 * LaTeX's writes with every gated mark taken out (GATED_MARKS): \protected@write wrapped where LAYOUT_TEX stands, before the
 * class and every package, its second argument (the code it runs in its own group, before \protect is set for its \edef) with
 * \axt@unw after it (CARRY_TEX adds its own \axtpmd to it, where the marking writes a carrier); and where the document begins (begindocument/end), a \protected@write a class or a package defined anew
 * since (\nofiles' own), and a \protected@iwrite (endfloat's, answers'), each wrapped the same, each in a slot of its own,
 * so that a definition that calls the one before it never calls itself. Each wrap once: a wrapper is not wrapped again
 */
const WRITES_TEX = [
  `\\def\\axt@unw{${GATED_MARKS.filter(([cs]) => cs !== 'axtpmd')
    .map(([cs, inner]) => `\\let\\${cs}\\@gobble\\let\\${inner}\\@gobble`)
    .join('')}}`,
  '\\long\\def\\axt@pwa#1#2#3{\\axt@pwsa{#1}{#2\\axt@unw}{#3}}\\long\\def\\axt@pwb#1#2#3{\\axt@pwsb{#1}{#2\\axt@unw}{#3}}\\long\\def\\axt@piw#1#2#3{\\axt@piws{#1}{#2\\axt@unw}{#3}}',
  '\\ifx\\protected@write\\axt@pwa\\else\\let\\axt@pwsa\\protected@write\\let\\protected@write\\axt@pwa\\fi',
  '\\ifdefined\\AddToHook\\AddToHook{begindocument/end}{\\ifx\\protected@write\\axt@pwa\\else\\ifx\\protected@write\\axt@pwb\\else\\let\\axt@pwsb\\protected@write\\let\\protected@write\\axt@pwb\\fi\\fi\\ifdefined\\protected@iwrite\\ifx\\protected@iwrite\\axt@piw\\else\\let\\axt@piws\\protected@iwrite\\let\\protected@iwrite\\axt@piw\\fi\\fi}\\fi',
].join('')

const LAYOUT = [
  '\\newif\\ifaxt@off\\newif\\ifaxt@hold\\global\\let\\axt@pend\\@empty\\let\\axt@icr\\/\\def\\axt@icv{0pt}\\newif\\ifaxt@sig',
  '\\ifdefined\\XeTeXrevision\\else\\ifdefined\\pdfextension\\def\\axt@dest#1{\\pdfextension dest name{axt-#1} fitr width 0pt height 0pt depth 0pt\\relax}\\else\\ifdefined\\pdfdest\\def\\axt@dest#1{\\ifnum\\pdfoutput>0 \\pdfdest name{axt-#1} fitr width 0pt height 0pt depth 0pt\\relax\\fi}\\fi\\fi\\fi',
  '\\def\\axt@mark#1{\\axt@colseen\\ifaxt@off\\else\\axt@dest{#1}\\ifaxt@hold\\else\\ifx\\axt@pend\\@empty\\else\\axt@dest{\\axt@pend}\\global\\let\\axt@pend\\@empty\\fi\\fi\\fi}',
  '\\def\\axt@icm{\\axt@icr\\ifnum\\lastnodetype=12 \\xdef\\axt@icv{\\the\\lastkern}\\unkern\\ifdim\\axt@icv=\\z@\\else\\global\\axt@sigtrue\\fi\\fi}',
  '\\def\\axt@ic{\\global\\axt@sigfalse\\ifcase\\lastnodetype\\axt@icm\\or\\or\\or\\or\\or\\or\\global\\axt@sigtrue\\or\\axt@icm\\or\\or\\axt@icm\\fi}',
  '\\def\\axt@put#1{\\axt@ic\\axt@mark{#1}\\ifaxt@sig\\vadjust{}\\fi}',
  '\\def\\axt@ift#1#2\\relax{\\if t#1\\expandafter\\@firstoftwo\\else\\expandafter\\@secondoftwo\\fi}',
  '\\def\\axt@ags{\\the\\gluestretchorder\\leftskip\\space\\the\\gluestretch\\leftskip\\space\\the\\gluestretchorder\\rightskip\\space\\the\\gluestretch\\rightskip\\space\\the\\gluestretchorder\\parfillskip\\space\\the\\gluestretch\\parfillskip}',
  '\\def\\axt@agnow#1#2{\\message{^^JAXT-ALIGN #1 #2\\space\\axt@ags^^J}}\\def\\axt@agcap#1{\\expandafter\\xdef\\csname axt@ag@#1\\endcsname{\\axt@ags}\\expandafter\\xdef\\csname axt@as@#1\\endcsname{\\the\\baselineskip\\space\\the\\parskip}}\\def\\axt@agmsg#1#2{\\ifcsname axt@agd@#2\\endcsname\\else\\expandafter\\gdef\\csname axt@agd@#2\\endcsname{}\\message{^^JAXT-ALIGN #1 p \\csname axt@ag@#2\\endcsname^^JAXT-SKIPS #1 \\csname axt@as@#2\\endcsname^^J}\\fi}',
  '\\def\\axt@agopen#1{\\ifcsname axt@agd@#1\\endcsname\\expandafter\\@gobble\\else\\expandafter\\@firstofone\\fi}\\gdef\\axt@agn{0}',
  '\\def\\axt@agplain{\\ifnum\\ifnum\\currentgrouptype=1 1\\else\\ifnum\\currentgrouptype=14 1\\else0\\fi\\fi=1 \\expandafter\\@firstoftwo\\else\\expandafter\\@secondoftwo\\fi}',
  '\\def\\axt@agbox{\\ifnum\\ifcase\\currentgrouptype 0\\or0\\or0\\or0\\or1\\or1\\or0\\or0\\or0\\or0\\or0\\or1\\or1\\else0\\fi=1 \\expandafter\\@firstoftwo\\else\\expandafter\\@secondoftwo\\fi}',
  '\\def\\axt@agover#1#2#3{\\axt@agopen{#3}{\\ifnum\\currentgrouplevel>#2 \\axt@agplain{\\axt@agcap{#3}\\axt@agafter{#1}{#2}{#3}}{\\AddToHookNext{para/after}{\\axt@agover{#1}{#2}{#3}}}\\else\\axt@agcap{#3}\\axt@agmsg{#1}{#3}\\fi}}',
  '\\def\\axt@agafter#1#2#3{\\expandafter\\gdef\\csname axt@agb@#3\\endcsname{\\axt@agback{#1}{#2}{#3}}\\expandafter\\aftergroup\\csname axt@agb@#3\\endcsname}',
  '\\def\\axt@agback#1#2#3{\\axt@agopen{#3}{\\ifnum\\currentgrouplevel>#2 \\axt@agplain{\\axt@agafter{#1}{#2}{#3}}{\\AddToHookNext{para/after}{\\axt@agover{#1}{#2}{#3}}}\\else\\ifhmode\\AddToHookNext{para/after}{\\axt@agover{#1}{#2}{#3}}\\else\\axt@agmsg{#1}{#3}\\fi\\fi}}',
  '\\def\\axt@agw#1#2{\\ifnum\\currentgrouplevel>\\z@\\axt@agbox{\\axt@agz{#1}{#2}\\axt@agmsg}{\\axt@agplain{\\axt@agz{#1}{#2}\\axt@agup}{}}\\fi}\\def\\axt@agz#1#2#3{\\expandafter\\gdef\\csname axt@agw@#2\\endcsname{#3{#1}{#2}}\\expandafter\\aftergroup\\csname axt@agw@#2\\endcsname}\\def\\axt@agup#1#2{\\axt@agopen{#2}{\\ifhmode\\axt@agw{#1}{#2}\\fi}}',
  '\\def\\axt@agpar#1{\\xdef\\axt@agn{\\the\\numexpr\\axt@agn+1}\\axt@agcap{\\axt@agn}\\edef\\axt@agt{\\noexpand\\AddToHookNext{para/after}{\\noexpand\\axt@agover{#1}{\\the\\currentgrouplevel}{\\axt@agn}}\\noexpand\\axt@agw{#1}{\\axt@agn}}\\axt@agt}',
  '\\def\\axt@alg#1e#2\\@nil{\\ifx\\relax#2\\relax\\else\\ifhmode\\ifinner\\axt@agnow{#1}h\\else\\ifdefined\\AddToHookNext\\axt@agpar{#1}\\fi\\fi\\else\\axt@agnow{#1}v\\fi\\fi}',
  '\\def\\axt@align#1{\\axt@ift#1\\relax{\\axt@tcs#1s\\@nil}{\\axt@ifh#1\\relax{}{\\axt@ucs#1s\\@nil}}\\axt@alg#1e\\@nil}\\def\\axt@tcs t#1s#2\\@nil{\\ifx\\relax#2\\relax\\else\\axt@cs{#1}\\fi}',
  '\\def\\axt@cs#1{\\edef\\axt@cc{#1 \\the\\currentgrouplevel}\\ifnum\\currentgrouptype=6 \\else\\ifnum\\currentgrouplevel>\\z@\\expandafter\\gdef\\csname axt@cu@#1\\endcsname{\\axt@cs{#1}}\\expandafter\\aftergroup\\csname axt@cu@#1\\endcsname\\fi\\fi}',
  '\\def\\axt@ifh#1#2\\relax{\\if h#1\\expandafter\\@firstoftwo\\else\\expandafter\\@secondoftwo\\fi}\\def\\axt@ucs#1s#2\\@nil{\\ifx\\relax#2\\relax\\else\\axt@us{#1}\\fi}',
  '\\def\\axt@us#1{\\ifnum\\currentgrouptype=6 \\axt@uin{#1}\\else\\ifnum\\currentgrouplevel>\\z@\\axt@agplain{\\axt@usg{#1}}{\\axt@agtbox{\\axt@usg{#1}}}\\fi\\fi}\\def\\axt@usg#1{\\expandafter\\gdef\\csname axt@cv@#1\\endcsname{\\axt@us{#1}}\\expandafter\\aftergroup\\csname axt@cv@#1\\endcsname}',
  '\\def\\axt@agtbox#1{\\ifnum\\currentgrouptype=2 \\ifnum\\currentgrouplevel>\\axt@clvl\\relax\\else#1\\fi\\fi}\\protected\\def\\axt@cl{\\xdef\\axt@clvl{\\the\\currentgrouplevel}}\\gdef\\axt@clvl{-1}',
  '\\def\\axt@uin#1{\\ifnum\\axt@clv=\\currentgrouplevel\\else\\ifnum\\axt@ulv=\\currentgrouplevel\\edef\\axt@uc{\\expandafter\\axt@uls\\axt@uc\\@nil,#1 \\the\\currentgrouplevel}\\else\\edef\\axt@uc{#1 \\the\\currentgrouplevel}\\edef\\axt@ulv{\\the\\currentgrouplevel}\\fi\\fi}\\def\\axt@uls#1 #2\\@nil{#1}\\def\\axt@clv{\\ifdefined\\axt@cc\\expandafter\\axt@lvl\\axt@cc\\@nil\\else-1\\fi}\\def\\axt@lvl#1 #2\\@nil{#2}\\def\\axt@ulv{-1}',
  '\\protected\\def\\axt@te#1{\\ifdefined\\axt@cc\\expandafter\\axt@tec\\axt@cc\\@nil{#1}\\fi\\ifdefined\\axt@uc\\expandafter\\axt@tel\\axt@uc\\@nil{#1}\\fi\\gdef\\axt@clvl{-1}}\\def\\axt@tec#1 #2\\@nil#3{\\ifnum#2=\\currentgrouplevel\\message{^^JAXT-CELL #1 #3^^J}\\axt@cellend{#1}\\fi}\\def\\axt@cellend#1{\\axt@colseen\\ifaxt@off\\else\\axt@dest{t#1x}\\fi}',
  '\\def\\axt@tel#1 #2\\@nil#3{\\ifnum#2=\\currentgrouplevel\\@for\\axt@x:=#1\\do{\\message{^^JAXT-CELL \\axt@x\\space#3^^J}}\\fi}',
  '\\def\\axt@ate{\\xdef\\@preamble{\\unexpanded\\expandafter{\\@preamble}\\axt@te{\\the\\@chnum}}}',
  '\\def\\axt@czw{\\let\\axt@icol\\insert@column\\def\\insert@column{\\noexpand\\axt@cl\\axt@icol}\\axt@cz\\let\\insert@column\\axt@icol\\axt@ate}\\def\\axt@mkw#1{\\let\\axt@cz\\@classz\\let\\@classz\\axt@czw\\axt@mkp{#1}}',
  '\\ifdefined\\AddToHook\\AddToHook{begindocument/end}{\\let\\axt@mkp\\@mkpream\\def\\@mkpream#1{\\ifx\\@classz\\axt@czw\\expandafter\\axt@mkp\\else\\expandafter\\axt@mkw\\fi{#1}}}\\fi',
  '\\protected\\def\\axtmark#1{\\ifaxt@off\\axt@colseen\\else\\axt@align{#1}\\ifhmode\\axt@put{#1}\\else\\axt@mark{#1}\\fi\\fi}',
  // (put in once the document begins: calc keeps \\@@italiccorr, which must be a primitive, as its \\maxof when it loads; and each
  // where it is TeX's still: a paper's own \\/ may be a logician's or, PDF-READER §18.134)
  '\\protected\\def\\axt@ics{\\ifnum\\lastnodetype=6 \\ifdim\\axt@icv=\\z@\\axt@icr\\else\\kern\\axt@icv\\relax\\fi\\else\\axt@icr\\fi}',
  '\\AtBeginDocument{\\ifx\\/\\axt@icr\\let\\/\\axt@ics\\fi\\ifx\\@@italiccorr\\axt@icr\\let\\@@italiccorr\\axt@ics\\fi}',
  '\\def\\axt@take{\\ifcase\\numexpr\\lastnodetype-10\\relax\\or\\expandafter\\axt@tg\\or\\expandafter\\axt@tk\\or\\expandafter\\axt@tp\\fi}',
  '\\def\\axt@tg{\\edef\\axt@back{\\hskip\\the\\lastskip\\relax\\axt@back}\\unskip\\axt@take}',
  '\\def\\axt@tk{\\ifdim\\lastkern=\\z@\\else\\edef\\axt@back{\\kern\\the\\lastkern\\relax\\axt@back}\\unkern\\expandafter\\axt@take\\fi}',
  '\\def\\axt@tp{\\edef\\axt@back{\\penalty\\the\\lastpenalty\\relax\\axt@back}\\unpenalty\\axt@take}',
  '\\def\\axt@set#1{\\relax\\let\\axt@back\\@empty\\axt@take\\axt@put{#1}\\axt@back}',
  '\\def\\axt@putbox#1{\\axt@ic\\hbox{\\axt@mark{#1}}\\ifaxt@sig\\vadjust{}\\fi}',
  '\\def\\axt@boxy{\\ifcat\\noexpand\\axt@next$1\\else\\ifx\\axt@next\\(1\\else\\ifx\\axt@next\\ensuremath1\\else\\ifx\\axt@next\\mbox1\\else\\ifx\\axt@next\\textsuperscript1\\else0\\fi\\fi\\fi\\fi\\fi}',
  '\\def\\axt@pmgo{\\ifx\\axt@back\\@empty\\ifcase\\lastnodetype\\axt@pmglued\\or\\or\\or\\or\\or\\or\\or\\axt@pmglued\\fi\\fi\\ifx\\axt@pmhow\\relax\\axt@put{\\axt@name}\\else\\axt@putbox{\\axt@name}\\fi\\let\\axt@pmhow\\relax\\axt@back}',
  '\\let\\axt@pmhow\\relax\\def\\axt@pmglued{\\ifnum\\axt@boxy=1 \\let\\axt@pmhow\\hbox\\fi}',
  '\\def\\axt@pmh{\\relax\\let\\axt@back\\@empty\\axt@take\\futurelet\\axt@next\\axt@pmgo}',
  '\\def\\axt@pmv#1{\\ifvmode\\expandafter\\axt@pmvv\\else\\expandafter\\@gobble\\fi{#1}}\\def\\axt@pmvv#1{\\def\\axt@pvn{#1}\\futurelet\\axt@pvt\\axt@pmvd}',
  '\\def\\axt@pmvd{\\let\\axt@pvgo\\axt@pmvp\\ifcat\\noexpand\\axt@pvt a\\let\\axt@pvgo\\axt@pmvg\\fi\\ifcat\\noexpand\\axt@pvt 0\\let\\axt@pvgo\\axt@pmvg\\fi\\ifcat\\noexpand\\axt@pvt $\\let\\axt@pvgo\\axt@pmvg\\fi\\axt@pvgo}\\def\\axt@pmvg{\\leavevmode\\axt@put{\\axt@pvn}}\\def\\axt@pmvp{\\xdef\\axt@pend{\\axt@pvn}}',
  '\\def\\axt@pmd#1{\\def\\axt@name{#1}\\axt@pmh}',
  '\\def\\axt@pmc{\\ifnum\\lastnodetype=-1 \\expandafter\\@gobble\\else\\expandafter\\axt@pmd\\fi}',
  '\\def\\axt@pmb{\\ifhmode\\expandafter\\axt@hpkh\\else\\expandafter\\axt@pmv\\fi}',
  '\\protected\\def\\axt@pma{\\ifaxt@off\\expandafter\\@gobble\\else\\expandafter\\axt@pmb\\fi}',
  '\\def\\axt@pmn{\\ifhmode\\expandafter\\axt@pmd\\else\\expandafter\\axt@pmv\\fi}',
  '\\protected\\def\\axt@pmm{\\ifaxt@off\\expandafter\\@gobble\\else\\expandafter\\axt@pmn\\fi}',
  '\\protected\\def\\axt@pm#1{\\ifaxt@off\\else\\ifhmode\\ifnum\\lastnodetype=-1 \\else\\axt@set{#1}\\fi\\fi\\fi}',
  '\\def\\axt@hpkd{\\let\\axt@hgo\\relax\\ifcat\\noexpand\\axt@ht a\\let\\axt@hgo\\axt@hpkg\\fi\\ifcat\\noexpand\\axt@ht 0\\let\\axt@hgo\\axt@hpkg\\fi\\axt@hgo}\\def\\axt@hpkg{\\leavevmode\\axt@put{\\axt@hn}}',
  '\\def\\axt@hpkv#1{\\def\\axt@hn{#1}\\expandafter\\futurelet\\expandafter\\axt@ht\\expandafter\\axt@hpkd}\\def\\axt@hpkh{\\ifinner\\expandafter\\axt@pmd\\else\\expandafter\\axt@pmc\\fi}',
  '\\def\\axt@hpkb{\\ifhmode\\expandafter\\axt@hpkh\\else\\expandafter\\axt@hpkv\\fi}\\protected\\def\\axt@hpk{\\ifaxt@off\\expandafter\\@gobble\\else\\expandafter\\axt@hpkb\\fi}',
  '\\protected\\def\\axt@gp#1{\\ifaxt@off\\else\\expandafter\\gdef\\csname axt@gp@#1\\endcsname{\\axt@pm{#1}}\\expandafter\\aftergroup\\csname axt@gp@#1\\endcsname\\fi}',
  '\\protected\\def\\axt@hm#1{\\ifaxt@off\\else\\axt@align{#1}\\ifhmode\\relax\\axt@holdtrue\\axt@put{#1}\\axt@holdfalse\\fi\\fi}',
  '\\protected\\def\\axt@colour#1{\\ifaxt@off\\else\\ifdefined\\current@color\\message{^^JAXT-COLOUR #1 \\current@color^^J}\\fi\\fi\\ignorespaces}',
  '\\def\\axt@lc#1#2{\\axt@lcup#2\\@nil{\\lowercase{#1{#2}}}{#1{#2}}}\\def\\axt@lcup#1#2\\@nil{\\ifnum\\lccode`#1=`#1 \\expandafter\\@secondoftwo\\else\\expandafter\\@firstoftwo\\fi}',
  ...GATED_MARKS.filter(([cs]) => cs !== 'axtpmd').map(([cs, inner]) => gateTex(cs, inner)),
  WRITES_TEX,
  '\\ifdefined\\AddToHook\\AddToHook{cmd/@starttoc/before}{\\global\\axt@offtrue}\\AddToHook{cmd/@starttoc/after}{\\global\\axt@offfalse}\\AddToHook{cmd/@outputpage/before}{\\axt@offtrue}',
  '\\AddToHook{package/gettitlestring/after}{\\let\\axt@title@of\\GetTitleString\\long\\def\\GetTitleString#1{\\def\\axt@title{#1}\\axt@unmark\\axt@title\\expandafter\\axt@title@of\\expandafter{\\axt@title}}}',
  '\\AddToHook{package/nameref/after}{\\ifdefined\\NR@sanitize@labelname\\let\\axt@NRsanitize\\NR@sanitize@labelname\\def\\NR@sanitize@labelname{\\axt@unmark\\@currentlabelname\\axt@NRsanitize}\\fi}\\fi',
  '\\AtBeginDocument{\\ifdefined\\pdfstringdefDisableCommands\\pdfstringdefDisableCommands{\\let\\axtmark\\@gobble\\let\\axtend\\@gobble\\let\\axtpma\\@gobble\\let\\axtpmm\\@gobble\\let\\axtpm\\@gobble\\let\\axthpk\\@gobble\\let\\axttg\\@gobble\\let\\axthmark\\@gobble\\let\\axtcolour\\@gobble\\let\\axtnma\\@gobble\\let\\axtnmb\\@gobble\\let\\axt@nma\\@gobble\\let\\axt@nmb\\@gobble}\\fi}',
  '\\ifcsname l_text_case_exclude_arg_tl\\endcsname\\expandafter\\g@addto@macro\\csname l_text_case_exclude_arg_tl\\endcsname{\\axtmark\\axtend\\axt@pma\\axt@pmm\\axt@pm\\axt@hpk\\axt@gp\\axt@hm\\axtcolour\\axt@colour\\axtnma\\axtnmb\\axt@nma\\axt@nmb}\\fi',
  BACKREF_TEX,
  UNMARK_TEX,
  NAMES_TEX,
].join('')
const layoutTex = (points: string) => `\\makeatletter${OWN_TEX}${own(LAYOUT)}${points}\\makeatother`
export const LAYOUT_TEX = layoutTex(POINTS_TEX)
/** LAYOUT_TEX with the reduced points (POINTS_TEX_REDUCED in POINTS_TEX's one place): a reduced marked compile's, on the one
 *  line LAYOUT_TEX is, so that no line of the paper moves */
export const LAYOUT_TEX_REDUCED = layoutTex(POINTS_TEX_REDUCED)

/**
 * The separations the prepare's marked compile states (PDF-READER §18.76: a heading's skips, each gap's glue, a run-in title's
 * skip): messages to the log alone, by macros that set nothing, so that every glyph, box and point stays where it was (the TeX
 * gate's cases, lab/pdf/spikes/gap-cases.mjs). After LAYOUT_TEX, whose heading mark and float bracket it reads, and only where
 * its option asks (STATEMENTS_TEX): without it, the marked TeX is LAYOUT_TEX alone. Read by marks/channels.ts readHeads and
 * readGlues; \parskip's shrink needs no TeX (AXT-SKIPS prints \parskip whole: readSkips).
 * - **A heading's skips** (`AXT-SECT h<i>s b <before>`, `a <after>`, `l <\baselineskip>`, `p <\parskip>`, each as TeX prints
 *   it). Once the document begins, LaTeX's \@startsection hands each heading's style, its sixth argument, which TeX executes right
 *   before the title in every path the kernel's \@sect, \@ssect and a run-in title's \@svsechd take, a macro first: it assigns
 *   the before-skip (#4) and the after-skip (#5) to skip registers as \@startsection and \@sect assign them, in the font around
 *   the heading (the style's own switches follow it), with \baselineskip and \parskip there, in the group TeX sets the title in;
 *   the heading's first mark TeX sets (\axt@hm, in horizontal mode, its start `h<i>s`) writes them and spends them. The sign is
 *   the class's: a negative before-skip TeX adds negated (and indents no first paragraph), a negative after-skip sets the title in
 *   the line, its negation the horizontal skip after it. A class that makes its headings with no \@startsection (KOMA-Script's
 *   \scr@startsection, titlesec's own, a chapter's \@makechapterhead) states none; a heading of \@startsection's with no mark
 *   (a class's own \section*{\refname}) spends nothing, its group gone with its title.
 * - **The paper's separations** (`AXT-GLUE <at> <name> <glue>`): LaTeX's float separations (\textfloatsep, \floatsep,
 *   \intextsep and the two-column \dbltextfloatsep, \dblfloatsep; a float page's \@fpsep, \@dblfpsep), its caption's skips
 *   (\abovecaptionskip, \belowcaptionskip, where the class defines them), the footnotes' (\skip\footins, \footnotesep), once
 *   the document begins (`at` 0) and again at each float (`at` the float's serial, its `fs<n>`) for each that changed since it
 *   was last written: a caption's skips as the float's box holds them at its end, inside it (\@endfloatbox's first act closes the
 *   box's group, and a caption skip a float sets is set in that group: the serial its bracket is about to be given), the
 *   separations once the box is closed (after the bracket's wrap: one a float sets inside its box no output routine sees)
 */
export const GAPS_TEX = [
  String.raw`\makeatletter`,
  String.raw`\protected\def\axt@sgset#1#2{\begingroup\skip@#1\relax\@tempskipb#2\relax\xdef\axt@sgt{{\the\skip@}{\the\@tempskipb}{\the\baselineskip}{\the\parskip}}\endgroup\let\axt@sg\axt@sgt}`,
  String.raw`\def\axt@sgw#1#2#3#4#5{\message{^^JAXT-SECT #5 b #1^^JAXT-SECT #5 a #2^^JAXT-SECT #5 l #3^^JAXT-SECT #5 p #4^^J}}`,
  String.raw`\def\axt@sgtell#1{\ifdefined\axt@sg\expandafter\axt@sgw\axt@sg{#1}\global\let\axt@sg\@undefined\fi}`,
  String.raw`\def\axt@glv#1#2#3{\edef\axt@glx{\the#3}\expandafter\ifx\csname axt@gl@#2\endcsname\axt@glx\else\expandafter\global\expandafter\let\csname axt@gl@#2\endcsname\axt@glx\message{^^JAXT-GLUE #1 #2 \axt@glx^^J}\fi}`,
  String.raw`\def\axt@glflt#1{\axt@glv{#1}{textfloatsep}\textfloatsep\axt@glv{#1}{floatsep}\floatsep\axt@glv{#1}{intextsep}\intextsep\axt@glv{#1}{dbltextfloatsep}\dbltextfloatsep\axt@glv{#1}{dblfloatsep}\dblfloatsep\axt@glv{#1}{fpsep}\@fpsep\axt@glv{#1}{dblfpsep}\@dblfpsep\axt@glv{#1}{footins}{\skip\footins}\axt@glv{#1}{footnotesep}\footnotesep}`,
  String.raw`\def\axt@glcap#1{\ifdefined\abovecaptionskip\axt@glv{#1}{abovecaptionskip}\abovecaptionskip\fi\ifdefined\belowcaptionskip\axt@glv{#1}{belowcaptionskip}\belowcaptionskip\fi}`,
  String.raw`\ifdefined\AddToHook\AddToHook{begindocument/end}{\ifdefined\@startsection\let\axt@sst\@startsection\def\@startsection#1#2#3#4#5#6{\axt@sst{#1}{#2}{#3}{#4}{#5}{\axt@sgset{#4}{#5}#6}}\fi\let\axt@sghm\axt@hm\protected\def\axt@hm#1{\ifaxt@off\else\ifhmode\axt@sgtell{#1}\fi\fi\axt@sghm{#1}}\axt@glflt{0}\axt@glcap{0}\ifdefined\@endfloatbox\let\axt@glfb\@endfloatbox\def\@endfloatbox{\axt@glcap{\the\numexpr\axt@bn+1\relax}\axt@glfb\ifvoid\@currbox\else\axt@glflt{\axt@bn}\fi}\fi}\fi`,
  String.raw`\makeatother`,
].join('')
/**
 * Each paragraph's measure as TeX breaks it into lines (PDF-READER §18.77), at its end:
 * `AXT-MEASURE <n> <\hsize> <\hangindent> <\hangafter> <\leftskip> <\rightskip> <\parshape> [<indent> <length>]…`, n the end's
 * serial (POINTS' para/end, `qe<n><code>`, whose hook runs first: the same paragraphs, the gate on, a list of nodes), each
 * dimension as TeX prints it, the two skips' natural sizes, the shape's lines through e-TeX's \parshapeindent and
 * \parshapelength, its count through the primitive \parshape as the head finds it, before any package (wrapfig makes \parshape a
 * macro of its own and keeps the primitive as \@@parshape: read through the macro, `\the` stopped at it, a TeX error each
 * wrapped paragraph). LaTeX's para/end runs before TeX breaks the paragraph, with the values it breaks it by; a message alone, set
 * nothing (the TeX gate's measure cases, lab/pdf/spikes/measure-cases.mjs). Read by marks/channels.ts readMeasures
 */
export const MEASURE_TEX = [
  String.raw`\makeatletter`,
  own`\def\axt@msr{\begingroup\count@\z@\let\axt@msx\@empty\loop\ifnum\count@<\parshape\advance\count@\@ne\edef\axt@msx{\axt@msx\space\the\parshapeindent\count@\space\the\parshapelength\count@}\repeat\message{^^JAXT-MEASURE \axt@pe\space\the\hsize\space\the\hangindent\space\the\hangafter\space\the\dimexpr\leftskip\relax\space\the\dimexpr\rightskip\relax\space\the\parshape\axt@msx^^J}\endgroup}`,
  own`\ifdefined\AddToHook\ifdefined\IndentBox\AddToHook{para/end}{\ifaxt@off\else\ifnum\lastnodetype=-1 \else\axt@msr\fi\fi}\fi\fi`,
  String.raw`\makeatother`,
].join('')
/**
 * Where TeX ends a line at a forced break (PDF-READER §18.77): LaTeX's \@gnewline, every `\\`'s and
 * \newline's way in a paragraph (`\unskip`, then `\nobreak\hfil\break`), once the document begins, sets a point `kb<n>` after the
 * \unskip it begins with, its own taken first (the kernel's then finds the point last and takes nothing: one glue taken, as
 * before), in horizontal mode and while the gate is on: past the line's last glyph, before its \nobreak, no place to break made
 * or lost. LaTeX's `\break` (robust: its own code the macro `\break `, `\penalty-\@M`) sets one too where it ends a line in a
 * paragraph (horizontal mode, not an \hbox's restricted one; PDF-READER §18.77: amsart's `\address{…
 * \hfill\break\indent …}`, 2608.03841v2's eight, the corpus's only uses in a unit's text), before its penalty, nothing taken (an
 * `\hfill` before it stays the line's); none in vertical or math mode, none for \@gnewline's own \break (`\axt@kbskip`). Its
 * robust wrapper is the kernel's: what a write of it writes is as before. A point of the optional class `forced-break`
 * (POINT_CLASSES), kept apart from the marks' points by pageInk (ink.ts FORCED_BREAK); the line TeX ended at a break the marking
 * gives no mark (facts-pass.ts readElements). A `\\` of a centred or ragged block (\@centercr, which ends a paragraph) or a
 * table's row sets none
 */
export const BREAKS_TEX = [
  String.raw`\makeatletter`,
  String.raw`\gdef\axt@kb{0}\def\axt@kbpt{\xdef\axt@kb{\the\numexpr\axt@kb+1\relax}\axt@point{kb\axt@kb}}`,
  String.raw`\def\axt@kbskip{0}`,
  own`\ifdefined\AddToHook\AddToHook{begindocument/end}{\ifdefined\@gnewline\let\axt@gnl\@gnewline\def\@gnewline#1{\ifvmode\else\ifaxt@off\else\unskip\axt@kbpt\fi\fi\def\axt@kbskip{1}\axt@gnl{#1}\def\axt@kbskip{0}}\fi\ifcsname break \endcsname\expandafter\let\expandafter\axt@brk\csname break \endcsname\expandafter\def\csname break \endcsname{\ifhmode\ifinner\else\ifaxt@off\else\ifnum\axt@kbskip=\z@\axt@kbpt\fi\fi\fi\fi\axt@brk}\fi}\fi`,
  String.raw`\makeatother`,
].join('')
/**
 * Which body brackets hold a whole page (PDF-READER §18.76): POINTS brackets each column's main list as the page builder broke it
 * (`bs<n>` .. `be<n>`, its \@makecol hook, before \@makecol sets the top and bottom lists round it), and where no \@makecol ran
 * for a page (a class whose output routine is its own: REVTeX's ltxgrid, aastex631, opticajnl; a page of floats) its
 * \@outputpage hook brackets the whole output box, floats and all, under the same names. Before that hook, in the same hook's
 * code of a label of its own (so that it runs before the head's, top-level code always last), this states the serial that bracket
 * is about to take: `AXT-WHOLE <n>`, a message alone, setting nothing. LAYOUT_TEX keeps its bytes. Read by
 * marks/channels.ts readWhole
 */
export const WHOLE_TEX = [
  String.raw`\makeatletter`,
  String.raw`\def\axt@whole{\ifaxt@bodied\else\ifvoid\@outputbox\else\message{^^JAXT-WHOLE \the\numexpr\axt@bn+1\relax^^J}\fi\fi}`,
  String.raw`\ifdefined\AddToHook\AddToHook{cmd/@outputpage/before}[axt-whole]{\ifcsname ifaxt@bodied\endcsname\axt@whole\fi}\fi`,
  String.raw`\makeatother`,
].join('')
/** the TeX of the statements the marked compile makes where its option asks (live.ts originalFiles `statements`, which
 *  compiledOf sets: after LAYOUT_TEX on its line, and left out of a reduced compile), each slice's in turn:
 *  the separations (GAPS_TEX), each paragraph's measure (MEASURE_TEX), the forced breaks' points (BREAKS_TEX) and the body
 *  brackets that hold a whole page (WHOLE_TEX) */
export const STATEMENTS_TEX = GAPS_TEX + MEASURE_TEX + BREAKS_TEX + WHOLE_TEX

// ---------------------------------------------------------------- a reference's item and its name
/** a reference to a page, not to an item (\pageref): no item's name for it */
const PAGE_REF = /^\\pageref(?![A-Za-z@])/
/** a reference's one label, its command's one argument: [1] the key */
const ONE_KEY = /^\\[A-Za-z]+\*?\s*\{([^{},]*)\}\s*$/
/** a key the marked compile may write into its TeX as the paper writes it: printable ASCII but TeX's characters that would not
 *  stay characters in a definition's body (`\`, the braces, `%`, `#`), and no `^^` (TeX's notation for a character code) */
const TEX_KEY = /^(?!.*\^\^)[^\\{}%#]{1,200}$/
/** the label a reference element names (classOf's `ref` and `eqref`, one label, no page's), as the marked compile writes it
 *  (white space as TeX reads it, one space); null for any other piece */
export function refKeyOf(piece: Piece | null | undefined): string | null {
  if (piece?.t !== 'ph') return null
  const cls = classOf(piece)
  if ((cls !== 'ref' && cls !== 'eqref') || PAGE_REF.test(piece.src)) return null
  const key = ONE_KEY.exec(piece.src)?.[1]?.replace(/\s+/g, ' ')
  return key !== undefined && /^[\x20-\x7e]+$/.test(key) && TEX_KEY.test(key) ? key : null
}
/** each label the paper's reference elements name (refKeyOf), once, in the order its units name them: the list the marked
 *  compile asks TeX about (refsTex), each key by its place in it */
export function refKeysOf(units: readonly { pieces?: readonly Piece[] | undefined }[]): string[] {
  const out = new Set<string>()
  for (const u of units)
    for (const p of u.pieces ?? []) {
      const k = refKeyOf(p)
      if (k !== null) out.add(k)
    }
  return [...out]
}
/**
 * What the marked compile asks TeX about each of the paper's references (`keys`, refKeysOf's), written once the last page is out
 * (enddocument/afterlastpage), when every label of the aux TeX read is defined and so is every name:
 * the label's type, its anchor's (hyperref's, and the kernel's since LaTeX 2023, `{num}{page}{title}{anchor}{}`), the part before
 * its first full stop (`figure.caption.12`'s `figure`, `appendix.A`'s `appendix`: what hyperref's own \autoref reads), else
 * cleveref's (its `<key>@cref` label, `[type][…]…`) where it wrote one, as `AXT-REF <i> <type>`; then the
 * meaning of each of cleveref's capitalised and own names for that type, hyperref's \<type>autorefname and LaTeX's \<type>name
 * that is defined, as `AXT-REFNAME <i> <C|c|a|n> <\meaning>` (the engine's readRefNames takes the first full name); first, once,
 * the language the paper's names are set up for, `AXT-REFLANG <\meaning>` of babel's BCP 47 tag of its main language
 * (\bbl@tbcp@<\bbl@main@language>, the locale's identification.tag.bcp47 that \BCPdata{tag.bcp47} reads: `en`, `en-US`,
 * `pt-BR`; the statement empty where babel knows no tag of it: 2023's babel has none for "brazil"; none without babel):
 * hyperref sets its names for it at \begin{document}, whatever language the text switches to after (2307.16209v1: main
 * language brazil, its text \selectlanguage{english}, hyperref's figure name "Figura"). Nothing is
 * expanded but the label's own definitions, nothing set, nothing written to a file: \meaning reads a name whatever it holds. A
 * label TeX has no definition of, or one with neither form (no hyperref, no cleveref), is passed over. One line, its own
 * \makeatletter; '' for a paper with no reference, whose bytes stay as they were
 */
export function refsTex(keys: readonly string[]): string {
  if (!keys.length) return ''
  return [
    '\\makeatletter',
    '\\def\\axt@rf#1#2{\\begingroup\\edef\\axt@rk{\\detokenize{#2}}\\let\\axt@rt\\@empty',
    '\\ifcsname r@\\axt@rk\\endcsname\\expandafter\\expandafter\\expandafter\\axt@rfh\\csname r@\\axt@rk\\endcsname{}{}{}{}{}\\@nil\\fi',
    '\\ifx\\axt@rt\\@empty\\ifcsname r@\\axt@rk @cref\\endcsname\\expandafter\\expandafter\\expandafter\\axt@rfc\\csname r@\\axt@rk @cref\\endcsname{}\\@nil\\fi\\fi',
    '\\ifx\\axt@rt\\@empty\\else\\message{^^JAXT-REF #1 \\axt@rt^^J}\\axt@rfn{#1}{C}{Cref@\\axt@rt @name}\\axt@rfn{#1}{c}{cref@\\axt@rt @name}\\axt@rfn{#1}{a}{\\axt@rt autorefname}\\axt@rfn{#1}{n}{\\axt@rt name}\\fi\\endgroup}',
    '\\def\\axt@rfc#1#2\\@nil{\\axt@rfct#1[]\\@nil}\\def\\axt@rfct#1[#2]#3\\@nil{\\def\\axt@rt{#2}}',
    '\\def\\axt@rfh#1#2#3#4#5\\@nil{\\axt@rfa#4.\\@nil}\\def\\axt@rfa#1.#2\\@nil{\\def\\axt@rt{#1}}',
    '\\def\\axt@rfn#1#2#3{\\ifcsname #3\\endcsname\\message{^^JAXT-REFNAME #1 #2 \\expandafter\\meaning\\csname #3\\endcsname^^J}\\fi}',
    '\\def\\axt@rflang{\\ifdefined\\bbl@main@language\\message{^^JAXT-REFLANG \\ifcsname bbl@tbcp@\\bbl@main@language\\endcsname\\expandafter\\meaning\\csname bbl@tbcp@\\bbl@main@language\\endcsname\\fi^^J}\\fi}',
    `\\def\\axt@rfall{\\axt@rflang${keys.map((k, i) => `\\axt@rf{${i}}{${k}}`).join('')}}`,
    '\\ifdefined\\AddToHook\\AddToHook{enddocument/afterlastpage}{\\axt@rfall}\\else\\AtEndDocument{\\axt@rfall}\\fi',
    '\\makeatother',
  ].join('')
}

/** POINTS_TEX's point under `latex` (source/latex-front.ts dviEngine), where pdfTeX writes no PDF itself and its \\pdfliteral sets
 *  nothing: xdvipdfmx's, as POINTS_TEX sets it under XeTeX, a `pdf:code` special, the same rendering intent in the content
 *  stream; pdfTeX's where it writes the PDF. DVI_LAYOUT_TEX's last part */
export const DVI_POINTS_TEX =
  '\\let\\axt@pdfpoint\\axt@point\\def\\axt@point#1{\\ifnum\\pdfoutput>0 \\axt@pdfpoint{#1}\\else\\special{pdf:code /axt-#1 ri}\\fi}'
/**
 * LAYOUT_TEX under `latex` (source/latex-front.ts dviEngine: arXiv's DVI compiler, the DVI made a PDF by dvipdfmx): where pdfTeX
 * writes no PDF itself, its destination and its points are xdvipdfmx's, as LAYOUT_TEX sets them under XeTeX — MARK_DEF's
 * XYZ `pdf:dest` (DVI_MARK_DEF's \\axt@dvidest, which goes before LAYOUT_TEX) and a `pdf:code` point (DVI_POINTS_TEX) —, and
 * where it does, LAYOUT_TEX's own (its FitR). Each kind of node TeX sets is the one it sets under XeTeX, a whatsit, so the
 * marks set nothing else (the native cases, lab/pdf/spikes/layout-marks-cases.mjs ONLY=dvi, hold every text item in place).
 * After LAYOUT_TEX, for such a paper alone (compile/live.ts originalFiles, probeFiles): every other engine's files are byte for
 * byte as before. One line, no comment
 */
/**
 * \axtcall{i}, before an author's call (source/latex-front.ts CALLED_AT, layoutMarking: the command of an author block right after
 * another's, an \and inside one): the point `<i>c`, unit i the first after it, where TeX is in horizontal mode alone, set as a
 * closing mark is (\axt@set: every glue, kern and penalty that ends the list taken off, the point set against what came before,
 * each put back), never on an empty list. Measured on the 31 papers that state a call (2026-11-10), where it first set an end
 * mark's way: one glue taken off of two (a macro's space and the source's line end after ICML's marks) left the point between
 * them, TeX broke the centred line at the second and kept the first, the line a space wider (2611.03953v2's first line 1.245 pt
 * to the left); and, being \protected, it began a row of its own where a block ends in `\\` before NeurIPS' \And (TeX's look for
 * \noalign after a row's \cr expands every macro and stops at any other token): an empty row, its strut 10.9 pt (1706.03762v7's
 * second line of names). So it is expandable where LaTeX typesets (\protect its \@typeset@protect, as \axtpma's), to nothing
 * outside horizontal mode — between two rows of an alignment, in vertical mode, in the preamble —, and kept as it is where LaTeX
 * stores text robustly; gobbled in a PDF string (hyperref's pdfauthor from \@author). In the marked compile's head only where the
 * source states a call (compile/live.ts originalFiles): every other paper's bytes as before. After LAYOUT_TEX, whose \axt@set it
 * uses. One line
 */
export const CALL_TEX = own`\makeatletter\def\axtcall{\ifx\protect\@typeset@protect\expandafter\axt@call\else\noexpand\axtcall\fi}\def\axt@call#1{\ifhmode\ifnum\lastnodetype=-1 \else\axt@set{#1c}\fi\fi}\AtBeginDocument{\ifdefined\pdfstringdefDisableCommands\pdfstringdefDisableCommands{\let\axtcall\@gobble}\fi}\makeatother`
/**
 * The carrier (PDF-READER §18.106): the TeX of `\axtpmd`, the opening mark the marking writes before every piece but a display
 * that stands first in the paragraph TeX resumes after a display, whatever its class and whether it sets ink, and before every
 * piece but a display right after such a piece (layoutMarking `carried`). That paragraph's list is empty there, and a point set
 * on it would keep it from being dropped (TeX drops an empty paragraph at its \par and at a display's start: the empty one
 * between two displays would be a line) and cut short the \ignorespaces a LaTeX display ends with, before a macro that expands
 * to nothing and the line end after it: \axtpma sets none there (LAYOUT_TEX's \axt@pmc). On the empty list \axtpmd sets its
 * point in a carrier, `\hbox{<point>\penalty10939}\penalty10939`: a box of nothing (no width, height or depth: no line moves by
 * it). The penalty inside it is the carrier's identity, which nothing outside a finished box reaches; the one after it keeps
 * the set of legal breaks the original's (a penalty past 10000, where TeX never breaks, so that the glue after it is no place
 * to break either, as the paragraph's first glue is none) and is read by \lastpenalty, which takes nothing off. Before the
 * carrier a probe: a \space, which an \ignorespaces in force skips, and which is else set as glue and taken off at once;
 * \ignorespaces is issued again after the carrier only where one was in force. While the list ends with the carrier (\axt@ifcy:
 * its outer penalty last; or, where a paper's macro took that penalty off, its box last, taken with \lastbox and known by the
 * penalty inside it, read through \unhcopy in a scratch box, and set back as it was, its outer penalty with it) the piece has
 * set nothing, and its closing mark and the opening mark of a carried piece after it put their points in the carrier too.
 * Where the paragraph ends with nothing else, the carrier is taken back and the list is as empty as the original's: at any
 * other opening mark of ours (a display after the piece, whose start would break an empty paragraph into a line) and at
 * LaTeX's para/end (CARRY_END_TEX). Where anything stands after it, the paragraph was not empty in the original either, and
 * the carrier stays with its points: 2608.29558v2's and 2608.29782v1's `\delete{…}`, a macro that sets nothing between a
 * display and the text after it, has both. A box is read only while a carrier is pending in the paragraph and no box was made,
 * raised, lowered or unpacked from a register since it: \lastbox sets the box it takes to no shift, so that a raised box of
 * the paper's could not be set back as it was. \everyhbox and \everyvbox say a box was made; \raise, \lower, \unhbox and
 * \unhcopy (and expl3's copies of them, \tex_raise:D, …) say so before they act, with no assignment of theirs past that one
 * and none at all for an \unhbox of the void box (LaTeX's \leavevmode): a first form that read the register's number by
 * \afterassignment took the place of one a package had set, and a section's skip in 2307.16209v1 moved. A box of the paper's
 * read so (appended from a register by \box or \copy, which have no shift) is set back as it was. ALL OF IT ONLY WHILE A
 * CARRIER IS PENDING (\ifaxt@cyon, from the carrier set to the paragraph's end or the take-back): the four wrappers are let in
 * when a carrier is set and the primitives given back when its window closes (\axt@cywrap, \axt@cyunwrap), the hook in
 * \everyhbox and \everyvbox assigns nothing outside it, and so does the paragraph-end hook. Outside the window two things of
 * ours run, assigning nothing: the hook's test in every box (\everyhbox's list is the paper's own, set where it pleases; a token
 * put in and taken out at each window would be an assignment of ours to it inside the paper's groups), and the marks' own
 * \axt@pmc and \axt@pm, whose test of the list's end reads \lastpenalty alone. THE RULE of where the carrier stands is
 * carrySamples' (a piece TeX's display probe said opens no display)
 * In the marked compile's head only where the marking writes an \axtpmd (compile/live.ts originalFiles): every other paper's
 * bytes as before. After LAYOUT_TEX, whose \axt@pmc and \axt@pm it wraps; without LaTeX's para/end (before 2021-06) it is
 * \axtpma. One line
 */
export const CARRY_TEX = own`\makeatletter\newbox\axt@cb\newbox\axt@cyc\newif\ifaxt@cyon\newif\ifaxt@cyb\def\axt@cyhook{\ifaxt@cyon\global\axt@cybtrue\fi}\def\axt@cyinstall{\everyhbox\expandafter{\expandafter\axt@cyhook\the\everyhbox}\everyvbox\expandafter{\expandafter\axt@cyhook\the\everyvbox}}\axt@cyinstall\AtBeginDocument{\axt@cyinstall}\let\axt@raise\raise\protected\def\axt@raisew{\axt@cyhook\axt@raise}\let\axt@lower\lower\protected\def\axt@lowerw{\axt@cyhook\axt@lower}\let\axt@unhbox\unhbox\protected\def\axt@unhboxw#1{\ifx#1\voidb@x\else\axt@cyhook\fi\axt@unhbox#1}\let\axt@unhcopy\unhcopy\protected\def\axt@unhcopyw#1{\ifx#1\voidb@x\else\axt@cyhook\fi\axt@unhcopy#1}\def\axt@cyset#1#2{\expandafter\ifx\csname#1\endcsname\relax\else\expandafter\global\expandafter\let\csname#1\endcsname#2\fi}\def\axt@cywrap{\global\let\raise\axt@raisew\global\let\lower\axt@lowerw\global\let\unhbox\axt@unhboxw\global\let\unhcopy\axt@unhcopyw\axt@cyset{tex_raise:D}\axt@raisew\axt@cyset{tex_lower:D}\axt@lowerw\axt@cyset{tex_unhbox:D}\axt@unhboxw\axt@cyset{tex_unhcopy:D}\axt@unhcopyw}\def\axt@cyunwrap{\global\let\raise\axt@raise\global\let\lower\axt@lower\global\let\unhbox\axt@unhbox\global\let\unhcopy\axt@unhcopy\axt@cyset{tex_raise:D}\axt@raise\axt@cyset{tex_lower:D}\axt@lower\axt@cyset{tex_unhbox:D}\axt@unhbox\axt@cyset{tex_unhcopy:D}\axt@unhcopy}${gateTex('axtpmd', 'axt@pmy')}\g@addto@macro\axt@unw{\let\axtpmd\@gobble}\protected\def\axt@pmy{\ifaxt@off\expandafter\@gobble\else\expandafter\axt@pmyb\fi}\def\axt@pmyb{\ifhmode\expandafter\axt@pmyc\else\expandafter\axt@pmv\fi}\def\axt@pmyc{\ifnum\lastnodetype=-1 \expandafter\axt@cnew\else\expandafter\axt@pmyd\fi}\def\axt@pmyd#1{\axt@ifcy{\axt@cadd{#1}}{\axt@pmc@plain{#1}}}\def\axt@ifcy{\ifnum\ifhmode\lastpenalty\else0\fi=10939 \expandafter\@firstoftwo\else\expandafter\axt@ifcyr\fi}\def\axt@ifcyr{\ifnum\ifaxt@cyon\ifaxt@cyb0\else\ifhmode\lastnodetype\else0\fi\fi\else0\fi=1 \expandafter\axt@cyask\else\expandafter\@secondoftwo\fi}\def\axt@cyask#1#2{\space\axt@cyrd{#1}{#2}}\protected\def\axt@cyrd#1#2{\ifnum\lastnodetype=11 \unskip\let\axt@cyig\relax\else\let\axt@cyig\ignorespaces\fi\setbox\axt@cb\lastbox\setbox\axt@cyc\hbox{\axt@unhcopy\axt@cb\xdef\axt@cyv{\the\lastpenalty}}\global\axt@cybfalse\box\axt@cb\ifnum\axt@cyv=10939 \penalty10939 \expandafter\@firstoftwo\else\expandafter\@secondoftwo\fi{#1\axt@cyig}{#2\axt@cyig}}\def\axt@cnew#1{\space\axt@cdo{\hbox{\axt@mark{#1}\penalty10939}\penalty10939\global\axt@cyontrue\global\axt@cybfalse\axt@cywrap\relax}}\def\axt@cadd#1{\space\axt@cdo{\unpenalty\setbox\axt@cb\lastbox\hbox{\axt@unhbox\axt@cb\unpenalty\axt@mark{#1}\penalty10939}\penalty10939\global\axt@cybfalse\relax}}\def\axt@cback{\space\axt@cdo{\unpenalty\setbox\axt@cb\lastbox\global\axt@cyonfalse\axt@cyunwrap\relax}}\protected\def\axt@cdo#1{\ifnum\lastnodetype=11 \unskip#1\else#1\expandafter\ignorespaces\fi}\let\axt@pmc@plain\axt@pmc\def\axt@pmc#1{\axt@ifcy{\axt@cback}{\axt@pmc@plain{#1}}}\let\axt@pm@plain\axt@pm\protected\def\axt@pm#1{\axt@ifcy{\axt@cadd{#1}}{\axt@pm@plain{#1}}}\ifdefined\AddToHook\ifdefined\IndentBox\else\let\axt@pmy\axt@pma\fi\else\let\axt@pmy\axt@pma\fi\AtBeginDocument{\ifdefined\pdfstringdefDisableCommands\pdfstringdefDisableCommands{\let\axtpmd\@gobble}\fi}\ifcsname l_text_case_exclude_arg_tl\endcsname\expandafter\g@addto@macro\csname l_text_case_exclude_arg_tl\endcsname{\axtpmd\axt@pmy}\fi\makeatother`
/**
 * The carrier's end (CARRY_TEX): at LaTeX's para/end, where the list ends with the carrier (\axt@ifcy), the carrier taken back,
 * so that the paragraph is as empty as the original's and TeX drops it; and no carrier pending after it. Before LAYOUT_TEX in
 * the head: para/end is a reversed hook, whose code of the document's top level runs first and in the order it was added, so
 * this runs before every other hook of ours there (POINTS' `qe`, the measures, the code regions), each of which reads an empty
 * list as none. With CARRY_TEX alone, whose macros it calls; one line
 */
export const CARRY_END_TEX = own`\makeatletter\ifdefined\AddToHook\ifdefined\IndentBox\AddToHook{para/end}{\ifaxt@cyon\axt@ifcy{\unpenalty\setbox\axt@cb\lastbox}{}\global\axt@cyonfalse\axt@cyunwrap\fi}\fi\fi\makeatother`
export const DVI_LAYOUT_TEX = `\\makeatletter\\let\\axt@pdfdo\\axt@destonly\\def\\axt@destonly#1{\\ifnum\\pdfoutput>0 \\axt@pdfdo{#1}\\else\\axt@dvidest{#1}\\fi}${DVI_POINTS_TEX}\\makeatother`

/** a colour piece's name in the log, `c<unit>.<k>` */
const COLOUR_LINE = /^AXT-COLOUR c(\d{1,9})\.(\d{1,9}) (.*)$/
/** a log line TeX wraps at (max_print_line) */
const PRINT_LINE = 79
/**
 * Each colour piece's fill as TeX set its run, from the marked original's log (LAYOUT_TEX's AXT-COLOUR at the piece, the
 * last pass's: lastTexLog): [[unit, k, 0xRRGGBB]], rising by unit and k, the driver's colour string read by colour.ts
 * fillOfColour. A piece TeX set twice in two colours (a moving argument typeset in two places) has no entry, nor has one
 * whose string is of no form known (a dvips named colour): its colour is not known. A line TeX wrapped at its 79 characters is
 * joined back
 */
export function readColours(log: string | null | undefined): [unit: number, k: number, rgb: number][] {
  const lines = lastTexLog(typeof log === 'string' ? log : '').split('\n'),
    seen = new Map<string, number | null>(),
    twice = new Set<string>()
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!
    if (!line.startsWith('AXT-COLOUR ')) continue
    while (line.length % PRINT_LINE === 0 && i + 1 < lines.length && lines[i + 1] !== '') line += lines[++i]!
    const m = COLOUR_LINE.exec(line)
    if (!m) continue
    const key = `${m[1]}.${m[2]}`,
      rgb = fillOfColour(m[3]!.trim())
    // (a piece set in two colours, or once in a form not known, has none, whatever comes after)
    if (seen.has(key) && seen.get(key) !== rgb) twice.add(key)
    seen.set(key, rgb)
  }
  const out: [unit: number, k: number, rgb: number][] = []
  for (const [key, rgb] of seen)
    if (rgb !== null && !twice.has(key)) {
      const [i, k] = key.split('.').map(Number)
      out.push([i!, k!, rgb])
    }
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1])
}

/** every destination name the marked original may hold (without its 'axt-'): a unit's start or end (MARK_DEF), a page's
 *  columns, a cell's (t) or a heading's (h) start or end, a placeholder's (p) or a footnote call's (n) opening or closing
 *  mark by its unit and source piece index, a draft image frame's corner (g), a babel name's start or end by its
 *  occurrence and key (n<occurrence>.<key>.s, NAMES_TEX). Not a cell's end point (`t<i>x`, LAYOUT_TEX's template end): the
 *  stream's reading alone reads it (stream.ts ownedOf, by the marking's `ends`), and the marks file, whose names this
 *  pattern filters, takes none of it */
export const MARK_NAME = /^(?:\d+[se]|c[12]-\d+|[th]\d+[se]|[pn]\d+\.\d+[ab]|g\d+[abt]|n\d+\.[a-z]{1,16}\.[se])$/

// ---------------------------------------------------------------- the marking
/** a colour piece: a \textcolor's open (`\textcolor{blue!60!black}{`, `\textcolor[rgb]{0,0,1}{`) or a \color switch
 *  (`\color{red}`, `\color[HTML]{245B60}`): its run's text is set in the colour, which the marked original writes at it
 *  (LAYOUT_TEX's AXT-COLOUR, readColours) */
const COLOUR_OPEN = /^\\textcolor\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}\s*\{$/,
  COLOUR_SWITCH = /^\\color\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}$/
export const colourPieceOf = (p: PieceLike | null | undefined): boolean =>
  (p?.t === 'open' && COLOUR_OPEN.test(p.src ?? '')) || (p?.t === 'ph' && COLOUR_SWITCH.test(p.src ?? ''))

const WORD_END = /[\p{L}\p{N}]$/u
/**
 * Whether a placeholder is a call of one of the paper's macros that reads nothing past its own arguments (`complete`, name →
 * arity: source/latex-front.ts completeMacros, from the macro's definition) with those arguments all in it: the command, then as
 * many arguments as it takes, each a brace group or one token (TeX skips the spaces before each), and nothing after them
 * but white space, or an empty group for a macro of none (`\method{}`, as the front end keeps it)
 */
export function completeCall(
  p: PieceLike | null | undefined,
  complete: ReadonlyMap<string, number> | null | undefined,
): boolean {
  if (!complete?.size || p?.t !== 'ph' || typeof p.src !== 'string') return false
  const m = /^\\([A-Za-z@]+)/.exec(p.src)
  const arity = m && complete.get(m[1]!)
  if (arity === undefined || arity === null) return false
  const s = p.src
  let k = m![0].length
  const spaces = () => {
    while (k < s.length && /\s/.test(s[k]!)) k++
  }
  for (let n = 0; n < arity; n++) {
    spaces()
    if (k >= s.length || s[k] === '}') return false
    if (s[k] === '{') {
      let depth = 0,
        j = k
      for (; j < s.length; j++) {
        if (s[j] === '\\') {
          j++
          continue
        }
        if (s[j] === '{') depth++
        else if (s[j] === '}' && --depth === 0) break
      }
      if (j >= s.length) return false
      k = j + 1
    } else if (s[k] === '\\') {
      const c = /^\\(?:[A-Za-z@]+|.)/s.exec(s.slice(k))
      k += c ? c[0].length : 1
    } else k++
  }
  spaces()
  if (arity === 0 && s.startsWith('{}', k)) {
    k += 2
    spaces()
  }
  return k === s.length
}
/** a source that ends an environment: \end skips the spaces after it where the environment says so (a display's,
 *  subequations' after a \label: 2608.12255), and a mark is the first thing it would not skip */
const ENDS_ENV = /\\end\s*\{[^{}]*\}\s*$/
/** a source that ends in a control sequence: TeX skips the spaces after a control word, and a macro of either may look
 *  ahead. Not LaTeX's \), which reads nothing after it */
const ENDS_IN_CS = /\\(?:[A-Za-z@]+\*?|[^A-Za-z@)])$/
/** a piece that sets ink between a front unit's texts and may have a point on each side (layoutMarking): an inline formula, or a
 *  command with an argument (a name's mark, `\\inst{1}`, `\\textsuperscript{1}`, `\\IEEEauthorrefmark{1}`, an ORCID); not one
 *  of TeX's and LaTeX's that set no ink (INVISIBLE), nor a forced break; one TeX's probe said sets no ink keeps no mark (`none`) */
const BETWEEN_TEXTS = (p: Piece): boolean =>
  p.t === 'ph' &&
  (MATH.test(p.src ?? '') || (/^\\[A-Za-z@]+\*?\s*[[{]/.test(p.src ?? '') && !INVISIBLE.test(p.src ?? '')))
/** a placeholder whose macro may look at what follows it: a paper's macro (\xspace, \@ifnextchar[ after its argument;
 *  \@esphack's \ignorespaces after \todo, \nocite, \marginpar), a footnote's call (fnpct's \footnote moves the
 *  punctuation after it), \xspace itself, and a prefix that applies to the next token (\protect\eqref: a mark between
 *  them takes the \protect, and is written to the list of figures as itself, 2608.23586). It gets no closing mark, and
 *  the piece right after it no mark at all, which its macro would see in that piece's place */
const LOOKS_AHEAD = (p: PieceLike | null | undefined): boolean => {
  // (a pair's tail argument is read as the pair's close is: what follows the call is read by its macro as before)
  if (tailPiece(p)) return false
  // (a name of the no-ink lists the paper defines (ownNoInk): its definition decides where the source reader reads it, one that
  // takes a parameter may read what follows it, one of none reads nothing; one the reader does not hold reads as the name did,
  // nothing after it (the compile guard the backstop, as for the name itself); a prefix, whatever its definition, still applies
  // to the token after it)
  if (ownNoInk(p)) return ownReading(p) === 'args' || PREFIX_END.test(p!.src ?? '')
  const cls = classOf(p)
  return cls === 'macro' || cls === 'footnote' || (p?.t === 'ph' && PREFIX_END.test(p.src ?? ''))
}
/** a source that ends in a prefix that applies to the next token: xspace.sty's \xspace, latex.ltx's \protect, TeX's primitives
 *  \noexpand, \expandafter, \string, \global, \long, \outer, \immediate and e-TeX's \unexpanded, \detokenize, \protected */
const PREFIX_END =
  /\\(?:xspace\*?|protect|noexpand|expandafter|string|unexpanded|detokenize|global|long|outer|protected|immediate)$/
/** a placeholder that reads nothing after it, whatever else it is: a LaTeX text symbol (source/text-symbols.ts: `\S`, `\%`, `\_`,
 *  each one character by the kernel's own definition, no argument and no look ahead), where LOOKS_AHEAD's class of a macro
 *  takes it for a paper's macro. The piece right after it keeps its marks ("\S\ref{sec:a}"); its ink is read as any macro's
 *  is, by the probe and its own rows. The ink-free ones (source/tex-kernel.ts) never come here: INVISIBLE has no class for them */
const READS_NOTHING = (p: PieceLike | null | undefined): boolean => p?.t === 'ph' && symbolText(p.src) !== null

/** a call of mathtools' \noeqref with its argument (layoutMarking's `ahead`) */
const NOEQREF = /^\\noeqref\s*\{/

/** a group's opening by a command that reads that argument verbatim, as characters, whatever definition the front end
 *  read for it: url.sty's \url and \path, hyperref's \url and \nolinkurl, breakurl's \burl, hyperref's \href's first
 *  argument (its options before it; its second, the link's text, is text). A mark inside is printed as its own name:
 *  2610.19860's llncs.cls falls back to \def\url#1{#1} where \url is undefined, the front end read that as \url's
 *  definition and its argument as a group, and hyperref's \url, in force, set \axtpma{p176.4a} on page 16 */
const VERBATIM_ARG = /\\(?:url|nolinkurl|path|burl|href\s*(?:\[[^\]]*\])?)\s*\{$/
/**
 * Where a unit's start mark goes, as patch places it: the first piece at or after it, from `from`, the start mark before
 * that piece's opening mark (`opens`). The commands at the
 * unit's head that patch passes over — \noindent, a run-in heading's macro, a table row's \cline or \multicolumn — get
 * no mark: in vertical mode the opening mark would wait for the start mark set after them, at another place; at a table
 * row's start it would begin the cell before \cline's \noalign or \multicolumn's \omit, which TeX refuses. A unit that
 * opens with a footnote's call gets no start mark (patch); its pieces after the call are in the paragraph the call began
 */
export function headEnd(pieces: readonly Piece[], from = 0): number {
  for (let k = from; k < pieces.length; k++) {
    const p = pieces[k]!
    if (p.t === 'text') {
      const s = p.src ?? p.s
      const w = /^[ \t\r\n]*(?=[^ \t\r\n])/.exec(s)
      if (!w) continue
      const prev = k > from ? pieces[k - 1] : null
      return w[0].length === 0 && prev?.t === 'ph' && /\\[A-Za-z@]+\*?$/.test(prev.src) ? k - 1 : k
    }
    if (p.t === 'open') continue
    // (a placeholder the start mark takes for the head's first word, the source reader's own reading (latex-front.ts
    // firstWordPiece): an inline formula or citation, an identifier, a number an entry keeps (PDF-READER §18.81: an entry's year))
    if (p.t === 'ph') {
      if (firstWordPiece(p.src)) return k
      continue
    }
    return k + 1
  }
  return pieces.length
}
/** a forced break, which in a table the scanner does not read as one ends a row: what follows begins the next row (`\\\\` with
 *  its star, its room and the spaces before it, \\cr, \\crcr, \\tabularnewline: \\newline ends no row) */
const BREAK = /^\\(?:\\|(?:cr|crcr|tabularnewline)(?![A-Za-z@]))/
/** whether a piece is such a break: by its source (BREAK), or as the source reader states it a forced break (forcedBreak), a
 *  paper's row-ending macro inside a grid cell, whose body ends a row as `\\\\` does (§18.75); not \\newline nor \\break,
 *  stated ones too, which end no row */
const breaks = (p: Piece | undefined): boolean =>
  p?.t === 'ph' && (BREAK.test(p.src ?? '') || (forcedBreak(p) && !/^\\(?:newline|break)$/.test(p.src ?? '')))
/** the pieces passed over, by index: at the unit's head (headEnd), and the same way after each forced break and each
 *  alignment tab, where a table's row or cell may begin in a table the scanner read as prose (aastex's deluxetable:
 *  \enddata after the last row's \\; tabularray's \SetCell, which must open its cell) */
function passedOver(pieces: readonly Piece[]): Set<number> {
  const out = new Set<number>()
  const skip = (from: number) => {
    for (let k = from, end = headEnd(pieces, from); k < end; k++) out.add(k)
  }
  skip(0)
  pieces.forEach((p, k) => {
    if (breaks(p) || (p.t === 'ph' && p.src === '&')) skip(k + 1)
  })
  return out
}

/**
 * The units with their layout marks as pieces of their own — each unit copied, a footnote's call pointing at its note's copy,
 * the paper's units untouched — and each unit's mark for patch(): MARK_DEF's for a marked unit, a cell's and a heading's own.
 * `mark` takes a unit or its copy.
 * A placeholder of a class in `classes`, at index k of unit i, in a unit with a mark, gets \axtpma{p<i>.<k>a} before it
 * (\axtpmm for an inline formula, set on the empty list after a display too) and \axtpm{p<i>.<k>b} after it (`n` for a
 * footnote's call), but where a mark would change what TeX does:
 * - none at a unit's head before its start mark, nor so after a forced break or an alignment's tab (passedOver);
 * - none right after a piece that may look ahead (LOOKS_AHEAD), unless it reads nothing after it (READS_NOTHING: a text
 *   symbol) or TeX answered that a mark there changes nothing (`switches`: a footnote's call's `word`, or its `call` before
 *   another call), and none for a paper's macro glued to
 *   the letters before it, which may be letters of the same word;
 * - as TeX answered for the piece's command and what follows it (`switches`, the paper's own switch: readMarkProbe):
 *   none (a package sets the full stop before a citation against the word before it, where an opening mark would part
 *   them and lose their kern, and looks for it where the closing mark would stand: 2608.23865, up to 0.85 pt), or the
 *   opening mark alone (REVTeX's superscripts take the token after a citation in a \csname), or both;
 * - the opening mark only for a piece that may look ahead (but a footnote's call TeX answered for), and where the
 *   closing one would follow a control sequence (TeX skips the spaces after a control word), white space (a mark there
 *   would stand on the next line, a blank one no paragraph's end any more: 2608.08350's `.\` before one) or an
 *   environment's \end
 * - none inside a group whose opening command reads that argument verbatim, as characters (VERBATIM_ARG), at any depth:
 *   a mark there would be printed as its own name
 */
/** (each copy is its unit's, every field kept but its pieces: the units' own type, of their files) */
export function layoutMarking<U extends Unit>(
  units: readonly U[],
  classes: readonly MarkClass[],
  o?: MarkingOptions,
): { units: U[]; mark: (u: U) => UnitMark }
export function layoutMarking(
  units: readonly Unit[],
  classes: readonly MarkClass[],
  { switches = null, inkless = null, complete = null, apart = null, quiet = null }: MarkingOptions = {},
): Marking {
  const on = new Set(classes)
  /** the sources TeX's display probe said open no display: the only pieces a carrier stands before (carrySamples) */
  const known: ReadonlySet<string | undefined> = new Set(quiet ?? [])
  /** a paper's macro TeX said sets no ink (readInkProbe): no mark, as an invisible placeholder has none */
  const none: ReadonlySet<string | undefined> = new Set(inkless ?? [])
  /** the paper's macros that read nothing past their arguments (completeMacros): a call of one with all of them, which TeX
   *  answered for (the mark probe asks about them: probeSamples), looks at nothing after it as far as its own reading goes;
   *  what its body sets may (a citation, a footnote, a kern after its last letter), so its closing mark is TeX's answer, and the
   *  piece after it keeps its marks only past white space where TeX answered that a mark there moves nothing. A call TeX did
   *  not answer for looks ahead as any macro does */
  const closed = completeMap(complete)
  /** the call the probe asked about for each complete macro (probeSamples, over the same units): a call of it with other
   *  arguments may end in another glyph, which TeX kerns otherwise with what follows (`\\fmt{x}{V}.` under mathptmx, the
   *  probe's `\\fmt{x}{x}.`), so its answer is that call's, and a call of no arguments's at all */
  const asked =
    switches && closed.size ? (probeSamples(units, closed).filter((s) => s.own && !s.front) as CommandSample[]) : []
  const probed = new Map<string | null, string>(asked.map((s) => [s.command, s.src]))
  /** the placeholder each complete macro's probed call is glued to (probeSamples' `glued`), TeX's answer for it the `call`
   *  follower's: a call glued to a placeholder of that source has its closing mark where TeX answered that a mark between the
   *  two moves nothing (2610.21098's `\\HarnessLimitShare{}\\%`: a kern between the number's last digit and the next
   *  glyph, which a mark would take, is the font's to say) */
  const glued = new Map<string | null, string | undefined>(
    asked.filter((s) => s.glued).map((s) => [s.command, s.glued]),
  )
  const answered = (p: PieceLike | null | undefined): boolean =>
    completeCall(p, closed) &&
    !!switches?.[commandOf(p)!] &&
    (closed.get(commandOf(p)!.slice(1)) === 0 || probed.get(commandOf(p)) === p!.src)
  const looks = (p: PieceLike | null | undefined): boolean => LOOKS_AHEAD(p) && !answered(p)
  const gluedTo = (p: PieceLike | null | undefined, next: Piece | undefined): boolean =>
    next?.t === 'ph' && answered(p) && glued.get(commandOf(p)) === next.src
  // (white space after a call that ends in a control word is none: TeX skips it, and the next piece stands against the call's
  // last letter, where its mark's whatsit would let TeX hyphenate the word a citation's box keeps whole: `\\tf \\cite{a}`)
  const opensAfter = (after: PieceLike, spaced: boolean): boolean =>
    spaced && !ENDS_IN_CS.test(after.src ?? '') && answered(after) && switches![commandOf(after)!]![6] === '0'
  /** the paper's macros whose box TeX began with a node apart from a word (readInkApart): glued to one, none of its letters */
  const parted: ReadonlySet<string | undefined> = new Set(apart ?? [])
  /** what TeX answered for a piece's command before what follows it: a code of readMarkProbe's ('x' no answer: no mark
   *  as '2'); with `switches` and no answer for an asked class's command, '2' too — no mark where TeX did not say one
   *  is safe; with no `switches` at all (the probe not run), undefined: the marks as before */
  const answer = (p: Piece, next: Piece | undefined): string | undefined => {
    if (!switches) return undefined
    const codes = switches[commandOf(p) ?? '']
    if (!codes) return ASKED.has(classOf(p)) ? '2' : undefined
    const code =
      classOf(next) === 'footnote' && classOf(p) === 'footnote'
        ? codes[7] === '0'
          ? codes[6]
          : codes[7] === 'x'
            ? 'x'
            : '1'
        : gluedTo(p, next)
          ? codes[7]
          : codes[next?.t === 'text' && next.s[0] && PUNCT.includes(next.s[0]) ? PUNCT.indexOf(next.s[0]) : 6]
    return code === 'x' ? '2' : code
  }
  /** what TeX answered for a front piece between its unit's texts, its call as it stands, before what follows it (probeSamples'
   *  `front`): a code as answer's, 'x' as '2'; undefined where the probe asked nothing of it (no switches, past
   *  FRONT_PROBE_MAX, a piece of no sample) — and no closing mark then */
  const frontSaid = (p: Piece, next: Piece | undefined): string | undefined => {
    const codes = p.t === 'ph' && p.src ? switches?.[frontKey(p.src)] : undefined
    if (!codes) return undefined
    const code = codes[next?.t === 'text' && next.s[0] && PUNCT.includes(next.s[0]) ? PUNCT.indexOf(next.s[0]) : 6]
    return code === 'x' ? '2' : code
  }
  /** whether a piece after one that may look ahead may have its marks: TeX answered so for a footnote's call */
  const free = (after: PieceLike | null, p: Piece): boolean =>
    classOf(after) === 'footnote' &&
    !!switches?.[commandOf(after)!] &&
    (classOf(p) === 'footnote' ? switches![commandOf(after)!]![7] === '0' : switches![commandOf(after)!]![6] === '0')
  /** TeX's answer for the placeholder at `q` of a unit's pieces and the paper's macro right before it, past white space alone
   *  or none (pairOf, aheadSamples; readMarkProbe: `0` every mark moves nothing, `1` the macro's opening mark alone and the
   *  placeholder's, `2` or `x` none on the placeholder), with that macro's piece; null where the pair was not asked about */
  const aheadSaid = (
    pieces: readonly Piece[],
    q: number,
    lead: string,
  ): { m: PhPiece; at: number; code: string } | null => {
    const pair = switches ? pairOf(pieces, q) : null,
      code = pair ? switches![aheadKey(pair[0].src, pair[1], (pieces[q] as PhPiece).src, lead)] : undefined
    return code === undefined ? null : { m: pair![0], at: pair![2], code }
  }
  /** the paper's macros that got their opening mark, by piece: a placeholder after one is marked only so, as TeX was asked */
  const opened = new Set<PieceLike | null | undefined>()
  const base = markUnits(units),
    front = frontMarks(units)
  const index = new Map(units.map((u, i) => [u, i]))
  const own = (u: Unit): UnitMark => {
    const i = index.get(u)
    if (u.kind === 'cell') return { start: `${START_LEAD}\\axtmark{t${i}s}`, end: `\\axtend{t${i}e}` }
    // (a front heading too, a class's command whose text it hands elsewhere as well — ICML's \\icmltitle, set in a box the class
    // measures and never ships, in its running head and in the PDF's title —: a heading's marks set nothing in the output
    // routine's heads, are gobbled in a PDF string and written to no file (the gate, LAYOUT_TEX), set no destination in a box
    // never shipped, and a title's end mark alone is set where TeX sets the title, its first occurrence the unit's where the
    // class sets it again (own/own.ts ownOf). Left with no mark, the title's ink had no group: 2610.22195v1 p1u0 stayed English)
    if (u.kind === 'heading') return { start: `\\axthmark{h${i}s}`, end: `\\axthmark{h${i}e}` }
    // (the front matter's units: their unit marks)
    // (and an author's call the source states before it, source/latex-front.ts CALLED_AT: its point `<i>c`, CALL_TEX)
    const f = front(u)
    if (f) {
      const at = calledAt(u)
      return at === undefined ? f : { ...f, call: `\\axtcall{${i}}`, callAt: at }
    }
    return base(u)
  }
  const copies = units.map((u) => ({ ...u }))
  const copyOf = new Map(units.map((u, i) => [u, copies[i]]))
  units.forEach((u, i) => {
    const passed = own(u) ? passedOver(u.pieces) : null
    // (a front matter unit's marks robust: a class may store its text with \protected@xdef before it sets it — \thanks, whose
    // note the title sets —, where \axtpma, which a moving argument's copy must not carry, takes its argument off; with
    // \protect before it, it is stored as it is and set where the note is: 2610.20484's \texttt and 2610.11256's \href in a
    // \thanks were LOST, their marks gone)
    const lead = front(u) ? ROBUST_LEAD : ''
    // (the pieces inside the unit's own marks, as patch writes them: from its head's end to its last text, every piece of a unit
    // with no text (no end mark). A look-ahead answer gives marks to a piece inside alone: one past the end mark (2610.20848v1's
    // keywords, `Radio astronomy\axtend{38e} \sep \src`) is no piece of the unit's ink, and its opening point there read the
    // whole line)
    const inside = insideMarks(u)
    // (a piece that sets ink between the texts of a front unit — a name's mark in a unit of several names, `Ann Lee\\inst{1},
    // Bob Ray` — gets its closing mark before the next name's text where TeX's probe answered, for that call as it stands and
    // what follows it, that the mark changes nothing (frontSaid, probeSamples' `front`): a macro that reads what follows it,
    // `\\@ifnextchar,{…}{…}`, would read the mark and print other content. No answer, no closing mark: the member stays as the
    // line reads it. Every other rule of the marking as for any piece: no mark of its own glued to a word unless TeX said its box
    // begins apart (`bare`), none after a command that reads what follows it, the opening point of one after a forced break before
    // the break. PDF-READER §18.111)
    const betweens = new Set(betweenOf(u, !!lead)),
      between = (k: number): boolean => betweens.has(k)
    // (its closing mark before the next name's text alone: before another piece, whose ink would be no one's where that piece
    // gets no mark of its own, 2608.11884v1's `\\textsuperscript{1,2}\\corresponding`, the two pieces one run as before)
    const closesBetween = (k: number): boolean => {
      const src = (u.pieces[k] as PhPiece).src ?? ''
      return (
        between(k) &&
        u.pieces[k + 1]?.t === 'text' &&
        !(ENDS_IN_CS.test(src) && !identifierPiece(src)) &&
        !/\s$/.test(src) &&
        !ENDS_ENV.test(src)
      )
    }
    let last: Piece | null = null,
      gap = false,
      beforePrefix: Piece | null = null,
      gapBefore = false
    /** the pieces whose closing mark goes after the punctuation mark their command moves (TeX's 3), by index: that mark */
    const movedAt = new Map<number, PhPiece>()
    /** the pieces with the carrier's opening mark (\\axtpmd, CARRY_TEX): each first after a display, or after such a piece,
     *  white space alone between, that TeX's display probe said opens no display (`known`); `chain`, those and the ones it did not */
    const carried = new Set<Piece>(),
      chain = new Set<Piece>()
    /** the groups open at a piece, innermost last: whether each is, or is inside, an argument read verbatim */
    const verbatim: boolean[] = []
    /** the paper's macros this unit sets with no mark of their own, by index (none TeX said sets no ink): those passed over that
     *  nothing before them reads (at its head they get a head point) and those glued to the word before them (right after its last
     *  text they get the point after their group; below) */
    const bare = new Set<number>()
    const out = u.pieces.map((p, k): Piece[] => {
      const piece = p.t === 'nested' ? { ...p, unit: copyOf.get(p.unit) ?? p.unit } : p
      // (backref's list after an entry, no byte of the source: the name of its marks, which LAYOUT_TEX's hook sets around the list
      // where TeX sets it, after the entry's end mark; none in a unit of no mark, nor with the paper's macros unmarked)
      if (backrefPiece(p)) return own(u) && on.has('macro') ? [{ t: 'ph', src: `\\axtbrname{p${i}.${k}}` }] : []
      // (`spaced`: white space alone between the piece before and this one; after a prefix (PREFIX_WORDS: \protect), the piece
      // before the prefix's, the pair one command whose marks stand before the prefix)
      const prefix = prefixAt(u.pieces, k),
        prefixed = prefix >= 0
      const after = prefixed ? beforePrefix : last,
        spaced = prefixed ? gapBefore : gap
      if (p.t !== 'text' || /[^ \t\r\n]/.test(p.s)) {
        if (p.t === 'ph' && prefixWord(p.src)) {
          beforePrefix = last
          gapBefore = gap
        }
        last = p
        gap = false
      } else gap = true
      if (p.t === 'open') verbatim.push(verbatim.at(-1) === true || VERBATIM_ARG.test(p.src ?? ''))
      else if (p.t === 'close') verbatim.pop()
      if (verbatim.at(-1) === true) return [piece]
      // (a pair's tail argument (tailSamples): its marks inside its braces where TeX answered that they move nothing and that it
      // sets something, `\\authorname{Ann Lee}{\\axthpk{p1.3a}1,2\\axtpm{p1.3b}}`; else it stands as the paper writes it)
      if (tailPiece(p)) {
        const call = own(u) && inside(k) ? tailCall(u.pieces, k) : null
        if (!call || switches?.[tailKey(call.src, call.n, lead)] !== '0') return [piece]
        const tail = (p as PhPiece).src
        // (its opening mark \\axthpk's, as the probe asked: set on a box's empty list too)
        return [{ t: 'ph', src: `{${lead}\\axthpk{p${i}.${k}a}${tail.slice(1, -1)}${lead}\\axtpm{p${i}.${k}b}}` }]
      }
      // (a colour piece: its colour written to the log right after it, inside its group, where its run is set: no node)
      if (colourPieceOf(p)) return [piece, { t: 'ph', src: `\\axtcolour{c${i}.${k}}` }]
      // (a placeholder right after a paper's macro that got its opening mark, past white space alone or none, has its marks where
      // TeX answered that its opening mark there moves nothing, the word before it hyphenated as before: aheadSamples. A complete
      // call's too, which its own answer leaves none there; its closing mark is its own answer's. A front unit's as well: its
      // marks robust (`lead`), the probe's boxes set them so (aheadSection), the answer keyed by the lead: an answer about
      // another token list is none)
      // (and right after one that has no mark of its own by the marking's own rules: passed over at its unit's head, before the
      // start mark (a cell's \\boldmath, an author's \\IEEEauthorrefmark{2}), or one TeX answered sets no ink (`none`: a
      // reference's \\doiprefix). TeX's 0 or 1 was answered with that macro's opening mark before it, a mark before the macro that
      // reads none of what follows it: the mark the answer allows on the placeholder is given there too)
      const pairSaid = inside(k) ? aheadSaid(u.pieces, k, lead) : null
      const unmarkedLead = !!pairSaid && !opened.has(after) && (!!passed?.has(pairSaid.at) || none.has(pairSaid.m.src))
      // (no pair asked: a display after mathtools' \\noeqref, where the source reader found no definition of it in the paper and TeX
      // answered that this call sets no ink: \\label's shape, a write between \\@bsphack and \\@esphack, which reads nothing past
      // its argument)
      const ahead = pairSaid
        ? pairSaid.m === after &&
          (opened.has(after) || unmarkedLead) &&
          (pairSaid.code === '0' || pairSaid.code === '1')
        : displayPiece(p) && after?.t === 'ph' && NOEQREF.test(after.src) && none.has(after.src) && !ownReading(after)
      // (`reads`: the piece before this one may read what follows it, so that nothing of ours may stand between them)
      const reads =
        LOOKS_AHEAD(after) && !READS_NOTHING(after) && !free(after, p) && !opensAfter(after!, spaced) && !ahead
      const cls = passed && !passed.has(k) && !reads ? classOf(p) : null
      if (!cls || !on.has(cls) || (cls === 'macro' && none.has(p.src))) {
        if (!cls && passed?.has(k) && !reads && on.has('macro') && classOf(p) === 'macro' && !none.has(p.src))
          bare.add(k)
        return [piece]
      }
      // a paper's macro may set letters: glued to the word before, it is part of it (an accent, \\ss), and a mark would
      // part the word's hyphenation and kerns — but not one whose box TeX began with a node apart from it (`apart`: a kern, glue,
      // a colour), which no kern or ligature of the letters before it reaches and their hyphenation ends at (`0.58\\pp`, \\pp
      // `\\,pp`)
      // — nor one LAYOUT_TEX's opening mark sets in a box of its own glued to a letter (BOXY, \\axt@boxy: \\textsuperscript, \\mbox),
      // as it does before a formula: TeX hyphenates no word a box or a formula follows and kerns no letter with either, so the
      // word ends where it ended (an author's `Zhou\\textsuperscript{1}`, 2610.21924v1 u1: its affiliations had no mark, the
      // author line English). Not past a prefix, which \\axt@boxy would see in the command's place
      // (the piece before a prefix's, past it: the pair is one command, glued to the word before it as the command alone would be)
      const before = u.pieces[(prefixed ? prefix : k) - 1],
        next = u.pieces[k + 1]
      if (
        cls === 'macro' &&
        before?.t === 'text' &&
        WORD_END.test(before.s) &&
        !parted.has(p.src) &&
        !(BOXY.test(p.src!) && !prefixed)
      ) {
        bare.add(k)
        return [piece]
      }
      // (a complete call keeps its opening mark whatever TeX answered for what follows, as any macro of the paper's has it: the
      // answer is the closing mark's and the next piece's alone)
      // (TeX's answer for a paper's macro is its probed call's: a call of it the probe did not ask about, one short of its
      // arguments or with others, has its opening mark as any macro of the paper's, whatever was answered)
      // (3, before a punctuation mark the command moves in front of its own ink — cite.sty's superscripts, natmove, fnpct —, where
      // TeX answered that its opening mark and a closing one after that mark move nothing: both so, the closing one inside the text
      // after it, past its first character (`movedAt`); a paper's macro keeps its opening mark alone, as for 2; a text piece whose
      // source is not its text there (an accent's letter joined to it), none)
      const fronted = cls === 'macro' && between(k) ? frontSaid(p, next) : undefined
      const raw = fronted ?? (cls === 'macro' && !answered(p) ? undefined : answer(p, next))
      // (4, before a word: TeX answered that the call's `{}` box differs from the call as the paper sets it — the space its
      // tokenizer skips after a control word, which a closing mark would keep — and that its box with the opening mark is the
      // call's own (punctuationSection): its opening mark alone, as for a paper's macro — `\footnotemark of`, first after a display
      // too, where its carrier is all that gives the paragraph its opening point. Only on that answer: a 2 there (the opening
      // mark changes the box) and no answer at all keep no mark)
      const said =
        ((raw === '2' || raw === '3') && cls === 'macro') || raw === '4'
          ? '1'
          : raw === '3' &&
              !(
                next?.t === 'text' &&
                next.s[0] !== undefined &&
                PUNCT.includes(next.s[0]) &&
                (next.src === undefined || next.src[0] === next.s[0])
              )
            ? '2'
            : raw
      if (said === '2') return [piece]
      const name = `${cls === 'footnote' ? 'n' : 'p'}${i}.${k}`
      // (an inline formula's opening mark is set on the empty list too: \axtpmm, LAYOUT_TEX; every piece but a display that stands
      // first in the paragraph TeX resumes after a display, whatever its class, has the carrier's, \axtpmd: CARRY_TEX; so has
      // every piece but a display right after such a piece, which TeX sets first where that one set nothing. `opens`: the mark
      // that opens the piece after it, which patch writes after the unit's start mark where that mark goes before this piece)
      // (the carrier only before a piece TeX's display probe said opens none: carrySamples, `known`; a piece of the chain it did
      // not say so of keeps \\axtpma, and the chain goes on past it)
      const inChain = cls !== 'display' && !displayPiece(p) && (displayPiece(after) || (!!after && chain.has(after)))
      if (inChain) chain.add(p)
      const carry = inChain && known.has(carrySource(p))
      if (carry) carried.add(p)
      // (an identifier's \axthpk: it begins with a character, so in vertical mode, where a box's paragraph opens with it, the mark
      // begins the paragraph before that character as TeX would and sets its point there, where \axtpma waits for the next mark
      // (its closing one: 2608.25210v2 p3's \mypython box, the element empty); in horizontal mode \axtpma's)
      const open: PhPiece = {
        t: 'ph',
        src: `${lead}\\${carry ? 'axtpmd' : cls === 'math' ? 'axtpmm' : identifierPiece(p.src) ? 'axthpk' : 'axtpma'}{${name}a}`,
        opens: true,
      }
      if (said === '3') {
        movedAt.set(k, { t: 'ph', src: `${lead}\\axtpm{${name}b}` })
        return [open, piece]
      }
      if (cls === 'macro') opened.add(p)
      // a complete call's closing mark, where TeX answered for what follows (`said`), only before white space or punctuation, or at
      // the unit's end: before a letter or a digit it would stand inside a word (`\\tf{}s`: TeX would break Transform-ers no
      // more), before another piece against that piece's first character
      const closes =
        !answered(p) || next === undefined || (next.t === 'text' && /^[ \t\r\n.,;:!?]/.test(next.s)) || gluedTo(p, next)
      // (an identifier that ends in a text symbol, `\}`, keeps its closing mark: TeX skips no space after a control symbol)
      if (
        said === '1' ||
        !closes ||
        (looks(p) && !(cls === 'footnote' && said === '0') && !(fronted === '0' && closesBetween(k))) ||
        (ENDS_IN_CS.test(p.src ?? '') && !identifierPiece(p.src)) ||
        /\s$/.test(p.src ?? '') ||
        ENDS_ENV.test(p.src ?? '')
      )
        return [open, piece]
      return [open, piece, { t: 'ph', src: `${lead}\\axtpm{${name}b}` }]
    })
    // (a piece standing bare in a soul group's argument (soulOpen) — inside the call, outside every `\\mbox` and `\\hbox` of it, a
    // face command's group of soul's table as bare as the call —: its marks inside an `\\mbox` written round it with them. soul
    // scans its argument token by token and takes a command it does not know apart from its argument, so a mark of ours there
    // breaks the compile; a formula it sets as `\\hbox{$…$}` (soul-ori.sty's \\SOUL@addmath) and an `\\mbox{…}` as the same box
    // (\\SOUL@addprotect), whose content it never scans: the box round the formula is the one soul makes of it. By construction
    // the source reader admits no other piece there that a mark could reach (latex-front.ts soulRead). A closing mark moved past
    // the punctuation after its piece (`movedAt`) would stand bare after the box: the opening one alone)
    {
      const scope: ('soul' | 'box' | '')[] = []
      for (let k = 0; k < u.pieces.length; k++) {
        const p = u.pieces[k]!
        if (p.t === 'open') scope.push(soulOpen(p) ? 'soul' : /^\\[mh]box\s*\{$/.test(p.src ?? '') ? 'box' : '')
        else if (p.t === 'close') scope.pop()
        else if (scope.findLast((x) => x !== '') === 'soul' && out[k]!.length > 1) {
          movedAt.delete(k)
          out[k] = [{ t: 'ph', src: '\\mbox{' }, ...out[k]!, { t: 'ph', src: '}' }]
        }
      }
    }
    // (a placeholder the marking passes over after a forced break (passedOver) has its opening point before the break, before the
    // first of a run of breaks: nothing may stand between a break and what follows it — a table's row begins with its own first
    // token (\noalign, \omit), the break looks ahead for `*` and `[`, and TeX discards the glue, kerns and penalties at the new
    // line's start, which a whatsit there would keep; after a centred line's `\\` (\@centercr) TeX is in vertical mode. Set as
    // \axtpma sets one at the end of the line that ends (the glue before it taken off and put back, so that the break's \unskip
    // takes it as before); none where the run stands in the unit's head, nor after an alignment's tab, before which it would
    // stand. 2608.25210v2 u143's algorithm lines, PDF-READER §18.34)
    if (own(u)) {
      const head = headEnd(u.pieces, 0)
      const blank = (r: Piece): boolean => r.t === 'text' && !/[^ \t\r\n]/.test(r.s)
      for (let k = 0; k < u.pieces.length; k++) {
        const p = u.pieces[k]!
        if (!breaks(p) || out[k]!.length !== 1 || out[k]![0] !== u.pieces[k]) continue
        let j = k + 1
        while (j < u.pieces.length && blank(u.pieces[j]!)) j++
        const q = u.pieces[j]
        if (
          q?.t !== 'ph' ||
          breaks(q) ||
          q.src === '&' ||
          !passed?.has(j) ||
          out[j]!.length !== 1 ||
          out[j]![0] !== u.pieces[j]
        )
          continue
        const cls = classOf(q)
        if (!cls || !on.has(cls) || (cls === 'macro' && none.has(q.src))) continue
        let f = k
        for (let b = k - 1; b >= 0; b--) {
          const r = u.pieces[b]!
          if (blank(r)) continue
          if (breaks(r) && out[b]!.length === 1) {
            f = b
            continue
          }
          break
        }
        if (f < head) continue
        out[f] = [{ t: 'ph', src: `${lead}\\axtpma{${cls === 'footnote' ? 'n' : 'p'}${i}.${j}a}` }, ...out[f]!]
        // (in a front unit, its closing one after it where it stands between the unit's texts and TeX answered 0 for it: `between`)
        if (closesBetween(j) && cls === 'macro' && frontSaid(q, u.pieces[j + 1]) === '0')
          out[j] = [q, { t: 'ph', src: `${lead}\\axtpm{p${i}.${j}b}` }]
      }
    }
    // (a closing mark after the punctuation mark its piece's command moves: the text after the piece cut after that mark)
    for (const [k, close] of movedAt) {
      const t = u.pieces[k + 1] as TextPiece,
        cut = (a: number, b?: number) => ({
          ...t,
          s: t.s.slice(a, b),
          ...(t.src !== undefined ? { src: t.src.slice(a, b) } : {}),
        })
      out[k + 1] = [cut(0, 1), close, ...(t.s.length > 1 ? [cut(1)] : [])]
    }
    // (a paper's macro that looks ahead, with its opening mark alone, whose next piece past white space alone or none got its
    // opening mark where TeX answered 0 for the pair: its closing mark too, as TeX set it in the probe's box. Not where it ends in
    // white space, which may be a line's end before a blank one, or in an environment's \end, whose skip of the spaces after it
    // the probe's box cannot show; a front unit's with its lead, as the probe's box set it)
    for (let q = 1; q < out.length; q++) {
      const said = inside(q) ? aheadSaid(u.pieces, q, lead) : null,
        k = said?.at ?? -1,
        m = said?.m
      if (
        said?.code !== '0' ||
        out[q]!.length < 2 ||
        out[q]![1] !== u.pieces[q] ||
        out[k]!.length !== 2 ||
        out[k]![1] !== m ||
        !opened.has(m) ||
        !looks(m) ||
        /\s$/.test(m!.src) ||
        ENDS_ENV.test(m!.src)
      )
        continue
      out[k] = [...out[k]!, { t: 'ph', src: `${lead}\\axtpm{p${i}.${k}b}` }]
    }
    // (a prefixed piece's opening mark before its prefix)
    for (let k = 1; k < out.length; k++) {
      const at = prefixAt(u.pieces, k)
      if (at < 0 || out[at]!.length !== 1 || out[k]!.length < 2 || out[k]![0] === u.pieces[k]) continue
      out[at] = [out[k]![0]!, ...out[at]!]
      out[k] = out[k]!.slice(1)
    }
    // (a paper's macro with no mark of its own at the unit's head, before its start mark, where TeX sets its ink: \\axthpk, its
    // opening point, the start mark its closing one; one after the unit's last text, after its end mark (glued to the word
    // before it): \\axttg, the end mark its opening point and a point after the group it stands in its closing one. Neither where a
    // prefix stands before it, nor in a front unit's robust marks (an end there may be another copy's), nor where the unit has no
    // text, so no end mark. Neither in a cell nor in a unit that holds an alignment's tab: a mark at the head would stand before the
    // \\omit or \\noalign TeX looks for at an entry's or a row's start (\\multicolumn's: "Misplaced \\omit"), and a group's end
    // there is an entry's, after which the point would open the next one)
    if (own(u) && bare.size && u.kind !== 'cell' && !u.pieces.some((p) => p.t === 'ph' && p.src === '&')) {
      const head = headEnd(u.pieces, 0)
      const lastText = u.pieces.findLastIndex((p) => p.t === 'text' && /[^ \t\r\n]/.test(p.s))
      for (const k of bare) {
        if (out[k]!.length !== 1 || prefixAt(u.pieces, k) >= 0) continue
        if (k < head) out[k] = [{ t: 'ph', src: `${lead}\\axthpk{p${i}.${k}a}` }, ...out[k]!]
        // (right after the last text alone: the end mark stands between the two, nothing of the paper's — `\\urldef\\tempurl`,
        // whose first defines the next token, 2608.25210v2's .bbl)
        else if (!lead && k === lastText + 1) out[k] = [{ t: 'ph', src: `\\axttg{p${i}.${k}g}` }, ...out[k]!]
      }
    }
    // (a piece behind pieces of no mark of ours after a display, white space alone besides — `\\noindent`, `\\label{…}`, a
    // group's brace —: TeX sets it first where those set nothing, so it is carried too; where they set something the carrier's
    // mark is \\axtpma's. Its opening mark wherever the marking wrote it, \\axtpmd for \\axtpma, \\axtpmm or \\axthpk)
    {
      let open = false
      for (let k = 0; k < u.pieces.length; k++) {
        const q = u.pieces[k]!
        if (q.t === 'text') {
          if (/[^ \t\r\n]/.test(q.s)) open = false
          continue
        }
        if (displayPiece(q)) {
          open = true
          continue
        }
        // (a soul group sets its ground or its line where its call begins, before its first syllable: something set, so no
        // piece after it is first, and no carrier stands in its argument, bare or in an `\\mbox` written round a formula)
        if (soulOpen(q)) {
          open = false
          continue
        }
        if (!open || carried.has(q) || (q.t !== 'ph' && q.t !== 'nested') || !known.has(carrySource(q))) continue
        let found = false
        for (const list of out)
          for (let j = 0; j < list.length; j++) {
            const r = list[j]!
            // (the opening marks of the marking's own pass alone: the head point a paper's macro of no mark gets at the unit's
            // head, \\axthpk, is that piece's, which TeX sets before the unit's start mark, not a carrier's)
            if (r.t !== 'ph' || !r.opens) continue
            const m = OPENING_MARK.exec(r.src ?? '')
            if (!m || Number(m[1]) !== i || Number(m[2]) !== k) continue
            list[j] = { ...r, src: (r.src ?? '').replace(/\\axt(?:pm[am]?|hpk)\{/, '\\axtpmd{') }
            found = true
          }
        if (found) carried.add(q)
      }
    }
    // (a carried piece before a display that has no opening mark of ours, white space and unmarked pieces alone between — the
    // marking writes none right after a paper's macro that may read what follows it —: nothing would take the carrier back
    // before that display breaks the paragraph, which TeX drops where it is empty, so the piece keeps the mark it has elsewhere.
    // Last first, so that a carried piece before one so kept still sees an opening mark after it, which takes its carrier back)
    if (carried.size) {
      /** whether piece n has an opening mark of ours, wherever the marking wrote it (a prefix's: before it) */
      const opensAt = (n: number) =>
        out.some((list) =>
          list.some((q) => {
            const m = q.t === 'ph' ? OPENING_MARK.exec(q.src ?? '') : null
            return !!m && Number(m[1]) === i && Number(m[2]) === n
          }),
        )
      for (let k = u.pieces.length - 1; k >= 0; k--) {
        if (!carried.has(u.pieces[k]!)) continue
        let held = false
        for (let n = k + 1; n < u.pieces.length; n++) {
          const q = u.pieces[n]!
          if (q.t === 'text') {
            if (/[^ \t\r\n]/.test(q.s)) break
            continue
          }
          if (opensAt(n)) break
          if (displayPiece(q)) {
            held = true
            break
          }
        }
        if (!held) continue
        const p = u.pieces[k]!,
          kept =
            classOf(p) === 'math' ? 'axtpmm' : identifierPiece(p.t === 'ph' ? p.src : undefined) ? 'axthpk' : 'axtpma'
        for (const list of out)
          for (let j = 0; j < list.length; j++) {
            const q = list[j]!
            if (q.t === 'ph' && q.src?.endsWith(`\\axtpmd{${classOf(p) === 'footnote' ? 'n' : 'p'}${i}.${k}a}`))
              list[j] = { ...q, src: q.src.replace(/\\axtpmd\{/, `\\${kept}{`) }
          }
        carried.delete(p)
      }
    }
    copies[i]!.pieces = out.flat()
  })
  const at = new Map([...index, ...copies.map((c, i): [Unit, number] => [c, i])])
  return { units: copies, mark: (u) => (at.has(u) ? own(units[at.get(u)!]!) : null) }
}
/** the paper's macros a marking takes for reading nothing past their arguments, at most: a count of macros; unmeasured */
export const COMPLETE_MAX = 4096
/** of the paper's complete macros (source/latex-front.ts completeMacros, [name, arity]), those its units call as placeholders,
 *  as the marking records them: an object by name, at most COMPLETE_MAX, the first by name; null for none given */
export function completeCalled(
  units: readonly { pieces: readonly PieceLike[] }[],
  complete: readonly (readonly [name: string, arity: number])[] | null | undefined,
): Complete | null {
  if (!Array.isArray(complete)) return null
  const called = new Set<string>()
  for (const u of units)
    for (const p of u.pieces) {
      const c = p.t === 'ph' && /^\\([A-Za-z@]+)/.exec(p.src ?? '')
      if (c) called.add(c[1]!)
    }
  const out: Complete = {}
  let n = 0
  // (a name the file's check takes: a control word's of at most 63 letters, an arity of one digit)
  for (const [name, arity] of complete)
    if (
      called.has(name) &&
      n < COMPLETE_MAX &&
      /^[A-Za-z@]{1,63}$/.test(name) &&
      Number.isInteger(arity) &&
      arity >= 0 &&
      arity <= 9
    ) {
      out[name] = arity
      n++
    }
  return out
}

/** the names a log reports set twice: pdfTeX's and LuaTeX's warnings, dvipdfmx's, in every pass a log holds (a line TeX
 *  cut at 79 characters joined to the next) */
export const duplicatesIn = (log: string | null | undefined): string[] => {
  const text = (log ?? '').replace(/^(.{79})\n/gm, '$1'),
    out = new Set<string>()
  for (const m of text.matchAll(
    /destination with the same identifier \(name\{axt-([^}\s]+)\}\)|duplicate destination with the name 'axt-([^'\s]+)'|Object @axt-(\S+?) already defined/g,
  ))
    out.add((m[1] ?? m[2] ?? m[3])!)
  return [...out].filter((n) => MARK_NAME.test(n))
}

/** the characters of a text an opening point alone is found by (own/stream.ts textAt): its first WANT as set (asSet), NFKC,
 *  lower case, no white space, and the combining marks of the last of them, never a letter cut from its marks (a letter with no
 *  precomposed form keeps them: the glyphs are compared letter by letter, marks with their letter) */
const wantOf = (t: string) => {
  const s = asSet(t).normalize('NFKC').toLowerCase().replace(/\s/g, '')
  let k = Math.min(WANT, s.length)
  while (k < s.length && /\p{M}/u.test(s[k]!)) k++
  return s.slice(0, k)
}
/** the source pieces of a unit that TeX ligatures and LaTeX's quotes set as other characters, as the glyphs have them */
export const asSet = (s: string): string =>
  s
    .replace(/---/g, '\u2014')
    .replace(/--/g, '\u2013')
    .replace(/``/g, '\u201c')
    .replace(/''/g, '\u201d')
    .replace(/`/g, '\u2018')
    .replace(/'/g, '\u2019')
    .replace(/[~\s]/g, '')
/** a unit's end marks, any of which may be the next mark after its last piece */
const endsOf = (i: number): string[] => [`${i}e`, `t${i}e`, `h${i}e`]
/** a cell's end point (LAYOUT_TEX's template end, \\axt@cellend): where TeX ends what a piece of the cell stands in, its unit's
 *  last mark; none of a unit that is no cell's */
const cellEndOf = (u: Unit | undefined, i: number): string[] => (u?.kind === 'cell' ? [`t${i}x`] : [])
/**
 * What the marking says of each piece with an opening mark, for its own ink (own/stream.ts Follow): by its opening
 * mark's name, whether it has a closing mark (`names`: the destinations set and those dropped), the first WANT
 * characters of the text after it in its unit up to the next visible piece (and, `rest`, the whole of it as the spell check
 * reads one: own/stream.ts spellOf) — past the placeholders TeX joined to it (`joined`: joinedPieces, unit index and piece id,
 * each with no mark of its own, right after it or after one of them, nothing but white space between: their ink is its own, so
 * what follows them is the text after it) —, its unit's next marks (a cell's end point among them: where TeX ends what a piece of a cell
 * stands in, LAYOUT_TEX's template end, so that a cell's piece with its opening mark alone ends there), and whether a visible
 * piece with no mark follows it with no text between. A display's group (`group`): the displays right after it, with
 * nothing visible between, that have no opening mark (TeX sets none on the empty list it resumes the paragraph with
 * after a display: LAYOUT_TEX's \axt@pmc), by their opening marks' names; the text after it and its next piece are then
 * the group's last one's. With `texts` (the probe's: readInkTexts' pairs, flat, or a Map), a paper's macro whose next piece has
 * no mark of its own and is the only visible one before its unit's next marked piece, white space alone between
 * (`through`), or followed by text up to a piece of its unit's ends, is `split`: that piece's opening mark's name, which no point
 * sets, the text TeX sets for the macro (a letter or a digit in it), by which ownedOf without `erasure` parts the two's ink,
 * character for character, and the text after that piece as an opening's (`want`, `rest`, `ends`), where its ink ends
 * (own/stream.ts ownedOf): 2609.20976's `\lgnrm \footnote{…}`, before which \xspace sets no space and would before a mark
 * (aheadSamples' answer 2), and an elsarticle .bbl's `\DOIprefix\doi{…}.` at an entry's end.
 * The text after a piece is what TeX sets after it (`shownAt`): a paper's macro TeX said sets no ink (`inkless`, readInkProbe) is
 * nothing, which the instrument states empty; and a text symbol with no mark of its own right after the piece, white space alone
 * between, is its character, as the layer draws it (source/text-symbols.ts symbolText) — past text, a symbol ends the text
 * after it as a visible piece does, since its glyph need not be its character (OT1's `\_` a rule: 2610.19159v1's
 * `\textbar{}…g\_…`). Neither blocks a reading: read as visible pieces with no mark, they would leave the piece before
 * them LOST ('open, an unmarked piece follows'): 2608.28692v1's `\MainRel\%`, a number before its per cent sign, in five
 * paragraphs; 2608.25210v2's `\code{…} \papertext{…}below.`, a macro of no ink between the code and its text. The erasure's
 * `through` and `split` read past the pieces after it
 */
export function followsOf(
  units: readonly Unit[],
  names: ReadonlySet<string>,
  texts: readonly string[] | ReadonlyMap<string, string> | null = null,
  inkless: Iterable<string> | null = null,
  joined: Iterable<{ unit: number; piece: string }> | null = null,
): (name: string) => Follow | null {
  const joins = new Set([...(joined ?? [])].map((x) => `${x.unit}|${x.piece}`))
  const shown: ReadonlyMap<string | undefined, string> | null =
    texts instanceof Map
      ? texts
      : Array.isArray(texts)
        ? new Map(
            Array.from({ length: Math.floor(texts.length / 2) }, (_, j): [string, string] => [
              texts[2 * j],
              texts[2 * j + 1],
            ]),
          )
        : null
  const nameOf = (i: number, k: number): string | null => {
    const c = classOf(units[i]?.pieces[k])
    return c ? `${c === 'footnote' ? 'n' : 'p'}${i}.${k}` : null
  }
  const noInk: ReadonlySet<string | undefined> = new Set(inkless ?? [])
  /** what piece q of unit i sets past a piece's ink, as text, `after` the text after it so far: a text piece's text, an unmarked
   *  text symbol's character where nothing but white space comes before it and the text's comparison reads it as written (asSet:
   *  not `\\textasciitilde`'s `~`, which it takes for a tie); '' for nothing (no class, or a paper's macro TeX said sets no ink);
   *  null for a visible piece */
  const shownAt = (i: number, q: number, after: string): string | null => {
    const p = units[i]!.pieces[q]!,
      c = classOf(p)
    if (!c) return p.t === 'text' ? plainTranslated([p]) : ''
    if (c !== 'macro') return null
    if (noInk.has(p.src)) return ''
    const sym = symbolText(p.src)
    return sym !== null && asSet(sym) === sym && !names.has(`p${i}.${q}a`) && !/\S/.test(after) ? sym : null
  }
  return (name: string): Follow | null => {
    const m = /^([pn])(\d+)\.(\d+)a$/.exec(name)
    const i = m ? Number(m[2]) : -1,
      k = m ? Number(m[3]) : -1,
      u = units[i]
    if (!u || nameOf(i, k) !== name.slice(0, -1)) return null
    const display = displayPiece(u.pieces[k]),
      group: string[] = []
    let after = '',
      q = k + 1
    // (the placeholders TeX joined to it, nothing but white space before each: its own ink, read through)
    let r = q
    while (r < u.pieces.length && u.pieces[r]!.t === 'text' && !/\S/.test(plainTranslated([u.pieces[r]!]))) r++
    while (r < u.pieces.length && joins.has(`${i}|${r}`) && !names.has(`${nameOf(i, r)}a`)) {
      q = ++r
      while (r < u.pieces.length && u.pieces[r]!.t === 'text' && !/\S/.test(plainTranslated([u.pieces[r]!]))) r++
    }
    for (;;) {
      // biome-ignore lint/suspicious/noAssignInExpressions: each piece's text read once, as the loop's test (the module's own form)
      for (let t: string | null; q < u.pieces.length && (t = shownAt(i, q, after)) !== null; q++) after += t
      if (
        !display ||
        q >= u.pieces.length ||
        !displayPiece(u.pieces[q]) ||
        /\S/.test(after) ||
        names.has(`${nameOf(i, q)}a`)
      )
        break
      group.push(`${nameOf(i, q)}a`)
      q++
    }
    const want = wantOf(after)
    const next = q < u.pieces.length ? nameOf(i, q) : null
    const blocked = !!next && !names.has(`${next}a`)
    // (`through`, the erasure's: past the unmarked visible pieces right after it, nothing but white space between, the next
    // marked piece's opening; null where text or the unit's end comes first)
    let through: string | null = null,
      others = 0
    if (blocked && !/\S/.test(after)) {
      for (let r = q + 1; r < u.pieces.length; r++) {
        const p = u.pieces[r]!
        if (p.t === 'text') {
          if (/\S/.test(plainTranslated([p]))) break
          continue
        }
        const c = classOf(p)
        if (!c) continue
        if (names.has(`${nameOf(i, r)}a`)) {
          through = `${nameOf(i, r)}a`
          break
        }
        others++
      }
    }
    // (`split`: the macro's text, where the one unmarked piece after it is a placeholder the ownership cannot find with no mark
    // (AHEAD_FOLLOWS, or a paper's macro that is no text symbol: a .bbl's `\\DOIprefix\\doi{…}`), the next marked piece right after
    // that piece (`through`), or text after it, then a piece of its unit's ends (`want`, `rest`, `ends`, as an opening's): its ink
    // ends where that text begins)
    const F = blocked && !/\S/.test(after) ? u.pieces[q] : null,
      fcls = classOf(F)
    const parted =
      !!F &&
      classOf(u.pieces[k]) === 'macro' &&
      (fcls === 'macro' ? symbolText(F.src) === null : AHEAD_FOLLOWS.has(fcls))
    let trail: { want: string; rest: string; ends: string[] } | null = null
    if (parted && !through) {
      let rest = '',
        r = q + 1
      for (; r < u.pieces.length && !classOf(u.pieces[r]); r++)
        if (u.pieces[r]!.t === 'text') rest += plainTranslated([u.pieces[r]!])
      const fnext = r < u.pieces.length ? nameOf(i, r) : null
      if (/\S/.test(rest))
        trail = {
          want: wantOf(rest),
          rest: spellOf(rest),
          ends: [...(fnext ? [`${fnext}a`] : []), ...endsOf(i), ...cellEndOf(u, i)],
        }
    }
    const text = shown && parted && ((through && !others) || trail) ? shown.get(u.pieces[k]!.src) : undefined
    const said = typeof text === 'string' && /[\p{L}\p{N}]/u.test(text) ? text : ''
    // (`rest`, the erasure's: the whole text after it up to its next visible piece, as the spell check reads one — its letters and
    // digits —, so that the text after it is told where it runs exactly to its unit's next mark, not where its first WANT
    // characters first stand: a display's \\text{for every}, a URL's dots)
    // (`moved`: the punctuation mark that opens the text after a piece of a command the probe asks about, which that command may
    // set before its own ink — cite.sty's superscripts, natmove, fnpct: `\\cite{a}.` set ".¹" — and where TeX answered so, the
    // piece's closing mark stands after it (layoutMarking's 3): the piece's ink is what its two marks hold but that mark first,
    // where none stands after them (own/stream.ts ownedOf: a piece of 0 has the mark after its closing point, its own ink as it is)
    const moved = ASKED.has(classOf(u.pieces[k])) && MOVED.has(after[0]) ? after[0] : null
    return {
      closing: names.has(`${name.slice(0, -1)}b`),
      want,
      rest: spellOf(after),
      display,
      ends: [...(next ? [`${next}a`] : []), ...endsOf(i), ...cellEndOf(u, i)],
      blocked,
      through,
      group,
      ...(said ? { split: { name: `${next}a`, text: said, ...(trail ?? {}) } as Split } : {}),
      ...(moved ? { moved } : {}),
    }
  }
}

/**
 * The display a unit opens with, which the marking passes over (headEnd: no mark goes before a unit's start mark at its head, where
 * one in vertical mode would begin a paragraph of its own), by the unit's start mark's name (MARK_DEF's, `<i>s`): the opening mark's
 * name the display would have had, and those of the displays right after it with nothing visible between (its group), none of
 * them a destination set (`names`); null for any other name, a unit whose first visible piece is not such a display, or one the
 * marking marked. TeX ships it right before the start mark: own/stream.ts ownedOf reads its ink between the point before that mark
 * and the mark (headInk), where it was LOST, OUTSIDE its unit's lines, and its light no block's (2501.14787v1 p24u193)
 */
export function headsOf(
  units: readonly { pieces?: readonly Piece[] | undefined }[],
  names: ReadonlySet<string>,
): (start: string) => Head | null {
  const textOf = (p: TextPiece): string => p.src ?? p.s
  return (start: string): Head | null => {
    const m = /^(\d+)s$/.exec(start),
      i = m ? Number(m[1]) : -1,
      pieces = units[i]?.pieces
    if (!Array.isArray(pieces)) return null
    const head = headEnd(pieces, 0)
    let k = 0
    for (; k < head; k++) {
      const p = pieces[k]!
      if (p.t === 'text' ? /\S/.test(textOf(p)) : classOf(p)) break
    }
    if (k >= head || classOf(pieces[k]) !== 'display' || names.has(`p${i}.${k}a`) || names.has(`p${i}.${k}b`))
      return null
    const group: string[] = []
    for (let q = k + 1; q < head; q++) {
      const p = pieces[q]!
      if (p.t === 'text') {
        if (/\S/.test(textOf(p))) break
        continue
      }
      const c = classOf(p)
      if (!c) continue
      if (c !== 'display' || names.has(`p${i}.${q}a`)) break
      group.push(`p${i}.${q}a`)
    }
    // (`whole`: one display of no row break, `\\`, which TeX never breaks over a page; a group may break between its displays)
    const whole = group.length === 0 && !/\\\\/.test(pieces[k]!.src ?? '')
    return { name: `p${i}.${k}a`, group, whole }
  }
}
export { PUNCT, ASKED, COMPLETE_SRC_MAX, PUNCT_WIDE, BP_PER_PT }
