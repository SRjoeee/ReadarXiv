// A babel name a paper or a class writes itself (docs/PDF-READER.md §18.92): a unit of the page's own text, set on one line,
// whose whole text is a name's English word is stated in its part as that name (format's Word), as the names the marked compile
// tells by their macros are, so that it is set in the target's own word and no translator is given the bare word ("Abstract"
// came back as the adjective, "References" as the act). The ways a paper comes to write one, each a case below: a class's title
// macro (`{\bfseries Abstract}`: ink no source unit owns), the author's own heading or line (`\subsection*{Abstract}`,
// `\centerline{\bfseries Abstract}`), a contents line of a name (amsart's "References": no mark is set while a contents list is
// read), and a class's box round its abstract's word, which is its figure's and stays so. A table's cell and a figure's text
// that read the same word are their table's and their figure's: "table" in a column of object classes is no \tablename.
import { type Piece, read, unitId } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { align } from '../src/align/align.ts'
import { bundle } from '../src/bundle/bundle.ts'
import { type Instrument, type InstrumentUnit, ownersOf, ROLE } from '../src/instrument.ts'
import { nameOfText } from '../src/marks/names.ts'
import type { AddOn } from '../src/wrap/wrap.ts'
import { docOf } from './helpers/doc.ts'
import { locate } from './helpers/locate.ts'

const text = (s: string) => ({ t: 'text' as const, s })
const unitOf = (kind: string, content: string | Piece[], more: Partial<InstrumentUnit> = {}): InstrumentUnit => {
  const pieces = typeof content === 'string' ? [text(content)] : content
  return { id: unitId(kind, pieces), kind, content: pieces, ...more }
}
/** a line's owner: its unit, its role there, its piece's id where it is an element's */
type Own = [unit: number, role?: number, piece?: number]
/** the bundle of `units` over the lines given (docOf's: one after the other down the page), each line its owner's: the parts'
 *  members, the kinds of the units asked of a translator, and the head */
function bundled(units: InstrumentUnit[], lines: (string | { text: string; x: number; y: number })[], owners: Own[]) {
  const B = docOf([{ lines }])
  const ins: Instrument = {
    ink: B,
    units,
    glyphs: B.pages.map((pg) => {
      const O = ownersOf(pg.glyphs.length)
      pg.glyphs.forEach((g, j) => {
        const [u, role = ROLE.text, piece = -1] = owners[g.n] ?? [-1, ROLE.none]
        O.unit[j] = u
        O.role[j] = role
        O.piece[j] = piece
      })
      return O
    }),
    boxes: B.pages.map((pg) => ownersOf(pg.kinds.length)),
    tex: {},
    made: { compiler: 'pdflatex', tree: '2025', front: 'test' },
  }
  const L = locate(ins, B, align(B, B))
  const addOn = {
    bytes: new Uint8Array([1, 2, 3]),
    pages: new Map([[1, { ok: true }]]),
    groups: new Set(L.groups.flatMap((g) => g.glyphs.filter((x): x is string => x !== null))),
    ocgs: new Map(),
    lost: new Set(),
    stats: {},
  } as unknown as AddOn
  const objects = [
    ...bundle({
      ins,
      located: L,
      addOn,
      original: new Uint8Array(10),
      paper: { id: '2501.00001', version: 1, pages: 1 },
      made: 'test',
    }),
  ]
  const members = objects.flatMap((x) => (x.kind === 'part' ? read('part', x.bytes, x.digest).flows.flat() : []))
  return {
    members: members.map((m) => ({ kind: m.kind, of: m.of, text: m.text, plain: m.plain, ord: m.ord })),
    asked: objects.flatMap((x) =>
      x.kind === 'units' ? read('units', x.bytes, x.digest).units.map((u) => u.kind) : [],
    ),
    head: objects.flatMap((x) => (x.kind === 'head' ? [x.head] : []))[0]!,
  }
}
/** the bundle of units each set whole on a line of its own */
const each = (units: InstrumentUnit[]) =>
  bundled(
    units,
    units.map((u) => (u.content[0] as { s: string }).s),
    units.map((_, i) => [i]),
  )

describe('the name a text is, whole', () => {
  it('a name’s English word in any case, white space and one closing stop or colon aside', () => {
    expect(nameOfText('Abstract')).toEqual({ key: 'abstract', caps: false })
    expect(nameOfText(' ABSTRACT\n')).toEqual({ key: 'abstract', caps: true })
    expect(nameOfText('Abstract.')).toEqual({ key: 'abstract', caps: false })
    expect(nameOfText('Proof:')).toEqual({ key: 'proof', caps: false })
    expect(nameOfText('List of Figures')?.key).toBe('listfigure')
    expect(nameOfText('References')?.key).toBe('ref')
    expect(nameOfText('R e f e r e n c e s')?.key).toBe('ref')
  })
  it('nothing more than the word: a sentence after it, a number, another word, two stops', () => {
    for (const s of [
      'Abstract. We show',
      'Table 1',
      'Proof of Lemma 2',
      'Abstract..',
      'Abstracts',
      'Introduction',
      '',
      '.',
    ])
      expect(nameOfText(s), s).toBeNull()
  })
})

