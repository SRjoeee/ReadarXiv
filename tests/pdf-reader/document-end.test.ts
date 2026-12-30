// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { completeLog, END_TEX } from '../../packages/engine/src/compile/guard.ts'
import { docker, runPdflatex } from './helpers/tex'

// Whether a pass came to the end of its document is TeX's to say (compile/guard.ts END_TEX): LaTeX's own \enddocument says it once
// the last page is out, and a class with one of its own is asked at the paper's \end{document}. A paper read into another has an
// \end{document} too, which is not the paper's end. Every document is ours, set once in the pinned image

const TEXT = 'A first paragraph.\n\nA second paragraph.\n'
const CHILD = (cls: string) => `\\documentclass${cls}\n\\begin{document}\nThe text of another paper.\n\\end{document}\n`
/** a class whose \enddocument is its own: it sets the last page and ends the run, no hook of LaTeX's in it */
const OWN = String.raw`\NeedsTeXFormat{LaTeX2e}\ProvidesClass{own}\LoadClass{article}
\def\enddocument{\par\vfil\penalty-\@M\csname @@end\endcsname}
`
const doc = (body: string, { cls = 'article', pre = '' } = {}) => `\\documentclass{${cls}}\n${pre}\n\\begin{document}\n${body}`
const END = '\\end{document}\n', STOPPED = `\\stop\nMore text.\n${END}`

describe.skipIf(!docker)('TeX says whether a pass came to the end of its document', () => {
  it.concurrent.each([
    ['a plain article', doc(TEXT + END), true],
    ["a class with an end of its own", doc(TEXT + END, { cls: 'own' }), true],
    ['an end put in its place as the document begins', doc(TEXT + END, { pre: '\\makeatletter\\AtBeginDocument{\\def\\enddocument{\\clearpage\\@@end}}\\makeatother' }), true],
    ["a package's end that calls LaTeX's own", doc(TEXT + END, { pre: '\\let\\theirend\\enddocument\\def\\enddocument{\\par Closing words.\\theirend}' }), true],
    ['an article stopped on its way', doc(TEXT + STOPPED), false],
    ['a class with an end of its own, stopped on its way', doc(TEXT + STOPPED, { cls: 'own' }), false],
    ["a source that stops where its \\end{document} would be", doc(`${TEXT}\\stop\n`), false],
    ["a stop in LaTeX's own end, before its last page", doc(TEXT + END, { pre: '\\AtEndDocument{\\stop}' }), false],
    ['its \\end{document} in a listing', doc(`${TEXT}\\begin{verbatim}\n\\end{document}\n\\end{verbatim}\n${STOPPED}`, { cls: 'own' }), false],
    ...['article', 'own'].flatMap((cls): [string, string, boolean][] => [
      [`${cls}: another paper read in by standalone`, doc(`${TEXT}\\input{alone}\n${TEXT}${END}`, { cls, pre: '\\usepackage{standalone}' }), true],
      [`${cls}: stopped after it`, doc(`${TEXT}\\input{alone}\n${STOPPED}`, { cls, pre: '\\usepackage{standalone}' }), false],
      [`${cls}: another paper read in by subfiles`, doc(`${TEXT}\\subfile{part}\n${TEXT}${END}`, { cls, pre: '\\usepackage{subfiles}' }), true],
      [`${cls}: stopped after that one`, doc(`${TEXT}\\subfile{part}\n${STOPPED}`, { cls, pre: '\\usepackage{subfiles}' }), false],
    ]),
    ['another paper read in by docmute', doc(`${TEXT}\\input{mute}\n${TEXT}${END}`, { pre: '\\usepackage{docmute}' }), true],
    ['stopped after that', doc(`${TEXT}\\input{mute}\n${STOPPED}`, { pre: '\\usepackage{docmute}' }), false],
  ])('%s', async (_, main, ends) => {
    const enc = (s: string) => new TextEncoder().encode(s)
    const files = { 'main.tex': END_TEX + main, 'own.cls': OWN, 'alone.tex': CHILD('{standalone}'), 'part.tex': CHILD('[main]{subfiles}'), 'mute.tex': CHILD('{article}') }
    const r = await runPdflatex(new Map(Object.entries(files).map(([f, t]) => [f, enc(t)])), 1)
    expect(r.log.match(/^! .*/gm) ?? []).toEqual([])
    // (each of them, stopped or not, closes its log as any run does and leaves a PDF)
    expect(r.log).toMatch(/^Output written on main\.pdf/m)
    expect(completeLog(r.log)).toBe(ends)
  }, 300_000)
})
