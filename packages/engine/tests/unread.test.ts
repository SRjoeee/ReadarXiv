// The words TeX says are one whole though no source unit is them (src/locate/unread.ts, PDF-READER §18.73): the heading a paper's
// own macro sets before its paragraph, and a caption of a maker the front end reads no caption in. Each is made a unit of its own
// where all its ink is accounted for, and stays the original's whole where any of it is not.
import { describe, expect, it } from 'vitest'
import { unitId } from '@readarxiv/format'
import { align } from '../src/align/align.ts'
import type { Doc, DocMarks } from '../src/doc.ts'
import type { PageInk } from '../src/ink.ts'
import { type Instrument, type InstrumentUnit, ownersOf, ROLE } from '../src/instrument.ts'
import { headingOf } from '../src/locate/unread.ts'
import { docOf, type LineSpec, type PageSpec } from './helpers/doc.ts'
import { locate } from './helpers/locate.ts'

const T = ROLE.text
const E = ROLE.element
const N = ROLE.label
type Piece = InstrumentUnit['content'][number]
const text = (s: string): Piece => ({ t: 'text', s })
const macro = (id: string, src: string): Piece => ({ t: 'el', id, kind: 'macro', src })
const unitOf = (kind: string, content: Piece[], silent: string[] = []): InstrumentUnit => ({
  id: unitId(kind, content),
  kind,
  content,
  classes: content.flatMap((p) =>
    p.t === 'el' ? [[p.id, { cls: silent.includes(p.id) ? ('zero' as const) : ('other' as const) }] as const] : [],
  ) as unknown as NonNullable<InstrumentUnit['classes']>,
})
const rawOf = (doc: Doc): PageInk[] =>
  doc.pages.map(
    (pg) =>
      ({
        glyphs: pg.glyphs.map((g) => ({ ...g })),
        boxes: pg.boxes,
        paths: pg.kinds,
        boxAt: pg.boxAt,
        points: [],
        paras: [],
        paraEnds: [],
        regions: [],
        turned: [],
        pictures: [],
        shapes: new Map(),
        figures: new Map(),
        unseen: new Set(),
        cut: new Map(),
        capped: false,
        timedOut: false,
        degraded: false,
        mergedAt: null,
        rotated: false,
      }) as unknown as PageInk,
  )

interface Case {
  /** each line, the unit that owns it (-1 none) and its role */
  lines: [line: string | LineSpec, unit?: number, role?: number][]
  units?: InstrumentUnit[]
  /** TeX's points, each before the line of its index */
  points?: [name: string, line: number][]
  /** TeX's ends of a paragraph, its starts and its code regions, by line */
  ends?: number[]
  starts?: number[]
  code?: [from: number, to: number]
  boxes?: PageSpec['boxes']
  annotations?: Record<string, unknown>[]
}
/** one page whose first line is a paragraph's the source reads, then the case's lines; the units made past the source's own */
function run(c: Case) {
  const lines = [['Body words of ours', 0, T] as const, ...c.lines]
  const at: number[] = [0]
  for (const [l] of lines) at.push(at.at(-1)! + (typeof l === 'string' ? l : l.text).length)
  const g = (line: number) => at[line + 1]!
  const spec: PageSpec = {
    lines: lines.map(([l]) => l),
    ...(c.boxes
      ? { boxes: c.boxes.map(([b, ...r]) => [b + g(0), ...r] as NonNullable<PageSpec['boxes']>[number]) }
      : {}),
  }
  const points: [string, number][] = [['bs1', 0], ...(c.points ?? []).map(([n, l]) => [n, g(l)] as [string, number])]
  const B = docOf([{ ...spec, points: [...points, ['be1', at.at(-1)!]] }])
  const A = docOf([spec])
  const mark = (name: string) => (l: number, k: number) => ({ name: `${name}${k + 1}`, glyph: g(l), box: 0 })
  B.pages[0]!.marks = {
    paras: (c.starts ?? []).map(mark('q')),
    paraEnds: (c.ends ?? []).map((l, k) => ({ ...mark('qe')(l, k), point: 0, para: 0 })),
    regions: c.code ? [{ kind: 'code', from: g(c.code[0]), to: g(c.code[1]) }] : [],
    pictures: [],
  } as unknown as DocMarks
  const owners = ownersOf(B.pages[0]!.glyphs.length)
  B.pages[0]!.glyphs.forEach((x, j) => {
    owners.unit[j] = lines[x.n]![1] ?? -1
    owners.role[j] = lines[x.n]![2] ?? T
  })
  const units = [unitOf('para', [text('Body words of ours')]), ...(c.units ?? [])]
  const ins: Instrument = {
    ink: B,
    units,
    glyphs: [owners],
    boxes: [ownersOf(B.pages[0]!.kinds.length)],
    tex: {},
    made: { compiler: 'pdflatex', tree: '2025', front: 'test' },
  }
  const L = locate(ins, A, align(B, A), {
    pages: rawOf(A),
    annotations: [(c.annotations ?? []).map((a) => ({ annotationType: 2, ...a }))],
  })
  const G = A.pages[0]!.glyphs
  const said = (l: readonly number[] = []) => l.map((a) => G[a]!.u).join('')
  const made = L.members.slice(units.length)
  return {
    L,
    sources: L.members.slice(0, units.length),
    made: made.map((m) => ({
      kind: L.units[m.unit]!.kind,
      said: L.units[m.unit]!.content.map((p) =>
        p.t === 'text'
          ? p.s
          : p.t === 'span'
            ? `<${p.content.map((q) => (q.t === 'text' ? q.s : '')).join('')}>`
            : `[${(p as { src?: string }).src}]`,
      ).join(''),
      ink: said([...m.text, ...[...m.els.values()].flat()].sort((a, b) => a - b)),
      ...(m.label.length ? { label: said(m.label) } : {}),
    })),
  }
}
const plain = (said: string) => ({ kind: 'inkorphan', said, ink: said.replace(/ /g, '') })

