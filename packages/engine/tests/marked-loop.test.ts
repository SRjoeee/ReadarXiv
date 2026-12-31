// The marked compile (compile/paper.ts markedOfPaper) on compile doubles: no TeX runs, every answer is written here.
//   - its passes: the first a draft of the marked files, every later one the whole page, each given every file the passes before it
//     wrote, until a pass writes back what it was given: that pass is the marks' PDF, their log and the base page
//   - the blank pixel a full pass of the first compile writes for each of the paper's bitmaps; one that does not run through with
//     it is no pass
//   - its one test, and what follows where it fails: TeX came to the document's end with arXiv's pages; else the units on the lines
//     TeX's errors name are written as the paper has them and the paper is compiled once more; else it is refused with the verdict
//     by which a host hands it to another TeX Live tree
import { describe, expect, it } from 'vitest'
import { DRIVER_OUTPUT_MARK } from '../src/compile/base.ts'
import {
  BLANK_BITMAPS,
  BLANK_PNG,
  type Compiled,
  type CompileRequest,
  DRAFT_OPTION,
  NO_DRIVER_GROUP,
  openPaper,
} from '../src/compile/live.ts'
import { madeBibliography, type Marked, type MarkedCompileOptions, markedOfPaper } from '../src/compile/paper.ts'
import { lastTexLog } from '../src/source/latex-front.ts'

const enc = (s: string) => new TextEncoder().encode(s)
const dec = (b: Uint8Array | null | undefined) => new TextDecoder().decode(b ?? new Uint8Array(0))
const FIRST = 'We use the method of \\cite{a} as in Section~\\ref{s} here.',
  SECOND = 'Another paragraph of words.'
const SOURCE = `\\documentclass{article}\n\\begin{document}\n${FIRST}\n\n${SECOND}\n\\end{document}\n`
const readme = (compiler: string) =>
  JSON.stringify({ sources: [{ usage: 'toplevel', filename: 'main.tex' }], process: { compiler } })
const files = (o: Record<string, string>) =>
  new Map(Object.entries(o).map(([p, t]): [string, Uint8Array] => [p, enc(t)]))
const paperOf = (more: Record<string, string> = {}) => openPaper(files({ 'main.tex': SOURCE, ...more }))
const TEX = 'This is pdfTeX, Version 3.141592653-2.6-1.40.27 (TeX Live 2025) (preloaded format=pdflatex)\n'
const PROBE_LOG = `${TEX}LAYOUT-PROBE 1 lineskip 1.0pt 0.0pt\n`
const LINES = 'AXT-SKIPS 0 3pt 0.0pt\n'
/** a log TeX wrote to the document's end, `body` before its end line */
const logOf = (body = '', pages = 1) =>
  `${TEX}${body}AXT-END\nOutput written on main.pdf (${pages} pages, 999 bytes).\n`
const DAY = 1_760_531_400
const AUX = '\\relax \n\\newlabel{s}{{1}{1}}\n'
const AUX2 = '\\relax \n\\newlabel{s}{{1}{2}}\n'
const P2 = enc('%PDF-1.7 pass 2'),
  P3 = enc('%PDF-1.7 pass 3')
/** a draft's answer: TeX ran to the document's end, no PDF, the files it wrote */
const draftOf = (o: Record<string, string> = { 'main.aux': AUX }, log = logOf()): Compiled => ({
  ok: true,
  pdf: null,
  log,
  files: files(o),
})
/** a full pass's answer: its PDF, its log, the files it wrote */
const fullOf = (o: Record<string, string> = { 'main.aux': AUX }, pdf = P2, log = logOf(LINES)): Compiled => ({
  ok: true,
  pdf,
  log,
  files: files(o),
})
/** the marked compile of `paper` on DAY: the probe answered, then `answers` in order; what it asked, and what it made */
const run = async (
  paper: ReturnType<typeof paperOf>,
  answers: (Compiled | Error)[],
  o: Partial<MarkedCompileOptions> = {},
): Promise<{ asked: CompileRequest[]; made: Marked }> => {
  const asked: CompileRequest[] = [],
    all = [{ ok: true, log: PROBE_LOG }, ...answers]
  const compile = async (q: CompileRequest): Promise<Compiled> => {
    asked.push(q)
    const a = all[asked.length - 1]
    if (!a || a instanceof Error) throw a ?? new Error('not asked for')
    return a
  }
  return { asked, made: await markedOfPaper(paper, { compile, sourceDate: DAY, ...o }) }
}
/** a request's files as [path, text], by path; its main file; itself without its files */
const sorted = (q: CompileRequest | undefined) =>
  [...(q?.overrides ?? new Map<string, Uint8Array>())]
    .map(([p, b]) => [p, dec(b)])
    .sort((a, b) => (a[0]! < b[0]! ? -1 : 1))
