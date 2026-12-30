// The layout guard (PDF-READER §19.6): the marked original must be the paper. A unit mark is TeX of ours inserted into the
// paper's own source, and the front end's reading of a construct it does not know (pgffor's `\foreach \i in {…}`, etoc's
// `\etocdepthtag.toc{…}`, a length argument) can make the marked original another document than arXiv's: a brace the
// writer doubled, a mark TeX writes into a file and reads back where no text is set, an error the paper's own source does
// not have. Then the whole paper lost its layout through a fault of ours (2610.21377, 2610.21288, 2610.21201: 343 rows of
// the 50-paper sweep). The checks here hold for any paper; paper.ts markedOfPaper applies them, before the marked
// compile (the braces) and after it (the compile ran through, its pages, the auxiliary files, the TeX errors), and leaves
// unmarked the units the evidence blames. A unit left unmarked is the paper's own source (source/latex-front.ts patch
// `asSource`) and simply stays unlocated; the rest of the paper keeps its layout.
//
// An original module (no port statement). It imports the engine's own modules alone, by relative path, and no node:
// specifier: the TeX page's host runs it in a browser.
import { whyText } from '../instrument/format.ts'
import { isMemoryError } from '../memory.ts'
import { jobName, lastTexLog, latin1, latin1Bytes, texText } from '../source/latex-front.ts'
import { texErrors, unitsAtErrors } from './tex-errors.ts'
import { duplicatesIn, MARK_CS, withoutOurMarks } from '../marks/marks.ts'
import type { Fsys, SourceUnit } from '../source/latex-front.ts'
import type { TexError, UnitLines } from './tex-errors.ts'
import type { PdfLike } from './base.ts'

/** the paper as the guard reads it (live.ts openPaper's): its units, its project's file texts and main file, its files */
export type GuardPaper = {
  units: readonly SourceUnit[]
  project: { main: string; files: ReadonlyMap<string, string> }
  fsys: Fsys
}
/** a compile as the guard reads it (the host's answer): the files it wrote, its main aux, its error, its log, the limit it met */
export type GuardCompile =
  | {
      files?: ReadonlyMap<string, Uint8Array> | null
      aux?: string | null
      error?: string
      log?: string
      limit?: string
    }
  | null
  | undefined
/** a unit's lines in the files a compile was given (live.ts originalFiles' `spans.lines()`), and with its bytes there */
type Lines = UnitLines<SourceUnit>
type Spanned = Lines & { from: number; to: number }
/** a list's or a group's frame as marksOutOfPlace reads the file: the control word before it, its argument's place */
type Frame = { cs: string | null; arg: number }

const isLetter = (c: number): boolean => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 64
/** the environments TeX reads verbatim, whose braces are no group: their text is the paper's either way, skipped alike */
const VERBATIM =
  /^\\begin\s*\{((?:verbatim|Verbatim|BVerbatim|LVerbatim|SaveVerbatim|VerbatimOut|lstlisting|minted|comment|filecontents|verbatimwrite|boxedverbatim|tcblisting)\*?)\}/

/**
 * A text's brace balance outside comments and verbatim: its `{` less its `}`, a control symbol's (`\{`, `\}`, `\\`) taken
 * as a symbol, a `%` to its line's end, `\verb` to its delimiter and a verbatim environment to its \end skipped. TeX's own
 * category codes are not followed (a paper that makes `{` a letter): the same text gives the same count, and the guard
 * compares a text with itself as the marks left it
 */
export function braceBalance(text: string): number {
  let d = 0
  const n = text.length
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i)
    if (c === 92) {
      if (i + 1 < n && isLetter(text.charCodeAt(i + 1))) {
        let j = i + 1
        while (j < n && isLetter(text.charCodeAt(j))) j++
        const name = text.slice(i + 1, j)
        if (name === 'verb') {
          let k = j
          if (text[k] === '*') k++
          const delim = text[k]
          if (delim && !/[\s{[A-Za-z]/.test(delim)) {
            const end = text.indexOf(delim, k + 1),
              eol = text.indexOf('\n', k + 1)
            i = end < 0 || (eol >= 0 && eol < end) ? (eol < 0 ? n : eol) : end
            continue
          }
        } else if (name === 'begin') {
          const m = VERBATIM.exec(text.slice(i, i + 80))
          if (m) {
            const end = text.indexOf(`\\end{${m[1]}}`, i + m[0].length)
            i = end < 0 ? n : end + m[1]!.length + 6
            continue
          }
        }
        i = j - 1
        continue
      }
      i++
      continue
    }
    if (c === 37) {
      const eol = text.indexOf('\n', i)
      i = eol < 0 ? n : eol
      continue
    }
    if (c === 123) d++
    else if (c === 125) d--
  }
  return d
}

