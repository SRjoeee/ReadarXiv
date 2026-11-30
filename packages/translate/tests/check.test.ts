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

describe('what a check reports: by unit kind, the replies equal to their source, and the units the model left', () => {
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
      heading: { of: 2, model: 1, free: 1, left: ['h0'] },
      author: { of: 1, model: 1, free: 0, left: ['a0'] },
      para: { of: 1, model: 1, free: 0, left: ['p0'] },
      '-': { of: 1, model: 0, free: 1, left: [] },
    })
    // (every unit accepted on both sides, but the model left an author and a paragraph the free chain translated)
    expect(c).toMatchObject({ ok: false, accepted: 5, of: 5, free: 5 })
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
      heading: { of: 2, model: 0, free: 0, left: [] },
      author: { of: 1, model: 0, free: 0, left: [] },
      para: { of: 1, model: 1, free: 0, left: ['p0'] },
      '-': { of: 1, model: 0, free: 0, left: [] },
    })
  })
})

describe('the pass line reads kinds: in no kind does the model leave more units as their source than the free chain', () => {
  const said = (id: string, s: string, by: string): Result => ({ id, ok: true, content: [{ t: 'text', s }], by })
  const units: UnitIn[] = [
    { ...unit('h0', [t('A Title of Our Own')]), kind: 'heading' },
    { ...unit('h1', [t('Method')]), kind: 'heading' },
    { ...unit('a0', [t('Ada Lovelace')]), kind: 'author' },
    { ...unit('f0', [t('Analytical Engine Works, London')]), kind: 'affiliation' },
    { ...unit('c0', [t('ResNet-50')]), kind: 'cell' },
    { ...unit('p0', [t('We study it here.')]), kind: 'para' },
  ]
  const free = [
    said('h0', 'Ein Titel von uns', 'google:x'),
    said('h1', 'Methode', 'google:x'),
    said('a0', 'Ада Лавлейс', 'google:x'),
    said('f0', 'Werkstatt der Analytischen Maschine, London', 'microsoft:y'),
    said('c0', 'ResNet-50', 'google:x'),
    said('p0', 'Wir untersuchen es hier.', 'google:x'),
  ]
  it('the shape of 2026-11-29: a title and an author left by the model, translated by the free chain, is no pass', () => {
    const model = [
      said('h0', 'A Title of Our Own', ID),
      said('h1', 'Methode', ID),
      said('a0', 'Ada Lovelace', ID),
      said('f0', 'Werkstatt der Analytischen Maschine, London', ID),
      said('c0', 'ResNet-50', ID),
      said('p0', 'Wir untersuchen es hier.', ID),
    ]
    const c = checkOf({ model, free, of: 6, identity: ID, units })
    expect(c).toMatchObject({ ok: false, accepted: 6, of: 6, free: 6 })
    expect(c.unchanged.heading).toEqual({ of: 2, model: 1, free: 0, left: ['h0'] })
    expect(c.unchanged.author).toEqual({ of: 1, model: 1, free: 0, left: ['a0'] })
    // (one kind is enough: the author alone)
    const titled = model.map((r) => (r.id === 'h0' ? said('h0', 'Ein Titel von uns', ID) : r))
    expect(checkOf({ model: titled, free, of: 6, identity: ID, units }).ok).toBe(false)
  })
  it('a kind both leave alike (a model’s name in a table cell) is a pass', () => {
    const model = free.map((r) => ({ ...r, by: ID }))
    const c = checkOf({ model, free, of: 6, identity: ID, units })
    expect(c).toMatchObject({ ok: true, accepted: 6, of: 6, free: 6 })
    expect(c.unchanged.cell).toEqual({ of: 1, model: 1, free: 1, left: ['c0'] })
  })
  it('a kind the model leaves less often than the free chain is a pass', () => {
    const model = [
      ...free.slice(0, 4).map((r) => ({ ...r, by: ID })),
      said('c0', 'ResNet-50-Netz', ID),
      said('p0', 'x', ID),
    ]
    expect(checkOf({ model, free, of: 6, identity: ID, units })).toMatchObject({
      ok: true,
      unchanged: { cell: { of: 1, model: 0, free: 1, left: [] } },
    })
  })
  it('accepted below the free chain is no pass, as before, with no unit left', () => {
    const model = [...free.slice(0, 5).map((r) => ({ ...r, by: ID })), no('p0')]
    const c = checkOf({ model, free, of: 6, identity: ID, units })
    expect(c).toMatchObject({ ok: false, accepted: 5, of: 6, free: 6 })
    expect(Object.values(c.unchanged).every((k) => k.model <= k.free)).toBe(true)
  })
})

describe('the check’s contract with its caller: a sample holds only units a right translation changes', () => {
  const said = (id: string, s: string, by: string): Result => ({ id, ok: true, content: [{ t: 'text', s }], by })
  it('a unit whose right translation is its source tells the check nothing, and fails it against a free chain that changes it', () => {
    // (an author unit that is nothing but a name: the prompt keeps a person's name as written, so the model that is right
    // leaves it, and a free chain that transliterates it counts against the model)
    const units: UnitIn[] = [
      { ...unit('a0', [t('Given Surname')]), kind: 'author' },
      { ...unit('p0', [t('We study it here.')]), kind: 'para' },
    ]
    const model = [said('a0', 'Given Surname', ID), said('p0', 'Мы изучаем это здесь.', ID)]
    const free = [said('a0', 'Гивен Сёрнейм', 'google:x'), said('p0', 'Мы изучаем это здесь.', 'google:x')]
    const c = checkOf({ model, free, of: 2, identity: ID, units })
    expect(c).toMatchObject({ ok: false, accepted: 2, of: 2, free: 2 })
    expect(c.unchanged.author).toEqual({ of: 1, model: 1, free: 0, left: ['a0'] })
  })
  it('an author unit with words between its names is one a right translation changes: it tells the check something', () => {
    const units: UnitIn[] = [{ ...unit('a1', [t('Given Surname and Other Name')]), kind: 'author' }]
    // (the model keeps the names and translates the word between them; the free chain transliterates them as well)
    const model = [said('a1', 'Given Surname и Other Name', ID)]
    const free = [said('a1', 'Гивен Сёрнейм и Азер Нейм', 'google:x')]
    expect(checkOf({ model, free, of: 1, identity: ID, units })).toMatchObject({
      ok: true,
      unchanged: { author: { of: 1, model: 0, free: 0, left: [] } },
    })
    // (a model that left the word between them too is seen)
    expect(
      checkOf({ model: [said('a1', 'Given Surname and Other Name', ID)], free, of: 1, identity: ID, units }),
    ).toMatchObject({ ok: false, unchanged: { author: { of: 1, model: 1, free: 0, left: ['a1'] } } })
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