const main = (q: CompileRequest | undefined) => dec(q?.overrides.get('main.tex'))
const shape = (q: CompileRequest | undefined) => {
  const { overrides: _, ...rest } = q ?? ({} as CompileRequest)
  return rest
}
/** the main file a full pass is given: the marked one's with graphicx's draft line made NO_DRIVER_GROUP's, one line for one */
const fullMain = (marked: string) => {
  expect(marked.startsWith(`${DRAFT_OPTION}\n`)).toBe(true)
  return `${NO_DRIVER_GROUP}\n${marked.slice(DRAFT_OPTION.length + 1)}`
}
const pdfOf = (m: Marked) => {
  if (!('pdf' in m)) throw new Error(`refused: ${m.refused} ${m.why ?? ''}`)
  return m
}

describe('the passes', () => {
  it('the first a draft of the marked files, the second the whole page over what the first wrote; it writes that back, and is the marks and the base page at once', async () => {
    const { asked, made } = await run(paperOf(), [draftOf(), fullOf()])
    expect(asked).toHaveLength(3)
    // (the draft: BibTeX after it, since the paper ships no bibliography; no request asks a host for a pass of its own)
    const each = { main: 'main.tex', engine: 'pdflatex', rerun: false, files: true, sourceDate: DAY }
    expect(shape(asked[1])).toEqual({ ...each, bibtex: true, draft: true })
    expect(shape(asked[2])).toEqual({ ...each, bibtex: false, draft: false })
    expect(main(asked[1])).toContain('\\axtmark{0s}')
    expect(sorted(asked[2])).toEqual([
      ['main.aux', AUX],
      ['main.tex', fullMain(main(asked[1]))],
    ])
    const m = pdfOf(made)
    expect(m.pdf).toBe(P2)
    expect(m.log).toBe(lastTexLog(logOf(LINES)))
    expect(m.base).toEqual({ pdf: P2, log: m.log })
    expect(m).not.toHaveProperty('unmarked')
    // (the raw log the probe's answers were read from, for its other readers)
    expect(m.probeLog).toBe(lastTexLog(PROBE_LOG))
  })

  it('one that wrote other files than it was given is followed by another over them', async () => {
    const { asked, made } = await run(paperOf(), [
      draftOf(),
      fullOf({ 'main.aux': AUX2 }),
      fullOf({ 'main.aux': AUX2 }, P3),
    ])
    expect(asked.slice(1).map((q) => dec(q.overrides.get('main.aux')))).toEqual(['', AUX, AUX2])
    expect(pdfOf(made)).toMatchObject({ pdf: P3, base: { pdf: P3 } })
  })

  it('five in all: a paper whose files never settle is the fifth', async () => {
    const moving = (n: number) => fullOf({ 'main.aux': `\\relax \n\\newlabel{s}{{1}{${n}}}\n` }, enc(`%PDF pass ${n}`))
    const { asked, made } = await run(paperOf(), [draftOf(), moving(2), moving(3), moving(4), moving(5)])
    expect(asked).toHaveLength(6)
    expect(dec(pdfOf(made).pdf)).toBe('%PDF pass 5')
  })

  it("each is given every file the passes before it wrote, the latest copy of each, over the paper's own and never over the marked ones", async () => {
    const paper = paperOf({ 'extra.sty': "% the paper's own\n" })
    const { asked } = await run(paper, [
      draftOf({ 'main.aux': AUX, 'main.toc': '', 'extra.sty': "% the paper's filecontents\n", 'main.tex': '% TeX\n' }),
      fullOf({ 'main.aux': AUX, 'main.toc': 'T2\n' }),
      fullOf({ 'main.aux': AUX, 'main.toc': 'T2\n' }),
    ])
    expect(sorted(asked[3])).toEqual([
      ['extra.sty', "% the paper's filecontents\n"],
      ['main.aux', AUX],
      ['main.tex', fullMain(main(asked[1]))],
      ['main.toc', 'T2\n'],
    ])
  })

  it("a list that differs by a babel name's marks alone is the same; a changed label is another", async () => {
    const toc = (name: string) =>
      `\\relax \n\\@writefile{toc}{\\contentsline {section}{\\numberline {1}${name}}{1}{section.1}}\n`
    const named = toc('\\protect \\axtnma {contentsname}Contents\\protect \\axtnmb {contentsname}')
    const same = await run(paperOf(), [draftOf({ 'main.aux': toc('Contents') }), fullOf({ 'main.aux': named })])
    expect(same.asked).toHaveLength(3)
    const label = { 'main.aux': `${named}\\newlabel{s}{{1}{2}}\n` }
    const other = await run(paperOf(), [draftOf({ 'main.aux': toc('Contents') }), fullOf(label), fullOf(label)])
    expect(other.asked).toHaveLength(4)
  })

  it('BibTeX runs again only where what it reads changed; not at all for a paper that ships its bibliography', async () => {
    const cited = (...keys: string[]) => ({
      'main.aux': `\\relax \n${keys.map((k) => `\\citation{${k}}\n`).join('')}\\bibdata{refs}\n\\bibstyle{plain}\n`,
    })
    const bbl = (...keys: string[]) =>
      `\\begin{thebibliography}{1}\n${keys.map((k) => `\\bibitem{${k}} A.\n`).join('')}\\end{thebibliography}\n`
    // (an aux beside the main job's names a \\bibdata too, but writes no citation of its own: biblatex's form, whose BibTeX is
    // asked for as long as its input moves)
    const blx = { 'main1-blx.aux': '\\relax \n\\bibdata{refs}\n' }
    const control = (o: Record<string, string>) => ({
      ...blx,
      'main.aux': `${o['main.aux']}\\citation{biblatex-control}\n`,
    })
    const { asked } = await run(paperOf({ 'refs.bib': '@article{a}' }), [
      draftOf({ ...control(cited('a')), 'main.bbl': bbl('a') }),
      fullOf(control(cited('a', 'b'))),
      fullOf({ ...control(cited('a', 'b')), 'main.bbl': bbl('a', 'b') }),
      fullOf(control(cited('a', 'b'))),
    ])
    expect(asked.map((q) => q.bibtex)).toEqual([false, true, false, true, false])
    expect(dec(asked[4]!.overrides.get('main.bbl'))).toBe(bbl('a', 'b'))
    const shipped = await run(paperOf({ 'main.bbl': bbl('a') }), [
      draftOf(cited('a')),
      fullOf(cited('a', 'b')),
      fullOf(cited('a', 'b')),
    ])
    expect(shipped.asked.map((q) => q.bibtex)).toEqual([false, false, false, false])
  })

  it('a bibliography BibTeX says it could not open a .bib for is none: its .bbl is not handed on', async () => {
    const aux = { 'main.aux': `${AUX}\\citation{a}\n\\bibstyle{plain}\n\\bibdata{refs,more}\n` },
      empty = { 'main.bbl': '\\begin{thebibliography}{}\n\n\\end{thebibliography}\n' }
    const said = (blg: string) =>
      run(paperOf(), [draftOf({ ...aux, ...empty, 'main.blg': blg }), fullOf(aux)]).then(({ asked }) =>
        asked[2]!.overrides.has('main.bbl'),
      )
    expect(await said("I couldn't open database file more.bib\n---line 4 of file main.aux\n")).toBe(false)
    // (what BibTeX warns of an entry is no missing file, and a list it made short is the paper's)
    expect(await said('Warning--I didn\'t find a database entry for "a"\n')).toBe(true)
  })

  it("the files of the bibliography's own pass are given to the first, and to every later one those no pass wrote again", async () => {
    const aux = '\\relax \n\\citation{a}\n\\bibstyle{plain}\n\\bibdata{refs}\n',
      bbl = '\\begin{thebibliography}{1}\n\n\\bibitem{a}\nA.~Author.\n\\newblock A title.\n\n\\end{thebibliography}\n'
    const paper = paperOf({
      'main.tex': SOURCE.replace('\\end{document}', '\\bibliography{refs}\n\\end{document}'),
      'refs.bib': '@article{a}',
    })
    const wrote = files({ 'main.aux': aux, 'main.bbl': bbl, 'main.out': 'from the bibliography pass\n' })
    const r = await madeBibliography(paper, {
      compile: async () => ({ ok: true, pdf: null, log: logOf(), files: wrote }),
    })
    if (!('paper' in r)) throw new Error(`kept: ${r.kept}`)
    expect(r.files).toBe(wrote)
    const { asked } = await run(r.paper, [draftOf(), fullOf()], { carried: r.files })
    expect(asked.slice(1).map((q) => dec(q.overrides.get('main.aux')))).toEqual([aux, AUX])
    expect(asked.slice(1).map((q) => dec(q.overrides.get('main.out')))).toEqual(
      Array(2).fill('from the bibliography pass\n'),
    )
    // (the marked files are the pass's own: the main one, and the .bbl that pass made, which is a shipped one from then on)
    expect(main(asked[1])).toContain(DRAFT_OPTION)
    for (const q of asked.slice(1)) {
      expect(q.bibtex).toBe(false)
      expect(dec(q.overrides.get('main.bbl'))).toMatch(/\\bibitem\{a\}[\s\S]*\\axtmark\{\d+s\}/)
    }
  })

  it('under latex, a base page only where the driver said what it could not draw, and drew all', async () => {
    const paper = () => paperOf({ '00README.json': readme('latex') })
    const given = `${logOf(LINES)}${DRIVER_OUTPUT_MARK}\nmain.dvi -> main.pdf\n[1]\n`
    const ok = await run(paper(), [draftOf(), fullOf({ 'main.aux': AUX }, P2, given)])
    expect(pdfOf(ok.made).base).toEqual({ pdf: P2, log: lastTexLog(given) })
    const none = await run(paper(), [draftOf(), fullOf()])
    expect(pdfOf(none.made).base).toMatchObject({ refused: 'final' })
  })
})

