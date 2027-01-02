// The contents and the heading being read, as today's (R engine/view/contents.mjs, outline.ts; PDF-READER §6.3, §11.8): the
// paper's headings, the title left out, three levels ranked among the depths it uses; each at its member's first line once a
// part places it, else the head's outline's page, else the original's outline's; titled by its row once taken; numbered by its
// label.
import type { Part, Placed, Row, Unit } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { membersOnPage } from '../src/compose/turn.ts'
import { createContents, listedOf, type OutlineDoc, plainOf } from '../src/session/contents.ts'

const id = (c: string) => c.repeat(64)
const unit = (c: string, kind: string, s: string, depth?: number): Unit => ({
  id: id(c),
  kind,
  content: [{ t: 'text', s }],
  ...(depth === undefined ? {} : { depth }),
})
const UNITS: Unit[] = [
  unit('0', 'heading', 'A Paper Title'),
  unit('1', 'author', 'A. Author'),
  unit('2', 'abstract', 'We study things.'),
  unit('3', 'heading', '1 Introduction', 1),
  unit('4', 'para', 'Text.'),
  unit('5', 'heading', '1.1 Setup', 2),
  unit('6', 'heading', 'Proof.'),
  unit('7', 'heading', '2 Method', 1),
  unit('8', 'heading', '2.1.1 Deep', 3),
  unit('9', 'heading', 'Deeper', 4),
]
/** the located headings, by member: Introduction (ord 3, page 1), Method (ord 9, page 2) */
const HEAD = {
  outline: [
    [3, 1, id('3')],
    [9, 2, id('7')],
  ] as [number, number, string][],
}
const placed = (ord: number, line: number[]): Placed =>
  ({ ord, kind: 'heading', text: id('3'), lines: [line] }) as unknown as Placed
const row = (c: string, s: string): Row => ({ id: id(c), ok: true, content: [{ t: 'text', s }], by: 'x' })

