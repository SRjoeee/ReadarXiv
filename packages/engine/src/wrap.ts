// A PDF's pages (arXiv's: wrap/wrap.ts) wrapped by optional content, once (per-unit optional-content erasure, design
// `docs/route/ocg-erasure.md` §2–§3): each run a group of the plan owns put in `/OC /axt<group> BDC … EMC`, the page's
// resources naming each group (`/Properties`), one optional-content group per name in the catalog's `/OCProperties`, all ON —
// so that with every group ON the page is the PDF's own, and the reader hides a drawn unit's ink, and nothing else, by setting
// its groups OFF. The result is the PDF's bytes followed by ONE incremental section (section.ts, the final's cross-reference kind):
// each wrapped page's dict written again under its own number with a new content stream, the groups, and the catalog again with
// `/OCProperties`. Both forms of the base are made of it: the full base is these bytes, the delta (docs/route/delta.md) copies
// their streams.
//
// Where a wrapper may go (§2.2): between whole operators only (never in a TJ array, a path object, an inline image, or between
// an operator and its operands); a BDC and its EMC in one stream, at one q depth, one text-object state and one depth of the
// page's own marked content (each run closed before a q, Q, BT, ET, BDC, BMC, EMC, an inline image, a shading or any ink not its
// group's); the `/axt-… ri` points kept where they are. A run is one group's operators with no operator between them but those
// that set state. A text-showing operator two groups share is split as the remover's hide mode splits one (variant (a) of E4: a
// number stays with the chunk before it, the codes kept, written in hex); a rule's path object is wrapped whole, from its first
// construction operator to its painting; a form XObject whose ink is all one group's has its `Do` wrapped,
// any other its runs in its own stream, written again.
//
// A page is refused, its streams left as they are and its units the original's (`page`), where it does not align with PDF.js's
// reading, passes the walk's bounds or the wrap's (WRAP_DECODED_PAGE, WRAP_HELD_PAGE: every read of the page, the proof's too,
// under one budget), fails its proof, its own /Properties already name a group of ours (the page's own entries are kept, never
// dropped), holds a form partly a unit's that may not be written (wrapPage), an owned run in a clipping text mode (Tr ≥ 4: hiding the only
// clipping run lifts the clip, E5), or a split in a vertical font or a Type 3 font without widths. A page past GROUPS_PAGE
// groups or SEQUENCES_PAGE sequences has its placeholders' and labels' groups merged into the text's (a unit with a placeholder
// there `bounds`), and is refused if still past; past GROUPS_DOC groups in the document, the later pages are refused.
//
// The proof (§2.5, (a)–(d)). Of each page before it is written (a failure refuses the page, never the paper): its new stream
// lexed again, every BDC of ours balanced by its EMC at its depth and text state, its operators, with ours taken out and the
// split shows joined, our page's, and the deflated bytes written inflated back to it. Of the paper: the section exact over our
// bytes (delta-wire.ts deltaSection: every entry at its object, /Prev our startxref) and the wrapped document read again by the
// object layer (xref.ts), its catalog, pages and resources ours but for /OCProperties, /Contents and /Properties, each page's
// own /Properties kept and ours beside them, every group listed and ON.
//
// An original module (no port statement). It imports the remover's lexer and page walk (remove.ts), the section writer
// and its reader; @cantoo/pdf-lib (MIT), deflate and inflate are given.
import { at } from './bounded-reads.ts'
import { isMemoryError } from './memory.ts'
import { DELTA_OBJECTS_MAX, deltaSection, UNHIDDEN_MAX } from './delta-wire.ts'
import { glyphFillOf } from './doc.ts'
import { alignOf, DecodeLimit, lex, LexLimit, openRemover, vOf } from './remove.ts'
import { appendSection, concat } from './section.ts'
import { startxrefOf } from './tail.ts'
import { openObjects } from './xref.ts'
import type { WrapStats } from './delta-wire.ts'
import type {
  Container,
  LexOp,
  LexOps,
  GivenFacts,
  Operand,
  PdfDict,
  PdfLib,
  PdfObject,
  PdfPageLeaf,
  PdfRef,
  PdfStream,
  Piece,
  Remover,
  ShowEvent,
  Walk,
  WalkEvent,
} from './remove.ts'
import type { SectionObject } from './section.ts'
import type { PdfObjects } from './xref.ts'

/** a page as wrapOf takes it: alignOf's facts of PDF.js's list of it, and planOf's groups of its shows, paths, images and shadings */
export interface WrapPlan {
  facts: GivenFacts
  shows: Map<number, (string | null | undefined)[]>
  paths: Map<number, string>
  images?: Map<number, string>
  shadings?: Map<number, string>
  /** the plan's naming where it is not the default (isFigure, textOf): which groups are figure texts' (their runs in a form
   *  are wrapped in the form; true of a group's name alone, never of a glyph of no group), and the text group an element's or
   *  a label's folds into on a page past its bounds */
  isFigure?(group: string | null | undefined): boolean
  textOf?(group: string): string
  /** the figure groups its shows hold, read once (figureGroupsOf) */
  figureGroups?: Set<string>
  /** the paths (the reading's numbers, alignOf's) the page's reading gives a box: a path it gives none paints nothing anyone
   *  sees (wholly outside the clip in force or its form's box, ink.ts pageInk) and holds no one's ink; absent, every path is read
   *  as ink (paintedOf states it) */
  painted?: Set<number>
}
export type WrapWhy = (typeof WRAP_WHYS)[number]
export type WrapRefusal = { refused: WrapWhy; why: string }
/** what a wrap made of a page: ok, or why not; with how many groups and sequences, splits, whether merged, its groups' names,
 *  why each of its figures was left the original's, and the forms written */
export type WrapPage = {
  ok: boolean
  why?: string
  groups?: number
  sequences?: number
  split?: number
  merged?: boolean
  names?: Set<string>
  figureWhy?: Map<string, string>
  forms?: number
}
/** what a wrap made of the pages, whichever way its bytes are given */
type WrapMade = {
  xref: number | null
  pages: Map<number, WrapPage>
  groups: Map<string, number>
  stats: Omit<WrapStats, 'unhidden' | 'labelKept'>
  forms?: number
  unwrapped?: true
}
/** the document composed: finalBytes and the section, and its digest */
export type Wrap = WrapMade & { bytes: Uint8Array; sha256: string }
/** the section alone (`compose: false`, the back half's: wrap.ts keeps the add-on alone), empty where no page is wrapped */
export type WrapSection = WrapMade & { section: Uint8Array }
type WrapOptions = {
  PL: PdfLib
  deflate: (b: Uint8Array) => Uint8Array
  inflate: (b: Uint8Array, limit: number) => Uint8Array
  groupsPage?: number
  sequencesPage?: number
  groupsDoc?: number
  compose?: boolean
}
/** a form a page's groups were wrapped in: its container, its groups, its new stream and that stream deflated */
interface WrappedForm {
  key: string
  cont: Container
  groups: Set<string>
  stream: Uint8Array
  data?: Uint8Array | null
}
/** what wrapPage made of a page, or why not */
type Made =
  | {
      ok: true
      walk: Walk
      groups: Set<string>
      sequences: number
      split: number
      forms: WrappedForm[]
      figureWhy: Map<string, string>
      stream: Uint8Array
      merged?: boolean
      why?: undefined
      docFull?: undefined
    }
  | { ok: false; why: string; docFull?: boolean }
/** a page's wrap tried: what it made, and the bytes, the page's dict, its resources and its own /Properties it read */
type Attempt = {
  made: Made
  data?: Uint8Array | null
  node?: PdfPageLeaf | null
  res?: PdfDict | null
  own?: PdfObject
}
/** a page's read budget: its decoded bytes and its operators' heap so far */
interface Budget {
  bytes: number
  held: number
}
/** an operator's place in a piece the wrap writes: a group's run, a split show's text, a path's construction inside its painting */
type Role =
  | { g: string; s: number; e: number; split?: undefined; inside?: undefined; text?: undefined }
  | { split: true; s: number; e: number; text: string; g?: undefined; inside?: undefined }
  | { inside: true; g?: undefined; split?: undefined; s?: undefined; e?: undefined; text?: undefined }
/** an insertion or a replacement in a stream's bytes */
interface Edit {
  s: number
  e: number
  text: string
  o: number
}
/** an element of a split show: a number, or a code's bytes and group */
type Item =
  | { num: number; g?: undefined; b?: undefined }
  | { g: string | null | undefined; b: Uint8Array; num?: undefined }

/** the groups and the marked-content sequences of ours a page may hold, and the groups a document may (E1, E3) */
export const GROUPS_PAGE: number = 512,
  SEQUENCES_PAGE: number = 2000,
  GROUPS_DOC: number = 8000
