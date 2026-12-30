import { describe, expect, it } from 'vitest'
import { lastTexLog, MARK_DEF } from '../../packages/engine/src/source/latex-front.ts'
import { openPaper, originalFiles } from '../../packages/engine/src/compile/live.ts'

// What every marked original carries, and which pass of a compile its log is read from

const SOURCE = '\\documentclass{article}\\begin{document}\n\\section{Method}\nThe first paragraph of prose.\n\nThe second paragraph of prose.\n\\begin{figure}\\caption{A caption.}\\end{figure}\n\\end{document}\n'
const paper = () => openPaper(new Map([['main.tex', new TextEncoder().encode(SOURCE)]]))
const text = (files: Map<string, Uint8Array>) => new TextDecoder().decode(files.get('main.tex'))

describe('the log of a compile', () => {
  it('reads the last TeX pass of the browser compiler\'s joined log, not its earlier passes or the terminal\'s echo', () => {
    // one step as BusyTeX's pipeline writes it (parked/tex-page/poc-site/tex.js): the step's log, then the terminal's output, which
    // repeats every \message
    const step = (cmd: string, log: string, echo = log) => [`$ ${cmd}`, 'EXITCODE: 0', '', 'TEXMFLOG:', '', '==', 'MISSFONTLOG:', '', '==', 'LOG:', log, '==', 'STDOUT:', echo, '==', 'STDERR:', '', '======'].join('\n')
    const pass = (words: string) => `AXT-CELL 1 ${words}\n`
    const joined = [step('pdflatex x.tex', pass('first')), step('bibtex x', ''), step('pdflatex x.tex', pass('last'), `noise\n${pass('last')}`), step('xdvipdfmx x.xdv', 'AXT-CELL 9 none')].join('\n\n')
    expect(lastTexLog(joined)).toBe(pass('last'))
    expect(lastTexLog(pass('last'))).toBe(pass('last'))
  })
})

describe('the marks of the original', () => {
  it('marks every page with the columns its units were set in, whichever way the class sets them', () => {
    // the most columns at any mark since the last page went out, or as this one goes out
    expect(MARK_DEF).toContain('\\protected\\def\\axtmark#1{\\axt@colseen\\axt@dest{#1}}')
    expect(MARK_DEF).toContain('\\AddToHook{shipout/background}{\\axt@colseen\\put(0,0){\\axt@dest{c\\axt@colmax-')
    for (const flag of ['\\pagegrid@col', '\\col@number', '\\if@twocolumn']) expect(MARK_DEF).toContain(flag)
    expect(text(originalFiles(paper()))).toContain(MARK_DEF)
  })
})
