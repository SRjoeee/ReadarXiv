// The citation file (link previews, phase 2: `@readarxiv/format/cites`): read back as written, its every bound and guard; the
// one reading of a reference's own text, which the card and the tie rule both read; and an abstract as its card shows it.
// References, records and abstracts of our own.
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  abstractText,
  type Cite,
  type Cites,
  CITES_BOUNDS,
  CITES_FORMAT,
  memberOf,
  readCites,
  referenceText,
  writeCites,
} from '../src/cites.ts'
import { FormatError, type Part, type Placed, type Unit, utf8 } from '../src/index.ts'

const hex = (c: string) => c.repeat(64)
const cite = (unit: string, o: Partial<Cite> = {}): Cite => ({
  unit,
  title: 'A plain title of a made-up paper',
  authors: ['Alder', 'Birch'],
  count: 2,
  year: 2020,
  arxiv: '2001.01234',
  doi: null,
  abstract: 'An abstract of our own.',
  from: ['s2', 's2', 's2', 's2'],
  by: 'id',
  ...o,
})
const file = (cites: Cite[], o: Partial<Cites> = {}): Cites => ({
  format: CITES_FORMAT,
  paper: '2401.01234v2',
  asked: { s2: 1_764_000_000_000, arxiv: null },
  rule: '1.3fa2c9d0',
  cites,
  ...o,
})
const refused = (bytes: Uint8Array, why: FormatError['why']) => {
  try {
    readCites(bytes)
  } catch (e) {
    expect(e).toBeInstanceOf(FormatError)
    expect((e as FormatError).kind).toBe('cites')
    expect((e as FormatError).why).toBe(why)
    return
  }
  throw new Error('read')
}
const raw = (v: unknown) => utf8(JSON.stringify(v))

describe('the citation file', () => {
  it('a file reads back as written', () => {
    const f = file([
      cite(hex('a')),
      cite(hex('b'), { arxiv: null, doi: '10.1000/xyz', abstract: null, from: ['s2', 's2', 's2', null], by: 'title' }),
    ])
    const { bytes, digest } = writeCites(f)
    expect(digest).toBe(createHash('sha256').update(bytes).digest('hex'))
    expect(readCites(bytes, digest)).toEqual(f)
    // (canonical: keys sorted, no spacing)
    expect(new TextDecoder().decode(bytes).startsWith('{"asked":{"arxiv":null,"s2":')).toBe(true)
  })
  it('a file of arXiv’s answer alone reads: Semantic Scholar not asked', () => {
    const f = file(
      [
        cite(hex('a'), { from: ['arxiv', 'arxiv', 'arxiv', 'arxiv'] }),
        cite(hex('b'), { abstract: null, from: ['arxiv', 'arxiv', 'arxiv', null] }),
      ],
      { asked: { s2: null, arxiv: 1_764_000_000_000 } },
    )
    const { bytes, digest } = writeCites(f)
    expect(readCites(bytes, digest)).toEqual(f)
  })
  it('a field of a provider the file says was not asked is refused', () => {
    // (a provider's null ask is its absence from the file: no field of it can stand there)
    const s2Alone = { asked: { s2: 1_764_000_000_000, arxiv: null } }
    refused(raw(file([cite(hex('a'), { from: ['s2', 's2', 's2', 'arxiv'] })], s2Alone)), 'schema')
    const arxivAlone = { asked: { s2: null, arxiv: 1_764_000_000_000 } }
    refused(raw(file([cite(hex('a'))], arxivAlone)), 'schema')
    expect(() => writeCites(file([cite(hex('a'))], arxivAlone))).toThrow(FormatError)
    // (and a file asked of neither holds nothing anyone gave)
    refused(raw(file([], { asked: { s2: null, arxiv: null } })), 'schema')
  })
  it('a digest that is not its bytes is refused', () => {
    const { bytes } = writeCites(file([cite(hex('a'))]))
    try {
      readCites(bytes, hex('0'))
      throw new Error('read')
    } catch (e) {
      expect((e as FormatError).why).toBe('digest')
    }
  })
  it('a unit twice is refused', () => {
    refused(raw(file([cite(hex('a')), cite(hex('a'))])), 'schema')
    expect(() => writeCites(file([cite(hex('a')), cite(hex('a'))]))).toThrow(FormatError)
  })
  it('units out of order are refused (by unit, ascending)', () => {
    refused(raw(file([cite(hex('b')), cite(hex('a'))])), 'schema')
  })
  it('an unknown source is refused', () => {
    refused(raw(file([cite(hex('a'), { from: ['s2', 's2', 'crossref', 's2'] as never })])), 'schema')
  })
  it('a cite with no author is refused', () => {
    refused(raw(file([cite(hex('a'), { authors: [] })])), 'schema')
  })
  it('an abstract and its provider stand together', () => {
    refused(raw(file([cite(hex('a'), { abstract: null })])), 'schema')
    refused(raw(file([cite(hex('a'), { from: ['s2', 's2', 's2', null] })])), 'schema')
  })
  it('an abstract of 12,001 characters is refused', () => {
    expect(
      readCites(writeCites(file([cite(hex('a'), { abstract: 'x'.repeat(12_000) })])).bytes).cites[0]!.abstract,
    ).toHaveLength(12_000)
    refused(raw(file([cite(hex('a'), { abstract: 'x'.repeat(12_001) })])), 'schema')
  })
  it('a file past 4 MiB is refused', () => {
    const big = file(
      Array.from({ length: 400 }, (_, i) => cite(i.toString(16).padStart(64, '0'), { abstract: 'y'.repeat(12_000) })),
    )
    const bytes = raw(big)
    expect(bytes.length).toBeGreaterThan(CITES_BOUNDS.bytes)
    refused(bytes, 'bounds')
    expect(() => writeCites(big)).toThrow(/past/)
  })
  it('a file of 600 cites with 3,000-character abstracts reads within CITES_BOUNDS', () => {
    const f = file(
      Array.from({ length: 600 }, (_, i) =>
        cite(i.toString(16).padStart(64, '0'), {
          authors: ['Alder', 'Birch', 'Cedar'],
          count: 7,
          abstract: 'z'.repeat(3000),
        }),
      ),
    )
    const { bytes, digest } = writeCites(f)
    expect(bytes.length).toBeGreaterThan(1.9e6)
    expect(bytes.length).toBeLessThan(2.1e6)
    expect(readCites(bytes, digest).cites).toHaveLength(600)
  })
  it('not JSON, or not UTF-8, is refused', () => {
    refused(utf8('{"format":1,'), 'json')
    refused(Uint8Array.from([0x7b, 0xff, 0x7d]), 'json')
  })
  it('a file of another format is refused', () => {
    refused(raw(file([], { format: 2 as never })), 'schema')
  })
})