/** what each read of one page may read and hold (the wrap's, the proof's of the new stream, the proof's of the unwrapped page:
 *  each under these bounds of its own, in turn): its content streams' decoded bytes, and its operators by their heap
 *  (remove.ts COST, every operator counted, not the walk's alone: about 160 bytes an operator, so 48 MiB is about 300,000).
 *  Past either the page is not wrapped (its units the original's), never the paper and never the process: a plot of two
 *  million path operators (30 MB decoded) holds 320 MB of them. The remover's own walk keeps its HELD_MAX and BYTES_MAX */
export const WRAP_DECODED_PAGE: number = 32 * 2 ** 20,
  WRAP_HELD_PAGE: number = 48 * 2 ** 20
const BOUND_WHY = "past the bounds a page's wrap may read"
/** why the wrap of a whole paper is refused (its base then arXiv's PDF, `wrap-<code>`) */
export const WRAP_WHYS = Object.freeze(['wrap-parse', 'wrap-proof', 'wrap-bound'] as const)
/** an optional-content group's name as a viewer lists it, of a group's name */
export const ocgName = (g: string): string => `axt:${g}`
/** a group's resource name in a page's /Properties and its content stream */
export const propName = (g: string): string => `axt${g}`

const enc = (s: string): Uint8Array => {
  const b = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255
  return b
}
const equalBytes = (a: Uint8Array, b: Uint8Array) => {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}
const HEX = Array.from({ length: 256 }, (_, v) => v.toString(16).padStart(2, '0'))
const hex = (b: Uint8Array) => {
  let s = '<'
  for (let i = 0; i < b.length; i++) s += HEX[b[i]!]
  return `${s}>`
}
/** a split `"`'s operand as the page gave it: a number in full (exact); any other operand, the TypeError reading its toFixed
 *  gave. Never fmt's six decimals: the proof holds a split show's Tw and Tc to the page's own numbers (sameOps), which six
 *  decimals do not hold at a seventh decimal's half (0.0000005, 0.1234565) nor past 1e21 (an exponent) */
const fmtOf = (v: Operand | undefined): string => {
  if (typeof v === 'number') return exact(v)
  throw new TypeError(
    v === undefined ? "Cannot read properties of undefined (reading 'toFixed')" : 'x.toFixed is not a function',
  )
}
/** a number as the shortest decimal JavaScript reads back as it (String's), its exponent written out: a content stream's
 *  number has none (PDF 32000-1 §7.3.3) */
const exact = (x: number): string => {
  const s = String(x)
  const e = s.indexOf('e')
  if (e < 0) return s
  const sign = s[0] === '-' ? '-' : ''
  const [whole = '', part = ''] = s.slice(sign.length, e).split('.')
  const digits = whole + part
  // (the decimal point's place in `digits`, past its whole part by the exponent: String writes one under 1e-6, the point
  // before every digit, and from 1e21, past them all)
  const point = whole.length + Number(s.slice(e + 1))
  return point <= 0 ? `${sign}0.${'0'.repeat(-point)}${digits}` : sign + digits + '0'.repeat(point - digits.length)
}
const fmt = (x: number) => {
  if (Math.abs(x) < 5e-7) return '0'
  let s = x.toFixed(6)
  s = s.replace(/0+$/, '').replace(/\.$/, '')
  return s === '-0' ? '0' : s
}
const td = new TextDecoder('latin1')

/** the operators that set state alone: a run of one group goes on over them. ISO 32000-1's text state operators (§9.3) and
 *  text-positioning operators (§9.4.2), its graphics state operators (§8.4.4) and colour operators (§8.6.8) */
const NEUTRAL = new Set([
  'Tf',
  'Td',
  'TD',
  'Tm',
  'T*',
  'Tc',
  'Tw',
  'Tz',
  'TL',
  'Ts',
  'Tr',
  'cm',
  'gs',
  'rg',
  'RG',
  'g',
  'G',
  'k',
  'K',
  'cs',
  'CS',
  'sc',
  'scn',
  'SC',
  'SCN',
  'w',
  'J',
  'j',
  'M',
  'd',
  'ri',
  'i',
])
/** a path's construction, and its clip, before its painting operator: ISO 32000-1's path construction operators (§8.5.2) and
 *  clipping path operators (§8.5.4) */
const PATH = new Set(['m', 'l', 'c', 'v', 'y', 'h', 're', 'W', 'W*'])
/** the text-showing operators (ISO 32000-1 §9.4.3): Tj, TJ, ' and " */
const SHOWS = new Set(['Tj', 'TJ', "'", '"'])

/** pageInk's kind of an image's box (ink.ts: -3) */
const IMAGE_BOX = -3
/**
 * A page's plan as wrapOf takes it: from own/own.ts's groups of its glyphs and rules and pageInk's (n, k) and path places.
 * `glyphs` pageInk's glyphs of the page (with `indices`), `groupOfGlyph` own/own.ts's `glyphs[p - 1]`, `paths` pageInk's, and
 * `groupOfBox` own/own.ts's `boxes[p - 1]`. Returns { shows: Map n -> (group | null | undefined)[] by k, paths: Map m -> group,
 * images: Map j -> group, lost }: an image's box (IMAGE_BOX) a placeholder owns is the page's j-th image painted, its boxes
 * of that kind in their order, where they are as many as the reading's (`facts.images`, alignOf's: an image clipped away gives
 * no box, one in an annotation's appearance or a soft mask's group is not the page's); where they are not, none is wrapped and
 * the groups that owned one are `lost` (their units the original's). `shadings`: Map j -> group, by each glyphs' fill's own
 * place among the page's shadings (its kind states it), so that no other shading or image of the page moves it
 */
export function planOf(
  glyphs: { n?: number; k?: number }[],
  groupOfGlyph: (string | null)[],
  paths: ArrayLike<number>,
  groupOfBox: (string | null)[],
  facts: { codes?: unknown; paths?: unknown; images?: number } | null = null,
): Omit<WrapPlan, 'facts'> & { images: Map<number, string>; shadings: Map<number, string>; lost: Set<string> } {
  const shows = new Map<number, (string | null | undefined)[]>(),
    rules = new Map<number, string>(),
    images = new Map<number, string>(),
    shadings = new Map<number, string>(),
    lost = new Set<string>()
  glyphs.forEach((g, i) => {
    // (a glyph of no show, its n absent or -1, is in no run; one of no place k in its show has none to take: the row's places alone
    // are read, which a key `undefined` never was)
    if (!(g.n !== undefined && g.n >= 0)) return
    let row = shows.get(g.n)
    // biome-ignore lint/suspicious/noAssignInExpressions: the row made where it is missing, as written (its typing changed no code)
    if (!row) shows.set(g.n, (row = []))
    if (g.k !== undefined) row[g.k] = groupOfGlyph[i]
  })
  let j = 0
  groupOfBox.forEach((g, b) => {
    const m = paths[b]
    if (m === IMAGE_BOX) {
      if (g !== null) images.set(j, g)
      j++
    } else if (g !== null && m !== undefined) {
      const fill = glyphFillOf(m)
      if (m >= 0) rules.set(m, g)
      else if (fill !== null) shadings.set(fill, g)
    }
  })
  if (images.size && j !== facts?.images) {
    for (const g of images.values()) lost.add(g)
    images.clear()
  }
  return { shows, paths: rules, images, shadings, lost }
}
/** the paths (the reading's numbers) the page's reading gives a box (`paths`: pageInk's, each box's path's number or its kind):
 *  WrapPlan's `painted` */
export function paintedOf(paths: ArrayLike<number>): Set<number> {
  const painted = new Set<number>()
  for (let b = 0; b < paths.length; b++) if ((paths[b] as number) >= 0) painted.add(paths[b] as number)
  return painted
}

/** a show's codes' groups: each code read (in ink) its own, a code not read (no ink of its own: invisible, or none) its
 *  neighbour's, so that no split is made for it */
function codeGroups(row: (string | null | undefined)[] | undefined, count: number): (string | null | undefined)[] {
  const out: (string | null | undefined)[] = new Array(count)
  let last: string | null | undefined
  for (let k = 0; k < count; k++) {
    const g = row?.[k]
    out[k] = g === undefined ? undefined : g
    if (g !== undefined) last = g
    else if (last !== undefined) out[k] = last
  }
  for (let k = count - 1, next: string | null | undefined; k >= 0; k--) {
    if (out[k] !== undefined) next = out[k]
    else out[k] = next ?? null
  }
  return out
}

