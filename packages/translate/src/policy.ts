// The translation policy: which producers a host ranks for each target, which one translates a paper at its first open,
// which language models upgrade it, and the limits they run under. One JSON document read by one schema; it holds names
// and aliases, never a key. A host reads a new document with `parsePolicy`, which states every refusal by the field it
// names, and a stored one with `readPolicy` (a field added since the first stored shape read as its default,
// `POLICY_DEFAULTS`; the document judged alone, never by a check), and asks `targetPolicyOf` for a target's part.
// Targets are an open string here: a host narrows them to its own table.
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

// ---------------------------------------------------------------- the schema of each part

const name = z.string().regex(/^[a-z0-9][a-z0-9._-]*$/, 'a name of lower-case letters, digits, ".", "_" and "-"')
const label = z.string().min(1)
const count = z.number().int().nonnegative()
const amount = z.number().nonnegative()
const price = z.number().positive()
const producer = z.custom<ProducerId>((v) => typeof v === 'string' && producerKindOf(v) !== null, {
  error: 'a producer: `free:<name>` or `llm:<name>`',
})

const TargetPolicySchema = z.strictObject({ ranking: z.array(producer), fast: producer, upgrade: z.array(producer) })
const ENGINES = ['google', 'microsoft'] as const
const FreeEntrySchema = z.strictObject({
  id: name,
  engines: z
    .array(z.enum(ENGINES))
    .min(1)
    .refine((a) => new Set(a).size === a.length, 'each engine once'),
})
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

type Path = (string | number)[]
type Report = (path: Path, message: string) => void

/** a later entry whose id an earlier one has */
function unique<T>(entries: readonly T[], idOf: (e: T) => string, path: Path, field: string, report: Report) {
  const seen = new Set<string>()
  entries.forEach((e, i) => {
    if (seen.has(idOf(e))) report([...path, i, field], `the ${field} "${idOf(e)}" is an earlier entry's`)
    seen.add(idOf(e))
  })
}

const tailOf = (id: ProducerId): string => id.slice(id.indexOf(':') + 1)
const own = <T>(rec: Record<string, T> | undefined, key: string): T | undefined =>
  rec !== undefined && Object.hasOwn(rec, key) ? rec[key] : undefined

/** whether `id` may serve `target` by the host's answer: a free chain always; a model of the policy only where the host
 *  passes it, and never where the host gives no answer */
function servesFor(p: Pick<Policy, 'models'>, id: ProducerId, target: string, passing: Passing | undefined): boolean {
  if (producerKindOf(id) !== 'llm') return true
  const m = p.models.find((e) => e.id === tailOf(id))
  return m !== undefined && passing?.(m, target) === true
}

function checkTarget(p: Policy, t: TargetPolicy, path: Path, report: Report) {
  const exists = (id: ProducerId) =>
    producerKindOf(id) === 'free' ? p.free.some((e) => e.id === tailOf(id)) : p.models.some((e) => e.id === tailOf(id))
  const last = t.ranking.at(-1)
  if (last === undefined || producerKindOf(last) !== 'free')
    report([...path, 'ranking'], 'the last producer of a ranking is a free chain')
  t.ranking.forEach((id, i) => {
    if (!exists(id)) report([...path, 'ranking'], `"${id}" is no producer of this policy`)
    if (t.ranking.indexOf(id) !== i) report([...path, 'ranking'], `"${id}" is ranked twice`)
  })
  if (producerKindOf(t.fast) !== 'free') report([...path, 'fast'], 'the fast producer is a free chain')
  else if (!exists(t.fast)) report([...path, 'fast'], `"${t.fast}" is no producer of this policy`)
  else if (!t.ranking.includes(t.fast)) report([...path, 'fast'], `"${t.fast}" is not in the ranking`)
  t.upgrade.forEach((id, i) => {
    if (producerKindOf(id) !== 'llm') report([...path, 'upgrade'], `"${id}" is not a model`)
    else if (!t.ranking.includes(id)) report([...path, 'upgrade'], `"${id}" is not in the ranking`)
    if (t.upgrade.indexOf(id) !== i) report([...path, 'upgrade'], `"${id}" is named twice`)
  })
  // an upgrade is a mark on a ranked model, so the list has no order of its own: the ranking's
  const ranked = t.upgrade.filter((id) => t.ranking.includes(id))
  for (let i = 1; i < ranked.length; i++) {
    const [before, after] = [ranked[i - 1] as ProducerId, ranked[i] as ProducerId]
    if (t.ranking.indexOf(after) < t.ranking.indexOf(before)) {
      report([...path, 'upgrade'], `"${after}" ranks above "${before}": an upgrade list is in its ranking's order`)
      break
    }
  }
}

