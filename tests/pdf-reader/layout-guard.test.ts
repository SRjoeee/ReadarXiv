import * as PL from '@cantoo/pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { ALLOCATION_FAILED } from '@readarxiv/engine'
import { compilerOfPdf, errorLines, firstError, limitOf, pagesOfLog, texLiveOf, texLiveOfPdf, texRan } from '../../packages/engine/src/compile/guard.ts'
import { type Compiled, type CompileRequest, openPaper, originalFiles, type Spans } from '../../packages/engine/src/compile/live.ts'
import { handoverOf, markedOfPaper } from '../../packages/engine/src/compile/paper.ts'
import { LAYOUT_CLASSES } from '../../packages/engine/src/marks/marks.ts'

// What a compile's log and arXiv's PDF say (packages/engine/src/compile/guard.ts), and what the marked compile makes of the host's
// word (compile/paper.ts): the pages, the errors with the lines they name, the TeX Live year, the limit; where each unit stands in
// the marked files, by which an error's line names it; the compiler a package does not name; the tree a refused paper goes to next

const enc = (s: string) => new TextEncoder().encode(s)
const dec = (b: Uint8Array | undefined) => new TextDecoder().decode(b ?? new Uint8Array(0))
const SOURCE = '\\documentclass{article}\n\\newcommand{\\bert}{BERT}\n\\begin{document}\nWe use \\bert{} as in \\cite{a} with $x$ and \\ref{s} here.\\footnote{A note.}\n\nAnother paragraph of words.\n\\end{document}\n'
const paperOf = (source = SOURCE, more: [string, string][] = []) => openPaper(new Map([['main.tex', enc(source)], ...more.map(([p, t]): [string, Uint8Array] => [p, enc(t)])]))
const TEX = 'This is pdfTeX, Version 3.141592653-2.6-1.40.27 (TeX Live 2025) (preloaded format=pdflatex)\n'

