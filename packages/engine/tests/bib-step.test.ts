// The bibliography step of a package that ships no `<job>.bbl` (PDF-READER §19.13): arXiv's converter's, read from what the
// first pass wrote (github.com/arXiv/submission-tools, tex_to_pdf_converters.py _determine_bib_bbl_processor): biblatex's jobs each,
// else BibTeX once, on the main job, where its own aux names a style and a .bib; another aux's \bibdata is no job. The auxes
// below are what TeX writes of small documents of our own.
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
/** what biblatex writes under BibTeX: each section's aux, and the control file every one of them names */
const blxAux = (style: string, cited: string, suffix = '-blx') =>
    `\\relax\n\\bibstyle{${style}}\n\\bibdata{main${suffix},refs}\n\\citation{biblatex-control}\n${cited}`,
  CONTROL =
    '@Comment{$ biblatex control file $}\n@Comment{$ biblatex bcf format version 3.11 $}\n\n@Control{biblatex-control,\n  options = {3.11:0:0:1:0:1:1:0:0:0:0:1:3:1:3:1:0:0:3:1:79:+:+:nty},\n}\n'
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
      'a \\bibdata with a command after it on its line, which arXiv reads no name from',
      { 'main.aux': `\\relax \n${CITE}${STYLE}\\bibdata{refs}\\relax \n`, 'main.bbl': BBL },
      null,
    ],
    [
      "a biblatex in a run.xml's CDATA, the main job's style another",
      {
        'main.aux': MAIN,
        'app.aux': OTHER,
        'main.bbl': BBL,
        'main.run.xml':
          '<requests version="1.0">\n  <external package="other" priority="5" active="0">\n    <generic><![CDATA[<external package=\'biblatex\'>]]></generic>\n  </external>\n</requests>\n',
      },
      BBL,
    ],
    [
      "multibib over a style of the paper's own named biblatex",
      { 'main.aux': `\\relax \n${CITE}\\bibstyle{biblatex}\n${DATA}`, 'app.aux': OTHER, 'main.bbl': BBL },
      BBL,
    ],
    [
      "a database of the paper's own named main-blx.bib",
      { 'main.aux': MAIN, 'app.aux': OTHER, 'main-blx.bib': '@article{a,title={A}}\n', 'main.bbl': BBL },
      BBL,
    ],
    [
      "another aux in biblatex's form, no control entry cited in the main job's: the main job's decides",
      { 'main.aux': MAIN, 'old.aux': blxAux('biblatex', CITE), 'main.bbl': BBL },
      BBL,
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
  const CONTEXT = '\\abx@aux@refcontext{nty/global//global/global/global}\n',
    BIBER = { 'main.bcf': '<bcf:controlfile/>', 'main.bbl': '% $ biblatex auxiliary file $\n' }
  it.each([
    ['alone', ''],
    ["beside a \\bibdata another package writes in the main job's aux", DATA],
  ])("biber's one job %s: the loop's own, its .bbl carried", async (_, data) => {
    const { after, made } = await loop({ 'main.aux': `\\relax \n${CONTEXT}${data}`, ...BIBER })
    expect(made.cm).not.toHaveProperty('fallback')
    expect(bblOf(after[0])).toBe(BIBER['main.bbl'])
  })
  // (one section after another, and the second on a page of its own: the same auxes)
  const sections = (style: string, suffix = '-blx') => ({
    [`main${suffix}.bib`]: CONTROL,
    'main.aux': blxAux(style, CONTEXT, suffix),
    [`main1${suffix}.aux`]: blxAux(style, CITE, suffix),
    [`main2${suffix}.aux`]: blxAux(style, '\\citation{b}\n', suffix),
    'main.bbl': BIBER['main.bbl'],
  })
  it.each([
    ['several refsections under BibTeX', sections('biblatex')],
    ["the same, biblatex's style under a name of the class's own", sections('journal')],
    ["the same, under a suffix of the paper's own (\\blxauxsuffix)", sections('biblatex', '-refs')],
    ["biber's beside another aux's \\bibdata", { 'main.aux': `\\relax \n${CONTEXT}`, 'app.aux': MAIN, ...BIBER }],
  ])('%s: latexmk, a program an aux', async (_, wrote: Record<string, string>) => {
    // (a page more than arXiv's each time: the loop's, the guard's attempts, the unmarked original)
    const { after, made } = await loop(wrote, 2, { pages: 1 })
    expect(made.cm).toMatchObject({ fallback: 'aux-jobs' })
    expect(after.length).toBeGreaterThan(1)
    for (const q of after) {
      expect([q.rerun, q.bibtex]).toEqual([true, null])
      expect([...q.overrides.keys()]).toEqual(['main.tex'])
    }
    const { kept } = (await madeBibliography(paperOf(), {
      compile: async () => ({ ok: true, log: log(), files: mapOf(wrote) }),
    })) as { kept: string }
    expect(kept).toBe('aux-jobs')
  })
})
