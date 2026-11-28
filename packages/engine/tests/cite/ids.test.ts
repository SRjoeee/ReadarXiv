// What a reference names (`@readarxiv/engine/cite` ids.ts): an arXiv id after its prefixes, an old-style one, arXiv's DOI read
// as its id, a DOI with its trailing punctuation off; read from the reference's text, its elements' TeX, its groups' opening
// TeX and the addresses of its links (rule.ts referencesOf). Text of our own.
import type { Part, Placed, Unit } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { idsIn, referencesOf } from '../../src/cite/index.ts'

const ids = (...s: string[]) => idsIn(s)

describe('the ids a reference names', () => {
  it('an arXiv id after arXiv:, abs/ and arxiv.org/pdf/, its version dropped', () => {
    expect(ids('Preprint arXiv:2009.00014v2, 2021.').arxiv).toEqual(['2009.00014'])
    expect(ids('https://arxiv.org/abs/1607.06450').arxiv).toEqual(['1607.06450'])
    expect(ids('http://arxiv.org/pdf/1706.03762v7.pdf').arxiv).toEqual(['1706.03762'])
    expect(ids('https://export.arxiv.org/abs/2001.00001').arxiv).toEqual(['2001.00001'])
    expect(ids('ARXIV: 2001.00002 [cs.LG]').arxiv).toEqual(['2001.00002'])
    expect(ids('arXiv:1501.0001').arxiv).toEqual(['1501.0001'])
    expect(ids('arXiv:2001.00003 and arXiv:2001.00003v2; abs/2001.00004').arxiv).toEqual(['2001.00003', '2001.00004'])
  })
  it('a number after no prefix is no id', () => {
    expect(ids('Pages 2009.00014 and 1234.56789, vol. 2001.0001').arxiv).toEqual([])
    // (a number running on past an id's digits is no id)
    expect(ids('arXiv:2009.000141').arxiv).toEqual([])
    expect(ids('arXiv:2009.00014v').arxiv).toEqual(['2009.00014'])
  })
  it('an old-style id', () => {
    expect(ids('arXiv:hep-th/9901001v2').arxiv).toEqual(['hep-th/9901001'])
    expect(ids('arXiv:math.AG/0211159').arxiv).toEqual(['math.AG/0211159'])
    expect(ids('https://arxiv.org/abs/cond-mat/0102536').arxiv).toEqual(['cond-mat/0102536'])
    expect(ids('arXiv:hep-th/99010012').arxiv).toEqual([])
  })
  it('arXiv’s DOI is the arXiv id', () => {
    expect(ids('doi:10.48550/arXiv.2009.00014')).toEqual({ arxiv: ['2009.00014'], doi: [] })
    expect(ids('https://doi.org/10.48550/ARXIV.1607.06450.')).toEqual({ arxiv: ['1607.06450'], doi: [] })
  })
  it('a DOI’s trailing punctuation is dropped, and it is lower-cased', () => {
    expect(ids('doi: 10.1145/3292500.3330701.').doi).toEqual(['10.1145/3292500.3330701'])
    expect(ids('(see 10.1000/ABC.Def)];').doi).toEqual(['10.1000/abc.def'])
    expect(ids('\\doi{10.1038/nature14539}').doi).toEqual(['10.1038/nature14539'])
    expect(ids('https://doi.org/10.1016/S0140-6736(20)30183-5,').doi).toEqual(['10.1016/s0140-6736(20)30183-5'])
    expect(ids('10.12/short and 10.1234567890/long').doi).toEqual([])
  })
})

const hex = (c: string) => c.repeat(64)
const member = (ord: number, text: string, page: number, o: Partial<Placed> = {}): Placed => ({
  ord,
  kind: 'reference',
  text,
  lead: 12,
  style: { role: 'serif', size: 9 },
  align: 'j',
  lines: [[page, 0, 72, 300, 500, 507, 498, 72, 300, 0, 9]],
  room: { below: 2, next: 12 },
  ...o,
})
const part = (page: number, flow: Placed[], links: Part['links'] = []): Part => ({
  format: 1,
  page,
  paper: { faces: { fonts: [] } },
  flows: [flow],
  links,
})
const unit = (id: string, content: Unit['content'], o: Partial<Unit> = {}): Unit => ({
  id,
  kind: 'reference',
  entry: true,
  content,
  ...o,
})

