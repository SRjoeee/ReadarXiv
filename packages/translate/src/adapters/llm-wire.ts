// The LLM wire: the unit as the model reads it, its kind and its text (`writeUnit`, a JSON object the request's units hold
// beside an id). Its text is the tags wire's plan (wire/tags.ts planTags, its void spelling) written with typed tags, the
// 11-06 LLM probe's form, and read back through the tags wire's own reading (google.ts readTagged). An element's slot is
// written `<Ln/>`, its letter its kind's (`<m1/>` a formula, `<c3/>` a citation) and its number the slot's; a span with text
// `<sn>…</sn>`. The letter tells the model what the piece is; the reading goes by the number alone. Its kind is the unit's
// (format's Unit.kind, which unitInOf keeps) named in words (`UNIT_KINDS`): the prompt says what translating means by kind
// (llm-shapes.ts), so a kind is an input of the translation, and it is in the wire whose bytes are the store key. So this
// wire is the LLM adapter's own: the tags wire, its spellings and every digest of the free translators stay as they are,
// and none of them reads a unit's kind (tests/unit-kinds.test.ts).
//
// Read tolerantly first, as the probe measured: a space after `<` or `</` (DeepSeek wrote `< m2/>` and `</ s2>` in 15
// elements), capitals, full-width brackets, a letter other than the one sent (DeepSeek V4.1 1017). A reply whose text is
// under 0.2 of its source's is refused, elements or not: the probe's two units cut short (a bare quote that closed the JSON
// string; half a paragraph left out) were both under 0.2, while the LLM replies' ratio had p05 0.29 and p50 0.35.
import type { KnownKind } from '@readarxiv/format'
import { projectionOf } from '../accept.ts'
import type { OutPiece, Piece, Sentences, Translator, UnitIn } from '../contract.ts'
import { planTags } from '../wire/tags.ts'
import { readTagged } from './google.ts'

/** the letter an element's slot is written with, by its kind; a span with text is `s`; a slot of several elements, of
 *  none, or a boundary marker is `x` (the 11-06 probe's typed tags) */
export const KIND_LETTER: Readonly<Record<string, string>> = Object.freeze({
  math: 'm',
  display: 'd',
  cite: 'c',
  ref: 'r',
  eqref: 'r',
  'note-mark': 'f',
  url: 'u',
})
const OTHER = 'x'
const SPAN = 's'

/** each unit kind the format makes (format's KnownKind, schema.ts), named in words as the model reads it on the wire: the
 *  source reader's, the ink units', a babel name's and the author block's named form (bundle/names.ts NAMED_KIND, a unit's
 *  form whose block names are elements). A kind the format adds is a type error here until it is named */
export const UNIT_KINDS: Readonly<Record<KnownKind, string>> = Object.freeze({
  para: 'paragraph',
  heading: 'heading',
  caption: 'caption',
  footnote: 'footnote',
  cell: 'table cell',
  abstract: 'abstract',
  theorem: 'theorem',
  figure: 'figure text',
  author: 'author',
  affiliation: 'affiliation',
  reference: 'bibliography entry',
  inkheads: 'running head',
  inkcontents: 'table of contents entry',
  inknotes: 'footnote',
  inkorphan: 'text',
  inknames: 'author block',
  inkreferences: 'bibliography entry',
  inkfigures: 'figure text',
  name: 'document part name',
  named: 'text',
})

/** the kind a unit states on the wire: a bibliography's entry (UnitIn.entry: the block names' form of one too) is one,
 *  whatever its kind; else its kind's name, or the kind as the unit states it where the table names none; none where the
 *  unit states none */
function kindOf(unit: UnitIn): string | undefined {
  if (unit.entry) return UNIT_KINDS.reference
  if (unit.kind === undefined) return undefined
  return Object.hasOwn(UNIT_KINDS, unit.kind) ? UNIT_KINDS[unit.kind as KnownKind] : unit.kind
}

/** what the model reads of a unit beside its id: its kind, where it states one, and its typed text */
export interface LlmUnit {
  kind?: string
  text: string
}

/** the unit as the LLM translator writes it: the JSON of its kind (where it states one) and its typed text, the object
 *  the request's units hold beside an id */
export function writeUnit(unit: UnitIn): string {
  const kind = kindOf(unit)
  const text = writeTyped(unit)
  return JSON.stringify(kind === undefined ? { text } : { kind, text })
}