// The reader's rows of before (packages/reader/tests/preview/reference-text.test.ts at the move), copied: the one member's
// reading is the reader's byte for byte
const id = hex('b')
const unit: Unit = {
  id,
  kind: 'reference',
  entry: true,
  content: [
    { t: 'text', s: 'A. Author and B.  Writer.\n The ' },
    { t: 'el', id: '1', kind: 'math', src: '\\mathcal{O}(n)' },
    { t: 'text', s: ' bound. ' },
    { t: 'span', id: '2', style: 'italic', content: [{ t: 'text', s: 'Journal' }] },
    { t: 'text', s: ', 2020' },
    { t: 'el', id: '3', kind: 'macro', src: '\\sage' },
    { t: 'el', id: '4', kind: 'macro', src: '\\hl{x}' },
    { t: 'text', s: '.' },
  ],
}
const member = (o: Partial<Placed> = {}): Placed => ({
  ord: 7,
  kind: 'reference',
  text: id,
  lead: 12,
  style: { role: 'serif', size: 9 },
  align: 'j',
  lines: [[4, 0, 72, 300, 500, 507, 498, 72, 300, 0, 9]],
  room: { below: 2, next: 12 },
  els: [
    ['1', { kind: 'math', copy: 'O(n)', ink: [[4, 120, 498, 140, 507, 500]] }],
    ['3', { kind: 'macro', ink: [] }],
    ['4', { kind: 'macro', text: 'x', copy: 'ignored', ink: [[4, 200, 498, 204, 507, 500]] }],
  ],
  label: {
    kind: 'number',
    ink: [4, 60, 498, 70, 507, 500],
    style: { role: 'serif', size: 9 },
    num: ['[12]', [4, 60, 498, 70, 507, 500]],
  },
  ...o,
})
const part = (...m: Placed[]): Part => ({ format: 1, page: 4, paper: { faces: { fonts: [] } }, flows: [m] })
/** the reader's call before the move: the one member the part places */
const one = (u: Unit, p: Part) => {
  const m = memberOf(p, u.id)
  return referenceText(u, m ? [m] : [])
}

