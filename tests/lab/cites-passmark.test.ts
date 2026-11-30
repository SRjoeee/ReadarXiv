// @vitest-environment node
// The citation rule's pass-mark run (lab/pdf/cites/passmark.mjs): paced, cached, keyed by a file the lead names, and nothing
// asked without it. A stand-in of Semantic Scholar's API on the loopback answers two papers of our own (tiny bundles written
// here: their reference units, a part, a head that states reference targets), with a fake key; a fake clock where a test needs
// the pace without waiting it. Everything is written under a temporary folder; nothing outside the repository is read.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Head, type Part, type Placed, type Target, type Unit, write } from '@readarxiv/format'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error — a plain node module of the lab
import { idTruthOf, passmark, sampleOf, seedUsable } from '../../lab/pdf/cites/passmark.mjs'

const SCRIPT = fileURLToPath(new URL('../../lab/pdf/cites/passmark.mjs', import.meta.url))
const KEY = 'test-key-not-a-secret'
const A = '2601.00001v1'
const B = '2601.00002v1'

// ---------------------------------------------------------------- the papers, their bundles and their answers
let u = 0
const unit = (s: string): Unit => ({ id: (++u).toString(16).padStart(64, '0'), kind: 'reference', entry: true, content: [{ t: 'text', s }] })
const member = (ord: number, x: Unit): Placed => ({
  ord,
  kind: 'reference',
  text: x.id,
  lead: 12,
  style: { role: 'serif', size: 9 },
  align: 'j',
  lines: [[1, 0, 72, 300, 500, 507, 498, 72, 300, 0, 9]],
  room: { below: 2, next: 12 },
})
type Rec = { paperId: string | null; title: string; authors: string[]; arxiv?: string; doi?: string; abstract?: string | null }
const record = (r: Rec) => ({
  paperId: r.paperId,
  title: r.title,
  year: 2020,
  venue: '',
  externalIds: { ...(r.arxiv ? { ArXiv: r.arxiv } : {}), ...(r.doi ? { DOI: r.doi } : {}), CorpusId: 1 },
  abstract: r.abstract === undefined ? `An abstract of our own for ${r.title}.` : r.abstract,
  authors: r.authors.map((name) => ({ authorId: null, name })),
})
const refsAnswer = (recs: Rec[]) => ({ offset: 0, data: recs.map((r) => ({ citedPaper: record(r) })) })

const paperA = [
  unit('A. Alder and B. Birch. Quiet lattices in warm rooms. arXiv:2001.00001, 2020.'),
  unit('C. Cedar. Notes on hollow beams. doi:10.1000/beams.'),
  unit('D. Dogwood. A printed title unlike the record. arXiv:2001.00003.'),
  unit('E. Elm. Slow light through thin glass. Rooms, 2018.'),
]
const answerA = refsAnswer([
  { paperId: 'a1', title: 'Quiet Lattices in Warm Rooms', authors: ['Ann Alder', 'Bo Birch'], arxiv: '2001.00001' },
  { paperId: 'a3', title: 'Something Unprinted', authors: ['Di Dogwood'], arxiv: '2001.00003' },
  { paperId: 'a4', title: 'Slow Light Through Thin Glass', authors: ['Ed Elm'] },
  { paperId: null, title: 'Glassworks', authors: [], abstract: null },
])
const batchA = [record({ paperId: 'a2', title: 'Notes on Hollow Beams', authors: ['Cy Cedar'], doi: '10.1000/BEAMS' })]
const paperB = [
  unit('F. Fir. Cold starts for warm rooms. arXiv:2002.00001.'),
  unit('G. Gum. A paper nobody indexed. arXiv:2002.00002.'),
  // (a misprinted id: the title of one paper, the id of another, whose title another reference prints; that other paper
  // shares an author with the misprinting reference, so the surname alone would believe the id)
  unit('J. Chan and Y. Low. Glassnet: windows make strong frames. arXiv:2002.00013.'),
  unit('N. Codd. Lesion maps toward detection. 2019.'),
]
const answerB = refsAnswer([
  { paperId: 'b1', title: 'Cold Starts for Warm Rooms', authors: ['Fay Fir'], arxiv: '2002.00001' },
  { paperId: 'b3', title: 'Lesion Maps Toward Detection', authors: ['Nell Codd', 'Y. Low'], arxiv: '2002.00013' },
])
const batchB = [null]

