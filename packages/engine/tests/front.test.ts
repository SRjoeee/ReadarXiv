// The prepare's one entry (src/prepare.ts `prepare`) and its front half (src/front.ts): what arXiv's PDF says read once; a paper
// past the page bound refused as its page count is read; the tree decided once, before anything is compiled; the source's units
// handed out before any compile of the marks, as the bundle states them; a stored instrument taken only for the original it was
// made with, its plan handing instrumentOf every option the marked compile gave and the .bbl it was opened with; the frames: what
// the front half is handed and makes beside the instrument is let go before the back half begins; and the back half given the
// front half's own classesOf. The marked compile and instrumentOf are spies here: no TeX runs. Every paper and PDF is made here.
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { deflateSync, inflateSync } from 'node:zlib'
import * as PL from '@cantoo/pdf-lib'
import { BOUNDS, read, type Unit, unitId } from '@readarxiv/format'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, test, vi } from 'vitest'
import type { PreparePdfJs } from '../src/compiled.ts'
import {
  type FrontHalf,
  type FrontInput,
  originalFactsOf,
  prepareFront,
  sourceUnitsOf,
  treeOf,
  unitsObjects,
} from '../src/front.ts'
import { classesOf, instrumentOf } from '../src/instrument/instrument.ts'
import { madeBibliography, markedOfPaper } from '../src/compile/paper.ts'
import { openPaper } from '../src/compile/live.ts'
import { type Instrument, ownersOf, ROLE } from '../src/instrument.ts'
import { type OriginalFacts, PrepareRefusal, type StoredInstrument } from '../src/plan.ts'
import { type PrepareHost, prepare } from '../src/prepare.ts'
import { readPdf } from '../src/read.ts'
import type { Doc } from '../src/doc.ts'
import { docOf } from './helpers/doc.ts'

const deflate = (b: Uint8Array) => new Uint8Array(deflateSync(b))
const OPTIONS = vi.hoisted(() => ({
  engine: 'pdflatex',
  texts: new Map([['\\hlg', 'All good.']]),
  inkless: new Set(['\\noink']),
  lineskip: [1, 0],
  decorated: [['\\hlg', 'All good.']],
  switches: {},
}))
/** the .bbl the bibliography's spy makes: every byte value, a length that leaves base64 a pad */
const BBL = vi.hoisted(() => ({ path: 'main.bbl', bytes: Uint8Array.from({ length: 257 }, (_, i) => i % 256) }))
vi.mock('../src/compile/paper.ts', async (real) => {
  const m = await real<typeof import('../src/compile/paper.ts')>()
  return {
    ...m,
    // (a paper whose .bbl TeX must make: the job's, made by the spy)
    bibliographyKept: vi.fn(() => null),
    madeBibliography: vi.fn(async (paper: unknown) => ({ paper, made: BBL, ms: 1 })),
    markedOfPaper: vi.fn(async () => ({
      pdf: new Uint8Array([1]),
      log: 'the marked log',
      options: structuredClone(OPTIONS),
      ms: { probe: 0, compile: 0 },
      base: { pdf: new Uint8Array([37, 80, 68, 70]), log: '' },
      probeLog: 'the probe log',
    })),
  }
})
vi.mock('../src/instrument/instrument.ts', async (real) => {
  const m = await real<typeof import('../src/instrument/instrument.ts')>()
  return { ...m, instrumentOf: vi.fn(async () => ({ instrument: { ink: { pages: [{}] } }, today: null })) }
})

/** what locate is given by the back half (its options), each call's, read as it passes */
const located = vi.hoisted(() => ({ options: [] as Record<string, unknown>[] }))
vi.mock('../src/locate/locate.ts', async (real) => {
  const m = await real<typeof import('../src/locate/locate.ts')>()
  return {
    ...m,
    locate: (...args: Parameters<typeof m.locate>) => {
      located.options.push(args[3] as unknown as Record<string, unknown>)
      return m.locate(...args)
    },
  }
})

const enc = new TextEncoder()
const files = (o: Record<string, string>) => new Map(Object.entries(o).map(([k, v]) => [k, enc.encode(v)]))
const PAPER =
  '\\documentclass{article}\n\\begin{document}\n\\section{Introduction}\nThe first paragraph has a few words in it.\n\n' +
  'The second paragraph has a footnote.\\footnote{A note.}\n\\end{document}\n'
const pdfjs = { getDocument, OPS } as unknown as PreparePdfJs
const BANNER = 'This is pdfTeX, Version 3.141592653-2.6-1.40.26 (TeX Live 2024) kpathsea version 6.4.0'
const DAY = Date.UTC(2026, 0, 2, 3, 4, 5) / 1000

/** a PDF of `pages` pages, made on DAY, its Info dictionary naming pdfTeX's banner where `banner` */
async function pdfOf(pages: number, banner: string | null): Promise<Uint8Array> {
  const doc = await PL.PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage([612, 792])
  doc.setCreationDate(new Date(DAY * 1000))
  // (the Info dictionary setCreationDate made, its custom key as pdfTeX writes it)
  const info = doc.context.trailerInfo.Info
  if (banner && info)
    doc.context.lookup(info, PL.PDFDict).set(PL.PDFName.of('PTEX.Fullbanner'), PL.PDFString.of(banner))
  return doc.save({ useObjectStreams: false })
}

describe("what arXiv's PDF says, read once", () => {
  test('its page count, its day and the TeX Live year its banner names; a PDF that names none, no year', async () => {
    expect(await originalFactsOf(await pdfOf(2, BANNER), { pdfjs, documentOptions: {} })).toEqual({
      pages: 2,
      day: DAY,
      banner: '2024',
    })
    expect((await originalFactsOf(await pdfOf(1, null), { pdfjs, documentOptions: {} })).banner).toBe(null)
  })
})

