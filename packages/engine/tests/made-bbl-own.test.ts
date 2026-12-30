// The paper's own unmarked source is compiled with the paper's own files, its job's .bbl among them, shipped or made
// (compile/guard.ts unmarkedFiles, docs/PDF-READER.md §19.13: a .bbl the compile makes is a shipped one). Every request after
// the bibliography's pass is asked with no bibliography step, so a .bbl the host's package lacks reaches TeX only in the files a
// request carries: the marked files carried it, the unmarked original did not, and a paper whose .bbl we made and whose marks
// failed was judged against its own source compiled with no reference list (2611.26863v1: 31 pages, arXiv's 35, refused as the
// paper's own source's fault). On a paper of our own and a compile double: no TeX runs, the host answers by the files it is given.
import { describe, expect, it } from 'vitest'
import type { Compiled, CompileRequest } from '../src/compile/live.ts'
import { openPaper } from '../src/compile/live.ts'
import { unmarkedFiles } from '../src/compile/guard.ts'
import { madeBibliography, markedOfPaper } from '../src/compile/paper.ts'

const enc = (s: string) => new TextEncoder().encode(s)
const dec = (b: Uint8Array | null | undefined) => new TextDecoder().decode(b ?? new Uint8Array(0))
const SOURCE =
  '\\documentclass{article}\n\\begin{document}\nWe use the method of \\cite{a} here, as a paper of our own does.\n\nAnother paragraph of our words.\n\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}\n'
const BBL =
  '\\begin{thebibliography}{1}\n\n\\bibitem{a}\nA.~Author.\n\\newblock A title of a paper of ours.\n\\newblock 2020.\n\n\\end{thebibliography}\n'
const AUX = '\\relax \n\\citation{a}\n\\bibstyle{plain}\n\\bibdata{refs}\n'
const TEX = 'This is pdfTeX, Version 3.141592653-2.6-1.40.27 (TeX Live 2025) (preloaded format=pdflatex)\n'
const PROBE: Compiled = { ok: true, log: `${TEX}LAYOUT-PROBE 1 lineskip 1.0pt 0.0pt\n` }
const ERROR = '! Undefined control sequence.\nl.3 We use the method of \\foo\n'
const logOf = (body: string, pages: number) =>
  `${TEX}${body}AXT-END\nOutput written on main.pdf (${pages} pages, 999 bytes).\n`
const PDF = enc('%PDF-1.7 a compile')
/** arXiv's PDF: the paper with its reference list, which takes a page of its own */
const ARXIV_PAGES = 2

/**
 * The host: the package it holds is the paper's own (main.tex, refs.bib, no .bbl); a request's files are written over it. The
 * bibliography's pass writes main.bbl; the probe answers; a marked request answers `marked`; the unmarked original runs through,
 * with the paper's own error, its reference list a page where main.bbl is among the files TeX reads, none where it is not
 */
const hostOf = (marked: Compiled) => {
  const asked: CompileRequest[] = []
  const compile = async (req: CompileRequest): Promise<Compiled> => {
    asked.push(req)
    const main = dec(req.overrides.get('main.tex'))
    if (req.bibtex === true)
      return {
        ok: true,
        pdf: null,
        log: logOf('', 1),
        files: new Map([
          ['main.aux', enc(AUX)],
          ['main.bbl', enc(BBL)],
        ]),
      }
    if (!req.rerun) return PROBE
    if (main.includes('\\axtmark')) return marked
    return { ok: true, pdf: PDF, log: logOf(ERROR, req.overrides.has('main.bbl') ? ARXIV_PAGES : ARXIV_PAGES - 1) }
  }
  return { asked, compile }
}
const madePaper = async (host: ReturnType<typeof hostOf>) => {
  const paper = openPaper(
    new Map([
      ['main.tex', enc(SOURCE)],
      ['refs.bib', enc('@article{a, title={A title}}')],
    ]),
  )
  const r = await madeBibliography(paper, { compile: host.compile })
  if (!('paper' in r)) throw new Error(`kept: ${r.kept}`)
  return r
}
const unmarkedAsked = (asked: CompileRequest[]) =>
  asked.filter((q) => q.rerun && !dec(q.overrides.get('main.tex')).includes('\\axtmark'))

describe("the unmarked original carries the paper's own .bbl, shipped or made", () => {
  it('made: unmarkedFiles holds the made .bbl beside the main file', async () => {
    const r = await madePaper(hostOf(PROBE))
    const f = unmarkedFiles(r.paper)
    expect([...f.keys()].sort()).toEqual(['main.bbl', 'main.tex'])
    expect(dec(f.get('main.bbl'))).toBe(BBL)
  })
  it("shipped: the package's own bytes (the host's: the files TeX reads the same)", () => {
    const paper = openPaper(
      new Map([
        ['main.tex', enc(SOURCE)],
        ['main.bbl', enc(BBL)],
      ]),
    )
    expect(dec(unmarkedFiles(paper).get('main.bbl'))).toBe(BBL)
  })
  it('none: the main file alone (the bibliography’s own pass, before any .bbl)', () => {
    const paper = openPaper(
      new Map([
        ['main.tex', enc(SOURCE)],
        ['refs.bib', enc('@article{a}')],
      ]),
    )
    expect([...unmarkedFiles(paper).keys()]).toEqual(['main.tex'])
  })
})

describe('a paper whose .bbl we made, its marks failing: judged against its own source with its reference list', () => {
  it('the marked original does not run through: refused as ours (marks), its own source making arXiv’s pages', async () => {
    const host = hostOf({ ok: true, pdf: null, log: `${TEX}${ERROR}` })
    const r = await madePaper(host)
    const m = await markedOfPaper(r.paper, { compile: host.compile, pages: ARXIV_PAGES, final: false })
    expect(m).toMatchObject({ refused: 'marks' })
    expect('refused' in m && m.why).toContain(`where the paper's own source makes ${ARXIV_PAGES} pages`)
    const u = unmarkedAsked(host.asked)
    expect(u).toHaveLength(1)
    expect(dec(u[0]!.overrides.get('main.bbl'))).toBe(BBL)
    expect(u[0]!.bibtex).toBe(false)
  })
  it("errors alone (arXiv's pages, an error): the paper's own error, judged so", async () => {
    const host = hostOf({ ok: true, pdf: PDF, log: logOf(ERROR, ARXIV_PAGES) })
    const r = await madePaper(host)
    const m = await markedOfPaper(r.paper, { compile: host.compile, pages: ARXIV_PAGES, final: false })
    expect('refused' in m).toBe(false)
    expect(m.guard?.judged).toBe("the paper's own source does the same")
  })
})
