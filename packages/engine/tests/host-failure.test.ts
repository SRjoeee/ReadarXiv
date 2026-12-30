// What the host gives that is no pass of TeX's — it threw, a limit of its own stopped the compile, TeX never started, the files asked
// for did not come, more files than it takes back — says nothing of the paper (compile/paper.ts HostFailure). Whichever compile of a
// prepare meets it, the prepare ends there: no other compile is asked, nothing is made of a half answer, and no verdict names the
// paper, so that no host tries it on another TeX Live tree. The stored half (compiled.ts compiledOf) on a host written here, which
// answers as TeX does until the compile that fails: the bibliography's pass, the mark probe, the first pass with its asks, the first
// pass, a full pass.
import { describe, expect, it } from 'vitest'
import type { Compiled, CompileRequest } from '../src/compile/live.ts'
import { type CompiledInput, compiledOf } from '../src/compiled.ts'

const enc = (s: string) => new TextEncoder().encode(s)
const dec = (b: Uint8Array | undefined) => new TextDecoder().decode(b)
const files = (o: Record<string, string>) =>
  new Map(Object.entries(o).map(([p, t]): [string, Uint8Array] => [p, enc(t)]))
const PAPER = {
  'main.tex':
    '\\documentclass{article}\n\\newcommand\\nada{}\n\\begin{document}\nWords \\nada{} of \\cite{a}.\n\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}\n',
  'refs.bib': '@article{a, title={A title}}\n',
}
const TEX = 'This is pdfTeX, Version 3.141592653-2.6-1.40.27 (TeX Live 2025) (preloaded format=pdflatex)\n'
const WROTE = {
  'main.aux': '\\relax \n\\citation{a}\n\\bibstyle{plain}\n\\bibdata{refs}\n',
  'main.bbl':
    '\\begin{thebibliography}{1}\n\n\\bibitem{a}\nAnn Author.\n\\newblock A title of a paper.\n\n\\end{thebibliography}\n',
}
/** the compile a request asks for, told by what it holds */
const kindOf = (q: CompileRequest) => {
  const main = dec(q.overrides.get('main.tex'))
  if (main.includes('LAYOUT-PROBE') && !q.files) return 'the probe'
  if (!main.includes('\\axtmark{')) return "the bibliography's pass"
  if (main.includes('\\axtask{')) return 'the first pass, asking'
  return q.draft ? 'the first pass' : 'a full pass'
}
const KINDS = ["the bibliography's pass", 'the probe', 'the first pass, asking', 'the first pass', 'a full pass']
/** the paper compiled on the host that answers `fail` where it is asked `at`; the first pass with its asks stops short, so that the
 *  first pass is asked again without them */
async function run(at: string | null, fail: () => Compiled, more: Partial<CompiledInput> = {}) {
  const asked: string[] = []
  const end = await compiledOf({
    files: files(PAPER),
    original: { pages: 1, day: null, banner: '2025' },
    stored: null,
    compile: async (q) => {
      const kind = kindOf(q)
      asked.push(kind)
      if (kind === at) return fail()
      if (kind === 'the probe') return { ok: true, log: `${TEX}LAYOUT-PROBE 1 lineskip 1.0pt 0.0pt\n` }
      if (kind === 'the first pass, asking') return { ok: true, log: `${TEX}! Emergency stop.\n`, files: files({}) }
      const log = `${TEX}AXT-END\nOutput written on main.pdf (1 page, 9 bytes).\n`,
        wrote = q.bibtex ? WROTE : { 'main.aux': WROTE['main.aux'] }
      return { ok: true, pdf: q.draft ? null : enc('%PDF-1.7'), log, files: files(wrote) }
    },
    engines: ['pdflatex'],
    pdfjs: {} as never,
    documentOptions: {},
    stage: () => {},
    note: () => {},
    units: async () => {},
    ...more,
  })
  return { end, asked }
}

describe('a failure of the host ends the prepare where it is met', () => {
  it('and no compile of this host fails otherwise', async () => {
    const { end, asked } = await run(null, () => ({ ok: false }))
    expect(asked).toEqual(KINDS)
    expect(end.ok).toBe(true)
  })

  const FAILURES: [string, () => Compiled, string][] = [
    [
      'a limit',
      () => ({ ok: false, log: `${TEX}LAYOUT-PROBE 1`, error: 'stopped', limit: 'wall' }),
      "the host's wall limit stopped the compile",
    ],
    [
      'TeX never ran',
      () => ({ ok: false, log: '', error: 'the jail was not set up\nat step 3' }),
      'the pdflatex compile ran no TeX: the jail was not set up',
    ],
    [
      'the host threw',
      () => {
        throw new Error('the box is gone')
      },
      "the host's compile threw: the box is gone",
    ],
    [
      'no files',
      () => ({ ok: true, pdf: enc('%PDF-1.7'), log: `${TEX}AXT-END\nOutput written on main.pdf (1 page, 9 bytes).\n` }),
      'the host gave none of the files the compile wrote',
    ],
  ]
  // (the probe asks for no files)
  for (const [what, fail, detail] of FAILURES)
    it.each(KINDS.filter((k) => what !== 'no files' || k !== 'the probe'))(`${what}: %s`, async (at) => {
      const { end, asked } = await run(at, fail)
      expect(asked).toEqual(KINDS.slice(0, KINDS.indexOf(at) + 1))
      expect(end).toEqual({ ok: false, why: 'cannot-typeset', detail })
    })

  it('a failed allocation goes on as itself', async () => {
    const memory = new RangeError('Array buffer allocation failed')
    const fail = () => {
      throw memory
    }
    for (const at of KINDS) await expect(run(at, fail)).rejects.toBe(memory)
  })

  it("more files than the host takes back, the bibliography's pass's among them", async () => {
    const bound = (count: number, bytes = 1e6) =>
      run(null, () => ({ ok: false }), { filesBound: { count, bytes } }).then(({ end }) => end)
    expect((await bound(1)).ok).toBe(true)
    const past = { ok: false, why: 'cannot-typeset', detail: "the files TeX wrote are past the host's bound" }
    expect(await bound(0)).toEqual(past)
    expect(await bound(1, WROTE['main.aux'].length - 1)).toEqual(past)
  })
})