describe('what a compile\'s log says', () => {
  it('its pages, a line TeX broke at 79 characters joined again; its TeX Live year; whether TeX ran; the host\'s limit', () => {
    const out = (name: string, pages: number) => `${TEX}AXT-END\nOutput written on ${name} (${pages} pages, 9999 bytes).\n`
    expect(pagesOfLog(out('main.pdf', 2))).toBe(2)
    expect(pagesOfLog(out('main.xdv', 36))).toBe(36)
    const broken = `${`Output written on ${'x'.repeat(100)}`.slice(0, 72)} (12 pa`
    expect(broken).toHaveLength(79)
    expect(pagesOfLog(`${TEX}${broken}\nges, 1 bytes).\n`)).toBe(12)
    expect([pagesOfLog(TEX), pagesOfLog(null)]).toEqual([null, null])
    expect([texLiveOf(TEX), texLiveOf('This is pdfTeX, Version 3.14'), texLiveOf(undefined)]).toEqual(['2025', null, null])
    expect([texRan(TEX), texRan('the jail was not set up\n'), texRan('')]).toEqual([true, false, false])
    expect([limitOf({ limit: 'cpu' }), limitOf({ error: 'Compilation timeout (the wall limit)' }), limitOf({ error: 'exit 1' }), limitOf(null)]).toEqual(['cpu', 'time', null, null])
  })

  it('its errors, each with the line it names and what TeX shows of it, in the error\'s own lines alone', () => {
    const undefinedCs = '! Undefined control sequence.\n<recently read> \\foo \n                     \nl.12 Another \\foo\n                  paragraph of words.\nThe control sequence at the end of the top line\n'
    expect(errorLines(`${TEX}${undefinedCs}\n`)).toEqual([{ line: 12, said: 'Another \\foo' }])
    // (a line longer than TeX shows: its end, behind three dots)
    expect(errorLines(`${TEX}! Missing number, treated as zero.\nl.4 ...e use \\bert{} as\n\n`)).toEqual([{ line: 4, said: 'e use \\bert{} as' }])
    // (two errors with no empty line between them; one that names the line it ignored the text after; one that names none)
    expect(errorLines(`${TEX}! First.\nl.3 a\n! Second.\nl.5\n\n! Incomplete \\iffalse; all text was ignored after line 465.\n<inserted text> \n\n! Emergency stop.\n\n`))
      .toEqual([{ line: 3, said: 'a' }, { line: 5, said: '' }, { line: 465, said: '' }])
    // (a line of the same form anywhere else is no error's: what a paper writes to the log, or a file TeX reads aloud)
    expect(errorLines(`${TEX}l.999 a paper's \\typeout\n${undefinedCs}\nl.7 after the empty line\nMissing character: There is no x in font y!\n`)).toEqual([{ line: 12, said: 'Another \\foo' }])
    expect(errorLines(undefined)).toEqual([])
    expect(firstError(`${TEX}${undefinedCs}`)).toBe('! Undefined control sequence. (l.12 Another \\foo)')
    expect(firstError(TEX)).toBeNull()
  })

  it('one whose own lines name none is read on after the line that ends its message: LaTeX\'s, a package\'s, LaTeX3\'s; every line read before is read as before', () => {
    const context = ' ...                                              \n                                                  \n'
    const ofPackage = `! Package ours Error: First line.\n(ours)                Second\n\nl.998 a line of the message.\n\nSee the ours package documentation for explanation.\nType  H <return>  for immediate help.\n${context}l.6 Another \\two\n                {} one.\nHelp one.\n\n`
    const ofLaTeX3 = `! LaTeX Error: Text of it.\n\nFor immediate help type H <return>.\n${context}l.13 \\ours\n         \n\nHelp.\n\n`
    const ofTeX = '! Undefined control sequence.\nl.3 a \\foo\n           \n\n'
    const unnamed = '! Emergency stop.\n<*> main.tex\n\n'
    const ofPaper = 'l.999 a paper\'s \\typeout\n'
    const two = { line: 6, said: 'Another \\two' }, ours = { line: 13, said: '\\ours' }, foo = { line: 3, said: 'a \\foo' }
    // (the lines an error had to the first empty line, which was the whole reading until 2026-12-31)
    const before = (log: string) => [...log.matchAll(/^! .*(?:\n(?!! ).+)*/gm)].flatMap(([e]) => /^l\.(\d+)/m.exec(e)?.[1] ?? [])
    for (const [log, is] of [
      [ofPackage, [two]],
      [ofLaTeX3, [ours]],
      // (a line a package's own words name, in the words of TeX's `Incomplete \\if…`, is not where the error stopped)
      [`! Package ours Error: Some text was ignored after line 499.\n\nSee the ours package documentation for explanation.\nType  H <return>  for immediate help.\n${context}l.24 \\leavevmode\n                {}\nRecovering\n\n`, [{ line: 24, said: '\\leavevmode' }]],
      [`! Package ours Error: text was ignored after line 22.\n\nType  H <return>  for immediate help.\nl.20 ...original results\n\n`, [{ line: 20, said: 'original results' }]],
      // (words of a package's own in the shape of TeX's; and TeX's own, whatever the escape character prints before the name)
      [`! Incomplete file; all text skipped after line 499.\n\nSee the documentation\nType  H <return>  for immediate help.\n${context}l.24 \\leavevmode\n                {}\nRecovering\n\n`, [{ line: 24, said: '\\leavevmode' }]],
      ...['\\ifx', '\\iffalse', '\\unless\\iftrue', ' iffalse'].map((c): [string, { line: number; said: string }[]] => [`! Incomplete ${c}; all text was ignored after line 465.\n<inserted text> \n                \\fi \n<*> main.tex\n         \nThe file ended while I was skipping conditional text.\n\n`, [{ line: 465, said: '' }]]),
      // (what the paper itself writes to the log is still no error's: before one, after one, between two)
      [[ofPaper, ofTeX, ofPaper, ofPackage, ofPaper, unnamed, ofPaper, ofLaTeX3, ofPaper].join(''), [foo, two, ours]],
      // (TeX's own error has named its line: not what the paper writes after it, were it such a line and a number, nor an error of
      //  another form)
      [`${ofTeX}For immediate help type H <return>.\nl.999 paper\n`, [foo]],
      [`${ofTeX}For immediate help type H <return>.\n\nl.999 paper\n`, [foo]],
      [`${ofTeX}foo.tex:14: Package q Error: explanation\n\nType  H <return>  for immediate help.\nl.14 second\n`, [foo]],
    ] as const) {
      expect(errorLines(TEX + log), log).toEqual(is)
      expect(errorLines(TEX + log).map(x => String(x.line)), log).toEqual(expect.arrayContaining(before(log)))
    }
  })
})