/**
 * Before the marked compile: the units whose writing changes their file's brace balance, each unit's rendering in the
 * marked file (its range there, `lines`: live.ts originalFiles' `spans.lines()`) against the paper's source of it (its
 * range in the file the project read), the innermost that does: a nested unit (a footnote's) by its own range, its outer
 * unit by what is left of its own once its nested units' are taken away. A file's balance is what its units add to it
 * and what our other edits add (the head, a babel name a style writes literally: marks/marks.ts literalNames, each
 * balanced by construction): `other`, whether a file's balance moved by more than its units explain (`skip`, the main
 * file's head of ours, left out). Gives { units: Set of unit indices, other }
 */
export function unbalancedUnits(
  paper: GuardPaper,
  files: ReadonlyMap<string, Uint8Array>,
  lines: readonly Lines[],
  skip = 0,
): { units: Set<number>; other: boolean } {
  const { project } = paper
  const index = new Map(paper.units.map((u, i) => [u, i]))
  const sourceOf = (u: SourceUnit) => (project.files.get(u.file) ?? '').slice(u.start, u.end)
  const texts = new Map<string, string | null>()
  const textOf = (path: string) => {
    if (!texts.has(path)) {
      const b = files.get(path)
      texts.set(path, b ? latin1(b) : null)
    }
    return texts.get(path) as string | null
  }
  const delta = (x: Spanned) => {
    const t = textOf(x.file)
    return t === null ? 0 : braceBalance(t.slice(x.from, x.to)) - braceBalance(sourceOf(x.unit))
  }
  const out = new Set<number | undefined>(),
    byFile = new Map<string, number>()
  // (a nested unit's span carries what closes it in its outer unit, `post`; a top-level one's does not)
  const tops = lines.filter((x): x is Spanned => x.from !== undefined && x.post === undefined),
    nested = lines.filter((x): x is Spanned => x.from !== undefined && x.post !== undefined)
  const d = new Map(lines.filter((x): x is Spanned => x.from !== undefined).map((x) => [x, delta(x)]))
  for (const x of nested) if (d.get(x) !== 0) out.add(index.get(x.unit))
  for (const t of tops) {
    // (its nested units' own: those inside no other of its nested units)
    const mine = nested.filter((x) => x.file === t.file && x.from >= t.from && x.to <= t.to)
    const direct = mine.filter((x) => !mine.some((y) => y !== x && y.from <= x.from && x.to <= y.to))
    const own = d.get(t)! - direct.reduce((s, x) => s + d.get(x)!, 0)
    if (own !== 0) out.add(index.get(t.unit))
    byFile.set(t.file, (byFile.get(t.file) ?? 0) + d.get(t)!)
  }
  let other = false
  for (const [path, bytes] of files) {
    const own = paper.fsys.read(path)
    // (a file TeX reads as source: LaTeX's .tex (\IfFileExists's \@filef@und), \@clsextension and \@pkgextension (cls, sty)
    // and its own .ltx (fonttext.ltx, hyphen.ltx), latex.ltx's)
    if (!own || !/\.(?:tex|ltx|sty|cls)$/i.test(path)) continue
    const written = latin1(bytes),
      from = path === project.main ? skip : 0
    // (the paper's own as the front end read it, its line ends TeX's: the file is written so, and braceBalance's comment
    // ends at an LF — read raw, a lone-CR file's first % took the rest of it, and its braces were others')
    if (braceBalance(written.slice(from)) - braceBalance(texText(own)) !== (byFile.get(path) ?? 0)) other = true
  }
  out.delete(undefined)
  return { units: out as Set<number>, other }
}

/** our marks that a file can hold, each with its argument: every control sequence of ours the marked source carries with a
 *  unit's name (marks/marks.ts MARK_CS; a babel name's, \axtnma and \axtnmb, written through by design, is not one:
 *  NAME_MARK_FILE) */
const MARKS: ReadonlySet<string> = new Set(MARK_CS)
/** where a list's or a label's text stands, which LaTeX writes a unit's text into by design, its marks with it, and sets
 *  as text (the lists with every mark off, \@starttoc's \axt@off): the second argument of \contentsline (the kernel's, every
 *  class's list entry: \contentsline{type}{text}{page}{anchor}), and the third group of \newlabel's second (nameref's
 *  title: \newlabel{key}{{number}{page}{title}{anchor}{}}) */