describe('the tree, once', () => {
  const served = ['2023', '2025']
  const readme = (v: unknown) =>
    files({
      'main.tex': PAPER,
      '00README.json': JSON.stringify({ sources: [{ filename: 'main.tex', usage: 'toplevel' }], texlive_version: v }),
    })
  test("the paper's own declaration where it is served; else the banner's year where the paper declares none; else the default", () => {
    expect(treeOf({ files: readme(2023), banner: '2025', served, fallback: '2025' })).toEqual({
      tree: '2023',
      why: 'readme',
      declared: '2023',
    })
    expect(treeOf({ files: files({ 'main.tex': PAPER }), banner: '2023', served, fallback: '2025' })).toEqual({
      tree: '2023',
      why: 'banner',
      declared: null,
    })
    expect(treeOf({ files: files({ 'main.tex': PAPER }), banner: null, served, fallback: '2025' })).toEqual({
      tree: '2025',
      why: 'default',
      declared: null,
    })
    // (a declared year no host serves is not overridden by the banner: the default stands for it; a banner of a tree no host
    // serves names none)
    expect(treeOf({ files: readme(2020), banner: '2023', served, fallback: '2025' })).toEqual({
      tree: '2025',
      why: 'default',
      declared: '2020',
    })
    expect(treeOf({ files: files({ 'main.tex': PAPER }), banner: '2021', served, fallback: '2025' }).tree).toBe('2025')
  })
})

describe("the source's units, before any compile", () => {
  test("each unit once, its id format's unitId of its kind and content, in Units objects format reads", () => {
    const units = sourceUnitsOf(openPaper(files({ 'main.tex': PAPER })))
    expect(units.map((u) => u.kind)).toEqual(expect.arrayContaining(['heading', 'para', 'footnote']))
    expect(new Set(units.map((u) => u.id)).size).toBe(units.length)
    const objects = unitsObjects(units)
    expect(objects).toHaveLength(1)
    expect(read('units', objects[0] as Uint8Array).units).toEqual(units)
  })
  test('a unit lit by sentence says so, as the bundle states it: running text, never a heading', () => {
    const units = sourceUnitsOf(openPaper(files({ 'main.tex': PAPER })))
    const by = (kind: string) => units.filter((u) => u.kind === kind).map((u) => u.sentences)
    expect(by('para')).toEqual([true, true])
    expect(by('footnote')).toEqual([true])
    expect(by('heading')).toEqual([undefined])
  })
  test("an element's kind as the bundle's units state it: a tie a space, a forced break a break", () => {
    const tex =
      '\\documentclass{article}\n\\begin{document}\nSee Section~2 for the rest.\\\\\nAnd a second line here.\n\\end{document}\n'
    const [para] = sourceUnitsOf(openPaper(files({ 'main.tex': tex }))).filter((u) => u.kind === 'para')
    const kinds = (para?.content ?? []).flatMap((p) => (p.t === 'el' ? [[p.src, p.kind]] : []))
    expect(kinds).toEqual(
      expect.arrayContaining([
        ['~', 'space'],
        [expect.stringMatching(/^\\\\/), 'break'],
      ]),
    )
  })
  test("a paper's row-ending macro inside a grid cell: its element a break and its class a forced break's, as `\\\\` beside it", () => {
    // (\br's body ends a row, rowEndsOf's; inside the \makecell the cell holds it ends a line of the box: the forced break of
    // the cell's text, §18.75. Its class the one `\\` has (no ink), not a paper macro's)
    const tex =
      '\\documentclass{article}\n\\usepackage{makecell}\n\\newcommand{\\br}{\\\\}\n\\begin{document}\nSome prose words here.\n\n\\begin{tabular}{c|c}\n\\makecell{Error rate \\br on test set} & \\makecell{Error rate \\\\ on test set} \\\\\n1.5 & 2.5\n\\end{tabular}\n\\end{document}\n'
    const paper = openPaper(files({ 'main.tex': tex }))
    const flat = (c: readonly Unit['content'][number][]): Unit['content'][number][] =>
      c.flatMap((p) => (p.t === 'span' ? flat(p.content) : [p]))
    const kinds = sourceUnitsOf(paper)
      .filter((u) => u.kind === 'cell')
      .map((u) => flat(u.content).flatMap((p) => (p.t === 'el' ? [[p.src, p.kind]] : [])))
    expect(kinds).toEqual([[['\\br', 'break']], [['\\\\', 'break']]])
    const facts = (paper.units as { kind: string; pieces: { t: string; src?: string }[] }[])
      .filter((u) => u.kind === 'cell')
      .map((u) => {
        const k = u.pieces.findIndex((p) => p.t === 'ph')
        const c = new Map(classesOf(u.pieces as never)).get(String(k)) as { cls: string; brk?: true; unknown?: true }
        return { cls: c.cls, brk: !!c.brk, unknown: !!c.unknown }
      })
    expect(facts).toEqual([
      { cls: 'space', brk: true, unknown: false },
      { cls: 'space', brk: true, unknown: false },
    ])
  })
  test("an ink unit's pieces, made of a unit's content (locate/ink.ts flatOf: an element's kind on it), read as forced breaks by their kind", () => {
    // (an ink unit that echoes a heading broken by `\\` or by a paper's row-ending macro, a contents line or a running head:
    // its pieces are the unit's content flattened, each element's kind its own, the statement the instrument read)
    const flat = [
      { t: 'text', s: 'A heading' },
      { t: 'ph', src: '\\\\', kind: 'break' },
      { t: 'text', s: 'on two lines' },
      { t: 'ph', src: '\\br', kind: 'break' },
      { t: 'text', s: 'or three' },
    ]
    const got = new Map(classesOf(flat as never)) as Map<string, { cls: string; brk?: true }>
    expect([got.get('1'), got.get('3')].map((c) => ({ cls: c?.cls, brk: !!c?.brk }))).toEqual([
      { cls: 'space', brk: true },
      { cls: 'space', brk: true },
    ])
  })
  test('cut into windows under the Units bound, every unit once and in order', () => {
    const big = (i: number): Unit => ({
      id: i.toString(16).padStart(64, '0'),
      kind: 'para',
      content: [{ t: 'text', s: 'x'.repeat(100_000) }],
    })
    const units = Array.from({ length: 9 }, (_, i) => big(i))
    const objects = unitsObjects(units)
    expect(objects.length).toBeGreaterThan(1)
    for (const o of objects) expect(o.byteLength).toBeLessThanOrEqual(BOUNDS.units.bytes)
    expect(objects.flatMap((o) => read('units', o).units)).toEqual(units)
  })
})