describe('referenceText: a reference’s own text, the card’s and the rule’s', () => {
  it('referenceText of one member is the reader’s before', () => {
    const r = one(unit, part(member()))!
    expect({ text: r.text, label: r.label, lost: r.lost }).toEqual({
      text: 'A. Author and B. Writer. The O(n) bound. Journal, 2020x.',
      label: '[12]',
      lost: 1,
    })
    expect(one(unit, part(member({ label: undefined })))!.label).toBeNull()
    expect(one(unit, part(member({ text: hex('c') })))).toBeNull()
    expect(memberOf(part(member({ ord: 3, text: hex('c') }), member()), id)!.ord).toBe(7)
  })
  it('referenceText reads elements from every member given', () => {
    // (two members of one unit, each stating some of its elements: its formula on the first, its macro's text on the second)
    const first = member({ els: [['1', { kind: 'math', copy: 'O(n)', ink: [[4, 120, 498, 140, 507, 500]] }]] })
    const second = member({
      ord: 0,
      lines: [[5, 0, 72, 300, 700, 707, 698, 72, 300, 0, 9]],
      els: [
        ['3', { kind: 'macro', text: 'Sage', ink: [[5, 72, 698, 90, 707, 700]] }],
        ['4', { kind: 'macro', text: 'x', ink: [[5, 100, 698, 104, 707, 700]] }],
      ],
      label: undefined,
    })
    expect(referenceText(unit, [first, second])).toMatchObject({
      text: 'A. Author and B. Writer. The O(n) bound. Journal, 2020Sagex.',
      label: '[12]',
      lost: 0,
    })
    expect(referenceText(unit, [first])!.lost).toBe(2)
    expect(referenceText(unit, [])).toBeNull()
    // (a member of another unit is no member of this one)
    expect(referenceText(unit, [member({ text: hex('c') })])).toBeNull()
  })
  it('referenceText reads its source text as TeX’s roman font sets it, never a typewriter group’s nor an element’s', () => {
    // (an entry of our own: a title in TeX's quotes, a page range, an em dash, a single-quoted word; an address holding `--`, an
    // element; a typewriter group holding TeX's quotes, by its command; a group the part states set in the typewriter face; and
    // the same marks after a typewriter declaration in a group)
    const u: Unit = {
      id,
      kind: 'reference',
      entry: true,
      content: [
        { t: 'text', s: "A. Writer, ``A title,'' pp. 12--34 --- a `quoted' word, at " },
        { t: 'el', id: '1', kind: 'url', src: '\\url{https://example.invalid/a--b}' },
        { t: 'text', s: ', code ' },
        {
          t: 'span',
          id: '2',
          style: 'mono',
          open: '\\texttt{',
          close: '}',
          content: [{ t: 'text', s: "``raw'' --x" }],
        },
        { t: 'text', s: ', ' },
        { t: 'span', id: '3', style: 'other', open: '\\pkg{', close: '}', content: [{ t: 'text', s: "``pkg''" }] },
        { t: 'text', s: ', ' },
        {
          t: 'span',
          id: '4',
          style: 'other',
          open: '{',
          close: '}',
          content: [
            { t: 'text', s: "``a'' " },
            { t: 'el', id: '5', kind: 'macro', src: '\\ttfamily' },
            { t: 'text', s: "``b''" },
          ],
        },
        { t: 'text', s: '.' },
      ],
    }
    const m = member({
      els: [
        ['1', { kind: 'url', text: 'https://example.invalid/a--b', ink: [[4, 120, 498, 140, 507, 500]] }],
        ['5', { kind: 'macro', cmd: 'ttfamily', bare: 1, ink: [] }],
      ],
      spans: [
        ['2', { cmd: 'texttt' }],
        ['3', { cmd: 'pkg', style: { role: 'mono', size: 9 } }],
      ],
    })
    expect(referenceText(u, [m])!.text).toBe(
      "A. Writer, “A title,” pp. 12–34 — a ‘quoted’ word, at https://example.invalid/a--b, code ``raw'' --x, ``pkg'', “a” ``b''.",
    )
  })
  it('referenceText states where each element and group stands in its text, white space at its ends aside', () => {
    const r = one(unit, part(member()))!
    const of = (k: string) => {
      const [a, b] = r.at.get(k)!
      return r.text.slice(a, b)
    }
    expect(of('1')).toBe('O(n)')
    expect(of('2')).toBe('Journal')
    expect(of('4')).toBe('x')
    // (an element that reads as nothing has no place)
    expect(r.at.has('3')).toBe(false)
    // (a group whose text runs over a line's end, the white space inside it collapsed, at its ends left out; a group in a group)
    const u: Unit = {
      id,
      kind: 'reference',
      entry: true,
      content: [
        { t: 'text', s: 'Code at' },
        { t: 'span', id: '5', style: 'link', content: [{ t: 'text', s: '  the\n  page ' }] },
        { t: 'text', s: ', and ' },
        {
          t: 'span',
          id: '6',
          style: 'italic',
          content: [
            { t: 'text', s: 'in ' },
            { t: 'el', id: '7', kind: 'url', src: '\\url{https://example.invalid/x}' },
          ],
        },
        { t: 'el', id: '8', kind: 'break', src: '\\\\' },
        { t: 'text', s: 'end.' },
      ],
    }
    const m = member({
      els: [['7', { kind: 'url', text: 'https://example.invalid/x', ink: [[4, 120, 498, 140, 507, 500]] }]],
    })
    const q = referenceText(u, [m])!
    expect(q.text).toBe('Code at the page , and in https://example.invalid/x end.')
    const at = (k: string) => q.text.slice(...(q.at.get(k) as [number, number]))
    expect(at('5')).toBe('the page')
    expect(at('6')).toBe('in https://example.invalid/x')
    expect(at('7')).toBe('https://example.invalid/x')
    expect(q.at.has('8')).toBe(false)
  })
})

