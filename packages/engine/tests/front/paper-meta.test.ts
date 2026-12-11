import { describe, expect, it } from 'vitest'
import { analyze } from '../../src/source/paper-meta.ts'
import { inMemory } from '../../src/source/latex-front.ts'

// How many toplevel sources arXiv compiled, and which one is the main file: from 00README where the package has one,
// else guessed from the files no other file includes (1008.0072v1: a revtex4 paper and its supplement, no 00README; arXiv's
// legacy AutoTeX compiled both and joined them, the paper's pages first)

const enc = (s: string) => new TextEncoder().encode(s)
const doc = (body: string) => `\\documentclass{revtex4}\n\\begin{document}\n${body}\n\\end{document}\n`
const meta = (files: [string, string][]) => analyze(inMemory(new Map(files.map(([p, t]): [string, Uint8Array] => [p, enc(t)]))))

describe('analyze: the toplevel sources', () => {
  it('with no 00README, counts the \\documentclass files no other file includes, the main file the one arXiv joins first', () => {
    // (the supplement longer than the paper, in either order in the package: the main is the paper all the same)
    const paper = doc('The paper. '.repeat(10)), supp = doc('A longer supplement. '.repeat(40))
    for (const files of [[['Paper_Final.tex', paper], ['Supplementary_Final.tex', supp]], [['Supplementary_Final.tex', supp], ['Paper_Final.tex', paper]]] as [string, string][][]) {
      const m = meta(files)
      expect(m).toMatchObject({ main: 'Paper_Final.tex', mainGuessed: true, toplevels: 2 })
    }
  })
  it('with no 00README and several uncited files, the main is the first path even where a later one has the preferred name', () => {
    // (arXiv joins a.tex's pages first: main.tex would be compared with a.tex's pages)
    expect(meta([['main.tex', doc('The paper. '.repeat(40))], ['a.tex', doc('A cover page.')]])).toMatchObject({ main: 'a.tex', toplevels: 2 })
  })
  it('a subfile named from a file in a directory (\\subfile{child} in chapters/) is a part, counted once with its main', () => {
    const m = meta([
      ['main.tex', doc('The paper.\n\\input{chapters/index}')],
      ['chapters/index.tex', '\\subfile{child}\n'],
      ['chapters/child.tex', `\\documentclass[../main.tex]{subfiles}\n\\begin{document}\n${'A long chapter. '.repeat(40)}\n\\end{document}\n`],
    ])
    expect(m).toMatchObject({ main: 'main.tex', toplevels: 1 })
  })
  it('a standalone figure, a subfiles part or a stub of a class alone is no toplevel source: the paper the main, as before', () => {
    const paper = doc('The paper. '.repeat(40))
    const fig = '\\documentclass{standalone}\n\\begin{document}\nA figure.\n\\end{document}\n'
    const part = '\\documentclass[../x.tex]{subfiles}\n\\begin{document}\nA part.\n\\end{document}\n'
    for (const [name, other] of [['fig/a.tex', fig], ['chapter.tex', part], ['a-stub.tex', '\\documentclass{article}\n']] as [string, string][]) {
      expect(meta([['zpaper.tex', paper], [name, other]]), name).toMatchObject({ main: 'zpaper.tex', toplevels: 1 })
    }
  })
  it('a letter beside the paper is a document of its own: two toplevel sources, the first path the main', () => {
    const letter = '\\documentclass{letter}\n\\begin{document}\nDear editor.\n\\end{document}\n'
    expect(meta([['paper.tex', doc('The paper. '.repeat(40))], ['letter.tex', letter]])).toMatchObject({ main: 'letter.tex', toplevels: 2 })
  })
  it('with no 00README, a \\documentclass file another file \\inputs is a part: one toplevel source', () => {
    const m = meta([['paper.tex', doc('The paper.\n\\input{supplement}')], ['supplement.tex', doc('A supplement. '.repeat(40))]])
    expect(m).toMatchObject({ main: 'paper.tex', toplevels: 1 })
  })
  it('00README.json\'s toplevel sources are the count, as before', () => {
    const readme = JSON.stringify({ sources: [{ usage: 'toplevel', filename: 'ms.tex' }, { usage: 'include', filename: 'supp.tex' }], process: { compiler: 'pdflatex' } })
    const m = meta([['00README.json', readme], ['ms.tex', doc('The paper.')], ['supp.tex', doc('A supplement.')]])
    expect(m).toMatchObject({ readme: 'json', main: 'ms.tex', toplevels: 1 })
    expect(m.mainGuessed).toBeUndefined()
  })
  it('a legacy 00README\'s toplevelfile lines are the count, as before', () => {
    const m = meta([['00README.XXX', 'b.tex toplevelfile\na.tex toplevelfile\n'], ['a.tex', doc('A.')], ['b.tex', doc('B.')], ['c.tex', doc('C.')]])
    expect(m).toMatchObject({ readme: 'legacy', main: 'b.tex', toplevels: 2 })
    expect(m.mainGuessed).toBeUndefined()
  })
  it('a 00README whose toplevel file the package lacks: the main is guessed, the count stays the 00README\'s', () => {
    const readme = JSON.stringify({ sources: [{ usage: 'toplevel', filename: 'gone.tex' }], process: { compiler: 'pdflatex' } })
    const m = meta([['00README.json', readme], ['a.tex', doc('A.')], ['b.tex', doc('B.')]])
    expect(m).toMatchObject({ main: 'a.tex', mainGuessed: true, toplevels: 1 })
  })
})

