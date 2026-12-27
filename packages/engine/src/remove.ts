// Our pages' content streams read as the wrap reads them (wrap.ts; docs/route/ocg-erasure.md §2): the streams lexed (lex),
// each page walked with its text state followed, each string split into its character codes by its font, and the walk aligned
// with PDF.js's own reading (alignOf: the n-th text-showing operation of the list is the n-th of the walk, its k-th glyph the k-th
// code, the character codes compared; the m-th painted path the m-th painting operator). A page that does not align is refused
// whole.
//
// An original module (no port statement). It imports none of PDF.js: a page is aligned by its facts (alignOf) or a list given,
// and the PDF object layer (@cantoo/pdf-lib, MIT) and a tolerant inflate are given.
//
// Isolation, the caller's contract (PDF-READER §19.9): arXiv's PDF, and ours made from its source, are
// untrusted, and the hard bound on what reading them may cost is the process it runs in, not this module. Its budgets (WALK_MAX,
// HELD_MAX, BYTES_MAX, FORM_DEPTH) refuse a page early and softly, the rest of the paper going on; PDF.js and the object layer may
// still exceed any of them: run it in a child process, under a hard memory limit and a wall clock, one paper at a time. A failed
// allocation under that limit refuses no page: it is the paper's, thrown as it came (memory.ts).
import { at, latin1 } from './bounded-reads.ts'
import { isMemoryError } from './memory.ts'
import type { OpsReader } from './opstream.ts'

/** a PDF object as the object layer (@cantoo/pdf-lib) holds one, as the engine reads it: a dictionary's or an array's entry
 *  read through `get`, where it has one */
export interface PdfObject {
  toString(): string
  get?(key: PdfName | number): PdfObject | undefined
  /** a name's text with its slash, and its characters decoded, where the object is a name */
  asString?(): string
  decodeText?(): string
}
/** a name (`/Name`): its text with the slash (`asString`), its characters decoded (`decodeText`, where the layer has it) */
export interface PdfName extends PdfObject {
  asString(): string
  decodeText?(): string
}
export interface PdfNumber extends PdfObject {
  asNumber(): number
}
/** an indirect reference (`n g R`) */
export interface PdfRef extends PdfObject {
  readonly objectNumber: number
  readonly generationNumber: number
}
export interface PdfArray extends PdfObject {
  size(): number
  get(index: number): PdfObject
  asArray(): PdfObject[]
}
export interface PdfDict extends PdfObject {
  get(key: PdfName): PdfObject | undefined
  has(key: PdfName): boolean
  entries(): [PdfName, PdfObject][]
}
/** a stream as the layer holds one: its dictionary and its contents decoded (`getContents`) */
export interface PdfStream extends PdfObject {
  readonly dict: PdfDict
  getContents(): Uint8Array
}
/** a stream as it stands in the file: its dictionary and its bytes, not decoded */
export interface PdfRawStream extends PdfObject {
  readonly dict: PdfDict
  readonly contents: Uint8Array
}
/** a page's dictionary in the layer's page tree: its own entries, its resources inherited or its own */
export interface PdfPageLeaf extends PdfDict {
  Resources(): PdfDict | undefined
}
export interface PdfPage {
  readonly node: PdfPageLeaf
  readonly ref: PdfRef
}
/** a document's objects as the layer holds them: its trailer's entries, any object by reference, its largest object number */
export interface PdfContext {
  readonly trailerInfo: { Root?: PdfObject; Encrypt?: PdfObject; Info?: PdfObject; ID?: PdfObject }
  readonly largestObjectNumber: number
  lookup(ref: PdfObject | undefined): PdfObject | undefined
  /** every indirect object, by its ref (a test's reading of the whole document: tests/pdf-reader/helpers/lex-compare.ts) */
  enumerateIndirectObjects(): [PdfRef, PdfObject][]
}
export interface PdfDocument {
  readonly context: PdfContext
  getPages(): PdfPage[]
}
/** the layer's parser of one object's syntax: its public reading (xref.ts reaches three protected members of it, by a cast
 *  that names each) */
export interface PdfObjectParser {
  parseObject(): PdfObject
}
/** a stream's filters run by the layer (PDF.js's DecodeStream, ported): its bytes a chunk at a time, read again from the start */
export interface PdfDecodeStream {
  getBytes(length?: number): Uint8Array | Uint8ClampedArray
  reset(): void
  /** its bytes decoded whole (a test's reading: tests/pdf-reader/helpers/lex-compare.ts) */
  decode(): Uint8Array
}
/** a class of the layer as the engine meets it: its instances told by `instanceof`, narrowed by its prototype (the layer's
 *  constructors are private, so no construct signature describes them; a function is what `instanceof` takes on its right) */
// biome-ignore lint/complexity/noBannedTypes: a class of the layer is a Function, and instanceof takes nothing narrower
export interface PdfClass<T> extends Function {
  readonly prototype: T
}
/** the PDF object layer's exports the engine reads (@cantoo/pdf-lib, given by the host), and its tests: its public surface,
 *  so that the module itself is one */
export interface PdfLib {
  /** a name of its text (`of`); a value that is no string throws a TypeError (the layer reads its `replace`) and so never
   *  returns: the walk gives it an operand's `v` of any kind (vOf), as it always has, a malformed operand failing there */
  PDFName: PdfClass<PdfName> & { of(name: unknown): PdfName }
  PDFNumber: PdfClass<PdfNumber>
  PDFRef: PdfClass<PdfRef> & { of(objectNumber: number, generationNumber?: number): PdfRef }
  PDFArray: PdfClass<PdfArray>
  PDFDict: PdfClass<PdfDict>
  PDFStream: PdfClass<PdfStream>
  PDFRawStream: PdfClass<PdfRawStream> & { of(dict: PdfDict, contents: Uint8Array): PdfRawStream }
  PDFBool: { readonly False: PdfObject }
  PDFContext: { create(): PdfContext }
  PDFObjectParser: { forBytes(bytes: Uint8Array, context: PdfContext): PdfObjectParser }
  PDFDocument: {
    load(
      bytes: Uint8Array,
      options: {
        ignoreEncryption?: boolean
        updateMetadata?: boolean
        throwOnInvalidObject?: boolean
        parseSpeed?: number
      },
    ): Promise<PdfDocument>
  }
  ParseSpeeds: { readonly Fastest: number }
  decodePDFRawStream(stream: PdfRawStream): PdfDecodeStream
}
/** PDF.js's operator list of a page, as the remover reads it */
export interface OpList {
  fnArray: ArrayLike<number>
  argsArray: ArrayLike<unknown>
}
/** what alignPage reads of a page's operator list (alignOf): each text-showing operation's glyph codes outside an annotation
 *  (null: a glyph with no code, not compared; -1: one that is not a code, equal to none), and the paths it constructs */
export interface AlignFacts {
  codes: (number | null)[][]
  paths: number
  /** the images the page paints (PDF.js's image operations, their repeats and groups counted one an image) */
  images: number
  /** the shadings it paints (PDF.js's shadingFill, the content's `sh`) */
  shadings: number
}
/** alignment facts as a page's plan may give them: their images' and shadings' counts absent where the plan was made without
 *  them (alignPage then aligns none, as Number.isInteger of none holds none) */
export type GivenFacts = Omit<AlignFacts, 'images' | 'shadings'> & { images?: number; shadings?: number }
/** a string operand of a content stream: its bytes and where it stands in the stream (`hex`: written in hexadecimal) */
export interface LexString {
  t: 'str'
  b: Uint8Array
  s: number
  e: number
  hex?: boolean
}
/** a name operand, its `#` escapes read */
export interface LexName {
  t: 'name'
  v: string
}
/** a dictionary operand: its items in order, keys and values alike */
export interface LexDict {
  t: 'dict'
  v: Operand[]
}
/** a keyword inside an array or a dictionary, where it is no operator */
export interface LexKeyword {
  t: 'kw'
  v: string
}
/** an operand as lex reads one: a number, a boolean, null, a string, a name, a dictionary, a keyword, an array of them */
export type Operand = number | boolean | null | LexString | LexName | LexDict | LexKeyword | Operand[]
/** an operator with its operands (s: the first operand's start, e: the operator's end) */
export interface LexOp {
  op: string
  args: Operand[]
  s: number
  e: number
}
/** a content stream's operators, with what they hold by COST (`bytes`) */
export type LexOps = LexOp[] & { bytes: number }