const inText = (stack: readonly Frame[]): boolean =>
  stack.some(
    (f, i) =>
      (f.cs === 'contentsline' && f.arg === 2) ||
      (f.cs === 'newlabel' && f.arg === 2 && stack[i + 1]?.cs === null && stack[i + 1]?.arg === 3),
  )
/**
 * The marks of ours a file TeX wrote holds where no text is set: every mark (MARK_CS) but one inside a list entry's text or
 * a label's title (inText), by its argument as written (`216s`, `p69.1a`, `14`). The file is read as TeX's tokens are
 * written to it: a control word and the groups after it are its arguments in turn, a group after a group the next of the
 * same; a `%` to its line's end. 2610.21201: etoc's `\etocdepthtag.toc{main}` made a unit whose end mark TeX wrote into
 * the toc inside etoc's \csname, `\etoc@depthtag {main\axtend {2e}}`, and every reading of the contents raised "Missing
 * \endcsname inserted"; a caption's marks in the lists and in nameref's title stand in text
 */
export function marksOutOfPlace(text: string): string[] {
  const out: string[] = [],
    stack: Frame[] = []
  let pending: Frame | null = null
  const n = text.length
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i)
    if (c === 92) {
      if (i + 1 < n && isLetter(text.charCodeAt(i + 1))) {
        let j = i + 1
        while (j < n && isLetter(text.charCodeAt(j))) j++
        const name = text.slice(i + 1, j)
        if (MARKS.has(name)) {
          let k = j
          while (k < n && text[k] === ' ') k++
          if (text[k] === '{') {
            const e = text.indexOf('}', k)
            if (e > k) {
              if (!inText(stack)) out.push(text.slice(k + 1, e))
              i = e
              pending = null
              continue
            }
          }
        }
        pending = { cs: name, arg: 1 }
        i = j - 1
        continue
      }
      i++
      pending = null
      continue
    }
    if (c === 37) {
      const eol = text.indexOf('\n', i)
      i = eol < 0 ? n : eol
      continue
    }
    if (c === 123) {
      stack.push({ cs: pending?.cs ?? null, arg: pending?.arg ?? 1 })
      pending = null
      continue
    }
    if (c === 125) {
      const f = stack.pop()
      pending = f ? { cs: f.cs, arg: f.arg + 1 } : null
      continue
    }
    if (c === 32 || c === 10 || c === 13 || c === 9) continue
    pending = null
  }
  return out
}
/** a mark's unit, by the index its argument begins with: a unit's own (`216s`, `2e`, `14`), a cell's (`t…`), a heading's
 *  (`h…`), a placeholder's or a footnote call's (`p…`, `n…`), a colour piece's (`c…`); none for a frame's (`g…`) */
const unitOfMark = (arg: string): number | null => {
  const m = /^(?:[pnht]?(\d+)|c(\d+)\.)/.exec(arg)
  return m ? Number(m[1] ?? m[2]) : null
}
/** a mark of ours with its argument as TeX's log shows a line of input (MARK_CS) */
const MARK_IN_LINE = new RegExp(String.raw`\\(?:${MARK_CS.join('|')})\s*\{([^{}\s]*)\}`, 'g')
/**
 * The marks of ours an error stands among, on its line of input as TeX's log shows it around the error's place (`before` read,
 * `after` not yet): those of the brace group TeX closed just before the place (a command that read its argument whole and
 * raised the error over it: 2610.37668v1's `\author`), else of the group open at the place, to its close. A group whose opening
 * brace the log cut off begins where its text does; a place in no group has none. Another unit's marks on the line — a title
 * set on the author's line — are not the error's: what the place cannot tell is left to the marked compile's guard (a mark's
 * own argument is no group)
 */