function writeBundle(dir: string, pv: string, units: Unit[]) {
  const d = join(dir, pv)
  mkdirSync(d, { recursive: true })
  const us = write('units', { format: 1, units })
  writeFileSync(join(d, `${us.digest}.units`), us.bytes)
  const part: Part = { format: 1, page: 1, paper: { faces: { fonts: [] } }, flows: [units.map((x, i) => member(i, x))] }
  const ps = write('part', part)
  writeFileSync(join(d, `${ps.digest}.part`), ps.bytes)
  const [id, version] = pv.split('v') as [string, string]
  const head: Head = {
    format: 1,
    paper: { id, version: Number(version), pages: 2 },
    made: 'the pass-mark test',
    original: { bytes: 0, sha256: '0'.repeat(64), chunk: 65536, chunks: '' },
    addOn: null,
    units: [us.digest],
    parts: [ps.digest, null],
    targets: units.map((_, i): Target => [`"cite.${i}"`, 'reference', 1, i, [0, 0, 1, 1]]),
  }
  write('head', head)
  writeFileSync(join(d, 'head.json'), `${JSON.stringify(head)}\n`)
}

// ---------------------------------------------------------------- the stand-in, the clock, the folders
type Seen = { method: string; url: string; headers: IncomingMessage['headers']; body: string; at: number }
type Answer = { status: number; body?: unknown }
let server: Server
let api = ''
let seen: Seen[] = []
/** answers by `METHOD path`, each list consumed in order before the default (200 and the paper's answer) */
let script: Record<string, Answer[]> = {}
let t = 0
const clock = {
  now: () => t,
  sleep: async (ms: number) => {
    t += ms
  },
}
const defaults: Record<string, unknown> = {
  'GET /graph/v1/paper/ARXIV:2601.00001/references': answerA,
  'GET /graph/v1/paper/ARXIV:2601.00002/references': answerB,
}
let root = ''
let dirs: { bundles: string; cache: string; out: string; seed: string }

beforeEach(async () => {
  seen = []
  script = {}
  t = 1_000_000
  root = mkdtempSync(join(tmpdir(), 'cites-passmark-'))
  dirs = { bundles: join(root, 'bundles'), cache: join(root, 'cache'), out: join(root, 'out'), seed: join(root, 'seed') }
  mkdirSync(dirs.seed, { recursive: true })
  writeBundle(dirs.bundles, A, paperA)
  writeBundle(dirs.bundles, B, paperB)
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => {
      body += c
    })
    req.on('end', () => {
      const path = (req.url ?? '').replace(/\?.*$/, '')
      seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body, at: clock.now() })
      const k = `${req.method} ${path}`
      const next = script[k]?.shift()
      let answer: Answer
      if (next) answer = next
      else if (k === 'POST /graph/v1/paper/batch') {
        const ids = (JSON.parse(body) as { ids: string[] }).ids
        answer = { status: 200, body: ids.map((id) => (id === 'DOI:10.1000/beams' ? batchA[0] : batchB[0])) }
      } else answer = defaults[k] ? { status: 200, body: defaults[k] } : { status: 404, body: { error: 'Paper not found' } }
      res.writeHead(answer.status, { 'content-type': 'application/json' })
      res.end(answer.body === undefined ? '' : JSON.stringify(answer.body))
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  api = `http://127.0.0.1:${(server.address() as AddressInfo).port}/graph/v1`
})
afterEach(async () => {
  await new Promise((r) => server.close(r))
  rmSync(root, { recursive: true, force: true })
})

const lines: string[] = []
const deps = () => ({
  fetch: (url: string, init: RequestInit) => fetch(url, init),
  now: clock.now,
  sleep: clock.sleep,
  timeout: () => new AbortController().signal,
  clock: () => performance.now(),
  log: (s: string) => lines.push(s),
})
const run = (o: { key?: string | null; papers?: string[]; seed?: boolean } = {}) =>
  passmark(
    {
      papers: (o.papers ?? [A, B]).map((pv) => ({ pv, label: pv === A ? 'seed' : 'fresh' })),
      bundles: dirs.bundles,
      cache: dirs.cache,
      out: dirs.out,
      seed: o.seed ? dirs.seed : null,
      key: o.key === undefined ? KEY : o.key,
      api,
      known: [{ paper: '2601.00002', title: 'Lesion maps toward detection' }],
    },
    deps(),
  ) as Promise<number>
