// The rebuilt prepare's statements (marks.ts STATEMENTS_TEX: the separations by class and the statements after them), written by
// one option of originalFiles (`statements`) right after the layout marks, on their line. The constant is replaced here by one of
// this test's own, so that the test holds whatever the constant is.
import { describe, expect, it, vi } from 'vitest'

const SENTINEL = vi.hoisted(() => '\\def\\axtstatementsoftest{}')
vi.mock('../src/marks/marks.ts', async (real) => ({
  ...(await real<typeof import('../src/marks/marks.ts')>()),
  STATEMENTS_TEX: SENTINEL,
}))
const { openPaper, originalFiles } = await import('../src/compile/live.ts')
const { LAYOUT_CLASSES, LAYOUT_TEX } = await import('../src/marks/marks.ts')
const { markedOfPaper } = await import('../src/compile/paper.ts')

const enc = (s: string) => new TextEncoder().encode(s)
const dec = (b: Uint8Array | undefined) => new TextDecoder().decode(b)
const SOURCE =
  '\\documentclass{article}\n\\begin{document}\n\\section{Introduction}\nA paragraph of words.\n\\end{document}\n'
const readme = (compiler: string) =>
  JSON.stringify({ sources: [{ usage: 'toplevel', filename: 'main.tex' }], process: { compiler } })
const paperOf = (more: [string, string][] = []) =>
  openPaper(new Map([['main.tex', enc(SOURCE)], ...more.map(([p, t]): [string, Uint8Array] => [p, enc(t)])]))

describe('the statements option', () => {
  it('off: none; on: the main file carries the statements right after the layout marks, every line where it was', () => {
    for (const more of [[], [['00README.json', readme('latex')]]] as [string, string][][]) {
      const off = originalFiles(paperOf(more), { layout: LAYOUT_CLASSES })
      const on = originalFiles(paperOf(more), { layout: LAYOUT_CLASSES, statements: true })
      expect(dec(off.get('main.tex'))).not.toContain(SENTINEL)
      expect(dec(on.get('main.tex'))).toBe(
        dec(off.get('main.tex')).replace(LAYOUT_TEX, () => `${LAYOUT_TEX}${SENTINEL}`),
      )
      expect(dec(on.get('main.tex')).split('\n')).toHaveLength(dec(off.get('main.tex')).split('\n').length)
      expect([...on.keys()]).toEqual([...off.keys()])
    }
    // (no layout marks, no statements)
    expect(dec(originalFiles(paperOf(), { statements: true }).get('main.tex'))).toBe(
      dec(originalFiles(paperOf()).get('main.tex')),
    )
  })
  it('markedOfPaper writes them into every request of the marked paper, none into the probe', async () => {
    const asked: boolean[] = []
    const log = 'This is pdfTeX\nAXT-END\nOutput written on main.pdf (1 page, 9999 bytes).\n'
    await markedOfPaper(paperOf(), {
      compile: async (q) => {
        asked.push(dec(q.overrides.get('main.tex')).includes(SENTINEL))
        return asked.length === 1
          ? { ok: true, log: 'This is pdfTeX\nLAYOUT-PROBE 1 lineskip 1.0pt 0.0pt\n' }
          : { ok: true, pdf: enc('%PDF'), log, files: new Map() }
      },
    })
    expect(asked).toEqual([false, true, true])
  })
})