const WS = new Uint8Array(256)
for (const c of [0, 9, 10, 12, 13, 32]) WS[c] = 1
const DL = new Uint8Array(256)
for (const c of '()<>[]{}/%') DL[c.charCodeAt(0)] = 1
/** the powers of ten a number of at most 15 digits divides by, each exact */
const POW10 = Array.from({ length: 16 }, (_, k) => 10 ** k)
/**
 * The number a token is ([+-]? then digits with at most one point, a digit at least: what PDF.js reads as one), or undefined
 * for any other token: its value read from its bytes, as Number reads its text. A token of at most 15 digits is an integer m
 * below 2^53 over 10^k (k at most 15), both exact, and IEEE division rounds m / 10^k correctly, as Number's reading of the text
 * is; a longer one is read by Number
 */
function numberAt(b: Uint8Array, i: number, j: number): number | undefined {
  let k = i,
    neg = false
  if (b[k] === 43 || b[k] === 45) {
    neg = b[k] === 45
    k++
  }
  let m = 0,
    digits = 0,
    frac = 0,
    point = false
  for (; k < j; k++) {
    const c = b[k]!
    if (c >= 48 && c <= 57) {
      m = m * 10 + (c - 48)
      digits++
      if (point) frac++
    } else if (c === 46 && !point) point = true
    else return undefined
  }
  if (digits === 0) return undefined
  if (digits > 15) return Number(latin1(b.subarray(i, j)))
  const v = frac ? m / POW10[frac]! : m
  return neg ? -v : v
}
/** the operators of a content stream, all 73 (ISO 32000-1:2008 Annex A, Table A.1), each at most three bytes long: held to
 *  @cantoo/pdf-lib's PDFOperatorNames, which lists them, by packages/engine/tests/mirrors.test.ts */
export const OPERATORS = Object.freeze([
  'b',
  'B',
  'b*',
  'B*',
  'BDC',
  'BI',
  'BMC',
  'BT',
  'BX',
  'c',
  'cm',
  'CS',
  'cs',
  'd',
  'd0',
  'd1',
  'Do',
  'DP',
  'EI',
  'EMC',
  'ET',
  'EX',
  'f',
  'F',
  'f*',
  'G',
  'g',
  'gs',
  'h',
  'i',
  'ID',
  'j',
  'J',
  'K',
  'k',
  'l',
  'm',
  'M',
  'MP',
  'n',
  'q',
  'Q',
  're',
  'RG',
  'rg',
  'ri',
  's',
  'S',
  'SC',
  'sc',
  'SCN',
  'scn',
  'sh',
  'T*',
  'Tc',
  'Td',
  'TD',
  'Tf',
  'Tj',
  'TJ',
  'TL',
  'Tm',
  'Tr',
  'Ts',
  'Tw',
  'Tz',
  'v',
  'w',
  'W',
  'W*',
  'y',
  "'",
  '"',
])
/** the operators (OPERATORS) by their bytes packed (a token holds no byte 0, white space), so that reading one makes no
 *  string */
const SHORT = new Map<number, string>()
for (const t of OPERATORS) {
  let key = 0
  for (let x = t.length - 1; x >= 0; x--) key = key * 256 + t.charCodeAt(x)
  SHORT.set(key, t)
}
/** a token's text: a short keyword's own string, any other short token's made from its bytes with no view of them */
function wordAt(b: Uint8Array, i: number, j: number): string {
  const len = j - i
  if (len > 3) return latin1(b.subarray(i, j))
  if (len === 0) return ''
  const key = len === 1 ? b[i]! : len === 2 ? b[i]! + 256 * b[i + 1]! : b[i]! + 256 * b[i + 1]! + 65536 * b[i + 2]!
  return (
    SHORT.get(key) ??
    (len === 1
      ? String.fromCharCode(b[i]!)
      : len === 2
        ? String.fromCharCode(b[i]!, b[i + 1]!)
        : String.fromCharCode(b[i]!, b[i + 1]!, b[i + 2]!))
  )
}
/** a hex digit's value by its byte, -1 for any other */
const DIGIT = new Int8Array(256).fill(-1)
for (let c = 0; c < 10; c++) DIGIT[48 + c] = c
for (let c = 0; c < 6; c++) {
  DIGIT[65 + c] = 10 + c
  DIGIT[97 + c] = 10 + c
}
const td = new TextDecoder('latin1')

/**
 * The heap a lexed token, and an event the walk records, is held in, in bytes, by its kind: each at least what 1 million
 * of it hold after a full collection (measured with this lexer: an operator 98, a number 10, a name 50 and its length, a
 * string 250 and a hex string 282 with their bytes, an array 42, a dictionary 81, a keyword in an array 74).
 * An array or a dictionary is
 * counted as it opens, so that one never closed counts too. What the walk holds is these summed (lex's `bytes`, the
 * walk's `held`), never what it visits.
 */
export const COST = Object.freeze({
  op: 128,
  num: 16,
  name: 64,
  str: 320,
  mark: 96,
  kw: 128,
  atom: 8,
  event: 160,
  code: 64,
})
/** the operators the walk reads, each one of ISO 32000-1's (Annex A): every other one is lexed and let go with its operands */
const WALK_OPS = new Set([
  'q',
  'Q',
  'Tf',
  'Tc',
  'Tw',
  'Tr',
  'gs',
  'Do',
  'Tj',
  'TJ',
  "'",
  '"',
  'BI',
  'sh',
  'S',
  's',
  'f',
  'F',
  'f*',
  'B',
  'B*',
  'b',
  'b*',
  'n',
])
/** a token longer than this is no operator, number or keyword PDF.js knows: it is read as an unknown one, not kept whole */
const TOKEN_MAX = 255

/**
 * A content stream's operators: { op, args, s, e } (s: the first operand's start, e: the operator's end), each string
 * operand { t: 'str', b: bytes, s, e }, each name { t: 'name', v }, an array as an array, a dictionary as { t: 'dict', v }.
 * An inline image is one operator, BI, from its parameters to its EI. Every pass of every loop here advances by a byte
 * at least or throws (an inline image's parameters holding a delimiter none starts with: `)`, `{`, `}`), so a stream
 * of n bytes is read in O(n) whatever it holds; a stream that throws is one the walk refuses its page for.
 * `limit`: the most bytes (COST) it may hold, past which it throws LexLimit, counted as each token is read (the
 * operands waiting for their operator too); the operators' `bytes`, what it holds. `keep`: the operators it keeps (the
 * walk's), every other one read and let go with its operands; null, every one.
 */