describe('where each unit stands in the marked files', () => {
  /** the marked files of a paper, and each unit's lines in them by its number */
  const marked = (paper = paperOf(), o: { unmarked?: ReadonlySet<number>; names?: boolean } = {}) => {
    const spans: Spans = {}
    const files = originalFiles(paper, { layout: LAYOUT_CLASSES, spans, ...o })
    const text = dec(files.get('main.tex')).split('\n')
    return { text, lines: new Map(spans.lines?.().map(x => [paper.units.indexOf(x.unit), text.slice(x.first - 1, x.last).join('\n')])) }
  }

  it('on its own lines, a nested one on the lines of the unit it is in', () => {
    const { lines } = marked()
    expect(lines.size).toBe(3)
    for (const [i, on] of lines) expect(on, `unit ${i}`).toContain(`\\axtmark{${i}s}`)
  })

  it('after a babel name the preamble writes literally is wrapped, which moves every byte after it', () => {
    const { text, lines } = marked(paperOf('\\documentclass{article}\n\\renewenvironment{abstract}{\\centerline{\\large\\bf Abstract}\\begin{quote}}{\\par\\end{quote}}\n\\begin{document}\nA first paragraph of some words here.\n\nAnother paragraph of words.\n\\end{document}\n'))
    expect(text.join('\n')).toContain('\\axtnma{abstract}Abstract\\axtnmb{abstract}')
    expect(lines.size).toBe(2)
    for (const [i, on] of lines) expect(on, `unit ${i}`).toContain(`\\axtmark{${i}s}`)
  })

  it('a unit left unmarked is the paper\'s own bytes, on the line it was, every other as before; the names are left with `names` false', () => {
    const last = marked().text.findIndex(l => l.includes('Another'))
    const { text } = marked(paperOf(), { unmarked: new Set([marked().lines.size - 1]) })
    expect(text[last]).toBe('Another paragraph of words.')
    expect(text.join('\n')).toContain('\\axtmark{0s}')
    expect(text.join('\n')).not.toContain('\\let\\axt@nmall\\relax')
    expect(marked(paperOf(), { names: false }).text.join('\n')).toContain('\\let\\axt@nmall\\relax')
  })
})

describe('handoverOf: the served tree a refused paper goes to next', () => {
  const served = ['2025', '2023']
  const failed = { ran: false, short: false, tree: '2025' }
  it('another than the one it was refused on, the declared year first', () => {
    expect(handoverOf(failed, { served })).toBe('2023')
    expect(handoverOf({ ...failed, tree: '2023' }, { declared: '2023', served })).toBe('2025')
    for (const pages of [{ short: true }, { long: true as const }]) expect(handoverOf({ ...failed, ran: true, ...pages }, { served })).toBe('2023')
    expect(handoverOf(failed, { declared: '2022', served: [...served, '2022'] })).toBe('2022')
    expect(handoverOf(failed, { declared: '2021', served: [...served, '2022'] })).toBe('2023')
  })
  it('none where the paper made arXiv\'s pages, no year is known, the tree is the last or the only one, or there is no verdict', () => {
    expect(handoverOf({ ...failed, ran: true }, { served })).toBeNull()
    expect(handoverOf({ ...failed, tree: null }, { served })).toBeNull()
    expect(handoverOf(failed, { served, last: true })).toBeNull()
    expect(handoverOf(failed, { served: ['2025'] })).toBeNull()
    expect(handoverOf(undefined, { served })).toBeNull()
  })
})

