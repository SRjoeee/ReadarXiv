import { describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { llmIdentityOf } from '../src/adapters/llm.ts'
import { plan } from '../src/plan.ts'
import {
  effectiveOf,
  type ModelEntry,
  POLICY_DEFAULTS,
  type Passing,
  type Policy,
  PolicySchema,
  parsePolicy,
  readPolicy,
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
const refused = (v: unknown, ctx: { passing?: Passing } = X_ZH): string[] => {
  const r = parsePolicy(v, ctx)
  if (r.ok) throw new Error('read, where a refusal was expected')
  return r.issues
}
const names = (issues: string[], field: string) => issues.some((i) => i.startsWith(`${field}:`))

describe('a policy read: parsePolicy', () => {
  it('reads the smallest valid policy as it is', () => {
    const r = parsePolicy(base())
    expect(r).toEqual({ ok: true, policy: base() })
  })
  it('reads a policy that ranks a model for a named target where the host passes it', () => {
    expect(parsePolicy(withX(), X_ZH).ok).toBe(true)
  })
  it('refuses what is not an object, naming the whole', () => {
    expect(refused(null).length).toBeGreaterThan(0)
    expect(refused('policy').length).toBeGreaterThan(0)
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
    expect(refused(p, { passing: () => true })).toContain('models.0.checks: an unknown key')
  })
  it("reads a named target that ranks a model the host's passing passes for it, and refuses it where it does not", () => {
    expect(parsePolicy(zh(), { passing: passes(['x', 'zh']) }).ok).toBe(true)
    expect(refused(zh(), { passing: passes(['x', 'ja']) })).toEqual([
      'targets.zh.ranking: "llm:x" has no passing check for "zh"',
    ])
  })
  it('passes no model where the host gives no passing: the same refusal (the safe side)', () => {
    expect(refused(zh(), {})).toEqual(['targets.zh.ranking: "llm:x" has no passing check for "zh"'])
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
    if (!r.ok) throw new Error(r.issues.join('; '))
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
    expect(refused(p)).toContain('budget.preheatMaxShare: an unknown key')
  })
  it("refuses a preheat sum above the day's paid budget, at its field, and reads one within it", () => {
    const p = base()
    p.budget = { paidDailyUsd: 0.3, preheatDailyUsd: 0.5 }
    expect(refused(p)).toEqual(["budget.preheatDailyUsd: above the day's paid budget"])
    p.budget.preheatDailyUsd = 0.3
    expect(parsePolicy(p).ok).toBe(true)
  })
  it('refuses a new document with no preheat switch: a write states every field', () => {
    const p = base() as unknown as { preheat: Record<string, unknown> }
    delete p.preheat.paused
    expect(names(refused(p), 'preheat.paused')).toBe(true)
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
      `targets.zh.upgrade: "llm:a" ranks above "llm:b": an upgrade list is in its ranking's order`,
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
    if (!r.ok) throw new Error(r.issues.join('; '))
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
    expect(readPolicy({ ...full(), llmFirst: true })).toEqual({ ok: false, issues: ['llmFirst: an unknown key'] })
    const p = full()
    p.budget = { paidDailyUsd: 0.3, preheatDailyUsd: 0.5 }
    p.default = { ranking: ['free:default', 'llm:x'], fast: 'free:default', upgrade: [] }
    expect(readPolicy(p)).toEqual({
      ok: false,
      issues: [
        'default.ranking: the last producer of a ranking is a free chain',
        "budget.preheatDailyUsd: above the day's paid budget",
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
      if (!r.ok) throw new Error(`${d.path}: ${r.issues.join('; ')}`)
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

describe('what a policy is refused for: each names its field', () => {
  const cases: [string, string, (p: Policy) => unknown][] = [
    [
      'a ranking whose last is not a free chain',
      'targets.zh-CN.ranking',
      (p) => {
        p.targets = { 'zh-CN': { ranking: ['free:default', 'llm:x'], fast: 'free:default', upgrade: [] } }
        return p
      },
    ],
    [
      'an empty ranking',
      'default.ranking',
      (p) => {
        p.default.ranking = []
        return p
      },
    ],
    [
      'a ranking naming a free chain the policy has not',
      'default.ranking',
      (p) => {
        p.default.ranking = ['free:nope', 'free:default']
        return p
      },
    ],
    [
      'a ranking naming a model the policy has not',
      'targets.zh-CN.ranking',
      (p) => {
        p.targets = { 'zh-CN': { ranking: ['llm:nope', 'free:default'], fast: 'free:default', upgrade: [] } }
        return p
      },
    ],
    [
      'a ranking naming a producer twice',
      'default.ranking',
      (p) => {
        p.default.ranking = ['free:default', 'free:default']
        return p
      },
    ],
    [
      'a fast producer that is not a free chain',
      'targets.zh-CN.fast',
      (p) => {
        p.targets = { 'zh-CN': { ranking: ['llm:x', 'free:default'], fast: 'llm:x', upgrade: [] } }
        return p
      },
    ],
    [
      'a fast producer the ranking does not hold',
      'default.fast',
      (p) => {
        p.free.push({ id: 'ms', engines: ['microsoft'] })
        p.default.fast = 'free:ms'
        return p
      },
    ],
    [
      'an upgrade producer that is not a model',
      'targets.zh-CN.upgrade',
      (p) => {
        p.targets = { 'zh-CN': { ranking: ['llm:x', 'free:default'], fast: 'free:default', upgrade: ['free:default'] } }
        return p
      },
    ],
    [
      'an upgrade producer the ranking does not hold',
      'targets.zh-CN.upgrade',
      (p) => {
        p.models.push(model({ id: 'y' }))
        p.targets = { 'zh-CN': { ranking: ['llm:x', 'free:default'], fast: 'free:default', upgrade: ['llm:y'] } }
        return p
      },
    ],
    [
      'a ranked model with no passing check for the target',
      'targets.ja.ranking',
      (p) => {
        p.targets = { ...p.targets, ja: { ranking: ['llm:x', 'free:default'], fast: 'free:default', upgrade: [] } }
        return p
      },
    ],
    [
      'a producer name of no kind',
      'default.ranking.0',
      (p) => {
        ;(p.default.ranking as string[]) = ['google', 'free:default']
        return p
      },
    ],
    [
      'a preheat producer the default ranking does not hold',
      'preheat.producers.0',
      (p) => {
        p.preheat.producers = ['llm:x']
        return p
      },
    ],
    [
      'a key whose group the policy has not',
      'keys.0.group',
      (p) => {
        p.keys = [{ alias: 'k1', group: 'nope', order: 0, enabled: true }]
        return p
      },
    ],
    [
      'a paid model priced at zero',
      'models.0.billing.usdPerMTokIn',
      (p) => {
        p.models = [model({ billing: { mode: 'paid', usdPerMTokIn: 0, usdPerMTokOut: 5 } })]
        return p
      },
    ],
    [
      'a paid model with no price',
      'models.0.billing.usdPerMTokOut',
      (p) => {
        p.models = [model({ billing: { mode: 'paid', usdPerMTokIn: 1 } as ModelEntry['billing'] })]
        return p
      },
    ],
    [
      "a free model whose provider's group states neither a request nor a token limit",
      'models.0',
      (p) => {
        p.models = [model({ provider: 'siliconflow', billing: { mode: 'free' } })]
        p.groups = [{ id: 'sf', provider: 'siliconflow', limits: [{ per: 'day', usd: 1 }], verified: false }]
        return p
      },
    ],
    [
      'a free model whose provider has no group',
      'models.0',
      (p) => {
        p.models = [model({ provider: 'siliconflow', billing: { mode: 'free' } })]
        return p
      },
    ],
    [
      'a share to activate at zero',
      'activate.minOwnShare',
      (p) => {
        p.activate.minOwnShare = 0
        return p
      },
    ],
    [
      'a share to activate above one',
      'activate.minOwnShare',
      (p) => {
        p.activate.minOwnShare = 1.01
        return p
      },
    ],
    [
      'a negative preheat sum',
      'budget.preheatDailyUsd',
      (p) => {
        p.budget.preheatDailyUsd = -0.1
        return p
      },
    ],
    [
      'a preheat switch that is not one',
      'preheat.paused',
      (p) => {
        ;(p.preheat as unknown as Record<string, unknown>).paused = 'no'
        return p
      },
    ],
    [
      'a negative budget',
      'budget.paidDailyUsd',
      (p) => {
        p.budget.paidDailyUsd = -1
        return p
      },
    ],
    [
      'a negative pool',
      'upgrades.inFlight',
      (p) => {
        p.upgrades.inFlight = -1
        return p
      },
    ],
    [
      'a negative pace',
      'preheat.perDay',
      (p) => {
        p.preheat.perDay = -1
        return p
      },
    ],
    [
      'a negative limit',
      'groups.0.limits.0.requests',
      (p) => {
        p.groups = [{ id: 'g', provider: 'anthropic', limits: [{ per: 'minute', requests: -5 }], verified: true }]
        return p
      },
    ],
    [
      'a negative key order',
      'keys.0.order',
      (p) => {
        p.groups = [{ id: 'g', provider: 'anthropic', limits: [], verified: true }]
        p.keys = [{ alias: 'k1', group: 'g', order: -1, enabled: true }]
        return p
      },
    ],
    [
      'a free chain of no engine',
      'free.0.engines',
      (p) => {
        p.free[0] = { id: 'default', engines: [] }
        return p
      },
    ],
    [
      'a free chain naming an engine twice',
      'free.0.engines',
      (p) => {
        p.free[0] = { id: 'default', engines: ['google', 'google'] }
        return p
      },
    ],
    [
      'two free chains of one id',
      'free.1.id',
      (p) => {
        p.free.push({ id: 'default', engines: ['microsoft'] })
        return p
      },
    ],
    [
      'two models of one id',
      'models.1.id',
      (p) => {
        p.models.push(model())
        return p
      },
    ],
    [
      'two groups of one id',
      'groups.1.id',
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
      'keys.1.alias',
      (p) => {
        p.groups = [{ id: 'g', provider: 'anthropic', limits: [], verified: true }]
        p.keys = [
          { alias: 'k1', group: 'g', order: 0, enabled: true },
          { alias: 'k1', group: 'g', order: 1, enabled: true },
        ]
        return p
      },
    ],
    ['an unknown top-level key', 'llmFirst', (p) => ({ ...p, llmFirst: true })],
    [
      'an unknown key of a target',
      'default.deadline',
      (p) => {
        ;(p.default as unknown as Record<string, unknown>).deadline = 3
        return p
      },
    ],
  ]
  for (const [what, field, make] of cases)
    it(what, () => {
      const issues = refused(make(withX()))
      expect(names(issues, field), `${field} in ${JSON.stringify(issues)}`).toBe(true)
    })
})
