import { execFile, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { COMPILE_IMAGE, latexmkEngine, PLATFORM } from '../../../lab/pdf/spikes/compile-image.mjs'

// TeX in the pinned TeX Live image, offline: the one place the tests start it. One compile is one container, however many passes
// it makes, and the host leaves its directory alone while it runs. Docker Desktop's file share still shows a container a file the
// host has just removed, and TeX can then neither open nor make it ("I can't write on file `main.pdf'"): for 13 ms at the
// median, and for as long as another process on the Mac goes on making and removing files

const run = promisify(execFile)
type Files = ReadonlyMap<string, Uint8Array>
export type TexRun = { ok: boolean; pdf: Uint8Array | null; log: string; aux: string | null; written: Map<string, Uint8Array> }

/** Docker and the image are on this machine: a test that asks TeX is skipped without them */
export const docker = spawnSync('docker', ['image', 'inspect', COMPILE_IMAGE], { stdio: 'ignore' }).status === 0

/** the time every file TeX is given bears: one it wrote is newer, a rewrite of the same bytes too (the website's jail.sh tells them so) */
const GIVEN = Date.UTC(2000, 0, 1) / 1000
/** `command` in the image over `files`, and what it left: `<stem>.pdf`, the log, the aux and every other file it wrote. TeX's
 *  errors are its log's, to read there, and a probe's answer is its log alone. A run that Docker, a signal or the time limit
 *  ended (exit 124 and over) throws, and so does one asked for a `page` that made no PDF: with the exit code and the end of
 *  what was said */
async function inImage(files: Files, stem: string, page: boolean, command: readonly string[], env: readonly string[] = []): Promise<TexRun> {
  const dir = mkdtempSync(join(tmpdir(), 'axt-tex-'))
  try {
    for (const [path, bytes] of files) {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), bytes)
      utimesSync(join(dir, path), GIVEN, GIVEN)
    }
    const args = ['run', '--rm', '--init', '--pull', 'never', ...PLATFORM, '--network', 'none', ...env, '-v', `${dir}:/work`, '-w', '/work', COMPILE_IMAGE, 'timeout', '600', ...command]
    const end = await run('docker', args, { maxBuffer: 1 << 26 }).then(
      (said) => ({ ...said, code: 0 }),
      (e: { stdout: string; stderr: string; code: number | string | null }) => e,
    )
    const left = new Map(
      (readdirSync(dir, { recursive: true }) as string[])
        .filter((p) => statSync(join(dir, p)).isFile())
        .map((p): [string, Uint8Array] => [p, new Uint8Array(readFileSync(join(dir, p)))]),
    )
    const pdf = left.get(`${stem}.pdf`) ?? null
    if ((page && !pdf) || typeof end.code !== 'number' || end.code >= 124) {
      const why = `TeX in Docker: exit ${end.code}, ${pdf ? 'a' : 'no'} PDF\n${end.stdout.slice(-2000)}\n${end.stderr.slice(-1000)}`
      // (said here too: the engine takes a compile that throws for a refusal of its own, and drops the reason)
      console.error(why)
      throw new Error(why)
    }
    const text = (path: string) => (left.has(path) ? Buffer.from(left.get(path)!).toString('latin1') : null)
    const written = new Map([...left].filter(([p]) => !/\.(?:pdf|log|fls|fdb_latexmk)$/.test(p) && statSync(join(dir, p)).mtimeMs > GIVEN * 1000))
    return { ok: !!pdf, pdf, log: text(`${stem}.log`) ?? '', aux: text(`${stem}.aux`), written }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// (each pass's PDF its own: one an earlier pass made is never read as the run's)
const PASSES = `for n in $(seq "$2"); do
  rm -f "$1.pdf"; pdflatex -interaction=nonstopmode "$1.tex"; c=$?
  [ -s "$1.pdf" ] && [ $c -lt 124 ] || { echo "pdflatex, pass $n of $2: exit $c"; exit $c; }
done`
/** pdflatex, `passes` times: several set a page, each its PDF, one may be a probe. `options`: docker's own */
export const runPdflatex = (files: Files, passes = 3, main = 'main.tex', options: readonly string[] = []) => {
  const stem = main.replace(/\.tex$/, '')
  return inImage(files, stem, passes > 1, ['sh', '-c', PASSES, 'sh', stem, String(passes)], options)
}

/** the host these tests give the marked compile (live.ts CompileRequest): each request one pass of pdflatex over the paper's
 *  `files` and its own over them, every file it wrote given back; `runs`, each pass, the last the marked original's. `options`:
 *  docker's own */
export const hostOf = (files: Files, options: readonly string[] = []) => {
  const runs: TexRun[] = []
  const compile = async ({ main, overrides }: { main: string; overrides: Files }) => {
    const c = await runPdflatex(new Map([...files, ...overrides]), 1, main, options)
    runs.push(c)
    return { ...c, files: c.written }
  }
  return { runs, compile }
}

/** every compile's date, the lab's (scripts/make-sample-bundle.mjs) */
const EPOCH = 1791244800
/** latexmk with pdflatex over main.tex, as the web container runs it: one pass alone unless `rerun`, every file it wrote where
 *  `files` asks. `options`: docker's own */
export async function runLatexmk(sources: Files, req: { rerun: boolean; files?: boolean; sourceDate?: number }, options: readonly string[] = []) {
  const { ok, pdf, log, written } = await inImage(
    sources,
    'main',
    req.rerun,
    ['latexmk', ...latexmkEngine('pdflatex'), ...(req.rerun ? [] : ['-e', '$max_repeat=1']), '-interaction=nonstopmode', '-f', 'main.tex'],
    ['-e', 'FORCE_SOURCE_DATE=1', '-e', `SOURCE_DATE_EPOCH=${req.sourceDate ?? EPOCH}`, ...options],
  )
  return { ok, pdf, log, ...(req.files ? { files: written } : {}) }
}
