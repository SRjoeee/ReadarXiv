// What the host gives that is no pass of TeX's — it threw, a limit of its own or a signal stopped the compile, TeX never started, what
// TeX wrote did not come back, more files than it takes back — says nothing of the paper (compile/paper.ts HostFailure). Whichever
// compile of a prepare meets it, the prepare ends there by throwing it, its `fault` saying which: no other compile is asked, nothing is
// made of a half answer, and no verdict names the paper, so that no host tries it on another TeX Live tree. The stored half (compiled.ts compiledOf) on a host written here, which
// answers as TeX does until the compile that fails: the bibliography's pass, the mark probe, the first pass with its asks, the first
// pass, a full pass.
import { describe, expect, it } from 'vitest'
import type { Compiled, CompileRequest } from '../src/compile/live.ts'
import { FILES_LIMIT, HostFailure, type HostFault } from '../src/compile/paper.ts'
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
/** the paper compiled on the host that answers `fail` where it is asked `at`: what it ends with or throws (`met`), and the compiles
 *  asked; the first pass with its asks stops short, so that the first pass is asked again without them */
async function run(at: string | null, fail: () => Compiled, more: Partial<CompiledInput> = {}) {
  const asked: string[] = []
  const met: unknown = await compiledOf({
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
    stage: () => {},
    note: () => {},
    units: async () => {},
    ...more,
  }).catch((e: unknown) => e)
  return { met, asked }
}

