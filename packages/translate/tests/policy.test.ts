import { describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { llmIdentityOf } from '../src/adapters/llm.ts'
import { plan } from '../src/plan.ts'
import {
  effectiveOf,
  issueLineOf,
  type ModelEntry,
  POLICY_DEFAULTS,
  POLICY_ISSUE_CODES,
  type Passing,
  type Policy,
  type PolicyIssue,
  PolicySchema,
  parsePolicy,
  readPolicy,
  shapeIssuesOf,
  type TargetPolicy,
  targetPolicyOf,
  withDefaults,
} from '../src/policy.ts'

/** the smallest valid policy: today's chain, alone, for every target */
const base = (): Policy => ({
  version: 1,
  pauseLlm: false,
  default: { ranking: ['free:default'], fast: 'free:default', upgrade: [] },
  activate: { minOwnShare: 0.95 },
  budget: { paidDailyUsd: 0, preheatDailyUsd: 0 },
  free: [{ id: 'default', engines: ['google', 'microsoft'] }],
  models: [],
  groups: [],
  keys: [],
  upgrades: { inFlight: 2 },
  preheat: { perDay: 100, inFlight: 1, producers: [], paused: false },
})

/** a paid model */
const model = (o: Partial<ModelEntry> = {}): ModelEntry => ({
  id: 'x',
  provider: 'anthropic',
  model: 'claude-haiku',
  shape: 'anthropic-messages',
  json: 'schema',
  billing: { mode: 'paid', usdPerMTokIn: 1, usdPerMTokOut: 5 },
  ...o,
})

/** a host's answer that passes exactly the (model id, target) pairs it is given */
const passes =
  (...pairs: [string, string][]): Passing =>
  (m, target) =>
    pairs.some(([id, t]) => m.id === id && t === target)
/** the host's checks of these tests: model `x` passed for `zh-CN` */
const X_ZH = { passing: passes(['x', 'zh-CN']) }

/** a policy with model `x` ranked first and upgraded to for `zh-CN` */
const withX = (): Policy => {
  const p = base()
  p.models = [model()]
  p.targets = { 'zh-CN': { ranking: ['llm:x', 'free:default'], fast: 'free:default', upgrade: ['llm:x'] } }
  return p
}

/** the issues of a refused policy (the test fails if it is read), under the host's checks of these tests unless given */
const refused = (v: unknown, ctx: { passing?: Passing } = X_ZH): PolicyIssue[] => {
  const r = parsePolicy(v, ctx)
  if (r.ok) throw new Error('read, where a refusal was expected')
  return r.issues
}
/** the issue a host's rule reports for model `x` ranked first by `target` */
const noCheck = (target: string): PolicyIssue => ({
  path: ['targets', target, 'ranking', 0],
  code: 'no-passing-check',
  params: { producer: 'llm:x', target },
})

describe('a policy read: parsePolicy', () => {
  it('reads the smallest valid policy as it is', () => {
    const r = parsePolicy(base())
    expect(r).toEqual({ ok: true, policy: base() })
  })
  it('reads a policy that ranks a model for a named target where the host passes it', () => {
    expect(parsePolicy(withX(), X_ZH).ok).toBe(true)
  })
  it('refuses what is not an object, naming the whole', () => {
    const whole: PolicyIssue = { path: [], code: 'wrong-type', params: { expected: 'object' } }
    expect(refused(null)).toEqual([whole])
    expect(refused('policy')).toEqual([whole])
  })
})

describe("a model's checks are the host's, beside the policy (passing)", () => {
  /** model `x` ranked first for `zh` by a target's own part */
  const zh = (): Policy => {
    const p = base()
    p.models = [model()]
    p.targets = { zh: { ranking: ['llm:x', 'free:default'], fast: 'free:default', upgrade: [] } }
    return p
  }
  it('refuses a document that holds a model check: no longer a field of the document', () => {
    const p = zh() as unknown as { models: Record<string, unknown>[] }
    ;(p.models[0] as Record<string, unknown>).checks = {
      zh: { at: '2026-11-26T00:00:00Z', ok: true, accepted: 40, of: 40, against: 'llm:0123456789abcdef|0' },
    }
    expect(refused(p, { passing: () => true })).toContainEqual({
      path: ['models', 0, 'checks'],
      code: 'unknown-key',
      params: {},
    })
  })
  it("reads a named target that ranks a model the host's passing passes for it, and refuses it where it does not", () => {
    expect(parsePolicy(zh(), { passing: passes(['x', 'zh']) }).ok).toBe(true)
    expect(refused(zh(), { passing: passes(['x', 'ja']) })).toEqual([noCheck('zh')])
  })
  it('passes no model where the host gives no passing: the same refusal (the safe side)', () => {
    expect(refused(zh(), {})).toEqual([noCheck('zh')])
  })
  it('asks the host with the entry the document holds and the target', () => {
    const asked: [ModelEntry, string][] = []
    parsePolicy(zh(), {
      passing: (m, t) => {
        asked.push([m, t])
        return true
      },
    })
    expect(asked).toEqual([[model(), 'zh']])
  })
  it("leaves out of `default` a model the host's passing does not pass for the target, and names it", () => {
    const p = base()
    p.models = [model()]
    p.default = { ranking: ['llm:x', 'free:default'], fast: 'free:default', upgrade: ['llm:x'] }
    const ctx = { passing: passes(['x', 'zh']) }
    expect(parsePolicy(p, ctx).ok).toBe(true)
    expect(effectiveOf(p, 'zh', ctx)).toEqual({ policy: p.default, dropped: [] })
    expect(effectiveOf(p, 'ja', ctx)).toEqual({
      policy: { ranking: ['free:default'], fast: 'free:default', upgrade: [] },
      dropped: [{ producer: 'llm:x', why: 'no-check' }],
    })
  })
  it("leaves out of a named target's own part a model the host no longer passes (a check changes with no new version)", () => {
    const p = zh()
    p.targets = { zh: { ranking: ['llm:x', 'free:default'], fast: 'free:default', upgrade: ['llm:x'] } }
    expect(parsePolicy(p, { passing: passes(['x', 'zh']) }).ok).toBe(true)
    const lapsed = { ranking: ['free:default'], fast: 'free:default', upgrade: [] }
    expect(effectiveOf(p, 'zh', { passing: () => false })).toEqual({
      policy: lapsed,
      dropped: [{ producer: 'llm:x', why: 'no-check' }],
    })
    expect(targetPolicyOf(p, 'zh', { passing: () => false })).toEqual(lapsed)
  })
  it('serves free chains alone, for a named target too, where the host gives no passing', () => {
    const p = zh()
    p.default = { ranking: ['llm:x', 'free:default'], fast: 'free:default', upgrade: ['llm:x'] }
    for (const target of ['zh', 'ja'])
      expect(targetPolicyOf(p, target), target).toEqual({
        ranking: ['free:default'],
        fast: 'free:default',
        upgrade: [],
      })
  })
  it("keeps a model's identity: the staging entry as the schema reads it, its checks gone, is the identity its check ran against", () => {
    const p = base()
    p.models = [
      {
        id: 'haiku-5-5',
        provider: 'anthropic',
        model: 'claude-haiku-5-5',
        shape: 'anthropic-messages',
        json: 'schema',
        reasoning: { thinking: { type: 'disabled' }, effort: 'low' },
        billing: { mode: 'paid', usdPerMTokIn: 0.1, usdPerMTokOut: 0.5 },
      },
    ]
    const r = parsePolicy(p)
    if (!r.ok) throw new Error(r.issues.map(issueLineOf).join('; '))
    // the literal adapters/llm.test.ts holds for the same entry
    expect(llmIdentityOf(r.policy.models[0] as ModelEntry)).toBe('llm:c6c40ee7a1fb4887')
  })
})

describe("a target's policy: targetPolicyOf", () => {
  it("is `default` for a target the policy does not name, the target's own where it does", () => {
    const p = base()
    expect(targetPolicyOf(p, 'ja')).toBe(p.default)
    const ja = { ranking: ['free:default' as const], fast: 'free:default' as const, upgrade: [] }
    p.targets = { ja }
    expect(targetPolicyOf(p, 'ja')).toBe(ja)
    expect(targetPolicyOf(p, 'ko')).toBe(p.default)
  })
  it('leaves out of `default` a model with no passing check for the target it is asked for, and keeps it where it has one', () => {
    const p = base()
    p.models = [model()]
    p.default = { ranking: ['llm:x', 'free:default'], fast: 'free:default', upgrade: ['llm:x'] }
    expect(parsePolicy(p, X_ZH).ok).toBe(true)
    expect(targetPolicyOf(p, 'zh-CN', X_ZH)).toBe(p.default)
    expect(targetPolicyOf(p, 'ja', X_ZH)).toEqual({ ranking: ['free:default'], fast: 'free:default', upgrade: [] })
  })
  it('says what it left out of `default` and why (effectiveOf), its policy the one targetPolicyOf gives', () => {
    const p = base()
    p.models = [model()]
    p.default = { ranking: ['llm:x', 'free:default'], fast: 'free:default', upgrade: ['llm:x'] }
    expect(effectiveOf(p, 'zh-CN', X_ZH)).toEqual({ policy: p.default, dropped: [] })
    expect(effectiveOf(p, 'zh-CN', X_ZH).policy).toBe(targetPolicyOf(p, 'zh-CN', X_ZH))
    const ja = effectiveOf(p, 'ja', X_ZH)
    expect(ja).toEqual({
      policy: { ranking: ['free:default'], fast: 'free:default', upgrade: [] },
      dropped: [{ producer: 'llm:x', why: 'no-check' }],
    })
    expect(ja.policy).toEqual(targetPolicyOf(p, 'ja', X_ZH))
  })
  it("leaves nothing out of a target's own part whose models the host passes, and nothing out of a policy with no model", () => {
    const own = withX()
    expect(effectiveOf(own, 'zh-CN', X_ZH)).toEqual({ policy: own.targets?.['zh-CN'], dropped: [] })
    expect(effectiveOf(base(), 'ja')).toEqual({ policy: base().default, dropped: [] })
  })
})

describe('the shape settled before a version is first stored: the budget, the preheat switch, the upgrade order', () => {
  it('refuses the preheat share it replaced: what preheat may spend is a sum a day', () => {
    const p = base() as unknown as { budget: Record<string, unknown> }
    p.budget.preheatMaxShare = 0.5
    expect(refused(p)).toEqual([{ path: ['budget', 'preheatMaxShare'], code: 'unknown-key', params: {} }])
  })
  it("refuses a preheat sum above the day's paid budget, at its field, and reads one within it", () => {
    const p = base()
    p.budget = { paidDailyUsd: 0.3, preheatDailyUsd: 0.5 }
    expect(refused(p)).toEqual([
      { path: ['budget', 'preheatDailyUsd'], code: 'preheat-above-paid', params: { value: 0.5, limit: 0.3 } },
    ])
    p.budget.preheatDailyUsd = 0.3
    expect(parsePolicy(p).ok).toBe(true)
  })
  it('refuses a new document with no preheat switch: a write states every field', () => {
    const p = base() as unknown as { preheat: Record<string, unknown> }
    delete p.preheat.paused
    expect(refused(p)).toEqual([{ path: ['preheat', 'paused'], code: 'missing', params: {} }])
  })
  it("refuses an upgrade list out of its ranking's order, and reads it in order", () => {
    const p = base()
    p.models = [model({ id: 'a' }), model({ id: 'b' })]
    const zh: TargetPolicy = {
      ranking: ['llm:a', 'llm:b', 'free:default'],
      fast: 'free:default',
      upgrade: ['llm:b', 'llm:a'],
    }
    p.targets = { zh }
    const ctx = { passing: passes(['a', 'zh'], ['b', 'zh']) }
    expect(refused(p, ctx)).toEqual([
      {
        path: ['targets', 'zh', 'upgrade', 1],
        code: 'upgrade-out-of-order',
        params: { producer: 'llm:a', after: 'llm:b' },
      },
    ])
    zh.upgrade = ['llm:a', 'llm:b']
    expect(parsePolicy(p, ctx).ok).toBe(true)
    zh.upgrade = ['llm:b']
    expect(parsePolicy(p, ctx).ok).toBe(true)
  })
})

/** a valid policy with an entry in every list and record, so that a path through any of them reaches a field */
const full = (): Policy => {
  const p = withX()
  p.groups = [{ id: 'g', provider: 'anthropic', limits: [{ per: 'day', requests: 10 }], verified: false }]
  p.keys = [{ alias: 'k1', group: 'g', order: 0, enabled: true }]
  return p
}
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** what a path reaches: its keys joined by ".", "*" every element of a list and every value of a record */
const childrenOf = (v: unknown, key: string): unknown[] =>
  key === '*'
    ? Array.isArray(v)
      ? v
      : isRecord(v)
        ? Object.values(v)
        : []
    : isRecord(v) && Object.hasOwn(v, key)
      ? [v[key]]
      : []
const valuesAt = (v: unknown, path: string): unknown[] =>
  path.split('.').reduce<unknown[]>((at, key) => at.flatMap((x) => childrenOf(x, key)), [v])
/** a document's copy (a document is JSON) */
const copyOf = (v: unknown): unknown => JSON.parse(JSON.stringify(v))
/** a copy of `v` with the field at `path` taken out everywhere the path reaches */
const without = (v: unknown, path: string): unknown => {
  const doc = copyOf(v)
  const keys = path.split('.')
  const last = keys.pop() as string
  for (const o of keys.reduce<unknown[]>((at, key) => at.flatMap((x) => childrenOf(x, key)), [doc]))
    if (isRecord(o)) delete o[last]
  return doc
}

/** every field of the first document a store kept, by path ("*" every element of a list and every value of a record).
 *  Frozen: a field the schema gains later is read from a stored document only through its default in POLICY_DEFAULTS */
const FIRST_SHAPE = [
  'version',
  'pauseLlm',
  'default',
  'default.ranking',
  'default.fast',
  'default.upgrade',
  'targets',
  'targets.*.ranking',
  'targets.*.fast',
  'targets.*.upgrade',
  'activate',
  'activate.minOwnShare',
  'budget',
  'budget.paidDailyUsd',
  'budget.preheatDailyUsd',
  'free',
  'free.*.id',
  'free.*.engines',
  'models',
  'models.*.id',
  'models.*.provider',
  'models.*.model',
  'models.*.upstream',
  'models.*.shape',
  'models.*.json',
  'models.*.reasoning',
  'models.*.sampling',
  'models.*.billing',
  'models.*.billing.mode',
  'models.*.billing.usdPerMTokIn',
  'models.*.billing.usdPerMTokOut',
  'groups',
  'groups.*.id',
  'groups.*.provider',
  'groups.*.limits',
  'groups.*.limits.*.per',
  'groups.*.limits.*.usd',
  'groups.*.limits.*.requests',
  'groups.*.limits.*.tokens',
  'groups.*.verified',
  'keys',
  'keys.*.alias',
  'keys.*.group',
  'keys.*.order',
  'keys.*.enabled',
  'upgrades',
  'upgrades.inFlight',
  'preheat',
  'preheat.perDay',
  'preheat.inFlight',
  'preheat.producers',
  'preheat.paused',
]
const LEAVES = new Set(['string', 'number', 'boolean', 'literal', 'enum', 'custom', 'unknown'])
/** every field a schema reads, by the same paths (a record's keys are no field: its values are walked under "*") */
function fieldsOf(s: z.core.$ZodType, at = '', out = new Set<string>()): Set<string> {
  const def = (s as z.core.$ZodTypes)._zod.def
  const under = (k: string) => (at === '' ? k : `${at}.${k}`)
  if (def.type === 'object')
    for (const [k, v] of Object.entries(def.shape)) {
      out.add(under(k))
      fieldsOf(v, under(k), out)
    }
  else if (def.type === 'optional') fieldsOf(def.innerType, at, out)
  else if (def.type === 'array') fieldsOf(def.element, under('*'), out)
  else if (def.type === 'record') fieldsOf(def.valueType, under('*'), out)
  else if (def.type === 'union') for (const o of def.options) fieldsOf(o, at, out)
  else if (!LEAVES.has(def.type)) throw new Error(`the walk knows no schema of type "${def.type}" (at "${at}")`)
  return out
}

describe('a stored document read under the current schema: readPolicy, POLICY_DEFAULTS', () => {
  it('reads a whole stored document as it is, judged alone: no answer of the host enters', () => {
    expect(readPolicy(full()).ok).toBe(true)
    expect(readPolicy(full())).toEqual(parsePolicy(full(), X_ZH))
  })
  it("never refuses a stored document for a model's check: one lapsed check takes that model out of use, every other target as before", () => {
    const p = base()
    p.models = [model(), model({ id: 'y' })]
    p.default = { ranking: ['llm:y', 'free:default'], fast: 'free:default', upgrade: ['llm:y'] }
    const ja: TargetPolicy = { ranking: ['llm:y', 'free:default'], fast: 'free:default', upgrade: ['llm:y'] }
    p.targets = { zh: { ranking: ['llm:x', 'free:default'], fast: 'free:default', upgrade: ['llm:x'] }, ja }
    // committed while every model passed for the targets that rank it
    const committed = { passing: passes(['x', 'zh'], ['y', 'ja'], ['y', 'ko']) }
    expect(parsePolicy(p, committed).ok).toBe(true)
    // later, x's check for zh lapses; y's still pass
    const now = { passing: passes(['y', 'ja'], ['y', 'ko']) }
    const r = readPolicy(p)
    if (!r.ok) throw new Error(r.issues.map(issueLineOf).join('; '))
    expect(r.policy).toEqual(p)
    expect(effectiveOf(r.policy, 'zh', now)).toEqual({
      policy: { ranking: ['free:default'], fast: 'free:default', upgrade: [] },
      dropped: [{ producer: 'llm:x', why: 'no-check' }],
    })
    expect(plan({ policy: r.policy, target: 'zh', generations: [], passing: now.passing })).toEqual([
      { producer: 'free:default', why: 'fast' },
    ])
    expect(effectiveOf(r.policy, 'ja', now)).toEqual({ policy: ja, dropped: [] })
    expect(effectiveOf(r.policy, 'ko', now)).toEqual({ policy: p.default, dropped: [] })
    expect(plan({ policy: r.policy, target: 'ja', generations: [], passing: now.passing })).toEqual([
      { producer: 'free:default', why: 'fast' },
      { producer: 'llm:y', why: 'upgrade' },
    ])
  })
  it('still refuses a stored document wrong in itself, each issue at its field, and none for a check', () => {
    expect(readPolicy({ ...full(), llmFirst: true })).toEqual({
      ok: false,
      issues: [{ path: ['llmFirst'], code: 'unknown-key', params: {} }],
    })
    const p = full()
    p.budget = { paidDailyUsd: 0.3, preheatDailyUsd: 0.5 }
    p.default = { ranking: ['free:default', 'llm:x'], fast: 'free:default', upgrade: [] }
    expect(readPolicy(p)).toEqual({
      ok: false,
      issues: [
        { path: ['default', 'ranking'], code: 'ranking-not-free-last', params: {} },
        { path: ['budget', 'preheatDailyUsd'], code: 'preheat-above-paid', params: { value: 0.5, limit: 0.3 } },
      ],
    })
  })
  it('gives a missing field its default wherever its path reaches, keeps a field that is there, and leaves the rest', () => {
    const stored = without(without(full(), 'preheat.paused'), 'models.*.json') as Record<string, unknown>
    const before = copyOf(stored)
    const defaults = [
      { path: 'preheat.paused', value: true },
      { path: 'models.*.json', value: 'object' },
      { path: 'targets.*.fast', value: 'free:nope' },
      { path: 'nowhere.*.x', value: 1 },
    ]
    const read = withDefaults(stored, defaults)
    expect(valuesAt(read, 'preheat.paused')).toEqual([true])
    expect(valuesAt(read, 'models.*.json')).toEqual(['object'])
    expect(valuesAt(read, 'targets.*.fast')).toEqual(['free:default'])
    expect(valuesAt(read, 'nowhere')).toEqual([])
    expect(stored).toEqual(before)
    expect(withDefaults(stored, [])).toBe(stored)
    expect(withDefaults('policy', defaults)).toBe('policy')
  })
  it('reads every field a default names as its default where a stored document lacks it (the rule a later field keeps)', () => {
    for (const d of POLICY_DEFAULTS) {
      const r = readPolicy(without(full(), d.path))
      if (!r.ok) throw new Error(`${d.path}: ${r.issues.map(issueLineOf).join('; ')}`)
      expect(valuesAt(r.policy, d.path).length, d.path).toBeGreaterThan(0)
      for (const v of valuesAt(r.policy, d.path)) expect(v, d.path).toEqual(d.value)
    }
  })
  it('holds every field of the schema to the first stored shape or a default, and every field of that shape to the schema', () => {
    const fields = fieldsOf(PolicySchema)
    const defaulted = POLICY_DEFAULTS.map((d) => d.path)
    const covered = (f: string) => FIRST_SHAPE.includes(f) || defaulted.some((d) => f === d || f.startsWith(`${d}.`))
    expect(
      [...fields].filter((f) => !covered(f)),
      'a field added after the first stored shape, with no default',
    ).toEqual([])
    expect(
      FIRST_SHAPE.filter((f) => !fields.has(f)),
      'a field of the first stored shape the schema no longer reads',
    ).toEqual([])
    expect(
      defaulted.filter((d) => !fields.has(d) || FIRST_SHAPE.includes(d)),
      'a default for no field added later',
    ).toEqual([])
  })
})

/** a part of a document read as a record, to set what its type does not allow */
const loose = (v: unknown): Record<string, unknown> => v as Record<string, unknown>

/** every rule the document holds by itself, the host's rule and every issue kind of the schema: what each reports, as
 *  data. Each row's document is `withX()` changed by `make` (model `x` ranked and upgraded to for `zh-CN`, the host
 *  passing it there alone) */
const CASES: [string, PolicyIssue, (p: Policy) => unknown][] = [
  // ---- the document's own rules
  [
    'a ranking whose last is not a free chain',
    { path: ['targets', 'zh-CN', 'ranking'], code: 'ranking-not-free-last', params: {} },
    (p) => {
      p.targets = { 'zh-CN': { ranking: ['free:default', 'llm:x'], fast: 'free:default', upgrade: [] } }
      return p
    },
  ],
  [
    'an empty ranking',
    { path: ['default', 'ranking'], code: 'ranking-not-free-last', params: {} },
    (p) => {
      p.default.ranking = []
      return p
    },
  ],
  [
    'a ranking naming a free chain the policy has not',
    { path: ['default', 'ranking', 0], code: 'unknown-producer', params: { producer: 'free:nope' } },
    (p) => {
      p.default.ranking = ['free:nope', 'free:default']
      return p
    },
  ],
  [
    'a ranking naming a model the policy has not',
    { path: ['targets', 'zh-CN', 'ranking', 0], code: 'unknown-producer', params: { producer: 'llm:nope' } },
    (p) => {
      p.targets = { 'zh-CN': { ranking: ['llm:nope', 'free:default'], fast: 'free:default', upgrade: [] } }
      return p
    },
  ],
  [
    'a ranking naming a producer twice',
    { path: ['default', 'ranking', 1], code: 'duplicate', params: { value: 'free:default' } },
    (p) => {
      p.default.ranking = ['free:default', 'free:default']
      return p
    },
  ],
  [
    'a fast producer that is not a free chain',
    { path: ['targets', 'zh-CN', 'fast'], code: 'fast-not-free', params: { producer: 'llm:x' } },
    (p) => {
      p.targets = { 'zh-CN': { ranking: ['llm:x', 'free:default'], fast: 'llm:x', upgrade: [] } }
      return p
    },
  ],
  [
    'a fast free chain the policy has not',
    { path: ['default', 'fast'], code: 'unknown-producer', params: { producer: 'free:nope' } },
    (p) => {
      p.default.fast = 'free:nope'
      return p
    },
  ],
  [
    'a fast producer the ranking does not hold',
    { path: ['default', 'fast'], code: 'not-in-ranking', params: { producer: 'free:ms' } },
    (p) => {
      p.free.push({ id: 'ms', engines: ['microsoft'] })
      p.default.fast = 'free:ms'
      return p
    },
  ],
  [
    'an upgrade producer that is not a model',
    { path: ['targets', 'zh-CN', 'upgrade', 0], code: 'upgrade-not-model', params: { producer: 'free:default' } },
    (p) => {
      p.targets = { 'zh-CN': { ranking: ['llm:x', 'free:default'], fast: 'free:default', upgrade: ['free:default'] } }
      return p
    },
  ],
  [
    'an upgrade producer the ranking does not hold',
    { path: ['targets', 'zh-CN', 'upgrade', 0], code: 'not-in-ranking', params: { producer: 'llm:y' } },
    (p) => {
      p.models.push(model({ id: 'y' }))
      p.targets = { 'zh-CN': { ranking: ['llm:x', 'free:default'], fast: 'free:default', upgrade: ['llm:y'] } }
      return p
    },
  ],
  [
    'an upgrade named twice',
    { path: ['targets', 'zh-CN', 'upgrade', 1], code: 'duplicate', params: { value: 'llm:x' } },
    (p) => {
      p.targets = { 'zh-CN': { ranking: ['llm:x', 'free:default'], fast: 'free:default', upgrade: ['llm:x', 'llm:x'] } }
      return p
    },
  ],
  [
    'an upgrade listed after one it ranks above',
    {
      path: ['targets', 'zh-CN', 'upgrade', 1],
      code: 'upgrade-out-of-order',
      params: { producer: 'llm:x', after: 'llm:y' },
    },
    (p) => {
      p.models.push(model({ id: 'y' }))
      p.targets = {
        'zh-CN': { ranking: ['llm:x', 'llm:y', 'free:default'], fast: 'free:default', upgrade: ['llm:y', 'llm:x'] },
      }
      return p
    },
  ],
  [
    'a preheat producer the default ranking does not hold',
    { path: ['preheat', 'producers', 0], code: 'preheat-not-in-default', params: { producer: 'llm:x' } },
    (p) => {
      p.preheat.producers = ['llm:x']
      return p
    },
  ],
  [
    "a preheat sum above the day's paid budget",
    { path: ['budget', 'preheatDailyUsd'], code: 'preheat-above-paid', params: { value: 0.5, limit: 0.3 } },
    (p) => {
      p.budget = { paidDailyUsd: 0.3, preheatDailyUsd: 0.5 }
      return p
    },
  ],
  [
    'a key whose group the policy has not',
    { path: ['keys', 0, 'group'], code: 'unknown-group', params: { group: 'nope' } },
    (p) => {
      p.keys = [{ alias: 'k1', group: 'nope', order: 0, enabled: true }]
      return p
    },
  ],
  [
    'a free model whose provider has no group',
    { path: ['models', 0], code: 'free-model-no-group', params: { provider: 'siliconflow' } },
    (p) => {
      p.models = [model({ provider: 'siliconflow', billing: { mode: 'free' } })]
      return p
    },
  ],
  [
    "a free model whose provider's group states neither a request nor a token limit",
    { path: ['models', 0], code: 'free-model-unbounded', params: { provider: 'siliconflow', group: 'sf' } },
    (p) => {
      p.models = [model({ provider: 'siliconflow', billing: { mode: 'free' } })]
      p.groups = [{ id: 'sf', provider: 'siliconflow', limits: [{ per: 'day', usd: 1 }], verified: false }]
      return p
    },
  ],
  [
    'a free chain naming an engine twice',
    { path: ['free', 0, 'engines', 1], code: 'duplicate', params: { value: 'google' } },
    (p) => {
      p.free[0] = { id: 'default', engines: ['google', 'google'] }
      return p
    },
  ],
  [
    'two free chains of one id',
    { path: ['free', 1, 'id'], code: 'duplicate', params: { value: 'default' } },
    (p) => {
      p.free.push({ id: 'default', engines: ['microsoft'] })
      return p
    },
  ],
  [
    'two models of one id',
    { path: ['models', 1, 'id'], code: 'duplicate', params: { value: 'x' } },
    (p) => {
      p.models.push(model())
      return p
    },
  ],
  [
    'two groups of one id',
    { path: ['groups', 1, 'id'], code: 'duplicate', params: { value: 'g' } },
    (p) => {
      p.groups = [
        { id: 'g', provider: 'anthropic', limits: [], verified: true },
        { id: 'g', provider: 'openai', limits: [], verified: true },
      ]
      return p
    },
  ],
  [
    'two keys of one alias',
    { path: ['keys', 1, 'alias'], code: 'duplicate', params: { value: 'k1' } },
    (p) => {
      p.groups = [{ id: 'g', provider: 'anthropic', limits: [], verified: true }]
      p.keys = [
        { alias: 'k1', group: 'g', order: 0, enabled: true },
        { alias: 'k1', group: 'g', order: 1, enabled: true },
      ]
      return p
    },
  ],
  // ---- the host's rule
  [
    'a named target ranking a model the host does not pass for it',
    { path: ['targets', 'ja', 'ranking', 0], code: 'no-passing-check', params: { producer: 'llm:x', target: 'ja' } },
    (p) => {
      p.targets = { ...p.targets, ja: { ranking: ['llm:x', 'free:default'], fast: 'free:default', upgrade: [] } }
      return p
    },
  ],
  // ---- the schema's issue kinds
  [
    'a field missing',
    { path: ['preheat', 'paused'], code: 'missing', params: {} },
    (p) => {
      delete loose(p.preheat).paused
      return p
    },
  ],
  [
    'a part missing',
    { path: ['budget'], code: 'missing', params: {} },
    (p) => {
      delete loose(p).budget
      return p
    },
  ],
  [
    'a paid model with no price',
    { path: ['models', 0, 'billing', 'usdPerMTokOut'], code: 'missing', params: {} },
    (p) => {
      p.models = [model({ billing: { mode: 'paid', usdPerMTokIn: 1 } as ModelEntry['billing'] })]
      return p
    },
  ],
  [
    'a billing with no mode',
    { path: ['models', 0, 'billing', 'mode'], code: 'missing', params: {} },
    (p) => {
      loose(p.models[0]).billing = {}
      return p
    },
  ],
  [
    'a fast producer missing (a check of ours reports it, not a type)',
    { path: ['default', 'fast'], code: 'missing', params: {} },
    (p) => {
      delete loose(p.default).fast
      return p
    },
  ],
  [
    'a request shape missing (an enum reports it, not a type)',
    { path: ['models', 0, 'shape'], code: 'missing', params: {} },
    (p) => {
      delete loose(p.models[0]).shape
      return p
    },
  ],
  [
    "a limit's window missing, in a list",
    { path: ['groups', 0, 'limits', 0, 'per'], code: 'missing', params: {} },
    (p) => {
      p.groups = [{ id: 'g', provider: 'anthropic', limits: [{ per: 'day', requests: 1 }], verified: true }]
      delete loose(p.groups[0]?.limits[0]).per
      return p
    },
  ],
  [
    'a count that is not whole',
    { path: ['version'], code: 'not-an-integer', params: {} },
    (p) => {
      p.version = 1.5
      return p
    },
  ],
  [
    'a switch that is not one',
    { path: ['preheat', 'paused'], code: 'wrong-type', params: { expected: 'boolean' } },
    (p) => {
      loose(p.preheat).paused = 'no'
      return p
    },
  ],
  [
    'a list that is not one',
    { path: ['free'], code: 'wrong-type', params: { expected: 'list' } },
    (p) => {
      loose(p).free = {}
      return p
    },
  ],
  [
    "a target's part that is not an object",
    { path: ['targets', 'ja'], code: 'wrong-type', params: { expected: 'object' } },
    (p) => {
      loose(p).targets = { ja: 'free:default' }
      return p
    },
  ],
  [
    'a table of targets that is not an object',
    { path: ['targets'], code: 'wrong-type', params: { expected: 'object' } },
    (p) => {
      loose(p).targets = 'zh'
      return p
    },
  ],
  [
    'a label that is not text',
    { path: ['models', 0, 'provider'], code: 'wrong-type', params: { expected: 'text' } },
    (p) => {
      loose(p.models[0]).provider = 5
      return p
    },
  ],
  [
    'a price that is not a number',
    { path: ['models', 0, 'billing', 'usdPerMTokIn'], code: 'wrong-type', params: { expected: 'number' } },
    (p) => {
      loose(p.models[0]).billing = { mode: 'paid', usdPerMTokIn: '1', usdPerMTokOut: 5 }
      return p
    },
  ],
  ['a document that is not an object', { path: [], code: 'wrong-type', params: { expected: 'object' } }, () => null],
  [
    'a negative budget',
    { path: ['budget', 'paidDailyUsd'], code: 'below-minimum', params: { minimum: 0, inclusive: true } },
    (p) => {
      p.budget.paidDailyUsd = -1
      return p
    },
  ],
  [
    'a negative preheat sum',
    { path: ['budget', 'preheatDailyUsd'], code: 'below-minimum', params: { minimum: 0, inclusive: true } },
    (p) => {
      p.budget.preheatDailyUsd = -0.1
      return p
    },
  ],
  [
    'a paid model priced at zero',
    { path: ['models', 0, 'billing', 'usdPerMTokIn'], code: 'below-minimum', params: { minimum: 0, inclusive: false } },
    (p) => {
      p.models = [model({ billing: { mode: 'paid', usdPerMTokIn: 0, usdPerMTokOut: 5 } })]
      return p
    },
  ],
  [
    'a share to activate at zero',
    { path: ['activate', 'minOwnShare'], code: 'below-minimum', params: { minimum: 0, inclusive: false } },
    (p) => {
      p.activate.minOwnShare = 0
      return p
    },
  ],
  [
    'a negative pool',
    { path: ['upgrades', 'inFlight'], code: 'below-minimum', params: { minimum: 0, inclusive: true } },
    (p) => {
      p.upgrades.inFlight = -1
      return p
    },
  ],
  [
    'a negative pace',
    { path: ['preheat', 'perDay'], code: 'below-minimum', params: { minimum: 0, inclusive: true } },
    (p) => {
      p.preheat.perDay = -1
      return p
    },
  ],
  [
    'a negative limit',
    { path: ['groups', 0, 'limits', 0, 'requests'], code: 'below-minimum', params: { minimum: 0, inclusive: true } },
    (p) => {
      p.groups = [{ id: 'g', provider: 'anthropic', limits: [{ per: 'minute', requests: -5 }], verified: true }]
      return p
    },
  ],
  [
    'a negative key order',
    { path: ['keys', 0, 'order'], code: 'below-minimum', params: { minimum: 0, inclusive: true } },
    (p) => {
      p.groups = [{ id: 'g', provider: 'anthropic', limits: [], verified: true }]
      p.keys = [{ alias: 'k1', group: 'g', order: -1, enabled: true }]
      return p
    },
  ],
  [
    'a share to activate above one',
    { path: ['activate', 'minOwnShare'], code: 'above-maximum', params: { maximum: 1, inclusive: true } },
    (p) => {
      p.activate.minOwnShare = 1.01
      return p
    },
  ],
  [
    'a free chain of no engine',
    { path: ['free', 0, 'engines'], code: 'too-short', params: { minimum: 1 } },
    (p) => {
      p.free[0] = { id: 'default', engines: [] }
      return p
    },
  ],
  [
    'an empty label',
    { path: ['models', 0, 'provider'], code: 'too-short', params: { minimum: 1 } },
    (p) => {
      p.models = [model({ provider: '' })]
      return p
    },
  ],
  [
    'a request shape of no kind',
    {
      path: ['models', 0, 'shape'],
      code: 'not-one-of',
      params: { values: ['anthropic-messages', 'openai-chat'] },
    },
    (p) => {
      loose(p.models[0]).shape = 'grpc'
      return p
    },
  ],
  [
    'an engine of no kind',
    { path: ['free', 0, 'engines', 0], code: 'not-one-of', params: { values: ['google', 'microsoft'] } },
    (p) => {
      loose(p.free[0]).engines = ['bing']
      return p
    },
  ],
  [
    'a billing of no mode',
    { path: ['models', 0, 'billing', 'mode'], code: 'not-one-of', params: { values: ['paid', 'free'] } },
    (p) => {
      loose(p.models[0]).billing = { mode: 'gift' }
      return p
    },
  ],
  [
    'an unknown top-level key',
    { path: ['llmFirst'], code: 'unknown-key', params: {} },
    (p) => ({ ...p, llmFirst: true }),
  ],
  [
    'an unknown key of a target',
    { path: ['default', 'deadline'], code: 'unknown-key', params: {} },
    (p) => {
      loose(p.default).deadline = 3
      return p
    },
  ],
  [
    'a model holding a check: no longer a field of the document',
    { path: ['models', 0, 'checks'], code: 'unknown-key', params: {} },
    (p) => {
      loose(p.models[0]).checks = { 'zh-CN': { ok: true } }
      return p
    },
  ],
  [
    'the preheat share the sum a day replaced',
    { path: ['budget', 'preheatMaxShare'], code: 'unknown-key', params: {} },
    (p) => {
      loose(p.budget).preheatMaxShare = 0.5
      return p
    },
  ],
  [
    'a producer name of no kind',
    { path: ['default', 'ranking', 0], code: 'not-a-producer', params: {} },
    (p) => {
      loose(p.default).ranking = ['google', 'free:default']
      return p
    },
  ],
  [
    'an id that is not a name',
    { path: ['free', 0, 'id'], code: 'not-a-name', params: {} },
    (p) => {
      p.free[0] = { id: 'Default', engines: ['google'] }
      return p
    },
  ],
]

/** every issue a row's document is refused for */
const issuesOfRow = (make: (p: Policy) => unknown): PolicyIssue[] => refused(make(withX()))

describe('what a policy is refused for: every issue as data, a path, a code of the closed list and its params', () => {
  for (const [what, issue, make] of CASES)
    it(what, () => {
      const issues = issuesOfRow(make)
      expect(issues, issues.map(issueLineOf).join('; ')).toContainEqual(issue)
    })
  it('reports nothing but data: each issue its path of segments, a code of POLICY_ISSUE_CODES and its params', () => {
    const codes: readonly string[] = POLICY_ISSUE_CODES
    for (const [what, , make] of CASES)
      for (const i of issuesOfRow(make)) {
        expect(Object.keys(i).sort(), what).toEqual(['code', 'params', 'path'])
        expect(codes, `${what}: ${i.code}`).toContain(i.code)
        for (const s of i.path) expect(typeof s === 'string' || typeof s === 'number', what).toBe(true)
        expect(typeof i.params === 'object' && i.params !== null && !Array.isArray(i.params), what).toBe(true)
      }
  })
  it('holds the list closed both ways: every code of it is reported by a row of the table or the mapper, none twice', () => {
    const reported = new Set<string>([...CASES.map(([, i]) => i.code), 'unmapped'])
    expect([...POLICY_ISSUE_CODES].sort()).toEqual([...reported].sort())
    expect(new Set(POLICY_ISSUE_CODES).size).toBe(POLICY_ISSUE_CODES.length)
  })
  it('reports a ranked model the policy has not once, as unknown, and not again as one with no passing check', () => {
    const p = withX()
    p.targets = { 'zh-CN': { ranking: ['llm:nope', 'free:default'], fast: 'free:default', upgrade: [] } }
    expect(refused(p, { passing: () => true })).toEqual([
      { path: ['targets', 'zh-CN', 'ranking', 0], code: 'unknown-producer', params: { producer: 'llm:nope' } },
    ])
    expect(refused(p, {})).toEqual([
      { path: ['targets', 'zh-CN', 'ranking', 0], code: 'unknown-producer', params: { producer: 'llm:nope' } },
    ])
  })
  it('keeps a key with a dot in it one segment of the path', () => {
    const p = withX()
    p.targets = { 'zh.CN': { ranking: ['free:default', 'llm:x'], fast: 'free:default', upgrade: [] } }
    expect(refused(p)).toContainEqual({
      path: ['targets', 'zh.CN', 'ranking'],
      code: 'ranking-not-free-last',
      params: {},
    })
  })
})

describe("the schema library's issues, mapped onto the codes in one place: shapeIssuesOf", () => {
  const at = ['models', 0, 'x']
  it('reports a kind the policy does not map under `unmapped`, with the kind: never dropped, never a sentence', () => {
    const kinds: z.core.$ZodIssue[] = [
      { code: 'not_multiple_of', divisor: 2, path: at, message: 'm' },
      { code: 'invalid_format', format: 'email', path: at, message: 'm' },
      { code: 'invalid_key', origin: 'record', issues: [], path: at, message: 'm' },
      { code: 'invalid_element', origin: 'map', key: 'k', issues: [], path: at, message: 'm' },
    ]
    for (const i of kinds)
      expect(shapeIssuesOf({}, i), i.code).toEqual([{ path: at, code: 'unmapped', params: { kind: i.code } }])
  })
  it('reports under `unmapped` a mapped kind outside what is mapped of it: another origin, another type, a check not ours', () => {
    const outside: z.core.$ZodIssue[] = [
      { code: 'too_small', origin: 'date', minimum: 0, path: at, message: 'm' },
      { code: 'too_big', origin: 'array', maximum: 3, path: at, message: 'm' },
      { code: 'invalid_type', expected: 'date', path: at, message: 'm' },
      { code: 'custom', params: { code: 'not-ours' }, path: at, message: 'm' },
      { code: 'custom', path: at, message: 'm' },
      { code: 'invalid_union', errors: [], inclusive: false, matches: [0, 1], path: at, message: 'm' },
    ]
    const doc = { models: [{ x: 1 }] }
    for (const i of outside)
      expect(shapeIssuesOf(doc, i), i.code).toEqual([{ path: at, code: 'unmapped', params: { kind: i.code } }])
  })
  it('reports a field the input lacks as `missing`, whatever kind the library reports for it', () => {
    const doc = { models: [{}] }
    const kinds: z.core.$ZodIssue[] = [
      { code: 'invalid_value', values: ['a', 'b'], path: at, message: 'm' },
      { code: 'custom', params: { code: 'not-a-producer' }, path: at, message: 'm' },
      { code: 'invalid_type', expected: 'string', path: at, message: 'm' },
      { code: 'not_multiple_of', divisor: 2, path: at, message: 'm' },
    ]
    for (const i of kinds) expect(shapeIssuesOf(doc, i), i.code).toEqual([{ path: at, code: 'missing', params: {} }])
  })
  it('gives each unknown key its own issue, its path ending in the key', () => {
    expect(
      shapeIssuesOf({}, { code: 'unrecognized_keys', keys: ['a', 'b.c'], path: ['default'], message: 'm' }),
    ).toEqual([
      { path: ['default', 'a'], code: 'unknown-key', params: {} },
      { path: ['default', 'b.c'], code: 'unknown-key', params: {} },
    ])
  })
})

describe("an issue's line for a host's logs: issueLineOf, made from the data alone", () => {
  it('is the path, the code and the params, never a sentence', () => {
    expect(
      issueLineOf({
        path: ['targets', 'zh', 'ranking', 0],
        code: 'no-passing-check',
        params: { producer: 'llm:x', target: 'zh' },
      }),
    ).toBe('targets.zh.ranking.0: no-passing-check {"producer":"llm:x","target":"zh"}')
    expect(issueLineOf({ path: ['default', 'ranking'], code: 'ranking-not-free-last', params: {} })).toBe(
      'default.ranking: ranking-not-free-last',
    )
    expect(issueLineOf({ path: [], code: 'wrong-type', params: { expected: 'object' } })).toBe(
      '(policy): wrong-type {"expected":"object"}',
    )
  })
})

describe('the schema as a host may use it directly: PolicySchema', () => {
  it("carries each rule's code and params in its own issue, the message the code alone", () => {
    const p = base()
    p.default.ranking = []
    const r = PolicySchema.safeParse(p)
    if (r.success) throw new Error('read, where a refusal was expected')
    expect(r.error.issues).toContainEqual(
      expect.objectContaining({
        code: 'custom',
        path: ['default', 'ranking'],
        message: 'ranking-not-free-last',
        params: { code: 'ranking-not-free-last', params: {} },
      }),
    )
  })
})