/**
 * Wrap our final pass. `finalBytes` its bytes; `plans` page (1-based) -> { facts (remove.ts alignOf's of PDF.js's list of the
 * page), shows, paths } (planOf's), a page with none left unwrapped; `PL` @cantoo/pdf-lib's exports; `deflate` (bytes -> bytes, deterministic) and
 * `inflate` (bytes, limit -> bytes) as the remover takes them. Returns { bytes (finalBytes and the section), xref, sha256,
 * pages: Map p -> { ok, why?, groups, sequences, split, merged } (a page not ok or merged makes each unit on it `page` or, with a
 * placeholder, `bounds`: the caller's), groups (in the document), stats } or { refused (a WRAP_WHYS code), why }. With
 * `compose` false (the prepare's back half, wrap.ts, which keeps the add-on alone), the section is given as it is, `section` in
 * place of `bytes` and no `sha256`: finalBytes and the section are never composed, nor the whole hashed, which held two more
 * copies of finalBytes at the wrap's end (33.5 MiB on 2609.19644v1, the digest's job holding the composed one).
 * Never throws but a failed allocation
 */
export async function wrapOf(
  finalBytes: Uint8Array,
  plans: Map<number, WrapPlan>,
  o: WrapOptions & { compose: false },
): Promise<WrapSection | WrapRefusal>
export async function wrapOf(
  finalBytes: Uint8Array,
  plans: Map<number, WrapPlan>,
  o: WrapOptions & { compose?: true },
): Promise<Wrap | WrapRefusal>
export async function wrapOf(
  finalBytes: Uint8Array,
  plans: Map<number, WrapPlan>,
  {
    PL,
    deflate,
    inflate,
    groupsPage = GROUPS_PAGE,
    sequencesPage = SEQUENCES_PAGE,
    groupsDoc = GROUPS_DOC,
    compose = true,
  }: WrapOptions,
): Promise<Wrap | WrapSection | WrapRefusal> {
  // (the written bytes are read back by `inflate`: without one no page could be proved, so none is asked for)
  if (typeof deflate !== 'function' || typeof inflate !== 'function')
    throw new TypeError('deflate, inflate: functions of bytes (inflate(bytes, limit))')
  let R: Remover
  try {
    R = await openRemover(finalBytes, { PL, inflate })
  } catch (e) {
    if (isMemoryError(e)) throw e
    return { refused: 'wrap-parse', why: String(at(e, 'message') ?? e).slice(0, 300) }
  }
  try {
    const { ctx, PDFName, PDFDict, PDFRef } = { ctx: R.ctx, ...PL }
    const out = new Map<number, WrapPage>()
    const docGroups = new Map<string, number>() // group -> object number
    let next = ctx.largestObjectNumber + 1
    const objects: SectionObject[] = []
    const lit = (v: PdfObject): string =>
      v instanceof PDFRef
        ? `${v.objectNumber} ${v.generationNumber} R`
        : v instanceof PDFDict
          ? `<<${v
              .entries()
              .map(([k, x]) => ` ${k.toString()} ${lit(x)}`)
              .join('')} >>`
          : v instanceof PL.PDFArray
            ? `[${v.asArray().map(lit).join(' ')}]`
            : v.toString()
    const order = [...plans.keys()].sort((a, b) => a - b)
    let docFull = false
    // (read once, for the first page that asks to write in a form; where a page's dictionary fails the reading, no form is written)
    let once: Set<PdfObject> | undefined
    const single = () => {
      if (!once) {
        // (none, should the reading fail)
        once = new Set()
        once = ledToOnce(R)
      }
      return once
    }
    // (the forms written, for the proof)
    const formsWritten: { ref: PdfRef; groups: Set<string> }[] = []
    for (const p of order) {
      const plan = plans.get(p)!
      if (docFull) {
        out.set(p, { ok: false, why: `past ${groupsDoc} groups in the document` })
        continue
      }
      // the page's wrap, its proof and its bytes read back: any failure of these but a failed allocation is the page's alone (its
      // units the original's), never the paper's
      // (the ladder: the page as planned; where that fails or passes a bound and the page holds a figure's group, the page
      // without its figures' groups (their units `bounds`: a figure never costs the page); then with its placeholders' and
      // labels' groups merged into the text's)
      const page = (): Attempt => {
        if (!planHasFigures(plan)) return attempt(false)
        let first: Attempt
        try {
          first = attempt(true)
        } catch (e) {
          if (isMemoryError(e)) throw e
          first = {
            made: {
              ok: false,
              why: `its wrap with its figures failed: ${String(at(e, 'message') ?? e).slice(0, 160)}`,
            },
          }
        }
        // (the page as it is wrapped without its figures, whatever came of it: a figure never costs the page)
        return first.made.ok ? first : attempt(false)
      }
      const attempt = (figures: boolean): Attempt => {
        const past = (m: Made) => m.ok && (m.groups.size > groupsPage || m.sequences > sequencesPage)
        let made = wrapPage(R, p, plan, { merge: false, figures, single })
        if (past(made)) {
          if (figures) return { made: { ok: false, why: 'past its bounds with its figures' } }
          made = wrapPage(R, p, plan, { merge: true, figures: false, single })
          if (made.ok && (made.groups.size > groupsPage || made.sequences > sequencesPage))
            made = {
              ok: false,
              why: `${made.groups.size} groups and ${made.sequences} sequences, past ${groupsPage} and ${sequencesPage}`,
            }
          else if (made.ok) made.merged = true
        }
        if (made.ok && [...made.groups].filter((g) => !docGroups.has(g)).length + docGroups.size > groupsDoc) {
          if (figures) return { made: { ok: false, why: `past ${groupsDoc} groups in the document with its figures` } }
          made = { ok: false, why: `past ${groupsDoc} groups in the document`, docFull: true }
        }
        // the page's own /Properties kept whole, ours beside them under names of our own; a page that already names one of ours
        // is not wrapped (never an entry of the page's dropped)
        const node = made.ok ? made.walk.node : null,
          res = node ? node.Resources() : null
        const own = res instanceof PDFDict ? R.look(res.get(PDFName.of('Properties'))) : undefined
        if (made.ok && namesOurs(R, res ?? undefined, [...made.groups]))
          made = { ok: false, why: 'its /Properties already name a group of ours' }
        // (b), (c): the page's stream proved before it is written, and the bytes written read back (deflate's output inflated)
        let data: Uint8Array | null = null
        if (made.ok) {
          const why = provePage(R, made) ?? made.forms.map((f) => proveForm(R, f)).find((w) => w) ?? null
          if (why) made = { ok: false, why: `its proof: ${why}` }
          else {
            const packed = (s: Uint8Array) => {
              const d = deflate(s)
              let back: Uint8Array | null = null
              try {
                back = inflate(d, s.length)
              } catch (e) {
                if (isMemoryError(e)) throw e
              }
              return back && equalBytes(back, s) ? d : null
            }
            data = packed(made.stream)
            for (const f of made.forms) f.data = data && packed(f.stream)
            if (!data || made.forms.some((f) => !f.data))
              made = { ok: false, why: 'its deflated stream does not inflate to the stream proved' }
          }
        }
        return { made, data, node, res, own }
      }
      let made: Made,
        data: Uint8Array | null | undefined = null,
        node: PdfPageLeaf | null | undefined = null,
        res: PdfDict | null | undefined = null,
        own: PdfObject | undefined
      // biome-ignore format: its block opened on another line, the formatter would write a semicolon before the assignment, an empty statement more
      try { ({ made, data, node, res, own } = page()) } catch (e) {
        if (isMemoryError(e)) throw e
        made = { ok: false, why: `its wrap failed: ${String(at(e, 'message') ?? e).slice(0, 200)}` }
      }
      R.release()
      if (made.docFull) docFull = true
      if (!made.ok) {
        out.set(p, { ok: false, why: made.why })
        continue
      }
      for (const g of [...made.groups].sort()) if (!docGroups.has(g)) docGroups.set(g, next++)
      // each form the page's groups were wrapped in, written again under its own number: its stream ours, its resources its
      // own with /Properties naming its groups (a form is written once in the document: no other page leads to it)
      for (const f of made.forms) {
        // (a form wrapped is an object of its own, a stream: wrapPage writes in no other)
        const fref = f.cont.ref as PdfRef,
          dict = (f.cont.st as PdfStream).dict
        const fres = R.look(dict.get(PDFName.of('Resources')))
        const fown = fres instanceof PDFDict ? R.look(fres.get(PDFName.of('Properties'))) : undefined
        const fEntries = fres instanceof PDFDict ? fres.entries().filter(([k]) => k.toString() !== '/Properties') : []
        const fprops = fown instanceof PDFDict ? fown.entries().map(([k, v]) => ` ${k.toString()} ${lit(v)}`) : []
        for (const g of [...f.groups].sort()) fprops.push(` /${propName(g)} ${docGroups.get(g)} 0 R`)
        // (but the stream's own entries, ISO 32000-1 §7.3.8.2, and the form's /Resources, §8.10.2)
        const dEnts = dict
          .entries()
          .filter(([k]) => !['/Length', '/Filter', '/DecodeParms', '/Resources'].includes(k.toString()))
          .map(([k, v]) => ` ${k.toString()} ${lit(v)}`)
        objects.push([
          fref.objectNumber,
          fref.generationNumber,
          concat([
            enc(
              `${fref.objectNumber} ${fref.generationNumber} obj\n<<${dEnts.join('')} /Resources <<${fEntries.map(([k, v]) => ` ${k.toString()} ${lit(v)}`).join('')} /Properties <<${fprops.join('')} >> >> /Filter /FlateDecode /Length ${(f.data as Uint8Array).length} >>\nstream\n`,
            ),
            f.data as Uint8Array,
            enc('\nendstream\nendobj\n'),
          ]),
        ])
        formsWritten.push({ ref: fref, groups: f.groups })
      }
      // the page's stream, its resources with our /Properties, its dict again under its number
      const sref = next++
      // (the page's stream deflated and read back: a page made ok has it)
      objects.push([
        sref,
        0,
        concat([
          enc(`${sref} 0 obj\n<< /Filter /FlateDecode /Length ${(data as Uint8Array).length} >>\nstream\n`),
          data as Uint8Array,
          enc('\nendstream\nendobj\n'),
        ]),
      ])
      const pageRef = R.doc.getPages()[p - 1]!.ref
      const resEntries = res instanceof PDFDict ? res.entries().filter(([k]) => k.toString() !== '/Properties') : []
      const props = own instanceof PDFDict ? own.entries().map(([k, v]) => ` ${k.toString()} ${lit(v)}`) : []
      for (const g of [...made.groups].sort()) props.push(` /${propName(g)} ${docGroups.get(g)} 0 R`)
      const resText = `<<${resEntries.map(([k, v]) => ` ${k.toString()} ${lit(v)}`).join('')} /Properties <<${props.join('')} >> >>`
      const ents = (node as PdfPageLeaf)
        .entries()
        .filter(([k]) => k.toString() !== '/Contents' && k.toString() !== '/Resources')
        .map(([k, v]) => ` ${k.toString()} ${lit(v)}`)
      objects.push([
        pageRef.objectNumber,
        pageRef.generationNumber,
        enc(
          `${pageRef.objectNumber} ${pageRef.generationNumber} obj\n<<${ents.join('')} /Resources ${resText} /Contents ${sref} 0 R >>\nendobj\n`,
        ),
      ])
      out.set(p, {
        ok: true,
        groups: made.groups.size,
        sequences: made.sequences,
        split: made.split,
        merged: !!made.merged,
        names: made.groups,
        figureWhy: made.figureWhy,
        forms: made.forms.length,
      })
    }
    // the groups, and the catalog again with /OCProperties: ours appended to a foreign one's and listed ON
    const refs: string[] = []
    for (const [g, n] of [...docGroups].sort((a, b) => a[1] - b[1])) {
      objects.push([n, 0, enc(`${n} 0 obj\n<< /Type /OCG /Name (${ocgName(g)}) >>\nendobj\n`)])
      refs.push(`${n} 0 R`)
    }
    const T = ctx.trailerInfo,
      rootRef = T.Root,
      cat = ctx.lookup(rootRef)
    if (refs.length) {
      // (the catalog: the dictionary the remover's getPages read the pages through, pdf-lib's doc.catalog, the same lookup)
      const old = R.look((cat as PdfDict).get(PDFName.of('OCProperties')))
      let oc: string
      if (old instanceof PDFDict) {
        const arr = (v: PdfObject | undefined) => {
          const a = R.look(v)
          return a instanceof PL.PDFArray ? a.asArray().map(lit) : []
        }
        const D = R.look(old.get(PDFName.of('D')))
        const dEnts =
          D instanceof PDFDict
            ? D.entries()
                .filter(([k]) => k.toString() !== '/ON')
                .map(([k, v]) => ` ${k.toString()} ${lit(v)}`)
            : []
        const on = D instanceof PDFDict ? arr(D.get(PDFName.of('ON'))) : []
        const oEnts = old
          .entries()
          .filter(([k]) => k.toString() !== '/OCGs' && k.toString() !== '/D')
          .map(([k, v]) => ` ${k.toString()} ${lit(v)}`)
        oc = `<< /OCGs [${[...arr(old.get(PDFName.of('OCGs'))), ...refs].join(' ')}] /D <<${dEnts.join('')} /ON [${[...on, ...refs].join(' ')}] >>${oEnts.join('')} >>`
      } else oc = `<< /OCGs [${refs.join(' ')}] /D << /BaseState /ON /ON [${refs.join(' ')}] /Order [] >> >>`
      const cEnts = (cat as PdfDict)
        .entries()
        .filter(([k]) => k.toString() !== '/OCProperties')
        .map(([k, v]) => ` ${k.toString()} ${lit(v)}`)
      // (the catalog's number and generation, a ref's; a catalog written in the trailer itself has none: its section then names
      // none, and the proof refuses it, as when they were read off it as undefined)
      const rootN = rootRef instanceof PDFRef ? rootRef.objectNumber : Number.NaN,
        rootG = rootRef instanceof PDFRef ? rootRef.generationNumber : Number.NaN
      objects.push([rootN, rootG, enc(`${rootN} ${rootG} obj\n<<${cEnts.join('')} /OCProperties ${oc} >>\nendobj\n`)])
    }
    const wrapped = [...out.values()].filter((x) => x.ok)
    const stats = {
      wrapped: wrapped.length,
      refusedPages: [...out.values()].filter((x) => !x.ok).length,
      split: wrapped.reduce((n, x) => n + (x.split as number), 0),
      groups: docGroups.size,
    }
    if (!wrapped.length) {
      if (!compose)
        return {
          section: new Uint8Array(0),
          xref: startxrefOf(finalBytes),
          pages: out,
          groups: docGroups,
          stats,
          unwrapped: true,
        }
      return {
        bytes: finalBytes,
        xref: startxrefOf(finalBytes),
        sha256: await sha256Of(finalBytes),
        pages: out,
        groups: docGroups,
        stats,
        unwrapped: true,
      }
    }
    const prev = startxrefOf(finalBytes)
    if (prev === null) return { refused: 'wrap-parse', why: 'our final pass names no startxref' }
    const kind = /^\s*xref/.test(td.decode(finalBytes.subarray(prev, prev + 16))) ? 'table' : 'stream'
    const section = appendSection({
      end: finalBytes.length,
      objects,
      kind,
      prev,
      size: next,
      trailer: { root: (T.Root as PdfObject).toString(), info: T.Info?.toString(), id: T.ID?.toString() },
    })
    const proof = proveWrap(finalBytes, section.bytes, { out, PL, groups: docGroups, forms: formsWritten })
    if (proof) return { refused: 'wrap-proof', why: proof }
    if (!compose)
      return {
        section: section.bytes,
        xref: section.xref,
        pages: out,
        groups: docGroups,
        stats,
        forms: formsWritten.length,
      }
    const bytes = concat([finalBytes, section.bytes])
    return {
      bytes,
      xref: section.xref,
      sha256: await sha256Of(bytes),
      pages: out,
      groups: docGroups,
      stats,
      forms: formsWritten.length,
    }
  } catch (e) {
    if (isMemoryError(e)) throw e
    return { refused: 'wrap-parse', why: String(at(e, 'message') ?? e).slice(0, 300) }
  }
}

