// The bibliography step of a package that ships no `<job>.bbl` (PDF-READER §19.13): arXiv's converter's, read from what the
// first pass wrote (github.com/arXiv/submission-tools, tex_to_pdf_converters.py _determine_bib_bbl_processor). biblatex's jobs
// are asked in `<job>.run.xml`; else BibTeX runs once, on the main job, where its own aux names a style and a .bib; another aux's
// \bibdata is no job. The auxes below are what TeX writes of small documents of our own.
import { describe, expect, it } from 'vitest'
import { type Compiled, type CompileRequest, openPaper } from '../src/compile/live.ts'
import { madeBibliography, type MarkedCompileOptions, markedOfPaper } from '../src/compile/paper.ts'

const enc = (s: string) => new TextEncoder().encode(s)
const dec = (b: Uint8Array | null | undefined) => (b ? new TextDecoder().decode(b) : null)
const mapOf = (o: Record<string, string>) =>
  new Map(Object.entries(o).map(([p, t]): [string, Uint8Array] => [p, enc(t)]))
const TEX = 'This is pdfTeX, Version 3.141592653-2.6-1.40.27 (TeX Live 2025) (preloaded format=pdflatex)\n'
const log = (pages = 1) =>
  `${TEX}LAYOUT-PROBE 1 lineskip 1.0pt 0.0pt\nAXT-END\nOutput written on main.pdf (${pages} pages, 9 bytes).\n`
const SOURCE =
  '\\documentclass{article}\n\\begin{document}\nA paragraph of words \\cite{a}.\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}\n'
const BIB = '@article{a, title={A}}\n'
const entry = (k: string) =>
  `\\begin{thebibliography}{1}\n\n\\bibitem{${k}}\nAnn Author.\n\\newblock The title of ${k}.\n\n\\end{thebibliography}\n`
const BBL = entry('a')
const paperOf = (more: Record<string, string> = {}) =>
  openPaper(mapOf({ 'main.tex': SOURCE, 'refs.bib': BIB, ...more }))
const STYLE = '\\bibstyle{plain}\n',
  DATA = '\\bibdata{refs}\n',
  CITE = '\\citation{a}\n'
const MAIN = `\\relax \n${CITE}${STYLE}${DATA}`
/** the requests biblatex writes by logreq: one an aux, biber's or BibTeX's */
const runXml = (binary: string, jobs: string[]) =>
  `<?xml version="1.0" standalone="yes"?>\n<requests version="1.0">\n${jobs
    .map(
      (j) =>
        `  <external package="biblatex" priority="5" active="0">\n    <generic>${binary}</generic>\n    <cmdline>\n      <binary>${binary}</binary>\n      <infile>${j}</infile>\n    </cmdline>\n  </external>\n`,
    )
    .join('')}</requests>\n`

/** the marked compile over a first pass that wrote `wrote` (each later pass its auxes again), every log saying `printed` pages:
 *  what it asked after the probe and that pass, and its result */
async function loop(wrote: Record<string, string>, printed = 1, o: Partial<MarkedCompileOptions> = {}) {
  const asked: CompileRequest[] = []
  const compile = async (req: CompileRequest): Promise<Compiled> => {
    asked.push(req)
    const n = asked.length
    const files = n === 2 ? wrote : Object.fromEntries(Object.entries(wrote).filter(([p]) => p.endsWith('.aux')))
    return { ok: true, pdf: req.draft ? null : enc('%PDF-1.7'), log: log(printed), files: mapOf(files), ms: 1 }
  }
  const made = await markedOfPaper(paperOf(), { compile, converge: true, ...o })
  return { after: asked.slice(2), made }
}
const bblOf = (q: CompileRequest | undefined) => dec(q?.overrides.get('main.bbl'))

describe("the main job's BibTeX alone, once, where its own aux asks it", () => {
  const OTHER = `\\relax \n\\citation{b}\n${STYLE}${DATA}`
  const cases: [string, Record<string, string>, string | null][] = [
    ['multibib', { 'main.aux': `${MAIN}\\@writefile{toc}{}\n`, 'app.aux': OTHER, 'main.bbl': BBL }, BBL],
    [
      'bibunits (no list of the main job)',
      { 'main.aux': '\\relax \n', 'bu1.aux': OTHER, 'bu2.aux': OTHER, 'main.bbl': '' },
      null,
    ],
    ['bibunits beside a main list', { 'main.aux': MAIN, 'bu1.aux': OTHER, 'main.bbl': BBL }, BBL],
    [
      'chapterbib (BibTeX reads the chapters through \\@input)',
      { 'main.aux': '\\relax \n\\@input{a.aux}\n\\@input{b.aux}\n', 'a.aux': OTHER, 'b.aux': OTHER, 'main.bbl': BBL },
      null,
    ],
    [
      'a list in an \\include',
      { 'main.aux': `\\relax \n${CITE}\\@input{sec.aux}\n`, 'sec.aux': `\\relax \n${STYLE}${DATA}`, 'main.bbl': BBL },
      null,
    ],
    [
      "the main job's style, an \\include's .bib",
      { 'main.aux': `\\relax \n${CITE}${STYLE}\\@input{sec.aux}\n`, 'sec.aux': `\\relax \n${DATA}`, 'main.bbl': BBL },
      null,
    ],
    [
      "the main job's .bib, an \\include's style",
      { 'main.aux': `\\relax \n${CITE}\\@input{sec.aux}\n${DATA}`, 'sec.aux': `\\relax \n${STYLE}`, 'main.bbl': BBL },
      null,
    ],
    [
      'an empty \\bibdata',
      {
        'main.aux': `\\relax \n${CITE}${STYLE}\\bibdata{}\n`,
        'main.bbl': '\\begin{thebibliography}{}\n\n\\end{thebibliography}\n',
      },
      null,
    ],
    [
      "REVTeX's notes alone",
      {
        'main.aux': `\\relax \n${CITE}${STYLE}\\bibdata{mainNotes}\n`,
        'mainNotes.bib': '@CONTROL{REVTEX42Control}\n@CONTROL{apsrev42Control,author="08"}\n',
        'main.bbl': '\\begin{thebibliography}{0}%\n\\end{thebibliography}%\n',
      },
      null,
    ],
    [
      "REVTeX's notes with a note in them",
      {
        'main.aux': `\\relax \n${CITE}${STYLE}\\bibdata{mainNotes}\n`,
        'mainNotes.bib': '@CONTROL{REVTEX42Control}\n@FOOTNOTE{Note1,note="A note"}\n',
        'main.bbl': BBL,
      },
      BBL,
    ],
  ]
  for (const [what, wrote, bbl] of cases)
    it(`${what}: ${bbl === null ? 'none' : "the main job's"}`, async () => {
      const { after, made } = await loop(wrote)
      expect(made).toMatchObject({ cm: { drafts: 1, marked: 1, settled: true } })
      expect(made.cm).not.toHaveProperty('fallback')
      expect(after.map((q) => [q.rerun, q.bibtex])).toEqual([[false, false]])
      expect(bblOf(after[0])).toBe(bbl)
    })

  it('every later request by the same step: the guard again, the unmarked original', async () => {
    for (const [wrote, bbl] of [
      [cases[0]![1], BBL],
      [cases[3]![1], null],
    ] as const) {
      // (a page more than arXiv's each time: the loop's, the guard's attempt, the paper's own source)
      const { after, made } = await loop(wrote, 2, { pages: 1 })
      expect(made).toMatchObject({ refused: 'compile' })
      const reruns = after.filter((q) => q.rerun)
      expect(reruns.length).toBeGreaterThan(0)
      for (const q of after) expect([q.bibtex, bblOf(q)]).toEqual([false, bbl])
    }
  })
})

