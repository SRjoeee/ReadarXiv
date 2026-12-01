// The translation policy: which producers a host ranks for each target, which one translates a paper at its first open,
// which language models upgrade it, and the limits they run under. One JSON document read by one schema; it holds names
// and aliases, never a key. A host reads a new document with `parsePolicy` and a stored one with `readPolicy` (a field
// added since the first stored shape read as its default, `POLICY_DEFAULTS`; the document judged alone, never by a
// check), and asks `targetPolicyOf` for a target's part. Targets are an open string here: a host narrows them to its own
// table. A refusal is data, never a sentence (the platform's rule: what the core shows is a code the host words): each
// issue its field's path as segments, a code of the closed list `POLICY_ISSUE_CODES` and the params that code states.
//
// A model's check is not a field of the document: it is what the host found when it checked the model, kept beside the
// policy and held to the entry and the sample it has now, so a check made, failed or lapsed changes no version. The host
// gives its answer as `passing` to every function here that decides what a model serves; with none, no model passes (a
// host that forgets it serves free chains alone). A new document is refused where a named target ranks a model the
// answer does not pass; a stored one is read whatever the answer is now, and a model that no longer passes is left out.
//
// What a valid policy promises its reader:
//   - every ranking ends in a free chain, so a paper always has a producer that costs nothing and needs no key;
//   - every producer it names exists in it: a free chain in `free`, a model in `models`;
//   - `fast` is a free chain the ranking holds, and every `upgrade` producer is a model the ranking holds, named in the
//     ranking's order (an upgrade is a mark on a ranked model, with no order of its own), so what either makes can be
//     served;
//   - what preheat may spend a day is within the day's paid budget;
//   - a model a named target ranks passes for that target when a new policy is read; and whatever the host's answer is
//     later, a model serves only the targets it passes for (`effectiveOf` leaves it out of the others, a target's own part
//     as `default`, and names it), so no model translates a target it was not checked on;
//   - a paid model states its prices above zero; a free model runs inside its provider's groups, each of which states a
//     limit in requests or tokens; no number is negative.

import { z } from 'zod'
import { type ProducerId, producerKindOf } from './producers.ts'

/** a target's part of the policy */
export interface TargetPolicy {
  /** best first; the last is a free chain */
  ranking: ProducerId[]
  /** the free chain that translates a paper at its first open */
  fast: ProducerId
  /** the models tried in order for every opened paper; may be empty */
  upgrade: ProducerId[]
}
/** a free chain: its engines in the order they are asked */
export interface FreeEntry {
  id: string
  engines: ('google' | 'microsoft')[]
}
/** a model's check for a target, as a host keeps it beside the policy (no longer a field of the document): whether the
 *  model keeps the translator's contract on a fixed sample (check.ts checkOf) */
