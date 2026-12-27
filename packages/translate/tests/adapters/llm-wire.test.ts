// The LLM wire: the tags plan written in typed tags, read back by number, tolerantly. Replies here are German (written for
// these tests, no model's reply quoted).
import { describe, expect, it } from 'vitest'
import { accept } from '../../src/accept.ts'
import { readTagged } from '../../src/adapters/google.ts'
import {
  LLM_WIRE_DIGEST,
  llmWire,
  normalizeTyped,
  readTyped,
  readWire,
  UNIT_KINDS,
  writeTyped,
  writeUnit,
} from '../../src/adapters/llm-wire.ts'
import { goldenOf } from '../../src/testing/golden.ts'
import { planTags } from '../../src/wire/tags.ts'
import { DIGESTS } from '../digests.ts'
import { el, span, t, unit } from '../pieces.ts'
import { ENTRY, LLM_REPLIES, LLM_UNITS, NO_BREAK, TAGS_UNITS } from './fixtures.ts'

const FW_OPEN = String.fromCharCode(0xff1c)
const FW_CLOSE = String.fromCharCode(0xff1e)

describe('writeTyped', () => {
  it('an element by its kind’s letter and its slot, a span with text as a pair `s`', () => {
    const u = unit('u', [t('see '), el('1', 'math'), t(' and '), span('2', 'italic', [t('this')])])
    expect(writeTyped(u)).toMatch(/^see <m\d+\/> and <s\d+>this<\/s\d+>$/)
  })
  it('each kind its letter; a kind no letter names `x`', () => {
    const first = (kind: string) => writeTyped(unit('u', [t('a '), el('e', kind), t(' b')])).slice(2, 4)
    expect(first('cite')).toBe('<c')
    expect(first('ref')).toBe('<r')
    expect(first('eqref')).toBe('<r')
    expect(first('note-mark')).toBe('<f')
    expect(first('url')).toBe('<u')
    expect(first('display')).toBe('<d')
    expect(first('other')).toBe('<x')
    expect(first('code')).toBe('<x')
  })
  it('a boundary marker is `x`; nested pairs close by their own numbers', () => {
    expect(writeTyped(TAGS_UNITS[0] as never)).toBe('We study the problem. <x1/>It is hard.')
    expect(writeTyped(TAGS_UNITS[2] as never)).toBe('<s1>Bold words</s1> and <s2>a link <s3>inside</s3></s2> end.')
  })
})

// (what a model is sent for a tie is in its identity: an answer made for a wire with a marker there is asked again)
describe('a tie of the source', () => {
  it('is a space of the text, no tag', () => {
    expect(writeTyped(NO_BREAK)).toBe('It is absent from Cfg. A here. <x2/>We search the web. <x3/><f1/> Then we stop.')
  })
  it('is in the LLM wire’s behaviour digest', () => {
    expect(LLM_UNITS.map((u) => u.id)).toContain(NO_BREAK.id)
  })
})

describe('writeUnit: the unit as the model reads it, its kind and its typed text', () => {
  const u = unit('u', [t('see '), el('1', 'math'), t(' here')])
  it('every kind the format makes states its name, in words; the text is the typed tags', () => {
    expect(Object.keys(UNIT_KINDS).sort()).toEqual(
      [
        'para',
        'heading',
        'caption',
        'footnote',
        'cell',
        'abstract',
        'theorem',
        'figure',
        'author',
        'affiliation',
        'reference',
        'inkheads',
        'inkcontents',
        'inknotes',
        'inkorphan',
        'inknames',
        'inkreferences',
        'inkfigures',
        'name',
        'named',
      ].sort(),
    )
    for (const [kind, name] of Object.entries(UNIT_KINDS)) {
      expect(name, kind).toMatch(/^[a-z][a-z ]+[a-z]$/)
      expect(JSON.parse(writeUnit({ ...u, kind }))).toEqual({ kind: name, text: 'see <m1/> here' })
    }
    expect(UNIT_KINDS.para).toBe('paragraph')
    expect(UNIT_KINDS.cell).toBe('table cell')
    expect(UNIT_KINDS.reference).toBe('bibliography entry')
    expect(UNIT_KINDS.author).toBe('author')
    expect(UNIT_KINDS.affiliation).toBe('affiliation')
    expect(UNIT_KINDS.heading).toBe('heading')
  })
  it('a bibliography entry states it whatever its kind (the form with the block’s names, `named`, of one)', () => {
    expect(JSON.parse(writeUnit({ ...ENTRY, kind: 'named' })).kind).toBe('bibliography entry')
    expect(JSON.parse(writeUnit(ENTRY)).kind).toBe('bibliography entry')
  })
  it('a kind the table does not name goes as the unit states it; a unit that states none, its text alone', () => {
    expect(JSON.parse(writeUnit({ ...u, kind: 'poem' }))).toEqual({ kind: 'poem', text: 'see <m1/> here' })
    expect(writeUnit(u)).toBe(JSON.stringify({ text: 'see <m1/> here' }))
  })
  it('read back: a wire of its own is its kind and text; any other string none', () => {
    expect(readWire(writeUnit({ ...u, kind: 'author' }))).toEqual({ kind: 'author', text: 'see <m1/> here' })
    expect(readWire(writeUnit(u))).toEqual({ text: 'see <m1/> here' })
    for (const bad of ['see <m1/> here', '{"kind":"author"}', '{"text":1}', '{"kind":2,"text":"a"}', '["a"]', 'null'])
      expect(readWire(bad), bad).toBeNull()
  })
})

