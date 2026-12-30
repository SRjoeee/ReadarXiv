// @vitest-environment node
// The mark probe over the marked preamble (live.ts markedPreamble, probeFiles `preamble`) defines every mark that preamble
// carries as the marked compile does, so that TeX meets in the probe only what it will meet in the marked compile. A class of
// our own whose \author expands its argument where the preamble reads it (\protected@edef, as a class that stores the names
// expanded does), and raises an error of its own there: the probe over a preamble that holds an author's call (\axtcall,
// CALL_TEX) reports that error alone, in the pinned TeX Live image, offline.
import { describe, expect, it } from 'vitest'
import { markedPreamble, openPaper, probeFiles } from '../../packages/engine/src/compile/live.ts'
import { docker, runPdflatex } from './helpers/tex'

const enc = (s: string) => new TextEncoder().encode(s)
// (its \author stores the names expanded, then calls a command the class never defined: the class's own error, every time)
const CLASS = [
  '\\NeedsTeXFormat{LaTeX2e}',
  '\\ProvidesClass{namesexpanded}[2026/01/01 a class that stores its authors expanded]',
  '\\LoadClass{article}',
  '\\renewcommand\\author[1]{\\protected@edef\\@author{#1}\\classownundefined}',
  '',
].join('\n')
const SOURCE = [
  '\\documentclass{namesexpanded}',
  '\\title{A Title}',
  '\\author{Ann Lee \\and Bob Ray}',
  '\\begin{document}',
  '\\maketitle',
  'Some words of the paper.',
  '\\end{document}',
  '',
].join('\n')
/** each TeX error of a log: its message and the context line below it */
const errorsOf = (log: string) =>
  [...log.matchAll(/^! (.*)\n(.*)/gm)].map((m) => `${m[1]} | ${m[2]!.trim()}`)

describe.skipIf(!docker)('the mark probe over the marked preamble defines every mark that preamble carries', () => {
  it("an author's call in a class that expands its author's argument: the class's own error alone", async () => {
    const files = new Map([
      ['main.tex', enc(SOURCE)],
      ['namesexpanded.cls', enc(CLASS)],
    ])
    const paper = openPaper(files),
      mp = markedPreamble(paper)
    if (!mp) throw new Error('no marked preamble')
    expect(mp.text).toContain('\\axtcall{')
    const probe = await runPdflatex(new Map([...files, ...probeFiles(paper, { marks: true, preamble: mp })]), 1)
    const errors = errorsOf(probe.log)
    expect(errors).toEqual([expect.stringMatching(/^Undefined control sequence\. \| .*\\classownundefined$/)])
  })
})
