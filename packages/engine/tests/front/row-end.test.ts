// @vitest-environment node
// LaTeX's `\\` is the command, its optional star, its optional `[length]`, as its definitions read them (source/latex-front.ts
// rowEndAt, docs/PDF-READER.md §18.75): no unit begins, and no mark stands, inside a `\\` and its arguments, in a table, a
// paragraph or a display alike. Before, the table's grid read the star and the walk did not: the cell after a row ended `\\*`
// began at the star, and its start mark stood between `\\` and `*`, so that TeX read a row end with no star and the rule after
// it inside a cell ("Misplaced \noalign", a hundred errors: a paper refused whole). Read through the source reader's units
// (openPaper) and the marked original (originalFiles), on sources of our own.
import { describe, expect, it } from 'vitest'
import { openPaper, originalFiles } from '../../src/compile/live.ts'
import { MARK_CLASSES } from '../../src/marks/marks.ts'
import { rowEndAt } from '../../src/source/latex-front.ts'

const enc = (s: string) => new TextEncoder().encode(s)
const doc = (body: string, pre = '\\usepackage{booktabs,longtable,amsmath}') =>
  `\\documentclass{article}\n${pre}\n\\begin{document}\nA first paragraph of our own, long enough to be a unit of its own.\n\n${body}\n\\end{document}\n`
const opened = (body: string) => openPaper(new Map([['main.tex', enc(doc(body))]]))
const marked = (body: string) => {
  const out = new TextDecoder().decode(
    originalFiles(opened(body), { lines: true, layout: MARK_CLASSES }).get('main.tex')!,
  )
  return out.slice(out.indexOf('A first paragraph'), out.indexOf('\\end{document}'))
}
/** each unit's source text, from its start to its end */
const cuts = (body: string) => {
  const tex = doc(body)
  return opened(body).units.map((u) => tex.slice(u.start, u.end))
}
const pieces = (body: string) =>
  opened(body).units.map((u) =>
    u.pieces.map((p) => (p.t === 'text' ? p.s : `<${(p as { src?: string }).src ?? p.t}>`)).join(''),
  )
/** a start mark at once after a `\\`, before its star or its bracket, or with blanks between (none may stand there) */
const SPLIT = /\\\\[ \t]*(?:%[^\n]*\n[ \t]*)?\n?[ \t]*\\leavevmode\\axtmark\{t?\d+s\}[ \t]*[*[]/

const LONGTABLE = (end: string) =>
  `\\begin{longtable}{ll}\n\\toprule\n\\multicolumn{2}{c}{\\textbf{Group heading}} ${end}\n\\midrule\n\\textbf{Row label} & Value one \\\\\n\\bottomrule\n\\end{longtable}`

describe('rowEndAt: where LaTeX’s `\\\\` ends, read from the end of its name', () => {
  const at = (s: string) => s.slice(0, rowEndAt(s, 2))
  it('the star, then the optional argument, each where it stands at once', () => {
    expect(at('\\\\*\n\\midrule')).toBe('\\\\*')
    expect(at('\\\\*[2pt]\n\\midrule')).toBe('\\\\*[2pt]')
    expect(at('\\\\[2pt] x')).toBe('\\\\[2pt]')
    expect(at('\\\\ x')).toBe('\\\\')
  })
  it('a star or a bracket after blanks (a space, a line’s end, a comment and the next line’s blanks): \\@ifnextchar passes over them', () => {
    expect(at('\\\\ *\n\\midrule')).toBe('\\\\ *')
    expect(at('\\\\%\n  *\n\\midrule')).toBe('\\\\%\n  *')
    expect(at('\\\\* [2pt]\nx')).toBe('\\\\* [2pt]')
    expect(at('\\\\\n[2pt]\nx')).toBe('\\\\\n[2pt]')
  })
  it('never past a blank line (TeX’s \\par ends the lookahead)', () => {
    expect(at('\\\\\n\n*')).toBe('\\\\')
    expect(at('\\\\\n\n[2pt]')).toBe('\\\\')
  })
})

describe('a table row ended `\\\\*`: the next cell begins after the star and its argument, and no mark splits them', () => {
  for (const end of ['\\\\*', '\\\\*[2pt]', '\\\\ *', '\\\\%\n*'])
    it(`longtable, ${JSON.stringify(end)} before \\midrule`, () => {
      const c = cuts(LONGTABLE(end))
      expect(c.some((t) => /^\s*\*/.test(t)), JSON.stringify(c)).toBe(false)
      expect(c.some((t) => t.includes('Row label'))).toBe(true)
      const m = marked(LONGTABLE(end))
      expect(m, m).not.toMatch(SPLIT)
      expect(m).toContain(`${end}\n\\midrule`)
    })
  it('tabular (booktabs): the same', () => {
    const body =
      '\\begin{tabular}{ll}\n\\toprule\nHead one & Head two \\\\*\n\\midrule\nCell one & Cell two \\\\\n\\bottomrule\n\\end{tabular}'
    expect(cuts(body).some((t) => /^\s*\*/.test(t))).toBe(false)
    expect(marked(body)).not.toMatch(SPLIT)
  })
})

describe('a line ended `\\\\*` in a paragraph: the star is the placeholder’s, never the text’s', () => {
  it('`\\\\*` and `\\\\ *`', () => {
    for (const end of ['\\\\*', '\\\\ *', '\\\\*[3pt]']) {
      const p = pieces(`A line that ends forced${end}\nand a second line of the same paragraph.`)
      const line = p.find((x) => x.includes('A line that ends forced'))!
      expect(line).toContain(`<${end}>`)
      expect(line.replace(`<${end}>`, '')).not.toContain('*')
    }
  })
})

describe('a display (amsmath’s align): no unit is cut at its `\\\\*`, no mark stands inside it', () => {
  it('align', () => {
    const body = '\\begin{align}\na &= b \\quad \\text{for all inputs} \\\\*\nc &= d \\quad \\text{otherwise}\n\\end{align}'
    expect(cuts(body).some((t) => /^\s*\*/.test(t))).toBe(false)
    expect(marked(body)).toContain('\\\\*\nc &= d')
  })
})
