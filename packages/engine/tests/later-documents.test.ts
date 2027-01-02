// A package of several documents (src/documents.ts, prepare.ts withLater): the first prepared as the paper of one document is, byte
// for byte, whatever becomes of those after it; those after it told after it, all of them or none; which documents a package's list
// names; and a failure of the host's or of memory in a later document ending the prepare as it would in the first. The marked compile
// and instrumentOf are spies here, a page's words our own: no TeX runs.
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { deflateSync, inflateSync } from 'node:zlib'
import * as PL from '@cantoo/pdf-lib'
import { type Head, type Piece, read, type Unit, unitId } from '@readarxiv/format'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, test, vi } from 'vitest'
import { markedOfPaper } from '../src/compile/paper.ts'
import { joinedHead, laterPackages, toldTwoWays } from '../src/documents.ts'
import type { PreparePdfJs } from '../src/front.ts'
import { HostFailure } from '../src/index.ts'
import { instrumentOf } from '../src/instrument/instrument.ts'
import { type Instrument, type InstrumentUnit, ownersOf, ROLE } from '../src/instrument.ts'
import { prepare } from '../src/prepare.ts'
import { readPdf } from '../src/read.ts'

vi.mock('../src/compile/paper.ts', async (real) => ({
  ...(await real<typeof import('../src/compile/paper.ts')>()),
  bibliographyKept: vi.fn(() => null),
  madeBibliography: vi.fn(async (paper: unknown) => ({ paper, made: null, ms: 1 })),
  markedOfPaper: vi.fn(),
}))
vi.mock('../src/instrument/instrument.ts', async (real) => ({
  ...(await real<typeof import('../src/instrument/instrument.ts')>()),
  instrumentOf: vi.fn(),
}))

/** a unit as a page prints it: its kind, then its lines, each of words and of elements (a reference's word and what it prints) */
type Line = string | (string | { name: string; printed: string })[]
type Printed = [kind: string, ...lines: Line[]]
const DOCS: Record<string, Printed[][]> = {
  // (the paper: a page of a heading and two paragraphs; the supplement: one of two pages)
  paper: [
    [
      ['heading', 'Methods'],
      ['para', 'We gathered the samples by hand and', 'weighed each of them twice'],
      ['para', 'Every scale was set to zero before a reading'],
    ],
  ],
  supplement: [
    [
      ['heading', 'Additional studies'],
      ['para', 'Cobalt minerals crystallize under enormous pressure'],
    ],
    [['para', 'Quartz dissolves slowly in the surrounding liquid']],
  ],
  // (the supplement's first page, and no more)
  cut: [
    [
      ['heading', 'Additional studies'],
      ['para', 'Cobalt minerals crystallize under enormous pressure'],
    ],
  ],
  short: [[['para', 'Volcanoes eject immense quantities of ash']]],
  // (two documents of one heading)
  headed: [
    [
      ['heading', 'Additional studies'],
      ['para', 'Quasars radiate photons across vast distances'],
    ],
  ],
  lone: [
    [
      ['heading', 'Additional studies'],
      ['para', 'Cobalt minerals crystallize under enormous pressure'],
    ],
  ],
  // (the heading of `cut`, a level deeper)
  deeper: [
    [
      ['subheading', 'Additional studies'],
      ['para', 'Glaciers carve valleys over thousands of years'],
    ],
  ],
  deepest: [
    [
      ['subheading', 'Additional studies'],
      ['para', 'Lichens colonize bare rock before any moss'],
    ],
  ],
  // (a file of the package arXiv's PDF shows no page of)
  stub: [[['para', 'This auxiliary file is an unfinished report']]],
  other: [[['para', 'The second table was made by nobody we know']]],
  // (one sentence of both, its reference named by each document's own class)
  figure: [
    [
      ['para', ['See ', { name: 'Figure', printed: 'Figure 1' }, ' for the outcome of every run']],
      ['para', 'Every scale was set to zero before a reading'],
    ],
  ],
  plate: [
    [
      ['para', ['See ', { name: 'Plate', printed: 'Plate 1' }, ' for the outcome of every run']],
      ['para', 'Volcanoes eject immense quantities of ash'],
    ],
  ],
  // (a title of each with a reference in it)
  proof: [
    [
      ['heading', ['Proof of ', { name: 'Theorem', printed: 'Theorem 1' }]],
      ['para', 'We gathered the samples by hand and', 'weighed each of them twice'],
    ],
  ],
  remarks: [
    [
      ['heading', ['Remarks on ', { name: 'Lemma', printed: 'Lemma 4' }]],
      ['para', 'Cobalt minerals crystallize under enormous pressure'],
    ],
  ],
  // (the paper's file shows two paragraphs on two pages, and arXiv's PDF has one of another's between them)
  apart: [
    [['para', 'We gathered the samples by hand and', 'weighed each of them twice']],
    [['para', 'Every scale was set to zero before a reading']],
  ],
}
const partsOf = (l: Line) => (typeof l === 'string' ? [l] : l)
const printedOf = (l: Line) =>
  partsOf(l)
    .map((p) => (typeof p === 'string' ? p : p.printed))
    .join('')

