// The citation file (link previews, phase 2), a second entry of the format (`@readarxiv/format/cites`), so that no reader of
// the bundle's format alone (the box's prepare among them) carries it: per reference unit of a paper the rule tied (the engine's
// `@readarxiv/engine/cite` citesOf), the cited paper as its card shows it, each field's provider, how it was tied; when each
// provider was asked; the rule that tied them. Written by our server for a prepare (made again as its answers come in,
// PDF-READER §20.8), beside the bundle's objects in the prepare's directory, named by its digest, and served as they are
// (immutable). A reader that reads none of its value never asks for it. Read and written as io.ts reads and writes a bundle's
// object: canonical JSON in UTF-8, its digest its name, checked in the same order before it is parsed (the digest, the size
// bound, the values and depth, UTF-8, JSON, the schema).
//
// And the one reading of a reference's own text, its label apart, which the reader's citation card shows: the tie rule reads
// it too, over every member that places the reference, where the card reads the member its target's page places (the same
// text: a reference set over two pages is one member, held whole by each page's part). And the one reading of an arXiv id and
// of an address's characters, by which the tie rule and the reader both read an id; and of an abstract as its card shows it.
import { z } from 'zod'
import { fromUtf8, sha256Hex, utf8 } from './bytes.ts'
import { canonical, FormatError, shapeOf } from './io.ts'
import { type El, Id, type Part, type Piece, type Placed, type SpanAt, type Unit } from './schema.ts'
import { TYPEWRITER, texTyped } from './typed.ts'

/** the citation file's own version (link previews, phase 2: docs/PDF-READER.md §20.8) */
export const CITES_FORMAT = 1
const time = z.number().int().nonnegative()

/** who gave a field: Semantic Scholar's Academic Graph (`s2`), arXiv's API (`arxiv`); each asked independently of the other */
export const CiteSource = z.enum(['s2', 'arxiv'])
/** a cited paper tied to one reference unit by the rule (`@readarxiv/engine/cite` citesOf): what its card shows */
export const Cite = z
  .object({
    /** the reference unit's id (a part's member names it in `Placed.text`) */
    unit: Id,
    title: z.string().min(1).max(1000),
    /** the first three authors' surnames, as the record writes them (the last word of each name, a suffix dropped), and how
     *  many authors the record lists in all */
    authors: z.array(z.string().min(1).max(100)).min(1).max(3),
    count: z.number().int().min(1).max(100_000),
    year: z.number().int().min(1000).max(9999).nullable(),
    /** without its version: `1607.06450`, `hep-th/9901001` */
    arxiv: z.string().max(40).nullable(),
    doi: z.string().max(300).nullable(),
    /** as fetched: the provider's plain text, which may hold TeX as its authors wrote it (either provider's: abstractText);
     *  null where the record has none, or one past 12,000 characters (left out, never cut) */
    abstract: z.string().min(1).max(12_000).nullable(),
    /** the provider of title, authors, year, abstract (null where no abstract) */
    from: z.tuple([CiteSource, CiteSource, CiteSource, CiteSource.nullable()]),
    /** how it was tied: an id the reference names, or its title standing in the reference's text (both with a surname) */
    by: z.enum(['id', 'title']),
  })
  .refine((c) => (c.abstract === null) === (c.from[3] === null), {
    message: 'an abstract and its provider stand together',
    path: ['from', 3],
  })