describe('the references of a layer, their text and their ids', () => {
  it('a link’s URL whose owner is the reference’s member names its id', () => {
    const a = unit(hex('a'), [
      { t: 'text', s: 'A. Alder. Quiet lattices. ' },
      { t: 'el', id: '1', kind: 'url', src: '\\url{x}' },
    ])
    const b = unit(hex('b'), [{ t: 'text', s: 'B. Birch. Warm rooms.' }])
    const p = part(
      3,
      [member(4, a.id, 3, { els: [['1', { kind: 'url', copy: 'link', ink: [] }]] }), member(5, b.id, 3)],
      [
        { box: [0, 0, 1, 1], to: { url: 'https://arxiv.org/abs/2007.00007' }, owner: [4, '1'] },
        { box: [0, 0, 1, 1], to: { url: 'https://doi.org/10.1000/other' }, owner: [9, ''] },
        { box: [0, 0, 1, 1], to: { url: 'https://doi.org/10.1000/unowned' } },
        { box: [0, 0, 1, 1], to: { dest: '"cite.x"' }, owner: [5, ''] },
      ],
    )
    const refs = referencesOf(
      [a, b],
      new Map([[3, p]]),
      new Map([
        [a.id, [3]],
        [b.id, [3]],
      ]),
    )
    expect(refs).toEqual([
      { unit: a.id, text: 'A. Alder. Quiet lattices. link', arxiv: ['2007.00007'], doi: [] },
      { unit: b.id, text: 'B. Birch. Warm rooms.', arxiv: [], doi: [] },
    ])
  })
  it('a URL in a \\url element’s src names its id, and so does a group’s opening TeX', () => {
    const a = unit(hex('a'), [
      { t: 'text', s: 'A. Alder. ' },
      {
        t: 'span',
        id: '1',
        style: 'link',
        open: '\\href{https://doi.org/10.1000/ABC}{',
        content: [{ t: 'text', s: 'Rooms' }],
      },
      { t: 'text', s: '. ' },
      { t: 'el', id: '2', kind: 'url', src: '\\url{https://arxiv.org/abs/2005.00005v1}' },
    ])
    const p = part(2, [member(0, a.id, 2, { els: [['2', { kind: 'url', copy: 'online', ink: [] }]] })])
    expect(referencesOf([a], new Map([[2, p]]), new Map([[a.id, [2]]]))).toEqual([
      { unit: a.id, text: 'A. Alder. Rooms. online', arxiv: ['2005.00005'], doi: ['10.1000/abc'] },
    ])
  })
  it('a reference is a bibliography entry or a biblatex entry, read over every member on its pages', () => {
    const a = unit(hex('a'), [
      { t: 'text', s: 'A. Alder. Long ' },
      { t: 'el', id: '1', kind: 'macro', src: '\\x' },
    ])
    const ink = unit(hex('b'), [{ t: 'text', s: 'B. Birch. Ink entry.' }], { kind: 'inkreferences', entry: undefined })
    const para = unit(hex('c'), [{ t: 'text', s: 'A paragraph arXiv:2001.00001.' }], { kind: 'para', entry: undefined })
    // (a reference's form with the author block's names: entry, kind `named`, never placed)
    const named = unit(hex('d'), [{ t: 'text', s: 'A. Alder.' }], { kind: 'named' })
    const noEntry = unit(hex('e'), [{ t: 'text', s: 'Not an entry.' }], { entry: undefined })
    const p5 = part(5, [
      member(9, a.id, 5),
      member(10, ink.id, 5, { kind: 'inkreferences' }),
      member(11, para.id, 5, { kind: 'para' }),
    ])
    const p6 = part(6, [
      member(0, a.id, 6, { els: [['1', { kind: 'macro', text: 'title', ink: [] }]] }),
      member(1, noEntry.id, 6),
    ])
    const pages = new Map([
      [a.id, [6, 5, 5]],
      [ink.id, [5]],
      [para.id, [5]],
      [noEntry.id, [6]],
    ])
    const refs = referencesOf(
      [a, ink, para, named, noEntry],
      new Map([
        [5, p5],
        [6, p6],
      ]),
      pages,
    )
    expect(refs.map((r) => [r.unit, r.text])).toEqual([
      [a.id, 'A. Alder. Long title'],
      [ink.id, 'B. Birch. Ink entry.'],
    ])
  })
  it('a reference no part read places is none', () => {
    const a = unit(hex('a'), [{ t: 'text', s: 'A. Alder.' }])
    expect(referencesOf([a], new Map(), new Map([[a.id, [3]]]))).toEqual([])
  })
})
