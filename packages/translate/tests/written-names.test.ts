// A name a paper writes itself (src/written.ts): a unit whose whole text is a babel name's English value ("Abstract", an
// own "REFERENCES" head, an "Abstract." before the abstract's first line) is answered by the chain itself with the target's
// word for the name, asked of no translator: the free engines answer a bare "Abstract" with the adjective. The row is the
// unit's own content with the word in its place: every group, every element and every other character where the unit holds
// it, so the page lays it as it lays any row (its alignment, its room, its links, its rules and frames, the paragraph that
// shares its row). A unit that is no title by what it states, or whose words stand in more than one piece, is the
// translators' as before. Synthetic units; the shapes of the last block are those of the independent review of #758
// (2026-12-18), read off its prepared samples.
import { describe, expect, it } from 'vitest'
import { askedOf } from '../src/bundle.ts'
import { CHAIN_DIGEST, chainOf } from '../src/chain.ts'
import type { OutPiece, Piece, Result, UnitIn } from '../src/contract.ts'
import { sha256Hex } from '../src/sha256.ts'
import { fakeTranslator } from '../src/testing/fakes.ts'
import { fakeClock } from '../src/testing/ports.ts'
import { WRITTEN_DIGEST, writtenName, writtenRow } from '../src/written.ts'
import { el, quiet, span, t } from './pieces.ts'

const all = async (it: AsyncIterable<Result>): Promise<Result[]> => {
  const out: Result[] = []
  for await (const r of it) out.push(r)
  return out
}
const upper = (ps: OutPiece[]): OutPiece[] =>
  ps.map((p) =>
    p.t === 'text' ? { t: 'text', s: `<${p.s}>` } : p.t === 'span' ? { ...p, content: upper(p.content) } : p,
  )
/** an engine that answers every text in angle brackets: a row of its own is told from the chain's at a glance */
const engine = () => fakeTranslator({ identity: 'engine:fake', reply: (content) => upper(content) })
const of = (kind: string | undefined, content: Piece[], id = 'u'): UnitIn =>
  kind === undefined ? { id, content } : { id, kind, content }
const one = async (u: UnitIn, target = 'zh-Hans') => {
  const e = engine()
  const [r] = await all(chainOf({ clock: fakeClock() }).translate([u], target, { translators: [e] }))
  return { r: r as Result, asked: e.calls.length }
}
const text = (ps: readonly OutPiece[]): string =>
  ps.map((p) => (p.t === 'text' ? p.s : p.t === 'span' ? text(p.content) : `{${p.id}}`)).join('')

describe('a unit that is a babel name is answered by the target’s word, asked of no translator', () => {
  it('a heading that is the name alone', async () => {
    const { r, asked } = await one(of('heading', [t('Abstract')]))
    expect(r).toEqual({ id: 'u', ok: true, content: [{ t: 'text', s: '摘要' }], by: 'self' })
    expect(asked).toBe(0)
  })
  it('each target its own word, a target read as the typesetter reads it', () => {
    const u = of('heading', [t('References')])
    for (const [target, word] of [
      ['zh-Hans', '参考文献'],
      ['zh', '参考文献'],
      ['zh-Hant', '參 考 資 料'],
      ['ja', '参考文献'],
      ['de', 'Literatur'],
      ['de-AT', 'Literatur'],
      ['ru', 'Список литературы'],
    ] as const)
      expect(text(writtenRow(u, target) ?? []), target).toBe(word)
  })
  it('the original’s case, its closing mark and its white space kept', () => {
    expect(text(writtenRow(of('inkheads', [t('REFERENCES')]), 'de')!)).toBe('LITERATUR')
    expect(text(writtenRow(of('inkorphan', [t('Abstract.')]), 'de')!)).toBe('Zusammenfassung.')
    expect(text(writtenRow(of('inkorphan', [t('Abstract: ')]), 'zh-Hans')!)).toBe('摘要: ')
    expect(text(writtenRow(of('heading', [t(' A B S T R A C T ')]), 'fr')!)).toBe(' RÉSUMÉ ')
    expect(text(writtenRow(of('heading', [t('List of Figures')]), 'de')!)).toBe('Abbildungsverzeichnis')
    expect(text(writtenRow(of('heading', [t('abstract')]), 'de')!)).toBe('Zusammenfassung')
  })
  it('every kind a class prints a title as, and a heading', () => {
    for (const kind of ['heading', 'inkorphan', 'inkheads', 'inkcontents', 'inknotes', 'inknames'])
      expect(writtenName(of(kind, [t('Appendix')])), kind).toBe('appendix')
  })
  it('a paragraph or an abstract that is one word set in a group of its own (a title the author styled)', () => {
    expect(writtenName(of('para', [span('1', 'bold', [t('Abstract')])]))).toBe('abstract')
    expect(writtenName(of('abstract', [span('1', 'bold', [t('Abstract')])]))).toBe('abstract')
    expect(writtenName(of('para', [quiet('a'), span('1', 'other', [t('Contents')])]))).toBe('contents')
    // (a paragraph that is the bare word states no title: a list's item, a line of a definition)
    expect(writtenName(of('para', [t('Abstract')]))).toBeNull()
    expect(writtenName(of('para', [t('Index')]))).toBeNull()
  })
  it('the names the targets have words for: proof, preface and glossary too', async () => {
    expect(text(writtenRow(of('heading', [t('Proof.')]), 'zh-Hans')!)).toBe('证明.')
    expect(text(writtenRow(of('heading', [t('Glossary')]), 'ja')!)).toBe('用語集')
    expect(text(writtenRow(of('heading', [t('Preface')]), 'de')!)).toBe('Vorwort')
  })
})