async function sha256Of(bytes: Uint8Array): Promise<string> {
  // (Web Crypto read off the global object: the engine's lib declares none, and a global declaration of it would clash with the
  // DOM lib in a host's program; the global read as an object, so that under that lib too the read is the lib's `any`, received
  // here as the one method it calls, not DOM's Crypto, whose digest takes no view of a buffer that may be shared)
  const crypto: { subtle: { digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer> } } = Reflect.get(
    globalThis as object,
    'crypto',
  )
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  let s = ''
  for (let i = 0; i < d.length; i++) s += HEX[d[i]!]
  return s
}

/** a page's read budget: its decoded bytes and its operators' heap so far (WRAP_DECODED_PAGE, WRAP_HELD_PAGE) */
const pageBudget = (): Budget => ({ bytes: 0, held: 0 })
/** a content stream's bytes and every operator of it, within the page's budget: { bytes, ops } or { why } */
function readPiece(
  R: Remover,
  piece: Piece,
  budget: Budget,
): { bytes: Uint8Array; ops: LexOps; why?: undefined } | { why: typeof BOUND_WHY; bytes?: undefined; ops?: undefined } {
  try {
    const bytes = piece.st ? R.decode(piece.st, WRAP_DECODED_PAGE - budget.bytes) : new Uint8Array(0)
    budget.bytes += bytes.length
    if (budget.bytes > WRAP_DECODED_PAGE) return { why: BOUND_WHY }
    const ops = lex(bytes, WRAP_HELD_PAGE - budget.held)
    budget.held += ops.bytes
    return { bytes, ops }
  } catch (e) {
    if (e instanceof DecodeLimit || e instanceof LexLimit) return { why: BOUND_WHY }
    throw e
  }
}
/** our stream lexed within the budget, or null past it */
function lexWithin(bytes: Uint8Array, budget: Budget): LexOps | null {
  // biome-ignore lint/suspicious/noAssignInExpressions: counted where it is tested, as written (its typing changed no code)
  if ((budget.bytes += bytes.length) > WRAP_DECODED_PAGE) return null
  try {
    const ops = lex(bytes, WRAP_HELD_PAGE - budget.held)
    budget.held += ops.bytes
    return ops
  } catch (e) {
    if (e instanceof LexLimit) return null
    throw e
  }
}