describe('texLiveOfPdf: the TeX Live year arXiv\'s PDF says, from the Info dictionary PDF.js resolves', () => {
  const BANNER = (year: string) => `This is pdfTeX, Version 3.141592653-2.6-1.40.25 (TeX Live ${year}) kpathsea version 6.3.5`
  /** a PDF.js document that answers getMetadata with this (PDF.js 6 puts the Info keys it has no field for in `info.Custom`, a Map) */
  const docOf = (custom: Map<string, unknown> | undefined) => ({ getMetadata: async () => ({ info: custom ? { Producer: 'pikepdf', Custom: custom } : { Producer: 'pikepdf' }, metadata: null }) }) as never

  it('reads the year from the banner of the Info dictionary', async () => {
    expect(await texLiveOfPdf(docOf(new Map([['DOI', 'x'], ['PTEX.Fullbanner', BANNER('2023')]])))).toBe('2023')
    expect(await texLiveOfPdf(docOf(new Map([['PTEX.Fullbanner', BANNER('2025')]])))).toBe('2025')
    // (the year is a string, the type texLiveOf gives; a banner a distribution words otherwise still has it)
    expect(typeof await texLiveOfPdf(docOf(new Map([['PTEX.Fullbanner', BANNER('2025')]])))).toBe('string')
    expect(await texLiveOfPdf(docOf(new Map([['PTEX.Fullbanner', 'This is pdfTeX (TeX Live 2020/Debian) kpathsea']])))).toBe('2020')
  })

  it('is null where the document does not say: no banner, a banner without a year, another value, nothing of Info', async () => {
    expect(await texLiveOfPdf(docOf(undefined))).toBeNull()
    expect(await texLiveOfPdf(docOf(new Map([['DOI', 'x'], ['arXivID', '2610.20713']])))).toBeNull()
    expect(await texLiveOfPdf(docOf(new Map([['PTEX.Fullbanner', 'This is pdfTeX, Version 3.141592653-2.6-1.40.25']])))).toBeNull()
    expect(await texLiveOfPdf(docOf(new Map<string, unknown>([['PTEX.Fullbanner', { name: 'TeX Live 2023' }], ['PTEX.Fullbanner2', BANNER('2023')]])))).toBeNull()
    // (no other signal counts: not the Producer, not another key)
    expect(await texLiveOfPdf({ getMetadata: async () => ({ info: { Producer: 'pdfTeX-1.40.25 TeX Live 2023', Custom: new Map([['Notes', BANNER('2023')]]) } }) } as never)).toBeNull()
    expect(await texLiveOfPdf({ getMetadata: async () => null } as never)).toBeNull()
    expect(await texLiveOfPdf({ getMetadata: async () => ({}) } as never)).toBeNull()
    expect(await texLiveOfPdf({} as never)).toBeNull()
    expect(await texLiveOfPdf(null as never)).toBeNull()
  })

  it('does not throw where getMetadata does, and lets a memory-class error through', async () => {
    expect(await texLiveOfPdf({ getMetadata: async () => { throw new Error('broken') } } as never)).toBeNull()
    expect(await texLiveOfPdf({ getMetadata: () => { throw new Error('broken') } } as never)).toBeNull()
    await expect(texLiveOfPdf({ getMetadata: async () => { throw new RangeError(ALLOCATION_FAILED) } } as never)).rejects.toThrow(ALLOCATION_FAILED)
  })

  it('reads a real PDF through PDF.js: the Info the trailer names, not the banner of an included PDF or of an object nothing names', async () => {
    const pdf = await PL.PDFDocument.create({ updateMetadata: false })
    pdf.addPage([612, 792])
    // (the objects an included figure leaves behind: pdfTeX copies its Info dictionary as an object, banner and all, and a
    // superseded Info stays in the file; both come after the page and before the document's own Info in object order)
    const decoy = (year: string) => pdf.context.register(pdf.context.obj({ Producer: PL.PDFString.of('pdfTeX-1.40.20'), 'PTEX.Fullbanner': PL.PDFString.of(BANNER(year)) }))
    decoy('2019'); decoy('2021')
    const info = pdf.context.lookup(pdf.context.trailerInfo.Info) as PL.PDFDict | undefined ?? pdf.context.obj({})
    info.set(PL.PDFName.of('PTEX.Fullbanner'), PL.PDFString.of(BANNER('2023')))
    pdf.context.trailerInfo.Info = pdf.context.register(info)
    decoy('2024')
    const bytes = await pdf.save({ useObjectStreams: false })
    // (the banners are in the bytes in that order, the document's second: a scan of the file would not tell it)
    const raw = new TextDecoder('latin1').decode(bytes)
    expect([...raw.matchAll(/\(TeX Live (\d{4})\)/g)].map(m => m[1])).toEqual(['2019', '2021', '2023', '2024'])
    const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise
    try {
      expect(((await doc.getMetadata()).info as { Custom?: unknown }).Custom).toBeInstanceOf(Map)
      expect(await texLiveOfPdf(doc as never)).toBe('2023')
    } finally { await doc.loadingTask.destroy() }
  })
})

