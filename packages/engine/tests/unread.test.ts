// The words TeX says are one whole though no source unit is them (src/locate/unread.ts, PDF-READER §18.73): the heading a paper's
// own macro sets before its paragraph, and a caption of a maker the front end reads no caption in. Each is made a unit of its own
// where all its ink is accounted for, and stays the original's whole where any of it is not.
import { describe, expect, it } from 'vitest'
import { unitId } from '@readarxiv/format'
import { align } from '../src/align/align.ts'
import type { Doc, DocMarks } from '../src/doc.ts'
import type { PageInk } from '../src/ink.ts'
import { type Instrument, type InstrumentUnit, ownersOf, ROLE } from '../src/instrument.ts'
import { captionsOf, headingOf } from '../src/locate/unread.ts'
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
  /** the page's first line and its unit, where they are not the paragraph every case has */
  first?: { line: LineSpec; unit: InstrumentUnit }
  /** each line, the unit that owns it (-1 none), its role and the element of the unit it is (-1 none) */
  lines: [line: string | LineSpec, unit?: number, role?: number, piece?: number][]
  units?: InstrumentUnit[]
  /** TeX's points, each before the line of its index, or before a character of it */
  points?: [name: string, line: number, at?: number][]
  /** TeX's ends of a paragraph, its starts and its code regions, by line */
  ends?: number[]
  starts?: number[]
  code?: [from: number, to: number]
  boxes?: PageSpec['boxes']
  /** the unit and its element that owns each box */
  owns?: [unit: number, piece: number][]
  annotations?: Record<string, unknown>[]
}
/** one page whose first line is a paragraph's the source reads, then the case's lines; the units made past the source's own */
function run(c: Case) {
  const lines = [[c.first?.line ?? 'Body words of ours', 0, T] as const, ...c.lines]
  const at: number[] = [0]
  for (const [l] of lines) at.push(at.at(-1)! + (typeof l === 'string' ? l : l.text).length)
  const g = (line: number) => at[line + 1]!
  const spec: PageSpec = {
    lines: lines.map(([l]) => l),
    ...(c.boxes
      ? { boxes: c.boxes.map(([b, ...r]) => [b + g(0), ...r] as NonNullable<PageSpec['boxes']>[number]) }
      : {}),
  }
  const points: [string, number][] = [
    ['bs1', 0],
    ...(c.points ?? []).map(([n, l, at = 0]) => [n, g(l) + at] as [string, number]),
  ]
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
    owners.piece[j] = lines[x.n]![3] ?? -1
  })
  const boxed = ownersOf(B.pages[0]!.kinds.length)
  c.owns?.forEach(([unit, piece], x) => {
    boxed.unit[x] = unit
    boxed.role[x] = E
    boxed.piece[x] = piece
  })
  const units = [c.first?.unit ?? unitOf('para', [text('Body words of ours')]), ...(c.units ?? [])]
  const ins: Instrument = {
    ink: B,
    units,
    glyphs: [owners],
    boxes: [boxed],
    tex: { paragraphEnds: [(B.pages[0]!.marks?.paraEnds ?? []).map((x) => x.glyph)] },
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
const plain = (said: string, kind = 'heading') => ({ kind, said, ink: said.replace(/ /g, '') })
/** all that is stated of the page's members, their groups and their flows, the units' ids aside */
const stated = ({ L }: ReturnType<typeof run>) => ({
  members: L.members.map((m) => ({ ...m, id: '' })),
  groups: L.groups,
  flows: L.flows,
})
/** TeX's points of the caption `n` whose label begins the line `from`, `label` its characters, and whose text ends before the line `to` */
const captioned = (n: number, from: number, label: string, to: number): NonNullable<Case['points']> => [
  [`ka${n}`, from],
  [`ks${n}`, from, label.length + 1],
  [`kz${n}`, to],
]
/** the case where TeX names no caption (`ka<n>`) and the macro takes a second argument, which is none of a heading's */
const without = (c: Case): Case => ({
  ...c,
  points: c.points?.filter(([n]) => !/^k[asz]/.test(n)),
  units: c.units?.map((u) => ({
    ...u,
    content: u.content.map((p) => (p.t === 'el' && p.src.endsWith('}') ? { ...p, src: `${p.src}{}` } : p)),
  })),
})
/** nothing is made of the case, and its page is stated as without them */
const refused = (c: Case) => {
  const r = run(c)
  expect(r.L.members.slice(r.sources.length).filter((m) => !m.kept)).toEqual([])
  expect(stated(r)).toEqual(stated(run(without(c))))
}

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
  it('hides no abstract’s title, and is none: one between the two, or one of that word', () => {
    for (const name of ['Model settings', 'Abstract']) {
      const t = heading(`\\runin{${name}}`, `${name}.`)
      const { L } = run({
        lines: [[{ text: 'Abstract', x: 72, y: 682 }], ...t.lines, [{ text: 'Short body', x: 72, y: 644 }, 2, T]],
        units: [...t.units, unitOf('abstract', [text('Short body')])],
        ends: [0, 1, 3, 4],
      })
      const named = L.members.filter((m) => m.name === 'abstract')
      expect(named.map((m) => [m.kind, m.lines[0]!.slice(2, 5)])).toEqual([['name', [72, 72 + 6 * 8, 682]]])
      expect(L.members.at(-1)).toMatchObject({ kind: 'heading' })
    }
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
  it('leaves the paragraph as it was where it is made nothing of: the name before it still leads it on their line', () => {
    const first = {
      line: { text: 'Proof', x: 36, y: 660 },
      unit: { ...unitOf('name', [text('Proof')]), name: 'proof' },
    }
    const kept: Case = { ...heading('\\runin{ResNet-50}', 'ResNet-50.'), first }
    const boxed: Case = {
      ...heading('\\runin{Our own heading}', 'Our own heading.'),
      first,
      boxes: [[4, 1, 72, 657, 168, 669]],
    }
    for (const c of [kept, boxed]) {
      refused(c)
      const { L, sources } = run(c)
      expect(L.flows).toEqual([[0, 1]])
      expect(sources.map((m) => [m.leads, m.leader])).toEqual([
        [1, undefined],
        [undefined, 0],
      ])
    }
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

  /** the same case where TeX's points stand round the macro's ink: it is the paragraph's element, drawn from the original's ink */
  const element = (c: Case): Case => ({
    ...c,
    lines: c.lines.map(([line, unit, role]) => (role === E ? [line, unit, role, 0] : [line, unit, role])),
    units: c.units!.map((u) =>
      unitOf(
        u.kind,
        u.content.map((p) => (p.t === 'el' && p.id === 'm' ? { ...p, id: '0' } : p)),
      ),
    ),
  })
  it('is one where it is its paragraph’s first element too, which then sets nothing there: the words begin past it', () => {
    for (const printed of ['Our own heading.', ['Our own', 'heading.']]) {
      const loose = run(heading('\\runin{Our own heading}', printed))
      const { L, made, sources } = run(element(heading('\\runin{Our own heading}', printed)))
      expect(made).toEqual([plain('Our own heading.')])
      const { els, sets, text, lines, bFirst, join } = sources[1]!
      expect([...els.keys()]).toEqual([])
      // (stated, or the typesetter would take the words for lost and leave the paragraph the original's)
      expect(sets?.get('0')).toBe('')
      const was = loose.sources[1]!
      expect({ text, lines, bFirst, join }).toEqual({
        text: was.text,
        lines: was.lines,
        bFirst: was.bFirst,
        join: was.join,
      })
      expect(L.flows).toEqual(loose.L.flows)
    }
  })
  it('stays its paragraph’s element where it is no heading: a word of the sentence, or ink of it after the words', () => {
    const whole = (c: Case) => {
      const { made, sources } = run(c)
      expect(made).toEqual([])
      return [...sources[1]!.els].map(([id, gs]) => [id, gs.length])
    }
    expect(whole(element(heading('\\ac{PD}', 'PD')))).toEqual([['0', 2]])
    expect(whole(element(heading('\\ours', 'OurName.')))).toEqual([['0', 8]])
    // (its full stop is the element's too, and stands after the words: the letters and the mark are a heading's, their place is not)
    const c = element(heading('\\runin{Our own heading}', 'Our own heading'))
    expect(whole({ ...c, lines: [...c.lines, [{ text: '.', x: 300, y: 660 }, 1, E, 0]] })).toEqual([['0', 16]])
  })
  it('stays its paragraph’s element where a rule or a ground is drawn in it: the two go together', () => {
    const c = element(heading('\\runin{Our own heading}', 'Our own heading.'))
    const { made, sources } = run({ ...c, boxes: [[8, 1, 72, 657, 168, 658]], owns: [[1, 0]] })
    expect(made).toEqual([])
    expect([...sources[1]!.els].map(([id, gs]) => [id, gs.length])).toEqual([['0', 16]])
    expect([...sources[1]!.elBoxes.keys()]).toEqual(['0'])
  })
})

describe('a caption no source unit is', () => {
  /** an explicit destination: no name a group of a unit's words could state */
  const explicit = [{ num: 1, gen: 0 }, { name: 'Fit' }]
  const caption: Case = {
    lines: [['Figure 1: Our own words'], ['that go on below it.'], ['More body words here', 1, T]],
    units: [unitOf('para', [text('More body words here')])],
    points: [['fs2', 0], ...captioned(1, 0, 'Figure 1:', 2), ['fe2', 2]],
    starts: [0],
    ends: [2, 3],
  }
  const made = (label: string, said: string) => ({ ...plain(said, 'caption'), label: label.replace(/ /g, '') })
  const whole = made('Figure 1:', 'Our own words that go on below it.')
  /** a caption TeX set on one line in a box of its own: no paragraph begins or ends in its float */
  const boxed: Case = {
    lines: [['Table 1: Our own words'], ['More body words here', 1, T]],
    units: caption.units!,
    points: [['fs2', 0], ...captioned(1, 0, 'Table 1:', 1), ['fe2', 1]],
    ends: [2],
  }

  it('is one unit, its label the original’s, sent to no translator, its text up to where TeX says it ends', () => {
    expect(run(caption).made).toEqual([whole])
    expect(run(boxed).made).toEqual([made('Table 1:', 'Our own words')])
    // (a maker that hands its caption on to another: each point twice, at one place)
    const twice = caption.points!.flatMap(
      ([n, ...at]): NonNullable<Case['points']> =>
        n.startsWith('k')
          ? [
              [n, ...at],
              [`${n}1`, ...at],
            ]
          : [[n, ...at]],
    )
    expect(run({ ...caption, points: twice }).made).toEqual([whole])
    // (a second line that stands under the label alone)
    const short: Case['lines'] = [['Figure 1: Our own words of'], ['ours.'], caption.lines[2]!]
    expect(run({ ...caption, lines: short }).made).toEqual([made('Figure 1:', 'Our own words of ours.')])
  })
  it('ends where its text does, whatever its float or its own paragraph holds after that: a note, a table, a listing’s code', () => {
    const after: Case['lines'] = [
      ...caption.lines.slice(0, 2),
      [{ text: 'Method', x: 72, y: 664 }],
      [{ text: 'Accuracy', x: 120, y: 664 }],
      ['Source: our study.'],
      caption.lines[2]!,
    ]
    const points: Case['points'] = [...caption.points!.slice(0, 4), ['fe2', 5]]
    // (its paragraph's end before them, after them, or stated nowhere)
    for (const ends of [[2, 6], [5, 6], [6]])
      expect(run({ ...caption, lines: after, points, ends }).made.filter((m) => m.kind === 'caption')).toEqual([whole])
    const listing: Case = {
      ...boxed,
      lines: [['Listing 1: Our own words'], ['run the main thing'], ['More body words here', 1, T]],
      points: [['fs2', 0], ...captioned(1, 0, 'Listing 1:', 1), ['fe2', 2]],
      code: [1, 2],
      ends: [],
    }
    expect(run(listing).made.filter((m) => m.kind === 'caption')).toEqual([made('Listing 1:', 'Our own words')])
  })
  it('is none where TeX states no end of it, or no text: what follows is not told from it', () => {
    const { points } = caption
    refused({ ...caption, points: points!.filter(([n]) => !n.startsWith('kz')) })
    refused({ ...caption, points: points!.filter(([n]) => !/^k[sz]/.test(n)) })
    refused({
      ...caption,
      lines: [['Figure 1:'], ...caption.lines.slice(1)],
      points: [
        ['fs2', 0],
        ['ka1', 0],
        ['ks1', 1],
        ['kz1', 1],
        ['fe2', 2],
      ],
    })
    // (of two, the one whose end TeX states)
    const two: Case = {
      ...caption,
      lines: [['(a) Our first part'], ['(b) Our second part'], ['More body words here', 1, T]],
      points: [['fs2', 0], ...captioned(1, 0, '(a)', 1).slice(0, 2), ...captioned(2, 1, '(b)', 2), ['fe2', 2]],
      starts: [0, 1],
      ends: [2],
    }
    expect(run(two).made).toEqual([made('(b)', 'Our second part')])
  })
  it('stands beside another on its line, near it or far: each its own unit', () => {
    for (const x of [330, 190]) {
      const beside: Case = {
        ...caption,
        lines: [
          [{ text: '(a) Our first part', y: 688 }],
          [{ text: '(b) Our second part', x, y: 688 }],
          caption.lines[2]!,
        ],
        points: [['fs2', 0], ...captioned(1, 0, '(a)', 1), ...captioned(2, 1, '(b)', 2), ['fe2', 2]],
      }
      for (const [starts, ends] of [
        [
          [0, 1],
          [1, 2],
        ],
        [[], []],
      ])
        expect(run({ ...beside, starts: starts!, ends: ends! }).made).toEqual([
          made('(a)', 'Our first part'),
          made('(b)', 'Our second part'),
        ])
    }
  })
  it('stands apart from the text beside it, and is no title of it: that text, and the title over it, stay as they were', () => {
    const said = 'A paragraph of ours'
    const own = made('Figure 1.', 'Caption')
    const beside = (kind: string, title: boolean): Case => {
      const t = Number(title)
      return {
        lines: [
          ...(title ? [[{ text: 'Abstract', x: 250, y: 678 }] as Case['lines'][number]] : []),
          [{ text: 'Figure 1. Caption', x: 152, y: 655 }],
          [{ text: said, x: 265, y: 655 }, 1, T],
        ],
        units: [unitOf(kind, [text(said)])],
        points: [['fs2', t], ...captioned(1, t, 'Figure 1.', t + 1), ['fe2', t + 1]],
        ends: [t, t + 2],
      }
    }
    const para = run(beside('para', false))
    expect(para.made).toEqual([own])
    expect(para.L.flows).toEqual([[0], [1], [2]])
    expect(para.sources[1]!.join).toBeUndefined()
    // (the text before it on the row, its paragraph's end between the two or stated nowhere)
    for (const ends of [[0, 1], [0]]) {
      const after = run({
        lines: [[{ text: said, x: 72, y: 655 }, 1, T], [{ text: 'Figure 1. Caption', x: 200, y: 655 }]],
        units: [unitOf('para', [text(said)])],
        points: [['fs2', 1], ...captioned(1, 1, 'Figure 1.', 2), ['fe2', 2]],
        ends,
      })
      expect(after.made).toEqual([own])
      expect(after.L.flows).toEqual([[0], [1], [2]])
    }
    const titled = run(beside('abstract', true))
    expect(titled.L.members.slice(2).map((m) => [m.kind, m.name])).toEqual([
      ['name', 'abstract'],
      ['caption', undefined],
    ])
  })
  it('is made of its own three points alone, whatever captions stand beside it: every row of two and of three', () => {
    // (each as its maker writes it: a point or the same point twice, then the ink up to the next)
    const kinds = {
      whole: ['a', 'Figure 1:', 's', 'words', 'z'],
      endless: ['a', 'Figure 2:', 's', 'a break'],
      starred: ['s', 'no label', 'z'],
      starredEndless: ['s', 'neither'],
      twice: ['aa', 'Figure 3:', 'ss', 'two makers', 'zz'],
      // (a label that is its list's: TeX begins the text's paragraph, then sets it, jmlr2e's)
      listed: ['s', '', 'a', 'Figure 4: in a list', 'z'],
      // (no text, in caption.sty's hands)
      empty: ['aa', 'Figure 5', 'ss', '', 'zz'],
    }
    const names = Object.keys(kinds) as (keyof typeof kinds)[]
    const rows = names.flatMap((a) => names.flatMap((b) => [[a, b], ...names.map((c) => [a, b, c])]))
    for (const row of rows) {
      const page = { glyphs: [] as { u: string }[], points: [] as { name: string; glyph: number }[] }
      for (const part of row.flatMap((k) => kinds[k])) {
        if (!/^[asz]{1,2}$/.test(part)) page.glyphs.push(...Array.from(part, (u) => ({ u })))
        else for (const is of part) page.points.push({ name: `k${is}${page.points.length}`, glyph: page.glyphs.length })
      }
      const said = (gs: number[]) => gs.map((g) => page.glyphs[g]!.u).join('')
      const made = captionsOf([page] as unknown as Parameters<typeof captionsOf>[0], () => true)
      const want = { whole: ['Figure1:', 'words'], twice: ['Figure3:', 'twomakers'] } as Record<string, string[]>
      expect([row, made.map((c) => [said(c.label), said(c.text)])]).toEqual([
        row,
        row.flatMap((k) => (want[k] ? [want[k]] : [])),
      ])
    }
  })
  it('hides no abstract’s title: one between the two, a figure’s over the abstract, is none of the texts it is looked for among', () => {
    const said = 'A paragraph of ours'
    const { L } = run({
      lines: [
        [{ text: 'Abstract', x: 72, y: 678 }],
        [{ text: 'Figure 1. Caption', x: 72, y: 667 }],
        [{ text: said, x: 72, y: 655 }, 1, T],
      ],
      units: [unitOf('abstract', [text(said)])],
      points: [['fs2', 1], ...captioned(1, 1, 'Figure 1.', 2), ['fe2', 2]],
      ends: [1, 3],
    })
    expect(L.members.slice(2).map((m) => [m.kind, m.name])).toEqual([
      ['name', 'abstract'],
      ['caption', undefined],
    ])
  })
  it('stands apart from the caption of the float beside it, whether the text over the two tells the page’s columns or not', () => {
    // (a page of two columns, its text over them in two boxes side by side, of two lines or of three, and a figure in each column)
    const said = ['Training on success A', 'Training on success B']
    for (const rows of [2, 3]) {
      const over = [72, 290].flatMap((x) =>
        Array.from({ length: rows }, (_, k) => ({ text: `Short text ${x} ${k}`, x, y: 712 - 12 * k })),
      )
      const n = over.length - 1
      const { made: two, L } = run({
        first: { line: over[0]!, unit: unitOf('para', [text(over[0]!.text)]) },
        lines: [
          ...over.slice(1).map((l, k): Case['lines'][number] => [l, k + 1, T]),
          [{ text: 'X', x: 160, y: 672, form: true }],
          [{ text: `Figure 1: ${said[0]!}`, x: 72, y: 655 }],
          [{ text: 'X', x: 380, y: 672, form: true }],
          [{ text: `Figure 2: ${said[1]!}`, x: 276, y: 655 }],
        ],
        units: over.slice(1).map((l) => unitOf('para', [text(l.text)])),
        points: [
          ['fs1', n],
          ...captioned(1, n + 1, 'Figure 1:', n + 2),
          ['fe1', n + 2],
          ['fs3', n + 2],
          ...captioned(2, n + 3, 'Figure 2:', n + 4),
          ['fe3', n + 4],
        ],
        ends: over.map((_, k) => k),
      })
      expect(two).toEqual(said.map((t, k) => made(`Figure ${k + 1}:`, t)))
      expect(L.flows).toEqual(L.members.map((m) => [m.ord]))
    }
  })
  it('says nothing of its page’s columns: three short ones on either side of a page of one column', () => {
    const wide = 'Body words of ours over the whole of the one column of it.'
    const short = [0, 1, 2].flatMap((k): Case['lines'] =>
      [100, 380].map((x) => [{ text: `(a) Our part ${k}`, x, y: 600 - 30 * k }]),
    )
    const { made: six, sources } = run({
      first: { line: { text: wide }, unit: unitOf('para', [text(wide)]) },
      lines: short,
      points: [['fs2', 0], ...short.flatMap((_, k) => captioned(k + 1, k, '(a)', k + 1)), ['fe2', short.length]],
      starts: short.map((_, k) => k),
      ends: short.map((_, k) => k + 1),
    })
    expect(six).toHaveLength(6)
    expect(sources[0]!.lines.map((l) => l[1])).toEqual([0])
  })
  it('changes nothing of the captions the source gives: the page’s columns read by them, the label before one on its row', () => {
    const body = 'Body words of ours over the whole of the one column of it.'
    const parts = [0, 1, 2].flatMap((k) => [100, 380].map((x) => ({ text: `(a) Our part ${k}`, x, y: 600 - 30 * k })))
    const six = run({
      first: { line: { text: body }, unit: unitOf('para', [text(body)]) },
      lines: parts.map((l, k) => [l, k + 1, T]),
      units: parts.map((l) => unitOf('caption', [text(l.text)])),
    })
    expect(six.sources.map((m) => m.lines[0]![1])).toEqual([2, 0, 1, 0, 1, 0, 1])
    const labelled = run({
      lines: [[{ text: 'Algorithm 1:', x: 72, y: 660 }], [{ text: 'Our own words', x: 150, y: 660 }, 1, T]],
      units: [unitOf('caption', [text('Our own words')])],
      ends: [0, 2],
    })
    expect(labelled.made).toEqual([plain('Algorithm 1:', 'inkorphan')])
    expect(labelled.L.flows).toEqual([[0], [2, 1]])
    const before = run({
      first: {
        line: { text: 'Figure 1. Caption', x: 72, y: 660 },
        unit: unitOf('caption', [text('Figure 1. Caption')]),
      },
      lines: [[{ text: 'Additional details.', x: 180, y: 660 }, 1, T]],
      units: [unitOf('para', [text('Additional details.')])],
      ends: [1],
    })
    expect(before.L.flows).toEqual([[0, 1]])
  })
  it('leaves a block kept as written its ink: a listing’s name after its label', () => {
    refused({
      lines: [
        [{ text: 'Figure 1:', x: 72, y: 660 }],
        [{ text: 'trainer.run_experiment', x: 138, y: 660, font: 'ABCDEF+CMTT10' }],
      ],
      points: [
        ['ka1', 0],
        ['ks1', 1],
        ['kz1', 2],
      ],
      starts: [0],
      ends: [0, 2],
    })
  })
  it('is none where a source unit owns a part of it: its words alone, its label alone', () => {
    const points: Case['points'] = [
      ['fs2', 0],
      ['ka1', 0],
      ['ks1', 1],
      ['kz1', 3],
      ['fe2', 3],
    ]
    refused({
      lines: [
        [{ text: 'Figure 1:', y: 688 }],
        [{ text: 'Our own words', x: 132, y: 688 }, 2, T],
        ['that go on below it.', 2, T],
        ['More body words here', 1, T],
      ],
      units: [caption.units![0]!, unitOf('caption', [text('Our own words that go on below it.')])],
      points,
      starts: [0],
      ends: [3],
    })
    refused({
      lines: [
        [{ text: 'Figure', y: 688 }, 2, T],
        [{ text: '1: Our own words', x: 114, y: 688 }],
        ['More body words here', 1, T],
      ],
      units: [caption.units![0]!, unitOf('caption', [text('Figure')])],
      points: [
        ['fs2', 0],
        ['ka1', 0],
        ['ks1', 1, 3],
        ['kz1', 2],
        ['fe2', 2],
      ],
      starts: [0],
      ends: [2],
    })
  })
  it('is none in an included picture', () => {
    const shown: Case['lines'] = [
      [{ text: 'Figure 1: Our own words', form: true }],
      ['that go on below it.'],
      ['More body words here', 1, T],
    ]
    expect(run({ ...caption, lines: shown }).made.filter((m) => m.kind === 'caption')).toEqual([])
  })
  it('is none where a letter and the mark over it would part, the one its text’s and the other a formula’s', () => {
    const bar: Case['lines'] = [
      [{ text: 'Figure 1: The speed', y: 688 }],
      [{ text: '\u00af', x: 192, y: 688 }],
      [{ text: 'v', x: 192, y: 688, font: 'ABCDEF+CMMI10' }],
      [{ text: 'of our own words', x: 204, y: 688 }],
      ['More body words here', 1, T],
    ]
    const points = (to: number): Case['points'] => [['fs2', 0], ...captioned(1, 0, 'Figure 1:', to), ['fe2', to]]
    refused({ ...caption, lines: bar, points: points(4), ends: [4] })
    // (over the second letter of two, or the middle of both, whatever stands between them in TeX's stream)
    for (const x of [192, 195, 196]) {
      const two: Case['lines'] = [
        bar[0]!,
        [{ text: '\u00af', x, y: 690 }],
        [{ text: 'uv', x: 192, y: 688, font: 'ABCDEF+CMMI10' }],
        [{ text: 'of our own words', x: 210, y: 688 }],
        bar[4]!,
      ]
      refused({ ...caption, lines: two, points: points(4), ends: [4] })
    }
    // (the letter alone, a formula in the caption's own words)
    expect(run({ ...caption, lines: bar.filter((_, k) => k !== 1), points: points(3), ends: [3] }).made).toEqual([
      { ...made('Figure 1:', 'The speed [$v$] of our own words'), ink: 'Thespeedvofourownwords' },
    ])
  })
  it('keeps a link in it as a group of its words, and is none where a link of it has no place in them', () => {
    const over = { rect: [72 + 6 * 10, 685, 72 + 6 * 13, 697] }
    const linked = run({ ...caption, annotations: [{ ...over, url: 'https://example.org/ours' }] })
    expect(linked.made).toEqual([{ ...whole, said: '<Our> own words that go on below it.' }])
    // (one over the whole of it is the whole unit's)
    expect(
      run({ ...caption, annotations: [{ rect: [60, 660, 400, 700], url: 'https://example.org/ours' }] }).made,
    ).toEqual([whole])
    // (an explicit destination names no target a group can state)
    refused({ ...caption, annotations: [{ ...over, dest: explicit }] })
  })
  it('sends a link’s whole with the run it is kept in: an address the page prints, a raised citation', () => {
    const url = 'https://example.org/ours'
    const printed: Case = {
      ...caption,
      lines: [
        [{ text: 'Figure 1: Ours is at', y: 688 }],
        [{ text: url, x: 72 + 6 * 21, y: 688, font: 'ABCDEF+CMTT10' }],
        [{ text: 'for a reader', x: 72 + 6 * (22 + url.length), y: 688 }],
        caption.lines[2]!,
      ],
      points: [['fs2', 0], ...captioned(1, 0, 'Figure 1:', 3), ['fe2', 3]],
      ends: [3, 4],
      annotations: [{ rect: [72 + 6 * 21, 685, 72 + 6 * (21 + url.length), 697], url }],
    }
    const raised: Case = {
      ...caption,
      lines: [
        [{ text: 'Figure 1: The readers say', y: 688 }],
        [{ text: '12', x: 72 + 6 * 25, y: 692, size: 7 }],
        [{ text: 'of it that it goes on', x: 72 + 6 * 27, y: 688 }],
        caption.lines[2]!,
      ],
      points: [['fs2', 0], ...captioned(1, 0, 'Figure 1:', 3), ['fe2', 3]],
      ends: [3, 4],
      annotations: [{ rect: [72 + 6 * 25, 690, 72 + 6 * 25 + 8.4, 699], dest: explicit }],
    }
    for (const [c, kept, shown] of [
      [printed, `\\url{${url}}`, url],
      [raised, '$^{12}$', '12'],
    ] as const) {
      const { L, sources, made: one } = run(c)
      expect(one.map((m) => [m.kind, m.label])).toEqual([['caption', 'Figure1:']])
      expect(one[0]!.said).toContain(`[${kept}]`)
      // (the link is the run's, by its piece: the typesetter lays it where the translation has the run, link-piece.test.ts)
      const mem = L.members[sources.length]!
      const piece = L.units[mem.unit]!.content.find((p) => p.t === 'el')
      const [link] = L.links.get(1)!
      expect(link).toMatchObject({ text: shown, owner: [mem.ord, piece?.t === 'el' && piece.id] })
    }
  })
  it('keeps each link its own: none where two stand side by side in a word, whatever the second’s target', () => {
    const two = (b: Record<string, unknown>): Case => ({
      lines: [[{ text: 'Figure 1: As in Fig. 5a and on.', x: 72, y: 660 }]],
      points: [['fs2', 0], ...captioned(1, 0, 'Figure 1:', 1), ['fe2', 1]],
      annotations: [
        { rect: [198, 656, 204, 668], url: 'https://example.org/' },
        { rect: [204, 656, 210, 668], ...b },
      ],
    })
    refused(two({ dest: explicit }))
    refused(two({ url: 'https://example.org/ours' }))
    expect(run(two({ url: 'https://example.org/' })).made).toEqual([
      { ...made('Figure 1:', 'As in Fig. <5a> and on.'), ink: 'AsinFig.5aandon.' },
    ])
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
        points: [['fs1', 0], ...captioned(1, 0, 'Figure 1:', next ? 2 : 1), ['fe1', next ? 2 : 1]],
        annotations: [{ rect: [72 + 6 * at, 685, 72 + 6 * to, 697], url: 'https://example.org/ours' }],
      }).made.map((m) => m.said)
    expect(linked('As in Fig. 5a and on.', 21, 22)).toEqual(['As in Fig. <5a> and on.'])
    expect(linked('As in Fig. S12 and on.', 22, 24)).toEqual(['As in Fig. <S12> and on.'])
    expect(linked('As in Fig. 5 and on.', 21, 22)).toEqual(['As in Fig. <5> and on.'])
    expect(linked('As in Fig. 5. And on.', 21, 22)).toEqual(['As in Fig. <5>. And on.'])
    expect(linked('As in Fig. 5', 21, 22, 'a and b')).toEqual(['As in Fig. <5> a and b'])
    // (a class's margin stamp over a word's first letter)
    expect(linked('As in Fig. 5a and on.', 24, 25)).toEqual([])
    expect(linked('As in Fig. 5a and on.', 28, 29)).toEqual([])
    expect(linked('The 5th of ours.', 14, 15)).toEqual([])
  })
})

describe('beside the author block under the title', () => {
  // (a class that prints the word itself, under the names and their places, which no mark of the compile ends: §19.13)
  const title = { ...unitOf('heading', [text('A Title')]), title: true as const, front: true as const }
  const words = (L: ReturnType<typeof run>['L'], u: number) =>
    L.units[u]!.content.map((p) => (p.t === 'text' ? p.s : '')).join('')
  /** the title, a name, its place (ink of no unit, the page's widest line), the word and the abstract, `put` over the word or
   *  under it */
  const page = (put: 'caption' | 'heading', under: boolean, inline: boolean): Case => {
    const at = (line: number) => 700 - 12 * line - 24
    const own = (y: number): Case['lines'] =>
      put === 'caption'
        ? [[{ text: 'Figure 1. Caption', x: 72, y }]]
        : [
            [{ text: 'Our settings.', x: 72, y }, 2, E],
            [{ text: 'The words run on.', x: 72 + 6 * 14, y }, 2, T],
          ]
    const word: Case['lines'] = [[{ text: 'Abstract', x: 72, y: at(under ? 3 : 4) }]]
    const body: Case['lines'] = [[{ text: 'Short body', x: inline ? 126 : 72, y: at(inline ? 4 : 5) }, 3, T]]
    const made = own(at(under ? 4 : 3))
    const lines: Case['lines'] = [
      [{ text: 'Ann Lee', x: 72, y: 676 }, 1, T],
      [{ text: 'Some University of our own city', x: 72, y: 664 }],
      ...(under ? [...word, ...made] : [...made, ...word]),
      ...body,
    ]
    const k = under ? 3 : 2
    const n = put === 'caption' ? 1 : 2
    return {
      first: { line: { text: 'A Title', x: 72, y: 700 }, unit: title },
      lines,
      units: [
        unitOf('author', [text('Ann Lee')]),
        unitOf('para', [macro('m', '\\runin{Our settings}'), text(' The words run on.')]),
        unitOf('abstract', [text('Short body')]),
      ],
      points: put === 'caption' ? [['fs2', k], ...captioned(1, k, 'Figure 1.', k + 1), ['fe2', k + 1]] : [],
      ends: [1, 2, ...(under ? [3, 3 + n] : [2 + n, ...(inline ? [] : [3 + n])]), lines.length],
    }
  }
  it('makes a caption or a heading and moves neither the names, the abstract’s title nor its abstract', () => {
    for (const put of ['caption', 'heading'] as const)
      for (const [under, inline] of [
        [false, false],
        [true, false],
        [false, true],
      ] as const) {
        const c = page(put, under, inline)
        const [r, before] = [run(c), run(without(c))]
        /** each member that is neither the paragraph's own nor made here: its kind, its name, its id, what leads it and its ink */
        const rest = ({ L }: typeof r) =>
          L.members
            .filter((m) => !['caption', 'para'].includes(m.kind) && words(L, m.unit) !== 'Our settings.')
            .map((m) => [words(L, m.unit), m.kind, m.name, m.id, m.leads, m.leader, m.lines])
        expect(r.made.at(-1)).toMatchObject(
          put === 'caption' ? { kind: 'caption', said: 'Caption', label: 'Figure1.' } : plain('Our settings.'),
        )
        expect(rest(r)).toEqual(rest(before))
        const named = r.L.members.findIndex((m) => m.name === 'abstract')
        expect(rest(r).map((m) => m.slice(0, 2))).toEqual([
          ['A Title', 'heading'],
          ['Ann Lee', 'author'],
          ['Short body', 'abstract'],
          ['Some University of our own city', 'inknames'],
          ['abstract', 'name'],
        ])
        expect([r.L.members[named]!.leads, r.sources[3]!.leader]).toEqual(inline ? [3, named] : [undefined, undefined])
      }
  })
})
