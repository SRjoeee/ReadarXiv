// The model check's pass line (design §6) and what a check ran against.
import { describe, expect, it } from 'vitest'
import type { LlmEntry } from '../src/adapters/llm-shapes.ts'
import { type CheckSample, CheckSampleSchema, checkAgainstOf, checkOf, sampleDigestOf } from '../src/check.ts'
import type { OutPiece, Result, UnitIn } from '../src/contract.ts'
import { el, span, t, unit } from './pieces.ts'

const ID = 'llm:0123456789abcdef'
const ok = (id: string, by: string): Result => ({ id, ok: true, content: [{ t: 'text', s: 'x' }], by })
const no = (id: string): Result => ({ id, ok: false, why: { kind: 'refused' } })
const results = (n: number, okCount: number, by: string): Result[] =>
  Array.from({ length: n }, (_, i) => (i < okCount ? ok(`u${i}`, by) : no(`u${i}`)))
/** the sample's units the results above answer: each `u<i>`, its text 'y' (so no reply 'x' is its source) */
const asked = (n: number) => Array.from({ length: n }, (_, i) => unit(`u${i}`, [t('y')]))

describe('checkOf: not below the free chain on the same sample', () => {
  it('38 of 40 against the free chain’s 39 fails', () => {
    expect(
      checkOf({
        model: results(40, 38, ID),
        free: results(40, 39, 'google:x'),
        of: 40,
        identity: ID,
        units: asked(40),
      }),
    ).toMatchObject({
      ok: false,
      accepted: 38,
      of: 40,
      free: 39,
    })
  })
  it('39 and 39 passes', () => {
    expect(
      checkOf({
        model: results(40, 39, ID),
        free: results(40, 39, 'microsoft:y'),
        of: 40,
        identity: ID,
        units: asked(40),
      }).ok,
    ).toBe(true)
  })
  it('a unit no translator is asked for (`self`: no letter to send) counts for neither side', () => {
    // 40 units, the last one numbers only: both chains answer it `self`; the model accepts the 39 the free chain does
    const model = [...results(39, 39, ID), ok('u39', 'self')]
    const free = [...results(39, 39, 'google:x'), ok('u39', 'self')]
    expect(checkOf({ model, free, of: 40, identity: ID, units: asked(40) })).toMatchObject({
      ok: true,
      accepted: 39,
      of: 40,
      free: 39,
    })
  })
  it('a result another translator answered (a fallback) is not the model’s; one of its runs is', () => {
    const model = [...results(38, 38, ID), ok('u38', 'google:x'), ok('u39', `runs:${ID}`)]
    expect(checkOf({ model, free: results(40, 39, 'google:x'), of: 40, identity: ID, units: asked(40) })).toMatchObject(
      {
        ok: true,
        accepted: 39,
        of: 40,
        free: 39,
      },
    )
  })
})

