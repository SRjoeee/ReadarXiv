import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it, vi } from 'vitest'
import { ALLOCATION_FAILED } from '@readarxiv/engine'
import { LayoutRefusal } from '@/pdf-reader/engine/layout/json.mjs'
import { encodeLayoutMarks, LAYOUT_CLASSES, marksFile, parseLayoutMarks } from '@/pdf-reader/engine/layout/marks.mjs'
import { HostFailure, layoutMarksOfPaper } from '@/pdf-reader/engine/layout/paper.mjs'
import { type Compiled, type CompileRequest, openPaper } from '@/pdf-reader/engine/pipeline/live.mjs'

// A paper's layout marks in one call (layout/paper.mjs layoutMarksOfPaper): the marked compile's one PDF opened once, its marks
// read, the base page beside them checked by its own marks, the refusals and the PDF's `close`. The compile itself is the
// engine package's (packages/engine/tests/marked-loop.test.ts)

const enc = (s: string) => new TextEncoder().encode(s)
const paperOf = () => openPaper(new Map([['main.tex', enc('\\documentclass{article}\n\\begin{document}\nA paragraph of words with $x$ here.\n\nAnother paragraph of words.\n\\end{document}\n')]]))
const TEX = 'This is pdfTeX, Version 3.141592653-2.6-1.40.27 (TeX Live 2025) (preloaded format=pdflatex)\n'
const END = `${TEX}AXT-END\nOutput written on main.pdf (3 pages, 1000 bytes).\n`
const PDF = '%PDF-1.7 the marked original'
/** a PDF.js document as layoutMarksOf reads it: one page, a destination of the first unit's start, and a spy on the operator lists */
function fakeDoc(over: Record<string, unknown> = {}) {
  const getOperatorList = vi.fn(async () => ({ fnArray: [], argsArray: [] }))
  return {
    getOperatorList,
    doc: {
      numPages: 1,
      getPage: async () => ({ view: [0, 0, 612, 792], rotate: 0, commonObjs: { get: () => null }, getTextContent: async () => ({ items: [], styles: {} }), getOperatorList }),
      getDestinations: async () => new Map([['axt-0s', [{ num: 1, gen: 0 }, { name: 'XYZ' }, 72, 700, null]]]),
      getPageIndex: async () => 0,
      ...over,
    },
  }
}


/** a host whose probe is answered and whose every pass runs through (or, `log` given, logs that) */
const compile = (log = END) => async (q: CompileRequest): Promise<Compiled> =>
  q.files ? { ok: true, pdf: q.draft ? null : enc(PDF), log, files: new Map([['main.aux', enc('\\relax \n')]]) } : { ok: true, log: `${TEX}LAYOUT-PROBE 1 lineskip 1.0pt 0.0pt\n` }
function opener(doc: unknown = fakeDoc().doc, closing: () => Promise<void> = async () => {}) {
  const close = vi.fn(closing)
  return { open: vi.fn(async (_pdf: Uint8Array) => ({ doc, close })), close }
}
const run = (doc: unknown = fakeDoc().doc) => layoutMarksOfPaper(paperOf(), { compile: compile(), open: opener(doc).open, OPS })
const marksIn = (made: Awaited<ReturnType<typeof run>>) => {
  if (!('marks' in made)) throw new Error(`refused: ${made.refused}`)
  return made
}