/** a PDF of pages of Helvetica lines, 14 pt apart */
async function pdfOf(pages: Printed[][]): Promise<Uint8Array> {
  const doc = await PL.PDFDocument.create()
  const font = await doc.embedFont(PL.StandardFonts.Helvetica)
  for (const units of pages) {
    const page = doc.addPage([612, 792])
    page.node.setFontDictionary(PL.PDFName.of('F1'), font.ref)
    const lines = units.flatMap(([, ...l]) => l.map(printedOf))
    const content = lines.map((l, i) => `BT /F1 10 Tf 72 ${700 - 14 * i} Td (${l}) Tj ET`).join('\n')
    page.node.set(PL.PDFName.of('Contents'), doc.context.register(doc.context.stream(content)))
  }
  // (one day, so that two PDFs of the same pages are the same bytes)
  doc.setCreationDate(new Date(0))
  doc.setModificationDate(new Date(0))
  return doc.save({ useObjectStreams: false })
}
const pdfjs = { getDocument, OPS } as unknown as PreparePdfJs

/** a document's instrument: its units, and each glyph its unit's and, in a reference, its element's */
async function instrumentFor(name: string): Promise<Instrument> {
  const pages = DOCS[name]!
  const ink = (await readPdf(pdfjs, await pdfOf(pages), { options: { verbosity: 0 }, turned: true })).doc
  const units: InstrumentUnit[] = []
  const glyphs = ink.pages.map((pg, p) => {
    const O = ownersOf(pg.glyphs.length)
    let n = -1
    for (const [name, ...lines] of pages[p]!) {
      const kind = name.replace('sub', '')
      const content: Piece[] = []
      for (const l of lines) {
        n++
        if (content.length) content.push({ t: 'text', s: ' ' })
        let from = 0
        for (const part of partsOf(l)) {
          const element = typeof part === 'string' ? null : String(content.filter((c) => c.t === 'el').length)
          const to = from + (typeof part === 'string' ? part : part.printed).length
          pg.glyphs
            .filter((g) => g.n === n)
            .forEach((g, k) => {
              if (k < from || k >= to) return
              const j = pg.glyphs.indexOf(g)
              O.unit[j] = units.length
              O.role[j] = element === null ? ROLE.text : ROLE.element
              O.piece[j] = element === null ? -1 : Number(element)
            })
          from = to
          if (typeof part === 'string') content.push({ t: 'text', s: part })
          else content.push({ t: 'el', id: element!, kind: 'ref', src: '\\ref{one}', name: part.name })
        }
      }
      units.push({
        id: unitId(kind, content),
        kind,
        content,
        ...(kind === 'heading' ? { depth: kind === name ? 1 : 2 } : {}),
      })
    }
    return O
  })
  const boxes = ink.pages.map((pg) => ownersOf(pg.kinds.length))
  return { ink, units, glyphs, boxes, tex: {}, made: { compiler: 'pdflatex', tree: '2025', front: 'test' } }
}

const enc = new TextEncoder()
const source = (name: string) =>
  `\\documentclass{article}\n\\begin{document}\nThe source of ${name}.\n\\end{document}\n`
const toplevel = (name: string) => ({ usage: 'toplevel', filename: `${name}.tex` })
/** a list of `names` that is read and cannot be written again: a word of it is nested past what is */
const deep = (names: string[]) =>
  `{"sources": ${JSON.stringify(names.map(toplevel))}, "unused": ${'['.repeat(1e5)}${']'.repeat(1e5)}}`