export const Cites = z
  .object({
    format: z.literal(CITES_FORMAT),
    /** the paper version whose references these are: `2401.01234v2` */
    paper: z.string().max(40),
    /** when each provider was last asked for this paper version (ms since the epoch; null: not asked, so no field is its) */
    asked: z.object({ s2: time.nullable(), arxiv: time.nullable() }),
    /** the identity of the rule and the withheld list that tied them (our server's) */
    rule: z.string().min(1).max(64),
    /** by unit, ascending, each unit once */
    cites: z.array(Cite).max(5000),
  })
  .refine((f) => f.cites.every((c, i) => i === 0 || f.cites[i - 1]!.unit < c.unit), {
    message: 'by unit, ascending, each unit once',
    path: ['cites'],
  })
  .refine(
    (f) =>
      (f.asked.s2 !== null || f.asked.arxiv !== null) &&
      f.cites.every((c) => c.from.every((s) => s === null || f.asked[s] !== null)),
    {
      message: 'a provider asked, and every field of a provider asked',
      path: ['asked'],
    },
  )
export type CiteSource = z.infer<typeof CiteSource>
export type Cite = z.infer<typeof Cite>
export type Cites = z.infer<typeof Cites>

/** the characters LaTeX's text escapes stand for (`\%` a percent sign, …): TeX's own characters, written so in a text */
const TEXT_ESCAPES = new Set(['%', '&', '$', '#', '_', '{', '}'])
/**
 * An abstract as its card shows it (docs/PDF-READER.md §20.8). A provider's abstract is plain text that may hold TeX as its
 * authors wrote it, Semantic Scholar's as arXiv's (its record of 2410.21276 writes `50\%`): each of TeX's seven text escapes
 * (`\%`, `\&`, `\$`, `\#`, `\_`, `\{`, `\}`) outside a formula is its character, and nothing else is read: a formula (`$…$`,
 * `$$…$$`, `\(…\)`, `\[…\]`) and every other command stand as written. Read left to right as TeX reads it: a backslash and
 * the character after it are one token, so an escaped dollar opens no formula and `\\%` is TeX's `\\`, then `%`, both as
 * written; a backslash before a letter begins a command, as written, and `\\verb`'s body to its delimiter is characters, as
 * written. The text changes only where that reading is whole: one that ends inside a formula (a literal dollar of a plain
 * text, `For $5 we process $\\{x\\}$`, pairs the dollars otherwise than they were meant) or in a `\\verb` never closed returns
 * the abstract as written. The stored file keeps the text as fetched
 */
export function abstractText(s: string): string {
  let out = ''
  // (the formula the text is in, by its closing token: none, `$`, `$$`, `\)`, `\]`)
  let math = ''
  for (let i = 0; i < s.length; ) {
    const c = s[i] as string
    const d = s[i + 1]
    const verb = !math && c === '\\' && /^verb\*?[^A-Za-z*]/.exec(s.slice(i + 1, i + 7))
    if (verb) {
      const at = i + verb[0].length
      const end = s.indexOf(s[at] as string, at + 1)
      if (end < 0) return s
      out += s.slice(i, end + 1)
      i = end + 1
      continue
    }
    if (c === '\\' && d !== undefined) {
      if (!math && TEXT_ESCAPES.has(d)) out += d
      else {
        if (!math && (d === '(' || d === '[')) math = d === '(' ? '\\)' : '\\]'
        else if (math === c + d) math = ''
        out += c + d
      }
      i += 2
      continue
    }
    if (c === '$') {
      // (TeX's: `$$` a display outside a formula and inside one; inside an inline formula a `$` ends it)
      const t = d === '$' && math !== '$' ? '$$' : '$'
      if (!math) math = t
      else if (math === t) math = ''
      out += t
      i += t.length
      continue
    }
    out += c
    i++
  }
  return math ? s : out
}

/** a part's byte bound's equal (io.ts BOUNDS.part): a paper of 600 references whose every abstract is 3,000 characters is
 *  about 2 MB (the measured files, PDF-READER §20.8: 38 KB on average, 152 KB the largest); the website leaves the longest
 *  abstracts out first where a file would pass it. Values: 600 cites are some 15,000; depth: the file, its list, a cite, its
 *  authors */
export const CITES_BOUNDS = { bytes: 4 * 1024 * 1024, values: 256 * 1024, depth: 6 } as const

