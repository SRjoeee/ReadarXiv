// The model check (DESIGN §8, a host's LLM translator): a fixed, versioned sample of units through a model, judged
// against the free chain on the same sample. It shows a model keeps the translator's contract; it says nothing about
// quality. Beside its pass line it reports, by unit kind, the replies that came back as their source went, the free
// chain's beside the model's for the same units: an accepted reply may be the source itself (a title left in English),
// which the pass line does not see. The sample is the host's file (papers of mixed licences stay out of this
// repository); its schema, its digest and the pass line are here. A check is stored with what it ran against, and lapses
// when the entry, the prompt, the wire or the sample changes: the model's identity holds the first three, the sample's
// digest the last.
import { z } from 'zod'
import { textOf } from './accept.ts'
import { llmIdentityOf } from './adapters/llm.ts'
import type { LlmEntry } from './adapters/llm-shapes.ts'
import type { Lang, Piece, Result, UnitIn } from './contract.ts'
import { sha256Hex } from './sha256.ts'

/** the check's fixed sample (the host's file): a version, the target, the units */
export interface CheckSample {
  v: 1
  target: Lang
  units: readonly UnitIn[]
}

const flag = z.union([z.boolean(), z.literal(1)]).optional()
const PieceSchema: z.ZodType<Piece> = z.lazy(() =>
  z.union([
    z.strictObject({ t: z.literal('text'), s: z.string() }),
    z.strictObject({
      t: z.literal('el'),
      id: z.string(),
      kind: z.string(),
      stop: z.string().optional(),
      alone: z.boolean().optional(),
      reads: z.string().optional(),
      silent: flag,
      newblock: flag,
      after: z.string().optional(),
      name: z.string().optional(),
      nameLang: z.string().optional(),
      text: z.string().optional(),
    }),
    z.strictObject({
      t: z.literal('span'),
      id: z.string(),
      style: z.string(),
      must: flag,
      stop: z.string().optional(),
      content: z.array(PieceSchema),
    }),
  ]),
)
const UnitInSchema: z.ZodType<UnitIn> = z.strictObject({
  id: z.string(),
  kind: z.string().optional(),
  content: z.array(PieceSchema),
  sentences: z.boolean().optional(),
  entry: z.boolean().optional(),
  strict: z.boolean().optional(),
})
export const CheckSampleSchema: z.ZodType<CheckSample> = z.strictObject({
  v: z.literal(1),
  target: z.string().min(1),
  units: z.array(UnitInSchema).min(1),
})

/** a value as JSON with its objects' keys sorted */
const canonical = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canonical).join(',')}]`
    : typeof v === 'object' && v !== null
      ? `{${Object.keys(v)
          .sort()
          .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
          .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
          .join(',')}}`
      : JSON.stringify(v)

/** sha256 of the sample's canonical JSON (its objects' keys sorted): the same sample, however its file orders its keys */
export function sampleDigestOf(s: CheckSample): string {
  return sha256Hex(canonical(s))
}

/** what a check ran against: the model's identity and the sample's digest; a check whose `against` differs has lapsed */
export function checkAgainstOf(entry: LlmEntry, sampleDigest: string): string {
  return `${llmIdentityOf(entry)}|${sampleDigest}`
}

/** of one unit kind in the sample (`-` the units that state none): its units, and how many replies of each side came back
 *  equal to their source */
export interface Unchanged {
  of: number
  model: number
  free: number
}

/** a unit's or a reply's text as a check compares them: its text pieces alone (an element aside), white space as one and
 *  its ends trimmed */
const plainOf = (content: Parameters<typeof textOf>[0]): string => textOf(content).replace(/\s+/g, ' ').trim()

/** the pass line: the share of the sample the model's chain accepted (after one re-ask; `by` its identity
 *  or `runs:` it) is not below the free chain's on the same sample. Beside it, not in it: `unchanged`, by the kind of each
 *  unit of `units` (the sample's), the replies of each side whose text is the source's */
export function checkOf(o: {
  model: readonly Result[]
  free: readonly Result[]
  of: number
  identity: string
  units: readonly UnitIn[]
}): {
  ok: boolean
  accepted: number
  of: number
  free: number
  unchanged: Record<string, Unchanged>
} {
  const mine = (r: Result | undefined): r is Result & { ok: true } =>
    !!r?.ok && (r.by === o.identity || r.by === `runs:${o.identity}`)
  // (a unit no translator is asked for, `self`, counts for neither side: the model's never counts it either)
  const theirs = (r: Result | undefined): r is Result & { ok: true } => !!r?.ok && r.by !== 'self'
  const accepted = o.model.filter(mine).length
  const free = o.free.filter(theirs).length
  const model = new Map(o.model.map((r) => [r.id, r]))
  const chain = new Map(o.free.map((r) => [r.id, r]))
  const unchanged = new Map<string, Unchanged>()
  for (const u of o.units) {
    const k = u.kind ?? '-'
    const c = unchanged.get(k) ?? { of: 0, model: 0, free: 0 }
    unchanged.set(k, c)
    c.of++
    const source = plainOf(u.content)
    const m = model.get(u.id)
    const f = chain.get(u.id)
    if (mine(m) && plainOf(m.content) === source) c.model++
    if (theirs(f) && plainOf(f.content) === source) c.free++
  }
  return { ok: accepted >= free, accepted, of: o.of, free, unchanged: Object.fromEntries(unchanged) }
}