const SIZE = 2 ** 20
setFlagsFromString('--expose-gc')
const gc = runInNewContext('gc') as () => void

interface Run {
  /** a later document's compile ends so */
  fails?: Record<string, () => unknown>
  /** the package's list, where it is not the documents listed in turn: their names, or the file as it is */
  list?: string[] | string
  /** the host keeps nothing */
  keepsNone?: boolean
  /** pdf-lib cannot read arXiv's PDF: no page of it is wrapped */
  unwrapped?: boolean
  /** where the objects the host is given to keep go */
  spared?: string[]
  /** said as the host is shown all that is left of the bundle, with what it has been handed by then */
  rest?: (left: string[], handed: string[]) => void
  /** said as each document's compile is asked */
  asked?: (main: string) => void | Promise<void>
}
/** a package of `listed` prepared against arXiv's PDF of the pages of `shown`: what it ended with, every object handed out, the
 *  documents compiled and the notes of the later ones */
async function prepared(
  listed: string[],
  shown: string[],
  { fails = {}, list = listed, keepsNone, unwrapped, spared = [], rest, asked }: Run = {},
) {
  const compiled: string[] = []
  vi.mocked(markedOfPaper).mockImplementation(async (paper) => {
    const main = paper.meta.main!.replace(/\.tex$/, '')
    compiled.push(main)
    await asked?.(main)
    const failure = fails[main]?.()
    if (failure && typeof failure === 'object' && 'refused' in failure) return failure as never
    if (failure) throw failure
    const pdf = new Uint8Array(SIZE)
    return { pdf, log: 'the marked log', options: {}, ms: {}, base: { pdf, log: '' }, probeLog: '' } as never
  })
  vi.mocked(instrumentOf).mockImplementation(
    async ({ paper }) =>
      ({ instrument: await instrumentFor(paper.meta!.main!.replace(/\.tex$/, '')), today: null }) as never,
  )
  const A = await pdfOf(shown.flatMap((n) => DOCS[n]!))
  const objects: { kind: string; page?: number; bytes: Uint8Array; digest: string }[] = []
  const named = (x: { kind: string; digest: string }) => `${x.kind} ${x.digest}`
  const notes: unknown[] = []
  const files = new Map([
    ...listed.map((n) => [`${n}.tex`, enc.encode(source(n))] as const),
    [
      '00README.json',
      enc.encode(typeof list === 'string' ? list : JSON.stringify({ sources: list.map(toplevel) })),
    ] as const,
  ])
  const end = await prepare(() => ({ files, original: A, stored: null }), {
    paper: { id: '2612.99990', version: 1 },
    made: 'test',
    tree: { year: '2025', served: ['2025'], fallback: '2025' },
    engines: ['pdflatex'],
    pdfjs,
    documentOptions: { verbosity: 0 },
    PL: (unwrapped ? { ...PL, PDFDocument: null } : PL) as never,
    deflate: (b) => new Uint8Array(deflateSync(b)),
    inflate: (b, limit) => new Uint8Array(inflateSync(b, { maxOutputLength: limit + 1 })),
    compile: async () => {
      throw new Error('no compile')
    },
    stage: () => {},
    units: async () => {},
    instrument: async () => {},
    object: async (x) => {
      objects.push(x)
    },
    ...(keepsNone
      ? {}
      : {
          spare: async (x) => {
            spared.push(named(x))
          },
          rest: (left) => rest?.(left.map(named), objects.map(named)),
        }),
    note: (n, d) => {
      if (n === 'later-documents') notes.push(d)
    },
    now: () => 0,
  })
  const told = objects.map(named)
  const headed = objects.find((x) => x.kind === 'head')
  const head = headed ? read('head', headed.bytes) : null
  const addOn = objects.find((x) => x.kind === 'addon')?.bytes
  const units = objects.filter((x) => x.kind === 'units').flatMap((x) => read('units', x.bytes).units)
  const parts = head?.parts.map((d) => {
    const part = d && objects.find((x) => x.digest === d)
    return part ? read('part', part.bytes) : null
  })
  return { end, told, head: head!, addOn: addOn!, units, parts: parts!, compiled, notes, spared }
}
type Prepared = Awaited<ReturnType<typeof prepared>>
/** the package prepared with its first document alone, its list naming that one twice, so that it says of no other: what the paper
 *  is today */