const report = () => JSON.parse(readFileSync(join(dirs.out, 'report.json'), 'utf8'))
const paper = (pv: string) => report().papers.find((p: { paper: string }) => p.paper === pv)
/** every file under a folder, its text */
const textsUnder = (d: string): string[] =>
  readdirSync(d, { recursive: true, encoding: 'utf8' })
    .map((f) => join(d, f))
    .filter((f) => statSync(f).isFile())
    .map((f) => readFileSync(f, 'utf8'))
/** the script as the lead runs it, its exit code, stdout and stderr */
const cli = (args: string[]) =>
  new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
    const c = spawn(process.execPath, [SCRIPT, ...args], { env: { ...process.env } })
    let out = ''
    let err = ''
    c.stdout.on('data', (d) => {
      out += d
    })
    c.stderr.on('data', (d) => {
      err += d
    })
    c.on('close', (code) => resolve({ code, out, err }))
  })
const listFile = (pvs: string[]) => {
  const f = join(root, 'papers.txt')
  writeFileSync(f, `# the test's papers\n${pvs.join('\n')}\n`)
  return f
}

describe('the pass-mark run asks nothing without the key, and keeps the key to its header', () => {
  it('no key file: no request leaves the process', async () => {
    const r = await cli([`--papers=${listFile([A, B])}`, `--bundles=${dirs.bundles}`, `--cache=${dirs.cache}`, `--out=${dirs.out}`, `--api=${api}`])
    expect(r.code).toBe(0)
    expect(seen).toEqual([])
    expect(report().papers.map((p: { status: string; call: string }) => [p.status, p.call])).toEqual([
      ['missing', 'references'],
      ['missing', 'references'],
    ])
    expect(await run({ key: null })).toBe(0)
    expect(seen).toEqual([])
  })
  it('the key reaches the x-api-key header and nothing else', async () => {
    writeFileSync(join(dirs.seed, '2601.00001.json'), JSON.stringify(answerA))
    const keyFile = join(root, 'key.txt')
    writeFileSync(keyFile, `  ${KEY}  \nsecond line\n`)
    const r = await cli([
      `--papers=${listFile([A])}`,
      `--bundles=${dirs.bundles}`,
      `--cache=${dirs.cache}`,
      `--out=${dirs.out}`,
      `--seed=${dirs.seed}`,
      `--key-file=${keyFile}`,
      `--api=${api}`,
    ])
    expect(r.code).toBe(0)
    expect(seen.map((s) => `${s.method} ${s.url.replace(/\?.*$/, '')}`)).toEqual(['POST /graph/v1/paper/batch'])
    // (in-process too, every request of both papers)
    rmSync(dirs.cache, { recursive: true, force: true })
    expect(await run()).toBe(0)
    expect(seen).toHaveLength(5)
    for (const s of seen) {
      expect(s.headers['x-api-key']).toBe(KEY)
      expect(s.headers['user-agent']).toBe('research-client/0.1')
      expect(s.url).not.toContain(KEY)
      expect(s.body).not.toContain(KEY)
      expect(JSON.stringify({ ...s.headers, 'x-api-key': null })).not.toContain(KEY)
    }
    expect(r.out + r.err + lines.join('\n')).not.toContain(KEY)
    for (const text of [...textsUnder(dirs.cache), ...textsUnder(dirs.out)]) expect(text).not.toContain(KEY)
  })
})