/** a wire writeUnit wrote, read back; null for any other string */
export function readWire(wire: string): LlmUnit | null {
  let v: unknown
  try {
    v = JSON.parse(wire)
  } catch {
    return null
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null
  const { kind, text, ...rest } = v as Record<string, unknown>
  if (typeof text !== 'string' || (kind !== undefined && typeof kind !== 'string') || Object.keys(rest).length)
    return null
  return kind === undefined ? { text } : { kind, text }
}

/** a source of this many projection characters or more is held to the length rule */
const LENGTH_FROM = 200
/** a reply's projection under this share of its source's is a unit cut short */
const LENGTH_FLOOR = 0.2

/** the behaviour digest of writeUnit and readTyped over the tags fixtures, each stating a kind (tests/digests.ts) */
export const LLM_WIRE_DIGEST = '03194b4239cabccc297bbbbf99afea6f59c4bb8f3e48b1a20dcb7d1bb66bb7a0'

const kindsOf = (ps: readonly Piece[], out = new Map<string, string>()): Map<string, string> => {
  for (const p of ps) {
    if (p.t === 'el') out.set(p.id, p.kind)
    else if (p.t === 'span') kindsOf(p.content, out)
  }
  return out
}

/** the tags wire's own tags, as planTags writes them in its void spelling (its texts escape `<` and `>`) */
const VOID_TAGS = /<x id="(\d+)"\/>|<t id="(\d+)">|<\/t>/g

/** the unit's tags plan written typed: `<x id="n"/>` → `<L n/>` written `<Ln/>`, `<t id="n">…</t>` → `<sn>…</sn>` */
export function writeTyped(unit: UnitIn): string {
  const plan = planTags(unit)
  const kinds = kindsOf(unit.content)
  const letterOf = (n: number): string => {
    const slot = plan.slots[n - 1]
    if (slot?.t !== 'void' || slot.out.length !== 1) return OTHER
    const only = slot.out[0] as OutPiece
    return only.t === 'el' ? (KIND_LETTER[kinds.get(only.id) ?? ''] ?? OTHER) : OTHER
  }
  const open: string[] = []
  return plan.wire.replace(VOID_TAGS, (_m, el: string | undefined, sp: string | undefined) => {
    if (el !== undefined) return `<${letterOf(Number(el))}${el}/>`
    if (sp !== undefined) {
      open.push(sp)
      return `<${SPAN}${sp}>`
    }
    return `</${SPAN}${open.pop() ?? ''}>`
  })
}

/** a typed tag as a model may spell it: `<`, `</` or a full-width bracket, spaces anywhere inside, a letter of either
 *  case, the number, `/>` or `>` */
// biome-ignore lint/complexity/useRegexLiterals: Biome's formatter writes a literal's escapes as the full-width characters, which the English gate counts
const LOOSE_TAG = new RegExp(String.raw`[<\uFF1C]\s*(\/?)\s*([A-Za-z])\s*(\d+)\s*(\/?)\s*[>\uFF1E]`, 'g')

/** spellings a model writes for a tag, made the plan's: a space after `<` or `</`, capitals, full-width brackets
 *  (U+FF1C, U+FF1E), a letter other than the one sent (read by number) */
export function normalizeTyped(raw: string): string {
  return raw.replace(
    LOOSE_TAG,
    (_m, close: string, letter: string, n: string, self: string) => `<${close}${letter.toLowerCase()}${n}${self}>`,
  )
}

/** a typed tag after normalizeTyped: a close, a void, an open; any letter (the number says the slot) */
const TYPED_TAG = /<(\/?)[a-z](\d+)(\/?)>/g

/** the reply read back: normalised, rewritten to the void spelling, then `readTagged`; null where it cannot be read, where
 *  a numbered closer does not close the innermost opener still open (crossed tags: the void spelling's closers carry no
 *  number, so the tags reader would close the innermost span and move words into or out of a span), or where its text is
 *  under 0.2 of the source's (projection length, for a source of 200 characters or more) */
export function readTyped(unit: UnitIn, raw: string): { content: OutPiece[]; sentences?: Sentences } | null {
  if (typeof raw !== 'string') return null
  const open: string[] = []
  let crossed = false
  const voids = normalizeTyped(raw).replace(TYPED_TAG, (m, close: string, n: string, self: string) => {
    if (self) return close ? m : `<x id="${n}"/>`
    if (!close) {
      open.push(n)
      return `<t id="${n}">`
    }
    if (open.pop() !== n) crossed = true
    return '</t>'
  })
  if (crossed) return null
  const r = readTagged(unit, voids)
  if (!r) return null
  const source = projectionOf(unit.content).length
  if (source >= LENGTH_FROM && projectionOf(r.content).length < LENGTH_FLOOR * source) return null
  return r
}

/** the LLM wire as a codec: what the LLM adapter writes and reads, and its behaviour digest */
export const llmWire: Pick<Translator, 'write' | 'read' | 'digest'> = {
  write: (unit) => writeUnit(unit),
  read: readTyped,
  digest: LLM_WIRE_DIGEST,
}
