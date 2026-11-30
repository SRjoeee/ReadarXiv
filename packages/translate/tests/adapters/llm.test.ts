// The LLM translator over a host's fetch and spend port. Every reply is scripted here (German text written for these
// tests); every reservation is a fake's. Nothing is sent.
import { describe, expect, it } from 'vitest'
import { headersOf, type LlmEntry } from '../../src/adapters/llm-shapes.ts'
import { UNIT_KINDS, writeUnit } from '../../src/adapters/llm-wire.ts'
import {
  type Held,
  LLM_LIMITS,
  llm,
  llmIdentityOf,
  type LlmOptions,
  type Settlement,
  SPEND_DOWN_MS,
  SPEND_MS,
  type Spend,
  type Ticket,
} from '../../src/adapters/llm.ts'
import { ATTEMPTS, chainOf } from '../../src/chain.ts'
import type { Fetch, FetchInit, FetchReply, Result, Translator, UnitIn } from '../../src/contract.ts'
import type { ModelEntry } from '../../src/policy.ts'
import { producerIdentityOf } from '../../src/producers.ts'
import {
  echo as echoTranslator,
  NEVER,
  type Scripted,
  type ScriptedFetch,
  scriptedFetch,
} from '../../src/testing/fakes.ts'
import { fakeClock } from '../../src/testing/ports.ts'
import { translatorSuite } from '../../src/testing/suite.ts'
import { el, t, unit } from '../pieces.ts'
import { LLM_REPLIES, LLM_UNITS, TAGS_UNITS } from './fixtures.ts'

const SECRET = 'sentinel-token-9f3c'
/** a pause the chain's last translator does not wait out (chain.ts patienceOf: ATTEMPTS tries of its callMs) */
const PAST_PATIENCE = ATTEMPTS * LLM_LIMITS.callMs + 1
const URL = 'https://llm.invalid/v1/messages'
const haiku: ModelEntry = {
  id: 'haiku-5-5',
  provider: 'anthropic',
  model: 'claude-haiku-5-5',
  shape: 'anthropic-messages',
  json: 'schema',
  reasoning: { thinking: { type: 'disabled' }, effort: 'low' },
  billing: { mode: 'paid', usdPerMTokIn: 0.1, usdPerMTokOut: 0.5 },
  checks: {},
}

/** a spend port that records every call: `answer` says what the n-th reserve gets */
interface FakeSpend extends Spend {
  reserves: { inTokens: number; maxTokens: number; hash: string }[]
  settles: { id: string; outcome: Settlement }[]
}
function fakeSpend(answer: (n: number) => 'ok' | Held | 'never' | 'throw' = () => 'ok'): FakeSpend {
  const reserves: FakeSpend['reserves'] = []
  const settles: FakeSpend['settles'] = []
  return {
    reserves,
    settles,
    async reserve(ask) {
      reserves.push(ask)
      const a = answer(reserves.length)
      if (a === 'never') return new Promise<never>(() => {})
      if (a === 'throw') throw new Error('the ledger is down')
      if (a === 'ok') {
        const ticket: Ticket = {
          ok: true,
          id: `r${reserves.length}`,
          headers: { 'x-key-alias': 'k1', 'x-run': SECRET },
        }
        return ticket
      }
      return a
    },
    async settle(id, outcome) {
      settles.push({ id, outcome })
    },
  }
}

/** the units a request carries, read from its body as the endpoint would */
const unitsOf = (init: FetchInit): { id: string; kind?: string; text: string }[] => {
  const b = JSON.parse(init.body) as { messages: { content: string }[] }
  return (JSON.parse(b.messages[0]?.content ?? '{}') as { units: { id: string; kind?: string; text: string }[] }).units
}
/** a wire as the adapter writes a unit that states no kind (llm-wire.ts writeUnit): its typed text alone */
const wire = (text: string): string => JSON.stringify({ text })
/** an Anthropic reply holding these units */
const reply = (units: readonly { id: string; text: string }[], stop = 'end_turn'): Scripted => ({
  status: 200,
  body: JSON.stringify({
    content: [{ type: 'text', text: JSON.stringify({ units }) }],
    usage: { input_tokens: 10, output_tokens: 5 },
    stop_reason: stop,
    model: 'claude-haiku-5-5',
  }),
})
const echo = (_url: string, init: FetchInit): Scripted => reply(unitsOf(init).map(({ id, text }) => ({ id, text })))

const make = (fetch: Fetch, o: Partial<LlmOptions> = {}) =>
  llm({ entry: haiku, url: URL, fetch, spend: fakeSpend(), ...o })