describe('the pace and the cache', () => {
  it('requests start at least 1,000 ms apart', async () => {
    expect(await run()).toBe(0)
    expect(seen.map((s) => `${s.method} ${s.url.replace(/\?.*$/, '')}`)).toEqual([
      'GET /graph/v1/paper/ARXIV:2601.00001/references',
      'POST /graph/v1/paper/batch',
      'GET /graph/v1/paper/ARXIV:2601.00002/references',
      'POST /graph/v1/paper/batch',
    ])
    for (let i = 1; i < seen.length; i++) expect(seen[i]!.at - seen[i - 1]!.at).toBeGreaterThanOrEqual(1000)
    expect(seen[0]!.url).toContain('fields=title,authors,year,venue,externalIds,abstract&limit=1000&offset=0')
    expect(JSON.parse(seen[1]!.body)).toEqual({ ids: ['DOI:10.1000/beams'] })
    expect(JSON.parse(seen[3]!.body)).toEqual({ ids: ['ARXIV:2002.00002'] })
  })
  it('a cached answer is never asked again', async () => {
    expect(await run()).toBe(0)
    seen = []
    expect(await run()).toBe(0)
    expect(seen).toEqual([])
    expect(paper(A).status).toBe('done')
  })
  it('a seed answer with every field makes no /references request, and its batch is asked', async () => {
    writeFileSync(join(dirs.seed, '2601.00001.json'), JSON.stringify(answerA))
    expect(await run({ seed: true, papers: [A] })).toBe(0)
    expect(seen.map((s) => s.method)).toEqual(['POST'])
    expect(paper(A).answers.seed).toBe(true)
  })
  it('a seed answer missing a field is not used', async () => {
    const lacking = structuredClone(answerA) as { data: { citedPaper: Record<string, unknown> }[] }
    delete lacking.data[2]!.citedPaper.abstract
    writeFileSync(join(dirs.seed, '2601.00001.json'), JSON.stringify(lacking))
    expect(await run({ seed: true, papers: [A] })).toBe(0)
    expect(seen.map((s) => s.method)).toEqual(['GET', 'POST'])
    expect(seedUsable(lacking)).toBe(false)
  })
  it('refs alone: the batch is neither asked nor owed, and the report says so', async () => {
    writeFileSync(join(dirs.seed, '2601.00001.json'), JSON.stringify(answerA))
    expect(
      await passmark(
        { papers: [{ pv: A, label: null }], bundles: dirs.bundles, cache: dirs.cache, out: dirs.out, seed: dirs.seed, key: null, api, refsOnly: true },
        deps(),
      ),
    ).toBe(0)
    expect(seen).toEqual([])
    expect(report().refsOnly).toBe(true)
    expect(paper(A)).toMatchObject({ status: 'done', answers: { seed: true, named: 1, batch: 'skipped' } })
    // (its DOI reference has no record without the batch)
    expect(paper(A).counts).toMatchObject({ byId: 2, byTitle: 1 })
  })
  it('a seed answer that is a failure, or holds no entry, is not used', () => {
    expect(seedUsable({ status: 504, data: [] })).toBe(false)
    expect(seedUsable({ offset: 0, data: [] })).toBe(false)
    expect(seedUsable(answerA)).toBe(true)
  })
})

describe('the stops', () => {
  it('a 429 stops the run with exit 3, and a re-run resumes', async () => {
    script['POST /graph/v1/paper/batch'] = [{ status: 429, body: { message: 'Too Many Requests' } }]
    expect(await run()).toBe(3)
    expect(seen).toHaveLength(2)
    expect(report().stopped).toMatchObject({ paper: A })
    expect(lines.some((l) => l.startsWith(`stopped at ${A}`))).toBe(true)
    seen = []
    expect(await run()).toBe(0)
    // (A's /references kept: asked no more)
    expect(seen.map((s) => `${s.method} ${s.url.replace(/\?.*$/, '')}`)).toEqual([
      'POST /graph/v1/paper/batch',
      'GET /graph/v1/paper/ARXIV:2601.00002/references',
      'POST /graph/v1/paper/batch',
    ])
    expect(report().stopped).toBeNull()
  })
  it('a 401 stops with exit 4', async () => {
    script['GET /graph/v1/paper/ARXIV:2601.00001/references'] = [{ status: 401, body: { message: 'Forbidden' } }]
    expect(await run()).toBe(4)
    expect(seen).toHaveLength(1)
    expect(textsUnder(dirs.out).join('')).not.toContain(KEY)
  })
  it('a 504 is asked once more, then the paper is listed unanswered', async () => {
    script['GET /graph/v1/paper/ARXIV:2601.00001/references'] = [{ status: 504 }, { status: 504 }]
    expect(await run()).toBe(0)
    expect(seen[1]!.at - seen[0]!.at).toBeGreaterThanOrEqual(10_000)
    expect(paper(A)).toMatchObject({ status: 'unanswered', call: 'references' })
    expect(paper(B).status).toBe('done')
    expect(readdirSync(join(dirs.cache, 'refs'))).toEqual(['2601.00002.0.json'])
  })
})