const schemaError = (e: z.ZodError) =>
  new FormatError(
    'cites',
    'schema',
    e.issues
      .slice(0, 3)
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; '),
  )

/** the bound's checks of canonical or received bytes: their size, then their values and depth */
function bounded(bytes: Uint8Array): void {
  if (bytes.length > CITES_BOUNDS.bytes)
    throw new FormatError('cites', 'bounds', `${bytes.length} bytes, past ${CITES_BOUNDS.bytes}`)
  const shape = shapeOf(bytes, CITES_BOUNDS)
  if (shape.values > CITES_BOUNDS.values)
    throw new FormatError('cites', 'bounds', `more than ${CITES_BOUNDS.values} values`)
  if (shape.depth > CITES_BOUNDS.depth)
    throw new FormatError('cites', 'bounds', `nested deeper than ${CITES_BOUNDS.depth}`)
}

/** checked as io.ts read checks a bundle's object: the digest (where given), the bound, the values and depth, UTF-8, JSON, the
 *  schema, and each unit once, by unit ascending; throws FormatError('cites', …) */
export function readCites(bytes: Uint8Array, digest?: string): Cites {
  if (digest !== undefined && sha256Hex(bytes) !== digest)
    throw new FormatError('cites', 'digest', 'its bytes are not its digest')
  bounded(bytes)
  const text = fromUtf8(bytes)
  if (text === null) throw new FormatError('cites', 'json', 'not UTF-8')
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (e) {
    throw new FormatError('cites', 'json', e instanceof Error ? e.message : String(e))
  }
  const parsed = Cites.safeParse(value)
  if (!parsed.success) throw schemaError(parsed.error)
  return parsed.data
}

/** canonical bytes and their digest, checked by the schema and within CITES_BOUNDS (what writeCites gives, readCites takes);
 *  throws FormatError('cites', …) */
export function writeCites(value: Cites): { bytes: Uint8Array; digest: string } {
  const parsed = Cites.safeParse(value)
  if (!parsed.success) throw schemaError(parsed.error)
  const bytes = utf8(canonical(parsed.data))
  bounded(bytes)
  return { bytes, digest: sha256Hex(bytes) }
}

/** the member of a part that places a unit, or null (its first, in the part's flows' order) */
export function memberOf(part: Part, unitId: string): Placed | null {
  for (const flow of part.flows) for (const m of flow) if (m.text === unitId) return m
  return null
}

/**
 * A reference's own text, as its page draws it on A (link previews' D §3.3 "A reference with no metadata", §4.2): the unit's
 * text pieces, each element by its copy text as its members state it (El.text, the glyphs' text on A, else El.copy, its source's
 * plain text: a formula as linear text), a forced break a space, a nested unit (a note's) nothing; never an element's TeX source.
 * A text piece is TeX's source, read as its roman font sets it (typed.ts texTyped: `` '' ` ' -- --- !` ?`), but where the
 * typesetter could draw it in the typewriter face, which sets none of them: the member's text in that face, a group whose
 * command sets it (TYPEWRITER: its open, or the command its member states, SpanAt.cmd) or that the part states set in it
 * (SpanAt.style), the rest of a group after a typewriter declaration (an element whose source or stated command is one); a
 * group that sets the roman face again inside one is left too (the card reads less than the typesetter, never more).
 * An element that states neither is nothing, and counted (`lost`). White space collapsed. Its label (the bibliography's number
 * or key, Label.num, its first member's) apart. Its elements are read from every member given, the first that holds an element
 * stating it (a unit placed more than once is a member each time, each holding its own elements; a reference that goes on
 * over a page is one member, which each page's part holds whole); a member of another unit is none of its; null where none
 * given places the unit. `at`: where each of its pieces that reads as something stands in the text (an element's, a group's, by
 * its id, at any depth): from its first character that is not white space to after its last (a link's words in the card, the
 * reader's preview/entry-links.ts); a piece that reads as white space alone, or as nothing, has none.
 * CHANGED (round fb3): `typed` false reads each text piece as the source types it, no mark set (texTyped's `--` is no en dash
 * there): what an identifier is read from (engine's cite/rule.ts referencesOf: a DOI, an arXiv id, an address are the source's
 * characters, never a typographic rendering of them); the card's text is the typed one
 */