const marksAtError = (before: string, after: string): RegExpExecArray[] => {
  const text = `${before}\n${after}`,
    at = before.length,
    marks = [...text.matchAll(MARK_IN_LINE)],
    flat = text.split('')
  for (const m of marks) {
    flat[m.index + m[0].indexOf('{')] = ' '
    flat[m.index + m[0].length - 1] = ' '
  }
  /** the brace that opens the group around `i`, before it, or -1 */
  const opener = (i: number) => {
    for (let d = 0; --i >= 0; ) {
      if (flat[i] === '}') d++
      else if (flat[i] === '{') {
        if (d === 0) return i
        d--
      }
    }
    return -1
  }
  /** the brace that closes the group around `i`, after it, or -1 */
  const closer = (i: number) => {
    for (let d = 0; i < flat.length; i++) {
      if (flat[i] === '{') d++
      else if (flat[i] === '}') {
        if (d === 0) return i
        d--
      }
    }
    return -1
  }
  let last = at - 1
  while (last >= 0 && /\s/.test(flat[last]!)) last--
  let from: number, to: number
  if (last >= 0 && flat[last] === '}') [from, to] = [Math.max(0, opener(last)), last]
  else {
    const o = opener(at),
      c = closer(at)
    if (o < 0 && c < 0) return []
    ;[from, to] = [Math.max(0, o), c < 0 ? flat.length : c]
  }
  return marks.filter((m) => m.index > from && m.index < to)
}
/**
 * The units the mark probe's errors stand at where TeX read the marked preamble (live.ts markedPreamble, probeFiles `preamble`):
 * an error TeX raised on a line of input of the probe's main file from `first` to `last` (the preamble's) names the units of the
 * marks of ours it stands among (marksAtError, unitOfMark), ids below `count`. TeX reads a
 * class's command in the preamble as the class defines it, and one that reads its argument as data raises its errors there, at
 * our marks: 2610.37668v1's myarxiv `\author` takes a name's initials, the first token of each word, through a `\csname`, and our
 * start mark is that token ("Missing \endcsname inserted", the page count one more than arXiv's)
 */
export function preambleUnits(
  log: string | null | undefined,
  count: number,
  { first, last }: { first: number; last: number },
): Set<number> {
  const out = new Set<number>()
  for (const e of texErrors(log ?? '')) {
    if (e.line < first || e.line > last) continue
    for (const m of marksAtError(e.before, e.after)) {
      const u = unitOfMark(m[1]!)
      if (u !== null && u < count) out.add(u)
    }
  }
  return out
}
/** the files TeX writes of a pass and reads back, which a mark of ours may stand in: the aux, the lists, hyperref's outlines,
 *  the index's and the glossaries' entries, the slides' navigation, pdfx's metadata */
const AUX_FILE = /\.(?:aux|toc|lof|lot|loa|lol|lop|loe|thm|out|brf|nav|snm|vrb|idx|glo|acn|nlo|xmpdata)$/i
/**
 * The units named by marks of ours a compile wrote where no text is set (marksOutOfPlace), in the files it returned
 * (`files`, where the host gives them), else in its main aux (`aux`, which every host returns: LaTeX writes each list's
 * entries through it, \@writefile), ids below `count`
 */
export function auxUnits(c: GuardCompile, count: number, job: string): Set<number> {
  const out = new Set<number>()
  const files: [string, Uint8Array][] = c?.files ? [...c.files] : c?.aux ? [[`${job}.aux`, latin1Bytes(c.aux)]] : []
  for (const [path, bytes] of files) {
    if (!AUX_FILE.test(path) || !bytes?.length) continue
    for (const arg of marksOutOfPlace(latin1(bytes))) {
      const u = unitOfMark(arg)
      if (u !== null && u < count) out.add(u)
    }
  }
  return out
}

/** a compile's own outputs and records, which TeX never reads back as source: no copy of ours (the log quotes our lines cut) */
const RECORD_FILE = /\.(?:pdf|dvi|xdv|log|blg|ilg|glg|synctex(?:\.gz)?|fls|fdb_latexmk)$/i
/** a mark of ours as our source writes it, no space after its control word: in a file TeX wrote, a copy of our characters
 *  (\write writes a space after every control word, `\axtmark {2s}`) */
const SOURCE_MARK = new RegExp(String.raw`\\(?:${MARK_CS.join('|')})\{[^{}\s]*\}`, 'g')
const SOURCE_MARK_ONE = new RegExp(SOURCE_MARK.source)
/** our TeX on a line of our source: each mark, a start mark with the \leavevmode before it */
const OURS_ON_LINE = new RegExp(String.raw`(?:\\leavevmode)?\\(?:${MARK_CS.join('|')})\{([^{}\s]*)\}`, 'g')
/**
 * The units whose TeX of ours a class's verbatim copy of our source lost (`c.files`, the files the compile wrote, where the host
 * gives them; `files`, the marked files it was asked with), ids below `count`: a line of a file TeX wrote that holds a mark as our
 * source writes it (SOURCE_MARK) is a copy of a line of ours, and where its head, before that mark, is our line's text before it
 * cut short inside our TeX (OURS_ON_LINE), the copy lost the start of it. cas-common's abstract (cas-sc, cas-dc) is one:
 * `\RenewDocumentEnvironment{abstract}{o}{…\verbatimwrite{\jobname.abs}}{\endverbatimwrite}`, read back by `\file_input:n`.
 * The look-ahead for its optional argument reads the body's first token before moreverb's \verbatimwrite makes every character
 * other, and the copy loses it where it is a control word: a mark's name, its argument left as text, "4Scientific…" on
 * our page, the unit refused for that content of ours (2610.21084v1). The paper's own first word is a letter there, kept. A copy
 * of whole lines (comment.sty's, acmart's acks) loses none, and its marks stand; one that begins inside the paper's own text loses
 * the paper's on arXiv's page too. In the 88: cas-common's abstract alone; acmart's acks copied whole (2608.25210v2, 2610.22065v1)
 */