translatorSuite('llm', {
  make: (fetch) => make(fetch),
  target: 'zh-Hans',
  units: LLM_UNITS,
  echo,
  replies: LLM_REPLIES,
  secret: SECRET,
  faults: [
    {
      name: "the provider's 401 twice: a key refused, asked again through the ledger, then a pause past the chain's patience",
      answer: {
        status: 401,
        body: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'x' } }),
      },
      remedy: 'cool',
      code: 'rate',
      retryAfterMs: PAST_PATIENCE,
    },
    {
      name: 'a 429 twice',
      answer: { status: 429, body: '{"error":{"code":429,"message":"x"}}', headers: { 'retry-after': '30' } },
      remedy: 'cool',
      code: 'rate',
      retryAfterMs: PAST_PATIENCE,
    },
    {
      name: "documented: OpenRouter's moderation block (403): the content's, split",
      answer: {
        status: 403,
        body: JSON.stringify({ error: { code: 403, message: 'x', metadata: { reasons: ['r'], flagged_input: '…' } } }),
      },
      remedy: 'pass',
      code: 'too-large',
    },
    {
      name: 'a 403 that names nothing: unclear, asked once more',
      answer: { status: 403, body: '{"error":{"code":403,"message":"x"}}' },
      remedy: 'again',
      code: 'network',
    },
    {
      name: "documented: Anthropic's stop_reason refusal on a 200: the model's own refusal, split",
      answer: {
        status: 200,
        body: JSON.stringify({ content: [], usage: { input_tokens: 10, output_tokens: 0 }, stop_reason: 'refusal' }),
      },
      remedy: 'pass',
      code: 'too-large',
    },
    {
      name: "documented: OpenRouter's 200 holding only an error (502): classified by it, down",
      answer: { status: 200, body: '{"id":"gen-1","error":{"code":502,"message":"x"}}' },
      remedy: 'again',
      code: 'network',
    },
    {
      name: "the provider's 404: the model wrong",
      answer: {
        status: 404,
        body: JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'x' } }),
      },
      remedy: 'off',
      code: 'model',
    },
    {
      name: "the gateway's 2044: ours",
      answer: { status: 400, body: JSON.stringify({ success: false, error: [{ code: 2044, message: 'x' }] }) },
      remedy: 'off',
      code: 'no-key',
    },
    { name: '413', answer: { status: 413, body: '' }, remedy: 'pass', code: 'too-large' },
    { name: '529', answer: { status: 529, body: '' }, remedy: 'again', code: 'network' },
    { name: 'a 418: unclear', answer: { status: 418, body: '' }, remedy: 'again', code: 'network' },
    { name: 'the network', answer: { network: true }, remedy: 'again', code: 'network' },
    { name: 'not JSON', answer: { status: 200, body: 'nope' }, remedy: 'again', code: 'malformed' },
    {
      name: 'stopped at max_tokens',
      answer: reply([{ id: '0', text: 'Wir' }], 'max_tokens'),
      remedy: 'pass',
      code: 'too-large',
    },
  ],
})

describe('llm: identity', () => {
  it('llm:<16 hex>, moved by every field that changes the text and by nothing else', () => {
    const id = llmIdentityOf(haiku)
    expect(id).toMatch(/^llm:[0-9a-f]{16}$/)
    const moved: Partial<LlmEntry>[] = [
      { model: 'claude-haiku-5-6' },
      { provider: 'openrouter' },
      { upstream: ['baidu'] },
      { shape: 'openai-chat' },
      { json: 'object' },
      { reasoning: { thinking: { type: 'disabled' }, effort: 'medium' } },
      { sampling: { temperature: 0.2 } },
    ]
    for (const m of moved) expect(llmIdentityOf({ ...haiku, ...m }), JSON.stringify(m)).not.toBe(id)
    const same: ModelEntry = {
      ...haiku,
      id: 'another',
      billing: { mode: 'free' },
      checks: { 'zh-CN': { at: '2026-11-27', ok: true, accepted: 40, of: 40, against: 'llm:0123456789abcdef|0' } },
      reasoning: { effort: 'low', thinking: { type: 'disabled' } },
    }
    expect(llmIdentityOf(same)).toBe(id)
    expect(make(scriptedFetch(echo).fetch).identity).toBe(id)
  })
  it("its producer's identity is 12 hex, not the free chain's", async () => {
    const p = await producerIdentityOf([make(scriptedFetch(echo).fetch)])
    expect(p).toMatch(/^[0-9a-f]{12}$/)
    expect(p).not.toBe('064ad25e3aad')
  })
  it('limits as the lead ruled; the host may set inFlight and callMs', () => {
    expect(LLM_LIMITS).toEqual({ chars: 3_000, units: 40, inFlight: 3, callMs: 60_000, reask: 1 })
    const tr = make(scriptedFetch(echo).fetch, { limits: { inFlight: 1, callMs: 30_000 } })
    expect(tr.limits).toEqual({ chars: 3_000, units: 40, inFlight: 1, callMs: 30_000, reask: 1 })
    expect(SPEND_MS).toBe(2_000)
  })
  it('the targets it names; its wire the unit as the model reads it; its replies depend on the context', async () => {
    const tr = make(scriptedFetch(echo).fetch)
    expect(await tr.supports('zh-Hans')).toBe(true)
    expect(await tr.supports('xx')).toBe(false)
    const u = TAGS_UNITS[1] as UnitIn
    expect(tr.write(u, 'zh-Hans')).toBe(writeUnit(u))
    expect(tr.write({ ...u, kind: 'heading' }, 'zh-Hans')).toBe(writeUnit({ ...u, kind: 'heading' }))
    expect(tr.context).toBe(true)
    expect(tr.wire).toBe('tags')
  })
  it('the identity of the staging entry, moved by a person’s name kept as written (was llm:6faa3a4d275a0960, its producer 6d7cfab841d4; before the lines by kind llm:6fa7b06ca5ba979f, c0d3426399c1; before the request stated each unit’s kind llm:b759c91127a4414c, 42b880cf97d0)', async () => {
    expect(llmIdentityOf(haiku)).toBe('llm:c6c40ee7a1fb4887')
    expect(await producerIdentityOf([make(scriptedFetch(echo).fetch)])).toBe('3379bce75fdb')
  })
})

