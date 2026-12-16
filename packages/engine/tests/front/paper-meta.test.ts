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

// AutoTeX's rule where it is certain (TeX::AutoTeX v0.906.0, arXiv::FileGuess of arXiv-1.01; PDF-READER §19.6): its
// candidates are the root's files alone, and a file marked `%auto-ignore` in its first ten lines is none of its files;
// several documents in the root are all sources, as before (a file's type does not say which of them arXiv joined)
const lines = (...ls: string[]) => `${ls.join('\n')}\n`

describe('analyze: the toplevel sources by AutoTeX\'s rule, a package that declares none', () => {
  it('a root document makes a subdirectory\'s documents no toplevel source and no main', () => {
    const m = meta([['main.tex', doc('The paper.')], ['kit/example.tex', doc('A template.')], ['kit/review.tex', doc('A review copy.')]])
    expect(m).toMatchObject({ main: 'main.tex', mainGuessed: true, toplevels: 1 })
  })
  it('documents in subdirectories alone: read as before, every one a source, the first path the main', () => {
    const m = meta([['b/y.tex', doc('Y.')], ['a/x.tex', doc('X.')], ['b/z.tex', doc('Z.')]])
    expect(m).toMatchObject({ main: 'a/x.tex', toplevels: 3 })
  })
  it('a document with %auto-ignore in its first ten lines is no source; on the eleventh it is one', () => {
    const marked = (at: number) => lines(...Array.from({ length: at - 1 }, (_, i) => `% line ${i + 1}`), '%auto-ignore', doc('An aside.'))
    for (const at of [1, 10]) expect(meta([['main.tex', doc('The paper.')], ['aside.tex', marked(at)]]), `line ${at}`).toMatchObject({ main: 'main.tex', toplevels: 1 })
    expect(meta([['main.tex', doc('The paper.')], ['aside.tex', marked(11)]])).toMatchObject({ main: 'aside.tex', toplevels: 2 })
  })
  it('where every document is marked %auto-ignore, the package is read as before: no file is set aside', () => {
    const marked = (body: string) => lines('%auto-ignore', doc(body))
    expect(meta([['paper.tex', marked('The paper.')], ['paper.pdf', '%PDF-1.5']])).toMatchObject({ main: 'paper.tex', toplevels: 1 })
    expect(meta([['b.tex', marked('B.')], ['a.tex', marked('A.')]])).toMatchObject({ main: 'a.tex', toplevels: 2 })
  })
  it('a marked document beside a standalone figure or a class-only stub is read as before: the figure or the stub is no main', () => {
    // (the mark sets a file aside only where a document stands unmarked: a figure's own file or a stub of a class alone
    // begins no document arXiv would show, so the marked paper is still the one read)
    const paper = lines('%auto-ignore', doc('The paper.'))
    const fig = `\\documentclass{standalone}\n\\begin{document}\n${'A figure. '.repeat(80)}\n\\end{document}\n`
    const stub = `\\documentclass{article}\n% ${'a stub. '.repeat(80)}\n`
    for (const [name, other] of [['fig/a.tex', fig], ['a.tex', fig], ['a-stub.tex', stub]] as [string, string][]) {
      expect(meta([['paper.tex', paper], [name, other]]), name).toMatchObject({ main: 'paper.tex', toplevels: 1 })
    }
  })
  it('one root document is the main over a standalone figure or a class-only stub of a preferred name and a longer body', () => {
    // (AutoTeX's candidates are the root's files: where the root holds one document, the main is among the root's documents)
    const fig = `\\documentclass{standalone}\n\\begin{document}\n${'A figure. '.repeat(80)}\n\\end{document}\n`
    const stub = `\\documentclass{article}\n% ${'a stub. '.repeat(80)}\n`
    for (const [name, other] of [['fig/main.tex', fig], ['main.tex', stub]] as [string, string][]) {
      expect(meta([['ms2.tex', doc('The paper.')], [name, other]]), name).toMatchObject({ main: 'ms2.tex', toplevels: 1 })
    }
  })
  it('the one document the mark leaves of several is the main, over a figure or a stub of a preferred name and a longer body', () => {
    const draft = lines('%auto-ignore', doc('A complete draft. '.repeat(40)))
    const fig = `\\documentclass{standalone}\n\\begin{document}\n${'A figure. '.repeat(80)}\n\\end{document}\n`
    const stub = `\\documentclass{article}\n% ${'a stub. '.repeat(80)}\n`
    for (const [name, other] of [['fig/main.tex', fig], ['main.tex', stub]] as [string, string][]) {
      expect(meta([['a.tex', doc('The paper.')], ['b.tex', draft], [name, other]]), name).toMatchObject({ main: 'a.tex', toplevels: 1 })
    }
  })
  it('what a file set aside by the mark names is no part: the file it names stays a source', () => {
    const scratch = lines('%auto-ignore', doc('Notes.\n\\input{z-supp}'))
    const m = meta([['main.tex', doc('The paper.')], ['z-supp.tex', doc('A supplement.')], ['scratch.tex', scratch]])
    expect(m).toMatchObject({ main: 'main.tex', toplevels: 2 })
  })
  it('one root source is the main over a subdirectory document of a preferred name and a longer body', () => {
    const m = meta([['zz.tex', doc('Short.')], ['a/main.tex', doc('A much longer body. '.repeat(40))]])
    expect(m).toMatchObject({ main: 'zz.tex', toplevels: 1 })
  })
  // A document may begin in a file its main reads: the class named in main.tex, \begin{document} in the file it \inputs
  const reader = (name: string) => `\\documentclass{article}\n\\usepackage{amsmath}\n\\input{${name}}\n`
  const body = (words: string) => `\\begin{document}\n${words}\n\\end{document}\n`
  it('a main whose document begins in a file it reads is a document: a self-contained supplement beside it does not take its place', () => {
    const m = meta([['main.tex', reader('body')], ['body.tex', body('The paper.')], ['supplement.tex', doc('A supplement. '.repeat(40))]])
    expect(m).toMatchObject({ main: 'main.tex', mainGuessed: true, toplevels: 2 })
  })
  it('a main whose document begins in a file it reads stands unmarked: a complete draft marked %auto-ignore is set aside', () => {
    const draft = lines('%auto-ignore', doc('A complete draft. '.repeat(40)))
    const m = meta([['main.tex', reader('body')], ['body.tex', body('The paper.')], ['draft.tex', draft]])
    expect(m).toMatchObject({ main: 'main.tex', mainGuessed: true, toplevels: 1 })
  })
  it('the document may begin two files down: main reads a file that reads the file that begins it', () => {
    const m = meta([
      ['main.tex', reader('sec/front')],
      ['sec/front.tex', '\\newcommand\\x{y}\n\\input{sec/body}\n'],
      ['sec/body.tex', body('The paper.')],
      ['supplement.tex', doc('A supplement. '.repeat(40))],
    ])
    expect(m).toMatchObject({ main: 'main.tex', toplevels: 2 })
  })
  it('a cycle of inputs ends, and names no document where none of its files begins one', () => {
    const m = meta([['main.tex', reader('a')], ['a.tex', '\\input{b}\n'], ['b.tex', '\\input{a}\n'], ['z.tex', doc('The paper.')]])
    expect(m).toMatchObject({ main: 'z.tex', toplevels: 1 })
  })
  it('a file that reads only a figure\'s own file or a part is no document: the figure\'s or the part\'s \\begin{document} is not its', () => {
    const fig = '\\documentclass{standalone}\n\\begin{document}\nA figure.\n\\end{document}\n'
    const part = '\\documentclass[../x.tex]{subfiles}\n\\begin{document}\nA part.\n\\end{document}\n'
    for (const other of [fig, part]) {
      const m = meta([['main.tex', reader('fig')], ['fig.tex', other], ['supplement.tex', doc('A supplement.')]])
      expect(m).toMatchObject({ main: 'supplement.tex', toplevels: 1 })
    }
  })
  it('a 00README of either form naming a subdirectory\'s file: read as before', () => {
    const readme = JSON.stringify({ sources: [{ usage: 'toplevel', filename: 'src/p.tex' }], process: { compiler: 'pdflatex' } })
    expect(meta([['00README.json', readme], ['main.tex', doc('Root.')], ['src/p.tex', doc('P.')]])).toMatchObject({ readme: 'json', main: 'src/p.tex', toplevels: 1 })
    expect(meta([['00README.XXX', 'src/p.tex toplevelfile\n'], ['main.tex', doc('Root.')], ['src/p.tex', doc('P.')]])).toMatchObject({ readme: 'legacy', main: 'src/p.tex', toplevels: 1 })
  })
})