describe('compilerOfPdf: the compiler arXiv\'s PDF says made it, from the Info dictionary\'s Creator and Producer', () => {
  const docOf = (info: Record<string, unknown> | null) => ({ getMetadata: async () => (info === null ? null : { info }) }) as never

  it('names the compiler of the route that wrote the PDF: dvips is latex, pdfTeX pdflatex, XeTeX\'s driver xelatex, LuaTeX lualatex', async () => {
    // 1007.0072v1: a figure-less revtex4 paper arXiv made with latex, dvips and Ghostscript
    expect(await compilerOfPdf(docOf({ Creator: 'dvips(k) 5.98 Copyright 2009 Radical Eye Software', Producer: 'GPL Ghostscript GIT PRERELEASE 9.22' }))).toBe('latex')
    expect(await compilerOfPdf(docOf({ Creator: 'dvips(k) 2024.1 (TeX Live 2024) Copyright 2024 Radical Eye Software', Producer: 'Ghostscript 10.03.1' }))).toBe('latex')
    expect(await compilerOfPdf(docOf({ Creator: 'LaTeX with hyperref', Producer: 'pdfTeX-1.40.25' }))).toBe('pdflatex')
    expect(await compilerOfPdf(docOf({ Creator: 'LaTeX with hyperref', Producer: 'xdvipdfmx (20240305)' }))).toBe('xelatex')
    expect(await compilerOfPdf(docOf({ Creator: 'LaTeX with hyperref', Producer: 'LuaTeX-1.17.0' }))).toBe('lualatex')
  })

  it('is null where the document does not say, or says a tool that is no compiler of the route (a PDF library, a converter)', async () => {
    expect(await compilerOfPdf(docOf({}))).toBeNull()
    expect(await compilerOfPdf(docOf({ Creator: 'Microsoft Word', Producer: 'Adobe PDF Library' }))).toBeNull()
    expect(await compilerOfPdf(docOf({ Producer: 'pikepdf 8.0' }))).toBeNull()
    expect(await compilerOfPdf(docOf({ Creator: 5, Producer: { name: 'pdfTeX' } }))).toBeNull()
    expect(await compilerOfPdf(docOf(null))).toBeNull()
    expect(await compilerOfPdf({} as never)).toBeNull()
    expect(await compilerOfPdf(null as never)).toBeNull()
  })

  it('does not throw where getMetadata does, and lets a memory-class error through', async () => {
    expect(await compilerOfPdf({ getMetadata: async () => { throw new Error('broken') } } as never)).toBeNull()
    await expect(compilerOfPdf({ getMetadata: async () => { throw new RangeError(ALLOCATION_FAILED) } } as never)).rejects.toThrow(ALLOCATION_FAILED)
  })
})