describe('what a check reports beside its pass line: by unit kind, the replies equal to their source', () => {
  const said = (id: string, s: string | OutPiece[], by: string): Result => ({
    id,
    ok: true,
    content: typeof s === 'string' ? [{ t: 'text', s }] : s,
    by,
  })
  const units: UnitIn[] = [
    { ...unit('h0', [t('Attention Is All You Need')]), kind: 'heading' },
    { ...unit('h1', [t('Introduction')]), kind: 'heading' },
    { ...unit('a0', [t('Ada Lovelace')]), kind: 'author' },
    { ...unit('p0', [t('We study '), el('m', 'math'), t(' here.')]), kind: 'para' },
    unit('x0', [t('No kind is stated.')]),
  ]
  it('a title the model left as it came is seen beside the free chain’s count for the same units', () => {
    const model = [
      said('h0', 'Attention Is All You Need', ID),
      said('h1', 'Einleitung', ID),
      said('a0', ' Ada  Lovelace ', ID),
      said(
        'p0',
        [
          { t: 'text', s: 'We study ' },
          { t: 'el', id: 'm' },
          { t: 'text', s: ' here.' },
        ],
        ID,
      ),
      said('x0', 'Keine Art angegeben.', ID),
    ]
    const free = [
      said('h0', 'Aufmerksamkeit ist alles, was du brauchst', 'google:x'),
      said('h1', 'Introduction', 'google:x'),
      said('a0', 'Ада Лавлейс', 'google:x'),
      said(
        'p0',
        [
          { t: 'text', s: 'Wir untersuchen hier ' },
          { t: 'el', id: 'm' },
          { t: 'text', s: '.' },
        ],
        'google:x',
      ),
      said('x0', 'No kind is stated.', 'microsoft:y'),
    ]
    const c = checkOf({ model, free, of: 5, identity: ID, units })
    expect(c.unchanged).toEqual({
      heading: { of: 2, model: 1, free: 1 },
      author: { of: 1, model: 1, free: 0 },
      para: { of: 1, model: 1, free: 0 },
      '-': { of: 1, model: 0, free: 1 },
    })
    // (the pass line is as before: every unit accepted on both sides)
    expect(c).toMatchObject({ ok: true, accepted: 5, of: 5, free: 5 })
  })
  it('no reply of a side: another translator’s answer, a refusal, a unit no translator is asked for', () => {
    const model = [
      said('h0', 'Attention Is All You Need', 'google:x'),
      no('h1'),
      said('a0', 'Ada Lovelace', 'self'),
      said(
        'p0',
        [
          { t: 'text', s: 'We study ' },
          { t: 'el', id: 'm' },
          { t: 'text', s: ' here.' },
        ],
        `runs:${ID}`,
      ),
    ]
    const free = [said('a0', 'Ada Lovelace', 'self'), no('h0')]
    expect(checkOf({ model, free, of: 5, identity: ID, units }).unchanged).toEqual({
      heading: { of: 2, model: 0, free: 0 },
      author: { of: 1, model: 0, free: 0 },
      para: { of: 1, model: 1, free: 0 },
      '-': { of: 1, model: 0, free: 0 },
    })
  })
})

const entry: LlmEntry = {
  provider: 'anthropic',
  model: 'claude-haiku-5-5',
  shape: 'anthropic-messages',
  json: 'schema',
  reasoning: { thinking: { type: 'disabled' }, effort: 'low' },
}
const sample: CheckSample = {
  v: 1,
  target: 'zh-CN',
  units: [
    unit('a', [t('Let '), el('m', 'math'), t(' hold.')], true),
    unit('b', [span('s', 'italic', [t('Words')]), t(' end.')]),
  ],
}

describe('what a check ran against', () => {
  it('moves with the model and with the sample; equal for the same', () => {
    const d = sampleDigestOf(sample)
    expect(d).toMatch(/^[0-9a-f]{64}$/)
    const a = checkAgainstOf(entry, d)
    expect(checkAgainstOf(entry, d)).toBe(a)
    expect(checkAgainstOf({ ...entry, model: 'claude-haiku-5-6' }, d)).not.toBe(a)
    const other = sampleDigestOf({ ...sample, units: sample.units.slice(0, 1) })
    expect(other).not.toBe(d)
    expect(checkAgainstOf(entry, other)).not.toBe(a)
  })
  it('the sample’s digest is stable under the key order of its JSON', () => {
    const reordered = JSON.parse(
      '{"units":[{"sentences":true,"content":[{"s":"Let ","t":"text"},{"kind":"math","id":"m","t":"el"},{"s":" hold.","t":"text"}],"id":"a"},{"content":[{"content":[{"s":"Words","t":"text"}],"style":"italic","id":"s","t":"span"},{"s":" end.","t":"text"}],"id":"b"}],"target":"zh-CN","v":1}',
    ) as CheckSample
    expect(sampleDigestOf(reordered)).toBe(sampleDigestOf(sample))
  })
  it('the sample’s schema reads a sample and refuses what is none', () => {
    expect(CheckSampleSchema.parse(JSON.parse(JSON.stringify(sample)))).toEqual(sample)
    expect(CheckSampleSchema.safeParse({ ...sample, v: 2 }).success).toBe(false)
    expect(CheckSampleSchema.safeParse({ ...sample, units: [{ id: 'x', content: [{ t: 'nope' }] }] }).success).toBe(
      false,
    )
  })
})