/** a figure's group (locate/figure-text.ts figureGroup): `f<k>`; and the text's group a placeholder's or a label's folds into
 *  on a page past its bounds (`u<id>.p`, `u<id>.l` -> `u<id>`). The default naming: a plan that names its groups otherwise
 *  states both (`isFigure`, `textOf`: the back half's `<ord>.<page>.<t|e|l>`, packages/engine/src/wrap/wrap.ts) */
const isFigure = (g: string | null | undefined) => typeof g === 'string' && g.startsWith('f')
const isFigureToday = isFigure
const textOf = (g: string) => g.replace(/\.[pl]$/, '')
/** whether a page's plan holds a figure's group, and which (wrapOf's ladder) */
const planHasFigures = (plan: WrapPlan) => figureGroupsOf(plan).size > 0
function figureGroupsOf(plan: WrapPlan): Set<string> {
  if (plan.figureGroups) return plan.figureGroups
  const out = new Set<string>()
  const fig = plan.isFigure ?? isFigure
  for (const row of plan.shows.values()) for (const g of row) if (fig(g)) out.add(g as string)
  plan.figureGroups = out
  return out
}

/** whether resources already name one of these groups among their /Properties */
function namesOurs(R: Remover, res: PdfObject | undefined, groups: (string | null | undefined)[]): boolean {
  const own = R.get(res, 'Properties')
  // (by the entries the writer keeps, one of no value among them)
  const names = own instanceof R.PL.PDFDict ? own.entries().map(([k]) => k.toString()) : []
  return groups.some((g) => g && names.includes(`/${propName(g)}`))
}

/**
 * The objects one way alone leads to, of every way there is from a page: its contents, what its resources name (a pattern's cell, a
 * soft mask's group, a Type 3 font's glyphs, a form's own) and its annotations' appearances, at any depth. The reader turns a
 * page's groups off in the whole document (its compose/groups.ts), so a group may be written only in a stream one place runs: in
 * any other it would hide ink somewhere else too, with no translation there to stand for it
 */
function ledToOnce(R: Remover): Set<PdfObject> {
  const { PDFArray, PDFDict, PDFStream } = R.PL
  const once = new Set<PdfObject>(),
    more = new Set<PdfObject>()
  for (const { node } of R.doc.getPages()) {
    const annots = R.get(node, 'Annots')
    const left = annots instanceof PDFArray ? annots.asArray().map((a) => R.get(R.look(a), 'AP')) : []
    left.push(node.Resources(), R.get(node, 'Contents'))
    while (left.length) {
      const x = R.look(left.pop())
      const held = x instanceof PDFStream ? x.dict : x
      if (!x || !(held instanceof PDFDict || held instanceof PDFArray)) continue
      // (led to twice before: what it holds is counted already)
      if (more.has(x)) continue
      if (once.delete(x)) more.add(x)
      else once.add(x)
      for (const v of held instanceof PDFDict ? held.entries().map((e) => e[1]) : held.asArray()) left.push(v)
    }
  }
  return once
}

/**
 * One page wrapped (or why not): its walk aligned with PDF.js's facts, each event's group, the page's own operators lexed
 * whole and the runs written. `merge` folds the placeholders' and labels' groups into the text's (the bounds' ladder);
 * `figures` false leaves every figure's group out (its ink the page's). A form all of one unit's ink is wrapped at its Do; a run
 * in any other is wrapped in the form's own stream, written again (`forms`), where that form is an object of its own with resources
 * of its own, painted at one place of the document (one Do on the page, and no second way to it: `single`, ledToOnce). Where
 * it is not, the page is not wrapped, but for a figure's run: its group is left out, its unit the original's (`figureWhy`: group ->
 * 'shared' | 'unicode' | 'bounds'), as where its font gives no Unicode a reader can trust (remove.ts unicodeOf)
 */