describe('abstractText: a provider’s abstract as its card shows it', () => {
  it('each of TeX’s seven text escapes outside a formula is its character', () => {
    expect(abstractText('faster and 50\\% cheaper')).toBe('faster and 50% cheaper')
    expect(abstractText('R\\&D, \\$5, \\#3, a\\_b, \\{x\\}')).toBe('R&D, $5, #3, a_b, {x}')
  })
  it('a formula stands as written, its escapes and its commands with it', () => {
    for (const s of ['$\\{1\\}$', 'in $50\\%$ of runs', '$$\\{a\\}$$', '\\(\\{a\\}\\)', '\\[\\#\\]'])
      expect(abstractText(s)).toBe(s)
    // (an escaped dollar opens no formula; after a formula's end the text's escapes are read again)
    expect(abstractText('\\$5 and $x\\%$ then 9\\%')).toBe('$5 and $x\\%$ then 9%')
  })
  it('read as TeX reads it: a backslash and the character after it are one token', () => {
    // (`\\` is TeX's control symbol, then `%`: both as written; a backslash then an escape's backslash then `%`: `\\` and `%`)
    expect(abstractText('a line\\\\% end')).toBe('a line\\\\% end')
    expect(abstractText('\\\\\\%')).toBe('\\\\%')
  })
  it('every other command stands as written: a backslash before a letter, an accent, a backslash at the end', () => {
    for (const s of ['\\alpha and \\emph{x}', '\\textbf{50}', 'na\\"ive', 'a trailing \\'])
      expect(abstractText(s)).toBe(s)
  })
  it('a reading that ends inside a formula is no reading: the abstract as written (a literal dollar, which pairs unknown)', () => {
    for (const s of ['For $5 we process $\\{x\\}$ with 10\\% less time.', 'a cost of $5 and 10\\% more', '\\(x \\% y'])
      expect(abstractText(s)).toBe(s)
  })
  it('\\verb’s body, to its delimiter, stands as written (its backslashes and dollars are characters); one never closed, the abstract', () => {
    expect(abstractText('quote \\verb|\\_| and \\verb*+$+ in 9\\%')).toBe('quote \\verb|\\_| and \\verb*+$+ in 9%')
    expect(abstractText('open \\verb|\\_ and 9\\%')).toBe('open \\verb|\\_ and 9\\%')
    // (a command whose name begins with `verb` is another command)
    expect(abstractText('\\verbatimfont 9\\%')).toBe('\\verbatimfont 9%')
  })
})