describe('a stored instrument is taken only for the original it was made with, and makes the same instrument', () => {
  const ORIGINAL: OriginalFacts = { pages: 1, day: 1_700_000_000, banner: '2025' }
  async function run(stored: StoredInstrument | null, original = ORIGINAL) {
    let compiles = 0
    const notes: [string, unknown][] = []
    const marked = vi.mocked(markedOfPaper).mock.calls.length
    const input: FrontInput = {
      files: files({
        'main.tex':
          '\\documentclass{article}\n\\begin{document}\nA paragraph with \\hlg{All good.} in it.\n\\end{document}\n',
      }),
      tree: '2025',
      original,
      stored,
      compile: async () => {
        compiles++
        return { ok: false }
      },
      units: async () => {},
      stage: () => {},
      note: (n, d) => notes.push([n, d]),
      engines: ['pdflatex'],
      pdfjs,
      documentOptions: {},
      deflate,
    }
    const r = await prepareFront(input)
    const given = vi.mocked(instrumentOf).mock.calls.at(-1)?.[0] as Parameters<typeof instrumentOf>[0] & {
      options: NonNullable<Parameters<typeof instrumentOf>[0]['options']>
      paper: ReturnType<typeof openPaper>
    }
    return { r, compiles, marked: vi.mocked(markedOfPaper).mock.calls.length - marked, notes, given }
  }
  test('texts, inkless, lineskip and decorated come back from the plan as the marked compile gave them, Maps and Sets as such, with no compile', async () => {
    const fresh = await run(null)
    if (!fresh.r.ok || !fresh.r.made) throw new Error('the fresh run kept no plan')
    const plan = JSON.parse(new TextDecoder().decode(fresh.r.made.plan)) as Record<string, unknown>
    expect(Object.keys(plan).sort()).toEqual([
      'bbl',
      'decorated',
      'facts',
      'front',
      'inkless',
      'lineskip',
      'texts',
      'v',
    ])
    expect(plan.facts).toEqual(ORIGINAL)
    expect(new TextDecoder().decode(fresh.r.made.log)).toBe('the marked log')
    const retry = await run(fresh.r.made)
    expect([retry.compiles, retry.marked]).toEqual([0, 0])
    expect(retry.r.ok && retry.r.made).toBe(null)
    for (const k of ['texts', 'inkless', 'lineskip', 'decorated'] as const)
      expect(retry.given.options[k], k).toStrictEqual(fresh.given.options[k])
    expect(retry.given.options.texts).toStrictEqual(OPTIONS.texts)
  })
  test("the mark probe's log handed to instrumentOf (`probeLog`, which its readers of the probe's log take): the compile's, and the stored one's when the instrument is made again from the stored objects", async () => {
    const fresh = await run(null)
    expect((fresh.given as { probeLog?: unknown }).probeLog).toBe('the probe log')
    if (!fresh.r.ok || !fresh.r.made) throw new Error('the fresh run kept no plan')
    const retry = await run(fresh.r.made)
    expect([retry.compiles, retry.marked]).toEqual([0, 0])
    expect((retry.given as { probeLog?: unknown }).probeLog).toBe('the probe log')
  })
  test('.bbl kept as the plan has always stored it (base64, padded), and the paper opened again with it on a retry', async () => {
    const fresh = await run(null)
    if (!fresh.r.ok || !fresh.r.made) throw new Error('the fresh run kept no plan')
    const plan = JSON.parse(new TextDecoder().decode(fresh.r.made.plan)) as { bbl: { path: string; bytes: string } }
    expect(plan.bbl).toEqual({ path: BBL.path, bytes: Buffer.from(BBL.bytes).toString('base64') })
    const retry = await run(fresh.r.made)
    expect(retry.given.paper.fsys.read(BBL.path)).toEqual(BBL.bytes)
  })
  test('another page count, another day or an unreadable plan: compiled anew, and said so', async () => {
    const fresh = await run(null)
    if (!fresh.r.ok || !fresh.r.made) throw new Error('the fresh run kept no plan')
    for (const original of [
      { ...ORIGINAL, pages: 2 },
      { ...ORIGINAL, day: (ORIGINAL.day ?? 0) + 86_400 },
    ]) {
      const again = await run(fresh.r.made, original)
      expect(again.marked).toBe(1)
      expect(again.notes).toContainEqual(['front', { stored: 'made with another original: compiled anew' }])
    }
    const unreadable = await run({ ...fresh.r.made, plan: enc.encode('{"front":"today","v":1}') })
    expect(unreadable.marked).toBe(1)
    expect(unreadable.notes).toContainEqual(['front', { stored: 'unreadable: compiled anew' }])
  })
})

describe("our compile's PDF is counted itself, whatever its log says", () => {
  const run = async (pages: number, original: number, more: Record<string, string> = {}) => {
    vi.mocked(instrumentOf).mockResolvedValueOnce({
      instrument: { ink: { pages: Array.from({ length: pages }, () => ({})) } },
      today: null,
    } as never)
    const r = await prepareFront({
      files: files({
        'main.tex': '\\documentclass{article}\n\\begin{document}\nA paragraph.\n\\end{document}\n',
        ...more,
      }),
      tree: '2025',
      original: { pages: original, day: null, banner: '2025' },
      stored: null,
      compile: async () => ({ ok: false }),
      units: async () => {},
      stage: () => {},
      note: () => {},
      engines: ['pdflatex'],
      pdfjs,
      documentOptions: {},
      deflate,
    })
    return r.ok ? null : [r.why, r.detail]
  }
  test("a page fewer or more than arXiv's is refused", async () => {
    expect(await run(3, 3)).toBeNull()
    expect(await run(2, 3)).toEqual(['cannot-typeset', "our compile's PDF has 2 pages, arXiv's 3"])
    expect(await run(4, 3)).toEqual(['cannot-typeset', "our compile's PDF has 4 pages, arXiv's 3"])
  })
  test("a package of several documents has ours among arXiv's pages, never past them", async () => {
    const two = {
      '00README.json': JSON.stringify({
        sources: [
          { usage: 'toplevel', filename: 'main.tex' },
          { usage: 'toplevel', filename: 'supplement.tex' },
        ],
      }),
      'supplement.tex': '\\documentclass{article}\n\\begin{document}\nMore.\n\\end{document}\n',
    }
    expect(await run(2, 3, two)).toBeNull()
    expect(await run(4, 3, two)).toEqual(['cannot-typeset', "our compile's PDF has 4 pages, arXiv's 3"])
  })
})