export interface ModelCheck {
  at: string
  ok: boolean
  accepted: number
  of: number
  /** the free chain's accepted units on the same sample; `null` for a check recorded before the host kept it */
  free: number | null
  /** what it ran against: the model's identity and the sample's digest (check.ts checkAgainstOf). A host holds it to the
   *  entry and the sample it has now: a check whose `against` differs has lapsed */
  against: string
}
/** whether a model may serve a target: the host's answer (its checks, held to the entry and the sample it has now) */
export type Passing = (model: ModelEntry, target: string) => boolean
/** a language model as a producer; immutable once anything refers to it */
export interface ModelEntry {
  id: string
  provider: string
  model: string
  upstream?: string[]
  shape: 'anthropic-messages' | 'openai-chat'
  json: 'schema' | 'object'
  reasoning?: Record<string, unknown>
  sampling?: Record<string, number>
  billing: { mode: 'paid'; usdPerMTokIn: number; usdPerMTokOut: number } | { mode: 'free' }
}
/** one stated limit of a quota group, per window */
export interface QuotaLimit {
  per: 'minute' | 'day' | 'month' | 'total'
  usd?: number
  requests?: number
  tokens?: number
}
/** what a provider account allows: the keys of one account share one group */
export interface QuotaGroup {
  id: string
  provider: string
  limits: QuotaLimit[]
  /** false: the limits are not confirmed against the provider's console */
  verified: boolean
}
/** a key, by its alias in the gateway: never its value */
export interface KeyEntry {
  alias: string
  group: string
  order: number
  enabled: boolean
}
export interface Policy {
  version: number
  /** no new request to a model while true; what is translated is still served */
  pauseLlm: boolean
  default: TargetPolicy
  /** a target's own part, over `default` */
  targets?: Record<string, TargetPolicy>
  activate: { minOwnShare: number }
  /** paid spend only, a UTC day: all of it, and the part of it preheat may spend (never above the whole) */
  budget: { paidDailyUsd: number; preheatDailyUsd: number }
  free: FreeEntry[]
  models: ModelEntry[]
  groups: QuotaGroup[]
  keys: KeyEntry[]
  upgrades: { inFlight: number }
  /** `paused`: no preheat item is admitted while true, a switch of its own beside `pauseLlm` */
  preheat: { perDay: number; inFlight: number; producers: ProducerId[]; paused: boolean }
}

// ---------------------------------------------------------------- what a refusal states: issues as data

/** a field of the document by its keys and indices from the top: segments, so that a key holding a "." is one */
export type PolicyPath = readonly (string | number)[]

/** every code an issue is reported under, with what it states beside its path. A host words an issue by its code, in
 *  its reader's language; no sentence is made here */
export interface PolicyIssueParams {
  // ---- the document's own rules
  /** the value at the path is an earlier entry's: an id, a key's alias, a ranked or upgrade producer, an engine */
  duplicate: { value: string }
  /** a ranking that does not end in a free chain (an empty one has no last) */
  'ranking-not-free-last': Record<string, never>
  /** a producer the policy has neither as a free chain nor as a model */
  'unknown-producer': { producer: string }
  /** a part's `fast` that is not a free chain */
  'fast-not-free': { producer: string }
  /** a part's `fast`, or one of its upgrades, that the part's ranking does not hold */
  'not-in-ranking': { producer: string }
  /** an upgrade that is not a model */
  'upgrade-not-model': { producer: string }
  /** the upgrade at the path is listed after `after`, which it ranks above: an upgrade list is in its ranking's order */
  'upgrade-out-of-order': { producer: string; after: string }
  /** a preheat producer `default`'s ranking does not hold */
  'preheat-not-in-default': { producer: string }
  /** what preheat may spend a day (`value`) above the day's paid budget (`limit`) */
  'preheat-above-paid': { value: number; limit: number }
  /** a key's group the policy has not */
  'unknown-group': { group: string }
  /** a free model whose provider has no quota group */
  'free-model-no-group': { provider: string }
  /** a free model whose provider's group `group` states neither a request nor a token limit */
  'free-model-unbounded': { provider: string; group: string }
  // ---- the host's rule
  /** a model a named target ranks that the host's answer (`passing`) does not pass for that target */
  'no-passing-check': { producer: string; target: string }
  // ---- the document's shape: the schema library's issues, mapped in one place (shapeIssuesOf)
  /** a field the document must state and does not */
  missing: Record<string, never>
  /** a value of another type than its field's */
  'wrong-type': { expected: 'text' | 'number' | 'boolean' | 'object' | 'list' }
  /** a count that is not a whole number */
  'not-an-integer': Record<string, never>
  'below-minimum': { minimum: number; inclusive: boolean }
  'above-maximum': { maximum: number; inclusive: boolean }
  /** a text or a list shorter than `minimum` (characters, entries) */
  'too-short': { minimum: number }
  /** a value that is none of those its field takes */
  'not-one-of': { values: string[] }
  /** a key the document's shape has no field for */
  'unknown-key': Record<string, never>
  /** an id that is not a name: lower-case letters, digits, ".", "_" and "-", a letter or a digit first */
  'not-a-name': Record<string, never>
  /** a producer that is neither `free:<name>` nor `llm:<name>` */
  'not-a-producer': Record<string, never>
  /** an issue of the schema library this package does not map, by its kind: reported, never dropped */
  unmapped: { kind: string }
}
export type PolicyIssueCode = keyof PolicyIssueParams
/** one reason a document is refused: where (its path), why (a code of `POLICY_ISSUE_CODES`) and what with (its params) */
export type PolicyIssue = {
  [C in PolicyIssueCode]: { path: PolicyPath; code: C; params: PolicyIssueParams[C] }
}[PolicyIssueCode]