// AutoTeX's rule where it is certain (TeX::AutoTeX v0.906.0, arXiv::FileGuess of arXiv-1.01; PDF-READER §19.12): its
// candidates are the root's files alone, a file marked `%auto-ignore` in its first ten lines is none of its files, and only
// the PDFs pdflatex made are joined, a file it types LaTeX2e going to `latex` and DVI apart
const lines = (...ls: string[]) => `${ls.join('\n')}\n`
/** a document of its own lines: `head` before \documentclass, `after` the lines after it, then the body */
const docOf = (o: { head?: string[]; after?: string[]; body?: string } = {}) =>
  lines(...(o.head ?? []), '\\documentclass{article}', ...(o.after ?? []), '\\begin{document}', o.body ?? 'Words.', '\\end{document}')
const PDF_FIG = '\\includegraphics[width=0.5\\linewidth]{figures/plot.png}'
const pdfDoc = (body = 'The paper.') => docOf({ body: `${body}\n${PDF_FIG}` })
const dviDoc = (body = 'A template.') => docOf({ body: `${body}\n\\includegraphics{sample}` })

describe('analyze: the toplevel sources by AutoTeX\'s rule, a package that declares none', () => {
  it('a root document makes a subdirectory\'s documents no toplevel source and no main', () => {
    const m = meta([['main.tex', doc('The paper.')], ['kit/example.tex', doc('A template.')], ['kit/review.tex', doc('A review copy.')]])
    expect(m).toMatchObject({ main: 'main.tex', mainGuessed: true, toplevels: 1 })
  })
  it('a root document of pdflatex\'s and one of LaTeX2e\'s: the pdflatex one alone, the main, whichever name sorts first', () => {
    for (const template of ['aaa_template.tex', 'zzz_template.tex']) {
      const m = meta([['paper.tex', pdfDoc()], [template, dviDoc()]])
      expect(m, template).toMatchObject({ main: 'paper.tex', toplevels: 1 })
    }
  })
  it('root documents of one type are all toplevel sources, the first path the main', () => {
    expect(meta([['b.tex', pdfDoc('B.')], ['a.tex', pdfDoc('A.')]])).toMatchObject({ main: 'a.tex', toplevels: 2 })
    expect(meta([['b.tex', dviDoc('B.')], ['a.tex', dviDoc('A.')]])).toMatchObject({ main: 'a.tex', toplevels: 2 })
  })
  it('documents in subdirectories alone: read as before, every one a source, the first path the main', () => {
    const m = meta([['b/y.tex', pdfDoc('Y.')], ['a/x.tex', dviDoc('X.')], ['b/z.tex', doc('Z.')]])
    expect(m).toMatchObject({ main: 'a/x.tex', toplevels: 3 })
  })
  it('a document with %auto-ignore in its first ten lines is no source; on the eleventh it is one', () => {
    const marked = (at: number) => lines(...Array.from({ length: at - 1 }, (_, i) => `% line ${i + 1}`), '%auto-ignore', docOf())
    for (const at of [1, 10]) expect(meta([['main.tex', doc('The paper.')], ['aside.tex', marked(at)]]), `line ${at}`).toMatchObject({ main: 'main.tex', toplevels: 1 })
    expect(meta([['main.tex', doc('The paper.')], ['aside.tex', marked(11)]])).toMatchObject({ main: 'aside.tex', toplevels: 2 })
  })
  it('one root source is the main over a subdirectory document of a preferred name and a longer body', () => {
    const m = meta([['zz.tex', doc('Short.')], ['a/main.tex', doc('A much longer body. '.repeat(40))]])
    expect(m).toMatchObject({ main: 'zz.tex', toplevels: 1 })
  })
  it('\\pdfoutput=1 makes a document pdflatex\'s within five lines after \\documentclass, not on the sixth', () => {
    const after = (n: number) => [...Array.from({ length: n - 1 }, () => '\\usepackage{amsmath}'), '\\pdfoutput=1']
    expect(meta([['a.tex', dviDoc()], ['b.tex', docOf({ after: after(5) })]])).toMatchObject({ main: 'b.tex', toplevels: 1 })
    expect(meta([['a.tex', dviDoc()], ['b.tex', docOf({ after: after(6) })]])).toMatchObject({ main: 'a.tex', toplevels: 2 })
  })
  it('an \\includegraphics after a % on its line, or with no extension written, makes no document pdflatex\'s', () => {
    const commented = docOf({ body: `Words. % ${PDF_FIG}` })
    expect(meta([['a.tex', dviDoc()], ['b.tex', commented]])).toMatchObject({ main: 'a.tex', toplevels: 2 })
    const bare = docOf({ body: '\\includegraphics[width=2in]{figures/plot}' })
    expect(meta([['a.tex', dviDoc()], ['b.tex', bare]])).toMatchObject({ main: 'a.tex', toplevels: 2 })
  })
  it('a 00README of either form naming a subdirectory\'s file: read as before', () => {
    const readme = JSON.stringify({ sources: [{ usage: 'toplevel', filename: 'src/p.tex' }], process: { compiler: 'pdflatex' } })
    expect(meta([['00README.json', readme], ['main.tex', doc('Root.')], ['src/p.tex', doc('P.')]])).toMatchObject({ readme: 'json', main: 'src/p.tex', toplevels: 1 })
    expect(meta([['00README.XXX', 'src/p.tex toplevelfile\n'], ['main.tex', doc('Root.')], ['src/p.tex', doc('P.')]])).toMatchObject({ readme: 'legacy', main: 'src/p.tex', toplevels: 1 })
  })
})