describe('the prepare: the tree before any compile, refusals as reasons, and the frames', () => {
  setFlagsFromString('--expose_gc')
  const gc = runInNewContext('gc') as () => void
  const SIZE = 8 * 2 ** 20
  /** a host that compiles nothing, `stage` and `note` its own */
  const host = (o: Partial<PrepareHost> = {}): PrepareHost => ({
    paper: { id: '2612.99990', version: 1 },
    made: 'test',
    tree: { year: '2025', served: ['2023', '2025'], fallback: '2025' },
    engines: ['pdflatex'],
    pdfjs,
    documentOptions: {},
    PL: PL as never,
    deflate,
    inflate: (b) => b,
    compile: async () => {
      throw new Error('no compile')
    },
    stage: () => {},
    units: async () => {},
    instrument: async () => {},
    object: async () => {},
    note: () => {},
    now: () => performance.now(),
    ...o,
  })
  const never: FrontHalf = async () => {
    throw new Error('the front half ran')
  }
  test("the compile the front half is given is the host's, passed through: each request as it was, each answer as it came, the files handed once before the first", async () => {
    const A = await pdfOf(1, null)
    const seen: unknown[] = []
    const asks = [
      { main: 'main.tex', engine: 'pdflatex', rerun: false, bibtex: null, overrides: new Map() },
      { main: 'main.tex', engine: 'pdflatex', rerun: true, bibtex: true, overrides: new Map() },
    ]
    const answers = asks.map((_, i) => ({ ok: i === 1, log: `answer ${i}` }))
    const front: FrontHalf = async (input) => {
      for (const q of asks) seen.push(['answer', await input.compile(q)])
      return { ok: false, why: 'cannot-typeset', detail: 'measured' }
    }
    const end = await prepare(
      () => ({ files: files({ 'main.tex': PAPER }), original: A, stored: null }),
      host({
        handFiles: async () => {
          seen.push('files')
        },
        compile: async (q) => {
          seen.push(['ask', q])
          return answers[asks.indexOf(q)] ?? { ok: false }
        },
      }),
      front,
    )
    expect(end).toEqual({ ok: false, why: 'cannot-typeset', detail: 'measured' })
    expect(seen).toHaveLength(5)
    expect(seen[0]).toBe('files')
    for (const [i, q] of asks.entries()) {
      expect((seen[1 + 2 * i] as unknown[])[1]).toBe(q)
      expect((seen[2 + 2 * i] as unknown[])[1]).toBe(answers[i])
    }
  })
  test("the host's bound on a compile's files reaches the front half, and the marked compile with it (Q1's carried files); none given, none", async () => {
    const A = await pdfOf(1, null)
    const bound = { count: 256, bytes: 8 * 2 ** 20 }
    const seen: unknown[] = []
    const front: FrontHalf = async (input) => {
      seen.push(input.filesBound)
      return { ok: false, why: 'cannot-typeset', detail: 'measured' }
    }
    const take = () => ({ files: files({ 'main.tex': PAPER }), original: A, stored: null })
    await prepare(take, host({ filesBound: bound }), front)
    await prepare(take, host(), front)
    expect(seen).toEqual([bound, null])
    const calls = vi.mocked(markedOfPaper).mock.calls.length
    const r = await prepareFront({
      files: files({ 'main.tex': PAPER }),
      tree: '2025',
      original: { pages: 1, day: DAY, banner: '2025' },
      stored: null,
      compile: async () => ({ ok: false }),
      units: async () => {},
      stage: () => {},
      note: () => {},
      engines: ['pdflatex'],
      pdfjs,
      documentOptions: {},
      deflate,
      filesBound: bound,
    })
    expect(r.ok).toBe(true)
    expect(vi.mocked(markedOfPaper).mock.calls.length).toBe(calls + 1)
    expect(vi.mocked(markedOfPaper).mock.calls.at(-1)?.[1]).toMatchObject({ converge: true, filesBound: bound })
  })
  test("option (i): the files the bibliography's pass wrote are carried into the marked compile's pass 1", async () => {
    const wrote = new Map([['main.aux', enc.encode('\\relax \n\\citation{a}\n')]])
    vi.mocked(madeBibliography).mockImplementationOnce(async (paper) => ({ paper, made: BBL, files: wrote, ms: 1 }))
    const r = await prepareFront({
      files: files({ 'main.tex': PAPER }),
      tree: '2025',
      original: { pages: 1, day: DAY, banner: '2025' },
      stored: null,
      compile: async () => ({ ok: false }),
      units: async () => {},
      stage: () => {},
      note: () => {},
      engines: ['pdflatex'],
      pdfjs,
      documentOptions: {},
      deflate,
    })
    expect(r.ok).toBe(true)
    expect(vi.mocked(markedOfPaper).mock.calls.at(-1)?.[1]).toMatchObject({ carried: wrote })
  })
  test("Q2: a reduced marked compile's instrument says so in its `made`; one not reduced says nothing", async () => {
    const input = (): FrontInput => ({
      files: files({ 'main.tex': PAPER }),
      tree: '2025',
      original: { pages: 1, day: DAY, banner: '2025' },
      stored: null,
      compile: async () => ({ ok: false }),
      units: async () => {},
      stage: () => {},
      note: () => {},
      engines: ['pdflatex'],
      pdfjs,
      documentOptions: {},
      deflate,
    })
    const plain = await prepareFront(input())
    expect(plain.ok && plain.instrument.made?.reduced).toBeFalsy()
    vi.mocked(markedOfPaper).mockResolvedValueOnce({
      pdf: new Uint8Array([1]),
      log: 'the marked log',
      options: structuredClone(OPTIONS) as never,
      ms: { probe: 0, compile: 0 },
      base: { pdf: new Uint8Array([37, 80, 68, 70]), log: '' },
      probeLog: 'the probe log',
      guard: { extra: 0, unmarked: [], names: true, failed: [], reduced: true },
    })
    const r = await prepareFront(input())
    expect(r.ok && r.instrument.made.reduced).toBe(true)
  })
  test("a paper of another tree is answered with it before the front half runs; the source's own refusal and an unreadable A are reasons", async () => {
    const A = await pdfOf(1, null)
    const notes: [string, unknown][] = []
    const other = host({
      tree: { year: '2023', served: ['2023', '2025'], fallback: '2025' },
      note: (n, d) => notes.push([n, d]),
    })
    expect(
      await prepare(() => ({ files: files({ 'main.tex': PAPER }), original: A, stored: null }), other, never),
    ).toEqual({ wrongTree: '2025' })
    expect(notes).toEqual([['tree', { tree: '2025', why: 'default', declared: null }]])
    expect(await prepare(() => ({ why: 'no-source', detail: 'a PDF for its source' }), host(), never)).toEqual({
      ok: false,
      why: 'no-source',
      detail: 'a PDF for its source',
    })
    const corrupt = await prepare(
      () => ({ files: files({ 'main.tex': PAPER }), original: enc.encode('not a PDF'), stored: null }),
      host(),
      never,
    )
    expect(corrupt).toMatchObject({ ok: false, why: 'corrupt' })
  })
  /** a prepare of PAPER (one page, the default tree's) with the package's own front half, the marked compile answering `marked` */
  const refusedWith = async (marked: Awaited<ReturnType<typeof markedOfPaper>>, o: Partial<PrepareHost> = {}) => {
    vi.mocked(markedOfPaper).mockResolvedValueOnce(marked)
    const A = await pdfOf(1, null)
    return prepare(() => ({ files: files({ 'main.tex': PAPER }), original: A, stored: null }), host(o))
  }
  const FAILED = { ran: false, short: false, limit: null, tree: '2025' }
  const TEXS = "the paper's own source (article) does not run through on TeX Live 2025: ! Undefined control sequence."
  test("TeX's refusal of the paper's own source names the other served tree (`handover`), the verdict not in the end", async () => {
    expect(await refusedWith({ refused: 'compile', why: TEXS, own: FAILED, ms: {} })).toEqual({
      ok: false,
      why: 'cannot-typeset',
      detail: `the marked compile: compile: ${TEXS}`,
      handover: '2023',
    })
    // (it ran through with another page count than arXiv's: fewer, or more where the base page is asked)
    for (const own of [
      { ...FAILED, ran: true, short: true },
      { ...FAILED, ran: true, long: true as const },
    ])
      expect(await refusedWith({ refused: 'compile', why: 'pages', own, ms: {} })).toMatchObject({ handover: '2023' })
    // (the front half's own refusal says the verdict, which the prepare reads and does not hand on)
    vi.mocked(markedOfPaper).mockResolvedValueOnce({ refused: 'compile', why: TEXS, own: FAILED, ms: {} })
    const front = await prepareFront({
      files: files({ 'main.tex': PAPER }),
      tree: '2025',
      original: { pages: 1, day: DAY, banner: null },
      stored: null,
      compile: async () => ({ ok: false }),
      units: async () => {},
      stage: () => {},
      note: () => {},
      engines: ['pdflatex'],
      pdfjs,
      documentOptions: {},
      deflate,
    })
    expect(front).toEqual({
      ok: false,
      why: 'cannot-typeset',
      detail: `the marked compile: compile: ${TEXS}`,
      own: FAILED,
    })
  })
  test("a run whose `tried` holds the tree the paper is decided on compiles on the host's tree: no wrong-tree, `tried` noted and handed to the front half", async () => {
    const A = await pdfOf(1, null)
    const take = () => ({ files: files({ 'main.tex': PAPER }), original: A, stored: null })
    const notes: [string, unknown][] = []
    const seen: unknown[] = []
    const front: FrontHalf = async (input) => {
      seen.push([input.tree, input.tried])
      return { ok: false, why: 'cannot-typeset', detail: 'measured' }
    }
    const handed = host({
      tree: { year: '2023', served: ['2023', '2025'], fallback: '2025', tried: ['2025'] },
      note: (n, d) => notes.push([n, d]),
    })
    expect(await prepare(take, handed, front)).toEqual({ ok: false, why: 'cannot-typeset', detail: 'measured' })
    expect(seen).toEqual([['2023', ['2025']]])
    expect(notes).toEqual([['tree', { tree: '2025', why: 'default', declared: null, tried: ['2025'] }]])
    // (a `tried` that does not hold it, or none: answered with the paper's tree, as before)
    for (const tried of [[], ['2024']]) {
      const other = host({ tree: { year: '2023', served: ['2023', '2025'], fallback: '2025', tried } })
      expect(await prepare(take, other, never)).toEqual({ wrongTree: '2025' })
    }
  })
  test("the hand-over's run names none: no served tree is left that TeX has not refused", async () => {
    const end = await refusedWith(
      { refused: 'compile', why: TEXS, own: { ...FAILED, tree: '2023' }, ms: {} },
      { tree: { year: '2023', served: ['2023', '2025'], fallback: '2025', tried: ['2025'] } },
    )
    expect(end).toEqual({ ok: false, why: 'cannot-typeset', detail: `the marked compile: compile: ${TEXS}` })
  })
  test('none for ours (`marks`), a limit, a refusal thrown in the prepare, a failed allocation, a refusal with no verdict, one served tree', async () => {
    const none = (end: unknown) => expect(end).not.toHaveProperty('handover')
    // (ours: the paper's own source made arXiv's pages here)
    none(await refusedWith({ refused: 'marks', why: 'ours', own: { ...FAILED, ran: true }, ms: {} }))
    // (a host's limit, said by the refusal or by its verdict)
    none(
      await refusedWith({ refused: 'compile', why: 'limit', limit: 'time', own: { ...FAILED, limit: 'time' }, ms: {} }),
    )
    none(await refusedWith({ refused: 'compile', why: 'budget', limit: 'budget', own: FAILED, ms: {} }))
    // (the unmarked original not compiled: no verdict)
    none(await refusedWith({ refused: 'compile', why: 'untold', ms: {} }))
    // (the host serves this tree alone)
    none(
      await refusedWith(
        { refused: 'compile', why: TEXS, own: FAILED, ms: {} },
        { tree: { year: '2025', served: ['2025'], fallback: '2025' } },
      ),
    )
    // (a refusal thrown past the front half's end, as the back half's `no-source` is, and a failed allocation)
    const A = await pdfOf(1, null)
    const take = () => ({ files: files({ 'main.tex': PAPER }), original: A, stored: null })
    const thrown: FrontHalf = async () => {
      throw new PrepareRefusal('no-source', 'no unit of the source is placed on any page')
    }
    expect(await prepare(take, host(), thrown)).toEqual({
      ok: false,
      why: 'no-source',
      detail: 'no unit of the source is placed on any page',
    })
    const memory: FrontHalf = async () => {
      throw new RangeError('Array buffer allocation failed')
    }
    expect(await prepare(take, host(), memory)).toEqual({ ok: false, why: 'too-large', detail: expect.any(String) })
  })
  test('a paper whose original is past the page bound is refused `too-large` as soon as its page count is read: no tree, no compile; one at the bound goes on', async () => {
    // (the bound a reader is promised: a paper of up to 10,000 pages is prepared, one past it is too large)
    const PAGES_MAX = 10_000
    /** a prepare of a paper whose original has `pages` pages: what it ends with, and what the host was told meanwhile */
    const run = async (pages: number, front: FrontHalf) => {
      const told: string[] = []
      const original = await pdfOf(pages, null)
      const end = await prepare(
        () => ({ files: files({ 'main.tex': PAPER }), original, stored: null }),
        host({
          note: (n) => told.push(`note ${n}`),
          stage: (s) => told.push(`stage ${s}`),
          handFiles: async () => {
            told.push('files handed')
          },
        }),
        front,
      )
      return { end, told }
    }
    // (past it: the paper's own reason, the size's, which every host already words; nothing decided, handed or compiled)
    const past = await run(PAGES_MAX + 1, never)
    expect(past.end).toEqual({
      ok: false,
      why: 'too-large',
      detail: `arXiv's PDF has ${PAGES_MAX + 1} pages, past ${PAGES_MAX}`,
    })
    expect(past.told).toEqual([])
    // (at it: the tree decided and the front half run, which ends here as its own refusal)
    const at = await run(PAGES_MAX, async () => ({ ok: false, why: 'cannot-typeset', detail: 'the front half ran' }))
    expect(at.end).toEqual({ ok: false, why: 'cannot-typeset', detail: 'the front half ran' })
    expect(at.told).toEqual(['note tree'])
  }, 120_000)
  /** which of the files the front half was handed and the objects it made beside the instrument are still reached as the
   *  back half begins, after a full collection; `keep` holds the named ones on purpose (the control) */
  async function reachedAtBack(keep: ReadonlySet<'files' | 'made'> = new Set()): Promise<string[]> {
    const A = await pdfOf(1, null)
    const watched: Record<'files' | 'made', WeakRef<object>[]> = { files: [], made: [] }
    const kept: unknown[] = []
    let reached: string[] | null = null
    const front: FrontHalf = async (input) => {
      await input.units([new Uint8Array(8)])
      const made = {
        'b.pdf': new Uint8Array(SIZE),
        log: new Uint8Array(8),
        'probe.log': new Uint8Array(8),
        plan: new Uint8Array(8),
        definitions: new Uint8Array(8),
      }
      watched.files = [new WeakRef(input.files), ...[...input.files.values()].map((b) => new WeakRef(b.buffer))]
      watched.made = [new WeakRef(made), new WeakRef(made['b.pdf'].buffer)]
      if (keep.has('files')) kept.push(input.files)
      if (keep.has('made')) kept.push(made)
      // (a turn of the event loop: the job that made the references ends, and with it the hold it keeps on their targets)
      await new Promise((r) => setTimeout(r, 0))
      return { ok: true, instrument: {} as Instrument, made }
    }
    const stage = (s: string) => {
      if (s !== 'laying-out') return
      gc()
      reached = (['files', 'made'] as const).filter((k) => watched[k].some((w) => w.deref() !== undefined))
    }
    // (the back half then refuses the empty instrument: what is reached as it begins is what is read)
    await prepare(
      () => ({
        files: new Map([
          ['main.tex', enc.encode(PAPER)],
          ['data.bin', new Uint8Array(SIZE)],
        ]),
        original: A,
        stored: null,
      }),
      host({ stage }),
      front,
    ).catch(() => null)
    if (reached === null) throw new Error('the back half did not begin')
    expect(kept.length).toBe(keep.size)
    return reached
  }
  test("as the back half begins, the source's files and the front half's instrument objects are let go", async () => {
    expect(await reachedAtBack()).toEqual([])
  }, 60_000)
  test('the reading tells what is held from what is let go: held on purpose, both are reached', async () => {
    expect(await reachedAtBack(new Set(['files', 'made']))).toEqual(['files', 'made'])
  }, 60_000)
  test('the instrument made anew is handed out in a run given none; a run given stored ones hands out none, even where it did not take them and TeX ran again', async () => {
    /** the instrument's objects a prepare hands the host, and its notes; the back half then refuses the spies' empty instrument */
    const run = async (original: Uint8Array, stored: StoredInstrument | null) => {
      const handed = new Map<string, Uint8Array>()
      const notes: [string, unknown][] = []
      await prepare(
        () => ({ files: files({ 'main.tex': PAPER }), original, stored }),
        host({
          instrument: async (name, bytes) => {
            handed.set(name, bytes)
          },
          note: (n, d) => notes.push([n, d]),
        }),
      ).catch(() => null)
      return { handed, notes }
    }
    const A = await pdfOf(1, null)
    const fresh = await run(A, null)
    expect([...fresh.handed.keys()]).toEqual(['b.pdf', 'log', 'probe.log', 'plan', 'definitions'])
    const made = Object.fromEntries(fresh.handed) as StoredInstrument
    // (the stored objects taken: no TeX, nothing handed out)
    const reused = await run(A, made)
    expect(reused.handed.size).toBe(0)
    expect(reused.notes.filter(([n]) => n === 'front')).toEqual([])
    // (not taken: made for another page count, or a plan that cannot be read; TeX runs again, and nothing is handed out)
    const other = await run(await pdfOf(2, null), made)
    expect(other.notes).toContainEqual(['front', { stored: 'made with another original: compiled anew' }])
    expect(other.handed.size).toBe(0)
    const unreadable = await run(A, { ...made, plan: enc.encode('{"front":"today","v":1}') })
    expect(unreadable.notes).toContainEqual(['front', { stored: 'unreadable: compiled anew' }])
    expect(unreadable.handed.size).toBe(0)
  }, 60_000)
  test("the back half is given the front half's own reading of an element's class (instrument.mjs classesOf), the host never names it", async () => {
    // (a page of three Helvetica lines, B and A alike: its first two lines one paragraph's, its third another's)
    const doc = await PL.PDFDocument.create()
    const page = doc.addPage([612, 792])
    const font = await doc.embedFont(PL.StandardFonts.Helvetica)
    page.node.setFontDictionary(PL.PDFName.of('F1'), font.ref)
    const lines = ['The first line of a unit', 'and its second line', 'Another unit stands here']
    const content = lines.map((l, i) => `BT /F1 10 Tf 72 ${700 - 14 * i} Td (${l}) Tj ET`).join('\n')
    page.node.set(PL.PDFName.of('Contents'), doc.context.register(doc.context.stream(content)))
    const A = await doc.save({ useObjectStreams: false })
    const B = (await readPdf(pdfjs, A, { options: {}, turned: true })).doc
    const text = (s: string) => [{ t: 'text' as const, s }]
    const units = [text(`${lines[0]} ${lines[1]}`), text(lines[2] ?? '')].map((c) => ({
      id: unitId('para', c),
      kind: 'para',
      content: c,
    }))
    const instrument: Instrument = {
      ink: B,
      units,
      glyphs: B.pages.map((pg) => {
        const O = ownersOf(pg.glyphs.length)
        pg.glyphs.forEach((g, j) => {
          O.unit[j] = g.n < 2 ? 0 : 1
          O.role[j] = ROLE.text
        })
        return O
      }),
      boxes: B.pages.map((pg) => ownersOf(pg.kinds.length)),
      tex: {},
      made: { compiler: 'pdflatex', tree: '2025', front: 'test' },
    }
    const front: FrontHalf = async (input) => {
      await input.units([])
      return { ok: true, instrument, made: null }
    }
    const objects: string[] = []
    located.options.length = 0
    const end = await prepare(
      () => ({ files: files({ 'main.tex': PAPER }), original: A, stored: null }),
      host({
        deflate,
        inflate: (b, limit) => new Uint8Array(inflateSync(b, { maxOutputLength: limit + 1 })),
        object: async (x) => {
          objects.push(x.kind)
        },
      }),
      front,
    )
    expect('ok' in end && end.ok).toBe(true)
    expect(objects).toContain('head')
    expect(located.options).toHaveLength(1)
    expect(located.options[0]?.classesOf).toBe(classesOf)
  }, 60_000)
})