/** every code once: the compiler holds this table to `PolicyIssueParams` both ways (a code missing or extra fails it) */
const CODES: { readonly [C in PolicyIssueCode]: true } = {
  duplicate: true,
  'ranking-not-free-last': true,
  'unknown-producer': true,
  'fast-not-free': true,
  'not-in-ranking': true,
  'upgrade-not-model': true,
  'upgrade-out-of-order': true,
  'preheat-not-in-default': true,
  'preheat-above-paid': true,
  'unknown-group': true,
  'free-model-no-group': true,
  'free-model-unbounded': true,
  'no-passing-check': true,
  missing: true,
  'wrong-type': true,
  'not-an-integer': true,
  'below-minimum': true,
  'above-maximum': true,
  'too-short': true,
  'not-one-of': true,
  'unknown-key': true,
  'not-a-name': true,
  'not-a-producer': true,
  unmapped: true,
}
/** the closed list of codes, for a host to enumerate (its words for each, its tests that every code has them) */
export const POLICY_ISSUE_CODES: readonly PolicyIssueCode[] = Object.keys(CODES) as PolicyIssueCode[]

const issueOf = <C extends PolicyIssueCode>(path: PolicyPath, code: C, params: PolicyIssueParams[C]): PolicyIssue =>
  ({ path, code, params }) as PolicyIssue

/** an issue as one line for a host's logs, made from its data alone: its path joined by ".", its code, its params as
 *  JSON. Not a sentence and not to be read back: a host words an issue by its code and reads its path as segments */
export function issueLineOf(i: PolicyIssue): string {
  const params = Object.keys(i.params).length === 0 ? '' : ` ${JSON.stringify(i.params)}`
  return `${i.path.join('.') || '(policy)'}: ${i.code}${params}`
}

// ---------------------------------------------------------------- the schema of each part

const NAME = /^[a-z0-9][a-z0-9._-]*$/
// (a check of ours carries its code in its params: shapeIssuesOf reads it there)
const name = z.string().refine((s) => NAME.test(s), { params: { code: 'not-a-name' } })
const label = z.string().min(1)
const count = z.number().int().nonnegative()
const amount = z.number().nonnegative()
const price = z.number().positive()
const producer = z.custom<ProducerId>((v) => typeof v === 'string' && producerKindOf(v) !== null, {
  params: { code: 'not-a-producer' },
})

const TargetPolicySchema = z.strictObject({ ranking: z.array(producer), fast: producer, upgrade: z.array(producer) })
const ENGINES = ['google', 'microsoft'] as const
// (an engine named twice is a rule across a list's entries, checkPolicy's, reported at the second)
const FreeEntrySchema = z.strictObject({ id: name, engines: z.array(z.enum(ENGINES)).min(1) })
const ModelEntrySchema = z.strictObject({
  id: name,
  provider: label,
  model: label,
  upstream: z.array(label).optional(),
  shape: z.enum(['anthropic-messages', 'openai-chat']),
  json: z.enum(['schema', 'object']),
  reasoning: z.record(z.string(), z.unknown()).optional(),
  sampling: z.record(z.string(), z.number()).optional(),
  billing: z.discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('paid'), usdPerMTokIn: price, usdPerMTokOut: price }),
    z.strictObject({ mode: z.literal('free') }),
  ]),
})
const QuotaGroupSchema = z.strictObject({
  id: label,
  provider: label,
  limits: z.array(
    z.strictObject({
      per: z.enum(['minute', 'day', 'month', 'total']),
      usd: amount.optional(),
      requests: count.optional(),
      tokens: count.optional(),
    }),
  ),
  verified: z.boolean(),
})
const KeyEntrySchema = z.strictObject({ alias: label, group: label, order: count, enabled: z.boolean() })

