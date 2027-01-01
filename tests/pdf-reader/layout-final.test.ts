import { describe, expect, it } from 'vitest'
import { markedOfPaper } from '../../packages/engine/src/compile/paper.ts'
import { DRIVER_OUTPUT_MARK, DRIVER_OUTPUT_TRUNCATED, driverOutputGiven, driverOutputTruncated } from '../../packages/engine/src/compile/base.ts'
import { type Compiled, type CompileRequest, DRAFT_OPTION, NO_DRIVER_GROUP, openPaper } from '../../packages/engine/src/compile/live.ts'

// The marked compile's last pass as the base page (compile/paper.ts baseOf): the line that heads its main file whatever the engine,
// and, under latex, what dvipdfmx said it could not draw. The passes are packages/engine/tests/marked-loop.test.ts's

const enc = (s: string) => new TextEncoder().encode(s)
const dec = (b: Uint8Array | undefined) => new TextDecoder().decode(b ?? new Uint8Array(0))
const SOURCE = '\\documentclass{article}\n\\usepackage{url}\n\\begin{document}\nA first paragraph, see \\url{https://example.org}.\n\nAnother paragraph of words.\n\\end{document}\n'
const paperIn = (compiler: string, source = SOURCE) => openPaper(new Map([['main.tex', enc(source)], ['00README.json', enc(JSON.stringify({ sources: [{ usage: 'toplevel', filename: 'main.tex' }], process: { compiler } }))]]))
const TEX = 'This is pdfTeX, Version 3.141592653-2.6-1.40.27 (TeX Live 2025) (preloaded format=pdflatex)\n'
const LOG = `${TEX}AXT-END\nOutput written on main.pdf (3 pages, 9999 bytes).\n`
const PDF = enc('%PDF-1.7 the last pass')
const files = new Map([['main.aux', enc('\\relax\n')]])
/** what dvipdfmx says of a PSTricks picture it cannot draw (a review's latex paper, the driver's terminal after the TeX log) */
const PSTRICKS_FAILED = [
  'main.dvi -> main.pdf', '[1',
  'dvipdfmx:warning: Unknown token "load"', 'dvipdfmx:warning: Interpreting PS code failed!!! Output might be broken!!!',
  'dvipdfmx:warning: Interpreting special command ps: (ps:) failed.', 'dvipdfmx:warning: >> at page="1" position="(133.768, 667.198)" (in PDF)',
  'dvipdfmx:warning: >> xxx "ps: /pssetRGBcolor /setrgbcolor load def /pssetCMYKcolor /se..."',
  'dvipdfmx:warning: >> Reading special command stopped around >>def /pssetCMYKcolor /setcmykcolor load def /pssetGraycolor /...<<',
  'dvipdfmx:warning: Unknown token "tx@Dict"', 'dvipdfmx:warning: Interpreting PS code failed!!! Output might be broken!!!',
  'dvipdfmx:warning: Interpreting special command ps: (ps:) failed.', 'dvipdfmx:warning: >> at page="1" position="(133.768, 667.198)" (in PDF)',
  'dvipdfmx:warning: >> xxx "ps:tx@Dict begin  gsave STV CP T /ps@rot 0 def grestore  end"',
  'dvipdfmx:warning: >> Reading special command stopped around >>begin  gsave STV CP T /ps@rot 0 def grestore  end<<', ']', '',
].join('\n')
/** what dvipdfmx says of hyperref's dvips driver's specials (2608.22687: 2,784 of them, every one `SDict begin`): links, no ink */
const HYPERREF_FAILED = [
  'dvipdfmx:warning: Unknown token "SDict"', 'dvipdfmx:warning: Interpreting PS code failed!!! Output might be broken!!!',
  'dvipdfmx:warning: Interpreting special command ps: (ps:) failed.', 'dvipdfmx:warning: >> at page="1" position="(72, 720)" (in PDF)',
  'dvipdfmx:warning: >> xxx "ps:SDict begin H.S end"', 'dvipdfmx:warning: >> Reading special command stopped around >>begin H.S end<<',
  'dvipdfmx:warning: Unknown token "SDict"', 'dvipdfmx:warning: Interpreting PS code failed!!! Output might be broken!!!',
  'dvipdfmx:warning: Interpreting special command ps: (ps:) failed.', 'dvipdfmx:warning: >> at page="2" position="(99.7996, 714.118)" (in PDF)',
  'dvipdfmx:warning: >> xxx "ps:SDict begin [/View [/XYZ H.V]/Dest (equation.2.1) cvn /DEST pdfmark end"', '',
].join('\n')


/** the marked compile of `paper` whose full pass logs `log`: what it was asked, and its base page */
async function run(paper: ReturnType<typeof paperIn>, log = LOG) {
  const asked: CompileRequest[] = []
  const compile = async (q: CompileRequest): Promise<Compiled> => {
    asked.push(q)
    return asked.length === 1 ? { ok: true, log: `${TEX}LAYOUT-PROBE 1 lineskip 1.0pt 0.0pt\n` } : q.draft ? { ok: true, log: LOG, files } : { ok: true, pdf: PDF, log, files }
  }
  const made = await markedOfPaper(paper, { compile })
  if (!('pdf' in made)) throw new Error(`refused: ${made.why}`)
  return { asked, base: made.base }
}

