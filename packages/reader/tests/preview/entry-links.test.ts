// A reference's own links in its card (preview/entry-links.ts, docs/PDF-READER.md §20.7 "Its links"): what its entry links to
// on A, each at its own words in the card's text, by what the part states of it; never an address read in the text.
import type { Link, Part, Placed, Unit } from '@readarxiv/format'
import { referenceText } from '@readarxiv/format/cites'
import { describe, expect, it } from 'vitest'
import { entryLinks } from '../../src/preview/entry-links.ts'

const id = 'd'.repeat(64)
const box: Link['box'] = [72, 498, 200, 507]
const member = (o: Partial<Placed> = {}): Placed => ({
  ord: 4,
  kind: 'reference',
  text: id,
  lead: 11,
  style: { role: 'serif', size: 9 },
  align: 'j',
  lines: [[6, 0, 72, 540, 500, 507, 498, 72, 540, 0, 9]],
  room: { below: 2, next: 11 },
  ...o,
})
/** the card's links of `content` with the member's elements and groups `m`, the page's links `links`: each as its words */
function linksOf(content: Unit['content'], m: Partial<Placed>, links: Link[]): [string, string][] {
  const unit: Unit = { id, kind: 'reference', entry: true, content }
  const mem = member(m)
  const part: Part = { format: 1, page: 6, paper: { faces: { fonts: [] } }, flows: [[mem]], links }
  const r = referenceText(unit, [mem])!
  return entryLinks(r.text, r.at, mem, part).map((l) => [r.text.slice(l.from, l.to), l.url])
}
const el = (k: string, text: string): NonNullable<Placed['els']>[number] => [
  k,
  { kind: 'url', text, ink: [[6, 100, 498, 200, 507, 500]] },
]