describe('the contents', () => {
  it('lists the headings, the title and those with no depth left out, three levels ranked among the depths used', () => {
    const c = createContents(UNITS, HEAD)
    expect(c.entries()).toEqual([
      { id: 0, title: '1 Introduction', original: '1 Introduction', level: 1, page: 1, number: null },
      { id: 1, title: '1.1 Setup', original: '1.1 Setup', level: 2, page: null, number: null },
      { id: 2, title: '2 Method', original: '2 Method', level: 1, page: 2, number: null },
      { id: 3, title: '2.1.1 Deep', original: '2.1.1 Deep', level: 3, page: null, number: null },
    ])
    // (a paper whose headings have no depth: flat, the front matter's left out)
    const flat = listedOf(UNITS.map(({ depth: _d, ...u }) => u as Unit))
    expect(flat.map((u) => plainOf(u.content))).toEqual([
      '1 Introduction',
      '1.1 Setup',
      'Proof.',
      '2 Method',
      '2.1.1 Deep',
      'Deeper',
    ])
  })
  it("places a heading at its member's first line once its part is read", () => {
    const c = createContents(UNITS, HEAD)
    // (a line: page, column, x0, x1, baseline, top, bottom, …)
    expect(c.place([placed(3, [1, 0, 72, 300, 700, 712, 698, 72, 300, 0])])).toBe(true)
    expect(c.firstRect(0)).toEqual([1, 72, 698, 300, 712])
    expect(c.place([placed(3, [1, 0, 0, 0, 0, 0, 0, 0, 0, 0])])).toBe(false)
    expect(c.pageOf(0)).toBe(1)
  })
  it('numbers every heading at once by the numbers its head states, a part read after it changing none', () => {
    const c = createContents(UNITS, { ...HEAD, numbers: [[9, '2']] })
    expect(c.entries().map((e) => e.number)).toEqual([null, null, '2', null])
    const line = [2, 0, 72, 300, 700, 712, 698, 72, 300, 0]
    const label = {
      kind: 'head',
      ink: [2, 72, 698, 80, 712, 700],
      style: { font: 0, size: 10 },
      num: ['7', [2, 72, 698, 78, 712, 700]],
    }
    c.place([{ ...placed(9, line), label } as unknown as Placed])
    expect(c.entries()[2]?.number).toBe('2')
  })
  it('numbers a heading by its label as its part states it: the number TeX set, its punctuation aside; none where TeX set none', () => {
    const c = createContents(UNITS, HEAD)
    const line = [2, 0, 72, 300, 700, 712, 698, 72, 300, 0]
    const label = (num?: string, kind = 'head') => ({
      kind,
      ink: [2, 72, 698, 80, 712, 700],
      style: { font: 0, size: 10 },
      ...(num === undefined ? {} : { num: [num, [2, 72, 698, 78, 712, 700]] }),
      punct: ['.', [2, 78, 698, 80, 712, 700]],
    })
    // (a member with no label yet, then one stating it: the entry gains its number, told as moved)
    expect(c.place([placed(9, line)])).toBe(true)
    expect(c.entries()[2]?.number).toBeNull()
    expect(c.place([{ ...placed(9, line), label: label('2') } as unknown as Placed])).toBe(true)
    expect(c.entries()[2]?.number).toBe('2')
    // (the first a part states stays; a label of another kind, or one with no number, numbers nothing)
    expect(c.place([{ ...placed(9, line), label: label('7') } as unknown as Placed])).toBe(false)
    expect(c.entries()[2]?.number).toBe('2')
    expect(c.place([{ ...placed(3, line), label: label('1', 'float') } as unknown as Placed])).toBe(true)
    expect(c.place([{ ...placed(3, line), label: label() } as unknown as Placed])).toBe(false)
    expect(c.entries()[0]?.number).toBeNull()
    // (a counter alone, which the label's reading states as its name: IEEEtran's "IV.")
    const roman = { ...label(), name: ['IV', [2, 72, 698, 78, 712, 700]] }
    expect(c.place([{ ...placed(3, line), label: roman } as unknown as Placed])).toBe(true)
    expect(c.entries()[0]?.number).toBe('IV')
  })
  it('titles a heading by its row once taken, the source again where its row is no translation or is let go', () => {
    const c = createContents(UNITS, HEAD)
    expect(c.take([row('3', '1 Einleitung'), row('4', 'Text auf Deutsch.')])).toBe(true)
    expect(c.entries()[0]).toMatchObject({ title: '1 Einleitung', original: '1 Introduction' })
    expect(c.take([row('3', '1 Einleitung')])).toBe(false)
    expect(c.take([{ id: id('3'), ok: false, why: { kind: 'refused' } }])).toBe(true)
    expect(c.entries()[0]?.title).toBe('1 Introduction')
    c.take([row('7', '2 Methode')])
    expect(c.clearTexts()).toBe(true)
    expect(c.entries()[2]?.title).toBe('2 Method')
  })
  it('titles a heading with each element as its copy text, a forced break a space, never its TeX source', () => {
    // ("Overview of \sys\\ and $\tau_V$ functions against \sage": a paper's own macro whose glyphs the part reads ("BLIP"), a
    // forced break, a formula whose copy text the part states, and a macro whose ink was not found, of no copy text: 2608.25210v2's
    // "\sys" before its translated words and 2608.06701v1's \sage in the contents)
    const heading: Unit = {
      id: id('a'),
      kind: 'heading',
      depth: 1,
      content: [
        { t: 'text', s: 'Overview of ' },
        { t: 'el', id: '1', kind: 'macro', src: '\\sys' },
        { t: 'el', id: '2', kind: 'break', src: '\\\\' },
        { t: 'text', s: 'and ' },
        { t: 'el', id: '3', kind: 'math', src: '$\\tau_V$' },
        { t: 'text', s: ' functions against ' },
        { t: 'el', id: '4', kind: 'macro', src: '\\sage' },
      ],
    }
    const units = [unit('2', 'abstract', 'We study things.'), heading]
    const c = createContents(units, { outline: [[1, 3, id('a')]] })
    const raw = (s: string) => /\\|\$/.test(s)
    // (no part read yet: what no part has stated contributes nothing, as today's reader drops every element)
    expect(c.entries()[0]).toMatchObject({
      title: 'Overview of and functions against',
      original: 'Overview of and functions against',
    })
    // (its part read: each element as the part states it, El.text where TeX set glyphs, else El.copy; one stating neither, nothing)
    const member = {
      ord: 1,
      kind: 'heading',
      text: id('a'),
      lines: [[3, 0, 72, 300, 700, 712, 698, 72, 300, 0]],
      els: [
        ['1', { kind: 'umacro', unknown: 1, ink: [[3, 120, 698, 150, 712, 700]], text: 'BLIP' }],
        ['3', { kind: 'other', ink: [], copy: 'τ_V' }],
        ['4', { kind: 'umacro', unknown: 1, ink: [] }],
      ],
    } as unknown as Placed
    expect(c.place([member])).toBe(true)
    expect(c.entries()[0]).toMatchObject({
      title: 'Overview of BLIP and τ_V functions against',
      original: 'Overview of BLIP and τ_V functions against',
    })
    // (its row taken: the row's text, each element as its copy text, the break a space)
    const r: Row = {
      id: id('a'),
      ok: true,
      content: [
        { t: 'el', id: '1' },
        { t: 'text', s: ': Überblick' },
        { t: 'el', id: '2' },
        { t: 'text', s: 'und ' },
        { t: 'el', id: '3' },
        { t: 'text', s: '-Funktionen gegenüber ' },
        { t: 'el', id: '4' },
      ],
      by: 'x',
    }
    expect(c.take([r])).toBe(true)
    expect(c.entries()[0]?.title).toBe('BLIP: Überblick und τ_V-Funktionen gegenüber')
    expect(c.entries().some((e) => raw(e.title) || raw(e.original))).toBe(false)
    // (the same row taken before any part: the elements nothing yet)
    const d = createContents(units, { outline: [[1, 3, id('a')]] })
    d.take([r])
    expect(d.entries()[0]?.title).toBe(': Überblick und -Funktionen gegenüber')
    expect(d.place([member])).toBe(true)
    expect(d.entries()[0]?.title).toBe('BLIP: Überblick und τ_V-Funktionen gegenüber')
  })
  it('titles every heading whole at once by what its head states its elements print, a part read after it changing none', () => {
    // ("Proof of Theorem \ref{main}\\ for $E$", on a far page: "Proof of Theorem for" until the reader came to it)
    const heading: Unit = {
      id: id('a'),
      kind: 'heading',
      depth: 1,
      content: [
        { t: 'text', s: 'Proof of Theorem ' },
        { t: 'el', id: '1', kind: 'ref', src: '\\ref{main}' },
        { t: 'el', id: '2', kind: 'break', src: '\\\\' },
        { t: 'text', s: 'for ' },
        { t: 'el', id: '3', kind: 'math', src: '$E$' },
        { t: 'el', id: '4', kind: 'macro', src: '\\sage' },
      ],
    }
    const c = createContents([unit('2', 'abstract', 'We study things.'), heading], {
      outline: [[1, 30, id('a')]],
      texts: [
        [
          1,
          [
            ['1', '1.4'],
            ['3', 'E'],
          ],
        ],
      ],
    })
    const r: Row = {
      id: id('a'),
      ok: true,
      content: [
        { t: 'el', id: '3' },
        { t: 'text', s: ': Beweis von Satz ' },
        { t: 'el', id: '1' },
      ],
      by: 'x',
    }
    expect(c.take([r])).toBe(true)
    const whole = { title: 'E: Beweis von Satz 1.4', original: 'Proof of Theorem 1.4 for E' }
    expect(c.entries()[0]).toMatchObject(whole)
    // (its part read: the heading's place, and no word of it)
    const els = [
      ['1', { kind: 'ref', ink: [], text: '1.5' }],
      ['3', { kind: 'math', ink: [], copy: 'E' }],
    ]
    c.place([{ ...placed(1, [30, 0, 72, 300, 700, 712, 698, 72, 300, 0]), els } as unknown as Placed])
    expect(c.firstRect(0)).toEqual([30, 72, 698, 300, 712])
    expect(c.entries()[0]).toMatchObject(whole)
  })
  it("gives a heading the head does not place the page the original's own outline gives it, matched in order by title", async () => {
    const c = createContents(UNITS, HEAD)
    const doc: OutlineDoc = {
      getOutline: async () => [
        { title: 'Introduction', dest: [0] },
        { title: 'Setup', dest: 'sec:setup', items: [{ title: 'Deep', dest: [{ num: 7 }] }] },
      ],
      getDestination: async () => [{ num: 5 }],
      getPageIndex: async (r) => ((r as { num: number }).num === 5 ? 1 : 3),
    }
    expect(await c.outline(doc)).toBe(true)
    expect(c.entries().map((e) => e.page)).toEqual([1, 2, 2, 4])
  })
})