describe('a failure of the host ends the prepare where it is met', () => {
  it('and no compile of this host fails otherwise', async () => {
    const { met, asked } = await run(null, () => ({ ok: false }))
    expect(asked).toEqual(KINDS)
    expect(met).toMatchObject({ ok: true })
  })

  const ENDED = 'AXT-END\nOutput written on main.pdf (1 page, 9 bytes).\n'
  const down = new Error('the box is gone')
  const FAILURES: [what: string, fail: () => Compiled, fault: HostFault, said: string, not?: readonly string[]][] = [
    [
      'a limit',
      () => ({ ok: false, log: `${TEX}LAYOUT-PROBE 1`, error: 'stopped', limit: 'wall' }),
      { why: 'limit', limit: 'wall' },
      "the host's wall limit stopped the compile",
    ],
    [
      'a limit told by its error alone',
      () => ({ ok: false, log: TEX, error: 'Compilation timeout' }),
      { why: 'limit', limit: 'time' },
      "the host's time limit stopped the compile",
    ],
    [
      'a limit that ended it by a signal',
      () => ({ ok: false, log: TEX, limit: 'cpu', signal: 'SIGXCPU' }),
      { why: 'limit', limit: 'cpu' },
      "the host's cpu limit stopped the compile",
    ],
    // (all TeX said is its first line: a probe of no answers, a draft that stopped short)
    [
      'a signal',
      () => ({ ok: false, log: TEX, signal: 'SIGKILL' }),
      { why: 'signal', signal: 'SIGKILL' },
      'the compile was ended by SIGKILL',
    ],
    [
      'a signal after the document’s end',
      () => ({ ok: true, pdf: enc('%PDF-1.7'), log: `${TEX}${ENDED}`, files: files({}), signal: 'SIGTERM' }),
      { why: 'signal', signal: 'SIGTERM' },
      'the compile was ended by SIGTERM',
    ],
    [
      'TeX never ran',
      () => ({ ok: false, log: '', error: 'the jail was not set up\nat step 3' }),
      { why: 'no-tex' },
      'the pdflatex compile ran no TeX: the jail was not set up',
    ],
    [
      'the host threw',
      () => {
        throw down
      },
      { why: 'threw' },
      "the host's compile threw: the box is gone",
    ],
    // (the probe asks for no files)
    [
      'no files',
      () => ({ ok: true, pdf: enc('%PDF-1.7'), log: `${TEX}${ENDED}` }),
      { why: 'no-files' },
      'the host did not give back what the compile wrote',
      ['the probe'],
    ],
    [
      'no files of a compile that stopped short',
      () => ({ ok: true, log: `${TEX}! Emergency stop.\n` }),
      { why: 'no-files' },
      'the host did not give back what the compile wrote',
      ['the probe'],
    ],
    // (a draft writes no PDF)
    [
      'no PDF where TeX says it wrote one',
      () => ({ ok: false, pdf: null, log: `${TEX}${ENDED}`, files: files({}) }),
      { why: 'no-files' },
      'the host did not give back what the compile wrote',
      KINDS.filter((k) => k !== 'a full pass'),
    ],
  ]
  for (const [what, fail, fault, said, not = []] of FAILURES)
    it.each(KINDS.filter((k) => !not.includes(k)))(`${what}: %s`, async (at) => {
      const { met, asked } = await run(at, fail)
      expect(asked).toEqual(KINDS.slice(0, KINDS.indexOf(at) + 1))
      expect(met).toBeInstanceOf(HostFailure)
      expect(met).toMatchObject({ name: 'HostFailure', fault, message: said })
    })

  it('what the host threw is the failure’s cause', async () => {
    const threw = () => {
      throw down
    }
    expect((await run('the probe', threw)).met).toMatchObject({ cause: down })
  })
  it('a compile of TeX’s own that fails, or draws no page, is none of the host’s', async () => {
    const stopped = await run('a full pass', () => ({ ok: false, log: `${TEX}! Emergency stop.\n` }))
    expect(stopped.met).toMatchObject({ ok: false, why: 'cannot-typeset', own: { ran: false } })
    // (XeTeX's pages are a driver's to make a PDF of, which can fail on the paper's own picture)
    const undrawn = await run('a full pass', () => ({
      ok: false,
      log: `${TEX}AXT-END\nOutput written on main.xdv (1 page, 9 bytes).\n`,
      files: files({}),
    }))
    expect(undrawn.met).toMatchObject({ ok: false, why: 'cannot-typeset' })
  })
  // (TeX's last word on the job's own output decides: a line that names another PDF is a package's or the paper's text)
  const FATAL = '! Emergency stop.\n!  ==> Fatal error occurred, no output PDF file produced!\n'
  const wrote = (name: string) => `Output written on ${name} (1 page, 123 bytes).\n`
  it.each(['pdflatex', 'latex', 'xelatex', 'lualatex'])(
    'a PDF not the job’s, or none in the end, is none lost: %s',
    async (engine) => {
      const readme = { '00README.json': JSON.stringify({ process: { compiler: engine } }) }
      const failed = (log: string) =>
        run('a full pass', () => ({ ok: false, pdf: null, log: `${TEX}${log}`, files: files({}) }), {
          files: files({ ...PAPER, ...readme }),
          engines: [engine],
        })
      const paper = await failed(FATAL)
      expect(paper.met).toMatchObject({ ok: false, why: 'cannot-typeset' })
      for (const log of [
        `Package foo Info: ${wrote('other.pdf')}${FATAL}`,
        wrote('other.pdf') + FATAL,
        wrote('main.pdf') + FATAL,
        `Package foo Info: ${wrote('main.pdf')}No pages of output.\n`,
        `${wrote('other.pdf')}AXT-END\n${wrote('main.xdv')}`,
        `${wrote('other.pdf')}AXT-END\n${wrote('main.dvi')}`,
      ]) {
        const { met, asked } = await failed(log)
        expect(met).toMatchObject({ ok: false, why: 'cannot-typeset' })
        expect(asked).toEqual(paper.asked)
      }
      const lost = await failed(`${FATAL}AXT-END\n${wrote('main.pdf')}`)
      expect(lost.met).toMatchObject({ name: 'HostFailure', fault: { why: 'no-files' } })
    },
  )
  it('a failed allocation goes on as itself', async () => {
    const memory = new RangeError('Array buffer allocation failed')
    const fail = () => {
      throw memory
    }
    for (const at of KINDS) expect((await run(at, fail)).met).toBe(memory)
  })

  it('more files than the host takes back is one limit, whether one compile wrote them or the passes together', async () => {
    const bound = (count: number, bytes = 1e6) =>
      run(null, () => ({ ok: false }), { filesBound: { count, bytes } }).then(({ met }) => met)
    expect(await bound(1)).toMatchObject({ ok: true })
    const { met: one } = await run('the first pass', () => ({ ok: false, log: TEX, limit: FILES_LIMIT }))
    expect(one).toMatchObject({ name: 'HostFailure', fault: { why: 'limit', limit: 'files' } })
    // (the bibliography's pass's among them)
    expect(await bound(0)).toEqual(one)
    expect(await bound(1, WROTE['main.aux'].length - 1)).toEqual(one)
  })
})