describe("biblatex's jobs: today's step, unchanged", () => {
  it("biber's one job: the loop's own, its .bbl carried", async () => {
    const { after, made } = await loop({
      'main.aux': `\\relax \n\\abx@aux@refcontext{nty/global//global/global/global}\n`,
      'main.bcf': '<bcf:controlfile/>',
      'main.run.xml': runXml('biber', ['main']),
      'main.bbl': '% $ biblatex auxiliary file $\n',
    })
    expect(made.cm).not.toHaveProperty('fallback')
    expect(bblOf(after[0])).toBe('% $ biblatex auxiliary file $\n')
  })
  // (one section after another, and the second on a page of its own: the same auxes)
  const sec = (n: string) => `\\relax \n\\citation{a}\n\\bibstyle{biblatex}\n\\bibdata{main${n}-blx,refs}\n`
  const SECTIONS = {
    'main.aux': `\\relax \n\\bibstyle{biblatex}\n\\bibdata{main-blx,refs}\n`,
    'main1-blx.aux': sec('1'),
    'main2-blx.aux': sec('2'),
    'main.bbl': '% $ biblatex auxiliary file $\n',
  }
  const REQUESTS = runXml('bibtex', ['main', 'main1-blx', 'main2-blx'])
  /** every request of a paper whose first pass wrote `run.xml` so, a page more than arXiv's each time (the loop's, the guard's
   *  attempts, the unmarked original), each as the host is handed it */
  const requestsOf = async (xml: string) => {
    const { after, made } = await loop({ ...SECTIONS, 'main.run.xml': xml }, 2, { pages: 1 })
    return {
      fallback: made.cm?.fallback,
      asked: after.map((q) => ({ ...q, overrides: [...q.overrides].map(([p, b]) => [p, dec(b)]) })),
    }
  }
  it.each([
    ['as logreq writes them', REQUESTS],
    ['in single quotes', REQUESTS.replaceAll('package="biblatex"', "package='biblatex'")],
    ['with white space round the equals sign', REQUESTS.replaceAll('package="biblatex"', 'package\n = "biblatex"')],
    [
      'after another attribute, a > in it',
      REQUESTS.replaceAll('package="biblatex" priority="5"', `priority='>5' package = 'biblatex'`),
    ],
  ])('several refsections under BibTeX, their requests %s: latexmk, a BibTeX an aux', async (_, xml) => {
    const { fallback, asked } = await requestsOf(xml)
    expect(fallback).toBe('aux-jobs')
    expect(asked.length).toBeGreaterThan(1)
    for (const q of asked) {
      expect([q.rerun, q.bibtex]).toEqual([true, null])
      expect(q.overrides.map(([p]) => p)).toEqual(['main.tex'])
    }
    expect(asked).toEqual((await requestsOf(REQUESTS)).asked)
    const { kept } = (await madeBibliography(paperOf(), {
      compile: async () => ({ ok: true, log: log(), files: mapOf({ ...SECTIONS, 'main.run.xml': xml }) }),
    })) as { kept: string }
    expect(kept).toBe('aux-jobs')
  })
  it.each([
    ['in a comment', `<requests>\n<!-- <external package="biblatex"> -->\n</requests>\n`],
    ['by an attribute of another name', `<requests>\n<external data-package="biblatex">\n</external>\n</requests>\n`],
    ["inside another attribute's value", `<requests>\n<external note=' package="biblatex"'/>\n</requests>\n`],
    ["of another package's", REQUESTS.replaceAll('"biblatex"', '"other"')],
  ])('biblatex named %s is no request: the main job once', async (_, xml) => {
    const { fallback, asked } = await requestsOf(xml)
    expect(fallback).toBeUndefined()
    for (const q of asked) expect(q.bibtex).toBe(false)
  })
})