describe('a name a paper writes itself is stated as the name in its part', () => {
  it('a class’s title macro: a line no source unit owns, in the class’s capitals or the note band’s', () => {
    const got = each([unitOf('inkorphan', 'Abstract'), unitOf('inknotes', 'ABSTRACT'), unitOf('para', 'We show it.')])
    expect(got.members[0]).toMatchObject({ kind: 'name', text: { name: 'abstract' }, plain: 'Abstract' })
    expect(got.members[1]).toMatchObject({ kind: 'name', text: { name: 'abstract', caps: 1 }, plain: 'ABSTRACT' })
    // (neither is asked of a translator: no part reads a row of it)
    expect(got.asked).toEqual(['para'])
  })
  it('the author’s own heading, and a line of the author’s with groups that set nothing beside the word', () => {
    const got = bundled(
      [
        unitOf('heading', 'Abstract', { depth: 2 }),
        unitOf(
          'para',
          [
            { t: 'el', id: '1', kind: 'cmd', src: '\\large' },
            { t: 'el', id: '2', kind: 'cmd', src: '\\bfseries' },
            text('References'),
          ],
          {
            classes: [
              ['1', { cls: 'cmd', silent: true }],
              ['2', { cls: 'cmd', silent: true }],
            ],
          } as Partial<InstrumentUnit>,
        ),
        unitOf('para', 'We show it.'),
      ],
      ['Abstract', 'References', 'We show it.'],
      [[0], [1], [2]],
    )
    expect(got.members[0]).toMatchObject({ kind: 'name', of: 'heading', text: { name: 'abstract' }, plain: 'Abstract' })
    expect(got.members[1]).toMatchObject({ kind: 'name', text: { name: 'ref' }, plain: 'References' })
    // (the heading stays asked: a reader of before lists it in its contents by its row; one of today by the name the head states)
    expect(got.asked).toEqual(['heading', 'para'])
    expect(got.head.names).toEqual([[got.members[0]!.ord, 'abstract']])
  })
  it('a contents line and a running head of a name, each under its own kind’s reading option', () => {
    const got = each([
      unitOf('inkcontents', 'References'),
      unitOf('inkheads', 'Bibliography'),
      unitOf('inkorphan', 'Proof:'),
    ])
    expect(got.members.map((m) => [m.kind, m.of, m.text, m.plain])).toEqual([
      ['name', 'inkcontents', { name: 'ref' }, 'References'],
      ['name', 'inkheads', { name: 'bib' }, 'Bibliography'],
      ['name', 'inkorphan', { name: 'proof' }, 'Proof:'],
    ])
    expect(got.asked).toEqual([])
    expect(got.head.names).toBeUndefined()
  })
})

describe('what reads a name’s word and is none stays its own unit, asked as before', () => {
  const own = (got: ReturnType<typeof bundled>, i: number, kind: string) => {
    expect(got.members[i]!.kind, `member ${i}`).toBe(kind)
    expect(typeof got.members[i]!.text, `member ${i}`).toBe('string')
  }
  it('a table’s cell and a figure’s text: their table’s and their figure’s word', () => {
    const got = each([
      unitOf('cell', 'table', { cell: { row: 0, col: 0 } } as Partial<InstrumentUnit>),
      unitOf('cell', 'Index', { cell: { row: 0, col: 1 } } as Partial<InstrumentUnit>),
      unitOf('inkfigures', 'ABSTRACT'),
    ])
    own(got, 0, 'cell')
    own(got, 1, 'cell')
    expect(got.members[2]!.text).not.toMatchObject({ name: 'abstract' })
    expect(got.asked).toContain('cell')
  })
  it('a name set over two lines', () => {
    const got = bundled([unitOf('heading', 'List of Figures')], ['List of', 'Figures'], [[0], [0]])
    own(got, 0, 'heading')
  })
  it('a heading that holds a formula beside the word', () => {
    const got = bundled(
      [
        unitOf('heading', [text('Index '), { t: 'el', id: '1', kind: 'math', src: '$n$' }], {
          classes: [['1', { cls: 'math' }]],
        } as Partial<InstrumentUnit>),
      ],
      [
        { text: 'Index ', x: 72, y: 700 },
        { text: 'n', x: 108, y: 700 },
      ],
      [[0], [0, ROLE.element, 1]],
    )
    own(got, 0, 'heading')
  })
  it('a text that goes on after the word: a sentence, a number, a title', () => {
    const got = each([
      unitOf('abstract', 'Abstract. We show that it holds.'),
      unitOf('caption', 'Table 1'),
      unitOf('heading', 'Proof of Lemma 2'),
    ])
    own(got, 0, 'abstract')
    own(got, 1, 'caption')
    own(got, 2, 'heading')
    expect(got.asked).toEqual(['abstract', 'caption', 'heading'])
  })
})
