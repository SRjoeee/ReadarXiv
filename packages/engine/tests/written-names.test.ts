// A babel name a paper or a class writes itself (docs/PDF-READER.md §18.130): a unit of the page's own text, set on one line,
// whose whole text is a name's English word is stated in its part as that name (format's Word), as the names the marked compile
// tells by their macros are, so that it is set in the target's own word and no translator is given the bare word ("Abstract"
// came back as the adjective, "References" as the act). The ways a paper comes to write one, each a case below: a class's title
// macro (`{\bfseries Abstract}`: ink no source unit owns), the author's own heading or line (`\subsection*{Abstract}`,
// `\centerline{\bfseries Abstract}`), a contents line of a name (amsart's "References": no mark is set while a contents list is
// read), and a class's box round its abstract's word, which is its figure's and stays so. A table's cell and a figure's text
// that read the same word are their table's and their figure's: "table" in a column of object classes is no \tablename.
import { describe, expect, it } from 'vitest'
import { type InstrumentUnit, ROLE } from '../src/instrument.ts'
import { bundled, each, text, unitOf } from './helpers/bundled.ts'

describe('the name a text is, whole', () => {
  const textOf = (s: string) => each([unitOf('inkorphan', s)]).members[0]!.text
  it('a name’s English word in any case, white space and one closing stop or colon aside', () => {
    expect(textOf('Abstract')).toEqual({ name: 'abstract' })
    expect(textOf(' ABSTRACT ')).toEqual({ name: 'abstract', caps: 1 })
    expect(textOf('Abstract.')).toEqual({ name: 'abstract' })
    expect(textOf('Appendix:')).toEqual({ name: 'appendix' })
    expect(textOf('List of Figures')).toEqual({ name: 'listfigure' })
    expect(textOf('References')).toEqual({ name: 'ref' })
    expect(textOf('R e f e r e n c e s')).toEqual({ name: 'ref' })
  })
  it('nothing more than the word: a sentence after it, a number, another word, two stops', () => {
    for (const s of ['Abstract. We show', 'Table 1', 'Proof of Lemma 2', 'Abstract..', 'Abstracts', 'Introduction'])
      expect(typeof textOf(s), s).toBe('string')
    // (a closing mark of another script's: the lay keeps a stop or a colon as written, and tells these two alone)
    for (const s of ['Abstract\uff1a', 'Appendix\uff0e', 'References\u3002']) expect(typeof textOf(s), s).toBe('string')
  })
  it('no name a target’s rule set has no word for: it stays the unit a translator answers', () => {
    for (const s of ['Proof', 'Proof:', 'PREFACE', 'Glossary']) expect(typeof textOf(s), s).toBe('string')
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
              ['1', { cls: 'zero', cmd: 'large' }],
              ['2', { cls: 'zero', cmd: 'bfseries' }],
            ],
          },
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
  it('a line whose commands beside the word set nothing: a page break, an anchor, a label, a group of the paper’s own', () => {
    // (2611.23651v2 p11: `\\clearpage \\phantomsection \\label{…} \\eyebrow{REFERENCES}`. The anchor is a macro TeX sets no text
    // for, the label an element its source states silent)
    const got = bundled(
      [
        unitOf(
          'para',
          [
            { t: 'el', id: '0', kind: 'other', src: '\\clearpage' },
            { t: 'el', id: '2', kind: 'macro', src: '\\phantomsection' },
            { t: 'el', id: '3', kind: 'other', src: '\\label{references-full}', silent: 1 },
            { t: 'span', id: '5', style: 'other', open: '\\eyebrow{', close: '}', content: [text('REFERENCES')] },
          ],
          {
            classes: [
              ['0', { cls: 'zero', cmd: 'clearpage' }],
              ['2', { cls: 'umacro', cmd: 'phantomsection', text: '' }],
              ['3', { cls: 'other' }],
            ],
            spans: [['5', { cmd: 'eyebrow' }]],
          },
        ),
      ],
      ['REFERENCES'],
      [[0]],
    )
    expect(got.members[0]).toMatchObject({ kind: 'name', text: { name: 'ref', caps: 1 }, plain: 'REFERENCES' })
    expect(got.asked).toEqual([])
  })
  it('a contents line and a running head of a name, each under its own kind’s reading option', () => {
    const got = each([
      unitOf('inkcontents', 'References'),
      unitOf('inkheads', 'Bibliography'),
      unitOf('inkorphan', 'Appendix:'),
    ])
    expect(got.members.map((m) => [m.kind, m.of, m.text, m.plain])).toEqual([
      ['name', 'inkcontents', { name: 'ref' }, 'References'],
      ['name', 'inkheads', { name: 'bib' }, 'Bibliography'],
      ['name', 'inkorphan', { name: 'appendix' }, 'Appendix:'],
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
  it('a command that sets a word beside it: a macro whose text is its unit’s ink (`\\bert{} Index`, "BERT Index")', () => {
    const got = bundled(
      [
        unitOf('para', [{ t: 'el', id: '0', kind: 'macro', src: '\\bert{}' }, text(' Index')], {
          classes: [['0', { cls: 'macro', text: 'BERT' }]],
        }),
      ],
      ['BERT Index'],
      [[0]],
    )
    own(got, 0, 'para')
    expect(got.asked).toEqual(['para'])
  })
  it('a unit kept as the original’s (a line of pseudocode that reads "Index"): never drawn in another word', () => {
    const got = each([unitOf('para', 'Index', { kept: true })])
    own(got, 0, 'para')
  })
  it('a word TeX drew a line under or through: its line is its group’s, which the ordinary lay draws again', () => {
    // (`\uline{Abstract}`, 6 pt a glyph from x 72: a rule 0.4 thick 2.69 under the baseline from its first glyph to its last)
    const content = [
      { t: 'span' as const, id: '1', style: 'underline', open: '\\uline{', close: '}', content: [text('Abstract')] },
    ]
    const lined = (boxes: Parameters<typeof bundled>[3]) =>
      bundled([unitOf('para', content, { spans: [['1', { cmd: 'uline' }]] })], ['Abstract'], [[0]], boxes)
    own(lined([[8, 0, 71.8, 697.11, 120.2, 697.51]]), 0, 'para')
    // (the same group with no line drawn: the word alone)
    expect(lined([]).members[0]).toMatchObject({ kind: 'name', text: { name: 'abstract' } })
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
