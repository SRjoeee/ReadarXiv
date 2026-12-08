// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { probeSamples, readMarkProbe, switchedOf } from '@/pdf-reader/engine/layout/marks.mjs'
import { layoutMarksOfPaper } from '@/pdf-reader/engine/layout/paper.mjs'
import { type Compiled, type CompileRequest, openPaper } from '@/pdf-reader/engine/pipeline/live.mjs'
import { compileImageRef } from '../../lab/pdf/spikes/compile-image.mjs'

// The mark probe's code 4 in today's layout maker. The probe asks each of the paper's own macros that read nothing past their
// arguments (probeSamples' `own`), and a paper that redefines a size command the way a conference style does
// (nips_2017.sty's `\renewcommand{\large}{\@setfontsize\large\@xiipt{14}}`, whose body the kernel's table says reads nothing on)
// has that command asked. Before a word TeX may answer 4 (punctuationSection: the call's `{}` box differs from the call as the
// paper sets it, the space TeX's tokenizer skips after a control word, and its box with the opening mark is the call's own):
// the rebuilt engine's marking (packages/engine marks.ts) reads it as its opening mark alone, and today's maker reads the same
// switch, which its check refused as no code it knew, refusing the whole paper's layout (the gate pack's 1706.03762v7)

const enc = (s: string) => new TextEncoder().encode(s)
/** a style of ours that redefines \large as size10.clo defines it (the same size), and a paper that calls it before a word and
 *  before a punctuation mark */
const STYLE = '\\NeedsTeXFormat{LaTeX2e}\n\\ProvidesPackage{ours}\n\\renewcommand{\\large}{\\@setfontsize\\large\\@xiipt{14}}\n'
const body = (pkg: boolean) =>
  `\\documentclass{article}\n${pkg ? '\\usepackage{ours}\n' : ''}\\begin{document}\nThe first paragraph says {\\large Provided} words follow here, and more words after them.\n\nA second paragraph ends {\\large here}, and {\\large.} a mark.\n\\end{document}\n`
const paperOf = (pkg: boolean) =>
  openPaper(new Map([['main.tex', enc(body(pkg))], ...(pkg ? ([['ours.sty', enc(STYLE)]] as [string, Uint8Array][]) : [])]))

/** the probe's index of \large, and a probe log TeX could write for it: 0 before each punctuation mark, 4 before a word */
const probeLog = (paper: ReturnType<typeof paperOf>) => {
  const samples = probeSamples(paper.units, paper.project.complete)
  const i = samples.flatMap(s => ('ahead' in s ? [] : [s])).findIndex(s => s.command === '\\large')
  return { i, log: ['This is pdfTeX', `LAYOUT-PROBE 1 punct ${i} 00000040`, 'LAYOUT-PROBE 1 lineskip 1.0pt 0.0pt', ''].join('\n') }
}
const PDF = enc('%PDF-1.7 the marked original')
const fakeDoc = () => ({
  numPages: 1,
  getPage: async () => ({ view: [0, 0, 612, 792], rotate: 0, commonObjs: { get: () => null }, getTextContent: async () => ({ items: [], styles: {} }), getOperatorList: async () => ({ fnArray: [], argsArray: [] }) }),
  getDestinations: async () => new Map([['axt-0s', [{ num: 1, gen: 0 }, { name: 'XYZ' }, 72, 700, null]]]),
  getPageIndex: async () => 0,
})

describe('the probe\'s code 4 (before a word: the opening mark alone) in today\'s layout maker', () => {
  it('a paper\'s own redefinition of \\large is asked, and its answer of 4 before a word is read, not refused', async () => {
    const paper = paperOf(true)
    const { i, log } = probeLog(paper)
    expect(i).toBeGreaterThanOrEqual(0)
    const switches = readMarkProbe(log, probeSamples(paper.units, paper.project.complete))
    expect(switches).toMatchObject({ '\\large': '00000040' })
    const asked: CompileRequest[] = []
    const answers: Compiled[] = [{ ok: false, pdf: null, log }, { ok: true, pdf: PDF, log: 'AXT-LINES 0 3 12.0pt 10\nAXT-END\n' }]
    const made = await layoutMarksOfPaper(paper, {
      final: false,
      compile: async (req: CompileRequest) => (asked.push(req), answers[asked.length - 1] as Compiled),
      open: async () => ({ doc: fakeDoc(), close: async () => {} }),
      OPS,
    })
    if (!('marks' in made)) throw new Error(`refused: ${made.refused}`)
    expect(made.marks.marking.switches).toMatchObject({ '\\large': '00000040' })
    // (a 4 takes the closing mark off, as a 1 or a 2 does: the command is switched)
    expect(switchedOf({ '\\large': '00000040', '\\cite': '00000000' })).toEqual(['\\large'])
  })
})

const IMAGE = compileImageRef()
const docker = spawnSync('docker', ['image', 'inspect', IMAGE], { stdio: 'ignore' }).status === 0
/** a compile in the pinned image: pdflatex once, or three times where it is rerun */
const compiler = (files: Map<string, Uint8Array>) => async ({ main, rerun, overrides }: CompileRequest): Promise<Compiled> => {
  const dir = mkdtempSync(join(tmpdir(), 'axt-probe-word-'))
  try {
    for (const [p, b] of [...files, ...overrides]) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), b) }
    for (let pass = 0; pass < (rerun ? 3 : 1); pass++) {
      try { execFileSync('docker', ['run', '--rm', '--network', 'none', '-v', `${dir}:/work`, '-w', '/work', IMAGE, 'pdflatex', '-interaction=nonstopmode', main], { stdio: 'pipe', timeout: 300_000 }) } catch { /* errors are TeX's, in its log */ }
    }
    const read = (f: string) => { try { return readFileSync(join(dir, f)) } catch { return null } }
    const stem = main.replace(/\.tex$/, '')
    const pdf = read(`${stem}.pdf`)
    return { ok: !!pdf, pdf: pdf ? new Uint8Array(pdf) : null, log: read(`${stem}.log`)?.toString('latin1') ?? '' } as Compiled
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
const open = async (bytes: Uint8Array) => {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 })
  const doc = await task.promise
  return { doc, close: () => task.destroy() }
}
const made = async (pkg: boolean) => {
  const paper = paperOf(pkg)
  const files = new Map([['main.tex', enc(body(pkg))], ...(pkg ? ([['ours.sty', enc(STYLE)]] as [string, Uint8Array][]) : [])])
  return layoutMarksOfPaper(paper, { final: false, compile: compiler(files), open, OPS })
}

describe.skipIf(!docker)('the probe\'s code 4 in TeX itself (the pinned image)', () => {
  it('TeX answers 4 for \\large before a word; today\'s maker reads the marks, every unit where the paper without the redefinition has it', async () => {
    const own = await made(true), plain = await made(false)
    if (!('marks' in own)) throw new Error(`refused: ${own.refused}`)
    if (!('marks' in plain)) throw new Error(`refused: ${plain.refused}`)
    expect(own.marks.marking.switches?.['\\large']).toBe('00000040')
    // (the redefinition sets the same size: each unit's marks where the plain paper's are)
    expect(own.unitMarks).toEqual(plain.unitMarks)
    expect(own.unitMarks?.size).toBeGreaterThan(0)
  }, 600_000)
})