describe('readTyped', () => {
  it('round trip: every tags fixture unit reads back as the tags wire reads its own', () => {
    for (const [i, u] of TAGS_UNITS.entries())
      expect(readTyped(u, writeTyped(u)), `unit ${i}`).toEqual(readTagged(u, planTags(u).wire))
  })

  const u = unit('u', [
    t('As shown in '),
    el('a', 'cite'),
    t(', the '),
    span('b', 'italic', [t('model')]),
    t(' works.'),
  ])
  const taken = (raw: string) => {
    const r = readTyped(u, raw)
    return r !== null && accept(u, r.content).ok
  }
  it('the sent form', () => {
    expect(writeTyped(u)).toBe('As shown in <c1/>, the <s2>model</s2> works.')
    expect(taken('Wie in <c1/> gezeigt, funktioniert das <s2>Modell</s2>.')).toBe(true)
  })
  it('tolerance: the probe’s spellings read as the sent tags', () => {
    const plain = readTyped(u, 'Wie in <c1/> gezeigt, funktioniert das <s2>Modell</s2>.')
    for (const raw of [
      'Wie in < c1/> gezeigt, funktioniert das <s2>Modell</ s2>.',
      'Wie in <C1/> gezeigt, funktioniert das <S2>Modell</S2>.',
      `Wie in ${FW_OPEN}c1/${FW_CLOSE} gezeigt, funktioniert das <s2>Modell</s2>.`,
      'Wie in <c1 /> gezeigt, funktioniert das <s2>Modell</s2>.',
      'Wie in <x1/> gezeigt, funktioniert das <s2>Modell</s2>.',
    ])
      expect(readTyped(u, raw), raw).toEqual(plain)
    expect(normalizeTyped('< m1/> and </ s2> and <M1/>')).toBe('<m1/> and </s2> and <m1/>')
  })
  it('a number not sent, or a tag written twice, is unread', () => {
    expect(readTyped(u, 'Wie in <c3/> gezeigt, funktioniert das <s2>Modell</s2>.')).toBeNull()
    expect(readTyped(u, 'Wie in <c1/><c1/> gezeigt, funktioniert das <s2>Modell</s2>.')).toBeNull()
  })
  it('a reply whose numbered closers do not close their openers in order is unread (crossed tags)', () => {
    const nested = unit('n', [span('a', 'bold', [t('Outer '), span('b', 'italic', [t('inner')])]), t(' rest.')])
    expect(writeTyped(nested)).toBe('<s1>Outer <s2>inner</s2></s1> rest.')
    expect(readTyped(nested, '<s1>Außen <s2>Innen</s2></s1> Rest.')).not.toBeNull()
    expect(readTyped(nested, '<s1>Außen <s2>Innen</s1> Rest</s2>.')).toBeNull()
    expect(readTyped(nested, '<s1>Außen <s2>Innen</s2></s2> Rest.')).toBeNull()
    // siblings in another order are a translation's own: each closes its own opener
    const two = unit('t', [span('a', 'bold', [t('one')]), t(' and '), span('b', 'italic', [t('two')]), t('.')])
    expect(readTyped(two, '<s2>zwei</s2> und <s1>eins</s1>.')).not.toBeNull()
  })
  it('the length rule: a reply under 0.2 of a source of 200 characters or more is unread', () => {
    const long = unit('long', [t(`${'word '.repeat(79)}end.`)])
    expect(long.content.length === 1 && (long.content[0] as { s: string }).s.length).toBe(399)
    expect(readTyped(long, 'k'.repeat(60))).toBeNull()
    expect(readTyped(long, 'k'.repeat(100))).not.toBeNull()
    // a source under 200 characters is not held to it
    const short = unit('short', [t('word '.repeat(30))])
    expect(readTyped(short, 'k')).not.toBeNull()
  })
  it('the recorded replies read as recorded', () => {
    for (const [k, r] of LLM_REPLIES.entries()) {
      const unitOf = TAGS_UNITS[r.unit] as (typeof TAGS_UNITS)[number]
      const got = readTyped(unitOf, r.raw)
      expect(got !== null && accept(unitOf, got.content).ok, `reply ${k} (${r.why ?? ''})`).toBe(r.taken)
    }
  })
})

describe('digests', () => {
  it('LLM_WIRE_DIGEST is the golden outputs of writeUnit and readTyped over the tags fixtures, each stating a kind', () => {
    // (the fixture units are the tags wire's, each given a kind of the format's in turn: every kind's name is in the digest)
    expect(new Set(LLM_UNITS.map((u) => u.kind))).toEqual(new Set(Object.keys(UNIT_KINDS)))
    expect(LLM_UNITS.map(({ kind: _kind, ...u }) => u)).toEqual(TAGS_UNITS.map(({ kind: _kind, ...u }) => u))
    const got = goldenOf(llmWire, { target: 'zh-Hans', units: LLM_UNITS, replies: LLM_REPLIES })
    expect(llmWire.write(LLM_UNITS[0] as never, 'zh-Hans')).toBe(writeUnit(LLM_UNITS[0] as never))
    expect(got).toBe(LLM_WIRE_DIGEST)
    expect(DIGESTS.find((d) => d.name === 'LLM_WIRE_DIGEST')?.literal).toBe(LLM_WIRE_DIGEST)
  })
})