describe('entryLinks', () => {
  it('a \\url’s link at its characters, inside its element: never past what the annotation covers', () => {
    const content: Unit['content'] = [
      { t: 'text', s: 'A. Writer. A tool. ' },
      { t: 'el', id: '1', kind: 'url', src: '\\url{https://example.invalid/tool}' },
      { t: 'text', s: ', 2026. ' },
      { t: 'el', id: '2', kind: 'macro', src: '\\eprint{2601.00001}' },
    ]
    const m = { els: [el('1', 'https://example.invalid/tool'), el('2', 'arXiv:2601.00001 [cs.SE] .')] }
    expect(
      linksOf(content, m, [
        { box, owner: [4, '1'], text: 'https://example.invalid/tool', to: { url: 'https://example.invalid/tool' } },
        { box, owner: [4, '2'], text: 'arXiv:2601.00001', to: { url: 'https://arxiv.org/abs/2601.00001' } },
      ]),
    ).toEqual([
      ['https://example.invalid/tool', 'https://example.invalid/tool'],
      ['arXiv:2601.00001', 'https://arxiv.org/abs/2601.00001'],
    ])
  })
  it('a \\url broken over two lines one link, the stop at the break under neither annotation; one taking in the stop after it', () => {
    const content: Unit['content'] = [
      { t: 'text', s: 'F. Writer. In ' },
      { t: 'el', id: '1', kind: 'url', src: '\\url{https://example.invalid/v1/a.html}' },
      { t: 'text', s: '. See ' },
      { t: 'el', id: '3', kind: 'url', src: '\\url{https://example.invalid/b/}' },
      { t: 'text', s: '. 2026.' },
    ]
    const m = { els: [el('1', 'https://example.invalid/v1/a.html'), el('3', 'https://example.invalid/b/')] }
    const a = { url: 'https://example.invalid/v1/a.html' },
      b = { url: 'https://example.invalid/b/' }
    expect(
      linksOf(content, m, [
        { box, owner: [4, '1'], text: 'https://example', to: a },
        { box, owner: [4, '1'], text: 'invalid/v1/a.html', to: a },
        { box, owner: [4, '3'], text: 'https://example.invalid/b/.', to: b },
      ]),
    ).toEqual([
      ['https://example.invalid/v1/a.html', a.url],
      ['https://example.invalid/b/.', b.url],
    ])
  })
  it('an \\href’s link at its group’s words, its annotations over two lines one link', () => {
    const content: Unit['content'] = [
      { t: 'text', s: 'B. Author. ' },
      {
        t: 'span',
        id: '1',
        style: 'link',
        open: '\\href{https://doi.org/10.5555/x}{',
        close: '}',
        content: [{ t: 'text', s: 'A title over\ntwo lines' }],
      },
      { t: 'text', s: '. 2020.' },
    ]
    const m = { spans: [['1', { cmd: 'href', to: { url: 'https://doi.org/10.5555/x' } }]] as Placed['spans'] }
    const to = { url: 'https://doi.org/10.5555/x' }
    expect(
      linksOf(content, m, [
        { box, owner: [4, ''], text: 'Atitleover', to },
        { box, owner: [4, ''], text: 'two-lines', to },
      ]),
    ).toEqual([['A title over two lines', 'https://doi.org/10.5555/x']])
  })
  it('of two groups naming one address, each annotation at the one whose text alone holds its characters', () => {
    const content: Unit['content'] = [
      { t: 'span', id: '1', style: 'link', content: [{ t: 'text', s: 'Code' }] },
      { t: 'text', s: ' and ' },
      { t: 'span', id: '3', style: 'link', content: [{ t: 'text', s: 'data' }] },
      { t: 'text', s: '.' },
    ]
    const to = { url: 'https://example.invalid/r' }
    const m = {
      spans: [
        ['1', { cmd: 'href', to }],
        ['3', { cmd: 'href', to }],
      ] as Placed['spans'],
    }
    expect(linksOf(content, m, [{ box, owner: [4, ''], text: 'data', to }])).toEqual([['data', to.url]])
  })
  it('a link over bare words at its characters where they stand once as whole words, else none', () => {
    const content: Unit['content'] = [
      { t: 'text', s: 'C. Writer. Layer things. arXiv preprint arXiv:1607.06450, 2016.' },
    ]
    const to = { url: 'https://arxiv.org/abs/1607.06450' }
    expect(linksOf(content, {}, [{ box, owner: [4, ''], text: 'arXiv:1607.06450', to }])).toEqual([
      ['arXiv:1607.06450', to.url],
    ])
    // (twice in the text, or inside a longer word: nowhere)
    expect(linksOf(content, {}, [{ box, owner: [4, ''], text: 'arXiv', to }])).toEqual([])
    expect(linksOf(content, {}, [{ box, owner: [4, ''], text: '1607', to }])).toEqual([])
  })
  it('an address printed with no link stays text; a scheme the page refuses, a label’s link, another member’s: none', () => {
    const content: Unit['content'] = [
      { t: 'text', s: 'D. Writer. Mirror at https://example.invalid/m and ftp://example.invalid/f.' },
    ]
    expect(linksOf(content, {}, [])).toEqual([])
    expect(
      linksOf(content, {}, [
        { box, owner: [4, ''], text: 'ftp://example.invalid/f', to: { url: 'ftp://example.invalid/f' } },
        { box, owner: [4, ''], text: '[4]', label: 1, to: { url: 'https://example.invalid/l' } },
        { box, owner: [5, ''], text: 'https://example.invalid/m', to: { url: 'https://example.invalid/m' } },
        { box, owner: [4, ''], text: 'Mirror', to: { dest: '"cite.x"' } },
      ]),
    ).toEqual([])
  })
  it('two links of other addresses over one character: neither', () => {
    const content: Unit['content'] = [{ t: 'text', s: 'E. Writer. The words here and there.' }]
    expect(
      linksOf(content, {}, [
        { box, owner: [4, ''], text: 'wordshere', to: { url: 'https://example.invalid/a' } },
        { box, owner: [4, ''], text: 'hereand', to: { url: 'https://example.invalid/b' } },
      ]),
    ).toEqual([])
  })
  it('a word with two destinations is no link, and neither is any link that touches it, however far the chain runs (round fb3)', () => {
    // (three addresses over "one two", "two three", "three four": "two" and "three" each under two of them, so none is a link;
    // "five six" after them, touching none of their words, is)
    const content: Unit['content'] = [{ t: 'text', s: 'G. Writer. one two three four five six.' }]
    expect(
      linksOf(content, {}, [
        { box, owner: [4, ''], text: 'one two', to: { url: 'https://example.invalid/a' } },
        { box, owner: [4, ''], text: 'two three', to: { url: 'https://example.invalid/b' } },
        { box, owner: [4, ''], text: 'three four', to: { url: 'https://example.invalid/c' } },
        { box, owner: [4, ''], text: 'five six', to: { url: 'https://example.invalid/d' } },
      ]),
    ).toEqual([['five six', 'https://example.invalid/d']])
  })
  it('one address’s annotations are one link before it is judged: a word of it under another address withholds all of it, in either order', () => {
    // (A over "alpha beta" and "gamma", apart by white space alone: one link "alpha beta gamma"; B over "beta", a word with two
    // destinations: neither link stands, its "gamma" neither; and the mirror, A over "alpha" and "beta gamma", B over "gamma")
    const content: Unit['content'] = [{ t: 'text', s: 'H. Writer. alpha beta gamma.' }]
    const a = { url: 'https://example.invalid/a' },
      b = { url: 'https://example.invalid/b' }
    expect(
      linksOf(content, {}, [
        { box, owner: [4, ''], text: 'alpha beta', to: a },
        { box, owner: [4, ''], text: 'gamma', to: a },
        { box, owner: [4, ''], text: 'beta', to: b },
      ]),
    ).toEqual([])
    expect(
      linksOf(content, {}, [
        { box, owner: [4, ''], text: 'alpha', to: a },
        { box, owner: [4, ''], text: 'beta gamma', to: a },
        { box, owner: [4, ''], text: 'gamma', to: b },
      ]),
    ).toEqual([])
  })
  it('two annotations of one address with another address’s link between them and over none of their words: three links', () => {
    const content: Unit['content'] = [{ t: 'text', s: 'H. Writer. alpha beta gamma.' }]
    const a = { url: 'https://example.invalid/a' },
      b = { url: 'https://example.invalid/b' }
    expect(
      linksOf(content, {}, [
        { box, owner: [4, ''], text: 'alpha', to: a },
        { box, owner: [4, ''], text: 'beta', to: b },
        { box, owner: [4, ''], text: 'gamma', to: a },
      ]),
    ).toEqual([
      ['alpha', a.url],
      ['beta', b.url],
      ['gamma', a.url],
    ])
  })
  it('two annotations of one address in one element are never one across another address’s link between them: three links', () => {
    // (a paper's macro sets "Code Data Demo" with three links, A, B and A, its element owning all three annotations: joined as
    // one element's, A's two had covered B's "Data", and all three were withheld)
    const content: Unit['content'] = [
      { t: 'text', s: 'K. Writer. A study. ' },
      { t: 'el', id: '1', kind: 'macro', src: '\\links' },
      { t: 'text', s: '. 2026.' },
    ]
    const m = {
      els: [['1', { kind: 'macro', text: 'Code Data Demo', ink: [[6, 100, 498, 200, 507, 500]] }]] as Placed['els'],
    }
    const a = { url: 'https://example.invalid/a' },
      b = { url: 'https://example.invalid/b' }
    expect(
      linksOf(content, m, [
        { box, owner: [4, '1'], text: 'Code', to: a },
        { box, owner: [4, '1'], text: 'Data', to: b },
        { box, owner: [4, '1'], text: 'Demo', to: a },
      ]),
    ).toEqual([
      ['Code', a.url],
      ['Data', b.url],
      ['Demo', a.url],
    ])
  })
  it('two annotations of one address with another address’s link over the white space between them and their words: every link withheld', () => {
    // (A over "alpha beta" and over "gamma", B over "beta gamma": B stands in A's gap, so A's two are not one, and B holds a word
    // of each, "beta" and "gamma", each a word with two destinations)
    const content: Unit['content'] = [{ t: 'text', s: 'H. Writer. alpha beta gamma.' }]
    const a = { url: 'https://example.invalid/a' },
      b = { url: 'https://example.invalid/b' }
    expect(
      linksOf(content, {}, [
        { box, owner: [4, ''], text: 'alpha beta', to: a },
        { box, owner: [4, ''], text: 'gamma', to: a },
        { box, owner: [4, ''], text: 'beta gamma', to: b },
      ]),
    ).toEqual([])
  })
})