export function lex(b: Uint8Array, limit: number = Infinity, keep: ReadonlySet<string> | null = null): LexOps {
  const ops: LexOp[] & { bytes?: number } = []
  const n = b.length
  let i = 0,
    stack: Operand[] = [],
    start = -1,
    held = 0,
    pending = 0
  const marks: { items: Operand[]; s: number }[] = []
  const take = (cost: number) => {
    pending += cost
    if (held + pending > limit) throw new LexLimit(limit)
  }
  const push = (v: Operand, s: number, cost: number) => {
    take(cost)
    if (start < 0) start = s
    if (marks.length) marks.at(-1)!.items.push(v)
    else stack.push(v)
  }
  const operator = (op: string, s: number, e: number) => {
    if (!keep || keep.has(op)) {
      held += pending + COST.op
      if (held > limit) throw new LexLimit(limit)
      ops.push({ op, args: stack, s, e })
    }
    stack = []
    start = -1
    pending = 0
  }
  const tokenEnd = (from: number) => {
    let j = from
    while (j < n && !WS[b[j]!] && !DL[b[j]!]) j++
    return j
  }
  while (i < n) {
    const c = b[i]!
    if (WS[c]) {
      i++
      continue
    }
    if (c === 37) {
      while (i < n && b[i] !== 10 && b[i] !== 13) i++
      continue
    }
    const s0 = i
    if (c === 40) {
      // (its end first, the paren that balances it, then its bytes into an array of at most that many)
      let j = i + 1,
        depth = 1
      while (j < n && depth > 0) {
        const d = b[j]
        if (d === 92) {
          j += 2
          continue
        }
        if (d === 40) depth++
        else if (d === 41) depth--
        j++
      }
      j = Math.min(j, n)
      take(COST.str + (j - i))
      const out = new Uint8Array(Math.max(0, j - i))
      let o = 0
      depth = 1
      i++
      while (i < n && depth > 0) {
        const d = b[i]!
        if (d === 92) {
          const e = b[i + 1]
          i += 2
          if (e === 110) out[o++] = 10
          else if (e === 114) out[o++] = 13
          else if (e === 116) out[o++] = 9
          else if (e === 98) out[o++] = 8
          else if (e === 102) out[o++] = 12
          else if (e === 40 || e === 41 || e === 92) out[o++] = e
          // (an escape at the stream's last byte has no digit after it, nor an octal escape's digits past the end: the bounds
          // stated, where reading past them gave undefined, which compared false)
          else if (e !== undefined && e >= 48 && e <= 55) {
            let v = e - 48
            for (let k = 0; k < 2 && i < n && b[i]! >= 48 && b[i]! <= 55; k++, i++) v = v * 8 + b[i]! - 48
            out[o++] = v & 255
          } else if (e === 13) {
            if (b[i] === 10) i++
          } else if (e === 10) {
            /* a line continued */
          } else if (e !== undefined) out[o++] = e
          continue
        }
        if (d === 40) depth++
        if (d === 41) {
          depth--
          if (depth === 0) {
            i++
            break
          }
        }
        if (d === 13) {
          out[o++] = 10
          i++
          if (b[i] === 10) i++
          continue
        }
        out[o++] = d
        i++
      }
      if (start < 0) start = s0
      const v: LexString = { t: 'str', b: out.subarray(0, o), s: s0, e: i }
      if (marks.length) marks.at(-1)!.items.push(v)
      else stack.push(v)
      continue
    }
    if (c === 60 && b[i + 1] !== 60) {
      // (its digits straight into bytes, as PDF.js reads them: white space and a character not a digit passed over, an
      // odd last digit its byte's high half)
      let j = i + 1,
        digits = 0
      while (j < n && b[j] !== 62) {
        if (DIGIT[b[j]!]! >= 0) digits++
        j++
      }
      take(COST.str + ((digits + 1) >> 1))
      const out = new Uint8Array((digits + 1) >> 1)
      let k = 0
      for (let q = i + 1; q < j; q++) {
        const h = DIGIT[b[q]!]!
        if (h < 0) continue
        if (k % 2 === 0) out[k >> 1] = h << 4
        else out[k >> 1]! |= h
        k++
      }
      i = j + 1
      if (start < 0) start = s0
      const v: LexString = { t: 'str', b: out, s: s0, e: i, hex: true }
      if (marks.length) marks.at(-1)!.items.push(v)
      else stack.push(v)
      continue
    }
    if (c === 60) {
      i += 2
      take(COST.mark)
      if (start < 0) start = s0
      marks.push({ items: [], s: s0 })
      continue
    }
    if (c === 62 && b[i + 1] === 62) {
      i += 2
      const m = marks.pop()
      if (!m) take(COST.mark)
      const v: LexDict = { t: 'dict', v: m ? m.items : [] }
      if (marks.length) marks.at(-1)!.items.push(v)
      else stack.push(v)
      continue
    }
    if (c === 91) {
      i++
      take(COST.mark)
      if (start < 0) start = s0
      marks.push({ items: [], s: s0 })
      continue
    }
    if (c === 93) {
      i++
      const m = marks.pop()
      if (!m) take(COST.mark)
      const v = m ? m.items : []
      if (marks.length) marks.at(-1)!.items.push(v)
      else stack.push(v)
      continue
    }
    if (c === 47) {
      const j = tokenEnd(i + 1)
      take(COST.name + (j - i))
      const raw = wordAt(b, i + 1, j)
      i = j
      if (start < 0) start = s0
      const v: LexName = {
        t: 'name',
        v: raw.includes('#')
          ? raw.replace(/#([0-9a-fA-F]{2})/g, (_: string, h: string) => String.fromCharCode(parseInt(h, 16)))
          : raw,
      }
      if (marks.length) marks.at(-1)!.items.push(v)
      else stack.push(v)
      continue
    }
    if (c === 123 || c === 125) {
      i++
      continue
    }
    const j = tokenEnd(i)
    if (j === i) {
      i++
      continue
    }
    // (a token too long for any operator or number is an unknown one: not read whole; a number read from its bytes, no string
    // made of it)
    let t = '?'
    if (j - i <= TOKEN_MAX) {
      const v = numberAt(b, i, j)
      if (v !== undefined) {
        i = j
        push(v, s0, COST.num)
        continue
      }
      t = wordAt(b, i, j)
    }
    i = j
    if (t === 'true' || t === 'false' || t === 'null') {
      push(t === 'true' ? true : t === 'false' ? false : null, s0, COST.atom)
      continue
    }
    if (marks.length) {
      take(COST.kw)
      marks.at(-1)!.items.push({ t: 'kw', v: t })
      continue
    }
    if (t === 'BI') {
      // an inline image: its parameters to ID, its data to EI (white space either side, then an operator or the end)
      const s = start < 0 ? s0 : start
      // (each pass advances or throws: a comment skipped as anywhere else, where a `%` there would hold the loop on
      // its byte for ever; a delimiter no parameter starts with refused)
      while (i < n) {
        while (i < n && WS[b[i]!]) i++
        if (i >= n) break
        // (ID at the stream's end, else ID followed by white space: the end tested first, where a byte past it read undefined)
        if (b[i] === 73 && b[i + 1] === 68 && (i + 2 >= n || WS[b[i + 2]!])) {
          i += 3
          break
        }
        if (b[i] === 37) {
          while (i < n && b[i] !== 10 && b[i] !== 13) i++
          continue
        }
        if (b[i] === 47) {
          i++
          while (i < n && !WS[b[i]!] && !DL[b[i]!]) i++
          continue
        }
        if (b[i] === 40) {
          let d = 0
          do {
            if (b[i] === 92) i++
            else if (b[i] === 40) d++
            else if (b[i] === 41) d--
            i++
          } while (i < n && d > 0)
          continue
        }
        if (b[i] === 91 || b[i] === 93 || b[i] === 60 || b[i] === 62) {
          i++
          continue
        }
        if (DL[b[i]!]) throw new Error(`an inline image's parameters hold "${String.fromCharCode(b[i]!)}" at ${i}`)
        while (i < n && !WS[b[i]!] && !DL[b[i]!]) i++
      }
      let e = i
      while (e < n) {
        if (b[e] === 69 && b[e + 1] === 73 && WS[b[e - 1]!] && (e + 2 >= n || WS[b[e + 2]!] || DL[b[e + 2]!])) break
        e++
      }
      i = Math.min(n, e + 2)
      stack = []
      pending = 0
      operator('BI', s, i)
      continue
    }
    operator(t, start < 0 ? s0 : start, i)
  }
  ops.bytes = held
  // (its `bytes` set just above)
  return ops as LexOps
}
/** lex's refusal of a stream that holds more than it was allowed: the walk refuses its page */
export class LexLimit extends Error {
  declare limit: number
  constructor(limit: number) {
    super(`a content stream holding more than ${limit} bytes`)
    this.limit = limit
  }
}
/** decode's refusal of a stream that decodes to more than it was allowed: the walk refuses its page */
export class DecodeLimit extends Error {
  declare limit: number
  constructor(limit: number) {
    super(`a stream decoding to more than ${limit} bytes`)
    this.limit = limit
  }
}
/** a decoding stream's bytes, read a chunk at a time and no further than `limit` past (DecodeLimit), as bytes of their own: the
 *  stream's buffer grows by CHUNK and doubles past it, and its view would hold it all (a form of 2 KB held 128 KB), which the
 *  decoded streams' cache, bounded by the bytes it holds, kept for every stream it held: 2610.21924's page 9, 3,128 forms of a
 *  plot's markers, held 960 MB in a wrap of our final pass, and its process died of its memory */
const CHUNK = 1 << 16
export function readAtMost(stream: PdfDecodeStream, limit: number): Uint8Array {
  let total = 0
  for (;;) {
    const got = stream.getBytes(CHUNK)
    if (!got.length) break
    total += got.length
    if (total > limit) throw new DecodeLimit(limit)
  }
  if (!total) return new Uint8Array(0)
  stream.reset()
  // (the layer declares a Uint8ClampedArray possible: only where `forceClamped` is asked, which nothing here asks)
  const out = stream.getBytes(total) as Uint8Array
  return out.byteOffset === 0 && out.byteLength === out.buffer.byteLength ? out : out.slice()
}

/** the path-painting operators (ISO 32000-1 §8.5.3): S, s, f, F, f*, B, B*, b, b*, n */
const PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'n'])
/** an operand's `v`, told by its kind before it is read: a name's text, a dictionary's items, a keyword's word; undefined for a
 *  number, a boolean, null, a string, an array, or no operand (what `?.v` read of each) */
