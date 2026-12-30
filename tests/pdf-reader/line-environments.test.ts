import { describe, expect, it } from 'vitest'
import { openPaper, originalFiles } from '../../packages/engine/src/compile/live.ts'

// Environments TeX reads line by line until a line holding their \end — verbatim's kind and comment.sty's — and what
// the reader writes into a paper's lines around them. comment.sty ends its environment only at a line that is
// `\end{comment}` and nothing more: a mark written after it, on its line, keeps the comment open to the end of the
// file. verbatim.sty and fancyvrb drop what
// follows their \end on its line, comment.sty what follows its \begin. Under TeX the cases are compiled natively by
// parked/lab/spikes/line-env-cases.mjs; here, what goes where

type Piece = { t: string; s?: string }
type Unit = { kind: string; pieces: Piece[]; front?: boolean }
const enc = (s: string) => new TextEncoder().encode(s)
const PREAMBLE = [
  '\\documentclass{article}',
  '\\usepackage{comment}\\usepackage{fancyvrb}\\usepackage{listings}',
  '\\excludecomment{hidden}',
  '\\specialcomment{boxed}{\\begingroup\\itshape}{\\endgroup}',
  '\\lstnewenvironment{code}{}{}',
  '\\DefineVerbatimEnvironment{MyVerbatim}{Verbatim}{}',
].join('\n')
const BODY = [
  'A paragraph before the comment.',
  '\\begin{comment}',
  'Hidden words.',
  '\\end{comment}',
  'The paragraph after the comment.',
  '',
  '\\begin{verbatim}',
  'x = 1',
  '\\end{verbatim}',
  '   The paragraph after verbatim, indented.',
  '',
  '\\begin{verbatim*}',
  'y = 2',
  '\\end{verbatim*}',
  'The paragraph after a starred verbatim.',
  '',
  '\\begin{lstlisting}',
  'z = 3',
  '\\end{lstlisting}',
  '\\textbf{Label.} The paragraph after a listing, begun bold.',
  '',
  '\\begin{Verbatim}',
  'w = 4',
  '\\end{Verbatim}',
  'The paragraph after fancyvrb.',
  '',
  '\\begin{hidden}',
  'Excluded words.',
  '\\end{hidden}',
  'The paragraph after an excluded comment of the paper\'s own.',
  '',
  '\\begin{boxed}',
  'The paragraph inside a special comment.',
  '\\end{boxed}',
  '',
  '\\begin{code}',
  'v = 5',
  '\\end{code}',
  'The paragraph after a listing environment of the paper\'s own.',
  '',
  '\\begin{MyVerbatim}',
  'u = 6',
  '\\end{MyVerbatim}',
  'The paragraph after a verbatim environment of the paper\'s own.',
  '',
  '\\begin{figure}\\caption{A caption.}\\end{figure}',
  'The paragraph after a figure.',
].join('\n')
const SOURCE = `${PREAMBLE}\n\\begin{document}\n${BODY}\n\\end{document}\n`
/** the environments TeX reads by lines, in the source above */
const LINE_ENVS = ['comment', 'verbatim', 'verbatim\\*', 'lstlisting', 'Verbatim', 'hidden', 'boxed', 'code', 'MyVerbatim']
const paper = (source = SOURCE) => openPaper(new Map([['main.tex', enc(source)]]))
const text = (files: Map<string, Uint8Array>) => new TextDecoder().decode(files.get('main.tex'))
/** the lines that hold a line-read environment's \begin or \end with anything after it */
const crowded = (tex: string) => tex.split('\n').filter(line => LINE_ENVS.some(e => new RegExp(`\\\\(?:begin|end)\\{${e}\\}\\s*\\S`).test(line)))
const indexOf = (p: ReturnType<typeof paper>, words: string) => (p.units as Unit[]).findIndex(u => u.pieces.some(x => x.t === 'text' && x.s?.includes(words)))
describe('nothing of the reader\'s on a line an environment read by lines must have to itself', () => {
  it('the marked original: each start mark past the line end after the environment, before the unit\'s first word (2608.16117)', () => {
    const p = paper(), tex = text(originalFiles(p))
    expect(crowded(tex)).toEqual([])
    const after = indexOf(p, 'after the comment')
    expect(tex).toContain(`\\end{comment}\n\\leavevmode\\axtmark{${after}s}The paragraph after the comment.`)
    // after the line end's own spaces too
    const indented = indexOf(p, 'after verbatim, indented')
    expect(tex).toContain(`\\end{verbatim}\n   \\leavevmode\\axtmark{${indented}s}The paragraph after verbatim, indented.`)
    // outside the group a run-in label opens, as everywhere
    const bold = indexOf(p, 'begun bold')
    expect(tex).toContain(`\\end{lstlisting}\n\\textbf{`)
    // inside a special comment, which TeX sets from the lines it writes out: on the line after its \\begin
    const inside = indexOf(p, 'inside a special comment')
    expect(tex).toContain(`\\begin{boxed}\n\\leavevmode\\axtmark{${inside}s}The paragraph inside`)
  })

  it('a unit in another file, after an environment of the paper\'s own defined in a class it ships', () => {
    const p = openPaper(new Map([
      ['main.tex', enc('\\documentclass{paperclass}\n\\begin{document}\n\\input{sections/a}\n\\end{document}\n')],
      ['paperclass.cls', enc('\\LoadClass{article}\n\\RequirePackage{comment}\n\\excludecomment{CCSXML}\n')],
      ['sections/a.tex', enc('\\begin{CCSXML}\n<ccs2012/>\n\\end{CCSXML}\nThe paragraph after the class\'s comment.\n')],
    ]))
    const tex = new TextDecoder().decode(originalFiles(p).get('sections/a.tex'))
    const after = indexOf(p, 'after the class')
    expect(tex).toContain(`\\end{CCSXML}\n\\leavevmode`)
  })

  it('an environment of the paper\'s own whose name ends in a star', () => {
    const p = paper(`${PREAMBLE}\n\\DefineVerbatimEnvironment{Code*}{Verbatim}{}\n\\begin{document}\n\\begin{Code*}\nt = 7\n\\end{Code*}\nThe paragraph after a starred environment of the paper's own.\n\\end{document}\n`)
    const i = indexOf(p, 'after a starred environment')
    expect(text(originalFiles(p))).toContain(`\\end{Code*}\n\\leavevmode\\axtmark{${i}s}The paragraph after a starred`)
  })

  it('acmart\'s acknowledgements, a comment.sty environment of a class a paper need not ship: the mark on the line after its \\begin', () => {
    const p = openPaper(new Map([['main.tex', enc('\\documentclass{acmart}\n\\begin{document}\nA paragraph.\n\n\\begin{acks}\nWe thank the reviewers.\n\\end{acks}\n\\end{document}\n')]]))
    const i = indexOf(p, 'We thank')
    expect(text(originalFiles(p))).toContain(`\\begin{acks}\n\\leavevmode\\axtmark{${i}s}We thank`)
  })

  it('a unit whose own words share the line after the environment\'s end — the paper\'s choice — is marked where it begins, as before', () => {
    const p = paper(`${PREAMBLE}\n\\begin{document}\n\\begin{verbatim}\nx\n\\end{verbatim} Words on the same line.\n\\end{document}\n`)
    const i = indexOf(p, 'Words on the same line')
    expect(text(originalFiles(p))).toContain(`\\end{verbatim} \\leavevmode\\axtmark{${i}s}Words`)
  })
})