function wrapPage(
  R: Remover,
  p: number,
  plan: WrapPlan,
  { merge, figures, single }: { merge: boolean; figures: boolean; single: () => Set<PdfObject> },
): Made {
  const budget = pageBudget()
  const al = R.alignPage(p - 1, plan.facts)
  if (!al.ok) return { ok: false, why: al.why.slice(0, 3).join('; ') }
  const figureWhy = new Map<string, string>()
  const drop = new Set<string | null | undefined>()
  const isFigure = plan.isFigure ?? isFigureToday,
    textOfPlan = plan.textOf ?? textOf
  const fold = (g: string | null | undefined) =>
    g === null || g === undefined ? g : drop.has(g) || (!figures && isFigure(g)) ? null : !merge ? g : textOfPlan(g)
  const walk = al.walk,
    pc = walk.pc
  const showN = new Map(al.shows.map((e, n) => [e, n])),
    paintM = new Map((al.paints ?? []).map((e, m) => [e, m])),
    imageJ = new Map((al.images ?? []).map((e, j) => [e, j])),
    shadingJ = new Map((al.shadings ?? []).map((e, j) => [e, j]))
  if (!al.paints && plan.paths.size) return { ok: false, why: 'its painted paths do not align' }
  if (!al.images && plan.images?.size) return { ok: false, why: 'its images do not align' }
  if (!al.shadings && plan.shadings?.size) return { ok: false, why: 'its shadings do not align' }
  const top = (cont: Container) => {
    let c = cont
    while (c.parent && c.parent !== pc) c = c.parent
    return c
  }
  const formOf = new Map<Container, WalkEvent>() // a form container directly under the page -> its Do event
  for (const e of walk.events) if (e.kind === 'form' && e.cont === pc) formOf.set(e.child, e)
  // (each event's groups as planned: a show's by its codes, a paint's)
  const raw = new Map<WalkEvent, (string | null | undefined)[]>()
  for (const e of walk.events) {
    if (e.kind === 'show') raw.set(e, codeGroups(plan.shows.get(showN.get(e)!), e.codes.length))
    // (a paint or an image the reading does not number (its paths or images not aligned, where the plan names none of them) has
    // no group, as a lookup of no number gave none)
    else if (e.kind === 'paint') {
      const m = paintM.get(e)
      raw.set(e, [(m === undefined ? undefined : plan.paths.get(m)) ?? null])
    } else if (e.kind === 'image') {
      const j = (e.sh ? shadingJ : imageJ).get(e)
      raw.set(e, [(j === undefined ? undefined : (e.sh ? plan.shadings : plan.images)?.get(j)) ?? null])
    }
  }
  // whether these groups may be written in a form's own stream
  const writable = (cont: Container, gs: (string | null | undefined)[]) => {
    for (let c: Container | null = cont; c && c !== pc; c = c.parent) {
      const form = c.st as PdfObject
      if (!c.ref || !c.ownRes || walk.uses.get(form) !== 1 || !single().has(form)) return false
    }
    return cont === pc || !namesOurs(R, cont.res, gs)
  }
  // a figure's groups: kept where its show and its form can carry them, else dropped (its unit the original's)
  if (figures) {
    for (const [e, gs] of raw) {
      // (figure groups are groups' names: isFigure holds of a name alone)
      const fg = gs.filter(isFigure) as string[]
      if (!fg.length) continue
      let why: string | null = null
      if (e.kind === 'show' && e.state.font?.unicode === false) why = 'unicode'
      else if (!writable(e.cont, gs)) why = 'shared'
      if (why)
        for (const g of fg) {
          drop.add(g)
          if (!figureWhy.has(g)) figureWhy.set(g, why)
        }
    }
  }
  // each event's groups now; a form's Do takes the group of everything in it where that is one unit's, else each run in it is
  // wrapped where it is shown, in the form's own stream
  const groupsOf = new Map<WalkEvent, (string | null | undefined)[]>()
  const inForm = new Map<WalkEvent, [WalkEvent, (string | null | undefined)[]][]>() // Do event -> what it paints
  for (const [e, gs0] of raw) {
    const gs = gs0.map(fold)
    if (e.cont === pc) {
      groupsOf.set(e, gs)
      continue
    }
    const d = formOf.get(top(e.cont))
    if (!d) continue
    // (a path the reading gives no box paints nothing anyone sees: no one's ink, nothing the form's owner must share; a logo
    // cut by \includegraphics' trim and clip paints every path of its file, its clip showing a few)
    if (e.kind === 'paint' && plan.painted) {
      const m = paintM.get(e)
      if (m !== undefined && !plan.painted.has(m)) continue
    }
    // (nor does text shown in a mode that paints none, the glyphs of a clip among it)
    if (e.kind === 'show' && (e.state.Tr & 3) === 3) continue
    ;(inForm.get(d) ?? inForm.set(d, []).get(d)!).push([e, gs])
  }
  for (const [d, held] of inForm) {
    const one = held.find(([, gs]) => gs.length)?.[1][0]
    if (!isFigure(one) && held.every(([, gs]) => gs.every((g) => g === one))) groupsOf.set(d, [one])
    else
      for (const [e, gs] of held) {
        if (!gs.some((g) => g)) continue
        if (gs.some((g) => g && !isFigure(g)) && !writable(e.cont, gs)) return { ok: false, why: 'a form partly owned' }
        groupsOf.set(e, gs)
      }
  }
  // each container's operators, whole, piece by piece (the page's pieces, a form's one stream), and where each walked event is
  // among them: the page always, a form where a run of its own is wrapped
  const groups = new Set<string>()
  let sequences = 0,
    split = 0
  const pieces: Uint8Array[] = [],
    forms: WrappedForm[] = []
  const edited = new Set([pc])
  for (const e of groupsOf.keys()) if (e.cont !== pc) edited.add(e.cont)
  for (const cont of walk.containers) {
    if (!edited.has(cont)) continue
    const outPieces: Uint8Array[] = [],
      contGroups = new Set<string>()
    for (let pi = 0; pi < cont.pieces.length; pi++) {
      const read = readPiece(R, cont.pieces[pi]!, budget)
      if (read.why) return { ok: false, why: read.why }
      const { bytes, ops } = read
      const byEnd = new Map(ops.map((o, i) => [o.e, i]))
      const role: (Role | null)[] = new Array(ops.length).fill(null) // { g, s, e, text? } for an owned operator (or a split's text)
      for (const [e, gs] of groupsOf) {
        if (e.cont !== cont || e.pi !== pi) continue
        const wo = cont.ops[pi]![e.oi]!,
          i = byEnd.get(wo.e)
        if (i === undefined) return { ok: false, why: 'an operator the walk read and the lexer did not' }
        const owned = gs.filter((g) => g !== null && g !== undefined)
        if (!owned.length) continue
        const uniform = gs.every((g) => g === gs[0])
        if (e.kind === 'show') {
          if (e.state.Tr >= 4) return { ok: false, why: 'an owned run in a clipping text mode' }
          // (an owned run's group: gs holds one owned and is uniform)
          if (uniform) {
            role[i] = { g: gs[0] as string, s: ops[i]!.s, e: ops[i]!.e }
            continue
          }
          const f = e.state.font
          if (f.vertical) return { ok: false, why: 'a split in a vertical font' }
          if (f.type3 && !f.width) return { ok: false, why: 'a split in a Type 3 font without widths' }
          const text = splitText(ops[i]!, e, gs)
          role[i] = { split: true, s: ops[i]!.s, e: ops[i]!.e, text: text.text }
          for (const g of text.groups) {
            groups.add(g)
            contGroups.add(g)
          }
          sequences += text.sequences
          split++
        } else if (e.kind === 'paint') {
          let j = i
          while (j > 0 && PATH.has(ops[j - 1]!.op)) j--
          // (a paint's one group, owned)
          role[i] = { g: gs[0] as string, s: ops[j]!.s, e: ops[i]!.e }
          for (let k = j; k < i; k++) role[k] = { inside: true }
        } else role[i] = { g: gs[0] as string, s: ops[i]!.s, e: ops[i]!.e }
      }
      // the runs: one group's operators with state alone between them
      const edits: Edit[] = []
      let run: { g: string; end: number } | null = null
      const close = () => {
        if (run) {
          edits.push({ s: run.end, e: run.end, text: ' EMC ', o: 0 })
          groups.add(run.g)
          contGroups.add(run.g)
          sequences++
          run = null
        }
      }
      for (let i = 0; i < ops.length; i++) {
        const r = role[i]
        if (r?.inside) continue
        if (r?.split) {
          close()
          edits.push({ s: r.s, e: r.e, text: r.text, o: 1 })
          continue
        }
        if (r?.g) {
          if (run && run.g !== r.g) close()
          if (!run) {
            run = { g: r.g, end: r.e }
            edits.push({ s: r.s, e: r.s, text: ` /OC /${propName(r.g)} BDC `, o: 2 })
          }
          run.end = r.e
          continue
        }
        if (!NEUTRAL.has(ops[i]!.op)) close()
      }
      close()
      outPieces.push(applyInserts(bytes, edits))
    }
    if (cont === pc) pieces.push(...outPieces)
    else if (contGroups.size) forms.push({ key: cont.key, cont, groups: contGroups, stream: outPieces[0]! })
  }
  // (a figure whose group no run of it carries, dropped or not reached, is the original's)
  for (const g of figureGroupsOf(plan))
    if (!groups.has(g) && !figureWhy.has(g)) figureWhy.set(g, figures ? 'shared' : 'bounds')
  return {
    ok: true,
    walk,
    groups,
    sequences,
    split,
    forms,
    figureWhy,
    stream: concat(pieces.flatMap((b, i) => (i ? [enc('\n'), b] : [b]))),
  }
}

/** a show two groups share, as its chunks: each chunk its own TJ (a number with the chunk before it), an owned chunk wrapped */
function splitText(o: LexOp, e: ShowEvent, gs: (string | null | undefined)[]) {
  const arr = o.op === 'TJ' ? o.args[0] : [o.args[o.op === '"' ? 2 : 0]]
  const prefix = o.op === "'" ? 'T* ' : o.op === '"' ? `${fmtOf(o.args[0])} Tw ${fmtOf(o.args[1])} Tc T* ` : ''
  const items: Item[] = []
  let ci = 0
  ;(Array.isArray(arr) ? arr : []).forEach((el, ei) => {
    if (typeof el === 'number') {
      items.push({ num: el })
      return
    }
    if (!(typeof el === 'object' && el !== null && !Array.isArray(el) && el.t === 'str')) return
    while (ci < e.codes.length && e.codes[ci]!.ei === ei) {
      const c = e.codes[ci]!
      items.push({ g: gs[ci], b: el.b.subarray(c.cs, c.ce) })
      ci++
    }
  })
  const chunks: { g: string | null | undefined; items: Item[] }[] = []
  for (const it of items) {
    const g = it.num !== undefined ? (chunks.length ? chunks.at(-1)!.g : null) : it.g
    if (!chunks.length || chunks.at(-1)!.g !== g) chunks.push({ g, items: [] })
    chunks.at(-1)!.items.push(it)
  }
  const body = (c: { items: Item[] }) => {
    const out: ({ num: number; parts?: undefined } | { parts: Uint8Array[]; num?: undefined })[] = []
    for (const it of c.items) {
      const l = out.at(-1)
      if (it.num !== undefined) {
        if (l && l.num !== undefined) l.num += it.num
        else out.push({ num: it.num })
      } else if (l?.parts) l.parts.push(it.b)
      else out.push({ parts: [it.b] })
    }
    return `[${out.map((x) => (x.parts ? hex(concat(x.parts)) : fmt(x.num))).join(' ')}] TJ`
  }
  const used = new Set<string>()
  let sequences = 0
  const text = ` ${prefix}${chunks
    .map((c) => {
      if (!c.g) return body(c)
      used.add(c.g)
      sequences++
      return `/OC /${propName(c.g)} BDC ${body(c)} EMC`
    })
    .join(' ')} `
  return { text, groups: used, sequences }
}

/** a stream's bytes with insertions and replacements made: by place, an EMC before a BDC at one place */
function applyInserts(bytes: Uint8Array, list: Edit[]) {
  list.sort((a, b) => a.s - b.s || a.o - b.o || a.e - b.e)
  const parts: Uint8Array[] = []
  let at = 0
  for (const x of list) {
    if (x.s < at) throw new Error('overlapping edits')
    parts.push(bytes.subarray(at, x.s), enc(x.text))
    at = x.e
  }
  parts.push(bytes.subarray(at))
  return concat(parts)
}