describe('llm: one request', () => {
  it('every unit states its kind on the wire, a field of the unit the model reads; the reply read as before', async () => {
    const f = scriptedFetch(echo)
    const tr = make(f.fetch)
    const base = unit('u', [t('Ada Lovelace '), el('m', 'math')])
    const kinds = Object.keys(UNIT_KINDS)
    const got: [number, string][] = []
    for await (const r of tr.send(
      [...kinds.map((kind) => tr.write({ ...base, kind }, 'zh-Hans')), tr.write(base, 'zh-Hans')],
      { target: 'zh-Hans' },
      NEVER,
    ))
      got.push([...r])
    expect(unitsOf(f.requests[0]?.init as FetchInit)).toEqual([
      ...kinds.map((kind, i) => ({
        id: String(i),
        kind: UNIT_KINDS[kind as keyof typeof UNIT_KINDS],
        text: 'Ada Lovelace <m1/>',
      })),
      { id: String(kinds.length), text: 'Ada Lovelace <m1/>' },
    ])
    expect(got.sort((a, b) => a[0] - b[0])).toEqual([...kinds, ''].map((_, i) => [i, 'Ada Lovelace <m1/>']))
    expect(tr.read(base, 'Ada Lovelace <m1/>')).toEqual({
      content: [
        { t: 'text', s: 'Ada Lovelace ' },
        { t: 'el', id: 'm' },
      ],
    })
  })
  it('a wire this adapter did not write: no request, passed on', async () => {
    const f = scriptedFetch(echo)
    const spend = fakeSpend()
    const err = await (async () => {
      for await (const _ of make(f.fetch, { spend }).send(['Wir <m1/>.'], { target: 'zh-Hans' }, NEVER)) {
        // nothing
      }
    })().catch((e) => e)
    expect(err).toMatchObject({ remedy: 'pass', code: 'unsupported' })
    expect(f.requests).toHaveLength(0)
    expect(spend.reserves).toHaveLength(0)
  })
  it("the request's headers are its shape's and the ticket's, nothing else; the body has no tools", async () => {
    const f = scriptedFetch(echo)
    const tr = make(f.fetch)
    for await (const _ of tr.send([wire('Wir <m1/>.')], { target: 'zh-Hans' }, NEVER)) {
      // drained
    }
    expect(f.requests).toHaveLength(1)
    expect(f.requests[0]?.url).toBe(URL)
    expect(f.requests[0]?.init.headers).toEqual({
      ...headersOf('anthropic-messages'),
      'x-key-alias': 'k1',
      'x-run': SECRET,
    })
    expect(JSON.parse(f.requests[0]?.init.body ?? '{}')).not.toHaveProperty('tools')
  })
  it("the reservation asks the body's bytes, its max_tokens and its hash; settled once with the usage", async () => {
    const spend = fakeSpend()
    const tr = make(scriptedFetch(echo).fetch, { spend })
    for await (const _ of tr.send([wire('aé')], { target: 'zh-Hans', context: { title: 'T' } }, NEVER)) {
      // drained
    }
    const body = JSON.parse(JSON.stringify(spend.reserves[0]))
    expect(body.maxTokens).toBe(256 + 2)
    expect(body.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(body.inTokens).toBeGreaterThan(100)
    expect(spend.settles).toEqual([
      { id: 'r1', outcome: { usage: { inTokens: 10, outTokens: 5, reasoningTokens: 0 }, upstream: null } },
    ])
  })
  it('a reply read by id: each asked id once, an id not asked dropped, the first of a duplicate kept', async () => {
    const f = scriptedFetch(() =>
      reply([
        { id: '1', text: 'B' },
        { id: '7', text: 'X' },
        { id: '0', text: 'A' },
        { id: '1', text: 'C' },
      ]),
    )
    const got: [number, string][] = []
    for await (const r of make(f.fetch).send([wire('a'), wire('b')], { target: 'zh-Hans' }, NEVER)) got.push([...r])
    expect(got.sort()).toEqual([
      [0, 'A'],
      [1, 'B'],
    ])
  })
  it('the reservation held: no request, a cool fault for the time it names', async () => {
    const f = scriptedFetch(echo)
    const spend = fakeSpend(() => ({ ok: false, retryAfterMs: 3_600_000 }))
    const err = await (async () => {
      for await (const _ of make(f.fetch, { spend }).send([wire('a')], { target: 'zh-Hans' }, NEVER)) {
        // nothing
      }
    })().catch((e) => e)
    expect(err).toMatchObject({ remedy: 'cool', code: 'rate', retryAfterMs: 3_600_000 })
    expect(f.requests).toHaveLength(0)
    expect(spend.settles).toHaveLength(0)
  })
  it('the spend port down: no request, a cool fault of SPEND_DOWN_MS', async () => {
    const f = scriptedFetch(echo)
    const spend = fakeSpend(() => 'throw')
    const err = await (async () => {
      for await (const _ of make(f.fetch, { spend }).send([wire('a')], { target: 'zh-Hans' }, NEVER)) {
        // nothing
      }
    })().catch((e) => e)
    expect(err).toMatchObject({ remedy: 'cool', code: 'rate', retryAfterMs: SPEND_DOWN_MS })
    expect(f.requests).toHaveLength(0)
  })
  it('a ticket that comes after the wait is given back unused: settled unsent', async () => {
    const clock = fakeClock({ auto: false })
    let grant: (t: Ticket) => void = () => {}
    const settles: { id: string; outcome: Settlement }[] = []
    const spend: Spend = {
      reserve: () => new Promise<Ticket>((r) => (grant = r)),
      settle: async (id, outcome) => {
        settles.push({ id, outcome })
      },
    }
    const f = scriptedFetch(echo)
    const p = (async () => {
      for await (const _ of make(f.fetch, { spend, clock }).send([wire('a')], { target: 'zh-Hans' }, NEVER)) {
        // nothing
      }
    })().catch((e) => e)
    await clock.advance(SPEND_MS)
    expect(await p).toMatchObject({ remedy: 'cool', retryAfterMs: SPEND_DOWN_MS })
    grant({ ok: true, id: 'late', headers: {} })
    await new Promise((r) => setTimeout(r, 0))
    expect(settles).toEqual([{ id: 'late', outcome: { unsent: true } }])
    expect(f.requests).toHaveLength(0)
  })
  it("a refusal is settled with its class; a fault's message holds the body's shape, never a value", async () => {
    const spend = fakeSpend()
    const body = JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: `bad ${SECRET}` } })
    const err = await (async () => {
      for await (const _ of make(scriptedFetch(() => ({ status: 401, body })).fetch, { spend }).send(
        [wire('a')],
        { target: 'zh-Hans' },
        NEVER,
      )) {
        // nothing
      }
    })().catch((e) => e)
    expect(spend.settles[0]?.outcome).toMatchObject({ refusal: { class: 'key', who: 'provider', known: 'observed' } })
    expect(String(err.message)).toContain('error.type')
    expect(String(err.message)).not.toContain(SECRET)
  })
})