const alone = (listed: string[], shown: string[]) => prepared(listed, shown, { list: [listed[0]!, `./${listed[0]}`] })

/** the first document's are in the whole as they are alone, byte for byte: each object but the two told of all, every entry of
 *  the head, and the add-on, which the whole's begins with */
function holdsTheFirst(whole: Prepared, first: Prepared): void {
  const own = first.told.filter((t) => !/^(addon|head) /.test(t))
  expect(whole.told.slice(0, own.length)).toEqual(own)
  expect(whole.head.units.slice(0, first.head.units.length)).toEqual(first.head.units)
  for (const [i, d] of first.head.parts.entries()) if (d) expect(whole.head.parts[i]).toBe(d)
  for (const k of ['outline', 'numbers', 'depths', 'texts', 'refused'] as const)
    expect((whole.head[k] ?? []).slice(0, first.head[k]?.length ?? 0)).toEqual(first.head[k] ?? [])
  expect(whole.addOn.length).toBeGreaterThan(first.addOn.length)
  expect(whole.addOn.subarray(0, first.addOn.length)).toEqual(first.addOn)
}
const textOf = (content: readonly Piece[]) => content.map((p) => (p.t === 'text' ? p.s : '·')).join('')

describe("the documents after a package's first, as its list names them", () => {
  const packageOf = (readme: unknown, names = ['a', 'b', 'c']) =>
    new Map([
      ...names.map((n) => [`${n}.tex`, enc.encode(source(n))] as const),
      ...(readme === undefined
        ? []
        : [['00README.json', enc.encode(typeof readme === 'string' ? readme : JSON.stringify(readme))] as const]),
    ])
  const listOf = (files: ReadonlyMap<string, Uint8Array>) =>
    JSON.parse(new TextDecoder().decode(files.get('00README.json')))
  test('each after the first with those after it, in the list’s order, every other file and every other word of the list as it came', () => {
    const files = packageOf({
      sources: [
        toplevel('a'),
        { usage: 'ignore', filename: 'z.tex' },
        toplevel('c'),
        { usage: 'toplevel', filename: './b.tex' },
      ],
      texlive_version: 2025,
    })
    const later = [...laterPackages(files)]
    expect(later.map((p) => listOf(p))).toEqual([
      { sources: [toplevel('c'), { usage: 'toplevel', filename: './b.tex' }], texlive_version: 2025 },
      { sources: [{ usage: 'toplevel', filename: './b.tex' }], texlive_version: 2025 },
    ])
    for (const p of later) for (const [k, b] of files) if (k !== '00README.json') expect(p.get(k)).toBe(b)
  })
  test('a source of no name that is no toplevel is none of the documents', () => {
    const files = packageOf({ sources: [toplevel('a'), null, toplevel('b'), { usage: 'ignore' }] })
    expect([...laterPackages(files)]).toHaveLength(1)
  })
  test.each([
    ['no list', undefined],
    ['a list that is no JSON', '{"sources": ['],
    ['a list of nothing', 'null'],
    ['sources that are no list', { sources: 'a.tex' }],
    ['one document', { sources: [toplevel('a')] }],
    // (a list the source reader gives up, for what stands before its first document: the package is compiled as the first by name)
    ['its first is not the one compiled', { sources: [null, toplevel('b'), toplevel('a')] }],
    ['a list that cannot be written again', deep(['a', 'b'])],
    ['a name twice', { sources: [toplevel('a'), toplevel('b'), { usage: 'toplevel', filename: './b.tex' }] }],
    ['a file the package has not', { sources: [toplevel('a'), toplevel('b'), toplevel('gone')] }],
    ['a document of no name', { sources: [toplevel('a'), toplevel('b'), { usage: 'toplevel' }] }],
  ])('none: %s', (_, readme) => {
    expect([...laterPackages(packageOf(readme))]).toEqual([])
  })
})

test('a unit is one where it is a heading of two levels, and two where its words are another’s', () => {
  const told = (o: Partial<Unit>) => new Map([['h', { id: 'h', kind: 'heading', content: [], ...o } as Unit]])
  expect(toldTwoWays(told({ depth: 1 }), told({ depth: 2 }))).toBe(false)
  expect(toldTwoWays(told({}), told({ content: [{ t: 'text', s: 'Methods' }] }))).toBe(true)
})