export function cutCopyUnits(
  c: GuardCompile,
  files: ReadonlyMap<string, Uint8Array> | null | undefined,
  count: number,
): Set<number> {
  const out = new Set<number>()
  if (!c?.files || !files) return out
  /** our lines that hold each mark, by its text */
  let lines: Map<string, string[]> | null = null
  const linesWith = (mark: string): string[] => {
    if (!lines) {
      lines = new Map()
      for (const [, bytes] of files)
        for (const line of latin1(bytes ?? new Uint8Array(0)).split(/\r?\n/))
          for (const m of line.matchAll(SOURCE_MARK)) lines.set(m[0], [...(lines.get(m[0]) ?? []), line])
    }
    return lines.get(mark) ?? []
  }
  for (const [path, bytes] of c.files) {
    if (RECORD_FILE.test(path) || !bytes?.length) continue
    const text = latin1(bytes)
    if (!SOURCE_MARK_ONE.test(text)) continue
    for (const line of text.split(/\r?\n/)) {
      const m = SOURCE_MARK_ONE.exec(line)
      if (!m) continue
      const head = line.slice(0, m.index)
      for (const ours of linesWith(m[0])) {
        const at = ours.indexOf(m[0])
        if (!ours.slice(0, at).endsWith(head)) continue
        const k = at - head.length
        for (const o of ours.matchAll(OURS_ON_LINE)) {
          if (!(o.index < k && k < o.index + o[0].length)) continue
          const u = unitOfMark(o[1]!)
          if (u !== null && u < count) out.add(u)
        }
      }
    }
  }
  return out
}

/** a log as TeX wrote it, its lines of 79 characters joined again (live.ts unwrapped) */
const unwrapped = (log: string): string => log.replace(/^(.{79})\n/gm, '$1')
/** whether a compile's last pass wrote its PDF itself (pdfTeX's or LuaTeX's "Output written on <job>.pdf"): its log then names
 *  every destination of ours TeX set twice, its own warning at the second (marks.ts duplicatesIn). XeTeX's xdvipdfmx and the DVI
 *  driver latexmk runs tell theirs to no log the host returns */
