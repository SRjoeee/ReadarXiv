// The marks of a soul group (docs/PDF-READER.md §18.51): soul scans its argument token by token and takes apart a command it does
// not know from its argument, so a mark of ours standing bare in the argument breaks the compile. Soul sets a formula `$…$` and an
// `\mbox{…}` alike, as the same box of what they hold, which it never scans (soul-ori.sty's \SOUL@addmath, \SOUL@addprotect): so a
// formula's two marks are written inside an `\mbox` round the formula, a piece inside an `\mbox` or `\hbox` keeps its marks as
// anywhere, and the unit's own marks (its start with \leavevmode, its end, its line probe) stand outside the call. No mark stands
// bare in a soul argument: a call whose argument would need one stays one placeholder, marked before it as any. Sources of our
// own, marked by the engine's own marking.
import { describe, expect, it } from 'vitest'
import { openPaper, originalFiles } from '../../src/compile/live.ts'
import { MARK_CLASSES } from '../../src/marks/marks.ts'

const enc = (s: string) => new TextEncoder().encode(s)
const PRE = '\\usepackage{xcolor}\n\\usepackage{soul}'
const doc = (body: string, pre = PRE, cls = 'article') =>
  `\\documentclass{${cls}}\n${pre}\n\\begin{document}\nThe running text of the paper.\n\n${body}\n\n\\begin{thebibliography}{9}\\bibitem{a} A. Author. A title of a paper. 2020.\\end{thebibliography}\n\\end{document}\n`
/** the body of the marked main file (after \begin{document}): the marking as the prepare's marked compile writes it; of a paper
 *  whose preamble is `pre`, or whose class is a file of its own (`cls`: its name and its text) */
const marked = (
  body: string,
  quiet: readonly string[] | null = null,
  { pre = PRE, cls }: { pre?: string; cls?: readonly [string, string] } = {},
): string => {
  const files = new Map([['main.tex', enc(doc(body, pre, cls?.[0]))]])
  if (cls) files.set(`${cls[0]}.cls`, enc(cls[1]))
  const paper = openPaper(files)
  const bytes = originalFiles(paper, { lines: true, layout: MARK_CLASSES, quiet }).get('main.tex')!
  const text = new TextDecoder('latin1').decode(bytes)
  return text.slice(text.indexOf('\\begin{document}'))
}

/** the end of a brace group that opens at `i` (its `{`), -1 where it does not close; a control symbol's character is no brace */
function groupEnd(s: string, i: number): number {
  let depth = 0
  for (let k = i; k < s.length; k++) {
    const c = s[k]
    if (c === '\\') {
      k++
      continue
    }
    if (c === '%') {
      while (k < s.length && s[k] !== '\n') k++
      continue
    }
    if (c === '{') depth++
    else if (c === '}' && --depth === 0) return k
  }
  return -1
}
/** every mark of ours (a control word beginning `\axt`) standing bare in a soul call's argument: outside every `\mbox{…}` and
 *  `\hbox{…}` of it, which soul never scans. Each is the call's source */
function bareMarks(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/\\(?:text)?(?:hl|ul|st)(?![A-Za-z@])\s*\{/g)) {
    const open = m.index + m[0].length - 1,
      end = groupEnd(text, open)
    if (end < 0) continue
    const arg = text.slice(open + 1, end)
    let bare = ''
    for (let k = 0; k < arg.length; k++) {
      const box = /^\\[mh]box\s*\{/.exec(arg.slice(k))
      if (box) {
        const e = groupEnd(arg, k + box[0].length - 1)
        if (e > 0) {
          k = e
          continue
        }
      }
      if (arg[k] === '\\') {
        const name = /^\\([A-Za-z@]+|.)/.exec(arg.slice(k))![1]!
        if (name.startsWith('axt')) bare = text.slice(m.index, end + 1)
        k += name.length
      }
    }
    if (bare) out.push(bare)
  }
  return out
}

describe('a formula in a soul group: its two marks inside an \\mbox round it', () => {
  it('in a stretch of a paragraph', () => {
    const t = marked('We read \\hl{alpha $x$ words} here.')
    expect(t).toMatch(/\\hl\{alpha \\mbox\{\\axtpmm\{p\d+\.\d+a\}\$x\$\\axtpm\{p\d+\.\d+b\}\} words\}/)
    expect(bareMarks(t)).toEqual([])
  })
  it('first in the call, the call first in its paragraph', () => {
    const t = marked('\\hl{$x$ alpha words} and the rest of it.')
    expect(t).toMatch(/\\hl\{\\mbox\{\\axtpmm\{p\d+\.\d+a\}\$x\$\\axtpm\{p\d+\.\d+b\}\} alpha words\}/)
    expect(bareMarks(t)).toEqual([])
  })
  it('inside a face command of the call', () => {
    const t = marked('We read \\hl{alpha \\textbf{bold $y$ words} here} on.')
    expect(t).toMatch(/\\textbf\{bold \\mbox\{\\axtpmm\{p\d+\.\d+a\}\$y\$\\axtpm\{p\d+\.\d+b\}\} words\}/)
    expect(bareMarks(t)).toEqual([])
  })
  it('first after a display, where a carrier would stand before a piece: the formula’s own marks, in its \\mbox', () => {
    const t = marked('We read\n\\[ a = b \\]\n\\hl{$x$ alpha words} and more.', ['$x$'])
    expect(t).toMatch(/\\hl\{\\mbox\{\\axtpmm\{p\d+\.\d+a\}\$x\$\\axtpm\{p\d+\.\d+b\}\} alpha words\}/)
    expect(t).not.toMatch(/\\hl\{[^}]*\\axtpmd/)
    expect(bareMarks(t)).toEqual([])
  })
})