function checkPolicy(p: Policy, report: Report) {
  unique(p.free, (e) => e.id, ['free'], 'id', report)
  unique(p.models, (e) => e.id, ['models'], 'id', report)
  unique(p.groups, (e) => e.id, ['groups'], 'id', report)
  unique(p.keys, (e) => e.alias, ['keys'], 'alias', report)
  checkTarget(p, p.default, ['default'], report)
  for (const target of Object.keys(p.targets ?? {})) {
    const t = own(p.targets, target)
    if (t) checkTarget(p, t, ['targets', target], report)
  }
  p.preheat.producers.forEach((id, i) => {
    if (!p.default.ranking.includes(id)) report(['preheat', 'producers', i], `"${id}" is not in the default ranking`)
  })
  if (p.budget.preheatDailyUsd > p.budget.paidDailyUsd)
    report(['budget', 'preheatDailyUsd'], "above the day's paid budget")
  p.keys.forEach((k, i) => {
    if (!p.groups.some((g) => g.id === k.group)) report(['keys', i, 'group'], `"${k.group}" is no group of this policy`)
  })
  p.models.forEach((m, i) => {
    if (m.billing.mode !== 'free') return
    const groups = p.groups.filter((g) => g.provider === m.provider)
    const bounded = (g: QuotaGroup) => g.limits.some((l) => l.requests !== undefined || l.tokens !== undefined)
    if (groups.length === 0 || !groups.every(bounded))
      report(['models', i], `a free model runs inside its provider's groups, each stating a request or a token limit`)
  })
}

/** the rule that reads the host's answer: a model a named target ranks passes for that target */
function checkPassing(p: Policy, passing: Passing | undefined, report: Report) {
  for (const target of Object.keys(p.targets ?? {}))
    for (const id of own(p.targets, target)?.ranking ?? [])
      if (!servesFor(p, id, target, passing))
        report(['targets', target, 'ranking'], `"${id}" has no passing check for "${target}"`)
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
 *  policy whose parts are whole). The one rule that reads a host's answer, a ranked model's check, is `parsePolicy`'s */
export const PolicySchema: z.ZodType<Policy> = PolicyShape.superRefine((p, ctx) =>
  checkPolicy(p, (path, message) => ctx.addIssue({ code: 'custom', path, message })),
)

const pathOf = (path: readonly PropertyKey[]): string => path.map(String).join('.')
const issueOf = (path: readonly PropertyKey[], message: string): string => `${pathOf(path) || '(policy)'}: ${message}`

/** a new policy read, or every reason it is refused, each `<field>: <why>`: its parts' shapes, then every rule across them
 *  at once, the host's answer (`passing`) among them; with no `passing`, a named target that ranks a model is refused */
export function parsePolicy(
  v: unknown,
  ctx: { passing?: Passing } = {},
): { ok: true; policy: Policy } | { ok: false; issues: string[] } {
  return judged(v, ctx)
}

/** the document's shapes and its own rules, and the host's rule where a host is given */
function judged(v: unknown, host: { passing?: Passing } | null): ReturnType<typeof parsePolicy> {
  const r = PolicyShape.safeParse(v)
  if (!r.success) {
    const issues = r.error.issues.flatMap((i) =>
      i.code === 'unrecognized_keys'
        ? i.keys.map((k) => `${pathOf([...i.path, k])}: an unknown key`)
        : [issueOf(i.path, i.message)],
    )
    return { ok: false, issues }
  }
  const issues: string[] = []
  const report: Report = (path, message) => issues.push(issueOf(path, message))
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

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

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