export function referenceText(
  unit: Unit,
  members: readonly Placed[],
  typed = true,
): { text: string; label: string | null; lost: number; at: ReadonlyMap<string, readonly [number, number]> } | null {
  const own = members.filter((m) => m.text === unit.id)
  if (own.length === 0) return null
  const states = (el: El | undefined) =>
    el !== undefined && (el.brk !== undefined || el.text !== undefined || el.copy !== undefined)
  const els = new Map<string, El>()
  for (const m of own)
    for (const [k, el] of m.els ?? []) if (!states(els.get(k)) && (states(el) || !els.has(k))) els.set(k, el)
  let lost = 0
  // (the pieces read in order into one string, each element's and group's place in it noted; then white space collapsed, each
  // character that is not white space keeping its place in the text: the text is the string's, collapsed and trimmed)
  let raw = ''
  const spans: [string, number, number][] = []
  const groups = new Map<string, SpanAt>()
  for (const m of own) for (const [k, sp] of m.spans ?? []) if (!groups.has(k)) groups.set(k, sp)
  // (a group's open as the source types it, or its command as its member states it)
  const typewriter = (src: string | undefined, cmd: string | undefined) =>
    (src !== undefined && TYPEWRITER.test(src)) || (cmd !== undefined && TYPEWRITER.test(`\\${cmd}`))
  const walk = (pieces: readonly Piece[], tt: boolean): void => {
    for (const p of pieces) {
      const from = raw.length
      if (p.t === 'text') raw += tt || !typed ? p.s : texTyped(p.s, true)
      else if (p.t === 'span') {
        const sp = groups.get(p.id)
        walk(p.content, tt || typewriter(p.open, sp?.cmd) || sp?.style?.role === 'mono')
      } else if (p.t === 'el') {
        const el = els.get(p.id)
        // (a typewriter declaration, the command alone as the source types it or as its member states it (El.cmd, El.bare): the
        // rest of its group in that face)
        if (
          (/^\\[A-Za-z]+\s*$/.test(p.src) && TYPEWRITER.test(p.src)) ||
          (el?.bare && el.cmd !== undefined && TYPEWRITER.test(`\\${el.cmd}`))
        )
          tt = true
        if (p.kind === 'break' || el?.brk) raw += ' '
        else if (el?.text !== undefined) raw += el.text
        else if (el?.copy !== undefined) raw += el.copy
        else lost++
      }
      if (p.t !== 'text') spans.push([p.id, from, raw.length])
    }
  }
  walk(
    unit.content,
    own.some((m) => m.style.role === 'mono'),
  )
  let text = ''
  let gap = false
  const placeOf = new Int32Array(raw.length).fill(-1)
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i] as string
    if (/\s/.test(c)) {
      if (text) gap = true
      continue
    }
    if (gap) text += ' '
    gap = false
    placeOf[i] = text.length
    text += c
  }
  const at = new Map<string, readonly [number, number]>()
  for (const [id, from, to] of spans) {
    let a = from,
      b = to - 1
    while (a <= b && placeOf[a] === -1) a++
    while (b >= a && placeOf[b] === -1) b--
    if (a <= b) at.set(id, [placeOf[a] as number, (placeOf[b] as number) + 1])
  }
  let label: string | null = null
  for (const m of own) {
    const n = m.label?.num?.[0]
    if (n !== undefined) {
      label = n
      break
    }
  }
  return { text, label, lost, at }
}