describe('the contents: the review of round 2 into main (#676)', () => {
  it('places a heading TeX set turned where it stands on the page, its part’s frame turned onto it', () => {
    // (Method's member in a frame turned a quarter (0, 1): its line in the frame from 400 to 460 along x, its band -152 to -140
    // (x 140 to 152 on the page, y 400 to 460). Read from the part's flows alone it had no rectangle, and the heading being
    // read started at its page's top)
    const part = {
      format: 1,
      page: 2,
      paper: { faces: { fonts: [] } },
      flows: [],
      frames: [{ dir: [0, 1], flows: [[placed(9, [2, 0, 400, 460, -150, -140, -152, 400, 460, 0])]] }],
    } as unknown as Part
    const c = createContents(UNITS, HEAD)
    expect(c.place(membersOnPage(part))).toBe(true)
    expect(c.firstRect(2)).toEqual([2, 140, 400, 152, 460])
  })
})

describe('the contents: a title that stands twice is one unit of two members', () => {
  // (the paper: 1 Experiments, 1.1 Setup; 2 Ablations, 2.1 Setup; 3 Conclusion. A unit's id is its text's, so that the two
  // "Setup" are one unit, told where it first stands)
  const PAPER: Unit[] = [
    unit('2', 'abstract', 'We study things.'),
    unit('a', 'heading', 'Experiments', 1),
    unit('b', 'heading', 'Setup', 2),
    unit('c', 'heading', 'Ablations', 1),
    unit('d', 'heading', 'Conclusion', 1),
  ]
  const at = (...o: [number, number, string][]) =>
    ({ outline: o.map(([ord, page, c]) => [ord, page, id(c)]) }) as typeof HEAD
  const rows = (c: ReturnType<typeof createContents>) => c.entries().map((e) => `${e.level} ${e.original} p${e.page}`)
  const TWICE = at([4, 2, 'a'], [5, 2, 'b'], [20, 6, 'c'], [21, 6, 'b'], [40, 9, 'd'])

  it('lists each in its own section', () => {
    const c = createContents(PAPER, TWICE)
    expect(rows(c)).toEqual(['1 Experiments p2', '2 Setup p2', '1 Ablations p6', '2 Setup p6', '1 Conclusion p9'])
    // (each entry's id its place in the list, by which the reader asks for it again)
    expect(c.entries().map((e) => e.id)).toEqual([0, 1, 2, 3, 4])
    expect(c.entries().map((e) => c.ordOf(e.id))).toEqual([4, 5, 20, 21, 40])
  })
  it('gives each its own number, rectangle and page, and both the one translation', () => {
    const c = createContents(PAPER, {
      ...TWICE,
      numbers: [
        [5, '1.1'],
        [21, '2.1'],
      ],
    })
    expect(c.entries().map((e) => e.number)).toEqual([null, '1.1', null, '2.1', null])
    expect(c.place([placed(21, [6, 0, 72, 300, 500, 512, 498, 72, 300, 0])])).toBe(true)
    expect(c.firstRect(1)).toBeNull()
    expect(c.firstRect(3)).toEqual([6, 72, 498, 300, 512])
    expect(c.place([placed(5, [2, 0, 72, 300, 700, 712, 698, 72, 300, 0])])).toBe(true)
    expect(c.firstRect(1)).toEqual([2, 72, 698, 300, 712])
    expect(c.take([row('b', 'Aufbau')])).toBe(true)
    expect(c.entries().map((e) => e.title)).toEqual(['Experiments', 'Aufbau', 'Ablations', 'Aufbau', 'Conclusion'])
  })
  it('titles both by what the elements print at the first, whichever part is read', () => {
    // (one unit, so one title and one translation: a reference that prints another number at the second place is the first's)
    const ref = { t: 'el' as const, id: '1', kind: 'ref', src: '\\ref{main}' }
    const twice = PAPER.map((u) => (u.id === id('b') ? { ...u, content: [...u.content, ref] } : u))
    const c = createContents(twice, {
      ...TWICE,
      texts: [
        [5, [['1', ' 1.4']]],
        [21, [['1', ' 1.5']]],
      ],
    })
    const both = ['Experiments', 'Setup 1.4', 'Ablations', 'Setup 1.4', 'Conclusion']
    expect(c.entries().map((e) => e.original)).toEqual(both)
    const els = [['1', { kind: 'ref', ink: [], text: ' 1.5' }]]
    c.place([{ ...placed(21, [6, 0, 72, 300, 500, 512, 498, 72, 300, 0]), els } as unknown as Placed])
    expect(c.entries().map((e) => e.original)).toEqual(both)
  })
  it('lists the last heading last where its title stood before', () => {
    const c = createContents(PAPER.slice(0, 4), at([4, 2, 'a'], [5, 2, 'b'], [20, 6, 'c'], [21, 6, 'b']))
    expect(rows(c)).toEqual(['1 Experiments p2', '2 Setup p2', '1 Ablations p6', '2 Setup p6'])
  })
  it('lists each at the level of its own place, where the head states it', () => {
    // (Setup a \subsection, then a \section; and a third level that one place alone has)
    expect(rows(createContents(PAPER, { ...TWICE, depths: [[21, 1]] }))).toEqual([
      '1 Experiments p2',
      '2 Setup p2',
      '1 Ablations p6',
      '1 Setup p6',
      '1 Conclusion p9',
    ])
    expect(rows(createContents(PAPER, { ...TWICE, depths: [[21, 3]] }))[3]).toBe('3 Setup p6')
    // (a \chapter's depth is 0, a level as the others are)
    const zero = createContents(PAPER, { ...TWICE, depths: [[21, 0]] })
    expect(rows(zero).filter((r) => r.includes('Setup'))).toEqual(['3 Setup p2', '1 Setup p6'])
    // (the levels are ranked among the depths the places have: no place left at the unit's own)
    const c = createContents(PAPER, {
      ...TWICE,
      depths: [
        [5, 3],
        [21, 3],
      ],
    })
    expect(rows(c).filter((r) => r.includes('Setup'))).toEqual(['2 Setup p2', '2 Setup p6'])
  })
  it('lists the section whose title stood before at the head of a paragraph, and not the paragraph', () => {
    // (2608.21544v1's "B Threat Model", "C.1 Datasets" and "C.4.1 Stage 1 Unlearning Methods" were in no contents)
    const first = PAPER.map((u) => (u.id === id('b') ? unit('b', 'heading', 'Setup') : u))
    const c = createContents(first, { ...TWICE, depths: [[21, 2]], numbers: [[21, '2.1']] })
    expect(rows(c)).toEqual(['1 Experiments p2', '1 Ablations p6', '2 Setup p6', '1 Conclusion p9'])
    expect(c.entries()[2]?.number).toBe('2.1')
    // (the paper's title is a section's too: the front matter's is none of the contents, the section is)
    const front = [unit('b', 'heading', 'Setup'), ...PAPER.filter((u) => u.id !== id('b'))]
    const titled = at([1, 1, 'b'], [4, 2, 'a'], [20, 6, 'c'], [21, 6, 'b'], [40, 9, 'd'])
    expect(rows(createContents(front, { ...titled, depths: [[21, 2]] }))).toEqual(rows(c))
  })
  it('leaves out the head of a paragraph or a proof whose words are a section’s title', () => {
    // (2509.03772v1: "A Proof of Theorem 3.4", then the proof's own head, "Proof of Theorem 3.4.")
    expect(rows(createContents(PAPER, { ...TWICE, depths: [[21, null]] }))).toEqual([
      '1 Experiments p2',
      '2 Setup p2',
      '1 Ablations p6',
      '1 Conclusion p9',
    ])
  })
  it('lists one written with two levels at the level its unit has under a head made before: both, or neither where it has none', () => {
    // (a \subsection and a \paragraph of one title: one unit, its depth the first's)
    expect(rows(createContents(PAPER, TWICE)).filter((r) => r.includes('Setup'))).toEqual(['2 Setup p2', '2 Setup p6'])
    const first = PAPER.map((u) => (u.id === id('b') ? unit('b', 'heading', 'Setup') : u))
    expect(rows(createContents(first, TWICE))).toEqual(['1 Experiments p2', '1 Ablations p6', '1 Conclusion p9'])
    // (a paper whose headings have no depth at all: flat, every one in its place)
    const flat = PAPER.map(({ depth: _d, ...u }) => u as Unit)
    expect(rows(createContents(flat, TWICE))).toEqual([
      '1 Experiments p2',
      '1 Setup p2',
      '1 Ablations p6',
      '1 Setup p6',
      '1 Conclusion p9',
    ])
  })
  it('leaves a heading located nowhere after the one before it, the first place of one that stands twice', () => {
    const nowhere = (after: string, s: string, depth: number) =>
      PAPER.flatMap((u) => (u.id === id(after) ? [u, unit('e', 'heading', s, depth)] : [u]))
    expect(rows(createContents(nowhere('b', 'Data', 2), TWICE))).toEqual([
      '1 Experiments p2',
      '2 Setup p2',
      '2 Data pnull',
      '1 Ablations p6',
      '2 Setup p6',
      '1 Conclusion p9',
    ])
    expect(rows(createContents(nowhere('c', 'Seeds', 2), TWICE))).toEqual([
      '1 Experiments p2',
      '2 Setup p2',
      '1 Ablations p6',
      '2 Seeds pnull',
      '2 Setup p6',
      '1 Conclusion p9',
    ])
    // (two in a row, and one before every heading that is located)
    const two = [PAPER[0]!, unit('e', 'heading', 'Overview', 1), unit('f', 'heading', 'Scope', 2), ...PAPER.slice(1)]
    expect(rows(createContents(two, TWICE)).slice(0, 3)).toEqual([
      '1 Overview pnull',
      '2 Scope pnull',
      '1 Experiments p2',
    ])
  })
  it("matches the original's own outline to each in turn", async () => {
    // (Seeds located nowhere, between the two: matched in order, the second Setup had taken the outline past it)
    const doc: OutlineDoc = {
      getOutline: async () =>
        ['Experiments', 'Setup', 'Ablations', 'Seeds', 'Setup', 'Conclusion'].map((title, i) => ({ title, dest: [i] })),
      getDestination: async () => null,
      getPageIndex: async () => 0,
    }
    const c = createContents([...PAPER.slice(0, 4), unit('e', 'heading', 'Seeds', 2), PAPER[4]!], TWICE)
    expect(await c.outline(doc)).toBe(true)
    expect(c.entries().find((e) => e.original === 'Seeds')?.page).toBe(4)
  })
  /** the original's own outline: each title at its page */
  const marked = (...marks: [string, number][]): OutlineDoc => ({
    getOutline: async () => marks.map(([title, page]) => ({ title, dest: [page - 1] })),
    getDestination: async () => null,
    getPageIndex: async () => 0,
  })
  it("gives a heading located nowhere its page by the original's own outline, where that has not every place of another", async () => {
    // (Setup the head of a paragraph, then a starred section, then a section: the outline has the last alone. The starred one
    // had taken it, and Data, before it in the outline, had no page)
    const c = createContents(
      [PAPER[0]!, unit('b', 'heading', 'Setup'), unit('c', 'heading', 'Ablations', 1), unit('e', 'heading', 'Data', 1)],
      {
        ...at([1, 1, 'b'], [3, 2, 'b'], [4, 2, 'c'], [6, 4, 'b']),
        depths: [
          [3, 1],
          [6, 1],
        ],
      },
    )
    expect(await c.outline(marked(['Data', 3], ['Setup', 4]))).toBe(true)
    expect(rows(c)).toEqual(['1 Setup p2', '1 Ablations p2', '1 Data p3', '1 Setup p4'])
  })
  it("gives it no page of the original's own outline that is another place's of its title, one the contents leave out too", async () => {
    // (Setup a section, then the head of a paragraph, which the outline has and the contents do not: "Setup." had its page)
    const c = createContents(
      [
        PAPER[0]!,
        unit('b', 'heading', 'Setup', 1),
        unit('c', 'heading', 'Ablations', 1),
        unit('e', 'heading', 'Setup.', 1),
        unit('f', 'heading', 'Setup:', 1),
      ],
      { ...at([1, 1, 'b'], [2, 2, 'b'], [4, 2, 'c']), depths: [[2, null]] },
    )
    expect(await c.outline(marked(['Setup', 1], ['Setup', 2], ['Setup.', 3], ['Setup:', 5]))).toBe(true)
    // (two of a title, each located nowhere: in order)
    expect(rows(c)).toEqual(['1 Setup p1', '1 Ablations p2', '1 Setup. p3', '1 Setup: p5'])
  })
  it("does not read the original's own outline where the head locates every heading listed", async () => {
    let read = 0
    const getOutline = async () => {
      read++
      return []
    }
    expect(await createContents(PAPER, TWICE).outline({ ...marked(), getOutline })).toBe(false)
    expect(read).toBe(0)
  })
  it('is as it was where no title stands twice', () => {
    expect(
      createContents(UNITS, HEAD)
        .entries()
        .map((e) => [e.id, e.original, e.level, e.page]),
    ).toEqual([
      [0, '1 Introduction', 1, 1],
      [1, '1.1 Setup', 2, null],
      [2, '2 Method', 1, 2],
      [3, '2.1.1 Deep', 3, null],
    ])
  })
})