/**
 * The wrap's proof (§2.5 (a)–(c)): `why` it fails, or null. (a) the section read back over our bytes (deltaSection: each entry
 * at its `n g obj`, /Prev our startxref, the startxref the section's); (b) each wrapped page's stream lexed again: our BDCs each
 * named by the page's groups and closed by an EMC at the same q depth, text-object state and depth of marked content, none in
 * a TJ; (c) its operators, ours taken out and each split show's chunks joined, the unwrapped page's: the same operators and
 * operands, the shows' codes and numbers (adjacent numbers summed, zeros dropped) in order
 */
function proveWrap(
  finalBytes: Uint8Array,
  sectionBytes: Uint8Array,
  {
    out,
    PL,
    groups,
    forms = [],
  }: {
    out: Map<number, WrapPage>
    PL: PdfLib
    groups: Map<string, number>
    forms?: { ref: PdfRef; groups: Set<string> }[]
  },
): string | null {
  // (the final pass's startxref: the remover opened it, and appendSection was given it, a number, before this proof)
  const sect = deltaSection(sectionBytes, { bytes: finalBytes.length, xref: startxrefOf(finalBytes) as number })
  if (sect.why) return `the section: ${sect.why}`
  return graphWhy(finalBytes, concat([finalBytes, sectionBytes]), { PL, out, groups, forms })
}

/**
 * (b), (c) of one page, on the stream about to be written, within the page's bounds (`why`, or null): every BDC of ours named by
 * the page's groups and closed by an EMC at the same q depth and text state (the page's own marked content need not balance:
 * our runs close at every BDC, BMC and EMC of its, so they lie in none), none left open; its operators, ours taken out and each
 * split show's chunks joined, the unwrapped page's
 */
function provePage(R: Remover, made: Made & { ok: true }): string | null {
  const budget = pageBudget()
  const mine = lexWithin(made.stream, budget)
  if (!mine) return BOUND_WHY
  const ours = flatOf(mine, made.groups)
  if (ours.why) return ours.why
  // (the unwrapped page read again under a budget of its own: each read of a page within the documented bounds. Its pieces are
  // the wrap's walk's list, its /Contents' streams as the object layer holds them, which a walk again would find the same; every
  // piece's bytes are decoded and lexed here again, as a form's are by proveForm)
  const theirsBudget = pageBudget()
  const theirs: LexOp[] = []
  for (const piece of made.walk.pc.pieces) {
    const read = readPiece(R, piece, theirsBudget)
    if (read.why) return read.why
    for (const o of read.ops) theirs.push(o)
  }
  // (its operators: flatOf gives them, or a why, never empty, returned above)
  return sameOps(theirs, ours.flat as LexOp[])
}

/** (b), (c) of a form a page's groups were wrapped in, as of a page: its new stream's groups each its own /Properties' and
 *  balanced at its depth and text state, its operators, ours taken out, the form's own (`why`, or null) */
function proveForm(R: Remover, f: WrappedForm): string | null {
  const mine = lexWithin(f.stream, pageBudget())
  if (!mine) return BOUND_WHY
  const ours = flatOf(mine, f.groups)
  if (ours.why) return `a form's ${ours.why}`
  const read = readPiece(R, f.cont.pieces[0]!, pageBudget())
  if (read.why) return read.why
  const why = sameOps(read.ops, ours.flat as LexOp[])
  return why ? `a form's ${why}` : null
}

/** a stream's operators with ours taken out (`flat`), where every BDC of ours names one of `groups` and is closed by an EMC at
 *  its q depth and text state, none inside another, none left open and none over q, Q, BT, ET or an inline image; else `why` */
function flatOf(
  mine: LexOp[],
  groups: Set<string>,
): { flat: LexOp[]; why?: undefined } | { why: string; flat?: undefined } {
  const stack: { ours: boolean; q: number; bt: boolean }[] = []
  let q = 0,
    bt = false,
    open = 0
  const flat: LexOp[] = []
  for (const o of mine) {
    if (o.op === 'q') q++
    else if (o.op === 'Q') q--
    else if (o.op === 'BT') bt = true
    else if (o.op === 'ET') bt = false
    // (a BDC of ours: /OC and a name of ours, read by kind (an operand of any other kind names none))
    const name = o.op === 'BDC' && vOf(o.args[0]) === 'OC' ? vOf(o.args[1]) : undefined
    if (typeof name === 'string' && /^axt/.test(name)) {
      const g = name.slice(3)
      if (!groups.has(g)) return { why: `a group not in its /Properties (${g})` }
      if (stack.at(-1)?.ours) return { why: 'a group of ours inside another' }
      stack.push({ ours: true, q, bt })
      open++
      continue
    }
    if (o.op === 'BDC' || o.op === 'BMC') {
      stack.push({ ours: false, q, bt })
      flat.push(o)
      continue
    }
    if (o.op === 'EMC') {
      if (stack.at(-1)?.ours) {
        const top = stack.pop()!
        open--
        if (top.q !== q || top.bt !== bt) return { why: 'a group closed at another depth or text state' }
        continue
      }
      stack.pop()
      flat.push(o)
      continue
    }
    // (an inline image, BI … EI, is one whole operator that changes no state: it may lie inside a group of ours, as wrapPage
    // wraps it, an image event, as it wraps a Do. The dvips + Ghostscript chain paints every TeX rule as one, an image mask:
    // 2 papers of the corpus, every proof held with it)
    if (open && (o.op === 'q' || o.op === 'Q' || o.op === 'BT' || o.op === 'ET'))
      return { why: `a group of ours over ${o.op}` }
    flat.push(o)
  }
  if (open) return { why: 'a group left open' }
  return { flat }
}

/**
 * (d) The wrapped document read again by the object layer as PDF.js reads it (xref.ts), against our pass: the catalog ours
 * but its /OCProperties, which lists every group of ours and holds each in its default /ON; each page our pass's object, its
 * dict ours but /Contents and /Resources, its resources ours but /Properties, which names each of the page's groups by its
 * resource name and an OCG of its name; every page not wrapped ours whole. `why`, or null
 */