// ---------------------------------------------------------------- an arXiv id, an address
// The one reading of an arXiv identifier, wherever it is written: a reference's text, a link's address, arXiv's DOI, a record's
// id (the tie rule, `@readarxiv/engine/cite` ids.ts and s2.ts) and an address in the reference list a card is shown for (the
// reader's preview/wire.ts). As arXiv's documentation of its identifiers defines one
// (https://info.arxiv.org/help/arxiv_identifier.html): the new style `YYMM.NNNN`, its YYMM a year and a month, its number four
// digits from 0704 through 1412 and five from 1501 on; the old style `archive.SC/YYMMNNN`, an archive (lower case), optionally a
// period and a subject class (two capitals), a slash, the year and month and three digits; a version after it, and no digit
// after that. arXiv writes an old-style id without its subject class (`math/0211159`: the preferred form of
// https://info.arxiv.org/help/arxiv_identifier_for_services.html, and its records' form), so the class is read and dropped. What
// the scheme does not define (a number of four digits from 1501 on or five before it, a new-style id before 0704, a month 00 or
// over 12) is no id. Its letters are read in arXiv's own case, but in a DOI (`anyCase`): a DOI is case-insensitive by its
// standard, so the case of arXiv's DOI's suffix tells nothing; nowhere else is an id's case folded.

const ARXIV_ID_SOURCE = String.raw`(?:(\d\d)(\d\d)\.(\d{4,5})|([a-z-]+)(?:\.[A-Z]{2})?\/(\d\d)(\d\d)(\d{3}))(?:v\d+)?(?!\d)`
/** an arXiv id at a point, in arXiv's own case: new style (year, month, number), else old style (archive, subject class read and
 *  dropped, year, month, number), a version after it, and no digit after that */
const ARXIV_ID = new RegExp(ARXIV_ID_SOURCE, 'y')
/** the same grammar, its letters in any case (a DOI's suffix) */
const ARXIV_ID_ANY_CASE = new RegExp(ARXIV_ID_SOURCE, 'iy')

/** whether the MM of an id's YYMM is a month (arXiv's YYMM: the year's last two digits and the month, 01 to 12) */
function isMonth(mm: string): boolean {
  const month = Number(mm)
  // (January to December)
  return month >= 1 && month <= 12
}

/** the arXiv id written at `at` in `s`, as arXiv writes it (its version dropped, an old-style id's subject class dropped, its
 *  archive lower case), and where its writing ends; null where none the scheme defines is written there */
export function arxivIdAt(s: string, at: number, anyCase = false): { id: string; end: number } | null {
  const re = anyCase ? ARXIV_ID_ANY_CASE : ARXIV_ID
  re.lastIndex = at
  const m = re.exec(s)
  if (!m) return null
  const [, yy, mm, num, archive, oyy, omm, onum] = m
  const end = at + m[0].length
  if (archive !== undefined) return isMonth(omm!) ? { id: `${archive.toLowerCase()}/${oyy}${omm}${onum}`, end } : null
  if (!isMonth(mm!)) return null
  const yymm = Number(`${yy}${mm}`)
  // (the number's digits by the YYMM, arXiv's scheme: four from 0704 through 1412, five from 1501 on, none before 0704)
  const digits = yymm >= 1501 ? 5 : yymm >= 704 ? 4 : 0
  return num!.length === digits ? { id: `${yy}${mm}.${num}`, end } : null
}

/** an arXiv id written whole (no prefix), as arXiv writes it; null where it is none */
export function arxivIdOf(s: string, anyCase = false): string | null {
  const a = arxivIdAt(s, 0, anyCase)
  return a && a.end === s.length ? a.id : null
}

/** an address's characters as it means them: its escapes decoded once, by the URL's percent-decoding (UTF-8; an escape escaped
 *  stays one escape); null where an escape is malformed (a `%` without two hexadecimal digits, or bytes that are not UTF-8):
 *  what such an address means is not told, and it names no id */
export function decodedAddress(address: string): string | null {
  try {
    return decodeURIComponent(address)
  } catch {
    return null
  }
}