test('a place two documents name is the first’s, and the places of both are told in the order of their names', () => {
  const headOf = (...targets: [string, number][]) => ({ units: [], parts: [], targets }) as unknown as Head
  const { targets } = joinedHead(headOf(['b', 1]), headOf(['a', 2], ['b', 2]), null)
  expect(targets).toEqual([
    ['a', 2],
    ['b', 1],
  ])
})

describe('a paper and its later documents', () => {
  test('together they are arXiv’s pages: the first as it is alone, the others after it, numbered past it', async () => {
    const listed = ['paper', 'supplement', 'short']
    const [whole, first] = [await prepared(listed, listed), await alone(listed, listed)]
    expect(first.end).toMatchObject({ ok: true })
    expect(first.compiled).toEqual(['paper'])
    expect(first.head.parts.map((d) => d !== null)).toEqual([true, false, false, false])
    expect(whole.compiled).toEqual(listed)
    expect(whole.notes).toEqual([{ pages: 4 }])
    holdsTheFirst(whole, first)
    expect(whole.head.parts.map((d) => d !== null)).toEqual([true, true, true, true])
    // (each member's number is one page's alone, and grows with the documents)
    const ords = whole.parts.map((p) => p!.flows.flat().map((m) => m.ord))
    expect(new Set(ords.flat()).size).toBe(ords.flat().length)
    for (const [i, o] of ords.entries()) if (i) expect(Math.min(...o)).toBeGreaterThan(Math.max(...ords[i - 1]!))
    expect(whole.units.map((u) => textOf(u.content))).toEqual(
      listed.flatMap((n) => DOCS[n]!.flat().map(([, ...l]) => l.map(printedOf).join(' '))),
    )
  }, 60_000)
  test('a unit both hold is told once, and stands on both their pages', async () => {
    const twice = ['figure', 'paper']
    const whole = await prepared(twice, twice)
    holdsTheFirst(whole, await alone(twice, twice))
    const shared = whole.units.filter((u) => textOf(u.content).startsWith('Every scale was set'))
    expect(shared).toHaveLength(1)
    const on = whole.parts.map((p) => p!.flows.flat().some((m) => m.text === shared[0]!.id))
    expect(on).toEqual([true, true])
  }, 60_000)
  test('a title of both at another level: its unit has the first’s, and the head states each later place’s own', async () => {
    const levels = ['cut', 'deeper', 'deepest']
    const whole = await prepared(levels, levels)
    holdsTheFirst(whole, await alone(levels, levels))
    expect(whole.units.filter((u) => u.kind === 'heading').map((u) => u.depth)).toEqual([1])
    const places = whole.head.outline!.map(([ord, page]) => [ord, page])
    expect(places.map(([, page]) => page)).toEqual([1, 2, 3])
    expect(whole.head.depths).toEqual([
      [places[1]![0], 2],
      [places[2]![0], 2],
    ])
  }, 60_000)
  test('what the reference in a title prints is told for the titles of both', async () => {
    const both = ['proof', 'remarks']
    const whole = await prepared(both, both)
    holdsTheFirst(whole, await alone(both, both))
    const [first, later] = whole.head.outline!.map(([ord]) => ord)
    expect(whole.head.texts).toEqual([
      [first, [['0', 'Theorem 1']]],
      [later, [['0', 'Lemma 4']]],
    ])
  }, 60_000)
})