describe('a paper in which TeX sets no text of its own is refused `no-source`', () => {
  // (a "source" that is a wrapper of the authors' own PDF: `\includegraphics[page=n]{paper.pdf}` a page and nothing else. The
  // source reader states no unit, and every body TeX shipped (its marks bs<n>, be<n>) holds nothing but a graphic it included
  // (g<n>a, g<n>b: compile/live.ts DRAFT), its page numbers in the foot: what a reader would get is the figure reading's reading
  // of pages of prose, which it cannot state (paragraphs, formulas, citations), so the paper is refused as one with no source,
  // the reader's existing `no-source` (PDF-READER §19.12))
  const WRAPPER =
    '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\noindent\\includegraphics[page=1]{paper.pdf}\n' +
    '\\end{document}\n'
  /** B of one page: its body a page of prose shown in the form TeX included between g1a and g1b, the page number TeX set under
   *  it (no body's: the foot); `body`, a line TeX set in the body after the inclusion; `marked` false, no body marked */
  const B = (body = '', marked = true) =>
    docOf([
      {
        lines: [
          { text: 'An included page of prose', form: true },
          { text: 'whose lines another program set', form: true },
          ...(body ? [{ text: body, y: 640 }] : []),
          { text: '1', x: 300, y: -30 },
        ],
        points: marked
          ? [
              ['bs1', 0],
              ['g1a', 0],
              ['g1b', 56],
              ['be1', 56 + body.length],
            ]
          : [],
      },
    ])
  const run = async (tex: string, ink: Doc) => {
    vi.mocked(instrumentOf).mockResolvedValueOnce({
      instrument: {
        ink,
        units: [],
        glyphs: ink.pages.map((pg) => ownersOf(pg.glyphs.length)),
        boxes: ink.pages.map((pg) => ownersOf(pg.kinds.length)),
        tex: {},
        made: { compiler: 'pdflatex', tree: '2025', front: 'today' },
      },
      today: null,
    } as never)
    return prepareFront({
      files: new Map([...files({ 'main.tex': tex }), ['paper.pdf', new Uint8Array([37, 80, 68, 70])]]),
      tree: '2025',
      original: { pages: 1, day: DAY, banner: '2025' },
      stored: null,
      compile: async () => ({ ok: false }),
      units: async () => {},
      stage: () => {},
      note: () => {},
      engines: ['pdflatex'],
      pdfjs,
      documentOptions: {},
      deflate,
    })
  }
  test('the source reader states no unit and TeX set no glyph in a body but the graphics it included: refused, no instrument made', async () => {
    expect(openPaper(files({ 'main.tex': WRAPPER })).units).toEqual([])
    const r = await run(WRAPPER, B())
    expect(r).toMatchObject({ ok: false, why: 'no-source' })
  })
  test('a turned page number TeX set after the body’s end, its level count the end’s: no glyph of the body, refused', async () => {
    // (a turned glyph is placed in the stream by its own box (DocTurned.box) against each point's count of boxes before it: by
    // its count of level glyphs before it, a glyph right after the body's end mark stands at the mark's own count)
    const ink = B()
    const pg = ink.pages[0]!
    pg.boxes.push(300, 30, 306, 36)
    pg.kinds.push(-4)
    for (const pt of pg.points) pt.box = 0
    pg.turned = [
      {
        u: '1',
        code: 49,
        base: 'CMR10',
        n: 9,
        k: 0,
        at: 56,
        box: 0,
        ox: 300,
        oy: 30,
        ex: 300,
        ey: 36,
        ux: 0,
        uy: 1,
        size: 10,
        ascent: 0.7,
        descent: -0.2,
        form: false,
      },
    ]
    expect(await run(WRAPPER, ink)).toMatchObject({ ok: false, why: 'no-source' })
  })
  test('a glyph TeX set in a body (a caption), a page no body is marked on, or a unit of the source: read as before', async () => {
    expect(await run(WRAPPER, B('Figure 1. A page.'))).toMatchObject({ ok: true })
    expect(await run(WRAPPER, B('', false))).toMatchObject({ ok: true })
    expect(await run(PAPER, B())).toMatchObject({ ok: true })
  })
})