describe('a piece inside an \\mbox or \\hbox of the call: its marks as anywhere, inside the box', () => {
  it('a citation in an \\mbox', () => {
    const t = marked('We read \\hl{alpha \\mbox{\\cite{a}} words} here.')
    expect(t).toMatch(/\\hl\{alpha \\mbox\{\\axtpma\{p\d+\.\d+a\}\\cite\{a\}(?:\\axtpm\{p\d+\.\d+b\})?\} words\}/)
    expect(bareMarks(t)).toEqual([])
  })
  it('an \\mbox the paper defines, which soul sets by its token: the same marks inside it, no box of ours round it', () => {
    const hooked = [
      'hooked',
      '\\NeedsTeXFormat{LaTeX2e}\n\\ProvidesClass{hooked}\n\\LoadClass{article}\n\\@ifundefined{pdfstringdefPreHook}{\\let\\pdfstringdefPreHook\\@empty}{}\n\\g@addto@macro\\pdfstringdefPreHook{\\let\\mbox\\relax}',
    ] as const
    const a = marked('We read \\hl{alpha \\mbox{\\cite{a}} words} here.', null, { cls: hooked })
    expect(a).toMatch(/\\hl\{alpha \\mbox\{\\axtpma\{p\d+\.\d+a\}\\cite\{a\}(?:\\axtpm\{p\d+\.\d+b\})?\} words\}/)
    const framed = `${PRE}\n\\renewcommand{\\mbox}[1]{\\leavevmode\\hbox{\\vrule\\,#1\\,\\vrule}}`
    const b = marked('We read \\hl{alpha \\mbox{$x$} words} here.', null, { pre: framed })
    expect(b).toMatch(/\\hl\{alpha \\mbox\{\\axtpmm\{p\d+\.\d+a\}\$x\$\\axtpm\{p\d+\.\d+b\}\} words\}/)
    expect(b).toMatch(/\\leavevmode\\axtmark\{(\d+)s\}We read \\hl\{/)
    expect([...bareMarks(a), ...bareMarks(b)]).toEqual([])
  })
})

describe('the unit’s own marks outside the call', () => {
  it('a call that is its paragraph’s whole text: the line probe, the start mark and the end mark round it', () => {
    const t = marked('\\hl{A whole paragraph of words.}')
    expect(t).toMatch(
      /\\axtlines\{(\d+)\}\\leavevmode\\axtmark\{\1s\}\\hl\{A whole paragraph of words\.\}\\axtend\{\1e\}/,
    )
    expect(bareMarks(t)).toEqual([])
  })
  it('a call that begins its paragraph, a call that ends it', () => {
    const a = marked('\\hl{Alpha words} begin it.')
    expect(a).toMatch(/\\leavevmode\\axtmark\{(\d+)s\}\\hl\{Alpha words\} begin it\.\\axtend\{\1e\}/)
    const b = marked('It ends with \\hl{alpha words}')
    expect(b).toMatch(/\\leavevmode\\axtmark\{(\d+)s\}It ends with \\hl\{alpha words\}\\axtend\{\1e\}/)
    expect([...bareMarks(a), ...bareMarks(b)]).toEqual([])
  })
  it('in a face command round the call: the marks inside the face, outside the call', () => {
    const t = marked('\\textbf{\\hl{Alpha words}}')
    expect(t).toMatch(/\\textbf\{\\leavevmode\\axtmark\{(\d+)s\}\\hl\{Alpha words\}\\axtend\{\1e\}\}/)
    expect(bareMarks(t)).toEqual([])
  })
})

describe('an address in a soul call’s text: the call one placeholder, marked before it, no box of ours in it', () => {
  // (boxed with its marks, the address was a box soul's lines never break: the marked compile set other lines than the paper's)
  it('a web address with hyphens and slashes, an e-mail', () => {
    for (const call of [
      '\\hl{the code at https://example.org/some-group/a-long-path/to-the-code-base here}',
      '\\hl{write to someone-x@example-host.org now}',
    ]) {
      const t = marked(`We read ${call} and more.`)
      expect([call, t.includes(`\\axtpma{`) && t.includes(`}${call} and more.`)]).toEqual([call, true])
      expect([call, bareMarks(t)]).toEqual([call, []])
    }
  })
})

describe('no mark bare in a soul argument', () => {
  it('over calls of every shape the reading admits, and calls that stay one placeholder', () => {
    const bodies = [
      'We read \\hl{alpha words} here and \\st{struck words} and \\ul{under words} on.',
      'We read \\texthl{alpha $x$ words}, \\textul{beta~words} and \\textst{gamma \\hbox{$z$} words}.',
      "We read \\hl{caf\\'e, 50\\% and \\emph{one $y$ two} \\mbox{\\ref{s} and \\cite{a}} words} on.",
      'We read \\hl{alpha \\cite{a} words}, \\hl{alpha {grouped} words}, \\hl{guitar}s and \\so{spaced} on.',
      '\\section{A heading \\hl{with $k$ words}}\\label{s}\nWe read on.',
      'We read on.\\footnote{A note \\hl{with $n$ words} in it.}',
      '\\begin{itemize}\\item \\hl{An item of $i$ words.}\\end{itemize}',
    ]
    for (const body of bodies) expect([body, bareMarks(marked(body))]).toEqual([body, []])
  })
  it('the walker finds a bare mark where one stands', () => {
    expect(bareMarks('\\hl{alpha \\axtpmm{p1.2a}$x$\\axtpm{p1.2b} words}')).toHaveLength(1)
    expect(bareMarks('\\hl{alpha \\mbox{\\axtpmm{p1.2a}$x$\\axtpm{p1.2b}} words}')).toEqual([])
  })
})