describe('markedOfPaper: what it asks the host before the first compile', () => {
  /** a host whose every compile runs TeX and stops short, and the compiler each was asked with */
  const hostOf = () => {
    const asked: CompileRequest[] = []
    return { asked, engines: () => [...new Set(asked.map(q => q.engine))], compile: async (q: CompileRequest): Promise<Compiled> => { asked.push(q); return { ok: true, log: `${TEX}LAYOUT-PROBE 1 lineskip 1.0pt 0.0pt\n`, files: new Map() } } }
  }

  // (1007.0072v1: no 00README, no figure, so the compiler is a guess, pdflatex; arXiv made the PDF with latex and dvips, Letter,
  // where our pdfTeX base is A4)
  it('the compiler a package does not name is arXiv\'s PDF\'s: every compile is asked of it, the probe included, and the DVI marks go with it', async () => {
    const paper = paperOf(), host = hostOf()
    expect(paper.meta).toMatchObject({ compiler: 'pdflatex', compilerGuessed: true })
    await markedOfPaper(paper, { compile: host.compile, compilerOf: async () => 'latex' })
    expect(host.engines()).toEqual(['latex'])
    expect(dec(host.asked[0]?.overrides.get('main.tex'))).toContain('axt@dvidest')
    expect(paper.meta).toMatchObject({ compiler: 'latex', compilerGuessed: false })
  })

  it('leaves the guess where the host reads nothing, throws, or names an engine that is none of the four', async () => {
    for (const compilerOf of [undefined, async () => null, async () => { throw new Error('no PDF') }, async () => 'tex' as string]) {
      const paper = paperOf(), host = hostOf()
      await markedOfPaper(paper, { compile: host.compile, ...(compilerOf ? { compilerOf } : {}) })
      expect(host.engines()).toEqual(['pdflatex'])
      expect(paper.meta).toMatchObject({ compiler: 'pdflatex', compilerGuessed: true })
    }
  })

  it('does not ask for a compiler the package names (00README.json): arXiv\'s own word stands', async () => {
    const paper = paperOf(SOURCE, [['00README.json', JSON.stringify({ process: { compiler: 'pdflatex' }, sources: [{ filename: 'main.tex', usage: 'toplevel' }] })]]), host = hostOf()
    expect(paper.meta.compilerGuessed).toBeFalsy()
    let asks = 0
    await markedOfPaper(paper, { compile: host.compile, compilerOf: async () => { asks++; return 'latex' } })
    expect([asks, host.engines()]).toEqual([0, ['pdflatex']])
  })

  it('a compiler the host does not run: refused, nothing compiled', async () => {
    const host = hostOf()
    expect(await markedOfPaper(paperOf(), { compile: host.compile, engines: ['xelatex'] })).toEqual({ refused: 'engine', why: 'the paper is compiled by pdflatex, which the host does not run', ms: {} })
    expect(host.asked).toEqual([])
  })

  it('a failed allocation of the host\'s goes on as itself, whatever it was asked', async () => {
    const fail = async () => { throw new RangeError(ALLOCATION_FAILED) }
    for (const o of [{ compilerOf: fail }, { pages: fail }, { sourceDate: fail }]) await expect(markedOfPaper(paperOf(), { compile: hostOf().compile, ...o })).rejects.toThrow(ALLOCATION_FAILED)
  })
})