describe('llm: through the chain', () => {
  const units: UnitIn[] = [
    unit('u0', [t('We study the problem.')]),
    unit('u1', [t('It is hard.')]),
    unit('u2', [t('Let '), el('m', 'math'), t(' be given.')]),
    unit('u3', [t('Then we stop.')]),
  ]
  const run = async (
    tr: ReturnType<typeof llm>,
    clock: ReturnType<typeof fakeClock>,
    these: readonly UnitIn[] = units,
  ): Promise<Result[]> => {
    const out: Result[] = []
    for await (const r of chainOf({ clock }).translate(these, 'zh-Hans', { translators: [tr] })) out.push(r)
    return out.sort((a, b) => a.id.localeCompare(b.id))
  }

  it('a batch half accepted: the readable kept, a tag lost asked alone once, a unit missing asked again; every reservation settled once', async () => {
    const clock = fakeClock()
    const spend = fakeSpend()
    const f = scriptedFetch((_url, init, n) => {
      const asked = unitsOf(init)
      if (n === 1)
        return reply([
          { id: '0', text: 'Wir untersuchen das Problem.' },
          { id: '1', text: 'Es ist schwer.' },
          { id: '2', text: 'Sei gegeben.' },
        ])
      return reply(asked.map((u) => ({ id: u.id, text: u.text.replace('Let', 'Sei') })))
    })
    const tr = make(f.fetch, { spend, clock })
    const out = await run(tr, clock)
    expect(f.requests[0] && unitsOf(f.requests[0].init)).toHaveLength(4)
    expect(out.map((r) => [r.id, r.ok, r.ok && r.by])).toEqual([
      ['u0', true, tr.identity],
      ['u1', true, tr.identity],
      ['u2', true, tr.identity],
      ['u3', true, tr.identity],
    ])
    const later = f.requests.slice(1).map((r) => unitsOf(r.init).map((u) => u.text))
    expect(later).toContainEqual(['Let <m1/> be given.'])
    expect(later).toContainEqual(['Then we stop.'])
    expect(f.requests).toHaveLength(3)
    expect(spend.reserves).toHaveLength(3)
    expect(spend.settles).toHaveLength(3)
    expect(new Set(spend.settles.map((s) => s.id)).size).toBe(3)
  })

  it('no answer from the spend port, no request', async () => {
    const clock = fakeClock()
    const f = scriptedFetch(echo)
    const tr = make(f.fetch, { spend: fakeSpend(() => 'never'), clock })
    const out = await run(tr, clock)
    expect(f.requests).toHaveLength(0)
    for (const r of out) expect(r).toEqual({ id: r.id, ok: false, why: { kind: 'unavailable', retryAfterMs: 60_000 } })
  })

  it('a request with no answer is sent at most twice', async () => {
    const clock = fakeClock()
    const spend = fakeSpend()
    const f = scriptedFetch(() => ({ network: true }))
    const out = await run(make(f.fetch, { spend, clock }), clock)
    expect(f.requests).toHaveLength(2)
    expect(spend.reserves).toHaveLength(2)
    expect(spend.settles.map((s) => s.outcome)).toEqual([{ unknown: true }, { unknown: true }])
    for (const r of out) expect(r).toEqual({ id: r.id, ok: false, why: { kind: 'unavailable' } })
  })

  it("a timeout is the adapter's, not the chain's", async () => {
    const clock = fakeClock()
    const aborted: number[] = []
    const inner = scriptedFetch(() => ({ hang: true }))
    const fetch: Fetch = (url, init) => {
      init.signal.addEventListener('abort', () => aborted.push(clock.now()), { once: true })
      return inner.fetch(url, init)
    }
    const spend = fakeSpend()
    const out = await run(make(fetch, { spend, clock, limits: { callMs: 10_000 } }), clock)
    expect(inner.requests).toHaveLength(2)
    expect(aborted[0]).toBe(5_000)
    expect(spend.settles.map((s) => s.outcome)).toEqual([{ unknown: true }, { unknown: true }])
    for (const r of out) expect(r.ok).toBe(false)
  })

  const chained = async (
    translators: Translator[],
    clock: ReturnType<typeof fakeClock>,
    these: readonly UnitIn[] = units,
  ): Promise<Result[]> => {
    const out: Result[] = []
    for await (const r of chainOf({ clock }).translate(these, 'zh-Hans', { translators })) out.push(r)
    return out.sort((a, b) => a.id.localeCompare(b.id))
  }
  const keyRefused: Scripted = {
    status: 401,
    body: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'x' } }),
  }
  const modelRefusal: Scripted = {
    status: 200,
    body: JSON.stringify({
      content: [],
      usage: { input_tokens: 10, output_tokens: 0 },
      stop_reason: 'refusal',
      stop_details: { type: 'refusal', category: null },
    }),
  }
  const sizes = (f: ScriptedFetch) => f.requests.map((r) => unitsOf(r.init).length)

  it('observed 401 then 200: the refused batch is asked again whole at once, through the ledger', async () => {
    const clock = fakeClock()
    const spend = fakeSpend()
    const f = scriptedFetch((url, init, n) => (n === 1 ? keyRefused : echo(url, init)))
    const tr = make(f.fetch, { spend, clock })
    const out = await run(tr, clock)
    expect(sizes(f)).toEqual([4, 4])
    expect(spend.reserves).toHaveLength(2)
    expect(spend.settles.map((s) => s.id)).toEqual(['r1', 'r2'])
    expect(spend.settles[0]?.outcome).toMatchObject({ refusal: { class: 'key' } })
    expect(spend.settles[1]?.outcome).toMatchObject({ usage: { inTokens: 10 } })
    expect(out.map((r) => r.ok && r.by)).toEqual([tr.identity, tr.identity, tr.identity, tr.identity])
  })

  /** a ledger of two keys that learns of a refusal only when its settlement ends, `settled` after the call (a delay on the
   *  fake clock, or never); every reserve, fetch and settlement is written into `order` */
  const twoKeys = (clock: ReturnType<typeof fakeClock>, settled: 'later' | 'never' | 'rejects') => {
    const order: string[] = []
    let known = false
    let n = 0
    const spend: Spend = {
      async reserve() {
        const key = known ? 'good' : 'bad'
        order.push(`reserve:${key}`)
        return { ok: true, id: `r${++n}`, headers: { 'x-key-alias': key } }
      },
      async settle(_id, outcome) {
        order.push('settle-start')
        if (settled === 'never') return new Promise<void>(() => {})
        if (settled === 'rejects') throw new Error('the ledger failed to write')
        await clock.sleep(SPEND_MS / 4, NEVER)
        if ('refusal' in outcome) known = true
        order.push('settle-end')
      },
    }
    const f = scriptedFetch((url, init) => {
      const key = init.headers['x-key-alias']
      order.push(`fetch:${key}`)
      return key === 'good' ? echo(url, init) : keyRefused
    })
    return { order, spend, f }
  }

  it('a key refused: the batch is asked again only once the ledger has taken the refusal, with the key it then gives', async () => {
    const clock = fakeClock()
    const { order, spend, f } = twoKeys(clock, 'later')
    const tr = make(f.fetch, { spend, clock })
    const out = await run(tr, clock)
    expect
      .soft(order.slice(0, 6))
      .toEqual(['reserve:bad', 'fetch:bad', 'settle-start', 'settle-end', 'reserve:good', 'fetch:good'])
    expect.soft(sizes(f)).toEqual([4, 4])
    expect(out.map((r) => (r.ok ? r.by : r.why.kind))).toEqual([tr.identity, tr.identity, tr.identity, tr.identity])
  })

  for (const settled of ['never', 'rejects'] as const)
    it(`a key refused and its settlement ${settled === 'never' ? 'never ends' : 'rejected'}: no second request, the units unavailable past the patience`, async () => {
      const clock = fakeClock()
      const { order, spend, f } = twoKeys(clock, settled)
      const out = await run(make(f.fetch, { spend, clock }), clock)
      expect(order).toEqual(['reserve:bad', 'fetch:bad', 'settle-start'])
      expect(sizes(f)).toEqual([4])
      for (const r of out)
        expect(r).toEqual({ id: r.id, ok: false, why: { kind: 'unavailable', retryAfterMs: PAST_PATIENCE } })
    })

  it("a key refused and its settlement never ends: the call's abort ends the wait, no second request", async () => {
    const clock = fakeClock({ auto: false })
    const { order, spend, f } = twoKeys(clock, 'never')
    const call = new AbortController()
    const p = (async () => {
      for await (const _ of make(f.fetch, { spend, clock }).send([wire('a')], { target: 'zh-Hans' }, call.signal)) {
        // nothing
      }
    })().catch((e) => e)
    await new Promise((r) => setTimeout(r, 0))
    call.abort()
    expect(await p).toMatchObject({ remedy: 'abort', code: 'aborted' })
    expect(order).toEqual(['reserve:bad', 'fetch:bad', 'settle-start'])
  })

  // (callMs 10 s: the adapter's own timer ends the request at 5 s; the refusal comes at 4.5 s, less than SPEND_MS before it)
  const lateRefusal = (clock: ReturnType<typeof fakeClock>) => {
    const keys = twoKeys(clock, 'never')
    const fetch: Fetch = async (url, init) => {
      await clock.sleep(4_500, NEVER)
      return keys.f.fetch(url, init)
    }
    return { ...keys, fetch, limits: { callMs: 10_000 } }
  }

  it("a key refused just before the adapter's own timer, its settlement not ended: the cool-down, not a timeout", async () => {
    const clock = fakeClock({ auto: false })
    const { order, spend, fetch, limits } = lateRefusal(clock)
    const p = (async () => {
      for await (const _ of make(fetch, { spend, clock, limits }).send([wire('a')], { target: 'zh-Hans' }, NEVER)) {
        // nothing
      }
    })().catch((e) => e)
    await new Promise((r) => setTimeout(r, 0))
    await clock.advance(4_500)
    // (the settlement waited SPEND_MS from the refusal, past the adapter's own timer at 5 s, which does not end it)
    await clock.advance(SPEND_MS)
    expect(await p).toMatchObject({ remedy: 'cool', code: 'rate', retryAfterMs: ATTEMPTS * 10_000 + 1 })
    expect(order).toEqual(['reserve:bad', 'fetch:bad', 'settle-start'])
  })

  it("the same through the chain: no second reserve or request while the refusal's settlement has not ended", async () => {
    const clock = fakeClock()
    const { order, spend, fetch, limits } = lateRefusal(clock)
    const out = await run(make(fetch, { spend, clock, limits }), clock)
    expect(order).toEqual(['reserve:bad', 'fetch:bad', 'settle-start'])
    for (const r of out)
      expect(r).toEqual({ id: r.id, ok: false, why: { kind: 'unavailable', retryAfterMs: ATTEMPTS * 10_000 + 1 } })
  })

  it('observed 401 twice: two requests of the whole batch, none of one unit; the units unavailable past the patience', async () => {
    const clock = fakeClock()
    const spend = fakeSpend()
    const f = scriptedFetch(() => keyRefused)
    const out = await run(make(f.fetch, { spend, clock }), clock)
    expect(sizes(f)).toEqual([4, 4])
    expect(spend.reserves).toHaveLength(2)
    expect(spend.settles).toHaveLength(2)
    for (const r of out)
      expect(r).toEqual({ id: r.id, ok: false, why: { kind: 'unavailable', retryAfterMs: PAST_PATIENCE } })
  })

  it('a refusal, then Held on the second reserve: one request, the units unavailable', async () => {
    const clock = fakeClock()
    const spend = fakeSpend((n) => (n === 1 ? 'ok' : { ok: false, retryAfterMs: 1_000 }))
    const f = scriptedFetch(() => keyRefused)
    const out = await run(make(f.fetch, { spend, clock }), clock)
    expect(sizes(f)).toEqual([4])
    expect(spend.reserves).toHaveLength(2)
    expect(spend.settles).toHaveLength(1)
    for (const r of out) expect(r).toMatchObject({ ok: false, why: { kind: 'unavailable' } })
  })

  it('a key refused once is asked again with the batch whole before the next translator is asked', async () => {
    const clock = fakeClock()
    const f = scriptedFetch((url, init, n) => (n === 1 ? keyRefused : echo(url, init)))
    const tr = make(f.fetch, { clock })
    const next = echoTranslator('echo:0')
    const out = await chained([tr, next], clock)
    expect(sizes(f)).toEqual([4, 4])
    expect(next.calls).toHaveLength(0)
    expect(out.every((r) => r.ok && r.by === tr.identity)).toBe(true)
  })

  it("documented: a model's refusal is split like a request too large; the lone unit it refuses goes to the next translator, no body sent twice", async () => {
    const clock = fakeClock()
    const spend = fakeSpend()
    const f = scriptedFetch(() => modelRefusal)
    const next = echoTranslator('echo:0')
    const out = await chained([make(f.fetch, { spend, clock }), next], clock)
    expect(sizes(f)).toEqual([4, 2, 1, 1, 2, 1, 1])
    expect(new Set(f.requests.map((r) => r.init.body)).size).toBe(f.requests.length)
    expect(spend.settles.every((s) => 'usage' in s.outcome)).toBe(true)
    expect(out.every((r) => r.ok && r.by === 'echo:0')).toBe(true)
  })

  it("a model's refusal with no translator after it: the unit refused; the chain's runs floor asks the model again", async () => {
    // (the chain unchanged: a lone unit refused is `refused` for this translator, and with no translator left the runs
    // floor asks every translator of the chain for the unit's stretches, this model too: a unit of text alone is its one
    // stretch, so the same body is sent again; the host's fallback keeps the free row)
    const clock = fakeClock()
    const spend = fakeSpend()
    const f = scriptedFetch(() => modelRefusal)
    const plain = await chained([make(f.fetch, { spend, clock })], clock, units.slice(0, 1))
    expect(plain).toEqual([{ id: 'u0', ok: false, why: { kind: 'refused' } }])
    expect(f.requests.map((r) => unitsOf(r.init).map((u) => u.text))).toEqual([
      ['We study the problem.'],
      ['We study the problem.'],
    ])
    const g = scriptedFetch(() => modelRefusal)
    const marked = await chained([make(g.fetch, { clock })], clock, units.slice(2, 3))
    expect(marked).toEqual([{ id: 'u2', ok: false, why: { kind: 'refused' } }])
    expect(g.requests.map((r) => unitsOf(r.init).map((u) => u.text))).toEqual([
      ['Let <m1/> be given.'],
      ['Let', 'be given.'],
      ['Let'],
      ['be given.'],
    ])
  })

  it("the chain's runs floor asks a unit's stretches as units of its kind: the model reads what each is a part of", async () => {
    const clock = fakeClock()
    const f = scriptedFetch(() => modelRefusal)
    const author: UnitIn = { ...unit('a0', [t('Ada '), el('m', 'math'), t(' Lovelace')]), kind: 'author' }
    expect(await chained([make(f.fetch, { clock })], clock, [author])).toEqual([
      { id: 'a0', ok: false, why: { kind: 'refused' } },
    ])
    expect(f.requests.map((r) => unitsOf(r.init).map((u) => [u.kind, u.text]))).toEqual([
      [['author', 'Ada <m1/> Lovelace']],
      [
        ['author', 'Ada'],
        ['author', 'Lovelace'],
      ],
      [['author', 'Ada']],
      [['author', 'Lovelace']],
    ])
  })

  it("documented: OpenRouter's 200 holding only an error is classified by it, not read as an unreadable reply", async () => {
    const flagged: Scripted = {
      status: 200,
      body: JSON.stringify({
        id: 'gen-1',
        error: { code: 403, message: 'x', metadata: { error_type: 'content_policy_violation' } },
      }),
    }
    const spend = fakeSpend()
    const err = await (async () => {
      for await (const _ of make(scriptedFetch(() => flagged).fetch, { spend }).send(
        [wire('a')],
        { target: 'zh-Hans' },
        NEVER,
      )) {
        // nothing
      }
    })().catch((e) => e)
    expect(err).toMatchObject({ remedy: 'pass', code: 'too-large' })
    expect(spend.settles[0]?.outcome).toMatchObject({ refusal: { class: 'content', who: 'provider' } })
  })

  // ---- settle, then go on: whatever a request came to, its settlement ends before anything follows it

  /** a ledger whose settlement ends `late` ms after it is asked (on the fake clock), never, or by failing at once. Every
   *  reserve, request and settlement is written into `order` by its reservation, `at` holds when each happened, `open` the
   *  settlements not ended, and `early` each reserve asked while one was open */
  const lateLedger = (clock: ReturnType<typeof fakeClock>, late: number | 'never' | 'rejects') => {
    const order: string[] = []
    const at: Record<string, number> = {}
    const open = new Set<string>()
    const early: string[] = []
    let n = 0
    const note = (what: string) => {
      order.push(what)
      at[what] = clock.now()
    }
    const spend: Spend = {
      async reserve() {
        const id = `r${++n}`
        if (open.size) early.push(id)
        note(`reserve:${id}`)
        return { ok: true, id, headers: { 'x-ticket': id } }
      },
      async settle(id) {
        note(`settle:${id}`)
        if (late === 'rejects') throw new Error('the ledger failed to write')
        open.add(id)
        if (late === 'never') return new Promise<void>(() => {})
        await clock.sleep(late, NEVER)
        open.delete(id)
        note(`settled:${id}`)
      },
    }
    const fetchOf = (answer: (url: string, init: FetchInit, n: number) => Scripted) =>
      scriptedFetch((url, init, k) => {
        note(`fetch:${init.headers['x-ticket']}`)
        return answer(url, init, k)
      })
    const settled = () => order.filter((s) => s.startsWith('settle:')).map((s) => s.slice('settle:'.length))
    return { order, at, open, early, spend, fetchOf, settled }
  }
  /** a settlement's lateness: past the chain's first backoff (500 ms at its random's 0.5), within SPEND_MS */
  const LATE = (SPEND_MS * 3) / 4
  /** the first request answered so, every later one echoed */
  const first =
    (a: Scripted | ((init: FetchInit) => Scripted)) =>
    (url: string, init: FetchInit, n: number): Scripted =>
      n > 1 ? echo(url, init) : typeof a === 'function' ? a(init) : a
  const moderated: Scripted = {
    status: 403,
    body: JSON.stringify({ error: { code: 403, message: 'x', metadata: { reasons: ['r'], flagged_input: '…' } } }),
  }
  const paths: [string, Scripted | ((init: FetchInit) => Scripted), number[]][] = [
    ['a key refused (401): asked again in the send', keyRefused, [4, 4]],
    [
      'slowed (429): asked again in the send',
      { status: 429, body: '{"error":{"code":429,"message":"x"}}', headers: { 'retry-after': '30' } },
      [4, 4],
    ],
    ['unclear (418): asked again by the chain', { status: 418, body: '' }, [4, 4]],
    ['down (529): asked again by the chain', { status: 529, body: '' }, [4, 4]],
    ['a transport error: asked again by the chain', { network: true }, [4, 4]],
    ['a reply not readable: asked again by the chain', { status: 200, body: 'nope' }, [4, 4]],
    ['too large (413): halved by the chain', { status: 413, body: '' }, [4, 2, 2]],
    ["the content's (a moderation 403): halved by the chain", moderated, [4, 2, 2]],
    ["the model's own refusal: halved by the chain", modelRefusal, [4, 2, 2]],
    ['stopped at max_tokens: halved by the chain', reply([{ id: '0', text: 'Wir' }], 'max_tokens'), [4, 2, 2]],
    ['a reply short of a unit: the rest asked again', (init) => reply(unitsOf(init).slice(0, 3)), [4, 1]],
    [
      "a unit's tag lost: asked alone",
      (init) => reply(unitsOf(init).map((u) => ({ id: u.id, text: u.text.replace('<m1/>', '') }))),
      [4, 1],
    ],
  ]
  for (const [name, answer, requests] of paths)
    it(`${name}: no reserve before the last settlement ended, none left open when the call returns`, async () => {
      const clock = fakeClock()
      const l = lateLedger(clock, LATE)
      const f = l.fetchOf(first(answer))
      const tr = make(f.fetch, { spend: l.spend, clock })
      const out = await run(tr, clock)
      const openAtEnd = [...l.open]
      expect.soft(l.early, 'reserves asked while a settlement was open').toEqual([])
      expect.soft(openAtEnd, 'settlements open when the call returned').toEqual([])
      expect(sizes(f)).toEqual(requests)
      expect(out.map((r) => r.ok && r.by)).toEqual(units.map(() => tr.identity))
      expect(l.settled()).toEqual(f.requests.map((_, i) => `r${i + 1}`))
    })

  it('a reply read: settled, then its units, then the return', async () => {
    const clock = fakeClock({ auto: false })
    const l = lateLedger(clock, LATE)
    const f = l.fetchOf(echo)
    const p = (async () => {
      for await (const [i] of make(f.fetch, { spend: l.spend, clock }).send(
        [wire('a'), wire('b')],
        { target: 'zh-Hans' },
        NEVER,
      ))
        l.order.push(`unit:${i}`)
      l.order.push('return')
    })()
    await new Promise((r) => setTimeout(r, 0))
    expect(l.order).toEqual(['reserve:r1', 'fetch:r1', 'settle:r1'])
    await clock.advance(LATE)
    await p
    expect(l.order).toEqual(['reserve:r1', 'fetch:r1', 'settle:r1', 'settled:r1', 'unit:0', 'unit:1', 'return'])
  })

  it('a settlement that never ends holds the translator SPEND_MS, then it goes on; the ledger is told once', async () => {
    const clock = fakeClock()
    const l = lateLedger(clock, 'never')
    const f = l.fetchOf(first({ network: true }))
    const tr = make(f.fetch, { spend: l.spend, clock })
    const out = await run(tr, clock)
    // (SPEND_MS for the settlement, then the chain's first backoff)
    expect(l.at['reserve:r2']).toBe((l.at['settle:r1'] as number) + SPEND_MS + 500)
    expect(l.settled()).toEqual(['r1', 'r2'])
    expect(out.map((r) => r.ok && r.by)).toEqual(units.map(() => tr.identity))
  })

  it('a settlement that fails ends the wait at once', async () => {
    const clock = fakeClock()
    const l = lateLedger(clock, 'rejects')
    const f = l.fetchOf(first({ network: true }))
    const tr = make(f.fetch, { spend: l.spend, clock })
    const out = await run(tr, clock)
    expect(l.at['reserve:r2']).toBe((l.at['settle:r1'] as number) + 500)
    expect(l.settled()).toEqual(['r1', 'r2'])
    expect(out.map((r) => r.ok && r.by)).toEqual(units.map(() => tr.identity))
  })

  // (the adapter's own timer ends a request `ahead` = min(5 s, callMs / 2) before the chain's; a settlement is waited for
  // no later than ahead / 2 before it, so the chain's own timer, whose fault is worth three tries, never decides)
  for (const [callMs, waited] of [
    [3_000, 750],
    [LLM_LIMITS.callMs, SPEND_MS],
  ] as const)
    it(`a request with no answer, its settlement never ending, callMs ${callMs}: waited ${waited} ms, still sent at most twice`, async () => {
      const clock = fakeClock()
      const l = lateLedger(clock, 'never')
      const f = l.fetchOf(() => ({ hang: true }))
      const out = await run(make(f.fetch, { spend: l.spend, clock, limits: { callMs } }), clock)
      expect(f.requests).toHaveLength(2)
      expect(l.at['reserve:r2']).toBe((l.at['settle:r1'] as number) + waited + 500)
      for (const r of out) expect(r).toEqual({ id: r.id, ok: false, why: { kind: 'unavailable' } })
    })

  it('a key refused at once under a short callMs (3 s), its settlement ending at 1 s: the batch asked again with the next key', async () => {
    // (the wait's end is a point of the request's time, ahead / 2 before the chain's own timer, not a length from the
    // wait's start: an early refusal keeps SPEND_MS, or as much of it as the request's time leaves)
    const clock = fakeClock()
    const l = lateLedger(clock, 1_000)
    const f = l.fetchOf(first(keyRefused))
    const tr = make(f.fetch, { spend: l.spend, clock, limits: { callMs: 3_000 } })
    const out = await run(tr, clock)
    expect(l.order.slice(0, 5)).toEqual(['reserve:r1', 'fetch:r1', 'settle:r1', 'settled:r1', 'reserve:r2'])
    expect(sizes(f)).toEqual([4, 4])
    expect(out.map((r) => r.ok && r.by)).toEqual(units.map(() => tr.identity))
  })

  it("a key refused just before the adapter's own timer, its settlement ended after it: no second reserve, the cool-down", async () => {
    const clock = fakeClock()
    const l = lateLedger(clock, LATE)
    const inner = l.fetchOf(() => keyRefused)
    const fetch: Fetch = async (url, init) => {
      await clock.sleep(4_500, NEVER)
      return inner.fetch(url, init)
    }
    const out = await run(make(fetch, { spend: l.spend, clock, limits: { callMs: 10_000 } }), clock)
    expect(l.order).toEqual(['reserve:r1', 'fetch:r1', 'settle:r1', 'settled:r1'])
    for (const r of out)
      expect(r).toEqual({ id: r.id, ok: false, why: { kind: 'unavailable', retryAfterMs: ATTEMPTS * 10_000 + 1 } })
  })
})