describe('a full pass writes a blank pixel in the place of each bitmap (live.ts BLANK_BITMAPS)', () => {
  const holding = (picture = 'fig/a.PNG', compiler = 'pdflatex') =>
    paperOf({ '00README.json': readme(compiler), [picture]: 'a photograph', 'fig/c.pdf': 'a drawing' })
  const [pixel, bytes] = BLANK_PNG
  const moved = fullOf({ 'main.aux': AUX2 }),
    passes = [draftOf(), moved, fullOf({ 'main.aux': AUX2 }, P3)]
  /** a request as it is without the pixel: its files by path, and what else it says */
  const plain = (q: CompileRequest) => {
    const of = sorted(q).filter(([p]) => p !== pixel)
    return { ...shape(q), files: of.map(([p, text]) => [p, text!.replace(BLANK_BITMAPS, '')]) }
  }
  /** an answer of a host that gives back the pixel with the files TeX wrote */
  const whole = (c: Compiled): Compiled => ({ ...c, files: new Map([...c.files!, BLANK_PNG]) })
  const blank = (q: CompileRequest) => [main(q).split('\n')[0]!.endsWith(BLANK_BITMAPS), q.overrides.get(pixel)]

  it.each(['fig/a.PNG', 'b.jpg', 'c.jpeg'])(
    "each is given the hook on its first line and the pixel, and is else what it is for a paper of no bitmap; the probe and the draft are not; no file of the paper's is replaced (%s)",
    async (picture) => {
      const { asked, made } = await run(holding(picture), [passes[0]!, ...passes.slice(1).map(whole)])
      const none = await run(holding('a.eps'), passes)
      expect(asked.map(blank)).toEqual([
        [false, undefined],
        [false, undefined],
        [true, bytes],
        [true, bytes],
      ])
      expect(main(asked[2]).startsWith(`${NO_DRIVER_GROUP}${BLANK_BITMAPS}\n`)).toBe(true)
      expect(none.asked.map((q) => q.overrides.has(pixel))).toEqual(Array(4).fill(false))
      expect(asked.map(plain)).toEqual(none.asked.map((q) => ({ ...shape(q), files: sorted(q) })))
      for (const q of asked) expect(q.overrides.has(picture)).toBe(false)
      expect(pdfOf(made)).toMatchObject({ pdf: P3, base: { pdf: P3 } })
    },
  )

  /** a request whole, and a result without its times */
  const entire = (q: CompileRequest) => ({ ...shape(q), files: sorted(q) })
  const result = (m: Marked) => ({ ...m, ms: null })
  /** what a full pass gives that writes other files than the one before it: the `n`th's PDF, and the label it wrote */
  const moving = (n: number) => fullOf({ 'main.aux': `\\relax \n\\newlabel{s}{{1}{${n}}}\n` }, enc(`%PDF pass ${n}`))
  /** a pass that did not run through: it wrote half its files */
  const died = (log: string, pdf: Uint8Array | null = null) =>
    whole({ ok: true, pdf, log, files: files({ 'main.aux': '\\relax \n\\newlab', 'main.toc': 'half' }) })
  const SILENT = `${TEX}(./main.tex [1]`

  it.each([
    ['without a word', died(SILENT)],
    [
      "after an error of the paper's own, which TeX passed",
      died(`${TEX}! LaTeX Error: Unknown float option \`H'.\n\nl.4 ${FIRST}\n\n(./main.tex [1]`),
    ],
    ["at the document's end, where TeX reads its fonts' files", died(`${TEX}AXT-END\n`)],
    ['with the pages it had written', died(SILENT, P2)],
    ['a host that says so', { ...died(SILENT), ok: false }],
  ])(
    'one that does not run through is made again over the same input: the next request is to the byte the same but for the hook and the pixel (%s)',
    async (_, dead) => {
      const { asked, made } = await run(holding(), [draftOf(), dead, ...passes.slice(1)])
      const none = await run(holding('a.eps'), passes)
      expect(asked.map((q) => q.overrides.has(pixel))).toEqual([false, false, true, false, false])
      expect(entire(asked[3]!)).toEqual(plain(asked[2]!))
      // (and here, where no pass before it held the pixel, the one a paper of no bitmap is asked for)
      expect(asked.toSpliced(2, 1).map(entire)).toEqual(none.asked.map(entire))
      expect(result(made)).toEqual(result(none.made))
    },
  )

  it.each([2, 3, 4, 5])(
    'nor is it counted: a paper whose files never settle has five passes of its own where the %sth is made again, and the fifth is what is handed on',
    async (at) => {
      const never = [draftOf(), moving(2), moving(3), moving(4), moving(5)]
      const { asked, made } = await run(
        holding(),
        never.map((c, k) => (k && k < at - 1 ? whole(c) : c)).toSpliced(at - 1, 0, died(SILENT)),
      )
      const none = await run(holding('a.eps'), never)
      // (the probe and the draft, the full passes to the one that died, and those after it, which write the paper's own)
      expect(asked.map((q) => q.overrides.has(pixel))).toEqual([0, 1, 2, 3, 4, 5, 6].map((k) => k > 1 && k <= at))
      expect(asked.slice(at + 1).map(entire)).toEqual(none.asked.slice(at).map(entire))
      expect(asked.toSpliced(at, 1).map(plain)).toEqual(none.asked.map(entire))
      expect(result(made)).toEqual(result(none.made))
      expect(dec(pdfOf(made).pdf)).toBe('%PDF pass 5')
    },
  )

  it("the paper's one compile more is asked for and unmarked by a pass that ran through, and writes the paper's own bitmaps", async () => {
    // (the pass with the pixel dies after an error on the first paragraph's line; the paper's own, on the second's)
    const line = async (words: string) => {
      const lines = main((await run(holding('a.eps'), passes)).asked[1]).split('\n'),
        n = lines.findIndex((l) => l.includes(words))
      return `! Undefined control sequence.\nl.${n + 1} ${lines[n]}\n\n`
    }
    const early = died(`${TEX}${await line('We use')}(./main.tex [1]`),
      wrong = fullOf({ 'main.aux': AUX }, P2, logOf(await line('Another'), 2))
    const again = [draftOf(), moved, fullOf({ 'main.aux': AUX2 }, P3)]
    const { asked, made } = await run(holding(), [draftOf(), early, wrong, ...again], { pages: 1 })
    const none = await run(holding('a.eps'), [draftOf(), wrong, ...again], { pages: 1 })
    expect(asked.map((q) => q.overrides.has(pixel))).toEqual([false, false, true, false, false, false, false])
    expect(asked.toSpliced(2, 1).map(entire)).toEqual(none.asked.map(entire))
    expect(result(made)).toEqual(result(none.made))
    expect(made).toMatchObject({ pdf: P3, unmarked: [1] })
    // (one that ran through with the pixel, with a page too many: the pixel may be what set it so, and the paper is still saved)
    const long = await run(holding(), [draftOf(), whole(wrong), ...again], { pages: 1 })
    expect(long.asked.map((q) => q.overrides.has(pixel))).toEqual([false, false, true, false, false, false])
    expect(long.asked.slice(3).map(entire)).toEqual(none.asked.slice(3).map(entire))
    expect(result(long.made)).toEqual(result(none.made))
  })

  it.each(['xelatex', 'lualatex', 'latex'])('none under %s', async (compiler) => {
    const { asked } = await run(holding('fig/a.PNG', compiler), passes)
    expect(asked).toHaveLength(4)
    for (const q of asked) expect(blank(q)).toEqual([false, undefined])
  })

  it('the hook is one line, which TeX reads whole and which leaves @ as it was', () => {
    expect(BLANK_BITMAPS).not.toMatch(/[\r\n%]/)
    expect(BLANK_BITMAPS.split('{')).toHaveLength(BLANK_BITMAPS.split('}').length)
    expect(BLANK_BITMAPS).toMatch(/^\\makeatletter.*\\makeatother$/)
  })
})