export const tellsTwice = (log: string | null | undefined): boolean =>
  /^Output written on .*\.pdf \(\d+ pages?\b/m.test(unwrapped(lastTexLog(log ?? '')))
/**
 * The units a compile's marks out of place in a file it wrote name (auxUnits), judged by what TeX did with each: out of place,
 * unless the compile is otherwise the paper's (`clean`: it ran through to arXiv's pages, its pages' text read and no mark printed
 * there — a host that reads none, or failed to, shows nothing — and no TeX error)
 * and its log names every destination set twice (tellsTwice). TeX then read each such mark back where the paper's own TeX sets
 * its unit's text, once (an endnote package prints each note from the aux: 2609.36054v2's enotez, `\enotez@note{…}{text}`), or
 * never (a class's macro that discards it: 2610.21201v1's `\jmlr@author`), and the unit is located there. One TeX set twice, a
 * unit's own start or end mark the log names (a class that sets an author's name again from what it stored, in the e-mail
 * footnote: elsarticle's and cas-common's `\emailauthor`), stays out of place: the reading would drop every destination the log
 * names (own/stream.ts ownedOf `dropped`) and leave the unit the original's anyway, and the class may take the stored argument
 * apart as data, our marks among its words — cas-common's `\parsename` splits the name at its spaces and takes each given name's
 * head for its initial, our `\leavevmode`, so that its footnote read "(. Chung)" where arXiv's reads "(M. Chung)" and the unit
 * made of it was refused (2610.21084v1) —: unmarked, the class's copy is the paper's own. A mark read back where no text is set —
 * in a `\csname`, a number, a key — raises an error, and every unit stays out of place as before (2610.21201v1's etoc depth
 * tags); a compile whose driver wrote the PDF cannot tell, and stays so too. A list entry's text and nameref's title are never
 * out of place (marksOutOfPlace)
 */
export const copiesOutOfPlace = (
  units: Set<number>,
  { clean, log }: { clean: boolean; log: string | null | undefined },
): Set<number> => {
  if (!(clean && tellsTwice(log))) return units
  const twice = new Set(
    duplicatesIn(log).flatMap((n) => {
      const m = /^(\d+)[se]$/.exec(n)
      return m ? [Number(m[1])] : []
    }),
  )
  return new Set([...units].filter((u) => twice.has(u)))
}
/** the TeX errors of a compile's last pass: its `! ` lines */
export const errorCount = (log: string | null | undefined): number =>
  (lastTexLog(log ?? '').match(/^! /gm) ?? []).length
/** the pages TeX says the last pass wrote ("Output written on main.pdf (36 pages, …)", the .xdv's under XeTeX), else null */
export const pagesOfLog = (log: string | null | undefined): number | null => {
  const all = [...unwrapped(lastTexLog(log ?? '')).matchAll(/Output written on .*?\((\d+) pages?\b/g)]
  return all.length ? Number(all.at(-1)![1]) : null
}
/** the TeX Live year of a compile, from its engine's banner ("This is pdfTeX, … (TeX Live 2025) …"), else null */
export const texLiveOf = (log: string | null | undefined): string | null =>
  /\(TeX Live (\d{4})\)/.exec(log ?? '')?.[1] ?? null
/**
 * The TeX Live year of the build arXiv's PDF says it was made on, from the `PTEX.Fullbanner` of its Info dictionary
 * ("This is pdfTeX, … (TeX Live 2023) kpathsea …"), else null. The dictionary is the one PDF.js resolves from the trailer's
 * /Info (`info.Custom`, a Map of the keys it has no field for), and no scan of the bytes: a PDF holds other banners, an
 * included PDF's Info dictionary (`/PTEX.InfoDict`) and a superseded object's, and object order does not say which is the
 * document's. No other signal counts (never the Producer, never a version number). A document that cannot say is null; only
 * a memory-class error is thrown (base.ts creationEpochOf).
 */
export const texLiveOfPdf = async (doc: PdfLike): Promise<string | null> => {
  let banner: unknown = null
  try {
    banner = (await doc.getMetadata())?.info?.Custom?.get?.('PTEX.Fullbanner') ?? null
  } catch (e) {
    if (isMemoryError(e)) throw e
    banner = null
  }
  return typeof banner === 'string' ? (/TeX Live (\d{4})/.exec(banner)?.[1] ?? null) : null
}
/**
 * The compiler arXiv's PDF says made it, from the Creator and Producer of its Info dictionary (the one PDF.js resolves): `latex`
 * for a PDF dvips wrote (arXiv's latex route: latex, dvips, Ghostscript), `pdflatex` for pdfTeX's, `xelatex` for XeTeX's driver
 * (xdvipdfmx), `lualatex` for LuaTeX's; null for a document that does not say or says another tool (a PDF library, a converter).
 * It is the ground truth of a package that names no compiler (paper-meta.ts analyze guesses one from the files: a source with no
 * figure was taken for pdflatex though arXiv built it with latex and dvips, 1007.0072v1). Only a memory-class error is thrown
 */
export const compilerOfPdf = async (doc: PdfLike): Promise<'latex' | 'pdflatex' | 'xelatex' | 'lualatex' | null> => {
  let info: Record<string, unknown> | null = null
  try {
    info = (await doc.getMetadata())?.info ?? null
  } catch (e) {
    if (isMemoryError(e)) throw e
    info = null
  }
  const text = (key: string) => (typeof info?.[key] === 'string' ? (info[key] as string) : '')
  const creator = text('Creator'),
    producer = text('Producer')
  if (/\bdvips/i.test(creator)) return 'latex'
  if (/^xdvipdfmx\b|\bXeTeX\b/.test(producer)) return 'xelatex'
  if (/^LuaTeX\b|^LuaHBTeX\b/.test(producer)) return 'lualatex'
  if (/^pdfTeX\b/.test(producer)) return 'pdflatex'
  return null
}
/** whether TeX ran at all: its banner in the log (a host that refused the compiler, a jail that ran nothing, has none) */
export const texRan = (log: string | null | undefined): boolean => /^This is \S*TeX\b/m.test(log ?? '')
/** whether the host says it does not run the compiler asked (the web runner's "unknown engine"): the one answer TeX never ran
 *  in that is the engine's, not the compile's (a host's own failure, its cap on a compile's result) */
export const engineUnknown = (c: GuardCompile): boolean =>
  /\bunknown engine\b/i.test(`${c?.error ?? ''}\n${c?.log ?? ''}`)
/** a why as a refusal holds it (instrument/format.ts whyText): no control character, within WHY_MAX */
export { whyText }
/** the host's limit a compile met, where it says one (the web's `limit`, the TeX page's timeout), else null */
export const limitOf = (c: GuardCompile): string | null =>
  c?.limit ?? (/\b(?:timeout|time limit)\b/i.test(c?.error ?? '') ? 'time' : null)
/** the first TeX error of a compile's last pass, with the line it names, for a refusal's why */
export function firstError(log: string | null | undefined): string | null {
  const lines = lastTexLog(log ?? '').split('\n')
  const k = lines.findIndex((l) => l.startsWith('! '))
  if (k < 0) return null
  const at = lines.slice(k + 1, k + 12).find((l) => /^l\.\d+/.test(l))
  return `${lines[k]}${at ? ` (${at.trim().slice(0, 60)})` : ''}`.slice(0, 160)
}

const CONTEXT = 12
/** a line of a log as the unmarked original's would read: every mark of ours and what is written right before one taken out
 *  (marks/marks.ts withoutOurMarks), its white space and its characters past ASCII too */
const skeleton = (s: string): string => withoutOurMarks(s).replace(/[^\x21-\x7e]/g, '')
/** an error's identity whatever marks stand around it: its message and the text right before and after its place */
const errorKey = (e: TexError): string =>
  `${e.message}|${skeleton(e.before).slice(-CONTEXT)}|${skeleton(e.after).slice(0, CONTEXT)}`
/** the errors of the unmarked original, by identity (errorKey), the paper's own */
export const ownErrors = (log: string | null | undefined): Set<string> => new Set(texErrors(log ?? '').map(errorKey))

/**
 * The units the marked compile's errors stand in (tex-errors.ts unitsAtErrors),
 * each of its errors with a line of input but a letter lost (the paper's own letters), and less those the unmarked
 * original has too where it was compiled (`own`, ownErrors); and the units holding the line TeX names where it ignored all
 * text after it ("Incomplete \iffalse; all text was ignored after line N": a conditional that never ended, which names no
 * line of input of its own), in whichever file has a unit there. `files` the bytes the compile was given, `lines` its
 * units' spans (live.ts originalFiles' `spans.lines()`). Gives unit indices
 */
export function errorUnits(
  paper: { units: readonly SourceUnit[] },
  log: string | null | undefined,
  files: ReadonlyMap<string, Uint8Array>,
  lines: readonly Lines[],
  own: ReadonlySet<string> | null = null,
): Set<number> {
  const index = new Map(paper.units.map((u, i) => [u, i]))
  const errors = texErrors(log ?? '').filter((e) => e.char === undefined && !own?.has(errorKey(e)))
  const out = new Set<number | undefined>(unitsAtErrors(errors, files, lines).map((u) => index.get(u)))
  for (const m of lastTexLog(log ?? '').matchAll(/^! Incomplete \\if\w*; all text was ignored after line (\d+)\./gm)) {
    const at = Number(m[1])
    const here = lines.filter((x) => x.first <= at && at <= x.last)
    for (const file of new Set(here.map((x) => x.file))) {
      const mine = here.filter((x) => x.file === file)
      for (const x of mine)
        if (
          !mine.some((y) => y !== x && y.from !== undefined && x.from !== undefined && x.from <= y.from && y.to <= x.to)
        )
          out.add(index.get(x.unit))
    }
  }
  out.delete(undefined)
  return out as Set<number>
}

/** a name mark of ours as TeX's log shows it (marks/marks.ts NAMES_TEX: \\axtnma{key}, \\axtnmb{key} and their inner forms) */
const NAME_MARK = /\\axt@?nm[ab]\b/
/** a mark of ours in a line of TeX's context: MARK_IN_LINE's, or one whose argument the log cut at the line's end (`\\axtpmm {p1.3...`),
 *  which keeps its unit's number */
const MARK_IN_CONTEXT = new RegExp(String.raw`\\(?:${MARK_CS.join('|')})\s*\{([^{}\s]*?)(?:\}|\.\.\.$)`, 'g')
/**
 * Each error of a log as texErrors reads it (its message, its line of input, the text before and after its place there),
 * with the levels of context TeX shows above the line of input: what it was reading when it raised the error, the
 * innermost first — an argument, a macro's expansion, text to be read again —, each a line up to the place (`before`) and
 * the next, indented to it, the rest (`after`). An error TeX raised in an output routine or a \\write is none, as texErrors
 * takes none
 */
function errorContexts(log: string | null | undefined): (TexError & { levels: { before: string; after: string }[] })[] {
  const lines = lastTexLog(log ?? '').split('\n'),
    byLine = texErrors(log ?? ''),
    out: (TexError & { levels: { before: string; after: string }[] })[] = []
  let n = 0
  for (let k = 0; k < lines.length && n < byLine.length; k++) {
    if (!lines[k]!.startsWith('! ')) continue
    const levels: { before: string; after: string }[] = []
    let input = false,
      elsewhere = false
    for (let j = k + 1; j < Math.min(lines.length, k + 40) && !lines[j]!.startsWith('! '); j++) {
      if (/^l\.\d+/.test(lines[j]!)) {
        input = true
        break
      }
      if (/^<(?:output|write)>/.test(lines[j]!)) elsewhere = true
      // (a level: its line, and the next, white space to where the first ends, then the rest)
      const next = lines[j + 1] ?? '',
        pad = /^ +/.exec(next)?.[0].length ?? 0
      if (lines[j] && !/^\s/.test(lines[j]!) && pad > 0 && pad >= lines[j]!.length - 1) {
        levels.push({ before: lines[j]!, after: next.trim() })
        j++
      }
    }
    if (!input || elsewhere) continue
    out.push({ ...byLine[n++]!, levels })
  }
  return out
}
/**
 * The units of the marked compile's errors that no unit's line stands at: for each error but the paper's own (`own`,
 * ownErrors) and those of no letter TeX could set, in the innermost level of its context (errorContexts) that shows a mark
 * of ours, the mark nearest before the error's place, else the first after it (unitOfMark), ids below `count`. TeX reads a
 * command's argument whole and raises its errors where it uses it, so the line of input names no unit while the context shows
 * the one TeX was reading: 2610.40394v1's author block, `\\axtmark {1s}\\bfseriesYouqing`, its error on the block's closing
 * brace. An error whose context shows a name mark of ours is the names' (the guard's names off), and the line of input itself
 * is errorUnits' to read: neither names a unit here. Gives unit indices
 */
export function contextUnits(
  log: string | null | undefined,
  count: number,
  own: ReadonlySet<string> | null = null,
): Set<number> {
  const out = new Set<number>()
  for (const e of errorContexts(log)) {
    if (
      e.char !== undefined ||
      own?.has(errorKey(e)) ||
      e.levels.some((l) => NAME_MARK.test(l.before) || NAME_MARK.test(l.after))
    )
      continue
    for (const l of e.levels) {
      const m = [...l.before.matchAll(MARK_IN_CONTEXT)].at(-1) ?? [...l.after.matchAll(MARK_IN_CONTEXT)][0]
      if (!m) continue
      const u = unitOfMark(m[1]!)
      if (u !== null && u < count) out.add(u)
      break
    }
  }
  return out
}

/** AXT-END in the log where a pass comes to the end of the document: every compile carries it (live.ts), a message alone, which
 *  changes nothing typeset. LaTeX's own \enddocument says it once the last page is out. A class with one of its own (aa.cls) never
 *  comes to that hook: where the body begins with one, it is said at \end{document}, outside every group (standalone reads
 *  another paper inside one) */
export const END_TEX = String.raw`\let\axtkernelend\enddocument\AddToHook{enddocument/afterlastpage}{\message{^^JAXT-END^^J}}\AddToHook{begindocument/end}{\ifx\enddocument\axtkernelend\else\AddToHook{env/document/end}{\ifnum\currentgrouplevel=0 \message{^^JAXT-END^^J}\fi}\fi}
`
/** whether a compile's last pass reached the document's end (END_TEX): a compile that stopped short gives a PDF of what it set,
 *  which the prepare takes for a failure (live.ts ranThrough) */
export const completeLog = (log: string | null | undefined): boolean => /^AXT-END$/m.test(lastTexLog(log))

/** the unmarked original: the paper's own files, its main one with graphicx's draft (the marked original's frames, which
 *  set no other place) and END_TEX (AXT-END, by which a compile ran through: live.ts ranThrough) on one line before its
 *  first, nothing else of ours; and the job's .bbl where the paper holds one, shipped or made (PDF-READER §19.13: a .bbl the
 *  compile makes is a shipped one). Every request after the bibliography's pass asks no bibliography step, so a made .bbl, which
 *  the host's package lacks, reaches TeX only in the files a request carries; a shipped one is the host's own bytes */
export const unmarkedFiles = (paper: GuardPaper): Map<string, Uint8Array> => {
  const { main } = paper.project,
    bbl = `${jobName(main)}.bbl`,
    bytes = paper.fsys.read(bbl)
  const out = new Map([
    [main, latin1Bytes(`\\PassOptionsToPackage{draft}{graphicx}${END_TEX}${latin1(paper.fsys.read(main)!)}`)],
  ])
  if (bytes) out.set(bbl, bytes)
  return out
}