// ---------------------------------------------------------------- the rules across parts

type Report = <C extends PolicyIssueCode>(path: PolicyPath, code: C, params: PolicyIssueParams[C]) => void

/** a later entry whose id an earlier one has */
function unique<T>(entries: readonly T[], idOf: (e: T) => string, path: PolicyPath, field: string, report: Report) {
  const seen = new Set<string>()
  entries.forEach((e, i) => {
    if (seen.has(idOf(e))) report([...path, i, field], 'duplicate', { value: idOf(e) })
    seen.add(idOf(e))
  })
}

const tailOf = (id: ProducerId): string => id.slice(id.indexOf(':') + 1)
const own = <T>(rec: Record<string, T> | undefined, key: string): T | undefined =>
  rec !== undefined && Object.hasOwn(rec, key) ? rec[key] : undefined
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** whether `id` may serve `target` by the host's answer: a free chain always; a model of the policy only where the host
 *  passes it, and never where the host gives no answer */
function servesFor(p: Pick<Policy, 'models'>, id: ProducerId, target: string, passing: Passing | undefined): boolean {
  if (producerKindOf(id) !== 'llm') return true
  const m = p.models.find((e) => e.id === tailOf(id))
  return m !== undefined && passing?.(m, target) === true
}

function checkTarget(p: Policy, t: TargetPolicy, path: PolicyPath, report: Report) {
  const exists = (id: ProducerId) =>
    producerKindOf(id) === 'free' ? p.free.some((e) => e.id === tailOf(id)) : p.models.some((e) => e.id === tailOf(id))
  const last = t.ranking.at(-1)
  if (last === undefined || producerKindOf(last) !== 'free') report([...path, 'ranking'], 'ranking-not-free-last', {})
  t.ranking.forEach((id, i) => {
    if (!exists(id)) report([...path, 'ranking', i], 'unknown-producer', { producer: id })
    if (t.ranking.indexOf(id) !== i) report([...path, 'ranking', i], 'duplicate', { value: id })
  })
  if (producerKindOf(t.fast) !== 'free') report([...path, 'fast'], 'fast-not-free', { producer: t.fast })
  else if (!exists(t.fast)) report([...path, 'fast'], 'unknown-producer', { producer: t.fast })
  else if (!t.ranking.includes(t.fast)) report([...path, 'fast'], 'not-in-ranking', { producer: t.fast })
  t.upgrade.forEach((id, i) => {
    if (producerKindOf(id) !== 'llm') report([...path, 'upgrade', i], 'upgrade-not-model', { producer: id })
    else if (!t.ranking.includes(id)) report([...path, 'upgrade', i], 'not-in-ranking', { producer: id })
    if (t.upgrade.indexOf(id) !== i) report([...path, 'upgrade', i], 'duplicate', { value: id })
  })
  // an upgrade is a mark on a ranked model, so the list has no order of its own: the ranking's
  let before: ProducerId | undefined
  for (const [i, id] of t.upgrade.entries()) {
    if (!t.ranking.includes(id)) continue
    if (before !== undefined && t.ranking.indexOf(id) < t.ranking.indexOf(before)) {
      report([...path, 'upgrade', i], 'upgrade-out-of-order', { producer: id, after: before })
      break
    }
    before = id
  }
}

