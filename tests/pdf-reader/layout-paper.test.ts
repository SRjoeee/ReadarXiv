import { describe, expect, it } from 'vitest'
import { markedOfPaper } from '../../packages/engine/src/compile/paper.ts'
import { type Compiled, type CompileRequest, DRAFT_OPTION, openPaper, originalFiles, probeFiles } from '../../packages/engine/src/compile/live.ts'
import { inkSamples, LAYOUT_CLASSES, leadSamples, probeSamples, readInkApart, readInkDecorated, readInkProbe, readInkTexts, readMarkProbe, readNameProbe, readSkipProbe } from '../../packages/engine/src/marks/marks.ts'

// The mark probe of a paper's marked compile (compile/paper.ts markedOfPaper): what it is asked, what its answers set in the marked
// files and in the options their marks are read with, and the refusal where it has none. The passes after it are
// packages/engine/tests/marked-loop.test.ts's

const enc = (s: string) => new TextEncoder().encode(s)
const SOURCE = '\\documentclass{article}\n\\newcommand{\\bert}{BERT}\n\\begin{document}\nWe use \\bert{} as in \\cite{a} with $x$ and \\ref{s} here.\\footnote{A note.}\n\nAnother paragraph of words.\n\\end{document}\n'
const paperOf = () => openPaper(new Map([['main.tex', enc(SOURCE)]]))
const text = (files: ReadonlyMap<string, Uint8Array> = new Map()) => Object.fromEntries([...files].map(([name, bytes]) => [name, new TextDecoder().decode(bytes)]))

/** the probe's rows as TeX writes them to its log: \cite does not let a mark stand before its follower, \ref lets every one,
 *  \footnote is a call; the macro \bert sets no ink (an empty box) */
const CITE = 'LAYOUT-PROBE 1 punct 0 22220000', REF = 'LAYOUT-PROBE 1 punct 1 00000000', FOOTNOTE = 'LAYOUT-PROBE 1 punct 2 00220000'
const INK = ['LAYOUT-PROBE 1 ink-at 0', '> \\box54=', '\\hbox(0.0+0.0)x0.0', '', '! OK.', 'LAYOUT-PROBE 1 ink-end 0']
/** and the paper's \lineskip and \lineskiplimit, LaTeX's own */
const SKIP = 'LAYOUT-PROBE 1 lineskip 1.0pt 0.0pt'
const PROBE_LOG = ['This is pdfTeX', CITE, REF, FOOTNOTE, ...INK, SKIP, ''].join('\n')
/** a browser compiler's log: each step's log joined with its terminal output, the earlier pass's lines before the last's */
const stepped = (...passes: string[]) => passes.map(p => `$ pdflatex main.tex\nLOG:\n${p}\n==\nSTDOUT:\nterminal output\n`).join('')

const PDF = enc('%PDF-1.7 the marked original')
const END = 'This is pdfTeX, Version 3.14 (TeX Live 2025)\nAXT-END\nOutput written on main.pdf (3 pages, 1000 bytes).\n'
/** the marked compile of `paper`, its probe answered `probe`, every pass after it running through with `log`: what it was asked, and
 *  what it made */
async function run(paper: ReturnType<typeof paperOf>, probe: Compiled | Error, log = END) {
  const asked: CompileRequest[] = []
  const compile = async (q: CompileRequest): Promise<Compiled> => {
    asked.push(q)
    if (asked.length > 1) return { ok: true, pdf: q.draft ? null : PDF, log, files: new Map([['main.aux', enc('\\relax \n')]]) }
    if (probe instanceof Error) throw probe
    return probe
  }
  return { asked, made: await markedOfPaper(paper, { compile }) }
}
/** the marked files of `paper` written with a probe's answers, as the last pass of a paper that asks TeX nothing more is given them */
const markedWith = (paper: ReturnType<typeof paperOf>, o: Parameters<typeof originalFiles>[1]) => text(originalFiles(paper, { layout: LAYOUT_CLASSES, complete: { bert: 0 }, statements: true, ...o }))
const body = (main: string | undefined) => main?.slice(main.indexOf('\n'))

describe('the mark probe', () => {
  it('one pass, no BibTeX, its log read whether or not the compile made a PDF; the marked files and the options hold its answers', async () => {
    const paper = paperOf()
    const switches = readMarkProbe(PROBE_LOG, probeSamples(paper.units)), ink = inkSamples(paper.units), inkless = readInkProbe(PROBE_LOG, ink)
    // (the answers say something, or the files after them would not show they were used)
    expect(switches).toEqual({ '\\cite': '22220000', '\\ref': '00000000', '\\footnote': '00220000' })
    expect(inkless).toEqual(['\\bert{}'])
    const { asked, made } = await run(paper, { ok: false, pdf: null, error: 'no PDF', log: PROBE_LOG })
    expect(asked[0]).toEqual({ main: 'main.tex', engine: 'pdflatex', rerun: false, bibtex: false, overrides: expect.any(Map) })
    expect(text(asked[0]?.overrides)).toEqual(text(probeFiles(paper)))
    expect(text(asked[0]?.overrides)['main.tex']).toContain('LAYOUT-PROBE')
    const main = text(asked.at(-1)?.overrides)['main.tex']
    expect(body(main)).toBe(body(markedWith(paper, { switches, inkless })['main.tex']))
    expect(body(main)).not.toBe(body(markedWith(paper, {})['main.tex']))
    expect(text(asked[1]?.overrides)['main.tex']?.startsWith(DRAFT_OPTION)).toBe(true)
    if (!('pdf' in made)) throw new Error(`refused: ${made.why}`)
    expect(made.options).toEqual({ engine: 'pdflatex', classes: LAYOUT_CLASSES, switches: readMarkProbe(PROBE_LOG, probeSamples(paper.units)), inkless: readInkProbe(PROBE_LOG, ink), texts: readInkTexts(PROBE_LOG, [...ink, ...leadSamples(paper.units, ink)]), decorated: readInkDecorated(PROBE_LOG, [...ink, ...leadSamples(paper.units, ink)]), names: readNameProbe(PROBE_LOG), lineskip: readSkipProbe(PROBE_LOG), complete: { bert: 0 }, apart: readInkApart(PROBE_LOG, ink) })
    expect(made.ms).toEqual({ probe: expect.any(Number), compile: expect.any(Number) })
  })

  it('its last pass\'s answers, and the marked compile\'s last pass\'s log, where a host gives every pass\'s in one', async () => {
    const paper = paperOf()
    // (what the first pass logged and the last did not is not read: the footnote's answer, the lines of unit 2)
    const last = ['This is pdfTeX', CITE, REF, ...INK, ''].join('\n')
    const { made } = await run(paper, { ok: true, log: stepped(PROBE_LOG, last) }, stepped('AXT-ALIGN 2 p 1\n', `AXT-ALIGN 1 p 0\n${END}`))
    if (!('pdf' in made)) throw new Error(`refused: ${made.why}`)
    expect(made.options.switches).toEqual({ '\\cite': '22220000', '\\ref': '00000000' })
    expect(made.log).toContain('AXT-ALIGN 1 p 0')
    expect(made.log).not.toContain('AXT-ALIGN 2 p 1')
  })

  it('refused where it answered without a log of TeX\'s, and nothing more is asked', async () => {
    const { asked, made } = await run(paperOf(), { ok: true, log: '$ pdflatex main.tex\nLOG:\n\n==\nSTDOUT:\nThis is pdfTeX\n' })
    expect([asked.length, made]).toEqual([1, { refused: 'probe', why: 'the probe left no log of TeX', ms: { probe: expect.any(Number) } }])
  })
})