export const vOf = (x: Operand | undefined) =>
  typeof x === 'object' && x !== null && !Array.isArray(x) && x.t !== 'str' ? x.v : undefined
/** a form nested deeper than this is not walked: the page is refused */
const FORM_DEPTH = 12
/** a glyph name that names a code, not a character (a generator's own numbering): its Unicode is not read from it */
export const CODE_NAME = /^(?:g|G|glyph|cid|index|c|C)\d+$/
/** the operators a page's walk may visit, its forms' as often as they are painted (openRemover's `walkMax`), of those it
 *  keeps (WALK_OPS): past it the page is refused. Forms that paint each other ten times over, eight deep, are 10^8
 *  paints; the heaviest of the 2,793 pages of the 124 papers in data/corpus visits 66,344 (2608.27728 page 15) */
export const WALK_MAX = 2_000_000
/** what a page's walk may hold, its streams each lexed once however often they are painted (openRemover's `heldMax` and
 *  `bytesMax`): its operators and their operands, and the events it records, by their heap (COST), and its streams'
 *  decoded bytes. Past either the page is refused, never the paper. A soft, early refusal: the hard bound on hostile
 *  input is the process the remover runs in (the module's head). The heaviest of the corpus's 2,793 pages holds 12.5 MB
 *  by COST (2608.12606 page 5; 2608.27728 page 15's 12.2 MB measured 8.2 MB of heap) and 34.8 MB decoded (2608.02055 page
 *  28): 64 MiB, and 48 MiB */
export const HELD_MAX = 64 * 1024 * 1024,
  BYTES_MAX = 48 * 1024 * 1024
/** the highest code a font's /W names: a CID font's two-byte codes (a range [0 4294967295 w] was read code by code) */
const CODE_MAX = 0xffff

/** a font as the walk reads it: how a string splits into codes (one byte or two, or by its CMap's codespace ranges [bytes, low,
 *  high]), each code's width (none where it cannot be read), whether it is set top to bottom, why its codes cannot be read
 *  (`refused`), and whether they have a Unicode a reader can trust */
export interface FontInfo {
  sub: string | undefined
  type3: boolean
  bytes: number
  ranges: [length: number, low: number, high: number][] | null
  width: ((code: number) => number) | null
  vertical: boolean
  refused: string | null
  unicode?: boolean
}
/** the text state the walk follows */
export interface TextState {
  font: FontInfo | null
  size: number
  Tc: number
  Tw: number
  Tr: number
}
/** a show's text state: its font set (the walk records no show without one) */
export type ShowState = TextState & { font: FontInfo }
/** a content stream of a container: its ref where it is indirect, and the object */
export interface Piece {
  ref: PdfRef | null
  st: PdfObject | undefined
}
/** what the walk reads: the page's content, or a form where it is painted */
export interface Container {
  kind: 'page' | 'form'
  key: string
  ref: PdfRef | null
  st: PdfObject | null
  pieces: Piece[]
  ops: LexOp[][]
  parent: Container | null
  /** a form's name as its `Do` gives it (vOf of its operand); null for the page */
  name: string | Operand[] | undefined | null
  res: PdfObject | undefined
  ownRes: boolean
  depth: number
}
/** a code of a show: its element in the array shown, its bytes there [cs, ce) and its value */
export interface ShowCode {
  ei: number
  cs: number
  ce: number
  v: number
}
export interface ShowEvent {
  kind: 'show'
  cont: Container
  pi: number
  oi: number
  codes: ShowCode[]
  state: ShowState
}
/** a painting operator, or an image (an XObject's `Do`, an inline image, a shading: `sh`) */
export interface MarkEvent {
  kind: 'paint' | 'image'
  cont: Container
  pi: number
  oi: number
  sh?: boolean
}
export interface FormEvent {
  kind: 'form'
  cont: Container
  pi: number
  oi: number
  child: Container
}
export type WalkEvent = ShowEvent | MarkEvent | FormEvent
/** a stream lexed for a page's walk: its operators, or why not */
type Lexed =
  | { ops: LexOp[]; refused?: undefined; failed?: undefined }
  | { refused: string; ops?: undefined; failed?: undefined }
  | { failed: true; ops?: undefined; refused?: undefined }
/** a page walked (walkPage's) */
export interface Walk {
  page: PdfPage
  node: PdfPageLeaf
  pc: Container
  containers: Container[]
  events: WalkEvent[]
  uses: Map<PdfObject, number>
  problems: string[]
  walked: number
  held: number
  bytes: number
}
/** a page against PDF.js's reading of it (alignPage's) */
export interface Aligned {
  ok: boolean
  why: string[]
  walk: Walk
  shows: ShowEvent[]
  paints: WalkEvent[] | null
  images: WalkEvent[] | null
  shadings: WalkEvent[] | null
}
export interface RemoverOptions {
  PL: PdfLib
  inflate?: ((bytes: Uint8Array, limit: number) => Uint8Array) | null
  walkMax?: number
  heldMax?: number
  bytesMax?: number
}
/** the walk over one document (openRemover's, given the document's objects or its bytes): its pages walked and aligned, its objects read */
export interface Walker {
  PL: PdfLib
  numPages: number
  encrypted: boolean
  /** a page walked: what could not be walked (`problems`, any one refuses the page) and the operators visited */
  walkPage(pageIndex: number): Walk
  /** a page against PDF.js's reading of it: its alignment facts, or (OPS, opList) the list itself; any difference refuses the page */
  alignPage(pageIndex: number, facts: GivenFacts): Aligned
  alignPage(pageIndex: number, OPS: Record<string, number>, opList: OpList): Aligned
  decode(st: PdfObject, limit?: number): Uint8Array
  look(v: PdfObject | undefined): PdfObject | undefined
  get(d: PdfObject | undefined, k: string): PdfObject | undefined
  nameOf(v: unknown): string | undefined
  /** the decoded streams and the fonts read let go (a remover kept across asks holds the object layer's parse alone) */
  release(): void
}
/** the remover over one document (openRemover's): the walk over it, and the object layer's document it loaded whole */
export interface Remover extends Walker {
  doc: PdfDocument
  ctx: PdfContext
}

/** a document's objects read already (the engine's openObjects: each object parsed when it is asked, kept by its number) */
export interface WalkObjects {
  lookup(ref: PdfRef): PdfObject | undefined
  pages(): { ref: PdfRef; node: PdfDict; inherited: { Resources?: PdfObject } }[]
}
/**
 * The remover over one document: arXiv's bytes, read by `PL` (@cantoo/pdf-lib's exports), `inflate` (bytes, limit -> bytes,
 * no more than limit + 1 of them, or a throw: Node's zlib.inflateSync with maxOutputLength, a browser's inflater stopped
 * there;
 * tolerant of a damaged zlib stream, as PDF.js reads one; null: none), `walkMax` (WALK_MAX), `heldMax` and `bytesMax`
 * (HELD_MAX, BYTES_MAX). Returns { numPages, encrypted, walkPage,
 * alignPage, decode }.
 *
 * Given the document's objects read already (`WalkObjects`) in place of its bytes, the walk alone (a Walker: no object layer's
 * document, nothing loaded whole): the PDF download's bake reads the composed document so, through the view the file is
 * written from (the reader package's export/chain.ts), where the whole load held a second copy of every object of a paper of
 * 46 MB at once. The same walk over the same pages, resources and streams; openObjects refuses an encrypted document.
 */