describe('layoutMarksOfPaper', () => {
  it('reads the marks of the marked compile\'s PDF, opened once, and gives that PDF as the base page with how many marks it holds', async () => {
    const { doc, getOperatorList } = fakeDoc(), { open, close } = opener(doc)
    const made = marksIn(await layoutMarksOfPaper(paperOf(), { compile: compile(), open, OPS }))
    expect(open.mock.calls.map(([pdf]) => new TextDecoder().decode(pdf))).toEqual([PDF])
    expect(close).toHaveBeenCalledTimes(1)
    // (in memory as the file is read back: the maker takes them as they are)
    expect(parseLayoutMarks(enc(encodeLayoutMarks(made.marks)))).toEqual(made.marks)
    expect(made.marks).toMatchObject({ engine: 'pdflatex', marks: [['0s', 1, 72, 700]], dropped: [], marking: { classes: [...LAYOUT_CLASSES], switches: {}, inkless: [], lineskip: [1, 0] } })
    // the unit marks the left is anchored by, read from the same document: the start mark of unit 0 (no word on the page)
    expect(made.unitMarks).toEqual(new Map([['0s', { page: 1, x: 72, y: 700, t: null }]]))
    // (the units and PDF.js's operator codes were given: each page's operator list was read)
    expect(getOperatorList).toHaveBeenCalled()
    expect(made.base).toEqual({ pdf: enc(PDF), log: END, check: { marks: 1 } })
    expect(made.ms).toEqual({ probe: expect.any(Number), compile: expect.any(Number), marks: expect.any(Number) })
  })

  it('keeps the base page\'s bytes whole where opening a PDF takes its buffer (PDF.js transfers it to its worker)', async () => {
    const open = async (pdf: Uint8Array) => {
      structuredClone(pdf.buffer, { transfer: [pdf.buffer] })
      return { doc: fakeDoc().doc, close: async () => {} }
    }
    expect(await layoutMarksOfPaper(paperOf(), { compile: compile(), open, OPS })).toMatchObject({ base: { pdf: enc(PDF), check: { marks: 1 } } })
  })

  it('a marked compile refused is its answer, what the host gave it passed on; nothing is opened', async () => {
    const { open } = opener()
    const refused = await layoutMarksOfPaper(paperOf(), { compile: compile(`${TEX}! Emergency stop.\n`), open, OPS, tried: ['2023'] })
    expect(refused).toMatchObject({ refused: 'compile', why: 'on TeX Live 2023 or 2025 the paper (article) does not run through: ! Emergency stop.', own: { ran: false, short: false, tree: '2025' } })
    expect(open).not.toHaveBeenCalled()
  })

  it('refuses at the marks where the PDF cannot be opened or its reading throws, and closes what it opened', async () => {
    const reads: [string, () => ReturnType<typeof opener>][] = [
      ['the document has no pages', () => opener(fakeDoc({ numPages: 0 }).doc)],
      ['a page cannot be read', () => opener(fakeDoc({ getPage: async () => { throw new Error('bad page') } }).doc)],
      ['the destinations cannot be read', () => opener(fakeDoc({ getDestinations: async () => { throw new Error('bad destinations') } }).doc)],
    ]
    const refused = { refused: 'marks', ms: { probe: expect.any(Number), compile: expect.any(Number), marks: expect.any(Number) } }
    for (const [why, make] of reads) {
      const { open, close } = make()
      expect(await layoutMarksOfPaper(paperOf(), { compile: compile(), open, OPS }), why).toEqual(refused)
      expect(close, why).toHaveBeenCalledTimes(1)
    }
    const open = async (): Promise<{ doc: unknown; close(): Promise<void> }> => { throw new Error('not a PDF') }
    expect(await layoutMarksOfPaper(paperOf(), { compile: compile(), open, OPS })).toEqual(refused)
  })

  it('does not lose the marks to a close that fails', async () => {
    const gone = async () => { throw new Error('the worker is gone') }
    for (const [doc, want] of [[fakeDoc().doc, { base: { check: { marks: 1 } } }], [fakeDoc({ numPages: 0 }).doc, { refused: 'marks' }]] as const) {
      const { open, close } = opener(doc, gone)
      expect(await layoutMarksOfPaper(paperOf(), { compile: compile(), open, OPS })).toMatchObject(want)
      expect(close).toHaveBeenCalledTimes(1)
    }
  })

  it('a failed allocation goes on as itself, of the opening, the reading or the close', async () => {
    const fail = async () => { throw new RangeError(ALLOCATION_FAILED) }
    for (const open of [fail, opener(fakeDoc({ getPage: fail }).doc).open, opener(fakeDoc().doc, fail).open]) await expect(layoutMarksOfPaper(paperOf(), { compile: compile(), open, OPS })).rejects.toThrow(ALLOCATION_FAILED)
  })

  it('a failure of the host\'s compile goes on as itself, and no PDF is opened', async () => {
    const { open } = opener()
    const made = layoutMarksOfPaper(paperOf(), { compile: async () => ({ ok: false, log: TEX, signal: 'SIGKILL' }), open, OPS })
    await expect(made).rejects.toBeInstanceOf(HostFailure)
    await expect(made).rejects.toMatchObject({ fault: { why: 'signal', signal: 'SIGKILL' } })
    expect(open).not.toHaveBeenCalled()
  })

  it('writes the lab\'s file of the marks in memory as they are, or none: never a file of other marks than the maker is given', async () => {
    // a page of 300,001 words, one past the file's WORDS_MAX (300,000): the marks in memory keep them (bounded a page, not by
    // the file), and the file of them is refused, not written as a file its parser refuses or reads as other marks
    const items = Array.from({ length: 300_001 }, (_, i) => ({ str: `w${i}`, transform: [1, 0, 0, 1, 72 + (i % 50) * 9, 700 - Math.floor(i / 50) * 0.1], width: 8, height: 1, hasEOL: true, fontName: 'f' }))
    const { doc } = fakeDoc({ getPage: async () => ({ view: [0, 0, 612, 792], rotate: 0, commonObjs: { get: () => null }, getTextContent: async () => ({ items, styles: {} }), getOperatorList: async () => ({ fnArray: [], argsArray: [] }) }) })
    const made = marksIn(await run(doc))
    expect(made.marks.words.length).toBe(300_001)
    expect(() => marksFile(made.marks)).toThrow(LayoutRefusal)
    // past MARKS_VALUES by owned pieces within OWNED_ALL (13 of 19,000 glyphs beside 200,000 tokens): not their own ink cut
    // from the last pieces (a layout of that file would leave pieces out that the maker matched), but no file
    const small = marksIn(await run())
    const glyphs = (k: number) => [`p0.${10 + k}a`, 0, 19_000, ...Array.from({ length: 19_000 }, () => [1, 72, 700, 10, 0]).flat()]
    const heavy = { ...small.marks, words: ['w'], chars: ['x'], tokens: Array.from({ length: 200_000 }, () => [1, 72, 700, 5, 5, 0]).flat(), owned: Array.from({ length: 13 }, (_, k) => glyphs(k)) } as typeof small.marks
    expect(() => marksFile(heavy)).toThrow(LayoutRefusal)
    // within every bound: the file, which parsed is the marks
    expect(parseLayoutMarks(enc(marksFile(small.marks)))).toEqual(small.marks)
  }, 60_000)

})