describe('the report', () => {
  it('what the rule tied, by paper and in all', async () => {
    expect(await run()).toBe(0)
    const a = paper(A)
    expect(a.counts).toMatchObject({ references: 4, records: 5, stubs: 1, byId: 3, byTitle: 1, withAbstract: 4 })
    expect(a.batchYield).toBe(1)
    expect(a.bytes.raw).toBeGreaterThan(a.bytes.gzip)
    const b = paper(B)
    // (2002.00002 named, no record of it: the filler's yield)
    expect([b.counts.byId, b.counts.byTitle, b.fillerYield]).toEqual([1, 1, 2])
    expect(report().groups.fresh.done).toBe(1)
    expect(report().known).toMatchObject([{ paper: B, outcome: [{ fate: 'title', tiedTo: { by: 'title' } }] }])
    const file = JSON.parse(readFileSync(join(dirs.out, 'cites', `${A}.json`), 'utf8'))
    expect(file.cites).toHaveLength(4)
  })
  it('the id truth hides both sides’ ids', async () => {
    expect(await run()).toBe(0)
    // (A: three pairs; the one whose record's title the reference does not print is not tied without its id)
    expect(paper(A).idTruth).toEqual({ pairs: 3, correct: 2, wrong: 0, notTied: { noTitle: 1, surname: 0, shared: 0, claimedTwice: 0, other: 0 } })
    // (B: the misprinted id's pair is tied by title elsewhere: listed whole, both ways, for the lead)
    expect(paper(B).idTruth).toMatchObject({ pairs: 2, correct: 1, wrong: 1 })
    expect(report().wrong).toMatchObject([
      {
        paper: B,
        text: 'J. Chan and Y. Low. Glassnet: windows make strong frames. arXiv:2002.00013.',
        ids: { arxiv: ['2002.00013'] },
        record: { title: 'Lesion Maps Toward Detection', ids: { arxiv: '2002.00013' } },
        recordTiedTo: { text: 'N. Codd. Lesion maps toward detection. 2019.' },
      },
    ])
    // (what the product's files make of it, the ids visible: the reference's printed words contradict its id, so it ties
    // nothing, and the id's record goes to the reference that prints its title; listed for a person's read)
    expect(report().wrong[0].product).toEqual({
      reference: null,
      record: { by: 'title', unit: paperB[3]!.id, text: 'N. Codd. Lesion maps toward detection. 2019.' },
    })
    expect(paper(B).counts.contradicted).toBe(1)
    expect(report().productDiffers).toEqual({ pairs: 1, tied: 0, tiedToTheIdsRecord: 0 })
    const md = readFileSync(join(dirs.out, 'report.md'), 'utf8')
    expect(md).toContain("the product (ids visible): the reference tied to nothing; its id's record tied by title to: N. Codd.")
    expect(md).toContain("## The product's ties where the id's record and the words' record differ (0 of the 1 pairs above)")
    // (the rule given no id at all)
    const refs = [{ unit: '1'.padStart(64, '0'), text: 'A. Alder. Untitled. arXiv:2001.00001.', arxiv: ['2001.00001'], doi: [] }]
    const truth = idTruthOf(refs, [record({ paperId: 'x', title: 'Never Printed', authors: ['Ann Alder'], arxiv: '2001.00001' })])
    expect([truth.pairs, truth.correct, truth.notTied.noTitle]).toEqual([1, 0, 1])
  })
  it('a paper this run writes no citation file for keeps none of an earlier run’s in the out folder', async () => {
    mkdirSync(join(dirs.out, 'cites'), { recursive: true })
    const stale = join(dirs.out, 'cites', `${A}.json`)
    writeFileSync(stale, '{"an earlier run":"of our own"}\n')
    // (no key and an empty cache: the paper is missing, tied to nothing, and its report says so)
    expect(await run({ key: null, papers: [A] })).toBe(0)
    expect(paper(A).status).toBe('missing')
    expect(readdirSync(join(dirs.out, 'cites'))).toEqual([])
  })
  it('a re-run with no key gives the same report byte for byte', async () => {
    expect(await run()).toBe(0)
    const first = readFileSync(join(dirs.out, 'report.json'))
    expect(await run({ key: null })).toBe(0)
    expect(readFileSync(join(dirs.out, 'report.json')).equals(first)).toBe(true)
  })
  it('the sample is a seeded draw in the pool’s order', () => {
    const pool = Array.from({ length: 300 }, (_, i) => i)
    const s = sampleOf(pool, 100, 20261129)
    expect(s).toHaveLength(100)
    expect(s).toEqual([...s].sort((x: number, y: number) => x - y))
    expect(sampleOf(pool, 100, 20261129)).toEqual(s)
    expect(sampleOf([1, 2], 100, 1)).toEqual([1, 2])
  })
})