function checkPolicy(p: Policy, report: Report) {
  unique(p.free, (e) => e.id, ['free'], 'id', report)
  unique(p.models, (e) => e.id, ['models'], 'id', report)
  unique(p.groups, (e) => e.id, ['groups'], 'id', report)
  unique(p.keys, (e) => e.alias, ['keys'], 'alias', report)
  p.free.forEach((f, i) => {
    f.engines.forEach((e, j) => {
      if (f.engines.indexOf(e) !== j) report(['free', i, 'engines', j], 'duplicate', { value: e })
    })
  })
  checkTarget(p, p.default, ['default'], report)
  for (const target of Object.keys(p.targets ?? {})) {
    const t = own(p.targets, target)
    if (t) checkTarget(p, t, ['targets', target], report)
  }
  p.preheat.producers.forEach((id, i) => {
    if (!p.default.ranking.includes(id)) report(['preheat', 'producers', i], 'preheat-not-in-default', { producer: id })
  })
  if (p.budget.preheatDailyUsd > p.budget.paidDailyUsd)
    report(['budget', 'preheatDailyUsd'], 'preheat-above-paid', {
      value: p.budget.preheatDailyUsd,
      limit: p.budget.paidDailyUsd,
    })
  p.keys.forEach((k, i) => {
    if (!p.groups.some((g) => g.id === k.group)) report(['keys', i, 'group'], 'unknown-group', { group: k.group })
  })
  // a free model runs inside its provider's groups, each stating a request or a token limit
  p.models.forEach((m, i) => {
    if (m.billing.mode !== 'free') return
    const groups = p.groups.filter((g) => g.provider === m.provider)
    const open = groups.find((g) => !g.limits.some((l) => l.requests !== undefined || l.tokens !== undefined))
    if (groups.length === 0) report(['models', i], 'free-model-no-group', { provider: m.provider })
    else if (open) report(['models', i], 'free-model-unbounded', { provider: m.provider, group: open.id })
  })
}

/** the rule that reads the host's answer: a model a named target ranks passes for that target (a model the policy has
 *  not is reported once, by the document's own rules, as unknown) */
function checkPassing(p: Policy, passing: Passing | undefined, report: Report) {
  for (const target of Object.keys(p.targets ?? {}))
    own(p.targets, target)?.ranking.forEach((id, i) => {
      const known = producerKindOf(id) !== 'llm' || p.models.some((m) => m.id === tailOf(id))
      if (known && !servesFor(p, id, target, passing))
        report(['targets', target, 'ranking', i], 'no-passing-check', { producer: id, target })
    })
}

const PolicyShape = z.strictObject({
  version: count,
  pauseLlm: z.boolean(),
  default: TargetPolicySchema,
  targets: z.record(z.string(), TargetPolicySchema).optional(),
  activate: z.strictObject({ minOwnShare: z.number().gt(0).lte(1) }),
  budget: z.strictObject({ paidDailyUsd: amount, preheatDailyUsd: amount }),
  free: z.array(FreeEntrySchema),
  models: z.array(ModelEntrySchema),
  groups: z.array(QuotaGroupSchema),
  keys: z.array(KeyEntrySchema),
  upgrades: z.strictObject({ inFlight: count }),
  preheat: z.strictObject({ perDay: count, inFlight: count, producers: z.array(producer), paused: z.boolean() }),
})

/** the policy's schema: each part's shape, then the rules across parts that the document holds by itself (run only on a
 *  policy whose parts are whole), for a host that needs the schema itself. A rule's issue carries its code as its
 *  message and `{ code, params }` as its params; the shape's issues are the schema library's own, and the judgement as
 *  data is `parsePolicy`'s and `readPolicy`'s. The one rule that reads a host's answer, a ranked model's check, is
 *  `parsePolicy`'s */
export const PolicySchema: z.ZodType<Policy> = PolicyShape.superRefine((p, ctx) =>
  checkPolicy(p, (path, code, params) =>
    ctx.addIssue({ code: 'custom', path: [...path], message: code, params: { code, params } }),
  ),
)