describe('the first document alone is told, as it is today', () => {
  /** nothing of a later document is told: every object is the first's own, in order, byte for byte */
  const onlyTheFirst = async (listed: string[], shown: string[], o: Run = {}) => {
    const [whole, first] = [await prepared(listed, shown, o), await alone(listed, shown)]
    expect(first.end).toMatchObject({ ok: true })
    expect(whole.end).toMatchObject({ ok: true })
    expect(whole.told).toEqual(first.told)
    return whole
  }
  const refusal = { refused: 'compile', why: 'TeX refused it', ms: {} }
  test.each<[string, string[], string[], string[]]>([
    [
      'a later document has more pages than are left',
      ['paper', 'supplement'],
      ['paper', 'cut'],
      ['paper', 'supplement'],
    ],
    [
      'together they have fewer pages than arXiv’s PDF',
      ['paper', 'short'],
      ['paper', 'short', 'stub'],
      ['paper', 'short'],
    ],
    ['arXiv’s page is not the later document’s', ['paper', 'stub'], ['paper', 'short'], ['paper', 'stub']],
    [
      'one between them is not in arXiv’s PDF, the last is',
      ['paper', 'stub', 'short'],
      ['paper', 'short'],
      ['paper', 'stub'],
    ],
    [
      'one between them shares the last’s heading and no more, and takes its page',
      ['paper', 'headed', 'lone'],
      ['paper', 'lone'],
      ['paper', 'headed', 'lone'],
    ],
    [
      'the second is in place and the third is not: the second is not told either',
      ['paper', 'short', 'stub'],
      ['paper', 'short', 'other'],
      ['paper', 'short', 'stub'],
    ],
    ['the first has ink past its own pages', ['apart', 'short'], ['paper', 'short', 'apart'], ['apart']],
    ['one sentence of both says two things', ['figure', 'plate'], ['figure', 'plate'], ['figure', 'plate']],
  ])(
    '%s',
    async (_, listed, shown, compiled) => {
      const whole = await onlyTheFirst(listed, shown)
      expect(whole.compiled).toEqual(compiled)
      expect(whole.notes).toEqual([{ refused: expect.any(String) }])
    },
    60_000,
  )
  test('the first is all of arXiv’s pages: no other is compiled', async () => {
    const whole = await onlyTheFirst(['paper', 'short'], ['paper'])
    expect([whole.compiled, whole.notes, whole.spared]).toEqual([['paper'], [], []])
  }, 60_000)
  test('the host keeps nothing: no other is compiled', async () => {
    const both = ['paper', 'short']
    const whole = await onlyTheFirst(both, both, { keepsNone: true })
    expect([whole.compiled, whole.notes]).toEqual([['paper'], []])
  }, 60_000)
  test('no page of the first can be wrapped: its head alone is kept, and no other is compiled', async () => {
    const both = ['paper', 'short']
    const whole = await prepared(both, both, { unwrapped: true })
    expect(whole.end).toMatchObject({ ok: true })
    expect([whole.head.addOn, whole.compiled, whole.notes]).toEqual([null, ['paper'], [{ refused: 'cannot-typeset' }]])
    expect(whole.spared).toEqual(whole.told.slice(-1))
  }, 60_000)
  test('a list that cannot be written again: the first’s end is kept before it is read, and it is not read where the first is all', async () => {
    const both = ['paper', 'short']
    const list = deep(both)
    const spared: string[] = []
    let keptAtRead = 0
    const parse = JSON.parse
    const reads = vi.spyOn(JSON, 'parse').mockImplementation((text, ...o) => {
      if (text === list) keptAtRead = spared.length
      return parse(text, ...o)
    })
    try {
      const whole = await prepared(both, both, { list, spared })
      expect(keptAtRead).toBe(2)
      expect([whole.compiled, whole.notes]).toEqual([['paper'], []])
      expect(whole.spared).toEqual(whole.told.slice(-2))
      expect(whole.told).toEqual((await alone(both, both)).told)
      expect((await onlyTheFirst(both, ['paper'], { list })).spared).toEqual([])
    } finally {
      reads.mockRestore()
    }
  }, 60_000)
  test('TeX refuses a later document, or the host’s bound on one compile stops it', async () => {
    const both = ['paper', 'short']
    const refused = await onlyTheFirst(both, both, { fails: { short: () => refusal } })
    expect(refused.notes).toEqual([{ refused: 'cannot-typeset' }])
    const limit = () => new HostFailure({ why: 'limit', limit: 'wall' }, 'the host’s wall limit stopped the compile')
    const stopped = await onlyTheFirst(both, both, { fails: { short: limit } })
    expect(stopped.notes).toEqual([{ refused: 'limit' }])
  }, 60_000)
})