describe('what is the translators’ as before', () => {
  const engines = async (u: UnitIn, target = 'zh-Hans') => {
    const { r, asked } = await one(u, target)
    expect(r.ok && r.by, JSON.stringify(u)).toBe('engine:fake')
    expect(asked).toBe(1)
  }
  it('a target with no word for the name, or no rule set', async () => {
    await engines(of('heading', [t('Proof')]), 'zh-Hant')
    await engines(of('heading', [t('Glossary')]), 'zh-Hans')
    await engines(of('heading', [t('Abstract')]), 'eo')
    expect(writtenRow(of('heading', [t('Proof')]), 'zh-Hant')).toBeNull()
  })
  it('a float’s label word: Figure, Table', async () => {
    await engines(of('heading', [t('Table')]))
    await engines(of('inkorphan', [t('Figure')]))
  })
  it('a unit that is no title by its kind: a float’s, a table’s, a list’s, the title block’s, the bibliography’s', async () => {
    for (const kind of [
      'cell',
      'caption',
      'figure',
      'inkfigures',
      'reference',
      'inkreferences',
      'author',
      'affiliation',
      'title',
      'theorem',
      'footnote',
      'name',
      undefined,
    ])
      await engines(of(kind, [span('1', 'bold', [t('Index')])]))
  })
  it('a text that is more than the name', async () => {
    await engines(of('heading', [t('Abstract and keywords')]))
    await engines(of('heading', [t('Appendix A')]))
    await engines(of('heading', [t('1 Abstract')]))
  })
  it('an element that sets something beside the word', async () => {
    await engines(of('heading', [t('Abstract'), el('m', 'math')]))
    await engines(of('heading', [t('Abstract'), el('n', 'note-mark')]))
    await engines(of('heading', [el('c', 'cite'), t(' Index')]))
  })
})

describe('the shapes of the review of #758: the row is the unit’s own content, the word alone another', () => {
  it('A2: a command the source reader calls silent stays in the row where it stood (its ink is the page’s to move)', async () => {
    const u = of('heading', [{ t: 'el', id: 'i', kind: 'macro', silent: 1 }, t(' Index')])
    const { r } = await one(u)
    expect(r.ok && r.content).toEqual([
      { t: 'el', id: 'i' },
      { t: 'text', s: ' 索引' },
    ])
  })
  it('A3: a word in two groups (two links, two colours) is the translators’, each group theirs to bring back', async () => {
    const two = of('heading', [span('a', 'link', [t('List')], true), t(' of '), span('b', 'link', [t('Tables')], true)])
    const colours = of('heading', [span('r', 'other', [t('Ab')]), t('stract')])
    for (const u of [two, colours]) {
      const { r, asked } = await one(u)
      expect(r.ok && r.by).toBe('engine:fake')
      expect(asked).toBe(1)
    }
  })
  it('A3: a word in one group keeps it: its link, its colour, its underline, its frame', async () => {
    for (const style of ['link', 'other', 'bold']) {
      const u = of('heading', [span('g', style, [t('Abstract')], style === 'link')])
      const { r } = await one(u, 'de')
      expect(r.ok && r.content, style).toEqual([{ t: 'span', id: 'g', content: [{ t: 'text', s: 'Zusammenfassung' }] }])
    }
    const nested = of('heading', [span('o', 'other', [span('i', 'bold', [t('Abstract')]), quiet('q')])])
    expect(writtenRow(nested, 'ja')).toEqual([
      {
        t: 'span',
        id: 'o',
        content: [
          { t: 'span', id: 'i', content: [{ t: 'text', s: '概要' }] },
          { t: 'el', id: 'q' },
        ],
      },
    ])
  })
  it('A5: a name that runs into its paragraph keeps its closing mark, so the paragraph follows the word as it followed the original’s', () => {
    expect(writtenRow(of('inkorphan', [t('Abstract.')]), 'zh-Hans')).toEqual([{ t: 'text', s: '摘要.' }])
  })
  it('C1: a bibliography’s entry that is the word is a reference’s unit, never a name', async () => {
    const { r, asked } = await one(of('reference', [t('Abstract')]))
    expect(r.ok && r.by).toBe('engine:fake')
    expect(asked).toBe(1)
  })
})

describe('what a row is kept by', () => {
  const old = (u: UnitIn) =>
    sha256Hex(JSON.stringify([u.kind ?? null, u.content, u.sentences === true, u.strict === true, u.entry === true]))
  it('a name’s statement names the rule and the words: a row made before them is asked again, by the chain itself', () => {
    const name = of('heading', [t('Abstract')])
    expect(askedOf(name)).not.toBe(old(name))
    expect(askedOf(name)).toBe(
      sha256Hex(JSON.stringify(['heading', [{ t: 'text', s: 'Abstract' }], false, false, false, WRITTEN_DIGEST])),
    )
    expect(WRITTEN_DIGEST).toMatch(/^w1:[0-9a-f]{64}$/)
  })
  it('every other unit’s statement is as it was: its rows are kept', () => {
    for (const u of [
      of('heading', [t('Introduction')]),
      of('para', [t('Abstract')]),
      of('cell', [t('Index')]),
      of('heading', [t('Abstract'), el('m', 'math')]),
      of(undefined, [t('Abstract')]),
    ])
      expect(askedOf(u), JSON.stringify(u)).toBe(old(u))
  })
  it('the chain’s identity is as it was: no stored statement’s outcome moved', () => {
    expect(CHAIN_DIGEST).toBe('39268ab1645fffaffdfabbfb7389961d6ea0b02a87350f236ee5f76f981e8023')
  })
})