function graphWhy(
  finalBytes: Uint8Array,
  bytes: Uint8Array,
  {
    PL,
    out,
    groups,
    forms = [],
  }: {
    PL: PdfLib
    out: Map<number, WrapPage>
    groups: Map<string, number>
    forms?: { ref: PdfRef; groups: Set<string> }[]
  },
): string | null {
  const { PDFDict, PDFArray, PDFRef, PDFName, PDFRawStream } = PL
  const bound = { PL, objectsMax: DELTA_OBJECTS_MAX, decodedMax: 48 * 2 ** 20 }
  const F = openObjects(finalBytes, bound),
    X = openObjects(bytes, bound)
  const look = (D: PdfObjects, v: PdfObject | undefined) => (v instanceof PDFRef ? D.lookup(v) : v)
  const text = (v: PdfObject | undefined) =>
    v === undefined ? 'none' : v instanceof PDFRef ? `${v.objectNumber} ${v.generationNumber} R` : v.toString()
  const sameBut = (a: PdfObject | undefined, b: PdfObject | undefined, but: string[]) => {
    if (!(a instanceof PDFDict) || !(b instanceof PDFDict)) return false
    const ka = a.entries().filter(([k]) => !but.includes(k.asString())),
      kb = b.entries().filter(([k]) => !but.includes(k.asString()))
    return ka.length === kb.length && ka.every(([k, v]) => text(b.get(k)) === text(v))
  }
  const refs = (v: PdfObject | undefined) => (v instanceof PDFArray ? v.asArray().map(text) : [])
  const fc = look(F, F.trailer.root),
    xc = look(X, X.trailer.root)
  if (text(X.trailer.root) !== text(F.trailer.root) || !sameBut(xc, fc, ['/OCProperties']))
    return 'the catalog is not ours but for /OCProperties'
  // (a dictionary: sameBut has just held it one)
  const oc = look(X, (xc as PdfDict).get(PDFName.of('OCProperties'))),
    ocgs = new Set(refs(look(X, oc?.get?.(PDFName.of('OCGs'))))),
    on = new Set(refs(look(X, look(X, oc?.get?.(PDFName.of('D')))?.get?.(PDFName.of('ON')))))
  for (const [g, n] of groups)
    if (!ocgs.has(`${n} 0 R`) || !on.has(`${n} 0 R`)) return `the group ${g} is not in /OCProperties, or not ON`
  const fp = F.pages(),
    xp = X.pages()
  if (fp.length !== xp.length) return 'another page count'
  for (let p = 1; p <= fp.length; p++) {
    const a = fp[p - 1]!,
      b = xp[p - 1]!,
      x = out.get(p)
    if (text(a.ref) !== text(b.ref)) return `page ${p} is another object`
    if (!x?.ok) {
      if (!sameBut(b.node, a.node, [])) return `page ${p}, not wrapped, is not ours`
      continue
    }
    if (!sameBut(b.node, a.node, ['/Contents', '/Resources']))
      return `page ${p}'s dict is not ours but for its contents and resources`
    const ra = look(F, a.inherited.Resources),
      rb = look(X, b.node.get(PDFName.of('Resources')))
    if (!sameBut(rb, ra, ['/Properties'])) return `page ${p}'s resources are not ours but for /Properties`
    // (a dictionary: sameBut has just held it one)
    const props = look(X, (rb as PdfDict).get(PDFName.of('Properties'))),
      theirs = look(F, ra?.get?.(PDFName.of('Properties')))
    // (the page's own entries every one kept as it was, ours beside them and nothing else)
    const mine = new Set([...(x.names as Set<string>)].map((g) => `/${propName(g)}`))
    const kept = theirs instanceof PDFDict ? theirs.entries() : []
    if (!(props instanceof PDFDict) || props.entries().length !== kept.length + mine.size)
      return `page ${p}: its /Properties are not its own and ours`
    for (const [k, v] of kept)
      if (mine.has(k.toString()) || text(props.get(k)) !== text(v))
        return `page ${p}: its own /Properties entry ${k.toString()} is not kept`
    for (const g of x.names as Set<string>) {
      const r = props?.get?.(PDFName.of(propName(g))),
        o = look(X, r)
      if (
        !(r instanceof PDFRef) ||
        !(o instanceof PDFDict) ||
        o.get(PDFName.of('Type'))?.asString?.() !== '/OCG' ||
        o.get(PDFName.of('Name'))?.decodeText?.() !== ocgName(g) ||
        text(r) !== `${groups.get(g)} 0 R`
      )
        return `page ${p}: its /Properties do not name the group ${g}`
    }
  }
  // each form a page's runs were wrapped in: the same object, its dict ours but its stream's keys and /Resources, its resources
  // its own but /Properties, which holds its own entries and names each of its groups by an OCG of its name
  for (const { ref, groups: names } of forms) {
    const a = F.lookup(ref),
      b = X.lookup(ref)
    if (!(a instanceof PDFRawStream) || !(b instanceof PDFRawStream)) return `the form ${text(ref)} is not a stream`
    // (the stream's own entries, ISO 32000-1 §7.3.8.2: /Length, /Filter, /DecodeParms; and the form's /Resources, §8.10.2)
    if (!sameBut(b.dict, a.dict, ['/Length', '/Filter', '/DecodeParms', '/Resources']))
      return `the form ${text(ref)}'s dict is not ours but for its stream and resources`
    const ra = look(F, a.dict.get(PDFName.of('Resources'))),
      rb = look(X, b.dict.get(PDFName.of('Resources')))
    if (!sameBut(rb, ra, ['/Properties']))
      return `the form ${text(ref)}'s resources are not its own but for /Properties`
    // (a dictionary: sameBut has just held it one)
    const props = look(X, (rb as PdfDict).get(PDFName.of('Properties'))),
      theirs = look(F, ra?.get?.(PDFName.of('Properties')))
    const kept = theirs instanceof PDFDict ? theirs.entries() : []
    if (!(props instanceof PDFDict) || props.entries().length !== kept.length + names.size)
      return `the form ${text(ref)}: its /Properties are not its own and ours`
    for (const [k, v] of kept)
      if (text(props.get(k)) !== text(v))
        return `the form ${text(ref)}: its own /Properties entry ${k.toString()} is not kept`
    for (const g of names) {
      const r = props.get(PDFName.of(propName(g))),
        o = look(X, r)
      if (
        !(r instanceof PDFRef) ||
        !(o instanceof PDFDict) ||
        o.get(PDFName.of('Name'))?.decodeText?.() !== ocgName(g) ||
        text(r) !== `${groups.get(g)} 0 R`
      )
        return `the form ${text(ref)}: its /Properties do not name the group ${g}`
    }
  }
  return null
}

/** an operand's text for comparison (a string by its bytes, hex or not) */
const operand = (v: Operand | Operand[] | undefined): string => {
  // (a string, a name, a dictionary or a keyword told by its kind before its fields are read; an array by its items; anything
  // else as String gives it)
  if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
    if (v.t === 'str') return `s${hex(v.b)}`
    if (v.t === 'name') return `/${v.v}`
    if (v.t === 'dict') return `<<${v.v.map(operand).join(' ')}>>`
    if (v.t === 'kw') return v.v
  }
  return Array.isArray(v) ? `[${v.map(operand).join(' ')}]` : String(v)
}
/** a show's elements: its codes as one byte run between numbers, adjacent numbers summed, zeros dropped. What it draws: an empty
 *  string is none (it shows no glyph and moves nothing, and a split, which writes codes, writes none of it: 2610.20967v1 p2's
 *  figure shows open with one), and a number is read as a split writes it (`fmt`, six places: an adjustment halfway between two
 *  millionths, as 2610.21098v1's -0.5859375, is written -0.585938, which rounding it here to the nearest millionth up read as
 *  -0.585937) */
function elementsOf(o: { op: string; args: Operand[] }): string {
  const arr = o.op === 'TJ' ? o.args[0] : [o.args[o.op === '"' ? 2 : 0]]
  const out: (number | Uint8Array)[] = []
  for (const el of Array.isArray(arr) ? arr : []) {
    const l = out.at(-1)
    if (typeof el === 'number') {
      if (typeof l === 'number') out[out.length - 1] = l + el
      else out.push(el)
    } else if (typeof el === 'object' && el !== null && !Array.isArray(el) && el.t === 'str' && el.b.length) {
      if (l instanceof Uint8Array) out[out.length - 1] = concat([l, el.b])
      else out.push(el.b)
    }
  }
  return out
    .map((v) => (typeof v === 'number' ? `n${fmt(v)}` : `s${hex(v)}`))
    .filter((v) => v !== 'n0')
    .join(',')
}
function sameOps(a: LexOp[], b: LexOp[]): string | null {
  let j = 0
  for (let i = 0; i < a.length; i++) {
    const o = a[i]!
    if (SHOWS.has(o.op)) {
      // a split: its prefix's operators (T*, and " 's Tw and Tc) and then TJs whose elements join to the show's
      if (o.op === "'" || o.op === '"') {
        if (b[j]?.op === o.op && operand(b[j]!.args) === operand(o.args)) {
          j++
          continue
        }
        // (" sets the word and character spacing it is given before its T*: a split writes them as Tw and Tc, the same numbers)
        const want: [string, Operand | undefined][] =
          o.op === "'"
            ? [['T*', null]]
            : [
                ['Tw', o.args[0]],
                ['Tc', o.args[1]],
                ['T*', null],
              ]
        for (const [w, v] of want) {
          if (b[j]?.op !== w) return `operator ${i}: a split show's ${w} missing`
          const a0 = b[j]!.args[0]
          // (the page's own number, the very one: the split writes it in full (fmtOf, exact: String's shortest decimal, which
          // ECMAScript's Number::toString makes read back as the number it was written of) and the lexer reads a decimal to its
          // nearest number, as it read the page's (remove.ts numberAt)
          if (v !== null && !(typeof v === 'number' && typeof a0 === 'number' && a0 === v))
            return `operator ${i}: a split show's ${w} not its own`
          j++
        }
      } else if (b[j]?.op === o.op && operand(b[j]!.args) === operand(o.args)) {
        j++
        continue
      }
      const target = elementsOf(o)
      const got: Operand[] = []
      while (j < b.length && b[j]!.op === 'TJ') {
        // (a TJ's array: an operand of any other kind is no array, refused with the error iterating it gave)
        const els = b[j]!.args[0]
        if (!Array.isArray(els)) throw new TypeError('b[j].args[0] is not iterable')
        for (const el of els) got.push(el)
        j++
        if (elementsOf({ op: 'TJ', args: [got] }) === target) break
      }
      if (elementsOf({ op: 'TJ', args: [got] }) !== target)
        return `operator ${i}: a show whose chunks are not its codes`
      continue
    }
    const x = b[j++]
    if (!x || x.op !== o.op || (o.op !== 'BI' && operand(x.args) !== operand(o.args)))
      return `operator ${i} (${o.op}) is ${x ? x.op : 'missing'} in the wrapped stream`
  }
  if (j !== b.length) return `${b.length - j} operators more in the wrapped stream`
  return null
}

export { UNHIDDEN_MAX }

export { alignOf }