describe('the first pass asks TeX what the macros of the paper set where the document uses them', () => {
  const asking = () =>
    paperOf({
      'main.tex':
        '\\documentclass{article}\n\\newcommand\\nada{}\n\\begin{document}\nWords \\nada{} here.\n\\end{document}\n',
    })
  /** a draft's log with the ask of sample 0 listed as TeX lists a box of nothing */
  const answered = logOf(
    ['LAYOUT-PROBE 1 ink-at 0', '> \\box74=', '\\hbox(0.0+0.0)x0.0', '', '! OK.', 'LAYOUT-PROBE 1 ink-end 0', ''].join(
      '\n',
    ),
  )
  const pointed = /\\axtpma\{p\d+\.\d+a\}\\nada\{\}/
  const inkless = (m: Marked) => [...(pdfOf(m).options.inkless as Iterable<string>)]

  it('and no later pass; what it answers replaces what the probe did', async () => {
    const silent = await run(asking(), [draftOf(), fullOf()])
    expect(main(silent.asked[1])).toContain('\\axtask{0}{\\nada{}}')
    expect(main(silent.asked[2])).not.toContain('axtask')
    // (no answer: a point opens the macro in every pass)
    expect(main(silent.asked[2])).toMatch(pointed)
    expect(inkless(silent.made)).toEqual([])
    // (TeX set nothing where it is used: no point)
    const said = await run(asking(), [draftOf({ 'main.aux': AUX }, answered), fullOf()])
    expect(main(said.asked[1])).toMatch(pointed)
    expect(main(said.asked[2])).not.toMatch(pointed)
    expect(inkless(said.made)).toEqual(['\\nada{}'])
  })

  it('a first pass that does not come to the end with them is asked again without, and nothing it answered is taken', async () => {
    const dead = { ...draftOf({}, `${TEX}(That makes 100 errors; please try again.)\n`) }
    const { asked, made } = await run(asking(), [dead, draftOf({ 'main.aux': AUX }, answered), fullOf()])
    expect(asked.map((q) => main(q).includes('axtask'))).toEqual([false, true, false, false])
    expect(shape(asked[2])).toEqual(shape(asked[1]))
    expect(inkless(made)).toEqual([])
    // (it is one of the five, as the full pass that is made again without the blank pixel is not)
    const never = [2, 3, 4, 5].map((n) =>
      fullOf({ 'main.aux': `\\relax \n\\newlabel{s}{{1}{${n}}}\n` }, enc(`%PDF pass ${n}`)),
    )
    const five = await run(asking(), [dead, draftOf(), ...never])
    expect(five.asked).toHaveLength(6)
    expect(dec(pdfOf(five.made).pdf)).toBe('%PDF pass 4')
  })

  // (a class that writes a macro's argument to a file as it stands copies the ask with the piece after it, each control word with a
  // space after it, as TeX's \write prints one: no later pass defines \axtask, and one that read it back would stop there)
  it("an ask a class wrote into a file is taken out before the next pass reads it; what is no ask of this pass's stays", async () => {
    const wrote = (ask: string) => `\\relax \n\\gotmail{Ada Quill ${ask}\\nada {}}\n`
    const next = async (o: Record<string, string>, p: string) => {
      const { asked } = await run(asking(), [draftOf(o), fullOf(), fullOf()])
      return dec(asked[2]!.overrides.get(p))
    }
    expect(await next({ 'main.aux': wrote('\\axtask {0}{\\nada {}}') }, 'main.aux')).toBe(wrote(''))
    // (a file the first pass alone writes)
    expect(await next({ 'main.aux': AUX, 'main.mail': wrote('\\axtask {0}{\\nada {}}') }, 'main.mail')).toBe(wrote(''))
    for (const other of ['\\axtask {3}{\\nada {}}', '\\axtask {0}{\\kw {}}'])
      expect(await next({ 'main.aux': wrote(other) }, 'main.aux')).toBe(wrote(other))
  })
})

