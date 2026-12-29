// The marks' TeX stands before \documentclass and shares TeX's public names with every package (PDF-READER §18.134): a
// primitive that sets, reads or takes off a list's nodes is called by the name LAYOUT_TEX keeps it under from the start, and
// what the marks change for TeX's own code is changed once the document begins.
import { describe, expect, it } from 'vitest'
import {
  ASK_TEX,
  CALL_TEX,
  CARRY_END_TEX,
  CARRY_TEX,
  LAYOUT_TEX,
  LAYOUT_TEX_REDUCED,
  refsTex,
  regionsTex,
  STATEMENTS_TEX,
} from '../../src/marks/marks.ts'

const NODES =
  'pdfliteral pdfdest pdfextension pdfsavepos savepos vadjust hskip vskip kern penalty unskip unkern unpenalty lastnodetype lastskip lastkern lastpenalty parshape'
/** the saves LAYOUT_TEX begins with */
const SAVES = /\\let\\axt@@([a-z]+)\\\1(?![A-Za-z@])/g

describe("the marks' TeX and the packages' names", () => {
  it.each([
    ['LAYOUT_TEX', LAYOUT_TEX],
    ['LAYOUT_TEX_REDUCED', LAYOUT_TEX_REDUCED],
    ['STATEMENTS_TEX', STATEMENTS_TEX],
    ['CALL_TEX', CALL_TEX],
    ['CARRY_TEX', CARRY_TEX],
    ['CARRY_END_TEX', CARRY_END_TEX],
    ['ASK_TEX', ASK_TEX],
    ['regionsTex', regionsTex(['verbatim', 'lstlisting'], ['verbatim'])],
    ['refsTex', refsTex(['a'])],
  ])('%s calls no primitive of a list by its public name', (_, tex) => {
    const names = new RegExp(`\\\\(?:${NODES.split(' ').join('|')})(?![A-Za-z@])`, 'g')
    // (whether pdfTeX's literal exists tells the engine: a question, no node)
    expect(tex.replace(SAVES, '').replaceAll('\\ifdefined\\pdfliteral', '').match(names)).toBeNull()
  })
  it('every name of ours it calls is one it keeps, before anything else', () => {
    const saves = /^\\makeatletter((?:\\let\\axt@@[a-z]+\\[a-z]+)+)/.exec(LAYOUT_TEX)![1]!,
      kept = [...saves.matchAll(SAVES)].map((m) => m[1])
    for (const tex of [LAYOUT_TEX, STATEMENTS_TEX, CALL_TEX, CARRY_TEX, CARRY_END_TEX])
      for (const n of NODES.split(' '))
        if (new RegExp(`\\\\axt@@${n}(?![A-Za-z@])`).test(tex)) expect(kept).toContain(n)
  })
  it("the italic correction's two names are the paper's until the document begins, and then each changed only where it is TeX's still", () => {
    const names = ['\\/', '\\@@italiccorr'],
      put = names.map((n) => `\\ifx${n}\\axt@icr\\let${n}\\axt@ics\\fi`)
    expect(LAYOUT_TEX).toContain(`\\AtBeginDocument{${put.join('')}}`)
    expect(LAYOUT_TEX.indexOf('\\let\\axt@icr\\/')).toBeLessThan(LAYOUT_TEX.indexOf(put[0]!))
    for (const n of names)
      for (const d of ['def', 'let']) expect(LAYOUT_TEX.split(`\\${d}${n}`)).toHaveLength(d === 'let' ? 2 : 1)
  })
})