describe('the heading a macro of the paper’s sets before its paragraph', () => {
  const RUN = ' The words run on.'
  /** a paragraph that begins with `src`, its macro's ink `printed` the element's of no piece, `number` its label */
  const heading = (src: string, printed: string | (string | LineSpec)[], number = '', before: Piece[] = []) => {
    const own = typeof printed === 'string' ? [printed] : printed
    const first = own.map((l): LineSpec => (typeof l === 'string' ? { text: l } : l))
    const y = 660
    let x = 72 + 6 * (number ? number.length + 1 : 0)
    const lines: Case['lines'] = number ? [[{ text: number, x: 72, y }, 1, N]] : []
    first.forEach((l, k) => {
      if (k) x = 72
      lines.push([{ ...l, x: l.x ?? x, y: l.y ?? y - 12 * k }, 1, E])
      x += 6 * l.text.length
    })
    lines.push([{ text: RUN.trim(), x: x + 6, y: y - 12 * (first.length - 1) }, 1, T])
    return {
      lines,
      units: [
        unitOf(
          'para',
          [...before, macro('m', src), text(RUN)],
          before.flatMap((p) => (p.t === 'el' ? [p.id] : [])),
        ),
      ],
    } satisfies Case
  }

  it('is a unit of its own, stated after every other, where the page prints the argument and a full stop', () => {
    const { L, made, sources } = run(heading('\\runin{Our own heading}', 'Our own heading.'))
    expect(made).toEqual([plain('Our own heading.')])
    // (the paragraph it stands before: as it was)
    expect(sources[1]).toMatchObject({ located: true, pages: [1] })
    expect(sources[1]!.lines.map((l) => l[2])).toEqual([72 + 6 * 17])
    expect(L.groups[0]!.glyphs[18]).toBe('2.1.t')
  })
  it('leads its paragraph on their line: the words run on from where its translation ends, as after any run-in head', () => {
    for (const number of ['', '3.1']) {
      const { L, sources } = run(heading('\\runin{Our own heading}', 'Our own heading.', number))
      expect(L.flows).toEqual([[0], [2, 1]])
      expect(sources[1]!.join).toEqual([6])
    }
    const two = run(heading('\\runin{Our own heading of two lines}', ['Our own heading', 'of two lines.']))
    expect(two.L.flows).toEqual([[0], [2, 1]])
  })
  it('keeps the number it stands after as its label, in the original’s ink, sent to no translator', () => {
    const { made } = run(heading('\\lead{Our own heading}', 'Our own heading', '3.1'))
    expect(made).toEqual([{ ...plain('Our own heading'), label: '3.1' }])
  })
  it('says its own words where a unit of the source has the same letters: no echo of it, which would not send its full stop', () => {
    const c = heading('\\runin{Our own heading}', 'Our own heading.')
    const again = unitOf('heading', [text('Our own heading')])
    const { made } = run({ units: [...c.units, again], lines: [...c.lines, ['Our own heading', 2, T]] })
    expect(made).toEqual([plain('Our own heading.')])
  })
  it('is read past an element that prints nothing and a line end before it', () => {
    const before = [macro('a', '\\label{sec:ours}'), text('\n')]
    expect(run(heading('\\runin{Our own heading}', 'Our own heading.', '', before)).made).toEqual([
      plain('Our own heading.'),
    ])
  })
  it('broken over two lines is one unit', () => {
    const { made } = run(heading('\\runin{Our own heading of two lines}', ['Our own heading', 'of two lines.']))
    expect(made).toEqual([{ ...plain('Our own heading of two lines.') }])
  })
  it('is none where nothing but the macro says so: no full stop it adds, no number', () => {
    expect(run(heading('\\runin{Our own heading}', 'Our own heading')).made).toEqual([])
    expect(run(heading('\\runin{Our own heading.}', 'Our own heading.')).made).toEqual([])
  })
  it('is none for a word the macro prints of its own: a name with no argument, an abbreviation’s key', () => {
    expect(run(heading('\\ours', 'OurName.')).made).toEqual([])
    expect(run(heading('\\ours{}', 'OurName.', '3.1')).made).toEqual([])
    expect(run(heading('\\ac{PD}', 'PD')).made).toEqual([])
    expect(run(heading('\\ac{pd}', 'Parallel Distance.')).made).toEqual([])
  })
  it('is none where its argument is more than plain words: a citation, a note, a formula, a second argument', () => {
    expect(run(heading('\\runin{Our heading \\cite{a}}', 'Our heading [1].')).made).toEqual([])
    expect(run(heading('\\runin{Our heading\\footnote{A note}}', 'Our heading1.')).made).toEqual([])
    expect(run(heading('\\runin{Our $n$ heading}', 'Our n heading.')).made).toEqual([])
    expect(run(heading('\\runin{Our heading}{Ours}', 'Our heading.')).made).toEqual([])
  })
  it('is none where the page prints other than the argument: another case, more than one mark, its first words alone', () => {
    expect(run(heading('\\runin{Our own heading}', 'Our new heading.')).made).toEqual([])
    expect(run(heading('\\runin{Our own heading}', 'Our Own Heading.')).made).toEqual([])
    expect(run(heading('\\runin{Our own heading}', 'Our own heading. ...')).made).toEqual([])
    expect(run(heading('\\runin{Our own heading}', 'Our own.')).made).toEqual([])
  })
  it('is none where a line drawn inside it is no part of the unit: under it, the translation would leave it', () => {
    const c = heading('\\runin{Our own heading}', 'Our own heading.')
    expect(run({ ...c, boxes: [[8, 1, 72, 640, 300, 641]] }).made).toEqual([])
  })
  it('is none where a mark of the class stands in the middle of it, or it stands on two pages', () => {
    const c = heading('\\runin{Our own heading}', ['Our own', 'heading.'])
    const [a, b, rest] = c.lines as [Case['lines'][number], Case['lines'][number], Case['lines'][number]]
    expect(run({ ...c, lines: [a, [{ text: '3.1', x: 40, y: 660 }, 1, N], b, rest] }).made).toEqual([])
    const held = [...'Our own heading.'].map((u, g) => ({ page: 1, g, u, label: false }))
    expect(headingOf(c.units[0]!, held)).toMatchObject({ page: 1, label: [] })
    expect(headingOf(c.units[0]!, [...held.slice(0, 8), ...held.slice(8).map((x) => ({ ...x, page: 2 }))])).toBeNull()
  })
  it('is none where its words are kept as written wherever they stand: a name of letters and digits', () => {
    expect(run(heading('\\runin{ResNet-50}', 'ResNet-50.')).made).toEqual([])
  })
  it('is none in a unit of another kind', () => {
    const c = heading('\\runin{Our own heading}', 'Our own heading.')
    expect(run({ ...c, units: [{ ...c.units[0]!, kind: 'item' }] }).made).toEqual([])
  })
})