describe('where the marked paper is not the paper, it is compiled once more without the marks at the errors', () => {
  /** a log of a pass that stopped at an error of line `n` of the marked main file, which TeX shows up to `said` */
  const stoppedAt = (n: number, said: string) =>
    `${TEX}! Missing number, treated as zero.\n<to be read again> \n                   \\axtmark \nl.${n} ${said}\n                   \nA number should have been here.\n\n! Emergency stop.\n`
  /** the line of the marked main file that holds `words`, and its text up to them and through them */
  const marked = async (words: string) => {
    const { asked } = await run(paperOf(), [draftOf(), fullOf()])
    const lines = main(asked[1]).split('\n'),
      k = lines.findIndex((l) => l.includes(words))
    return { n: k + 1, said: lines[k]!.slice(0, lines[k]!.indexOf(words) + words.length) }
  }

  it('the unit on the line TeX shows is written as the paper has it, no babel name is marked, and every other unit is', async () => {
    const { n, said } = await marked('Another')
    const { asked, made } = await run(paperOf(), [
      draftOf({ 'main.aux': AUX }, stoppedAt(n, said)),
      draftOf(),
      fullOf(),
    ])
    expect(main(asked[1])).toContain('\\axtmark{1s}')
    for (const q of asked.slice(2)) {
      expect(main(q).split('\n')[n - 1]).toBe(SECOND)
      expect(main(q)).toContain('\\axtmark{0s}')
      expect(main(q)).toContain('\\let\\axt@nmall\\relax')
    }
    expect(pdfOf(made)).toMatchObject({ pdf: P2, unmarked: [1] })
  })

  it('a line a paper writes to the log, and one that does not read as TeX shows it, name no unit', async () => {
    const { n, said } = await marked('Another')
    for (const log of [
      `${TEX}l.${n} ${said}\n! Emergency stop.\n\n`,
      `${TEX}! Emergency stop.\n\nl.${n} ${said}\n`,
      stoppedAt(n, 'other words'),
    ]) {
      const { asked, made } = await run(paperOf(), [draftOf({ 'main.aux': AUX }, log), draftOf(), fullOf()])
      expect(main(asked[2])).toContain('\\axtmark{1s}')
      expect(pdfOf(made)).not.toHaveProperty('unmarked')
    }
  })

  it("the line TeX's own error names, whatever a paper writes to the log after it in the form of a package's error", async () => {
    const first = await marked('We use'),
      second = await marked('Another')
    const log = `${stoppedAt(first.n, first.said).replace('! Emergency stop.\n', '')}Type  H <return>  for immediate help.\nl.${second.n} ${second.said}\n\n! Emergency stop.\n`
    const { asked, made } = await run(paperOf(), [draftOf({ 'main.aux': AUX }, log), draftOf(), fullOf()])
    expect(main(asked[2])).toContain('\\axtmark{1s}')
    expect(main(asked[2])).not.toContain('\\axtmark{0s}')
    expect(pdfOf(made)).toMatchObject({ unmarked: [0] })
  })

  it("a line a package's message names in the words of TeX's open conditional is not where the error stopped", async () => {
    const first = await marked('We use'),
      second = await marked('Another')
    const log = `${TEX}! Package ours Error: Some text was ignored after line ${first.n}.\n\nType  H <return>  for immediate help.\nl.${second.n} ${second.said}\n\n! Emergency stop.\n`
    const { asked, made } = await run(paperOf(), [draftOf({ 'main.aux': AUX }, log), draftOf(), fullOf()])
    expect(main(asked[2])).toContain('\\axtmark{0s}')
    expect(main(asked[2])).not.toContain('\\axtmark{1s}')
    expect(pdfOf(made)).toMatchObject({ unmarked: [1] })
  })

  it("the same where TeX comes to the end with other pages than arXiv's; an error on a page that is arXiv's is no fault", async () => {
    const { n, said } = await marked('Another')
    const error = `! Undefined control sequence.\nl.${n} ${said}\n\n`
    const one = await run(paperOf(), [draftOf(), fullOf({ 'main.aux': AUX }, P2, logOf(error, 2))], { pages: 2 })
    expect(one.asked).toHaveLength(3)
    expect(pdfOf(one.made)).not.toHaveProperty('unmarked')
    const two = await run(
      paperOf(),
      [
        draftOf(),
        fullOf({ 'main.aux': AUX }, P2, logOf(error, 3)),
        draftOf(),
        fullOf({ 'main.aux': AUX }, P3, logOf('', 2)),
      ],
      { pages: 2 },
    )
    expect(pdfOf(two.made)).toMatchObject({ pdf: P3, unmarked: [1] })
  })

  it("several toplevel sources: the first file's pages are arXiv's first, never more", async () => {
    const paper = () =>
      paperOf({
        '00README.json': JSON.stringify({
          sources: ['main.tex', 'more.tex'].map((filename) => ({ usage: 'toplevel', filename })),
          process: { compiler: 'pdflatex' },
        }),
        'more.tex': SOURCE,
      })
    const fewer = await run(paper(), [draftOf(), fullOf()], { pages: 3 })
    expect(pdfOf(fewer.made).pdf).toBe(P2)
    const long = [draftOf(), fullOf({ 'main.aux': AUX }, P2, logOf('', 4))]
    expect((await run(paper(), [...long, ...long], { pages: 3 })).made).toMatchObject({
      refused: 'compile',
      own: { ran: true, short: false, long: true },
    })
  })

  it('refused where that is not the paper either, with what TeX said last and the verdict a host hands it on by', async () => {
    const stop = draftOf({}, `${TEX}! Undefined control sequence.\nl.7 \\foo\n\n! Emergency stop.\n`)
    const dead = await run(paperOf(), [stop, stop], { tried: ['2023'] })
    expect(dead.asked).toHaveLength(3)
    expect(dead.made).toEqual({
      refused: 'compile',
      why: 'on TeX Live 2023 or 2025 the paper (article) does not run through: ! Undefined control sequence. (l.7 \\foo)',
      own: { ran: false, short: false, tree: '2025' },
      ms: { probe: expect.any(Number), compile: expect.any(Number) },
    })
    const short = [draftOf(), fullOf()]
    expect((await run(paperOf(), [...short, ...short], { pages: 2 })).made).toMatchObject({
      why: "on TeX Live 2025 the paper (article) makes 1 pages, arXiv's PDF has 2",
      own: { ran: true, short: true, tree: '2025' },
    })
  })
})
