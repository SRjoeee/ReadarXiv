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
  it('titles a heading its head states as a name by the target’s word for it, as its page sets it', () => {
    // (ord 3's heading is a babel name the paper wrote itself: the lay sets the rule set's word, whatever a translator answered)
    const c = createContents(UNITS, { ...HEAD, names: [[3, 'abstract']] })
    c.take([row('3', 'abstrakt (adjective)')])
    const labels = { abstract: 'Zusammenfassung' }
    expect(c.entries(labels).map((e) => e.title)).toEqual(['Zusammenfassung', '1.1 Setup', '2 Method', '2.1.1 Deep'])
    // (a target of no rule set, or one with no word for it: its row, as before)
    expect(c.entries()[0]!.title).toBe('abstrakt (adjective)')
    expect(c.entries({ abstract: '' })[0]!.title).toBe('abstrakt (adjective)')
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