describe('a caption no source unit is', () => {
  const caption: Case = {
    lines: [['Figure 1: Our own words'], ['that go on below it.'], ['More body words here', 1, T]],
    units: [unitOf('para', [text('More body words here')])],
    points: [
      ['fs2', 0],
      ['ka1', 0],
      ['ka2', 0],
      ['fe2', 2],
    ],
    ends: [2, 3],
  }
  const whole = plain('Figure 1: Our own words that go on below it.')

  it('is one unit from TeX’s caption point, named twice at one place, to its paragraph’s end', () => {
    expect(run(caption).made).toEqual([whole])
  })
  it('ends with its own paragraph, the words its float holds after that the float’s', () => {
    const lines: Case['lines'] = [...caption.lines.slice(0, 2), ['A note of ours under it'], caption.lines[2]!]
    const points: Case['points'] = [...caption.points!.slice(0, 3), ['fe2', 3]]
    expect(run({ ...caption, lines, points, ends: [2, 3] }).made).toEqual([whole])
  })
  it('stands beside another on its line: each its own unit, or neither', () => {
    const beside = (x: number): Case => ({
      ...caption,
      lines: [
        [{ text: '(a) Our first part', y: 688 }],
        [{ text: '(b) Our second part', x, y: 688 }],
        caption.lines[2]!,
      ],
      points: [
        ['fs2', 0],
        ['ka1', 0],
        ['ka2', 1],
        ['fe2', 2],
      ],
      ends: [1, 2],
    })
    expect(run(beside(330)).made).toEqual([plain('(a) Our first part'), plain('(b) Our second part')])
    expect(run(beside(190)).made).toEqual([])
  })
  it('ends with its float where its own paragraph has no end before that, or none at all', () => {
    expect(run({ ...caption, ends: [3] }).made).toEqual([whole])
    expect(run({ ...caption, ends: [] }).made).toEqual([whole])
  })
  it('ends where a listing’s code begins', () => {
    const lines: Case['lines'] = [['Listing 1: Our own words'], ['run the main thing'], ['More body words here', 1, T]]
    expect(run({ ...caption, lines, code: [1, 2] }).made).toEqual([plain('Listing 1: Our own words')])
  })
  it('is none where TeX ends it nowhere, or begins another before any end', () => {
    expect(run({ ...caption, points: caption.points!.slice(0, 3), ends: [] }).made).toEqual([])
    const two: Case = {
      ...caption,
      lines: [['(a) Our first part'], ['(b) Our second part'], ['More body words here', 1, T]],
      points: [
        ['fs2', 0],
        ['ka1', 0],
        ['ka2', 1],
        ['fe2', 2],
      ],
      ends: [2],
    }
    expect(run(two).made).toEqual([plain('(b) Our second part')])
  })
  it('is none where a source unit owns a part of it: its words alone, its label alone, a citation in it', () => {
    const words = unitOf('caption', [text('Our own words that go on below it.')])
    const units = [caption.units![0]!, words]
    const rest: Case['lines'] = [
      ['that go on below it.', 2, T],
      ['More body words here', 1, T],
    ]
    const lines: Case['lines'] = [
      [{ text: 'Figure 1:', y: 688 }],
      [{ text: 'Our own words', x: 132, y: 688 }, 2, T],
      ...rest,
    ]
    const points: Case['points'] = [
      ['fs2', 0],
      ['ka1', 0],
      ['fe2', 3],
    ]
    expect(run({ lines, units, points, ends: [3] }).made).toEqual([])
    const label = unitOf('caption', [text('Figure')])
    const named: Case['lines'] = [
      [{ text: 'Figure', y: 688 }, 2, T],
      [{ text: '1: Our own words', x: 114, y: 688 }],
      ['More body words here', 1, T],
    ]
    expect(
      run({
        lines: named,
        units: [caption.units![0]!, label],
        points: [
          ['fs2', 0],
          ['ka1', 0],
          ['fe2', 2],
        ],
        ends: [2],
      }).made,
    ).toEqual([])
  })
  it('is none where the rows of a table follow it before any end: two paragraphs of TeX’s are no one caption', () => {
    const lines: Case['lines'] = [['Table 1: Our own words'], ['Model of ours good'], ['More body words here', 1, T]]
    // (the body's paragraph, then the rows': the caption, set in a box of its own, is in neither, and TeX states no end of it)
    expect(run({ ...caption, lines, starts: [-1, 1], ends: [2] }).made).toEqual([])
  })
  it('is none in an included picture', () => {
    const shown: Case['lines'] = [
      [{ text: 'Figure 1: Our own words', form: true }],
      ['that go on below it.'],
      ['More body words here', 1, T],
    ]
    expect(run({ ...caption, lines: shown }).made.filter((m) => m.kind === 'inkorphan')).toEqual([])
  })
  it('is none where a letter and the mark over it would part, the one its text’s and the other a formula’s', () => {
    const bar: Case['lines'] = [
      [{ text: 'Figure 1: The speed', y: 688 }],
      [{ text: '\u00af', x: 192, y: 688 }],
      [{ text: 'v', x: 192, y: 688, font: 'ABCDEF+CMMI10' }],
      [{ text: 'of our own words', x: 204, y: 688 }],
      ['More body words here', 1, T],
    ]
    const points: Case['points'] = [
      ['fs2', 0],
      ['ka1', 0],
      ['fe2', 4],
    ]
    expect(run({ ...caption, lines: bar, points, ends: [4] }).made).toEqual([])
    // (the letter alone, a formula in the caption's own words)
    expect(
      run({ ...caption, lines: bar.filter((_, k) => k !== 1), points: [...points.slice(0, 2), ['fe2', 3]], ends: [3] })
        .made,
    ).toEqual([
      { kind: 'inkorphan', said: 'Figure 1: The speed [$v$] of our own words', ink: 'Figure1:Thespeedvofourownwords' },
    ])
  })
  it('keeps a link in it as a group of its words, and is none where a link of it has no place in them', () => {
    const over = { rect: [72 + 6 * 10, 685, 72 + 6 * 13, 697] }
    const linked = run({ ...caption, annotations: [{ ...over, url: 'https://example.org/ours' }] })
    expect(linked.made).toEqual([{ ...whole, said: 'Figure 1: <Our> own words that go on below it.' }])
    // (one over the whole of it is the whole unit's)
    expect(
      run({ ...caption, annotations: [{ rect: [60, 660, 400, 700], url: 'https://example.org/ours' }] }).made,
    ).toEqual([whole])
    // (an explicit destination names no target a group can state)
    expect(run({ ...caption, annotations: [{ ...over, dest: [{ num: 1, gen: 0 }, { name: 'Fit' }] }] }).made).toEqual(
      [],
    )
  })
  it('keeps a link over a number with the letter set against it, and no link that parts a word otherwise', () => {
    /** the made caption's words, a link over its glyphs `at` to `to` (the last one aside); `next`: a word set after them on their
     *  line, no space glyph between, as TeX sets one */
    const linked = (words: string, at: number, to: number, next?: string) =>
      run({
        lines: [
          [{ text: `Figure 1: ${words}`, x: 72, y: 688 }],
          ...(next ? [[{ text: next, x: 72 + 6 * (11 + words.length), y: 688 }] as Case['lines'][number]] : []),
        ],
        points: [
          ['fs1', 0],
          ['ka1', 0],
          ['fe1', next ? 2 : 1],
        ],
        annotations: [{ rect: [72 + 6 * at, 685, 72 + 6 * to, 697], url: 'https://example.org/ours' }],
      }).made.map((m) => m.said)
    expect(linked('As in Fig. 5a and on.', 21, 22)).toEqual(['Figure 1: As in Fig. <5a> and on.'])
    expect(linked('As in Fig. S12 and on.', 22, 24)).toEqual(['Figure 1: As in Fig. <S12> and on.'])
    expect(linked('As in Fig. 5 and on.', 21, 22)).toEqual(['Figure 1: As in Fig. <5> and on.'])
    expect(linked('As in Fig. 5. And on.', 21, 22)).toEqual(['Figure 1: As in Fig. <5>. And on.'])
    expect(linked('As in Fig. 5', 21, 22, 'a and b')).toEqual(['Figure 1: As in Fig. <5> a and b'])
    // (a class's margin stamp over a word's first letter)
    expect(linked('As in Fig. 5a and on.', 24, 25)).toEqual([])
    expect(linked('As in Fig. 5a and on.', 28, 29)).toEqual([])
    expect(linked('The 5th of ours.', 14, 15)).toEqual([])
  })
})