describe('the end the first has by itself is the host’s to keep, before a later document is compiled', () => {
  const both = ['paper', 'short']
  test('its add-on and its head, as they are where it is alone', async () => {
    const before: string[] = []
    const spared: string[] = []
    const [whole, first] = [
      await prepared(both, both, { spared, asked: (main) => void (main === 'short' && before.push(...spared)) }),
      await alone(both, both),
    ]
    expect(before).toEqual(first.told.slice(-2))
    expect(whole.spared).toEqual(before)
    expect(before.map((t) => t.split(' ')[0])).toEqual(['addon', 'head'])
  }, 60_000)
  test('all that is left of the bundle is shown to the host once, before any of it is handed out, and only where the later ones are told', async () => {
    const shown: string[][][] = []
    const rest: Run['rest'] = (...x) => void shown.push(x)
    const whole = await prepared(both, both, { rest })
    const own = (await alone(both, both)).told.length - 2
    expect(shown).toEqual([[whole.told.slice(own), whole.told.slice(0, own)]])
    expect(whole.told.length).toBe(own + 4)
    await prepared(['paper', 'stub'], both, { rest })
    await prepared(both, ['paper'], { rest })
    expect(shown).toHaveLength(1)
  }, 60_000)
  test('the host cannot take so much: the prepare ends there as the host’s own fault does, nothing of a later document handed out', async () => {
    const past = new Error('past what the host takes')
    const spared: string[] = []
    let handed: string[] = []
    const rest: Run['rest'] = (_, so) => {
      handed = so
      throw past
    }
    await expect(prepared(both, both, { spared, rest })).rejects.toBe(past)
    expect([...handed, ...spared]).toEqual((await alone(both, both)).told)
  }, 60_000)
  test('the host cannot keep it: the prepare ends as the host’s own fault does', async () => {
    const gone = new Error('the host has gone')
    const spared = {
      push: () => {
        throw gone
      },
    } as unknown as string[]
    await expect(prepared(both, both, { spared })).rejects.toBe(gone)
  }, 60_000)
})

describe('a later document’s failure that is not its own ends the prepare as the first’s does', () => {
  const both = ['paper', 'short']
  test.each([
    [
      'the run cancelled',
      new HostFailure({ why: 'threw' }, 'cancelled', { cause: new DOMException('cancelled', 'AbortError') }),
    ],
    [
      'TeX ended by a signal',
      new HostFailure({ why: 'signal', signal: 'SIGKILL' }, 'the compile was ended by SIGKILL'),
    ],
    ['no TeX ran', new HostFailure({ why: 'no-tex' }, 'the compile ran no TeX')],
    ['a fault of our own', new TypeError('a fault')],
  ])(
    '%s: thrown as it came',
    async (_, failure) => {
      await expect(prepared(both, both, { fails: { short: () => failure } })).rejects.toBe(failure)
    },
    60_000,
  )
  test('a failed allocation: too large, as it is in the first', async () => {
    const memory = () => new RangeError('Array buffer allocation failed')
    for (const which of both)
      expect((await prepared(both, both, { fails: { [which]: memory } })).end).toEqual({
        ok: false,
        why: 'too-large',
        detail: expect.any(String),
      })
  }, 60_000)
})

describe('what is held while a later document is compiled', () => {
  test('of the first, neither our compile’s PDF nor a glyph of its pages', async () => {
    const held: Record<string, WeakRef<object>> = {}
    let reached: string[] | null = null
    const real = vi.mocked(instrumentOf)
    const both = ['paper', 'short']
    await prepared(both, both, {
      asked: async (main) => {
        if (main !== 'short') {
          const made = real.getMockImplementation()!
          real.mockImplementation(async (given) => {
            const r = await made(given)
            if (!held.glyph) {
              held.pdf = new WeakRef(given.finalPdf)
              held.glyph = new WeakRef(r.instrument.ink.pages[0]!.glyphs[0]!)
              held.owners = new WeakRef(r.instrument.glyphs[0]!)
            }
            return r
          })
          return
        }
        // (a turn of the event loop, so that the job that made the references has ended)
        for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0))
        // (the spies keep what each was called with)
        vi.mocked(markedOfPaper).mockClear()
        real.mockClear()
        gc()
        reached = Object.keys(held).filter((k) => held[k]!.deref() !== undefined)
      },
    })
    expect(Object.keys(held)).toEqual(['pdf', 'glyph', 'owners'])
    expect(reached).toEqual([])
  }, 60_000)
})