export async function openRemover(bytes: Uint8Array, o: RemoverOptions): Promise<Remover>
export async function openRemover(objects: WalkObjects, o: RemoverOptions): Promise<Walker>
export async function openRemover(
  from: Uint8Array | WalkObjects,
  { PL, inflate = null, walkMax = WALK_MAX, heldMax = HELD_MAX, bytesMax = BYTES_MAX }: RemoverOptions,
): Promise<Remover | Walker> {
  const {
    PDFDocument,
    PDFName,
    PDFRef,
    PDFArray,
    PDFDict,
    PDFRawStream,
    PDFNumber,
    PDFStream,
    decodePDFRawStream,
    ParseSpeeds,
  } = PL
  let loaded: { doc: PdfDocument; ctx: PdfContext } | null = null
  let lookup: (ref: PdfObject) => PdfObject | undefined
  let pages: PdfPage[]
  let encrypted = false
  if (from instanceof Uint8Array) {
    // (parsed in one go: the object layer's default, ParseSpeeds.Slow, waits for a timer every 100 objects, a yield that keeps a
    // page's events going; a child process that wraps our pages has none to keep, and only waited, 50 to 320 ms a paper on one
    // core)
    const doc = await PDFDocument.load(from, {
      ignoreEncryption: true,
      updateMetadata: false,
      throwOnInvalidObject: false,
      parseSpeed: ParseSpeeds.Fastest,
    })
    const ctx = doc.context
    loaded = { doc, ctx }
    encrypted = !!ctx.trailerInfo.Encrypt
    lookup = (r) => ctx.lookup(r)
    pages = doc.getPages()
  } else {
    lookup = (v) => (v instanceof PDFRef ? from.lookup(v as PdfRef) : v)
    // (each page's dictionary as the walk reads a page's: itself, through its prototype, answering its resources as inherited)
    pages = from.pages().map((p): PdfPage => {
      const r = p.inherited.Resources === undefined ? undefined : lookup(p.inherited.Resources)
      const node = Object.create(p.node) as PdfPageLeaf
      node.Resources = () => (r instanceof PDFDict ? (r as PdfDict) : undefined)
      return { ref: p.ref, node }
    })
  }
  const look = (v: PdfObject | undefined) => (v instanceof PDFRef ? lookup(v) : v)
  // (a stream the object view gives: its dictionary was parsed where no object is held, and the object layer's decoder looks
  // its /Filter and /DecodeParms up there, so that an entry named by reference reads as none; given them through the view,
  // as the whole load's own context resolves them, the parameters' own entries too. #686: none of the 245 papers' 87,461
  // streams names one so)
  const FILTERS = [PDFName.of('Filter'), PDFName.of('DecodeParms')]
  // (whether a direct value holds a reference anywhere: its arrays' entries and its dictionaries' values, a parameter
  // dictionary's /EarlyChange among them, #686, 4706206060; a direct value is a tree, read once)
  const holdsRef = (v: PdfObject | undefined): boolean =>
    v instanceof PDFRef ||
    (v instanceof PDFArray && v.asArray().some(holdsRef)) ||
    (v instanceof PDFDict && v.entries().some(([, x]) => holdsRef(x)))
  const viewed = (st: PdfRawStream): PdfRawStream => {
    if (loaded || !FILTERS.some((k) => holdsRef(st.dict.get(k)))) return st
    // (a value as the decoder reads it: resolved through the view, an array's entries and a dictionary's values as it looks
    // each up, when it looks it up)
    const through = (v: PdfObject | undefined): PdfObject | undefined => {
      const x = look(v)
      if (x instanceof PDFArray) {
        const a: PdfArray & { lookup?: unknown; lookupMaybe?: unknown } = Object.create(x)
        a.lookup = (i: number) => through(x.get(i))
        a.lookupMaybe = (i: number) => {
          const y = through(x.get(i))
          return y instanceof PDFDict ? y : undefined
        }
        return a
      }
      if (x instanceof PDFDict) {
        const d: PdfDict & { lookup?: unknown; lookupMaybe?: unknown } = Object.create(x)
        d.lookup = (k: PdfObject) => through(x.get(k as PdfName))
        d.lookupMaybe = (k: PdfObject) => through(x.get(k as PdfName))
        return d
      }
      return x
    }
    const [filter, parms] = FILTERS.map((k) => through(st.dict.get(k)))
    const dict: PdfDict & { lookup?: unknown } = Object.create(st.dict)
    dict.lookup = (k: PdfObject) =>
      k === FILTERS[0] ? filter : k === FILTERS[1] ? parms : look(st.dict.get(k as PdfName))
    const out: PdfRawStream = Object.create(st)
    Object.defineProperty(out, 'dict', { value: dict })
    return out
  }
  const get = (d: PdfObject | undefined, k: string) => {
    if (!(d instanceof PDFDict) && !(d instanceof PDFStream)) return undefined
    const dict = d instanceof PDFStream ? d.dict : d
    return look(dict.get(PDFName.of(k)))
  }
  const num = (v: unknown) => (v instanceof PDFNumber ? v.asNumber() : typeof v === 'number' ? v : undefined)
  const nameOf = (v: unknown) => (v instanceof PDFName ? (v.decodeText?.() ?? v.asString().slice(1)) : undefined)
  // (the decoded streams kept for the document, at most 4 bytesMax: past that a stream is decoded again when asked, so
  // that pages refused at their budget do not pile up)
  const decoded = new Map<PdfObject, Uint8Array>()
  let decodedBytes = 0
  /**
   * A stream's bytes, decoded no further than `limit` (DecodeLimit past it): its filters run by the object layer's
   * streams (PDF.js's DecodeStream, ported), read a chunk at a time, which decode only as far as asked, in Node and in a
   * browser's worker alike; a Flate stream they refuse that PDF.js reads, by the given `inflate` within the limit. A
   * Flate bomb of gigabytes is read to its limit and let go: the page it is on refused, never the paper
   */
  const decode = (st: PdfObject, limit: number = Infinity): Uint8Array => {
    if (decoded.has(st)) {
      const out = decoded.get(st)!
      if (out.length > limit) throw new DecodeLimit(limit)
      return out
    }
    let out: Uint8Array
    // (a stream of no bytes is no bytes, whatever its filters, as PDF.js reads it: arXiv's rewrite (pikepdf) writes an empty
    // form's stream with /FlateDecode, which the object layer's inflater and zlib refuse; 2610.21924v1 p10)
    if (st instanceof PDFRawStream && st.contents.length === 0) out = new Uint8Array(0)
    else if (st instanceof PDFRawStream) {
      try {
        out = readAtMost(decodePDFRawStream(viewed(st)), limit)
      } catch (e) {
        // (a failed allocation is no stream the object layer refuses: the paper's, memory.ts)
        if (e instanceof DecodeLimit || isMemoryError(e)) throw e
        // a stream the object layer's inflater refuses (a damaged zlib header, a stream cut short) that PDF.js reads:
        // inflated tolerantly, as PDF.js does, where the filter is Flate alone
        const f = st.dict.get(PDFName.of('Filter'))?.toString()
        if (!inflate || (f !== '/FlateDecode' && f !== '[ /FlateDecode ]' && f !== '[/FlateDecode]')) throw e
        out = inflate(st.contents, limit)
        if (out.length > limit) throw new DecodeLimit(limit)
      }
    } else if (st instanceof PDFStream) {
      out = st.getContents()
      if (out.length > limit) throw new DecodeLimit(limit)
      // (anything else is no stream, refused with the error reading its contents gave: a page's walk takes it as a content
      // stream that does not decode)
    } else throw new TypeError('st.getContents is not a function')
    // (counted by what it holds: the buffer its view keeps, not the view's length)
    // biome-ignore lint/suspicious/noAssignInExpressions: counted where it is tested, as written (its typing changed no code)
    if ((decodedBytes += out.buffer.byteLength) <= 4 * bytesMax) decoded.set(st, out)
    return out
  }
  // ---- fonts: how a string splits into codes, and each code's width
  const fontCache = new Map<string | PdfObject | undefined, FontInfo>()
  function fontInfo(key: string | PdfObject | undefined, dict: PdfObject | undefined): FontInfo {
    if (fontCache.has(key)) return fontCache.get(key)!
    const sub = nameOf(get(dict, 'Subtype'))
    const info: FontInfo = {
      sub,
      type3: sub === 'Type3',
      bytes: 1,
      ranges: null,
      width: null,
      vertical: false,
      refused: null,
    }
    if (sub === 'Type0') {
      const encv = get(dict, 'Encoding')
      const en = nameOf(encv)
      const desc = look(get(dict, 'DescendantFonts')?.get?.(0))
      if (en === 'Identity-H' || en === 'Identity-V') {
        info.bytes = 2
        info.vertical = en === 'Identity-V'
      } else if (encv instanceof PDFStream) {
        let txt = ''
        try {
          txt = td.decode(decode(encv, bytesMax))
        } catch (e) {
          if (!(e instanceof DecodeLimit)) throw e
        }
        // (each codespace from its opening to the next close, in one pass: the lazy pattern ran to the text's end from
        // every opening with no close after it, the square of their count, 22 s for a 13.6 KB CMap of 120,000)
        const ranges: [length: number, low: number, high: number][] = []
        for (let at = 0; ; ) {
          const open = txt.indexOf('begincodespacerange', at)
          if (open < 0) break
          const close = txt.indexOf('endcodespacerange', open)
          if (close < 0) break
          for (const r of txt.slice(open + 19, close).matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g))
            ranges.push([r[1]!.length / 2, parseInt(r[1]!, 16), parseInt(r[2]!, 16)])
          at = close + 17
        }
        if (ranges.length) info.ranges = ranges
        else info.refused = 'a CMap without a codespace'
        if (/\/WMode\s+1/.test(txt)) info.vertical = true
      } else info.refused = `the CMap ${en ?? '(none)'}`
      if (desc && en === 'Identity-H') {
        const dw = num(get(desc, 'DW')) ?? 1000
        const W = get(desc, 'W')
        // (a two-byte code's width by its place: a range is one fill, so that /W costs what its numbers are, not what its
        // ranges span; 20,000 ranges of every code took 22 s as a Map, code by code, against PDF.js's 1.5 s. Read as
        // PDF.js reads it (evaluator's /W): a first code not an integer, or a range's last, ends it; a width not a
        // number is passed over, the code keeping what it had. The array as wide as the codes /W names, as PDF.js's,
        // and none for a font without /W: a fixed array of every code would be 512 KB a font, outside the heap, kept for
        // the document, 1.5 GB over 3,000 fonts)
        const entries: (
          | [first: number, widths: (number | undefined)[]]
          | [first: number, last: number, width: number]
        )[] = []
        let top = -1
        if (W instanceof PDFArray) {
          const a = W.asArray().map(look)
          for (let k = 0; k < a.length; ) {
            const start = num(a[k])
            // (start and end below are integers past their Number.isInteger tests, which the lib does not state as guards)
            if (!Number.isInteger(start)) break
            if (a[k + 1] instanceof PDFArray) {
              // (an array: just held so)
              const ws = (a[k + 1] as PdfArray).asArray().map((w) => num(look(w)))
              entries.push([start as number, ws])
              top = Math.max(top, Math.min((start as number) + ws.length - 1, CODE_MAX))
              k += 2
            } else {
              const end = num(a[k + 1]),
                w = num(a[k + 2])
              if (!Number.isInteger(end)) break
              k += 3
              if (typeof w !== 'number') continue
              entries.push([start as number, end as number, w])
              if ((end as number) >= (start as number)) top = Math.max(top, Math.min(end as number, CODE_MAX))
            }
          }
        }
        const widths = top >= 0 ? new Float64Array(top + 1).fill(Number.NaN) : null
        for (const e of widths ? entries : []) {
          // (widths is no null here: the loop reads no entry where it is)
          if (e.length === 2)
            e[1].forEach((v, j) => {
              const c = e[0] + j
              if (typeof v === 'number' && c >= 0 && c <= top) (widths as Float64Array)[c] = v
            })
          else {
            const first = Math.max(0, e[0]),
              last = Math.min(e[1], top)
            if (last >= first) (widths as Float64Array).fill(e[2], first, last + 1)
          }
        }
        info.width = (code) => {
          const w = widths && code >= 0 && code < widths.length ? widths[code]! : Number.NaN
          return (Number.isNaN(w) ? dw : w) / 1000
        }
      }
    } else {
      const first = num(get(dict, 'FirstChar'))
      const W = get(dict, 'Widths')
      const fd = get(dict, 'FontDescriptor')
      const missing = num(get(fd, 'MissingWidth')) ?? 0
      // a Type 3 glyph's advance as PDF.js draws it (canvas showType3Text): its width through the font matrix, [w 0]
      // transformed, its x: w * a + e, the matrix's translation in it (w * a alone moves the glyphs after a
      // removed one by e * size). A matrix of other than six numbers gives no width: an edit in the font is refused
      let fm: number[] | null = [0.001, 0, 0, 0.001, 0, 0]
      // (six numbers: v.every(Number.isFinite) has just held each a number, which the lib does not state as a guard)
      if (info.type3) {
        const m = get(dict, 'FontMatrix')
        if (m instanceof PDFArray) {
          const v = m.asArray().map((x) => num(look(x)))
          fm = v.length === 6 && v.every(Number.isFinite) ? (v as number[]) : null
        }
      }
      if (W instanceof PDFArray && first !== undefined && fm) {
        const ws = W.asArray().map((v) => num(look(v)))
        info.width = (code) => {
          const w = code >= first && code < first + ws.length ? (ws[code - first] ?? Number.NaN) : missing
          return info.type3 ? w * fm[0]! + fm[4]! : w / 1000
        }
      }
    }
    info.unicode = unicodeOf(sub, dict)
    fontCache.set(key, info)
    return info
  }
  /**
   * Whether a font's codes have a Unicode a reader can trust (locate/figure-text.ts: a figure's text in a font with none is
   * left the original's, counted): a /ToUnicode; else a simple font whose encoding names its glyphs (a standard encoding, a
   * /Differences whose every name is a glyph's name, not a code's — `g12`, `cid12`, `glyph12`, `index12`, `c12` —, or a Type 1
   * font's own encoding, which names its glyphs); else a composite font of a CMap that is no identity. A symbolic TrueType or a
   * Type 3 font with neither, and an Identity CMap with no /ToUnicode, give a code, not a character
   */
  function unicodeOf(sub: string | undefined, dict: PdfObject | undefined): boolean {
    if (get(dict, 'ToUnicode') instanceof PDFStream) return true
    const en = get(dict, 'Encoding')
    if (sub === 'Type0') {
      const n = nameOf(en)
      return typeof n === 'string' && !/^Identity-[HV]$/.test(n)
    }
    if (en instanceof PDFName) return /^(?:WinAnsi|MacRoman|MacExpert|Standard)Encoding$/.test(nameOf(en) ?? '') // ISO 32000-1 Annex D's encodings
    if (en instanceof PDFDict) {
      const d = look(en.get(PDFName.of('Differences')))
      const names =
        d instanceof PDFArray
          ? d
              .asArray()
              .map(look)
              .filter((v) => v instanceof PDFName)
              .map(nameOf)
          : []
      return !names.some((n) => typeof n !== 'string' || CODE_NAME.test(n))
    }
    return sub === 'Type1' || sub === 'MMType1'
  }
  const codesOf = (info: FontInfo, b: Uint8Array) => {
    const out: [start: number, end: number, code: number][] = []
    if (info.ranges) {
      for (let i = 0; i < b.length; ) {
        let done = false
        for (let len = 1; len <= 4 && !done; len++) {
          if (i + len > b.length) break
          let v = 0
          for (let k = 0; k < len; k++) v = v * 256 + b[i + k]!
          if (info.ranges.some(([l, lo, hi]) => l === len && v >= lo && v <= hi)) {
            out.push([i, i + len, v])
            i += len
            done = true
          }
        }
        // as PDF.js: one byte where no range matches
        if (!done) {
          out.push([i, i + 1, b[i]!])
          i++
        }
      }
      return out
    }
    for (let i = 0; i + info.bytes <= b.length; i += info.bytes) {
      let v = 0
      for (let k = 0; k < info.bytes; k++) v = v * 256 + b[i + k]!
      out.push([i, i + info.bytes, v])
    }
    return out
  }

  const WALKED = 'forms that paint more than the walk allows',
    SELF = 'a form that paints itself',
    HELD = 'streams that hold more than the walk allows',
    DECODED = 'streams that decode to more than the walk allows'
  /**
   * A page walked: its containers (the page's content, each form where it is painted: { kind, key, ref, st, pieces,
   * ops, parent, name, res, depth }) and its events in order ({ kind: 'show' | 'paint' | 'image' | 'form', cont, pi, oi,
   * codes, state, child }), with how many times each form is painted on it (`uses`, by its object) and what could not be
   * walked (`problems`).
   */
  function walkPage(pageIndex: number): Walk {
    // (a page of the document: the caller's index, within numPages)
    const page = pages[pageIndex]!
    const node = page.node
    const res = node.Resources()
    const raw = node.get(PDFName.of('Contents'))
    const contents = look(raw)
    const pieces: Piece[] = []
    if (contents instanceof PDFArray)
      for (const r of contents.asArray()) pieces.push({ ref: r instanceof PDFRef ? r : null, st: look(r) })
    else if (contents) pieces.push({ ref: raw instanceof PDFRef ? raw : null, st: contents })
    const events: WalkEvent[] = [],
      containers: Container[] = [],
      uses = new Map<PdfObject, number>(),
      problems: string[] = []
    // (bounded: no deeper than FORM_DEPTH, no form within itself, as PDF.js ignores a circular one, and no more than
    // walkMax operators in all; each stops the walk and refuses the page)
    let walked = 0
    // each stream's operators once, however often the page or its forms paint it (read only: an edit in a form painted
    // more than once is refused), within heldMax tokens and bytesMax decoded bytes for the page
    const lexed = new Map<PdfObject, Lexed>()
    let held = 0,
      bytesHeld = 0
    const opsOf = (st: PdfObject): Lexed => {
      let got = lexed.get(st)
      if (got) return got
      try {
        const b = decode(st, bytesMax - bytesHeld)
        bytesHeld += b.length
        const ops = lex(b, heldMax - held, WALK_OPS)
        held += ops.bytes
        got = { ops }
      } catch (e) {
        // (a stream past its bounds, or one that does not decode, refuses the page; a failed allocation is the paper's)
        if (isMemoryError(e)) throw e
        got =
          e instanceof LexLimit ? { refused: HELD } : e instanceof DecodeLimit ? { refused: DECODED } : { failed: true }
      }
      if (got.refused && !problems.includes(got.refused)) problems.push(got.refused)
      lexed.set(st, got)
      return got
    }
    // (each event the walk records counts in what it holds: an event per visit of a painting operator, a show or a
    // form, which a 980 B page can fan out to 20 million fontless shows)
    const record = (cost: number) => {
      // biome-ignore lint/suspicious/noAssignInExpressions: counted where it is tested, as written (its typing changed no code)
      if ((held += cost) <= heldMax) return true
      if (!problems.includes(HELD)) problems.push(HELD)
      return false
    }
    function run(cont: Container, res: PdfObject | undefined, state: TextState, depth: number): void {
      if (depth > FORM_DEPTH) {
        problems.push('forms nested too deep')
        return
      }
      const stack: TextState[] = []
      let s = { ...state }
      for (let pi = 0; pi < cont.pieces.length; pi++) {
        const ops = cont.ops[pi]!
        // biome-ignore lint/suspicious/noAssignInExpressions: counted where it is tested, as written (its typing changed no code)
        if ((walked += ops.length) > walkMax) {
          if (!problems.includes(WALKED)) problems.push(WALKED)
          return
        }
        for (let oi = 0; oi < ops.length; oi++) {
          const o = ops[oi]!,
            a = o.args
          switch (o.op) {
            case 'q':
              stack.push({ ...s })
              break
            case 'Q':
              if (stack.length) s = stack.pop()!
              break
            case 'Tf': {
              const fr = get(res, 'Font')?.get?.(PDFName.of(vOf(a[0])))
              const fd = look(fr)
              s.font = fd ? fontInfo(fr instanceof PDFRef ? fr.toString() : fd, fd) : null
              s.size = typeof a[1] === 'number' ? a[1] : 0
              break
            }
            case 'Tc':
              s.Tc = typeof a[0] === 'number' ? a[0] : 0
              break
            case 'Tw':
              s.Tw = typeof a[0] === 'number' ? a[0] : 0
              break
            case 'Tr':
              s.Tr = typeof a[0] === 'number' ? a[0] : 0
              break
            case 'gs': {
              const g = look(get(res, 'ExtGState')?.get?.(PDFName.of(vOf(a[0]))))
              const f = get(g, 'Font')
              if (f instanceof PDFArray) {
                const fr = f.get(0)
                s.font = fontInfo(fr instanceof PDFRef ? fr.toString() : look(fr), look(fr))
                s.size = num(look(f.get(1))) ?? 0
              }
              break
            }
            case 'Do': {
              const xr = get(res, 'XObject')?.get?.(PDFName.of(vOf(a[0])))
              const x = look(xr)
              if (x instanceof PDFStream && nameOf(get(x, 'Subtype')) === 'Form') {
                let within = false
                for (let c: Container | null = cont; c && !within; c = c.parent) within = c.st === x
                if (within) {
                  if (!problems.includes(SELF)) problems.push(SELF)
                  break
                }
                if (problems.includes(WALKED) || problems.includes(HELD) || problems.includes(DECODED)) return
                uses.set(x, (uses.get(x) ?? 0) + 1)
                const own = get(x, 'Resources')
                const got = opsOf(x)
                if (got.refused) return
                if (got.failed) problems.push('a form that does not decode')
                const ops = got.ops ?? []
                const fc: Container = {
                  kind: 'form',
                  key: xr instanceof PDFRef ? xr.toString() : `direct${containers.length}`,
                  ref: xr instanceof PDFRef ? xr : null,
                  st: x,
                  pieces: [{ ref: xr instanceof PDFRef ? xr : null, st: x }],
                  ops: [ops],
                  parent: cont,
                  name: vOf(a[0]),
                  res: own ?? res,
                  ownRes: !!own,
                  depth: depth + 1,
                }
                if (!record(COST.event + COST.op)) return
                containers.push(fc)
                events.push({ kind: 'form', cont, pi, oi, child: fc })
                stack.push({ ...s })
                run(fc, own ?? res, s, depth + 1)
                // (the state pushed just above)
                s = stack.pop()!
              } else {
                if (!record(COST.event)) return
                events.push({ kind: 'image', cont, pi, oi })
              }
              break
            }
            case 'Tj':
            case 'TJ':
            case "'":
            case '"': {
              if (o.op === '"') {
                s.Tw = typeof a[0] === 'number' ? a[0] : 0
                s.Tc = typeof a[1] === 'number' ? a[1] : 0
              }
              const arr = o.op === 'TJ' ? a[0] : [a[o.op === '"' ? 2 : 0]]
              // (a show with no font set is PDF.js's to drop, and the walk's: no event, nothing to align or edit)
              if (!s.font) break
              const codes: ShowCode[] = []
              ;(Array.isArray(arr) ? arr : []).forEach((el, ei) => {
                if (typeof el === 'object' && el !== null && !Array.isArray(el) && el.t === 'str')
                  for (const [cs, ce, v] of codesOf(s.font as FontInfo, el.b)) codes.push({ ei, cs, ce, v })
              })
              if (!record(COST.event + COST.code * codes.length)) return
              // (its font set: a show with none breaks above)
              events.push({ kind: 'show', cont, pi, oi, codes, state: { ...s } as ShowState })
              break
            }
            default:
              if (!PAINT.has(o.op) && o.op !== 'BI' && o.op !== 'sh') break
              if (!record(COST.event)) return
              // (a shading painted is no image of alignPage's `images`, which an image's group is aligned by)
              events.push({
                kind: PAINT.has(o.op) ? 'paint' : 'image',
                cont,
                pi,
                oi,
                ...(o.op === 'sh' ? { sh: true } : {}),
              })
          }
        }
      }
    }
    const pc: Container = {
      kind: 'page',
      key: `page${pageIndex + 1}`,
      ref: null,
      st: null,
      pieces,
      ops: [],
      parent: null,
      name: null,
      res,
      ownRes: true,
      depth: 0,
    }
    for (const p of pieces) {
      const got = p.st ? opsOf(p.st) : { ops: [] }
      if (got.failed) problems.push('a content stream that does not decode')
      pc.ops.push(got.ops ?? [])
    }
    containers.unshift(pc)
    if (!problems.includes(HELD) && !problems.includes(DECODED))
      run(pc, res, { font: null, size: 0, Tc: 0, Tw: 0, Tr: 0 }, 0)
    return { page, node, pc, containers, events, uses, problems, walked, held, bytes: bytesHeld }
  }

  /**
   * One page against PDF.js's reading of it: `facts` (alignOf's, what the reading shows and paints), or PDF.js's
   * operator list itself (alignPage(i, OPS, opList), read by alignOf here). Returns { ok, why, walk, shows (the walk's
   * text-showing events by n), paints (its painting operators by m, null where they do not align), images (its images painted,
   * an XObject's `Do` or an inline image, by j, as many as the reading's: null where they are not, or the facts count none), shadings (its `sh` alike) }. The n-th show of the
   * reading must be the n-th showing operator of the walk with as many glyphs, their character codes the same (a glyph
   * with no code compared with none); an annotation's own appearance is not the page's. Any difference refuses the page
   * (`why`): nothing on it is removed
   */
  function alignPage(pageIndex: number, facts: GivenFacts): Aligned
  function alignPage(pageIndex: number, OPS: Record<string, number>, opList: OpList): Aligned
  function alignPage(pageIndex: number, facts: GivenFacts | Record<string, number>, opList?: OpList): Aligned {
    // (with an operator list, its second argument is PDF.js's OPS, as the signatures state)
    if (opList !== undefined) facts = alignOf(facts as Record<string, number>, opList)
    const walk = walkPage(pageIndex)
    const why = [...walk.problems]
    if (encrypted) why.push('an encrypted file')
    const shows = walk.events.filter((e) => e.kind === 'show'),
      paints = walk.events.filter((e) => e.kind === 'paint')
    // (alignment facts, given or read just above, as the signatures state)
    const listed = (facts as GivenFacts).codes
    if (listed.length !== shows.length) why.push(`${shows.length} showing operators walked, ${listed.length} listed`)
    for (let n = 0; n < Math.min(listed.length, shows.length) && why.length < 4; n++) {
      const e = shows[n]!
      if (e.state.font.refused) {
        why.push(`show ${n}: ${e.state.font.refused}`)
        continue
      }
      const gl = listed[n]!
      if (gl.length !== e.codes.length) {
        why.push(`show ${n}: ${e.codes.length} codes, ${gl.length} glyphs`)
        continue
      }
      for (let k = 0; k < gl.length; k++)
        if (gl[k] !== null && gl[k] !== e.codes[k]!.v) {
          why.push(`show ${n}: codes differ`)
          break
        }
    }
    const images = walk.events.filter((e) => e.kind === 'image' && !e.sh),
      shadings = walk.events.filter((e) => e.kind === 'image' && e.sh)
    return {
      ok: why.length === 0,
      why,
      walk,
      shows,
      paints: (facts as GivenFacts).paths === paints.length ? paints : null,
      images:
        Number.isInteger((facts as GivenFacts).images) && (facts as GivenFacts).images === images.length
          ? images
          : null,
      shadings: (facts as GivenFacts).shadings === shadings.length ? shadings : null,
    }
  }

  /** what the remover keeps between pages let go: the decoded streams and the fonts read (a remover kept for a paper's
   *  asks holds the object layer's parse alone between them) */
  const release = () => {
    decoded.clear()
    decodedBytes = 0
    fontCache.clear()
  }

  const walker: Walker = {
    PL,
    numPages: pages.length,
    encrypted,
    walkPage,
    alignPage,
    decode,
    look,
    get,
    nameOf,
    release,
  }
  return loaded ? { ...loaded, ...walker } : walker
}