describe('a paper none of whose pages holds a placed source unit is refused `no-source`', () => {
  // (a package whose compiled document is not the one arXiv's PDF shows: two documents no file includes, our compile the one
  // whose path comes first (a conference's template), arXiv's PDF the other's. No unit of the source is placed on any page of
  // arXiv's PDF, each a content difference (the template's words against the paper's), and what a reader would get is every
  // page's text read from its ink with no TeX behind it: refused as a paper with no source, the reader's existing `no-source`,
  // decided where the placement is known (the back half, once located), no object of a bundle handed out (PDF-READER §19.12))
  /** a PDF of one page of Helvetica lines, 14 pt apart */
  const pdfOfLines = async (lines: string[]): Promise<Uint8Array> => {
    const doc = await PL.PDFDocument.create()
    const page = doc.addPage([612, 792])
    const font = await doc.embedFont(PL.StandardFonts.Helvetica)
    page.node.setFontDictionary(PL.PDFName.of('F1'), font.ref)
    const content = lines.map((l, i) => `BT /F1 10 Tf 72 ${700 - 14 * i} Td (${l}) Tj ET`).join('\n')
    page.node.set(PL.PDFName.of('Contents'), doc.context.register(doc.context.stream(content)))
    return doc.save({ useObjectStreams: false })
  }
  /** what a prepare ends with, and the objects it hands out, our final pass `ours`' lines (each two a paragraph), arXiv's `arxiv`'s */
  const prepared = async (ours: string[], arxiv: string[]) => {
    const B = (await readPdf(pdfjs, await pdfOfLines(ours), { options: {}, turned: true })).doc
    const text = (s: string) => [{ t: 'text' as const, s }]
    const units = [0, 2]
      .map((i) => text(ours.slice(i, i + 2).join(' ')))
      .map((c) => ({ id: unitId('para', c), kind: 'para', content: c }))
    const instrument: Instrument = {
      ink: B,
      units,
      glyphs: B.pages.map((pg) => {
        const O = ownersOf(pg.glyphs.length)
        pg.glyphs.forEach((g, j) => {
          O.unit[j] = g.n < 2 ? 0 : 1
          O.role[j] = ROLE.text
        })
        return O
      }),
      boxes: B.pages.map((pg) => ownersOf(pg.kinds.length)),
      tex: {},
      made: { compiler: 'pdflatex', tree: '2025', front: 'test' },
    }
    const front: FrontHalf = async (input) => {
      await input.units([])
      return { ok: true, instrument, made: null }
    }
    const objects: string[] = []
    const A = await pdfOfLines(arxiv)
    const end = await prepare(
      () => ({ files: files({ 'main.tex': PAPER }), original: A, stored: null }),
      {
        paper: { id: '2612.99990', version: 1 },
        made: 'test',
        tree: { year: '2025', served: ['2023', '2025'], fallback: '2025' },
        engines: ['pdflatex'],
        pdfjs,
        documentOptions: {},
        PL: PL as never,
        deflate,
        inflate: (b, limit) => new Uint8Array(inflateSync(b, { maxOutputLength: limit + 1 })),
        compile: async () => {
          throw new Error('no compile')
        },
        stage: () => {},
        units: async () => {},
        instrument: async () => {},
        object: async (x) => {
          objects.push(x.kind)
        },
        note: () => {},
        now: () => performance.now(),
      },
      front,
    )
    return { end, objects }
  }
  const PAPER_LINES = [
    'The first line of a unit',
    'and its second line',
    'Another unit stands here',
    'with a line of its own',
  ]
  const TEMPLATE = [
    'Formatting instructions for',
    'the authors of a paper',
    'Submissions keep the page',
    'limits the call states',
  ]
  test('our compile a template, arXiv’s PDF the paper: no unit of the source placed on any page, refused, nothing handed out', async () => {
    const { end, objects } = await prepared(TEMPLATE, PAPER_LINES)
    expect(end).toMatchObject({ ok: false, why: 'no-source' })
    // (the paper's own source is not TeX's failure here: no other tree is named)
    expect(end).not.toHaveProperty('handover')
    expect(objects).toEqual([])
  }, 60_000)
  test('our compile the paper arXiv’s PDF shows: its units placed, the bundle made as before', async () => {
    const { end, objects } = await prepared(PAPER_LINES, PAPER_LINES)
    expect('ok' in end && end.ok).toBe(true)
    expect(objects).toContain('head')
  }, 60_000)
})