describe('llm: a transport that ignores the abort', () => {
  const one = [unit('u0', [t('We study the problem.')])]
  const never = <T>() => new Promise<T>(() => {})
  const drive = async (fetch: Fetch, spend: FakeSpend) => {
    const clock = fakeClock()
    const out: Result[] = []
    for await (const r of chainOf({ clock }).translate(one, 'zh-Hans', {
      translators: [make(fetch, { spend, clock })],
    }))
      out.push(r)
    return out
  }
  it("a fetch that never settles: the adapter's own timer ends it, settled unknown once a request, sent twice", async () => {
    const spend = fakeSpend()
    let calls = 0
    const out = await drive(() => {
      calls++
      return never()
    }, spend)
    expect(calls).toBe(2)
    expect(spend.reserves).toHaveLength(2)
    expect(spend.settles.map((s) => s.outcome)).toEqual([{ unknown: true }, { unknown: true }])
    expect(out).toEqual([{ id: 'u0', ok: false, why: { kind: 'unavailable' } }])
  })
  it('a body read that never settles: the same', async () => {
    const spend = fakeSpend()
    let calls = 0
    const out = await drive(async () => {
      calls++
      return { ok: true, status: 200, headers: { get: () => null }, text: () => never<string>() }
    }, spend)
    expect(calls).toBe(2)
    expect(spend.settles.map((s) => s.outcome)).toEqual([{ unknown: true }, { unknown: true }])
    expect(out).toEqual([{ id: 'u0', ok: false, why: { kind: 'unavailable' } }])
  })
  for (const how of ['answers', 'fails'] as const)
    it(`its fault is again/timeout worth two tries; the abandoned transport ${how} late and changes nothing`, async () => {
      const clock = fakeClock({ auto: false })
      const spend = fakeSpend()
      let finish: (() => void) | undefined
      const fetch: Fetch = () =>
        new Promise<FetchReply>((resolve, reject) => {
          const body = reply([{ id: '0', text: 'x' }])
          finish = () =>
            how === 'answers' && 'body' in body
              ? resolve({ ok: true, status: 200, headers: { get: () => null }, text: async () => body.body })
              : reject(new Error('late'))
        })
      const p = (async () => {
        for await (const _ of make(fetch, { spend, clock, limits: { callMs: 10_000 } }).send(
          [wire('a')],
          { target: 'zh-Hans' },
          NEVER,
        )) {
          // nothing
        }
      })().catch((e) => e)
      await new Promise((r) => setTimeout(r, 0))
      await clock.advance(5_000)
      expect(await p).toMatchObject({ remedy: 'again', code: 'timeout', tries: 2 })
      finish?.()
      await new Promise((r) => setTimeout(r, 0))
      expect(spend.settles).toEqual([{ id: 'r1', outcome: { unknown: true } }])
    })
})

describe('llm: the identity names who answers, not the route', () => {
  it("one entry under two URLs is one identity; another provider or upstream is another (the URL is the host's route)", () => {
    const a = make(scriptedFetch(echo).fetch).identity
    const b = llm({
      entry: haiku,
      url: 'https://elsewhere.invalid/route/v1/messages',
      fetch: scriptedFetch(echo).fetch,
      spend: fakeSpend(),
    }).identity
    expect(b).toBe(a)
    expect(llmIdentityOf({ ...haiku, provider: 'anthropic-eu' })).not.toBe(a)
    expect(llmIdentityOf({ ...haiku, upstream: ['bedrock'] })).not.toBe(a)
  })
})