/**
 * What alignPage reads of PDF.js's operator list of a page (OPS, opList), its alignment facts: `codes`, for each
 * text-showing operation (showText, showSpacedText) outside an annotation's appearance, in order, its glyph objects'
 * character codes (`originalCharCode`; null for a glyph with none, which is not compared; -1 for one that is not a code,
 * which no code equals); `paths`, the number of constructPath operations outside an annotation and a soft mask's group; `images`,
 * the number of images painted there, each image of a repeat or a group PDF.js merged one (ink.ts pageInk's boxes of
 * kind -3, one an image, as many); `shadings`, the number of shadings painted there. The facts are what a
 * remover with no PDF.js aligns a page by: the page is aligned by them exactly as by the list. Pure
 */
export function alignOf(OPS: Record<string, number>, opList: OpList): AlignFacts {
  const reader = alignReader(OPS)
  reader.read(opList.fnArray, opList.argsArray)
  return reader.end()
}

/** alignOf as a reader of the list in pieces (`read(fnArray, argsArray)`, each after the one before, then `end()`: alignOf's facts),
 *  so that no reader holds a page's whole list (ink.ts inkReader, opstream.ts readOps): its count and its state (an annotation's
 *  appearance, a soft mask's group) run on from one piece to the next */
export function alignReader(OPS: Record<string, number>): OpsReader<AlignFacts> {
  const codes: (number | null)[][] = []
  let paths = 0,
    images = 0,
    shadings = 0,
    inAnnot = 0,
    inMask = 0
  const ONE = new Set([
    OPS.paintImageXObject,
    OPS.paintInlineImageXObject,
    OPS.paintImageMaskXObject,
    OPS.paintSolidColorImageMask,
  ])
  // (a soft mask's group: PDF.js lists the content of an ExtGState's /SMask in a group of its own, which no content stream
  // the walk reads paints: not the page's, as an annotation's appearance is not; 2610.19159v1 p3)
  const groups: boolean[] = []
  function read(fnArray: ArrayLike<number>, argsArray: ArrayLike<unknown>): void {
    for (let j = 0; j < fnArray.length; j++) {
      const fn = fnArray[j]
      if (fn === OPS.beginAnnotation) inAnnot++
      else if (fn === OPS.endAnnotation) inAnnot = Math.max(0, inAnnot - 1)
      else if (fn === OPS.beginGroup) {
        const m = !!at(at(argsArray[j], 0), 'smask')
        groups.push(m)
        if (m) inMask++
      } else if (fn === OPS.endGroup) {
        if (groups.pop()) inMask--
      } else if (inAnnot || inMask) continue
      else if (fn === OPS.showText || fn === OPS.showSpacedText) {
        // (the glyphs and numbers shown: an array, as PDF.js gives them; a typed array holds no glyph; any other value is refused
        // with the error reading it gave, `filter` being no function of it)
        const shown = at(argsArray[j], 0) ?? []
        if (!Array.isArray(shown) && !(ArrayBuffer.isView(shown) && !(shown instanceof DataView)))
          throw new TypeError('((intermediate value) ?? []).filter is not a function')
        const gl: object[] = Array.isArray(shown) ? shown.filter((g) => g !== null && typeof g === 'object') : []
        const row: (number | null)[] = new Array(gl.length)
        for (let k = 0; k < gl.length; k++) {
          const c = at(gl[k], 'originalCharCode')
          // (a code is a whole number below 2^32, as the walk splits a string; anything else is compared and never equal)
          row[k] =
            c === undefined ? null : typeof c === 'number' && Number.isInteger(c) && c >= 0 && c < CODE_LIMIT ? c : -1
        }
        codes.push(row)
      } else if (fn === OPS.constructPath) paths++
      else if (ONE.has(fn)) images++
      else if (fn === OPS.shadingFill) shadings++
      else if (fn === OPS.paintImageXObjectRepeat)
        images += Math.floor(Number(at(at(argsArray[j], 3), 'length') ?? 0) / 2)
      else if (fn === OPS.paintImageMaskXObjectRepeat)
        images += Math.floor(Number(at(at(argsArray[j], 5), 'length') ?? 0) / 2)
      else if (fn === OPS.paintImageMaskXObjectGroup) {
        const group = at(argsArray[j], 0)
        images += Array.isArray(group) ? group.length : 0
      } else if (fn === OPS.paintInlineImageXObjectGroup) {
        const group = at(argsArray[j], 1)
        images += Array.isArray(group) ? group.length : 0
      }
    }
  }
  return { read, end: () => ({ codes, paths, images, shadings }) }
}
/** a character code is below this (four bytes at most, as codesOf reads one) */
const CODE_LIMIT = 2 ** 32