describe('the base page', () => {
  it('its main file is headed by one line that turns the pdfTeX and LuaTeX drivers\' transparency group off, whatever the engine, where the draft pass\'s has the draft option', async () => {
    // (the line as TeX reads it, written out: another line is another base page wherever a TeX Live 2025 paper includes a PDF,
    // graphics-def's 8d691483be after arXiv's tree of 2025-08-03, PIPELINE 44)
    const HEAD = String.raw`\AddToHook{file/pdftex.def/after}{\ifcsname Gread@transgroupfalse\endcsname\expandafter\let\csname Gread@transgrouptrue\expandafter\endcsname\csname Gread@transgroupfalse\endcsname\fi}` +
      String.raw`\AddToHook{file/luatex.def/after}{\ifcsname Gread@transgroupfalse\endcsname\expandafter\let\csname Gread@transgrouptrue\expandafter\endcsname\csname Gread@transgroupfalse\endcsname\fi}`
    expect(NO_DRIVER_GROUP).toBe(HEAD)
    // (one line, nothing TeX would read past it or as a comment, its groups closed, every @-name inside \csname: the line runs
    // before \makeatletter, where @ is no letter)
    expect(NO_DRIVER_GROUP).not.toMatch(/[\r\n%]/)
    expect(NO_DRIVER_GROUP.split('{').length).toBe(NO_DRIVER_GROUP.split('}').length)
    expect(NO_DRIVER_GROUP.replace(/\\(?:if)?csname [A-Za-z@]+/g, '')).not.toContain('@')
    // a main file of a hundred lines and a CRLF source: the full pass's has as many lines, each but the first the draft's
    const long = `${SOURCE.replace('\\begin{document}\n', `\\begin{document}\n${'A line of words.\n'.repeat(100)}`)}`
    for (const [source, engine] of [[SOURCE, 'pdflatex'], [SOURCE, 'lualatex'], [SOURCE, 'xelatex'], [long, 'pdflatex'], [SOURCE.replace(/\n/g, '\r\n'), 'pdflatex']] as const) {
      const { asked, base } = await run(paperIn(engine, source))
      expect(base, engine).toEqual({ pdf: PDF, log: LOG })
      const [draft, full] = asked.slice(1) as [CompileRequest, CompileRequest]
      expect(full, engine).toMatchObject({ engine, draft: false })
      const before = dec(draft.overrides.get('main.tex')).split('\n'), after = dec(full.overrides.get('main.tex')).split('\n')
      expect([before[0], after[0]], engine).toEqual([DRAFT_OPTION, HEAD])
      expect(after.slice(1), engine).toEqual(before.slice(1))
    }
  })

  it('under `latex`, none where dvipdfmx could not draw a special of the page (PSTricks), or did not say', async () => {
    // (the host's own line, then dvipdfmx's terminal: the box gives it after TeX's log)
    const said = (driver: string) => `${LOG}${DRIVER_OUTPUT_MARK}\n${driver}`
    const latex = async (log: string) => (await run(paperIn('latex'), log)).base
    expect(await latex(said(PSTRICKS_FAILED))).toEqual({ refused: 'final', why: expect.stringMatching(/^the final pass's dvipdfmx could not draw 2 specials of the page \(page 1: ps: \/pssetRGBcolor/) })
    // (hyperref's dvips driver's specials, its links and outlines, set no ink: dvipdfmx failing them loses nothing)
    for (const driver of [HYPERREF_FAILED, 'main.dvi -> main.pdf\n[1]\n']) expect(await latex(said(driver))).toMatchObject({ pdf: PDF })
    // (the output cut by the host's bound: what it could not draw past the cut is not known, hyperref's alone before it or not)
    for (const driver of [HYPERREF_FAILED, 'main.dvi -> main.pdf\n']) expect(await latex(said(`${driver}${DRIVER_OUTPUT_TRUNCATED}\n`))).toEqual({ refused: 'final', why: 'the host\'s dvipdfmx output was cut: its special failures cannot be checked' })
    expect(await latex(LOG)).toEqual({ refused: 'final', why: 'the host gave no output of the final pass\'s dvipdfmx: its log lacks the line `axt-runner: dvipdfmx output`' })
    // (pdfTeX, XeTeX and LuaTeX: arXiv's PDF is made by the same driver as ours, whatever it said, and no line is asked)
    for (const engine of ['pdflatex', 'xelatex', 'lualatex']) for (const log of [said(PSTRICKS_FAILED), LOG]) expect((await run(paperIn(engine), log)).base, engine).toMatchObject({ pdf: PDF })
  })

  it('the host\'s two lines are each a whole line of its own: the truncated one is not the mark, nor a line that holds either', () => {
    expect([DRIVER_OUTPUT_MARK, DRIVER_OUTPUT_TRUNCATED]).toEqual(['axt-runner: dvipdfmx output', 'axt-runner: dvipdfmx output truncated'])
    expect([`${LOG}${DRIVER_OUTPUT_MARK}\n`, `${LOG}${DRIVER_OUTPUT_MARK}\r\nx`, `${LOG}${DRIVER_OUTPUT_MARK} (1,204 bytes)\nx`, `${LOG}${DRIVER_OUTPUT_TRUNCATED}\n`, LOG, `x ${DRIVER_OUTPUT_MARK}`, null].map(l => driverOutputGiven(l as never))).toEqual([true, true, false, false, false, false, false])
    expect([`${DRIVER_OUTPUT_MARK}\nx\n${DRIVER_OUTPUT_TRUNCATED}\n`, `${DRIVER_OUTPUT_MARK}\nx\n`, `${DRIVER_OUTPUT_TRUNCATED}\n${DRIVER_OUTPUT_MARK}\nx`, `${DRIVER_OUTPUT_MARK}\n${DRIVER_OUTPUT_TRUNCATED} at 4 MiB`].map(driverOutputTruncated)).toEqual([true, false, false, false])
  })
})