/** zod's `invalid_type` names for the types the document holds, in this package's terms */
const EXPECTED: Record<string, PolicyIssueParams['wrong-type']['expected']> = {
  string: 'text',
  number: 'number',
  boolean: 'boolean',
  object: 'object',
  record: 'object',
  array: 'list',
}

/** whether the input lacks the field a path names: the path's parent is an object without that key */
function absentAt(v: unknown, path: PolicyPath): boolean {
  const last = path.at(-1)
  if (last === undefined) return false
  let at: unknown = v
  for (const k of path.slice(0, -1)) at = Array.isArray(at) ? at[Number(k)] : isRecord(at) ? at[String(k)] : undefined
  return isRecord(at) && !Object.hasOwn(at, String(last))
}

/** one issue of the schema library (zod) as this package's issues (one for each unknown key): the one place its kinds
 *  are mapped. zod reports an absent field by its validator's own kind (a type's, an enum's, a check's, a
 *  discriminator's), so absence is read first, from the input at the path: a field the input lacks is `missing`,
 *  whatever kind reported it (an unknown key's path is its object, which is there). A kind, or a case of a kind, not
 *  mapped here is `unmapped`, with the kind: never dropped, never a sentence */
export function shapeIssuesOf(input: unknown, i: z.core.$ZodIssue): PolicyIssue[] {
  const path = i.path.map((k) => (typeof k === 'number' ? k : String(k)))
  if (i.code !== 'unrecognized_keys' && absentAt(input, path)) return [issueOf(path, 'missing', {})]
  switch (i.code) {
    case 'unrecognized_keys':
      return i.keys.map((k) => issueOf([...path, k], 'unknown-key', {}))
    case 'invalid_type': {
      if (i.expected === 'int') return [issueOf(path, 'not-an-integer', {})]
      const expected = own(EXPECTED, i.expected)
      if (expected) return [issueOf(path, 'wrong-type', { expected })]
      break
    }
    case 'too_small':
      if (i.origin === 'number' || i.origin === 'int')
        return [issueOf(path, 'below-minimum', { minimum: Number(i.minimum), inclusive: i.inclusive === true })]
      if (i.origin === 'string' || i.origin === 'array')
        return [issueOf(path, 'too-short', { minimum: Number(i.minimum) })]
      break
    case 'too_big':
      if (i.origin === 'number' || i.origin === 'int')
        return [issueOf(path, 'above-maximum', { maximum: Number(i.maximum), inclusive: i.inclusive === true })]
      break
    case 'invalid_value':
      return [issueOf(path, 'not-one-of', { values: i.values.map(String) })]
    case 'invalid_union':
      // (a discriminated union's: no option has the discriminator's value)
      if ('options' in i && i.options !== undefined)
        return [issueOf(path, 'not-one-of', { values: i.options.map(String) })]
      break
    case 'custom': {
      const code: unknown = i.params?.code
      if (code === 'not-a-producer' || code === 'not-a-name') return [issueOf(path, code, {})]
      break
    }
  }
  return [issueOf(path, 'unmapped', { kind: i.code })]
}

/** a new policy read, or every reason it is refused as data (`PolicyIssue`: its path, its code, its params): its parts'
 *  shapes, then every rule across them at once, the host's answer (`passing`) among them; with no `passing`, a named
 *  target that ranks a model is refused */
export function parsePolicy(
  v: unknown,
  ctx: { passing?: Passing } = {},
): { ok: true; policy: Policy } | { ok: false; issues: PolicyIssue[] } {
  return judged(v, ctx)
}

/** the document's shapes and its own rules, and the host's rule where a host is given */
function judged(v: unknown, host: { passing?: Passing } | null): ReturnType<typeof parsePolicy> {
  const r = PolicyShape.safeParse(v)
  if (!r.success) return { ok: false, issues: r.error.issues.flatMap((i) => shapeIssuesOf(v, i)) }
  const issues: PolicyIssue[] = []
  const report: Report = (path, code, params) => issues.push(issueOf(path, code, params))
  checkPolicy(r.data, report)
  if (host) checkPassing(r.data, host.passing, report)
  return issues.length === 0 ? { ok: true, policy: r.data } : { ok: false, issues }
}

/** the fields added after the first shape a store kept, each with its default: a stored document lacking one reads as
 *  its default, so no stored version is ever rewritten. A path is the field's keys joined by "."; "*" stands for every
 *  element of a list and every value of a record on the way. Empty while the shape is the first one stored; the
 *  package's tests hold every field of the schema to that first shape or to this list, so a field added later with no
 *  default fails them (a new document still states every field: `parsePolicy` applies none) */
export const POLICY_DEFAULTS: readonly { path: string; value: unknown }[] = []

/** `v` with `value` where the field at `keys` is missing; whatever is not of the shape the path walks is left as it is,
 *  for the schema to name */
function withField(v: unknown, keys: readonly string[], value: unknown): unknown {
  const [key, ...rest] = keys
  if (key === undefined) return v
  if (key === '*') {
    if (Array.isArray(v)) return v.map((e) => withField(e, rest, value))
    if (isRecord(v)) return Object.fromEntries(Object.entries(v).map(([k, e]) => [k, withField(e, rest, value)]))
    return v
  }
  if (!isRecord(v)) return v
  if (rest.length === 0) return Object.hasOwn(v, key) ? v : { ...v, [key]: JSON.parse(JSON.stringify(value)) }
  return Object.hasOwn(v, key) ? { ...v, [key]: withField(v[key], rest, value) } : v
}

/** a stored document with each of `defaults` applied where its field is missing; the document itself is not changed */
export function withDefaults(v: unknown, defaults: readonly { path: string; value: unknown }[]): unknown {
  return defaults.reduce((doc, d) => withField(doc, d.path.split('.'), d.value), v)
}

/** a stored document read under the current schema: `POLICY_DEFAULTS` applied, then the document judged alone (its
 *  shapes and its own rules). No fact outside it enters: whether a model may be used is `effectiveOf`'s and `plan`'s,
 *  from the current `passing`, so a check that lapses takes its model out of use and never makes the stored policy
 *  unreadable (which would take every target down with one model's check) */
export function readPolicy(v: unknown): ReturnType<typeof parsePolicy> {
  return judged(withDefaults(v, POLICY_DEFAULTS), null)
}

/** a producer a target's part leaves out, and why: a model the host does not pass for the target */
export interface Dropped {
  producer: ProducerId
  why: 'no-check'
}

/** a target's part and what it left out: its own where the policy names it, else `default`, less the models the host's
 *  `passing` does not pass for the target (all of them where it gives none), each named once in `dropped`, so that
 *  nothing is left out silently. A target's own part is held to the answer too: a check changes with no new version, so
 *  a model that passed when the policy was read may not pass now */
export function effectiveOf(
  p: Policy,
  target: string,
  ctx: { passing?: Passing } = {},
): { policy: TargetPolicy; dropped: Dropped[] } {
  const t = own(p.targets, target) ?? p.default
  const served = (id: ProducerId) => servesFor(p, id, target, ctx.passing)
  const left = [...new Set([...t.ranking, ...t.upgrade].filter((id) => !served(id)))]
  if (left.length === 0) return { policy: t, dropped: [] }
  return {
    policy: { ranking: t.ranking.filter(served), fast: t.fast, upgrade: t.upgrade.filter(served) },
    dropped: left.map((producer) => ({ producer, why: 'no-check' })),
  }
}

/** a target's part: `effectiveOf`'s policy */
export function targetPolicyOf(p: Policy, target: string, ctx: { passing?: Passing } = {}): TargetPolicy {
  return effectiveOf(p, target, ctx).policy
}
